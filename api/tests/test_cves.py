"""Vendor and product for a CVE: the rule /cves and /digest share (routers/cves.resolve_names).

The rule itself is tested without a database. The /cves endpoint is then run against a real
Postgres, as tests/test_db_article_cves.py does: a throwaway database on localhost, dropped in
tearDown, skipped when no local Postgres answers.

    cd api && python -m unittest discover -s tests
"""

import inspect
import os
import unittest
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from urllib.parse import urlsplit

from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from starlette.requests import Request

from app.models import Base, Category, Cve, Item, ItemCve, ItemSource, KevEntry, Source, Stream, Vendor
from app.routers.cves import Order, Sort, cves, resolve_names

ADMIN_URL = os.environ.get("TEST_PG_ADMIN_URL", "postgresql://darkwire:darkwire@localhost:5432/postgres")

KNOWN = {"microsoft": "Microsoft", "windows": "Microsoft", "paloaltonetworks": "Palo Alto Networks"}
WINDOWS_CPE = [{"criteria": "cpe:2.3:o:microsoft:windows_10_1607:*:*:*:*:*:*:*:*"}]


def _cve(cve_id="CVE-2026-1", cpes=None):
    return SimpleNamespace(id=cve_id, cpes=cpes)


class Rule(unittest.TestCase):
    def test_cpe_names_vendor_and_product_as_a_pair(self):
        self.assertEqual(resolve_names(_cve(cpes=WINDOWS_CPE), None, None, KNOWN, {}), ("Microsoft", "Windows 10 1607"))

    def test_cpe_wins_over_the_row_tag(self):
        google = SimpleNamespace(name="Google")  # a Google article about a Windows bug
        self.assertEqual(resolve_names(_cve(cpes=WINDOWS_CPE), None, google, KNOWN, {})[0], "Microsoft")

    def test_cna_when_no_cpe_has_a_product(self):
        cna = [{"affectedData": [{"vendor": "Acme Corp", "product": "Widget Server"}]}]
        self.assertEqual(resolve_names(_cve(), cna, None, KNOWN, {}), ("Acme Corp", "Widget Server"))
        wildcard = [{"criteria": "cpe:2.3:a:acme:*:*:*:*:*:*:*:*:*"}]
        self.assertEqual(resolve_names(_cve(cpes=wildcard), cna, None, KNOWN, {}), ("Acme Corp", "Widget Server"))

    def test_cna_placeholders_are_not_names(self):
        cna = [{"affectedData": [{"vendor": "n/a", "product": "n/a"}]}]
        self.assertEqual(resolve_names(_cve(), cna, None, KNOWN, {}), (None, None))

    def test_kev_when_neither_cpe_nor_cna_says(self):
        kev = {"CVE-2026-1": ("Rejetto", "HTTP File Server")}
        self.assertEqual(resolve_names(_cve(), None, None, KNOWN, kev), ("Rejetto", "HTTP File Server"))

    def test_kev_vendor_takes_the_seeded_name(self):
        kev = {"CVE-2026-1": ("Palo Alto Networks", "PAN-OS")}
        self.assertEqual(resolve_names(_cve(), None, None, KNOWN, kev), ("Palo Alto Networks", "PAN-OS"))

    def test_kev_casing_for_a_vendor_that_is_not_seeded(self):
        cpe = [{"criteria": "cpe:2.3:o:mikrotik:routeros:7.1:*:*:*:*:*:*:*"}]
        kev = {"CVE-2026-1": ("MikroTik", "RouterOS")}
        self.assertEqual(resolve_names(_cve(cpes=cpe), None, None, KNOWN, kev), ("MikroTik", "RouterOS"))

    def test_row_tag_only_when_nothing_else_says(self):
        tag = SimpleNamespace(name="Fortinet")
        self.assertEqual(resolve_names(_cve(), None, tag, KNOWN, {}), ("Fortinet", None))
        self.assertEqual(resolve_names(_cve(), None, None, KNOWN, {}), (None, None))


def _async(url: str) -> str:
    return "postgresql+asyncpg://" + url.split("://", 1)[1]


