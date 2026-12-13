"""GET /digest: the key check, the rate limit, and both CVE windows against a real Postgres.

The auth tests need no database (the session is replaced by one that returns no rows). The data
test follows tests/test_db_article_cves.py: a throwaway database on localhost, dropped in
tearDown, skipped when no local Postgres answers.

    cd api && python -m unittest discover -s tests
"""

import os
import unittest
import uuid
from datetime import UTC, datetime, timedelta
from unittest import mock
from urllib.parse import urlsplit

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app import config, throttle
from app.db import get_session
from app.main import app
from app.models import Base, Category, Cve, Item, ItemCve, ItemSource, KevEntry, Source, Stream, Vendor

KEY = "test-digest-key"
ADMIN_URL = os.environ.get("TEST_PG_ADMIN_URL", "postgresql://darkwire:darkwire@localhost:5432/postgres")


class _NoRows:
    def all(self):
        return []


class _EmptySession:
    """Stands in for the database: every query returns no rows."""

    async def scalars(self, *_a, **_k):
        return _NoRows()

    async def execute(self, *_a, **_k):
        return _NoRows()


async def _empty_session():
    yield _EmptySession()


def _settings(key: str | None):
    return mock.patch.object(config.get_settings(), "digest_api_key", key)


class Auth(unittest.TestCase):
    def setUp(self):
        app.dependency_overrides[get_session] = _empty_session
        throttle.limiter.reset()
        self.client = TestClient(app)  # no lifespan: nothing is seeded or scheduled

    def tearDown(self):
        app.dependency_overrides.clear()
        throttle.limiter.reset()

    def test_401_without_key(self):
        with _settings(KEY):
            r = self.client.get("/digest")
        self.assertEqual(r.status_code, 401)
        self.assertNotIn("articles", r.text)

    def test_401_with_wrong_key(self):
        with _settings(KEY):
            r = self.client.get("/digest", headers={"X-API-Key": KEY + "x"})
        self.assertEqual(r.status_code, 401)

    def test_401_when_no_key_is_configured(self):
        with _settings(None):
            r = self.client.get("/digest", headers={"X-API-Key": ""})
            self.assertEqual(r.status_code, 401)
            r = self.client.get("/digest", headers={"X-API-Key": "anything"})
            self.assertEqual(r.status_code, 401)

    def test_200_with_key(self):
        with _settings(KEY):
            r = self.client.get("/digest", headers={"X-API-Key": KEY})
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(set(body), {"generated_at", "window_hours", "articles", "cves"})
        self.assertEqual(body["window_hours"], 24)
        self.assertEqual(body["articles"], [])
        self.assertEqual(body["cves"], [])

    def test_field_names_only_grow(self):
        """The n8n workflow reads these names: new fields may be added, none renamed or removed."""
        from app.schemas import DigestArticle, DigestCve

        self.assertLessEqual({"id", "title", "source", "url", "published_at", "vendor", "severity", "cve_ids", "summary"},
                             set(DigestArticle.model_fields))
        self.assertLessEqual({"id", "published_at", "vendor", "product", "cvss_score", "cvss_vector", "in_kev", "epss"},
                             set(DigestCve.model_fields))

    def test_hours_bounds(self):
        with _settings(KEY):
            h = {"X-API-Key": KEY}
            self.assertEqual(self.client.get("/digest?hours=168", headers=h).json()["window_hours"], 168)
            self.assertEqual(self.client.get("/digest?hours=169", headers=h).status_code, 422)
            self.assertEqual(self.client.get("/digest?hours=0", headers=h).status_code, 422)

    def test_rate_limit_per_key(self):
        with _settings(KEY):
            h = {"X-API-Key": KEY}
            codes = [self.client.get("/digest", headers=h).status_code for _ in range(31)]
        self.assertEqual(codes[:30], [200] * 30)
        self.assertEqual(codes[30], 429)

    def test_window_values(self):
        with _settings(KEY):
            h = {"X-API-Key": KEY}
            self.assertEqual(self.client.get("/digest?window=board", headers=h).status_code, 200)
            self.assertEqual(self.client.get("/digest?window=nvd", headers=h).status_code, 200)
            self.assertEqual(self.client.get("/digest?window=other", headers=h).status_code, 422)

    def test_not_in_openapi(self):
        self.assertNotIn("/digest", app.openapi()["paths"])


