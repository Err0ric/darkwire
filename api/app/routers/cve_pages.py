import re
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import cve_pages
from app.db import get_session
from app.models import Cve, CvePage, Item, ItemCve, KevEntry, Stream
from app.schemas import ArchivedCve, CvePageOut, CvePageRef
from app.throttle import cap, is_server_render, limiter, read_limit

router = APIRouter(tags=["cve pages"])

CVE_ID = re.compile(r"CVE-\d{4}-\d{4,19}")
MAX_REFS = 45_000  # a sitemap file holds at most 50,000 addresses

# The whole list in one answer: few calls a minute, except for the site's own server renders.
index_limit = limiter.limit("10/minute", exempt_when=is_server_render)

on_board = exists(select(ItemCve.cve_id).where(ItemCve.cve_id == CvePage.cve_id))


@router.get("/cve-pages", response_model=list[CvePageRef])
@index_limit
async def index(request: Request, session: AsyncSession = Depends(get_session)) -> list[CvePageRef]:
    """Every CVE with a page worth listing in the sitemap, newest first: on the board or archived,
    and described by NVD (without that the page says little more than the headline)."""
    refs: dict[str, datetime] = {}
    board = await session.execute(
        select(ItemCve.cve_id, func.max(Item.last_event_at).label("at"))
        .join(Item, Item.id == ItemCve.item_id)
        .join(Cve, Cve.id == ItemCve.cve_id)
        .where(Item.stream == Stream.main, Cve.description.is_not(None), Cve.description != "")
        .group_by(ItemCve.cve_id)
    )
    for cve_id, at in board:
        refs[cve_id] = at
    stored = await session.execute(
        select(CvePage.cve_id, CvePage.last_event_at)
        .where(CvePage.listed.is_(True), ~on_board)
        .order_by(CvePage.last_event_at.desc())
        .limit(MAX_REFS)
    )
    for cve_id, at in stored:
        refs[cve_id] = at
    newest = sorted(refs.items(), key=lambda r: (r[1], r[0]), reverse=True)[:MAX_REFS]
    return [CvePageRef(id=i, updated_at=at) for i, at in newest]


@router.get("/cve-pages/{cve_id}", response_model=CvePageOut)
@read_limit
async def page(request: Request, cve_id: str, session: AsyncSession = Depends(get_session)) -> CvePageOut:
    cve_id = cve_id.upper()
    if not CVE_ID.fullmatch(cve_id):
        raise HTTPException(404, "no page for this CVE")
    item = await cve_pages.live(session, cve_id)
    if item is not None:
        return CvePageOut(item=item, archived_at=None)
    stored = await cve_pages.archived(session, cve_id)
    if stored is None:
        raise HTTPException(404, "no page for this CVE")
    return CvePageOut(item=stored[0], archived_at=stored[1])


@router.get("/vendors/{slug}/archive", response_model=list[ArchivedCve])
@read_limit
async def vendor_archive(
    request: Request, slug: str, limit: int = Query(50, ge=1, le=100), session: AsyncSession = Depends(get_session)
) -> list[ArchivedCve]:
    """A vendor's CVEs that have left the board, newest first: the links on its page."""
    rows = await session.execute(
        select(
            CvePage.cve_id, CvePage.last_event_at,
            CvePage.detail["headline"].astext.label("headline"),
            CvePage.detail["cvss"].astext.label("cvss"),
            KevEntry.cve_id.label("kev"),
        )
        .outerjoin(KevEntry, KevEntry.cve_id == CvePage.cve_id)
        .where(CvePage.vendor_slug == slug, ~on_board)
        .order_by(CvePage.last_event_at.desc(), CvePage.cve_id.desc())
        .limit(cap(request, limit))
    )
    return [
        ArchivedCve(
            id=r.cve_id, headline=r.headline, cvss=float(r.cvss) if r.cvss is not None else None,
            kev=r.kev is not None, last_event_at=r.last_event_at,
        )
        for r in rows
    ]