class Endpoint(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        if urlsplit(ADMIN_URL).hostname not in ("localhost", "127.0.0.1"):
            self.skipTest("TEST_PG_ADMIN_URL must point at localhost")
        self.name = f"darkwire_test_{uuid.uuid4().hex[:12]}"
        self.admin = create_async_engine(_async(ADMIN_URL), isolation_level="AUTOCOMMIT")
        try:
            async with self.admin.connect() as c:
                await c.execute(text(f'CREATE DATABASE "{self.name}"'))
        except Exception as e:
            await self.admin.dispose()
            self.skipTest(f"no local Postgres: {type(e).__name__}")
        self.engine = create_async_engine(_async(ADMIN_URL).rsplit("/", 1)[0] + "/" + self.name)
        async with self.engine.begin() as c:
            await c.run_sync(Base.metadata.create_all)
        self.Session = async_sessionmaker(self.engine, expire_on_commit=False)

    async def asyncTearDown(self):
        await self.engine.dispose()
        async with self.admin.connect() as c:
            await c.execute(text(f'DROP DATABASE IF EXISTS "{self.name}" WITH (FORCE)'))
        await self.admin.dispose()

    async def test_cves_names_each_cve_by_the_shared_rule(self):
        now = datetime.now(UTC)
        async with self.Session() as s:
            microsoft = Vendor(slug="microsoft", name="Microsoft", aliases=["Windows"])
            google = Vendor(slug="google", name="Google", aliases=["Chrome"])
            fortinet = Vendor(slug="fortinet", name="Fortinet", aliases=["FortiOS"])
            outlet = Source(name="Example News", feed_url="https://news.example/feed", stream=Stream.main)
            s.add_all([microsoft, google, fortinet, outlet])
            s.add_all([
                Cve(id="CVE-2026-0005", published_at=now - timedelta(hours=1), cpes=WINDOWS_CPE, base_score=8.8),
                Cve(id="CVE-2026-0004", published_at=now - timedelta(hours=2),
                    nvd_raw={"affected": [{"affectedData": [{"vendor": "Acme Corp", "product": "Widget Server"}]}]}),
                Cve(id="CVE-2026-0003", published_at=now - timedelta(hours=3), kev=True),
                Cve(id="CVE-2026-0002", published_at=now - timedelta(hours=4), exploited_source="ENISA"),
                Cve(id="CVE-2026-0001", published_at=now - timedelta(hours=5)),
            ])
            s.add(KevEntry(cve_id="CVE-2026-0003", vendor="Rejetto", product="HTTP File Server", date_added=now.date()))
            await s.flush()

            def row(headline, vendor, cve_id):
                url = f"https://news.example/{uuid.uuid4().hex}"
                return Item(headline=headline, primary_url=url, last_event_at=now, category=Category.news,
                            vendor_id=vendor.id if vendor else None, cve_id=cve_id,
                            sources=[ItemSource(source=outlet, url=url, title=headline, published_at=now)])

            rows = [row("Google finds a Windows bug", google, "CVE-2026-0005"), row("Acme flaw", None, "CVE-2026-0004"),
                    row("KEV addition", None, "CVE-2026-0003"), row("FortiOS flaw", fortinet, "CVE-2026-0002")]
            s.add_all(rows)
            await s.flush()
            s.add_all([ItemCve(item_id=r.id, cve_id=r.cve_id) for r in rows])
            await s.commit()

        scope = {"type": "http", "method": "GET", "path": "/cves", "headers": [], "query_string": b"", "client": ("127.0.0.1", 1)}
        async with self.Session() as s:
            out = await inspect.unwrap(cves)(
                Request(scope), sort=Sort.published, order=Order.desc, vendor=None, kev=None, exploited=None, q=None,
                limit=100, offset=0, session=s,
            )
        self.assertEqual(
            [(c.id, c.vendor_name, c.product) for c in out],
            [
                ("CVE-2026-0005", "Microsoft", "Windows 10 1607"),  # CPE, not the row's Google tag
                ("CVE-2026-0004", "Acme Corp", "Widget Server"),  # the CNA's affected list
                ("CVE-2026-0003", "Rejetto", "HTTP File Server"),  # the KEV catalog
                ("CVE-2026-0002", "Fortinet", None),  # only the row's tag is known
                ("CVE-2026-0001", None, None),  # on no row, no data
            ],
        )
        self.assertEqual(out[0].vendor.slug, "google")  # the row's tag is still reported as the tag
        self.assertEqual((out[0].cvss, out[2].kev, out[3].item_id is not None, out[4].item_id), (8.8, True, True, None))
        self.assertEqual([c.exploited_source for c in out], [None, None, None, "ENISA", None])
        for wanted, ids in ((True, ["CVE-2026-0003", "CVE-2026-0002"]), (False, ["CVE-2026-0005", "CVE-2026-0004", "CVE-2026-0001"])):
            async with self.Session() as s:
                got = await inspect.unwrap(cves)(
                    Request(scope), sort=Sort.published, order=Order.desc, vendor=None, kev=None, exploited=wanted, q=None,
                    limit=100, offset=0, session=s,
                )
            self.assertEqual([c.id for c in got], ids)  # KEV counts as exploited too


if __name__ == "__main__":
    unittest.main()
