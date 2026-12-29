from datetime import date, datetime

from pydantic import BaseModel, ConfigDict

from app.models import Category, Health, PatchStatus, Severity, Stream


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class VendorRef(ORM):
    slug: str
    name: str
    logo_path: str | None


class VendorOut(VendorRef):
    id: int
    aliases: list[str]
    domain: str | None
    items_7d: int = 0


class SourceLink(BaseModel):
    name: str
    url: str
    published_at: datetime | None


class FeedItem(BaseModel):
    id: int
    headline: str
    primary_url: str
    vendor: VendorRef | None
    category: Category
    cve_id: str | None
    cvss: float | None
    severity: Severity | None
    kev: bool
    kev_due_date: datetime | None  # CISA remediation deadline when the row's CVE is in KEV
    exploited: bool  # headline says exploited / zero-day and no CVE is known yet
    patch_status: PatchStatus  # rolled up from vendor / NVD data; "no fix yet" on home
    stale: bool  # CVE >90 days old, not in KEV, no exploitation headline: dimmed, left out of totals
    epss: float | None
    sources: list[SourceLink]
    last_event_at: datetime
    last_event_kind: str | None
    # False for a plain row with no summary and no usable feed excerpt: headline link only.
    expandable: bool
    summary: str | None = None  # the row summary (hover card, expanded row); None when there is none
    poc: bool = False  # the articles state a public proof of concept (quote-verified, app/facts.py)


class Excerpt(BaseModel):
    """The feed's own excerpt (first sentences, at most 220 chars), shown when there is no summary."""

    source: str
    text: str


class FeedPage(BaseModel):
    items: list[FeedItem]
    total: int


class FixedVersion(BaseModel):
    product: str
    version: str


class CveDetail(ORM):
    id: str
    description: str | None
    published_at: datetime | None
    cvss_version: str | None
    cvss_vector: str | None
    base_score: float | None
    base_severity: Severity | None
    impact_score: float | None
    exploitability_score: float | None
    cpes: list | None
    references: list | None
    epss: float | None
    epss_percentile: float | None
    kev: bool
    kev_added_at: datetime | None
    # When enrichment last ran. Null means kev / scores are defaults, not checked facts.
    fetched_at: datetime | None
    nvd_status: str | None
    affected: str | None  # "PAN-OS 10.2.0 before 10.2.9-h1, ..." from CPE, else the CNA's ranges
    patch_status: PatchStatus | None
    patch_url: str | None
    fixed_versions: list["FixedVersion"] | None
    workaround_url: str | None
    kev_due_date: datetime | None  # CISA's remediation deadline for federal agencies
    exploited_source: str | None  # who else lists it as exploited ("ENISA"), in KEV or not
    exploited_since: datetime | None  # the day that source added it, midnight UTC


class MsrcDetail(ORM):
    url: str
    title: str
    revision_note: str | None
    revised_at: datetime | None
    product: str | None
    severity: str | None
    exploited: bool | None
    publicly_disclosed: bool | None
    release: str | None
    kbs: list | None
    fixed_builds: list | None


class Action(BaseModel):
    """Model-read from the articles. Workaround sentence only: fixed versions, CVSS, KEV and
    patch status never come from the model."""

    workaround: str | None = None


class ArticleFacts(BaseModel):
    """What the articles state (quote-verified); shown only after vendor data, as "per article"."""
    affected: str | None = None
    fixed: str | None = None
    # When the fix names one version per release branch: [{"version", "branch"}], one line each.
    fixed_branches: list[dict] | None = None


class ItemDetail(FeedItem):
    article_facts: ArticleFacts | None = None
    excerpt: Excerpt | None
    action: Action | None  # model-read from the articles, CVE rows only
    patch_url: str | None
    first_seen_at: datetime
    cve: CveDetail | None
    msrc: MsrcDetail | None


class CvePageOut(BaseModel):
    """What /cve/[id] shows. archived_at is set once the CVE has left the board: the page is then a
    copy from that day, with KEV and the exploited lists as they are now."""

    item: ItemDetail
    archived_at: datetime | None


class CvePageRef(BaseModel):
    id: str
    updated_at: datetime  # the newest event on its row


class ArchivedCve(BaseModel):
    id: str
    headline: str
    cvss: float | None
    kev: bool
    last_event_at: datetime


