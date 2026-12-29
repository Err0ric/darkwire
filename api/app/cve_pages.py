"""Lasting CVE pages (/cve/[id]): what a CVE's page shows, on the board and after it.

The board keeps 14 days. Before ingest.prune() drops a row, archive_expiring() stores what the page
of each of its CVEs shows, without the feed's excerpt and NVD's raw record, so the address keeps
working and search engines have something to index. Nothing else reads these rows: counts, /cves
and the wire see only the board.

An archived page is a copy from the day the row left the board. Two things are read live, because
a stale "no" would mislead: CISA's KEV and the other exploited lists, both stored whole. "No fix"
is dropped, since a fix may have come out later.
"""

import logging
from datetime import UTC, date, datetime, time

from sqlalchemy import exists, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from app.models import (
    Cve,
    CvePage,
    ExploitedEntry,
    Item,
    ItemCve,
    ItemSource,
    KevEntry,
    MsrcUpdate,
    PatchStatus,
    Stream,
)
from app.routers.feed import detail_of
from app.schemas import CveDetail, ItemDetail, MsrcDetail

log = logging.getLogger(__name__)

LOAD = (
    selectinload(Item.vendor),
    selectinload(Item.cve),
    selectinload(Item.sources).selectinload(ItemSource.source),
)


def page_of(item: Item, cve: Cve, msrc: MsrcUpdate | None) -> ItemDetail:
    """The row as this CVE's page shows it. A row can carry several CVEs and displays one: on the
    page of another, the scores, KEV, patch and affected versions are that CVE's own, and what the
    articles say about the displayed one is left out."""
    d = detail_of(item, msrc)
    if item.cve_id == cve.id:
        return d
    return d.model_copy(
        update={
            "cve_id": cve.id,
            "cvss": float(cve.base_score) if cve.base_score is not None else None,
            "severity": cve.base_severity,
            "kev": cve.kev,
            "kev_due_date": cve.kev_due_date if cve.kev else None,
            "exploited": False,
            "poc": False,
            "epss": cve.epss,
            "patch_status": cve.patch_status or PatchStatus.unverified,
            "patch_url": cve.patch_url,
            "article_facts": None,
            "action": None,
            "expandable": True,
            "cve": CveDetail.model_validate(cve),
            "msrc": MsrcDetail.model_validate(msrc) if msrc else None,
        }
    )


async def live(session: AsyncSession, cve_id: str) -> ItemDetail | None:
    """The page of a CVE on the board: its most recent row, as on /cves."""
    row = (
        await session.execute(
            select(Item, Cve)
            .join(ItemCve, ItemCve.item_id == Item.id)
            .join(Cve, Cve.id == ItemCve.cve_id)
            .where(ItemCve.cve_id == cve_id)
            .options(*LOAD)
            .order_by(Item.last_event_at.desc(), Item.id.desc())
            .limit(1)
        )
    ).first()
    if row is None:
        return None
    item, cve = row
    return page_of(item, cve, await session.get(MsrcUpdate, cve_id))


def _midnight(d: date) -> datetime:
    return datetime.combine(d, time.min, tzinfo=UTC)


async def archived(session: AsyncSession, cve_id: str) -> tuple[ItemDetail, datetime] | None:
    """The stored page, with today's KEV and exploited lists, and when it left the board."""
    page = await session.get(CvePage, cve_id)
    if page is None:
        return None
    d = ItemDetail.model_validate(page.detail)
    kev = await session.get(KevEntry, cve_id)
    listed = await session.scalar(
        select(ExploitedEntry).where(ExploitedEntry.cve_id == cve_id)
        .order_by(ExploitedEntry.date_added, ExploitedEntry.source).limit(1)
    )
    due = _midnight(kev.due_date) if kev and kev.due_date else None
    status = PatchStatus.unverified if d.patch_status == PatchStatus.no_fix else d.patch_status
    cve = d.cve and d.cve.model_copy(
        update={
            "kev": kev is not None,
            "kev_added_at": _midnight(kev.date_added) if kev else None,
            "kev_due_date": due,
            "exploited_source": listed.source if listed else None,
            "exploited_since": _midnight(listed.date_added) if listed else None,
            "patch_status": status,
        }
    )
    d = d.model_copy(update={"kev": kev is not None, "kev_due_date": due, "patch_status": status, "stale": False, "cve": cve})
    return d, page.archived_at


async def archive_expiring(session: AsyncSession, cutoff: datetime, now: datetime) -> int:
    """Store the page of every CVE whose last row on the board is older than `cutoff`. Runs in
    prune()'s transaction, before the delete. A CVE that fails is logged and skipped: its page is
    lost, the ingest run is not."""
    kept_item, kept_link = aliased(Item), aliased(ItemCve)
    still_on_board = exists(
        select(kept_link.cve_id)
        .join(kept_item, kept_item.id == kept_link.item_id)
        .where(kept_link.cve_id == ItemCve.cve_id, kept_item.last_event_at >= cutoff)
    )
    links = await session.execute(
        select(ItemCve.cve_id, ItemCve.item_id)
        .join(Item, Item.id == ItemCve.item_id)
        .where(Item.last_event_at < cutoff, Item.stream == Stream.main, ~still_on_board)
        .distinct(ItemCve.cve_id)
        .order_by(ItemCve.cve_id, Item.last_event_at.desc(), Item.id.desc())
    )
    pairs = links.all()
    if not pairs:
        return 0
    items = {
        i.id: i
        for i in await session.scalars(select(Item).where(Item.id.in_({p.item_id for p in pairs})).options(*LOAD))
    }
    ids = [p.cve_id for p in pairs]
    cves = {c.id: c for c in await session.scalars(select(Cve).where(Cve.id.in_(ids)))}
    msrc = {m.cve_id: m for m in await session.scalars(select(MsrcUpdate).where(MsrcUpdate.cve_id.in_(ids)))}
    done = 0
    for cve_id, item_id in pairs:
        try:
            item, cve = items[item_id], cves[cve_id]
            d = page_of(item, cve, msrc.get(cve_id))
            detail = d.model_copy(
                update={"excerpt": None, "cve": d.cve and d.cve.model_copy(update={"cpes": None, "references": None})}
            ).model_dump(mode="json")
            stmt = insert(CvePage).values(
                cve_id=cve_id,
                vendor_slug=item.vendor.slug if item.vendor else None,
                detail=detail,
                listed=bool(cve.description),
                first_seen_at=item.first_seen_at,
                last_event_at=item.last_event_at,
                archived_at=now,
            )
            async with session.begin_nested():
                await session.execute(
                    stmt.on_conflict_do_update(
                        index_elements=["cve_id"],
                        # Back on the board and off again: the newest story, the first date.
                        set_={
                            "first_seen_at": func.least(CvePage.first_seen_at, stmt.excluded.first_seen_at),
                            **{c: stmt.excluded[c] for c in ("vendor_slug", "detail", "listed", "last_event_at", "archived_at")},
                        },
                    )
                )
            done += 1
        except Exception:
            log.exception("cve pages: %s not archived", cve_id)
    log.info("cve pages: %d archived of %d leaving the board", done, len(pairs))
    return done
