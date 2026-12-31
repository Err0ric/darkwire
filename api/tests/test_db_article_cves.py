"""The live path of app/article_cves.py against a real Postgres, in a throwaway database.

Each run creates its own database (darkwire_test_<random>) on the local server, builds the schema
from the models, and drops the database in tearDown whatever the code under test committed. It
never touches the app's database, and refuses any host but localhost. Skipped when no local
Postgres answers (docker compose up -d).

    cd api && python -m unittest discover -s tests
    TEST_PG_ADMIN_URL=postgresql://user:pass@localhost:5432/postgres   # optional
"""

import os
import unittest
import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import urlsplit

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.orm import selectinload

from app import article_cves, enrich
from app.models import Base, Category, Cve, Item, ItemCve, ItemSource, KevEntry, Source, Stream

ADMIN_URL = os.environ.get("TEST_PG_ADMIN_URL", "postgresql://darkwire:darkwire@localhost:5432/postgres")


def _async(url: str) -> str:
    return "postgresql+asyncpg://" + url.split("://", 1)[1]


class LivePath(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        if urlsplit(ADMIN_URL).hostname not in ("localhost", "127.0.0.1"):
            self.skipTest("TEST_PG_ADMIN_URL must point at localhost")
        self.name = f"darkwire_test_{uuid.uuid4().hex[:12]}"
        self.admin = create_async_engine(_async(ADMIN_URL), isolation_level="AUTOCOMMIT")
        try:
            async with self.admin.connect() as c:
                await c.execute(text(f'CREATE DATABASE "{self.name}"'))
        except Exception as e:  # no local Postgres
            await self.admin.dispose()
            self.skipTest(f"no local Postgres: {e}")
        self.addAsyncCleanup(self._drop)
        base = ADMIN_URL.rsplit("/", 1)[0]
        self.engine = create_async_engine(_async(f"{base}/{self.name}"))
        async with self.engine.begin() as c:
            await c.run_sync(Base.metadata.create_all)
        self.Session = async_sessionmaker(self.engine, expire_on_commit=False)

    async def _drop(self):
        # Runs even when the test failed or the code under test committed.
        if getattr(self, "engine", None):
            await self.engine.dispose()
        async with self.admin.connect() as c:
            await c.execute(text(f'DROP DATABASE IF EXISTS "{self.name}" WITH (FORCE)'))
        await self.admin.dispose()

    async def _row(self, s, source, headline, at, cves=(), excerpt=None):
        for c in cves:
            await s.merge(Cve(id=c))
        await s.flush()
        item = Item(stream=Stream.main, headline=headline, primary_url=f"https://test.invalid/{uuid.uuid4().hex}",
                    category=Category.news, last_event_at=at, last_event_kind="published", cve_id=cves[0] if cves else None)
        s.add(item)
        await s.flush()
        s.add(ItemSource(item_id=item.id, source_id=source.id, url=item.primary_url, title=headline, excerpt=excerpt, published_at=at))
        for i, c in enumerate(cves):
            s.add(ItemCve(item_id=item.id, cve_id=c, position=i))
        await s.flush()
        return item

    async def _load(self, s, ids):
        return list((await s.scalars(select(Item).where(Item.id.in_(ids)).options(selectinload(Item.sources)))).all())

    async def test_live_path_rules(self):
        now = datetime.now(UTC)
        t0 = now - timedelta(days=1)
        async with self.Session() as s:
            src = Source(name="BleepingComputer", feed_url="https://test.invalid/feed", stream=Stream.main)
            s.add(src)
            await s.flush()
            citrix = await self._row(s, src, "Two Citrix zero-days exploited", t0, ["CVE-2026-88771"],
                                     excerpt="Attackers exploit CVE-2026-88771 in NetScaler.")
            # An old CVE the next article mentions for context (NVD date stored: no network lookup).
            s.add(Cve(id="CVE-2024-3400", published_at=datetime(2024, 4, 12, tzinfo=UTC)))
            later = await self._row(s, src, "CISA orders feds to patch exploited Citrix flaws", t0 + timedelta(hours=22))
            recap = await self._row(s, src, "Weekly Recap: Citrix Exploits", t0 + timedelta(hours=23))
            # A multi-story article: SharePoint and MikroTik CVEs (vendors from the KEV catalog).
            mikrotik = await self._row(s, src, "MikroTrick chain takes over MikroTik routers", t0, ["CVE-2026-67279"])
            multi = await self._row(s, src, "SharePoint RCE and MikroTik RouterOS flaws exploited", t0 + timedelta(hours=5))
            s.add_all([
                KevEntry(cve_id="CVE-2026-65660", vendor="Microsoft", product="SharePoint", date_added=now.date()),
                KevEntry(cve_id="CVE-2026-67279", vendor="MikroTik", product="RouterOS", date_added=now.date()),
            ])
            await s.commit()
            ids = {k: v.id for k, v in dict(citrix=citrix, later=later, recap=recap, mikrotik=mikrotik, multi=multi).items()}

        async with self.Session() as s:
            items = await self._load(s, [ids["later"], ids["recap"], ids["multi"]])
            fetched = {}
            for i in items:
                body = {
                    ids["later"]: (
                        "Agencies must patch CVE-2026-88771 by Wednesday.\nThe order covers NetScaler ADC.\n"
                        "It recalls CVE-2024-3400, exploited last year."  # third paragraph, once: context
                    ),
                    ids["recap"]: "This week: CVE-2026-88771 in Citrix.",
                    ids["multi"]: "Attackers exploit CVE-2026-65660 in SharePoint and CVE-2026-67279 in RouterOS.",
                }[i.id]
                fetched[i.id] = {i.sources[0].id: body}
            await article_cves.after_fetch(s, items, fetched)  # commits

        async with self.Session() as s:
            left = set(await s.scalars(select(Item.id).where(Item.id.in_(ids.values()))))
            held = {}
            for k, v in ids.items():
                held[k] = set(await s.scalars(select(ItemCve.cve_id).where(ItemCve.item_id == v)))
            # The later Citrix story merged into the earlier row; its old context CVE was dropped.
            self.assertNotIn(ids["later"], left)
            self.assertEqual(held["citrix"], {"CVE-2026-88771"})
            # The recap gained nothing and merged nowhere.
            self.assertIn(ids["recap"], left)
            self.assertEqual(held["recap"], set())
            # The multi-story row got both CVEs and did not merge into the MikroTik row.
            self.assertIn(ids["multi"], left)
            self.assertEqual(held["multi"], {"CVE-2026-65660", "CVE-2026-67279"})
            self.assertEqual(held["mikrotik"], {"CVE-2026-67279"})

    async def test_a_new_row_pins_its_highest_scored_subject_cve(self):
        from app import cve_facts

        async with self.Session() as s:
            s.add_all([Cve(id="CVE-2026-10001", base_score=5.0), Cve(id="CVE-2026-10002", base_score=9.1),
                       Cve(id="CVE-2026-10003", base_score=10.0)])
            await s.commit()
            cves = ["CVE-2026-10001", "CVE-2026-10002", "CVE-2026-10003"]
            # 10003 scores highest but is context; of the subject CVEs 10002 wins over first-mentioned 10001.
            self.assertEqual(await cve_facts.pick_pinned(s, cves, {"CVE-2026-10001", "CVE-2026-10002"}), "CVE-2026-10002")
            # Unscored subject CVEs: the first mentioned.
            self.assertEqual(await cve_facts.pick_pinned(s, ["CVE-2026-20001", "CVE-2026-20002"], {"CVE-2026-20002", "CVE-2026-20001"}), "CVE-2026-20001")

    async def test_facts_report_logs_counts_poc_quotes_and_sources(self):
        from app import facts_backfill

        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="BleepingComputer", feed_url="https://test.invalid/bc", stream=Stream.main)
            s.add(src)
            await s.flush()
            poc = await self._row(s, src, "Exploit released for Ubuntu flaw", now, excerpt="A proof-of-concept exploit is now public on GitHub.")
            other = await self._row(s, src, "Kiteworks fixes flaw", now)
            weak = await self._row(s, src, "Spectre v2 variant", now)
            await s.commit()
            state = {"results": {
                str(poc.id): {"public_poc": {"quote": "A proof-of-concept exploit is now public on GitHub."}},
                str(other.id): {"fixed": {"version": "9.5.1", "quote": "Kiteworks released version 9.5.1 to fix it."}},
                str(weak.id): {"public_poc": {"quote": "The researchers' proof-of-concept showed that entries persist."},
                               "fixed": {"version": "Linux kernel", "quote": "Fixes have already been merged into the Linux kernel."}},
            }}
            with self.assertLogs("app.facts_backfill", level="INFO") as logs:
                await facts_backfill._report(s, state)
        text = "\n".join(logs.output)
        self.assertIn("2 rows gain facts: POC 1, affected 0, fixed 1", text)
        self.assertIn("removed by the content rules: fixed 1, public_poc 1", text)
        self.assertIn(f"POC item {poc.id} | public_poc | quote 'A proof-of-concept exploit is now public on GitHub.' | source BleepingComputer", text)
        self.assertIn(f"affected/fixed item {other.id} | fixed = '9.5.1'", text)
        self.assertIn("source fetched article, one of: BleepingComputer", text)
        self.assertEqual(state["results"][str(weak.id)], {})
        self.assertIn("public_poc", state["results_original"][str(weak.id)])

    async def test_live_check_rechecks_summaries_and_logs_fact_quotes(self):
        from app import facts_backfill

        async with self.Session() as s:
            src = Source(name="SecurityWeek", feed_url="https://test.invalid/sw", stream=Stream.main)
            s.add(src)
            await s.flush()
            row = await self._row(s, src, "TeamViewer urges users to patch", datetime.now(UTC))
            row.summary = "TeamViewer fixed two flaws in its remote access client, according to SecurityWeek."
            row.facts = {"fixed": {"version": "15.70", "quote": "TeamViewer says version 15.70 fixes both flaws."}}
            await s.commit()
            with self.assertLogs("app.facts_backfill", level="INFO") as logs:
                await facts_backfill._live_check(s)
        text = "\n".join(logs.output)
        self.assertIn(f"item {row.id}", text)
        self.assertIn("summary passes, unchanged", text)
        self.assertIn("fixed = '15.70' | quote 'TeamViewer says version 15.70 fixes both flaws.'", text)

    async def test_explain_logs_the_qualifying_sentence_per_source(self):
        async with self.Session() as s:
            src = Source(name="The Record", feed_url="https://test.invalid/rec", stream=Stream.main)
            s.add(src)
            await s.flush()
            row = await self._row(s, src, "Attackers exploit Oracle PeopleSoft flaw", datetime.now(UTC), ["CVE-2026-35273"],
                                  excerpt="Attackers are exploiting CVE-2026-35273 in PeopleSoft. More later.")
            await s.commit()
            with self.assertLogs("app.article_cves", level="INFO") as logs:
                await article_cves.explain(s, row.id, "CVE-2026-35273")
                await article_cves.explain(s, 999999, "CVE-2026-35273")
        text = "\n".join(logs.output)
        self.assertIn(f"explain item {row.id} CVE-2026-35273 | Attackers exploit Oracle PeopleSoft flaw", text)
        self.assertIn("The Record: 'Attackers are exploiting CVE-2026-35273 in PeopleSoft.'", text)
        self.assertIn("explain item 999999: gone", text)

    async def test_live_revalidation_removes_failing_facts(self):
        from app import facts_backfill

        async with self.Session() as s:
            src = Source(name="The Hacker News", feed_url="https://test.invalid/thn2", stream=Stream.main)
            s.add(src)
            await s.flush()
            citrix = await self._row(s, src, "Citrix NetScaler CVE-2026-88772 Exploit Details", datetime.now(UTC),
                                     ["CVE-2026-88772", "CVE-2026-88771"])
            citrix.facts = {
                "affected": {"text": "Citrix NetScaler ADC and NetScaler Gateway", "quote": "Citrix NetScaler ADC and NetScaler Gateway contain a flaw."},
                "public_poc": {"quote": "The company released a proof-of-concept (PoC) for CVE-2026-88771"},
            }
            breach = await self._row(s, src, "Pentagon personnel data breach", datetime.now(UTC))
            breach.facts = {"affected": {"text": "2.76 million living individuals", "quote": "the breach impacts 2.76 million living individuals"}}
            await s.commit()
            with self.assertLogs("app.facts_backfill", level="INFO") as logs:
                await facts_backfill._revalidate_live(s)
            ids = (citrix.id, breach.id)
        async with self.Session() as s:
            self.assertEqual(set((await s.get(Item, ids[0])).facts), {"affected"})
            self.assertEqual((await s.get(Item, ids[1])).facts, {})
        text = "\n".join(logs.output)
        self.assertIn(f"item {ids[0]} | removed public_poc (about another CVE (CVE-2026-88771))", text)
        self.assertIn(f"item {ids[1]} | removed affected = '2.76 million living individuals'", text)
        self.assertIn("2 live rows checked, 2 facts removed", text)

    async def test_pinning_fallbacks_first_linked_and_alert_rows(self):
        # Rows 792, 933 and 85 in the 2026-09-30 dry run.
        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="The Hacker News", feed_url="https://test.invalid/thn4", stream=Stream.main)
            cisa = Source(name="CISA", feed_url="https://test.invalid/cisa4", stream=Stream.main)
            s.add_all([src, cisa])
            await s.flush()
            # No subject in the stored text: the first linked CVE, not the KEV-listed or higher one.
            plain = await self._row(s, src, "SharePoint Flaw Initially Listed as Spoofing Enables RCE", now,
                                    ["CVE-2026-65660", "CVE-2026-55040"])
            # A KEV alert row: all four are subjects, though its excerpt names one.
            alert = await self._row(s, cisa, "CISA Adds Four Known Exploited Vulnerabilities to Catalog", now,
                                    ["CVE-2026-93952", "CVE-2026-94127", "CVE-2026-94128", "CVE-2026-94129"],
                                    excerpt="CVE-2026-94127 Example Vulnerability")
            alert.primary_url = "https://www.cisa.gov/news-events/alerts/2026/09/29/cisa-adds-four"
            (await s.scalar(select(ItemSource).where(ItemSource.item_id == alert.id))).url = alert.primary_url
            (await s.get(Cve, "CVE-2026-55040")).base_score = 9.8
            (await s.get(Cve, "CVE-2026-93952")).base_score = 9.1
            (await s.get(Cve, "CVE-2026-94127")).base_score = 7.5
            s.add(KevEntry(cve_id="CVE-2026-55040", vendor="Microsoft", product="SharePoint", date_added=now.date()))
            plain.cve_id = alert.cve_id = None  # the roll-up picks, by the rule a new row gets
            await s.commit()
            await enrich.roll_up(s)
            self.assertEqual((await s.get(Item, plain.id)).cve_id, "CVE-2026-65660")
            self.assertEqual((await s.get(Item, alert.id)).cve_id, "CVE-2026-93952")  # the highest score of the four

    async def test_pinning_rule_and_manual_repin(self):
        from app import cve_facts, maintenance
        from app.models import KevEntry

        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="The Hacker News", feed_url="https://test.invalid/thn3", stream=Stream.main)
            s.add(src)
            await s.flush()
            excerpt = "CVE-2026-86060 and CVE-2026-67279 chain into a takeover. It recalls CVE-2026-67276."
            row = await self._row(s, src, "MikroTrick chain", now, ["CVE-2026-86060", "CVE-2026-67279", "CVE-2026-67276"], excerpt=excerpt)
            (await s.get(Cve, "CVE-2026-86060")).base_score = 9.8
            (await s.get(Cve, "CVE-2026-67279")).base_score = 6.5
            (await s.get(Cve, "CVE-2026-67276")).base_score = 10.0
            s.add(KevEntry(cve_id="CVE-2026-67279", vendor="MikroTik", product="RouterOS", date_added=now.date()))
            await s.commit()
            cves = ["CVE-2026-86060", "CVE-2026-67279", "CVE-2026-67276"]
            subject = {"CVE-2026-86060", "CVE-2026-67279"}
            # KEV-listed subject over the higher score; the 10.0 context CVE is never eligible.
            self.assertEqual(await cve_facts.pick_pinned(s, cves, subject), "CVE-2026-67279")
            # Named in the headline beats KEV.
            self.assertEqual(await cve_facts.pick_pinned(s, cves, subject, "Critical CVE-2026-86060 in RouterOS"), "CVE-2026-86060")
            # Sticky: a roll-up leaves the pin alone.
            await enrich.roll_up(s)
            self.assertEqual((await s.get(Item, row.id)).cve_id, "CVE-2026-86060")
            self.addCleanup(setattr, maintenance, "REPIN_MANUAL", maintenance.REPIN_MANUAL)
            maintenance.REPIN_MANUAL = {row.id: "CVE-2026-67279", 999999: "CVE-2026-67279"}
            await maintenance.repin_manual(s)
        async with self.Session() as s:
            self.assertEqual((await s.get(Item, row.id)).cve_id, "CVE-2026-67279")

    async def test_signed_off_merge(self):
        from app import maintenance

        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="The Record", feed_url="https://test.invalid/rec2", stream=Stream.main)
            s.add(src)
            await s.flush()
            first = await self._row(s, src, "Attackers exploit PeopleSoft", now - timedelta(hours=10), ["CVE-2026-35273"])
            later = await self._row(s, src, "ShinyHunters PeopleSoft workarounds", now - timedelta(hours=5), ["CVE-2026-35273"])
            await s.commit()
            self.addCleanup(setattr, maintenance, "MERGES", maintenance.MERGES)
            maintenance.MERGES = [(later.id, first.id)]
            await maintenance.merges(s)
        async with self.Session() as s:
            self.assertIsNone(await s.get(Item, later.id))
            srcs = (await s.scalars(select(ItemSource).where(ItemSource.item_id == first.id))).all()
            self.assertEqual(len(srcs), 2)

    async def test_summary_versions_gives_an_ics_row_its_template(self):
        from app import maintenance

        async with self.Session() as s:
            src = Source(name="CISA", feed_url="https://test.invalid/cisa", stream=Stream.main)
            s.add(src)
            await s.flush()
            row = await self._row(s, src, "MikroTik RouterOS", datetime.now(UTC), ["CVE-2026-84411"])
            row.primary_url = "https://www.cisa.gov/news-events/ics-advisories/icsa-26-272-06"
            row.summary = ("MikroTik RouterOS versions before 7.24 contain an integer underflow in the web service. "
                           "MikroTik recommends updating to version 7.23 or later.")
            await s.commit()
            await maintenance.summary_versions(s)
        async with self.Session() as s:
            self.assertEqual((await s.get(Item, row.id)).summary,
                             "CISA industrial control systems advisory for MikroTik RouterOS, covering 1 CVE.")

    async def test_batch_applies_only_when_the_changes_are_exactly_the_signed_off_ones(self):
        from app import facts_backfill

        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="CISA", feed_url="https://test.invalid/cisa2", stream=Stream.main)
            s.add(src)
            await s.flush()
            good = await self._row(s, src, "Lantronix G520", now)
            plc = await self._row(s, src, "OpenPLC Runtime v3", now)
            await s.commit()
            original = {
                str(good.id): {"fixed": {"version": "2.6.0.7R6", "quote": "fixed in release version 2.6.0.7R6"}},
                str(plc.id): {"fixed": {"version": "OpenPLC v4", "quote": "upgrade to OpenPLC v4"}},
            }
            self.addCleanup(setattr, facts_backfill, "APPLY_IF_ONLY", facts_backfill.APPLY_IF_ONLY)
            # Something else changes too: stop, nothing written.
            facts_backfill.APPLY_IF_ONLY = set()
            state = {"results_original": original, "results": original}
            self.assertFalse(await facts_backfill.report_and_maybe_apply(s, state))
            self.assertIsNone((await s.get(Item, good.id)).facts)
            # Exactly the signed-off change: applied.
            facts_backfill.APPLY_IF_ONLY = {(str(plc.id), "fixed", "removed")}
            state = {"results_original": original, "results": original}
            self.assertTrue(await facts_backfill.report_and_maybe_apply(s, state))
        async with self.Session() as s:
            self.assertEqual((await s.get(Item, good.id)).facts["fixed"]["version"], "2.6.0.7R6")
            self.assertEqual((await s.get(Item, plc.id)).facts, {})

    async def test_summaries_are_written_again_when_sources_join(self):
        import json
        from types import SimpleNamespace
        from unittest import mock

        from app import summaries

        now = datetime.now(UTC)

        def out(text):
            return json.dumps({"summary": text, "facts": {
                "exploited_in_wild": {"stated": False, "quote": None}, "public_poc": {"stated": False, "quote": None},
                "affected": {"text": None, "quote": None}, "fixed": {"version": None, "quote": None}}})

        async with self.Session() as s:
            src = Source(name="BleepingComputer", feed_url="https://test.invalid/bc2", stream=Stream.main)
            s.add(src)
            await s.flush()
            new = await self._row(s, src, "New row", now)
            grew = await self._row(s, src, "Grew row", now)
            s.add(ItemSource(item_id=grew.id, source_id=src.id, url="https://test.invalid/grew2", title="Grew row too", published_at=now))
            grew.summary, grew.summary_sources, grew.summarized_at = "Old summary of the grew row.", 1, now - timedelta(hours=7)
            recent = await self._row(s, src, "Recent row", now)
            s.add(ItemSource(item_id=recent.id, source_id=src.id, url="https://test.invalid/recent2", title="Recent too", published_at=now))
            recent.summary, recent.summary_sources, recent.summarized_at = "Recent summary.", 1, now - timedelta(hours=1)
            fails = await self._row(s, src, "Fails row", now)
            s.add(ItemSource(item_id=fails.id, source_id=src.id, url="https://test.invalid/fails2", title="Fails too", published_at=now))
            fails.summary, fails.summary_sources, fails.summarized_at = "Kept summary of the fails row.", 1, now - timedelta(hours=7)
            await s.commit()
            ids = {"new": new.id, "grew": grew.id, "recent": recent.id, "fails": fails.id}

            answers = {
                ids["new"]: out("Researchers found a flaw in the new row's product that lets attackers read files remotely."),
                ids["grew"]: out("The grew row's product has a flaw attackers exploit to run code; two outlets report active attacks."),
                ids["fails"]: out("SKIP"),
            }
            asked = []

            async def fake_run(session, items, call, label):
                asked.extend(i.id for i in items)
                return [answers.get(i.id) for i in items]

            async def nothing(*a, **k):
                return {} if a and isinstance(a[0], list) else None

            with mock.patch.object(summaries, "get_settings", return_value=SimpleNamespace(anthropic_api_key="test")), \
                 mock.patch.object(summaries, "_run", fake_run), \
                 mock.patch.object(summaries, "_fetch_articles", nothing), \
                 mock.patch.object(summaries, "reset_once", nothing), mock.patch.object(summaries, "_retry_once", nothing), \
                 mock.patch.object(summaries, "_reask_once", nothing), mock.patch.object(summaries, "log_coverage", nothing), \
                 mock.patch.object(summaries.article_cves, "after_fetch", nothing):
                await summaries.summarize_pending(s)
        self.assertEqual(set(asked), {ids["new"], ids["grew"], ids["fails"]})  # not the one summarized an hour ago
        async with self.Session() as s:
            self.assertTrue((await s.get(Item, ids["new"])).summary.startswith("Researchers found"))
            grew = await s.get(Item, ids["grew"])
            self.assertTrue(grew.summary.startswith("The grew row's product"))
            self.assertEqual(grew.summary_sources, 2)
            fails = await s.get(Item, ids["fails"])
            self.assertEqual(fails.summary, "Kept summary of the fails row.")
            self.assertEqual(fails.summary_sources, 2)  # not asked again until another source joins
            self.assertEqual((await s.get(Item, ids["recent"])).summary, "Recent summary.")

    async def test_ics_advisories_take_the_model_summary_and_fall_back_to_the_template(self):
        import json
        from types import SimpleNamespace
        from unittest import mock

        from app import ics, summaries

        now = datetime.now(UTC)

        def out(text):
            return json.dumps({"summary": text, "facts": {
                "exploited_in_wild": {"stated": False, "quote": None}, "public_poc": {"stated": False, "quote": None},
                "affected": {"text": None, "quote": None}, "fixed": {"version": None, "quote": None}}})

        async with self.Session() as s:
            src = Source(name="CISA", feed_url="https://test.invalid/cisa5", stream=Stream.main)
            s.add(src)
            await s.flush()
            ids = {}
            for n, key in enumerate(("passes", "conflicts")):
                row = await self._row(s, src, "MikroTik RouterOS", now, [f"CVE-2026-8441{n}"])
                row.primary_url = f"https://www.cisa.gov/news-events/ics-advisories/icsa-26-272-0{n}"
                (await s.scalar(select(ItemSource).where(ItemSource.item_id == row.id))).url = row.primary_url
                ids[key] = row.id
            await s.commit()
            # With a model key (and the one-time backfill done, as in production), the template does
            # not fill a row the model has not seen.
            from app import jobstate

            await jobstate.put(s, ics.BACKFILL_STATE, ics.BACKFILL_VERSION)
            with mock.patch.object(ics, "get_settings", return_value=SimpleNamespace(anthropic_api_key="test")):
                self.assertEqual(await ics.summarize(s), 0)
            answers = {
                # Row 873's model summary (2026-09-30).
                ids["passes"]: out("An integer underflow in MikroTik RouterOS web management service before version 7.24 allows "
                                   "unauthenticated attackers to execute arbitrary code. MikroTik recommends updating to version 7.24 or later."),
                ids["conflicts"]: out("MikroTik RouterOS versions before 7.24 contain an integer underflow that allows remote code "
                                      "execution. MikroTik recommends updating to version 7.23 or later."),
            }

            async def fake_run(session, items, call, label):
                return [answers.get(i.id) for i in items]

            async def nothing(*a, **k):
                return {} if a and isinstance(a[0], list) else None

            with mock.patch.object(summaries, "get_settings", return_value=SimpleNamespace(anthropic_api_key="test")), \
                 mock.patch.object(summaries, "_run", fake_run), \
                 mock.patch.object(summaries, "_fetch_articles", nothing), \
                 mock.patch.object(summaries, "reset_once", nothing), mock.patch.object(summaries, "_retry_once", nothing), \
                 mock.patch.object(summaries, "_reask_once", nothing), mock.patch.object(summaries, "log_coverage", nothing), \
                 mock.patch.object(summaries.article_cves, "after_fetch", nothing):
                await summaries.summarize_pending(s)
        async with self.Session() as s:
            self.assertTrue((await s.get(Item, ids["passes"])).summary.startswith("An integer underflow in MikroTik RouterOS"))
            self.assertEqual((await s.get(Item, ids["conflicts"])).summary, "CISA industrial control systems advisory for MikroTik RouterOS, covering 1 CVE.")

    async def test_added_to_kev_rail_matches_the_weekly_count(self):
        # The rail lists every catalog addition of the week, no cap: as many as the header's
        # "N added to KEV this week" (/status kev_added_7d). A heavy week of 25 and older ones.
        import httpx

        from app.db import get_session
        from app.main import app

        today = datetime.now(UTC).date()
        async with self.Session() as s:
            s.add_all(KevEntry(cve_id=f"CVE-2026-9{i:04d}", vendor="Vendor", product="Product",
                               date_added=today - timedelta(days=i % 7)) for i in range(25))
            s.add_all(KevEntry(cve_id=f"CVE-2025-8{i:04d}", vendor="Old", date_added=today - timedelta(days=8 + i)) for i in range(5))
            await s.commit()

        async def session():
            async with self.Session() as s:
                yield s

        app.dependency_overrides[get_session] = session
        self.addCleanup(app.dependency_overrides.clear)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            status = (await client.get("/status")).json()
            kev = (await client.get("/kev", params={"days": 7})).json()
        self.assertEqual(status["counts"]["kev_added_7d"], 25)
        self.assertEqual(len(kev), status["counts"]["kev_added_7d"])

    async def test_the_summary_calls_category_verdicts_are_stored_and_logged_never_used(self):
        import json
        from types import SimpleNamespace
        from unittest import mock

        from app import summaries

        now = datetime.now(UTC)

        def out(text, specific, quote=None, compromised=None):
            return json.dumps({"summary": text, "facts": {
                "exploited_in_wild": {"stated": False, "quote": None}, "public_poc": {"stated": False, "quote": None},
                "affected": {"text": None, "quote": None}, "fixed": {"version": None, "quote": None},
                "specific_vulnerability": {"stated": specific, "quote": quote},
                "organization_compromised": {"stated": compromised is not None, "quote": compromised}}})

        watchguard_lead = "WatchGuard patched a code injection vulnerability in Fireware OS that lets attackers run commands."
        async with self.Session() as s:
            src = Source(name="SecurityWeek", feed_url="https://test.invalid/sw", stream=Stream.main)
            s.add(src)
            await s.flush()
            general = await self._row(s, src, "Google: Vulnerability disclosures double to 10,000 per month as AI fuels exploitation", now,
                                      excerpt="Google says disclosures doubled this year.")
            specific = await self._row(s, src, "WatchGuard Patches Critical Fireware OS Code Injection Vulnerability", now, excerpt=watchguard_lead)
            with_cve = await self._row(s, src, "TeamViewer urges users to patch severe flaws", now, ["CVE-2026-92370"])
            bitget_lead = "Bitget said an attacker exploited a flaw in a third-party security product to steal $388 million from the exchange."
            bitget = await self._row(s, src, "Bitget Says Attacker Exploited Third-Party Security Product Flaw to Steal $388M", now, excerpt=bitget_lead)
            for row in (general, specific, with_cve, bitget):
                row.category = Category.vulnerability
            await s.commit()
            answers = {
                general.id: out("Google reports vulnerability disclosures doubled to about 10,000 a month as AI speeds up discovery.", False),
                # The quote must be in the article: the verdict counts only then.
                specific.id: out("WatchGuard patched a code injection flaw in Fireware OS that lets attackers run commands.", True, watchguard_lead),
                with_cve.id: out("TeamViewer urges users to install updates for severe flaws in its remote access software.", False),
                bitget.id: out("Bitget said an attacker exploited a third-party security product flaw to steal $388 million.", True, bitget_lead, bitget_lead),
            }

            async def fake_run(session, items, call, label):
                return [answers.get(i.id) for i in items]

            async def nothing(*a, **k):
                return {} if a and isinstance(a[0], list) else None

            with mock.patch.object(summaries, "get_settings", return_value=SimpleNamespace(anthropic_api_key="test")), \
                 mock.patch.object(summaries, "_run", fake_run), \
                 mock.patch.object(summaries, "_fetch_articles", nothing), \
                 mock.patch.object(summaries, "reset_once", nothing), mock.patch.object(summaries, "_retry_once", nothing), \
                 mock.patch.object(summaries, "_reask_once", nothing), mock.patch.object(summaries, "log_coverage", nothing), \
                 mock.patch.object(summaries.article_cves, "after_fetch", nothing), \
                 self.assertLogs("app.summaries", "INFO") as logs:
                await summaries.summarize_pending(s)
        async with self.Session() as s:
            # Every row keeps the category the rules gave it, whatever the call said.
            for row in (general, specific, with_cve, bitget):
                self.assertEqual((await s.get(Item, row.id)).category, Category.vulnerability)
            self.assertEqual((await s.get(Item, specific.id)).facts["specific_vulnerability"], {"quote": watchguard_lead})
            self.assertEqual((await s.get(Item, bitget.id)).facts["organization_compromised"], {"quote": bitget_lead})
        self.assertIn(f"item {bitget.id} category verdicts (log only): vulnerability | specific yes, compromised yes", " ".join(logs.output))

    async def test_category_rules_dry_run_lists_overrides_and_differences(self):
        from unittest import mock

        from app import maintenance, tagging

        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="SecurityWeek", feed_url="https://test.invalid/sw4", stream=Stream.main)
            s.add(src)
            await s.flush()
            same = await self._row(s, src, "Attackers exploit a flaw in Zimbra", now)
            override = await self._row(s, src, "Google: Vulnerability disclosures double", now)
            same.category = override.category = Category.vulnerability
            await s.commit()
            with mock.patch.dict(tagging.CATEGORY_OVERRIDES, {override.id: "research"}, clear=True):
                self.assertEqual(await maintenance.category_rules_dry_run(s), {override.id: ("vulnerability", "research")})
            self.assertEqual((await s.get(Item, override.id)).category, Category.vulnerability)  # nothing written

    async def test_remerge_applies_only_the_expected_pair(self):
        from unittest import mock

        from app import maintenance

        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="SecurityWeek", feed_url="https://test.invalid/sw5", stream=Stream.main)
            s.add(src)
            await s.flush()
            from app.models import Vendor

            openssl = Vendor(slug="openssl", name="OpenSSL", aliases=["OpenSSL"])
            s.add(openssl)
            await s.flush()
            first = await self._row(s, src, "High-Severity Vulnerabilities Patched in OpenSSL, WolfSSL", now - timedelta(hours=2), ["CVE-2026-84782"])
            second = await self._row(s, src, "OpenSSL Fixes High-Severity DTLS Flaw That Can Leak Heap Memory Unencrypted", now - timedelta(hours=1), ["CVE-2026-84782"])
            first.vendor_id = second.vendor_id = openssl.id
            (await s.get(Cve, "CVE-2026-84782")).cpes = [{"criteria": "cpe:2.3:a:openssl:openssl:*:*:*:*:*:*:*:*"}]
            await s.commit()
            with mock.patch.object(maintenance, "REMERGE_EXPECTED", {(999, 998)}):
                self.assertEqual(await maintenance.remerge(s), [(second.id, first.id)])  # STOP: not the expected set
            self.assertEqual(len(set(await s.scalars(select(Item.id).where(Item.id.in_([first.id, second.id]))))), 2)
            with mock.patch.object(maintenance, "REMERGE_EXPECTED", {(second.id, first.id)}):
                await maintenance.remerge(s)
        async with self.Session() as s:
            self.assertIsNone(await s.get(Item, second.id))
            self.assertEqual(len((await s.scalars(select(ItemSource).where(ItemSource.item_id == first.id))).all()), 2)

    async def test_merge_existing_respects_merge_exclusions(self):
        from unittest import mock

        from app import dedupe
        from app.tagging import VendorMatcher

        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="SecurityWeek", feed_url="https://test.invalid/sw6", stream=Stream.main)
            s.add(src)
            await s.flush()
            a = await self._row(s, src, "Attackers exploit Oracle PeopleSoft flaw", now - timedelta(hours=3), ["CVE-2026-35273"])
            b = await self._row(s, src, "Police arrest hacker in extortion case", now - timedelta(hours=1), ["CVE-2026-35273"])
            await s.commit()
            with mock.patch.object(dedupe, "MERGE_EXCLUSIONS", frozenset({frozenset({a.id, b.id})})):
                self.assertEqual(await dedupe.merge_existing(s, VendorMatcher([])), 0)
            self.assertEqual(len(set(await s.scalars(select(Item.id).where(Item.id.in_([a.id, b.id]))))), 2)
            self.assertEqual(await dedupe.merge_existing(s, VendorMatcher([])), 1)  # without it, they merge

    async def test_manual_category_override_step(self):
        from unittest import mock

        from app import maintenance, tagging

        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="SecurityWeek", feed_url="https://test.invalid/sw3", stream=Stream.main)
            s.add(src)
            await s.flush()
            row = await self._row(s, src, "A misfiled row", now)
            await s.commit()
            with mock.patch.dict(tagging.CATEGORY_OVERRIDES, {row.id: "research"}):
                (name, step), = maintenance._override_step()
                self.assertTrue(name.startswith("category_overrides_"))
                await step(s)
                with mock.patch.dict(tagging.CATEGORY_OVERRIDES, {row.id: "news"}):
                    self.assertNotEqual(maintenance._override_step()[0][0], name)  # a changed table runs again
        async with self.Session() as s:
            self.assertEqual((await s.get(Item, row.id)).category, Category.research)
        with mock.patch.dict(tagging.CATEGORY_OVERRIDES, clear=True):
            self.assertEqual(maintenance._override_step(), [])

    async def test_vendor_overrides_change_only_the_wrong_tag(self):
        from unittest import mock

        from app import maintenance, tagging
        from app.models import Vendor

        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="The Hacker News", feed_url="https://test.invalid/thn2", stream=Stream.main)
            google, linux = (Vendor(slug=v, name=v.title(), aliases=[v]) for v in ("google", "linux"))
            s.add_all([src, google, linux])
            await s.flush()
            wrong, cleared, fixed_since = [await self._row(s, src, f"Row {n}", now) for n in range(3)]
            wrong.vendor_id = cleared.vendor_id = google.id
            fixed_since.vendor_id = linux.id
            await s.commit()
            table = {wrong.id: ("google", "linux"), cleared.id: ("google", None), fixed_since.id: ("google", None), 999: ("google", None)}
            with mock.patch.dict(tagging.VENDOR_OVERRIDES, table, clear=True):
                (name, step), = maintenance._vendor_step()
                self.assertTrue(name.startswith("vendor_overrides_"))
                await step(s)
        async with self.Session() as s:
            self.assertEqual([(await s.get(Item, r.id)).vendor_id for r in (wrong, cleared, fixed_since)], [linux.id, None, linux.id])

    async def test_an_article_joins_the_row_that_tells_its_news(self):
        # The Gemini 4 rows of 2026-12-29, one vendor, no CVE; and a row that holds one.
        from app import dedupe
        from app.models import Vendor
        from app.tagging import VendorMatcher

        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="BleepingComputer", feed_url="https://test.invalid/bc10", stream=Stream.main)
            google = Vendor(slug="google", name="Google", aliases=["Google"])
            s.add_all([src, google])
            await s.flush()
            row = await self._row(s, src, "Google confirms hackers stole Gemini 4 AI model code in breach", now - timedelta(hours=3))
            row.vendor_id = google.id
            await s.commit()
            matcher = VendorMatcher([google])
            title = "Google Working to Identify Hacker Who Stole Gemini AI Code"
            found = await dedupe.find_title_cluster(s, title, google.id, now, matcher, no_cves=True)
            self.assertEqual(found and found.id, row.id)
            self.assertIsNone(await dedupe.find_title_cluster(s, title, google.id, now, matcher))  # the article has a CVE
            await s.merge(Cve(id="CVE-2026-4"))
            row.cve_id = "CVE-2026-4"
            await s.commit()
            self.assertIsNone(await dedupe.find_title_cluster(s, title, google.id, now, matcher, no_cves=True))

    async def test_a_model_out_of_reach_reads_each_article_once(self):
        # 2026-12-30: with no credit, every 15-minute pass fetched the same articles again.
        from types import SimpleNamespace
        from unittest import mock

        from app import summaries

        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="BleepingComputer", feed_url="https://test.invalid/bc9", stream=Stream.main)
            s.add(src)
            await s.flush()
            for n in range(3):
                await self._row(s, src, f"Story {n}", now - timedelta(hours=n), excerpt="Short.")
            await s.commit()
        reads: list[str] = []
        asked: list[str] = []
        answer: str | None = None

        async def read(client, url):
            reads.append(url)
            return None if len(reads) == 3 else f"The article at {url} says plenty."

        async def run(session, items, call, label):
            asked.extend(summaries._articles(i, {x.id: summaries._held[x.id][1] for x in i.sources if x.id in summaries._held}) for i in items)
            return [answer for _ in items]

        async def nothing(*a, **k):
            return None

        with mock.patch.object(summaries.fetcher, "article_text", read), mock.patch.object(summaries, "_run", run), \
             mock.patch.object(summaries, "get_settings", lambda: SimpleNamespace(anthropic_api_key="test")), \
             mock.patch.object(summaries.article_cves, "after_fetch", nothing), mock.patch.dict(summaries._held, clear=True):
            for _ in range(5):
                async with self.Session() as s:
                    self.assertEqual(await summaries.summarize_pending(s), 0)
            self.assertEqual(len(reads), 3)  # once each, the one that failed too
            self.assertEqual(sum("says plenty" in m for m in asked[-3:]), 2)  # and the text is still there for the model
            # A failed read is tried again after a while, a good one is not.
            for key, (at, text) in list(summaries._held.items()):
                summaries._held[key] = (at - summaries.HOLD_FAILED - 1, text)
            async with self.Session() as s:
                await summaries.summarize_pending(s)
            self.assertEqual(len(reads), 4)
            answer = ""  # the model answers again: nothing is held any longer
            async with self.Session() as s:
                await summaries.summarize_pending(s)
            self.assertEqual((len(reads), summaries._held), (4, {}))

    async def test_merge_keeps_the_survivors_displayed_cve(self):
        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="The Hacker News", feed_url="https://test.invalid/thn", stream=Stream.main)
            s.add(src)
            await s.flush()
            row = await self._row(s, src, "MikroTrick chain takes over MikroTik routers", now - timedelta(hours=10), ["CVE-2026-67279"])
            other = await self._row(s, src, "MikroTik and SharePoint", now - timedelta(hours=5), ["CVE-2026-67279", "CVE-2026-65660"])
            (await s.get(Cve, "CVE-2026-67279")).base_score = 6.5
            (await s.get(Cve, "CVE-2026-65660")).base_score = 8.8
            await s.commit()
            survivor = article_cves.Row(row.id, now - timedelta(hours=10), now - timedelta(hours=10), False, {"CVE-2026-67279"})
            merged = article_cves.Row(other.id, now - timedelta(hours=5), now - timedelta(hours=5), False, {"CVE-2026-67279", "CVE-2026-65660"})
            await article_cves.merge(s, survivor, merged, "test")
            await s.commit()
            await enrich.roll_up(s)  # pinned: the higher-scored SharePoint CVE does not take over
        async with self.Session() as s:
            item = await s.get(Item, row.id)
            self.assertEqual(item.cve_id, "CVE-2026-67279")
            self.assertEqual(float(item.cvss), 6.5)

    async def test_advisories_are_read_once_more_24_to_48h_later(self):
        from unittest import mock

        from app import advisories
        from tests.test_advisories import CORRECTED, FIRST

        now = datetime.now(UTC)
        async with self.Session() as s:
            cisa = Source(name="CISA", feed_url="https://test.invalid/cisa", stream=Stream.main)
            news = Source(name="BleepingComputer", feed_url="https://test.invalid/bc", stream=Stream.main)
            s.add_all([cisa, news])
            await s.flush()
            await self._row(s, cisa, "MikroTik RouterOS", now, ["CVE-2026-84411"])
            other = await self._row(s, news, "MikroTik flaw exploited", now, ["CVE-2026-84411"])
            await s.commit()

        pages = {"text": FIRST}
        refreshed = []

        async def fake_text(client, url):
            return pages["text"]

        async def fake_refresh(session, item, fetched, reason):
            refreshed.append((item.id, list(fetched.values()), reason))

        with mock.patch.object(advisories.fetcher, "article_text", fake_text), \
                mock.patch.object(advisories, "refresh", fake_refresh):
            async with self.Session() as s:
                self.assertEqual((await advisories.run(s, now))["read"], 1)  # the CISA source only
                # Not due yet at 23h; nothing changed at 30h; nothing is read a third time.
                self.assertEqual(await advisories.run(s, now + timedelta(hours=23)), {"read": 0, "rechecked": 0, "changed": 0, "unreadable": 0})
                self.assertEqual((await advisories.run(s, now + timedelta(hours=30)))["rechecked"], 1)
                self.assertEqual(refreshed, [])
            # A second advisory row, corrected between its reads: refreshed once, logged.
            async with self.Session() as s:
                src2 = await s.scalar(select(ItemSource).where(ItemSource.item_id == other.id))
                src2.source_id = (await s.scalar(select(Source.id).where(Source.name == "CISA")))
                src2.advisory_read_at, src2.advisory_digest = now - timedelta(hours=25), advisories.digest(FIRST)
                await s.commit()
                pages["text"] = CORRECTED
                with self.assertLogs("app.advisories", "INFO") as logs:
                    self.assertEqual((await advisories.run(s, now))["changed"], 1)
                self.assertIn("7.24 or later", "\n".join(logs.output))
                self.assertEqual(refreshed, [(other.id, [CORRECTED], "advisory changed")])
                self.assertEqual((await advisories.run(s, now + timedelta(hours=1)))["changed"], 0)

    async def test_vendor_fix_data_wins_over_an_unpatched_headline(self):
        # Row 747 (2026-09-30): "Two Unpatched Citrix NetScaler RCE Zero-Days", while NVD's CPE
        # ranges already carried Citrix's fixed builds. The other CVE has no fix data: no fix.
        from app.models import PatchStatus

        now = datetime.now(UTC)
        async with self.Session() as s:
            src = Source(name="The Hacker News", feed_url="https://test.invalid/thn", stream=Stream.main)
            s.add(src)
            await s.flush()
            row = await self._row(s, src, "Warning: Two Unpatched Citrix NetScaler RCE Zero-Days Under Active Exploitation",
                                  now - timedelta(hours=10), ["CVE-2026-88771", "CVE-2026-88772"])
            fixed = await s.get(Cve, "CVE-2026-88771")
            fixed.patch_status, fixed.fixed_versions = PatchStatus.patched, [{"product": "NetScaler ADC", "versions": ["14.1-73.37"]}]
            (await s.get(Cve, "CVE-2026-88772")).patch_status = PatchStatus.unverified
            other = await self._row(s, src, "Unpatched flaw in Acme Router exploited", now - timedelta(hours=5), ["CVE-2026-99999"])
            (await s.get(Cve, "CVE-2026-99999")).patch_status = PatchStatus.unverified
            await s.commit()
            await enrich.roll_up(s)
        async with self.Session() as s:
            self.assertEqual((await s.get(Item, row.id)).patch_status, PatchStatus.patched)
            self.assertEqual((await s.get(Cve, "CVE-2026-88771")).patch_status, PatchStatus.patched)
            self.assertEqual((await s.get(Cve, "CVE-2026-88772")).patch_status, PatchStatus.no_fix)
            self.assertEqual((await s.get(Item, other.id)).patch_status, PatchStatus.no_fix)

        # A fix arrives for the other row: no fix -> patched queues its summary again, once.
        async with self.Session() as s:
            item = await s.get(Item, other.id)
            item.summary, item.summary_sources, item.summarized_at = "An unpatched flaw in Acme Router is exploited.", 1, now
            c = await s.get(Cve, "CVE-2026-99999")
            c.patch_status, c.fixed_versions = PatchStatus.patched, [{"product": "Acme Router", "version": "2.1"}]
            await s.commit()
            await enrich.roll_up(s)
            item = await s.get(Item, other.id)
            self.assertEqual((item.patch_status, item.summary_sources), (PatchStatus.patched, 0))
            item.summary_sources = 1
            await s.commit()
            await enrich.roll_up(s)
            self.assertEqual((await s.get(Item, other.id)).summary_sources, 1)


    async def test_a_fetched_subject_is_kept_for_later_merges(self):
        # PHP2Shell, 2026-10-20/21 (prod 1760, 1766): the earlier row's CVE was a subject only in
        # its fetched article, which is not stored. A later row gaining the CVE in another pass,
        # and a later article at ingest, must still find it.
        from app import ingest

        cve = "CVE-2026-109618"
        t0 = datetime.now(UTC) - timedelta(days=1)
        async with self.Session() as s:
            src = Source(name="BleepingComputer", feed_url="https://test.invalid/bc2", stream=Stream.main)
            s.add(src)
            await s.flush()
            first = await self._row(s, src, "PHP warns admins of two critical flaws", t0, excerpt="Patches come tomorrow.")
            await s.commit()
            ids = [first.id]
        async with self.Session() as s:
            items = await self._load(s, ids)
            await article_cves.after_fetch(s, items, {first.id: {items[0].sources[0].id: f"The flaws are tracked as {cve}.\nMore."}})
        async with self.Session() as s:
            self.assertTrue(await s.scalar(select(ItemCve.subject).where(ItemCve.item_id == first.id, ItemCve.cve_id == cve)))

            # Ingest: a later article whose feed text makes the CVE its subject joins the row.
            found = await ingest.find_cve_cluster(s, [cve], t0 + timedelta(hours=10), {cve})
            self.assertEqual(found.id if found else None, first.id)

            later = await self._row(s, src, "Someone tried to exploit PHP early", t0 + timedelta(hours=10), excerpt="Amazon saw a probe.")
            await s.commit()
            later_id = later.id
        async with self.Session() as s:
            items = await self._load(s, [later_id])
            await article_cves.after_fetch(s, items, {later_id: {items[0].sources[0].id: f"Attackers probed {cve} early.\nMore."}})
        async with self.Session() as s:
            left = set(await s.scalars(select(Item.id).where(Item.id.in_([first.id, later_id]))))
            self.assertEqual(left, {first.id})  # the later row folded into the first
            self.assertTrue(await s.scalar(select(ItemCve.subject).where(ItemCve.item_id == first.id, ItemCve.cve_id == cve)))


    async def test_an_alert_row_joins_the_one_row_that_gains_its_cves(self):
        # VeloCloud, 2026-10-23 (prod 1944): the alert started its own row; a news row then holds
        # its only CVE, so the alert joins it as at ingest.
        cve = "CVE-2026-114625"
        t0 = datetime.now(UTC) - timedelta(days=1)
        async with self.Session() as s:
            bc = Source(name="BleepingComputer", feed_url="https://test.invalid/bc3", stream=Stream.main)
            cisa = Source(name="CISA", feed_url="https://test.invalid/cisa", stream=Stream.main)
            s.add_all([bc, cisa])
            await s.flush()
            news = await self._row(s, bc, "Arista patches new VeloCloud Orchestrator zero-day", t0, excerpt="Arista released updates.")
            await s.merge(Cve(id=cve))
            url = "https://www.cisa.gov/news-events/alerts/2026/10/23/cisa-adds-one-known-exploited-vulnerability-catalog"
            alert = Item(stream=Stream.main, headline="CISA Adds One Known Exploited Vulnerability to Catalog", primary_url=url,
                         category=Category.vulnerability, last_event_at=t0 + timedelta(hours=19), last_event_kind="published",
                         cve_id=cve, kev=True)
            s.add(alert)
            await s.flush()
            s.add(ItemSource(item_id=alert.id, source_id=cisa.id, url=url, title=alert.headline, published_at=alert.last_event_at))
            s.add(ItemCve(item_id=alert.id, cve_id=cve, position=0, subject=True))
            await s.commit()
            news_id, alert_id = news.id, alert.id
        async with self.Session() as s:
            items = await self._load(s, [news_id])
            with self.assertLogs("app.article_cves", level="INFO") as logs:
                await article_cves.after_fetch(s, items, {news_id: {items[0].sources[0].id: f"x\ny\nTracked as {cve}, it is critical."}})
        self.assertIn(f"KEV alert item {alert_id} joined item {news_id}", "\n".join(logs.output))
        async with self.Session() as s:
            self.assertIsNone(await s.get(Item, alert_id))
            row = (await self._load(s, [news_id]))[0]
            self.assertEqual(row.headline, "Arista patches new VeloCloud Orchestrator zero-day")  # keeps its headline
            self.assertTrue(row.kev)
            self.assertEqual(row.last_event_at, t0)  # and its time
            self.assertEqual(len(row.sources), 2)


    async def test_breach_shadow_logs_and_merges_nothing(self):
        from app import dedupe

        t0 = datetime.now(UTC) - timedelta(days=1)
        async with self.Session() as s:
            src = Source(name="SecurityWeek", feed_url="https://test.invalid/sw2", stream=Stream.main)
            s.add(src)
            await s.flush()
            old = await self._row(s, src, "Capcom confirms data breach affecting 11.7 million accounts", t0)
            new = await self._row(s, src, "11 Million Impacted by Capcom Data Breach", t0 + timedelta(hours=12))
            far = await self._row(s, src, "Capcom breach notice", t0 - timedelta(hours=80))
            for i in (old, new, far):
                i.category = Category.breach
            await s.commit()
            with self.assertLogs("app.dedupe", level="INFO") as logs:
                self.assertEqual(await dedupe.breach_shadow(s, new.id, new.headline, new.last_event_at), 1)
            await s.commit()
            self.assertIn(f"item {new.id} would merge with item {old.id} (shared capcom)", "\n".join(logs.output))
            left = set(await s.scalars(select(Item.id).where(Item.id.in_([old.id, new.id, far.id]))))
            self.assertEqual(left, {old.id, new.id, far.id})


    async def test_p1_remerge_dry_run_writes_nothing_and_apply_needs_sign_off(self):
        from unittest import mock

        from app import p1_remerge
        from app.models import Vendor
        from app.seed import VENDORS

        cve, old = "CVE-2026-114625", "CVE-2026-93952"
        t0 = datetime.now(UTC) - timedelta(days=1)
        async with self.Session() as s:
            v = next(x for x in VENDORS if x["slug"] == "arista")
            s.add(Vendor(slug=v["slug"], name=v["name"], aliases=v["aliases"], domain=v["domain"]))
            bc = Source(name="BleepingComputer", feed_url="https://test.invalid/bc4", stream=Stream.main)
            cisa = Source(name="CISA", feed_url="https://test.invalid/cisa2", stream=Stream.main)
            s.add_all([bc, cisa])
            await s.flush()
            a = await self._row(s, bc, "Arista patches new VeloCloud Orchestrator zero-day exploited in attacks", t0, [cve, old])
            b = await self._row(s, bc, "Arista Warns of Critical VeloCloud SQL Injection Zero-Day Exploited in Attacks",
                                t0 + timedelta(hours=2), [cve, old])
            other = await self._row(s, bc, "PHP shares mitigation for new RCE vulnerability", t0 + timedelta(hours=3), ["CVE-2026-115560"])
            url = "https://www.cisa.gov/news-events/alerts/2026/10/23/cisa-adds-one-known-exploited-vulnerability-catalog"
            alert = Item(stream=Stream.main, headline="CISA Adds One Known Exploited Vulnerability to Catalog", primary_url=url,
                         category=Category.vulnerability, last_event_at=t0 + timedelta(hours=19), last_event_kind="published",
                         cve_id=cve, kev=True)
            s.add(alert)
            await s.flush()
            s.add(ItemSource(item_id=alert.id, source_id=cisa.id, url=url, title=alert.headline, published_at=alert.last_event_at))
            s.add(ItemCve(item_id=alert.id, cve_id=cve, position=0, subject=True))
            await s.commit()
            ids = frozenset({a.id, b.id, other.id, alert.id})
            srcs = {i.id: i.sources[0].id for i in await self._load(s, [a.id, b.id])}
        fetched = {srcs[a.id]: f"x\ny\nTracked as {cve}, it is critical.\nEarlier: {old}.",
                   srcs[b.id]: f"x\ny\nThe flaw is tracked as {cve}."}
        want = {("cve", b.id, a.id), ("alert", alert.id, a.id)}

        async def count(s):
            return await s.scalar(select(func.count()).select_from(Item).where(Item.id.in_(ids)))

        from sqlalchemy import func

        with mock.patch.object(p1_remerge, "EXPECTED", frozenset(want)):
            async with self.Session() as s:
                plan = await p1_remerge.run(s, False, ids, fetched)
                self.assertEqual(set(plan.merges), want)
                self.assertEqual(plan.stop, [])
                self.assertEqual(plan.flags, {a.id: {cve}, b.id: {cve}})
                self.assertEqual(await count(s), 4)  # dry run: nothing written
                with self.assertRaises(SystemExit):  # no sign-off yet
                    await p1_remerge.run(s, True, ids, fetched)
                self.assertEqual(await count(s), 4)
            with mock.patch.object(p1_remerge, "SIGNED_OFF", frozenset(want)):
                async with self.Session() as s:
                    with self.assertLogs("app.p1_remerge", level="INFO") as logs:
                        await p1_remerge.run(s, True, ids, fetched)
                    self.assertEqual(set(await s.scalars(select(Item.id).where(Item.id.in_(ids)))), {a.id, other.id})
                    row = (await self._load(s, [a.id]))[0]
                    self.assertTrue(row.kev)
                    self.assertEqual(len(row.sources), 3)
            self.assertIn("p1 remerge (verification): 0 vendor tags, 0 rows flagged, 0 merges", "\n".join(logs.output))

        # A merge outside EXPECTED is a stop condition.
        async with self.Session() as s:
            c = await self._row(s, bc, "Arista VeloCloud zero-day exploited again", t0 + timedelta(hours=4), [cve],
                                excerpt=f"Attackers exploit {cve} again.")
            await s.commit()
            plan = await p1_remerge.run(s, False, frozenset({a.id, c.id}), {**fetched})
            self.assertTrue(any("not in EXPECTED" in x for x in plan.stop))


    async def _gaining_pair(self, s, src, tag):
        """An earlier row whose CVE is a subject flag only, and a later row that gains it."""
        cve = f"CVE-2026-7{tag}"
        t0 = datetime.now(UTC) - timedelta(days=1)
        await s.merge(Cve(id=cve))
        first = await self._row(s, src, f"First story {tag}", t0)
        s.add(ItemCve(item_id=first.id, cve_id=cve, position=0, subject=True))
        later = await self._row(s, src, f"Later story {tag}", t0 + timedelta(hours=5))
        await s.commit()
        return cve, first.id, later.id

    async def _gain(self, item_id, cve):
        async with self.Session() as s:
            items = await self._load(s, [item_id])
            await article_cves.after_fetch(s, items, {item_id: {items[0].sources[0].id: f"x\ny\nIt is tracked as {cve}."}})

    async def _left(self, ids):
        async with self.Session() as s:
            return set(await s.scalars(select(Item.id).where(Item.id.in_(ids))))

    async def test_held_rows_wait_for_the_p1_apply(self):
        from unittest import mock

        from app import dedupe, jobstate

        async with self.Session() as s:
            src = Source(name="The Record", feed_url="https://test.invalid/rec9", stream=Stream.main)
            s.add(src)
            await s.flush()
            cve, first, later = await self._gaining_pair(s, src, "001")
        with mock.patch.object(dedupe, "REMERGE_HOLD", frozenset({first})):
            with self.assertLogs("app.article_cves", level="INFO") as logs:
                await self._gain(later, cve)
            self.assertIn(f"item {later} would merge into item {first}, skipped", "\n".join(logs.output))
            self.assertEqual(await self._left([first, later]), {first, later})  # held: not merged

            # Once the P1 apply has run, the hold is released.
            async with self.Session() as s:
                cve2, first2, later2 = await self._gaining_pair(s, src, "002")
                await jobstate.put(s, dedupe.HOLD_STATE, datetime.now(UTC))
                await s.commit()
        with mock.patch.object(dedupe, "REMERGE_HOLD", frozenset({first2})):
            await self._gain(later2, cve2)
        self.assertEqual(await self._left([first2, later2]), {first2})

    async def test_live_merge_rules_off(self):
        from tests.test_merge_rules import live_merge_rules

        async with self.Session() as s:
            src = Source(name="The Record", feed_url="https://test.invalid/rec10", stream=Stream.main)
            s.add(src)
            await s.flush()
            cve, first, later = await self._gaining_pair(s, src, "003")
        with live_merge_rules(False):
            # "tracked as" is off, so the later row's CVE is context, and the earlier row's flag is ignored.
            await self._gain(later, cve)
        self.assertEqual(await self._left([first, later]), {first, later})


    async def test_live_merge_rules_off_keeps_alert_rows(self):
        from tests.test_merge_rules import live_merge_rules

        cve = "CVE-2026-7004"
        t0 = datetime.now(UTC) - timedelta(days=1)
        async with self.Session() as s:
            bc = Source(name="BleepingComputer", feed_url="https://test.invalid/bc11", stream=Stream.main)
            cisa = Source(name="CISA", feed_url="https://test.invalid/cisa11", stream=Stream.main)
            s.add_all([bc, cisa])
            await s.flush()
            news = await self._row(s, bc, "Vendor patches zero-day", t0)
            await s.merge(Cve(id=cve))
            url = "https://www.cisa.gov/news-events/alerts/2026/10/23/cisa-adds-one-known-exploited-vulnerability-catalog-11"
            alert = Item(stream=Stream.main, headline="CISA Adds One Known Exploited Vulnerability to Catalog", primary_url=url,
                         category=Category.vulnerability, last_event_at=t0 + timedelta(hours=19), last_event_kind="published",
                         cve_id=cve, kev=True)
            s.add(alert)
            await s.flush()
            s.add(ItemSource(item_id=alert.id, source_id=cisa.id, url=url, title=alert.headline, published_at=alert.last_event_at))
            s.add(ItemCve(item_id=alert.id, cve_id=cve, position=0, subject=True))
            await s.commit()
            news_id, alert_id = news.id, alert.id
        with live_merge_rules(False):
            async with self.Session() as s:
                items = await self._load(s, [news_id])
                await article_cves.after_fetch(s, items, {news_id: {items[0].sources[0].id: f"Attackers exploit {cve}."}})
        self.assertEqual(await self._left([news_id, alert_id]), {news_id, alert_id})


    async def _pan_setup(self, s):
        """Palo Alto (a vendor feed) and two CVEs: PHP's (CPE vendor php) and a PAN-OS one."""
        from app.models import Vendor

        pan = Vendor(slug="palo-alto-networks", name="Palo Alto Networks", aliases=["Palo Alto Networks", "PAN-OS"])
        s.add(pan)
        await s.flush()
        s.add_all([
            Cve(id="CVE-2026-109618", cpes=[{"criteria": "cpe:2.3:a:php:php:*:*:*:*:*:*:*:*", "versionEndExcluding": "8.2.35"},
                                             {"criteria": "cpe:2.3:o:paloaltonetworks:pan-os:*:*:*:*:*:*:*:*", "versionEndExcluding": "10.2.7"}]),
            Cve(id="CVE-2026-0322", cpes=[{"criteria": "cpe:2.3:o:paloaltonetworks:pan-os:*:*:*:*:*:*:*:*"}]),
        ])
        feed = Source(name="Palo Alto Networks", feed_url="https://test.invalid/pan", stream=Stream.main, vendor_id=pan.id)
        bc = Source(name="BleepingComputer", feed_url="https://test.invalid/bc-pan", stream=Stream.main)
        s.add_all([feed, bc])
        await s.flush()
        return pan, feed, bc

    async def test_a_vendor_feed_owns_only_its_vendors_rows(self):
        from types import SimpleNamespace

        from app import ownership

        async with self.Session() as s:
            pan, _, _ = await self._pan_setup(s)
            await s.commit()
            news = lambda *titles: list(titles)  # noqa: E731
            self.assertFalse(await ownership.owns(s, pan.id, "CVE-2026-109618", news("PHP warns admins of two critical flaws")))
            self.assertTrue(await ownership.owns(s, pan.id, "CVE-2026-0322", news("Hackers exploit firewalls")))
            # No vendor data: a news headline must name the vendor, or the feed is alone on the row.
            self.assertTrue(await ownership.owns(s, pan.id, None, news("Palo Alto Networks warns of PAN-OS flaw")))
            self.assertFalse(await ownership.owns(s, pan.id, None, news("PHP warns admins of two critical flaws")))
            self.assertTrue(await ownership.owns(s, pan.id, None, []))
            self.assertFalse(await ownership.owns(s, None, None, []))
            src = lambda t, v: SimpleNamespace(title=t, url="https://test.invalid/x", source=SimpleNamespace(vendor_id=v))  # noqa: E731
            self.assertEqual(ownership.news_titles([src("A", None), src("B", pan.id)]), ["A"])

    async def _ingest_pan_advisory(self, s, feed, title, cve, at):
        import time

        from app import ingest
        from app.models import Vendor
        from app.tagging import VendorMatcher

        entry = {"link": f"https://security.paloaltonetworks.com/{cve}", "id": cve, "title": title,
                 "summary": f"<p>{title}. {cve} affects products.</p>", "published_parsed": time.gmtime(at.timestamp())}
        matcher = VendorMatcher((await s.scalars(select(Vendor))).all())
        await ingest.ingest_source(s, feed, [entry], matcher, datetime.now(UTC))
        await s.commit()

    async def test_palo_alto_does_not_take_over_a_php_row_at_ingest(self):
        t0 = datetime.now(UTC) - timedelta(hours=20)
        async with self.Session() as s:
            pan, feed, bc = await self._pan_setup(s)
            php = await self._row(s, bc, "PHP warns admins of two critical flaws", t0, ["CVE-2026-109618"],
                                  excerpt="PHP disclosed CVE-2026-109618 in its core.")
            panos = await self._row(s, bc, "Palo Alto Networks warns of PAN-OS flaw", t0, ["CVE-2026-0322"],
                                    excerpt="CVE-2026-0322 lets attackers run code.")
            await s.commit()
            php_id, panos_id, pan_id = php.id, panos.id, pan.id
            await self._ingest_pan_advisory(s, feed, "CVE-2026-109618 Impact of Critical Vulnerabilities in PHP on Palo Alto Networks Products",
                                            "CVE-2026-109618", t0 + timedelta(hours=5))
            await self._ingest_pan_advisory(s, feed, "CVE-2026-0322 PAN-OS: Authenticated Remote Code Execution",
                                            "CVE-2026-0322", t0 + timedelta(hours=5))
        async with self.Session() as s:
            rows = {i.id: i for i in await self._load(s, [php_id, panos_id])}
            self.assertEqual(len(rows[php_id].sources), 2)  # the advisory joined
            self.assertEqual((rows[php_id].headline, rows[php_id].vendor_id), ("PHP warns admins of two critical flaws", None))
            # On its own vendor's CVE the advisory still wins the headline and tags the row.
            self.assertEqual(len(rows[panos_id].sources), 2)
            self.assertEqual((rows[panos_id].headline, rows[panos_id].vendor_id),
                             ("CVE-2026-0322 PAN-OS: Authenticated Remote Code Execution", pan_id))

    async def test_a_merge_keeps_the_news_headline_and_drops_the_feeds_vendor(self):
        t0 = datetime.now(UTC) - timedelta(hours=20)
        cve = "CVE-2026-109618"
        async with self.Session() as s:
            pan, feed, bc = await self._pan_setup(s)
            php = await self._row(s, bc, "PHP warns admins of two critical flaws", t0, [cve])
            advisory = await self._row(s, feed, "CVE-2026-109618 Impact of Critical Vulnerabilities in PHP on Palo Alto Networks Products",
                                       t0 + timedelta(hours=10), [cve])
            advisory.vendor_id = pan.id  # as the feed tagged it before the ownership rule
            await s.commit()
            survivor = article_cves.Row(php.id, t0, t0, False, cves={cve}, subject={cve})
            merged = article_cves.Row(advisory.id, t0 + timedelta(hours=10), t0 + timedelta(hours=10), False, cves={cve}, subject={cve})
            await article_cves.merge(s, survivor, merged, "test")
            await s.commit()
            row = await s.get(Item, php.id)
            await s.refresh(row)
            self.assertEqual((row.headline, row.vendor_id), ("PHP warns admins of two critical flaws", None))

    async def test_p1_remerge_checks_the_survivors_headline_and_vendor(self):
        from unittest import mock

        from app import p1_remerge

        t0 = datetime.now(UTC) - timedelta(hours=20)
        cve = "CVE-2026-109618"
        async with self.Session() as s:
            pan, feed, bc = await self._pan_setup(s)
            from app.models import Vendor
            from app.seed import VENDORS

            v = next(x for x in VENDORS if x["slug"] == "arista")
            s.add(Vendor(slug=v["slug"], name=v["name"], aliases=v["aliases"], domain=v["domain"]))
            php = await self._row(s, bc, "PHP warns admins of two critical flaws", t0, [cve], excerpt=f"PHP disclosed {cve}.")
            big = await self._row(s, feed, "CVE-2026-109618 Impact of Critical Vulnerabilities in PHP on Palo Alto Networks Products",
                                  t0 + timedelta(hours=10), [cve], excerpt=f"{cve} affects PAN-OS.")
            big.vendor_id = pan.id
            await s.commit()
            ids = frozenset({php.id, big.id})
        good = {php.id: ("PHP warns admins of two critical flaws", None)}
        with mock.patch.object(p1_remerge, "EXPECTED", frozenset({("cve", big.id, php.id)})), \
             mock.patch.object(p1_remerge, "EXPECTED_AFTER", good):
            async with self.Session() as s:
                plan = await p1_remerge.run(s, False, ids, {})
            self.assertEqual(plan.merges, [("cve", big.id, php.id)])
            self.assertEqual(plan.stop, [])
            self.assertEqual(plan.after[php.id][0], good[php.id])
            with mock.patch.object(p1_remerge, "SIGNED_OFF", frozenset(plan.merges)):
                async with self.Session() as s:
                    with self.assertLogs("app.p1_remerge", level="INFO") as logs:
                        await p1_remerge.run(s, True, ids, {})
            self.assertIn("p1 remerge (verification): 0 vendor tags, 0 rows flagged, 0 merges, 0 breach pairs logged, 0 stop conditions",
                          "\n".join(logs.output))
        # A survivor that would show something else stops the plan.
        async with self.Session() as s:
            php2 = await self._row(s, bc, "PHP warns admins again", t0, [cve], excerpt=f"PHP disclosed {cve}.")
            await s.commit()
        with mock.patch.object(p1_remerge, "EXPECTED_AFTER", {php2.id: ("Something else", "palo-alto-networks")}):
            async with self.Session() as s:
                plan = await p1_remerge.run(s, False, frozenset({php2.id}), {})
        self.assertTrue(any(f"item {php2.id} would show" in x for x in plan.stop))


if __name__ == "__main__":
    unittest.main()