def _async(url: str) -> str:
    return "postgresql+asyncpg://" + url.split("://", 1)[1]


class Data(unittest.IsolatedAsyncioTestCase):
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

    async def _seed(self):
        """Rows and CVEs around a 24h window. Returns nothing; names say what each is for."""
        now = self.now = datetime.now(UTC)
        async with self.Session() as s:
            vendor = Vendor(slug="fortinet", name="Fortinet", aliases=["FortiOS"])
            outlet = Source(name="Example News", feed_url="https://news.example/feed", stream=Stream.main)
            other = Source(name="Elsewhere Daily", feed_url="https://else.example/feed", stream=Stream.elsewhere)
            s.add_all([vendor, outlet, other])
            s.add_all([
                # NVD published it 3h ago; on a 2h-old row and a 20h-old row (two rows, one CVE).
                Cve(id="CVE-2026-0001", published_at=now - timedelta(hours=3), base_score=9.8,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", kev=True, epss=0.42,
                    cpes=[{"criteria": "cpe:2.3:o:fortinet:fortios:7.4.0:*:*:*:*:*:*:*"}]),
                # NVD published it 1h ago; on the 2h-old row.
                Cve(id="CVE-2026-0002", published_at=now - timedelta(hours=1)),
                # Old at NVD (30 days), back in the news on a 4h-old row.
                Cve(id="CVE-2025-9999", published_at=now - timedelta(days=30), base_score=5.0),
                # NVD has not published it (no date); on the 4h-old row.
                Cve(id="CVE-2026-0003"),
                # NVD published it 2h ago, but its only row is 100h old.
                Cve(id="CVE-2026-0004", published_at=now - timedelta(hours=2)),
            ])
            s.add(KevEntry(cve_id="CVE-2026-0002", vendor="Acme", product="Widget", date_added=now.date()))
            await s.flush()

            def row(headline, hours_ago, **kw):
                url = f"https://news.example/{uuid.uuid4().hex}"
                at = now - timedelta(hours=hours_ago)
                src = kw.pop("src", outlet)
                kw.setdefault("category", Category.news)
                return Item(headline=headline, primary_url=url, last_event_at=at,
                            sources=[ItemSource(source=src, url=url, title=headline, published_at=at)], **kw)

            new = row("FortiOS flaw exploited", 2, vendor_id=vendor.id, cve_id="CVE-2026-0001",
                      severity="critical", summary="Attackers exploit a FortiOS flaw.",
                      cvss=9.8, kev=True, category=Category.vulnerability)
            again = row("Old flaw back in the news", 4, exploited=True)
            plain = row("Plain news", 5, summary="")
            follow_up = row("FortiOS follow-up", 20, vendor_id=vendor.id)
            old = row("Last week", 100)
            rail = row("Policy piece", 1, stream=Stream.elsewhere, src=other)
            s.add_all([new, again, plain, follow_up, old, rail])
            await s.flush()
            s.add_all([
                ItemCve(item_id=new.id, cve_id="CVE-2026-0002", position=1),
                ItemCve(item_id=new.id, cve_id="CVE-2026-0001", position=0),
                ItemCve(item_id=follow_up.id, cve_id="CVE-2026-0001", position=0),
                ItemCve(item_id=again.id, cve_id="CVE-2025-9999", position=0),
                ItemCve(item_id=again.id, cve_id="CVE-2026-0003", position=1),
                ItemCve(item_id=old.id, cve_id="CVE-2026-0004", position=0),
            ])
            await s.commit()

    async def _digest(self, **params):
        """Call the endpoint inside a read-only transaction: any write would raise."""
        from starlette.requests import Request

        from app.routers.digest import Window, digest

        params.setdefault("hours", 24)
        params["window"] = Window(params.get("window", "board"))
        scope = {"type": "http", "method": "GET", "path": "/digest", "headers": [(b"x-api-key", KEY.encode())],
                 "query_string": b"", "client": ("127.0.0.1", 1)}
        async with self.Session() as s, s.begin():
            await s.execute(text("SET TRANSACTION READ ONLY"))
            with _settings(KEY):
                return await digest.__wrapped__(Request(scope), session=s, **params)

    async def test_articles_in_window_newest_first(self):
        await self._seed()
        out = await self._digest()
        self.assertEqual([a.title for a in out.articles],
                         ["FortiOS flaw exploited", "Old flaw back in the news", "Plain news", "FortiOS follow-up"])
        a = out.articles[0]
        self.assertEqual((a.source, a.vendor, a.severity.value), ("Example News", "Fortinet", "critical"))
        self.assertEqual(a.cve_ids, ["CVE-2026-0001", "CVE-2026-0002"])
        self.assertEqual(a.summary, "Attackers exploit a FortiOS flaw.")
        self.assertEqual((a.vendor_slug, a.category.value, a.in_kev, a.exploited, a.cvss_score),
                         ("fortinet", "vulnerability", True, False, 9.8))
        plain = out.articles[2]
        self.assertIsNone(plain.summary)
        self.assertEqual(plain.cve_ids, [])
        # A plain news row has no vendor tag and no CVE: the fields are empty, not missing.
        self.assertEqual((plain.vendor, plain.vendor_slug, plain.severity, plain.category.value, plain.in_kev,
                          plain.exploited, plain.cvss_score), (None, None, None, "news", False, False, None))
        self.assertTrue(out.articles[1].exploited)
        self.assertEqual(len((await self._digest(hours=168)).articles), 5)

    async def test_window_board_is_the_default_and_goes_by_row_time(self):
        await self._seed()
        out = await self._digest()
        # Newest linked row first (2h, 2h, 4h, 4h), ties by id descending. CVE-2026-0001 is on two
        # rows and appears once. CVE-2025-9999 is 30 days old at NVD and is in; CVE-2026-0003 has
        # no NVD date and is in; CVE-2026-0004 was published 2h ago but its row is 100h old: out.
        self.assertEqual([c.id for c in out.cves],
                         ["CVE-2026-0002", "CVE-2026-0001", "CVE-2026-0003", "CVE-2025-9999"])
        by_id = {c.id: c for c in out.cves}
        self.assertEqual(by_id["CVE-2025-9999"].published_at, self.now - timedelta(days=30))
        self.assertEqual(by_id["CVE-2025-9999"].cvss_score, 5.0)
        self.assertIsNone(by_id["CVE-2026-0003"].published_at)
        scored = by_id["CVE-2026-0001"]
        self.assertEqual((scored.vendor, scored.product, scored.cvss_score, scored.in_kev, scored.epss),
                         ("Fortinet", "FortiOS", 9.8, True, 0.42))
        self.assertEqual((by_id["CVE-2026-0002"].vendor, by_id["CVE-2026-0002"].product), ("Acme", "Widget"))
        # vendor_slug only for a seeded vendor: Fortinet is, Acme (from the KEV catalog) is not.
        self.assertEqual((scored.vendor_slug, by_id["CVE-2026-0002"].vendor_slug), ("fortinet", None))
        # A 3h window drops the 4h-old row's CVEs and still lists the twice-linked one once.
        self.assertEqual([c.id for c in (await self._digest(hours=3)).cves], ["CVE-2026-0002", "CVE-2026-0001"])
        # A week takes in the 100h-old row too.
        self.assertIn("CVE-2026-0004", [c.id for c in (await self._digest(hours=168)).cves])

    async def test_window_nvd_goes_by_nvd_publish_date(self):
        await self._seed()
        out = await self._digest(window="nvd")
        # By NVD date, newest first (1h, 2h, 3h). The old-at-NVD CVE on a new row is out, the
        # undated one is out, and the one on a 100h-old row is in. The twice-linked one is once.
        self.assertEqual([c.id for c in out.cves], ["CVE-2026-0002", "CVE-2026-0004", "CVE-2026-0001"])
        kev_only = out.cves[0]
        self.assertEqual((kev_only.cvss_score, kev_only.cvss_vector, kev_only.epss, kev_only.in_kev), (None, None, None, False))
        self.assertTrue(all(c.published_at is not None for c in out.cves))


if __name__ == "__main__":
    unittest.main()
