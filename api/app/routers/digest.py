"""GET /digest: the board's last N hours as one JSON document, for the owner's own tools.

Private: needs X-API-Key matching DIGEST_API_KEY (app/throttle.py), is left out of the OpenAPI
schema, and has its own rate limit. Read-only: two SELECTs and their lookups, nothing written.
"""

from datetime import UTC, datetime, timedelta
from enum import Enum

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db import get_session
from app.models import Cve, Item, ItemCve, ItemSource, Stream, Vendor
from app.routers.cves import kev_vendor_products, known_vendors, resolve_names
from app.schemas import Digest, DigestArticle, DigestCve
from app.throttle import digest_limit, require_digest

router = APIRouter(tags=["digest"])

MAX_ROWS = 200


class Window(str, Enum):
    """Which time puts a CVE inside the window."""

    board = "board"  # the time of a board row it is linked to: an old CVE back in the news counts
    nvd = "nvd"  # NVD's publish date


def _primary_source(item: Item) -> str | None:
    """The outlet of the row's primary article, else of its earliest one."""
    for s in item.sources:
        if s.url == item.primary_url:
            return s.source.name
    return item.sources[0].source.name if item.sources else None


@router.get("/digest", response_model=Digest, include_in_schema=False)
@digest_limit
async def digest(
    request: Request,
    hours: int = Query(24, ge=1, le=168),
    window: Window = Window.board,
    session: AsyncSession = Depends(get_session),
) -> Digest:
    require_digest(request)
    now = datetime.now(UTC)
    since = now - timedelta(hours=hours)

    # Articles: main-stream board rows whose row time falls in the window, newest first.
    items = (
        await session.scalars(
            select(Item)
            .where(Item.stream == Stream.main, Item.last_event_at >= since, Item.sources.any())
            .options(selectinload(Item.vendor), selectinload(Item.sources).selectinload(ItemSource.source))
            .order_by(Item.last_event_at.desc(), Item.id.desc())
            .limit(MAX_ROWS)
        )
    ).all()
    cve_ids: dict[int, list[str]] = {}
    if items:
        links = await session.execute(
            select(ItemCve.item_id, ItemCve.cve_id)
            .where(ItemCve.item_id.in_([i.id for i in items]))
            .order_by(ItemCve.item_id, ItemCve.position)
        )
        for item_id, cve_id in links.all():
            cve_ids.setdefault(item_id, []).append(cve_id)
    articles = [
        DigestArticle(
            id=i.id,
            title=i.headline,
            source=_primary_source(i),
            url=i.primary_url,
            published_at=i.last_event_at,
            vendor=i.vendor.name if i.vendor else None,
            severity=i.severity,
            cve_ids=cve_ids.get(i.id, []),
            summary=i.summary or None,  # "" means the model declined or its output was discarded
            vendor_slug=i.vendor.slug if i.vendor else None,
            category=i.category,
            in_kev=i.kev,
            exploited=i.exploited,
            cvss_score=float(i.cvss) if i.cvss is not None else None,
        )
        for i in items
    ]

    # CVEs, each once however many rows link to it. Vendor and product come from the same rule
    # as /cves (CPE, else the CNA, else KEV, else the tag of the newest row linked to it).
    latest = (
        select(ItemCve.cve_id, Item.vendor_id)
        .join(Item, Item.id == ItemCve.item_id)
        .distinct(ItemCve.cve_id)
        .order_by(ItemCve.cve_id, Item.last_event_at.desc())
        .subquery()
    )
    stmt = (
        select(Cve, Vendor, Cve.nvd_raw["affected"].label("cna"))
        .outerjoin(latest, latest.c.cve_id == Cve.id)
        .outerjoin(Vendor, Vendor.id == latest.c.vendor_id)
    )
    if window == Window.board:
        # Linked to a main-stream row whose time is in the window, newest row first. NVD's date
        # plays no part, so a CVE NVD has not published yet is included (published_at null).
        in_window = (
            select(ItemCve.cve_id, func.max(Item.last_event_at).label("row_time"))
            .join(Item, Item.id == ItemCve.item_id)
            .where(Item.stream == Stream.main, Item.last_event_at >= since)
            .group_by(ItemCve.cve_id)
            .subquery()
        )
        stmt = stmt.join(in_window, in_window.c.cve_id == Cve.id).order_by(in_window.c.row_time.desc(), Cve.id.desc())
    else:
        # On the board and published by NVD inside the window, newest first.
        stmt = stmt.where(Cve.published_at >= since).order_by(Cve.published_at.desc(), Cve.id.desc())
    rows = (await session.execute(stmt.limit(MAX_ROWS))).all()
    cves = []
    if rows:
        known = await known_vendors(session)
        kev_names = await kev_vendor_products(session, [c.id for c, *_ in rows])
        slugs = {name: slug for name, slug in (await session.execute(select(Vendor.name, Vendor.slug))).all()}
        for cve, row_vendor, cna in rows:
            vendor_name, product = resolve_names(cve, cna, row_vendor, known, kev_names)
            cves.append(
                DigestCve(
                    id=cve.id,
                    published_at=cve.published_at,
                    vendor=vendor_name,
                    product=product,
                    cvss_score=float(cve.base_score) if cve.base_score is not None else None,
                    cvss_vector=cve.cvss_vector,
                    in_kev=cve.kev,
                    epss=cve.epss,
                    vendor_slug=slugs.get(vendor_name) if vendor_name else None,
                )
            )

    return Digest(generated_at=now, window_hours=hours, articles=articles, cves=cves)