class CveRow(BaseModel):
    id: str
    description: str | None
    vendor: VendorRef | None
    # From the same source as product: CPE, else the CNA, else the KEV catalog; the row tag last.
    vendor_name: str | None
    product: str | None
    cvss: float | None
    severity: Severity | None
    epss: float | None
    kev: bool
    exploited_source: str | None  # who else lists it as exploited ("ENISA"), in KEV or not
    patch_status: PatchStatus | None
    published_at: datetime | None
    item_id: int | None


class ElsewhereItem(BaseModel):
    id: int
    headline: str
    url: str
    source: str
    published_at: datetime | None
    topic: str | None  # app/topics.py; None until classified


class SourceStatus(ORM):
    name: str
    stream: Stream
    health: Health
    last_ok_at: datetime | None
    last_error: str | None
    # Last fetch: {"entries", "kept", "merged", "seen", "ads", "future", "too_old", "invalid"},
    # or {"not_modified": true} / {"error": ...}. Null before the first fetch.
    last_counts: dict | None


class SummariesStatus(BaseModel):
    state: str  # ok | auth_failing | quota | error | no_key | pending
    at: datetime | None
    detail: str | None


class SyncStatus(BaseModel):
    last_started_at: datetime | None
    last_finished_at: datetime | None
    last_ok: bool | None
    skipped_ads: int | None
    next_run_at: datetime | None
    interval_minutes: int


class Counts(BaseModel):
    critical_24h: int
    high_24h: int
    medium_24h: int
    low_24h: int
    items_24h: int
    articles_24h: int  # main-stream articles published in the last 24h (rows can hold several)
    kev_added_7d: int
    kev_due_7d: int  # CVEs on the board whose CISA KEV due date falls in the next 7 days
    critical_7d: int
    high_7d: int
    medium_7d: int
    low_7d: int


class KevRow(BaseModel):
    cve_id: str
    vendor: str | None
    product: str | None
    date_added: date
    due_date: date | None  # CISA's remediation deadline
    item_id: int | None  # a row on the board for this CVE, if any
    cvss: float | None  # NVD base score, when the CVE is on the board and scored
    severity: Severity | None


class Status(BaseModel):
    now: datetime
    sync: SyncStatus
    # total / ok / failing count enabled sources only. Disabled ones are listed, not counted.
    sources_total: int
    sources_ok: int
    sources_failing: int
    sources_disabled: int
    sources: list[SourceStatus]
    counts: Counts
    summaries: SummariesStatus


class ActivityHour(BaseModel):
    start: datetime  # UTC hour
    items: int  # main rows first seen in this hour
    critical: int  # of those, now Critical, KEV or exploited


class BoardEventOut(ORM):
    id: int | None  # None: derived from the data, not recorded
    key: str  # stable identity (kind, subject, detail, time)
    at: datetime
    kind: str  # ingest | kev | nvd | cluster | services | summary
    subject: str
    detail: str
    item_id: int | None


class Activity(BaseModel):
    hours: list[ActivityHour]  # 24, oldest first; the last is the current hour
    peak_7d: int  # the busiest single hour of the last 7 days (the trace's scale)
    events: list[BoardEventOut]  # newest first


class DigestArticle(BaseModel):
    """One board row (a cluster of articles about one story), as /digest returns it."""

    id: int
    title: str  # the row's headline
    source: str | None  # the outlet of the row's primary article
    url: str  # the primary article
    published_at: datetime  # the row's time: its earliest news source
    vendor: str | None
    severity: Severity | None  # the displayed CVE's; null for rows without a scored CVE
    cve_ids: list[str]
    summary: str | None
    # Added 2026-12-12, all from the row as the site shows it. Most rows are plain news with no
    # vendor tag and no CVE, so vendor, severity and cve_ids are empty on them by design.
    vendor_slug: str | None  # the tag's slug: the key for /logo/{vendor} and for ?stack=
    category: Category
    in_kev: bool  # the row's displayed CVE is in CISA's KEV catalog
    exploited: bool  # a headline reports exploitation and no CVE is known yet
    cvss_score: float | None  # the displayed CVE's base score


class DigestCve(BaseModel):
    id: str
    published_at: datetime | None  # NVD's publish date; null (window=board only) until NVD has it
    vendor: str | None
    product: str | None
    cvss_score: float | None
    cvss_vector: str | None
    in_kev: bool
    epss: float | None
    vendor_slug: str | None  # set when vendor is one of the seeded vendors (added 2026-12-12)


class Digest(BaseModel):
    generated_at: datetime
    window_hours: int
    articles: list[DigestArticle]
    cves: list[DigestCve]
