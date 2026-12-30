"""Fills an empty test database with a copy of the live board (public API answers), re-dated so the
last 24 hours hold a normal day's stories. Test runs only: nothing here touches the live site."""
import asyncio, json, os, sys, time, urllib.request
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

sys.path.insert(0, ".")
from sqlalchemy import select
from app.db import SessionLocal
from app.ingest import prune
from app.models import *
from app.seed import seed
from app.services import poll

UP = os.environ.get("COPY_FROM", "https://api.darkwire.tech")


def get(path):
    for wait in (5, 20, 65, 0):
        try:
            with urllib.request.urlopen(urllib.request.Request(UP + path, headers={"User-Agent": "darkwire-test"}), timeout=60) as r:
                return json.loads(r.read())
        except Exception as e:
            if not wait: raise
            print("retry", path, repr(e), flush=True); time.sleep(wait)


def pages(path, key=None):
    out, off = [], 0
    while True:
        got = get(f"{path}{'&' if '?' in path else '?'}limit=100&offset={off}")
        rows = got[key] if key else got
        out += rows; off += 100
        if len(rows) < 100: return out


dt = lambda s: datetime.fromisoformat(s.replace("Z", "+00:00")) if s else None
dec = lambda x: None if x is None else Decimal(str(x))


async def main():
    feed, cves, kev, other = pages("/feed", "items"), pages("/cves"), get("/kev?days=7"), get("/elsewhere?limit=100&days=7")
    now = datetime.now(UTC)
    live24 = sum(dt(i["last_event_at"]) > now - timedelta(hours=24) for i in feed)
    print(f"live board: {len(feed)} stories, {live24} in the last 24 h, {len(cves)} CVEs", flush=True)
    DAY = 16
    def when(k):
        if k < DAY: return now - timedelta(minutes=20 + k * 85)
        first, last = dt(feed[DAY]["last_event_at"]), dt(feed[-1]["last_event_at"])
        part = (first - dt(feed[k]["last_event_at"])) / max(first - last, timedelta(seconds=1))
        return now - timedelta(hours=25) - part * timedelta(days=12)
    async with SessionLocal() as s:
        await seed(s)
        vs = {v.slug: v for v in await s.scalars(select(Vendor))}
        src = {x.name: x for x in await s.scalars(select(Source))}
        main_src = next(x for x in src.values() if x.stream == Stream.main)
        known = {c["id"]: c for c in cves}
        for i in feed:
            if i["cve_id"] and i["cve_id"] not in known:
                known[i["cve_id"]] = dict(id=i["cve_id"], description=None, cvss=i["cvss"], severity=i["severity"], epss=i["epss"], kev=i["kev"], patch_status=i["patch_status"], published_at=None)
        for c in known.values():
            s.add(Cve(id=c["id"], description=c["description"], base_score=dec(c["cvss"]), base_severity=c["severity"] and Severity(c["severity"]), epss=c["epss"], kev=c["kev"], kev_added_at=now - timedelta(days=3) if c["kev"] else None, patch_status=c["patch_status"] and PatchStatus(c["patch_status"]), published_at=dt(c["published_at"]), fetched_at=now))
        for k in kev:
            s.add(KevEntry(cve_id=k["cve_id"], vendor=k["vendor"], product=k["product"], date_added=date.fromisoformat(k["date_added"]), due_date=k["due_date"] and date.fromisoformat(k["due_date"])))
        await s.flush()
        used = set()
        for k, i in enumerate(feed):
            at = when(k); v = i["vendor"] and vs.get(i["vendor"]["slug"])
            row = Item(stream=Stream.main, headline=i["headline"], primary_url=i["primary_url"], category=Category(i["category"]), vendor_id=v.id if v else None, cve_id=i["cve_id"], cvss=dec(i["cvss"]), severity=i["severity"] and Severity(i["severity"]), kev=i["kev"], exploited=i["exploited"], epss=i["epss"], patch_status=PatchStatus(i["patch_status"]), summary=i["summary"], first_seen_at=at, changed_at=at, last_event_at=at, last_event_kind=i["last_event_kind"])
            s.add(row); await s.flush()
            for l in i["sources"]:
                if l["url"] in used: continue
                used.add(l["url"])
                s.add(ItemSource(item_id=row.id, source_id=src.get(l["name"], main_src).id, url=l["url"], title=i["headline"], published_at=at))
            if i["cve_id"]: s.add(ItemCve(item_id=row.id, cve_id=i["cve_id"], position=0, subject=True))
        else_src = next(x for x in src.values() if x.stream == Stream.elsewhere)
        for e in other:
            at = min(dt(e["published_at"]) or now, now)
            row = Item(stream=Stream.elsewhere, headline=e["headline"], primary_url=e["url"], category=Category.news, topic=e["topic"], first_seen_at=at, last_event_at=at, last_event_kind="published")
            s.add(row); await s.flush()
            if e["url"] not in used:
                used.add(e["url"]); s.add(ItemSource(item_id=row.id, source_id=src.get(e["source"], else_src).id, url=e["url"], title=e["headline"], published_at=at))
        # Two made-up stories past the 14 days: the cleanup removes them and, on the branch, keeps their CVE pages.
        for n in (1, 2):
            at = now - timedelta(days=15 + n); cid = f"CVE-2026-9980{n}"
            s.add(Cve(id=cid, description="A made-up flaw for a test run lets a remote attacker run commands on an example gateway.", base_score=Decimal("9.8"), base_severity=Severity.critical, fetched_at=now, published_at=at)); await s.flush()
            row = Item(stream=Stream.main, headline=f"Example gateway flaw {n} (made up for a test run)", primary_url=f"https://news.example/test-run-{n}", category=Category.vulnerability, vendor_id=vs["microsoft"].id, cve_id=cid, cvss=Decimal("9.8"), severity=Severity.critical, summary="A made-up story for a test run.", first_seen_at=at, changed_at=at, last_event_at=at, last_event_kind="published")
            s.add(row); await s.flush()
            s.add(ItemSource(item_id=row.id, source_id=main_src.id, url=row.primary_url, title=row.headline, published_at=at)); s.add(ItemCve(item_id=row.id, cve_id=cid, position=0, subject=True))
        s.add(SyncRun(started_at=now, finished_at=now, ok=True))
        for x in src.values(): x.health, x.last_ok_at, x.last_fetched_at = Health.ok, now, now
        await s.commit()
        print("cleanup removed", await prune(s, now)); await s.commit()
    try: await poll()
    except Exception as e: print("services", repr(e))

asyncio.run(main())
