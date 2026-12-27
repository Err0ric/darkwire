"""Lasting CVE pages (app/cve_pages.py) against a real Postgres, in a throwaway database: what
prune() stores, what the page shows afterwards, and what the sitemap and vendor lists hold.

Same database rules as test_db_article_cves.py (localhost only, created and dropped per test,
skipped when no local Postgres answers).
"""

import json
import unittest
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from unittest.mock import patch

import httpx
from sqlalchemy import func, select

from app import cve_pages
from app.db import get_session
from app.ingest import RETENTION, prune
from app.main import app
from app.models import (
    Category, Cve, CvePage, ExploitedEntry, Item, ItemCve, ItemSource, KevEntry, PatchStatus, Severity, Source, Stream,
    Vendor,
)
from tests import test_db_article_cves as db

NOW = datetime(2026, 12, 27, 12, tzinfo=UTC)
OLD = NOW - RETENTION - timedelta(hours=1)
MAIN, SECOND, BARE = "CVE-2026-10001", "CVE-2026-10002", "CVE-2026-10003"


class CvePages(unittest.IsolatedAsyncioTestCase):
    _drop = db.LivePath._drop

    async def asyncSetUp(self):
        await db.LivePath.asyncSetUp(self)

        async def session():
            async with self.Session() as s:
                yield s

        app.dependency_overrides[get_session] = session
        self.addCleanup(app.dependency_overrides.clear)
        self.http = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
        self.addAsyncCleanup(self.http.aclose)
        async with self.Session() as s:
            self.source = Source(name="BleepingComputer", feed_url="https://test.invalid/feed", stream=Stream.main)
            self.vendor = Vendor(slug="fortinet", name="Fortinet", aliases=[])
            s.add_all([self.source, self.vendor])
            s.add_all([
                Cve(id=MAIN, description="Main flaw.", base_score=Decimal("9.8"), base_severity=Severity.critical,
                    epss=0.4, patch_status=PatchStatus.no_fix, affected="FortiOS before 7.6.5", fetched_at=NOW,
                    references=[{"url": "https://ref.invalid"}], cpes=[{"criteria": "x"}], nvd_raw={"big": "x" * 9000}),
                Cve(id=SECOND, description="Second flaw.", base_score=Decimal("5.4"), base_severity=Severity.medium, fetched_at=NOW),
                Cve(id=BARE),
            ])
            await s.commit()

    async def _story(self, headline, at, cves, facts=None):
        async with self.Session() as s:
            item = Item(
                stream=Stream.main, headline=headline, primary_url=f"https://test.invalid/{abs(hash((headline, at)))}",
                category=Category.vulnerability, vendor_id=self.vendor.id, cve_id=cves[0], cvss=Decimal("9.8"),
                severity=Severity.critical, patch_status=PatchStatus.no_fix, summary="Ours.", facts=facts,
                first_seen_at=at, last_event_at=at, last_event_kind="published",
            )
            s.add(item)
            await s.flush()
            s.add(ItemSource(item_id=item.id, source_id=self.source.id, url=item.primary_url, title=headline,
                             excerpt="The outlet's own words.", published_at=at))
            s.add_all(ItemCve(item_id=item.id, cve_id=c, position=i) for i, c in enumerate(cves))
            await s.commit()
            return item.id

    async def _prune(self, now=NOW):
        async with self.Session() as s:
            dropped = await prune(s, now)
            await s.commit()
            return dropped

    async def _page(self, cve):
        return await self.http.get(f"/cve-pages/{cve}")

    async def test_a_page_outlives_the_board(self):
        await self._story("Fortinet flaw", OLD, [MAIN, SECOND, BARE], facts={"public_poc": {"quote": "poc"}})
        before = (await self._page(MAIN)).json()
        self.assertIsNone(before["archived_at"])
        self.assertEqual(await self._prune(), 1)
        async with self.Session() as s:
            self.assertEqual(await s.scalar(select(func.count()).select_from(Item)), 0)
            self.assertEqual(await s.scalar(select(func.count()).select_from(Cve)), 0)
            stored = (await s.get(CvePage, MAIN)).detail
        self.assertLess(len(json.dumps(stored)), 4000)
        self.assertIsNone(stored["excerpt"])
        self.assertIsNone(stored["cve"]["references"])

        after = (await self._page(MAIN.lower())).json()
        self.assertIsNotNone(after["archived_at"])
        for field in ("headline", "summary", "cvss", "severity", "sources", "vendor", "cve_id", "poc"):
            self.assertEqual(after["item"][field], before["item"][field], field)
        self.assertEqual(after["item"]["cve"]["affected"], "FortiOS before 7.6.5")
        # "No fix" is not repeated once nobody checks it any more.
        self.assertEqual(before["item"]["patch_status"], "no_fix")
        self.assertEqual(after["item"]["patch_status"], "unverified")
        self.assertEqual(after["item"]["cve"]["patch_status"], "unverified")

    async def test_each_cve_of_a_row_shows_its_own_data(self):
        await self._story("Two Fortinet flaws", NOW, [MAIN, SECOND], facts={"public_poc": {"quote": "poc"}})
        for _ in ("on the board", "archived"):
            item = (await self._page(SECOND)).json()["item"]
            self.assertEqual((item["cve_id"], item["cvss"], item["severity"]), (SECOND, 5.4, "medium"))
            self.assertEqual(item["cve"]["description"], "Second flaw.")
            self.assertFalse(item["poc"])
            await self._prune(NOW + RETENTION + timedelta(days=1))

    async def test_kev_and_exploited_are_todays(self):
        await self._story("Fortinet flaw", OLD, [MAIN])
        await self._prune()
        self.assertFalse((await self._page(MAIN)).json()["item"]["kev"])
        async with self.Session() as s:
            s.add(KevEntry(cve_id=MAIN, date_added=date(2027, 1, 5), due_date=date(2027, 1, 26)))
            s.add(ExploitedEntry(cve_id=MAIN, source="ENISA", date_added=date(2027, 1, 4)))
            await s.commit()
        item = (await self._page(MAIN)).json()["item"]
        self.assertTrue(item["kev"] and item["cve"]["kev"])
        self.assertTrue(item["kev_due_date"].startswith("2027-01-26"))
        self.assertEqual(item["cve"]["exploited_source"], "ENISA")

    async def test_a_cve_still_on_the_board_is_not_archived(self):
        await self._story("Old story", OLD, [MAIN])
        await self._story("New story", NOW, [MAIN])
        await self._prune()
        async with self.Session() as s:
            self.assertEqual(await s.scalar(select(func.count()).select_from(CvePage)), 0)
        self.assertEqual((await self._page(MAIN)).json()["item"]["headline"], "New story")

    async def test_back_on_the_board_then_off_again(self):
        await self._story("First story", OLD, [MAIN])
        await self._prune()
        async with self.Session() as s:
            s.add(Cve(id=MAIN, description="Main flaw."))
            await s.commit()
        await self._story("Second story", NOW, [MAIN])
        live = (await self._page(MAIN)).json()
        self.assertEqual((live["item"]["headline"], live["archived_at"]), ("Second story", None))
        # One line in the sitemap, and not under the vendor's earlier CVEs while it is on the board.
        self.assertEqual([r["id"] for r in (await self.http.get("/cve-pages")).json()], [MAIN])
        self.assertEqual((await self.http.get("/vendors/fortinet/archive")).json(), [])
        await self._prune(NOW + RETENTION + timedelta(days=1))
        async with self.Session() as s:
            page = await s.get(CvePage, MAIN)
        self.assertEqual((page.detail["headline"], page.first_seen_at), ("Second story", OLD))

    async def test_index_and_vendor_list(self):
        await self._story("Archived story", OLD, [MAIN, BARE])
        await self._prune()
        async with self.Session() as s:
            s.add(Cve(id=SECOND, description="Second flaw."))
            await s.commit()
        await self._story("Live story", NOW, [SECOND])
        refs = (await self.http.get("/cve-pages")).json()
        # Newest first; the CVE NVD does not describe has a page but no line.
        self.assertEqual([r["id"] for r in refs], [SECOND, MAIN])
        self.assertEqual((await self._page(BARE)).status_code, 200)
        archive = (await self.http.get("/vendors/fortinet/archive")).json()
        self.assertEqual([a["id"] for a in archive], [BARE, MAIN])
        self.assertEqual((archive[1]["headline"], archive[1]["cvss"], archive[1]["kev"]), ("Archived story", 9.8, False))

    async def test_unknown_and_malformed_are_404(self):
        for cve in ("CVE-2020-9999", "nope", "CVE-2026-1' OR 1=1", "CVE-2026-10001x"):
            self.assertEqual((await self._page(cve)).status_code, 404, cve)

    async def test_one_failure_loses_one_page_not_the_run(self):
        await self._story("Story A", OLD, [MAIN])
        await self._story("Story B", OLD, [SECOND])
        real = cve_pages.page_of

        def broken(item, cve, msrc):
            if cve.id == MAIN:
                raise ValueError("boom")
            return real(item, cve, msrc)

        with patch.object(cve_pages, "page_of", broken), self.assertLogs("app.cve_pages", "ERROR"):
            self.assertEqual(await self._prune(), 2)
        self.assertEqual((await self._page(MAIN)).status_code, 404)
        self.assertEqual((await self._page(SECOND)).status_code, 200)
