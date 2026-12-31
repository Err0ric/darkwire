// Typed client for the darkwire API. Types mirror api/app/schemas.py; keep them in sync.
// Datetimes arrive as ISO 8601 strings (UTC).

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "")

export type Stream = "main" | "elsewhere" | "enrichment"
export type Health = "unknown" | "ok" | "failing" | "disabled"
export type Category = "vulnerability" | "breach" | "ransomware" | "advisory" | "research" | "news"
export type Severity = "critical" | "high" | "medium" | "low" | "none"
export type PatchStatus = "patched" | "no_fix" | "workaround" | "unverified"
export type Tab = "all" | "vulnerabilities" | "breaches" | "ransomware" | "advisories" | "research" | "kev"

export interface VendorRef {
  slug: string
  name: string
  logo_path: string | null
}

export interface VendorOut extends VendorRef {
  id: number
  aliases: string[]
  domain: string | null
  items_7d: number
}

export interface SourceLink {
  name: string
  url: string
  published_at: string | null
}

export interface FeedItem {
  id: number
  headline: string
  primary_url: string
  vendor: VendorRef | null
  category: Category
  cve_id: string | null
  cvss: number | null
  severity: Severity | null
  kev: boolean
  kev_due_date: string | null // CISA deadline, midnight UTC, when in KEV
  exploited: boolean // headline says exploited / zero-day and no CVE is known yet
  patch_status: PatchStatus // rolled up from vendor / NVD data
  stale: boolean // CVE >90 days old, not in KEV, no exploitation headline: dimmed, left out of totals
  epss: number | null
  sources: SourceLink[]
  last_event_at: string
  last_event_kind: string | null
  /** False for a plain row with no summary and no usable feed excerpt: headline link only. */
  expandable: boolean
  /** The row summary, when there is one (hover card, expanded row). */
  summary: string | null
  /** The articles state a public proof of concept (quote-verified). */
  poc: boolean
}

export interface FeedPage {
  items: FeedItem[]
  total: number
}

export interface CveDetail {
  id: string
  description: string | null
  published_at: string | null
  cvss_version: string | null
  cvss_vector: string | null
  base_score: number | null
  base_severity: Severity | null
  impact_score: number | null
  exploitability_score: number | null
  cpes: unknown[] | null
  references: unknown[] | null
  epss: number | null
  epss_percentile: number | null
  kev: boolean
  kev_added_at: string | null
  // When enrichment last ran. Null means kev / scores are defaults, not checked facts.
  fetched_at: string | null
  nvd_status: string | null
  affected: string | null // "PAN-OS 10.2.0 before 10.2.9-h1, ..."
  patch_status: PatchStatus | null
  patch_url: string | null
  fixed_versions: { product: string; version: string }[] | null
  workaround_url: string | null // NVD reference tagged Mitigation
  kev_due_date: string | null // CISA remediation deadline, midnight UTC
  /** Who other than CISA lists it as exploited ("ENISA"), in KEV or not. Absent from an older API. */
  exploited_source?: string | null
  exploited_since?: string | null // the day that source added it, midnight UTC
}

export interface MsrcDetail {
  url: string
  title: string
  revision_note: string | null
  revised_at: string | null
  product: string | null
  severity: string | null
  exploited: boolean | null
  publicly_disclosed: boolean | null
  release: string | null
  kbs: { kb: string; url: string | null }[] | null
  fixed_builds: { product: string; build: string }[] | null
}

export interface ItemDetail extends FeedItem {
  /** What the articles state (quote-verified), shown only after vendor data, as "per article". */
  article_facts: {
    affected: string | null
    fixed: string | null
    /** One version per release branch, shown one per line. */
    fixed_branches?: { version: string; branch: string }[] | null
  } | null
  /** The feed's own excerpt (first sentences, at most 220 chars), sent when there is no summary. */
  excerpt: { source: string; text: string } | null
  /** Workaround read from the articles by the summary model, CVE rows only. Never versions. */
  action: { workaround: string | null } | null
  patch_url: string | null
  first_seen_at: string
  cve: CveDetail | null
  msrc: MsrcDetail | null
}

/** GET /cve-pages/{id}: what /cve/[id] shows, on the board or after it. */
export interface CvePage {
  item: ItemDetail
  /** Set once the CVE has left the board: a copy from that day, with today's KEV. */
  archived_at: string | null
}

/** One line of the sitemap. */
export interface CvePageRef {
  id: string
  updated_at: string
}

/** A vendor's CVE that has left the board. */
export interface ArchivedCve {
  id: string
  headline: string
  cvss: number | null
  kev: boolean
  last_event_at: string
}

export interface CveRow {
  id: string
  description: string | null
  vendor: VendorRef | null
  /** The tagged vendor's name, else the vendor from CPE or the CNA's affected list. */
  vendor_name: string | null
  product: string | null
  cvss: number | null
  severity: Severity | null
  epss: number | null
  kev: boolean
  /** Who other than CISA lists it as exploited ("ENISA"), in KEV or not. Absent from an older API. */
  exploited_source?: string | null
  patch_status: PatchStatus | null
  published_at: string | null
  item_id: number | null
}

export interface ElsewhereItem {
  id: number
  headline: string
  url: string
  source: string
  published_at: string | null
  /** privacy, surveillance, disinfo, courts, policy, rights, cybercrime; null = not tagged. */
  topic: string | null
}

export interface SourceStatus {
  name: string
  stream: Stream
  health: Health
  last_ok_at: string | null
  last_error: string | null
  /** Last fetch: kept / merged / seen / ads / future / too_old / invalid, or not_modified / error. */
  last_counts: Record<string, number | boolean | string> | null
}

export type SummariesState = "ok" | "auth_failing" | "quota" | "error" | "no_key" | "pending"

export interface SyncStatus {
  last_started_at: string | null
  last_finished_at: string | null
  last_ok: boolean | null
  skipped_ads: number | null
  next_run_at: string | null
  interval_minutes: number
}

export interface Counts {
  critical_24h: number
  high_24h: number
  medium_24h: number
  low_24h: number
  items_24h: number
  articles_24h: number
  kev_added_7d: number
  kev_due_7d: number // board CVEs whose KEV due date is in the next 7 days
  critical_7d: number
  high_7d: number
  medium_7d: number
  low_7d: number
}

export interface Status {
  now: string
  sync: SyncStatus
  // total / ok / failing count enabled sources only; disabled ones are listed, not counted.
  sources_total: number
  sources_ok: number
  sources_failing: number
  sources_disabled: number
  sources: SourceStatus[]
  counts: Counts
  summaries: { state: SummariesState; at: string | null; detail: string | null }
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
  ) {
    super(`API ${status} on ${path}`)
  }
}

type Query = Record<string, string | number | boolean | null | undefined>

/** Server-rendered requests identify themselves to the API (X-SSR-Token) so they skip the
 * per-IP limit: Vercel's servers share IPs across visitors. API_SERVER_TOKEN is server-only
 * (no NEXT_PUBLIC_), so it never reaches the browser; unset, nothing is sent. */
function serverToken(): Record<string, string> {
  const token = typeof window === "undefined" ? process.env.API_SERVER_TOKEN : undefined
  return token ? { "X-SSR-Token": token } : {}
}

async function get<T>(path: string, query: Query = {}, init?: RequestInit): Promise<T> {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value))
  }
  const qs = params.size ? `?${params}` : ""
  const res = await fetch(`${API_URL}${path}${qs}`, { cache: "no-store", ...init, headers: { ...serverToken(), ...init?.headers } })
  if (!res.ok) throw new ApiError(res.status, path)
  return res.json() as Promise<T>
}

export interface FeedQuery {
  tab?: Tab
  vendor?: string
  q?: string
  limit?: number
  offset?: number
  since?: string
  /** With since: also rows changed after this time (live updates). */
  changed_since?: string
  /** Only Critical or KEV rows with an event in the last 48h. */
  pinned?: boolean
  /** Comma-separated vendor slugs (your stack). */
  vendors?: string
  /** Only Critical or KEV rows, old CVEs left out. */
  critical?: boolean
  /** Only this severity, old CVEs left out: over the last 7 days (rail) or 24h (header counts). */
  severity?: Severity
  window?: "24h" | "7d"
}

export const getFeed = (query: FeedQuery = {}, init?: RequestInit) =>
  get<FeedPage>("/feed", { ...query }, init)

export const getItem = (id: number, init?: RequestInit) => get<ItemDetail>(`/items/${id}`, {}, init)

export interface CvesQuery {
  sort?: "published" | "cvss" | "epss" | "cve"
  order?: "asc" | "desc"
  vendor?: string
  kev?: boolean
  q?: string
  limit?: number
  offset?: number
}

export const getCves = (query: CvesQuery = {}, init?: RequestInit) =>
  get<CveRow[]>("/cves", { ...query }, init)

// The API serves at most 100 rows a request: read up to 500 in pages.
const CVE_PAGE = 100
const MAX_CVES = 500

/** Every CVE on the board. */
export async function getAllCves(): Promise<CveRow[]> {
  const rows: CveRow[] = []
  for (let offset = 0; offset < MAX_CVES; offset += CVE_PAGE) {
    const page = await getCves({ sort: "published", order: "desc", limit: CVE_PAGE, offset })
    rows.push(...page)
    if (page.length < CVE_PAGE) break
  }
  return rows
}

/** The CVE's page. Throws ApiError 404 when there is none. */
export async function getCvePage(id: string, init?: RequestInit): Promise<CvePage> {
  try {
    return await get<CvePage>(`/cve-pages/${encodeURIComponent(id)}`, {}, init)
  } catch (e) {
    // An API without this route (the web app can go live first) also answers 404: look for the row
    // on the board before saying there is no such page.
    if (!(e instanceof ApiError && e.status === 404)) throw e
    const row = (await getCves({ q: id, limit: 5 }, init)).find((r) => r.id === id)
    if (!row?.item_id) throw e
    return { item: await getItem(row.item_id, init), archived_at: null }
  }
}

/** Every CVE page worth listing, newest first. The whole list, so it is reused for an hour. */
export const getCvePages = () => get<CvePageRef[]>("/cve-pages", {}, { cache: undefined, next: { revalidate: 3600 } })

export const getVendorArchive = (slug: string, init?: RequestInit) =>
  get<ArchivedCve[]>(`/vendors/${encodeURIComponent(slug)}/archive`, {}, init)

export const getVendors = (sort: "name" | "active" = "name", init?: RequestInit) =>
  get<VendorOut[]>("/vendors", { sort }, init)

/** Elsewhere items, newest first, off-topic ones left out; `days` limits them to that window. */
export const getElsewhere = (limit = 6, days?: number, init?: RequestInit) =>
  get<ElsewhereItem[]>("/elsewhere", days ? { limit, days } : { limit }, init)

export const getStatus = (init?: RequestInit) => get<Status>("/status", {}, init)

export interface KevRow {
  cve_id: string
  vendor: string | null
  product: string | null
  date_added: string // YYYY-MM-DD
  due_date: string | null // YYYY-MM-DD, CISA's remediation deadline
  item_id: number | null
  cvss: number | null
  severity: Severity | null
}

/** Recent additions to the whole CISA KEV catalog. */
export type ServiceState = "operational" | "degraded" | "major" | "unknown"

export interface ServiceOut {
  slug: string
  name: string
  group: string // Cloud, Identity, Collaboration, Dev
  page: string // the vendor's status page
  state: ServiceState
  incident: { title: string | null; url: string | null; started_at: string | null } | null
  checked_at: string | null
  changed_at: string | null
  hours: ServiceState[] // 24 UTC hours, oldest first; unknown = no data
  /** Open events with no vendor update in 72h. Listed on /services, never counted. */
  stale: { state: ServiceState; title: string | null; url: string | null; started_at: string | null; updated_at: string | null }[]
  /** Incidents of the last 7 days, newest first; ended_at null while still open. */
  incidents?: { title: string | null; state: "degraded" | "major"; url: string | null; started_at: string | null; ended_at: string | null }[]
}

export interface ServicesOut {
  services: ServiceOut[]
  defaults: string[]
  groups: string[]
}

/** Service status. No slugs = the default eight; "all" = every service (/services). */
export const getServices = (slugs?: string, init?: RequestInit) =>
  get<ServicesOut>("/services", slugs ? { slugs } : {}, init)

export interface ActivityHour {
  start: string // UTC hour
  items: number // main rows first seen in this hour
  critical: number // of those, now Critical, KEV or exploited
}

export type BoardEventKind = "ingest" | "kev" | "nvd" | "cluster" | "services" | "summary"

export interface BoardEvent {
  id: number | null // null: derived from the data, not recorded
  key: string // stable identity (kind, subject, detail, time)
  at: string
  kind: BoardEventKind
  subject: string
  detail: string
  item_id: number | null
}

/** The landing's trace (24 hourly counts by published time, oldest first) and log (the last 20
 * events of the last 24 hours, recorded and derived, newest first). */
export interface Activity {
  hours: ActivityHour[]
  peak_7d: number // the busiest single hour of the last 7 days (the trace's scale)
  events: BoardEvent[]
}

export const getActivity = (init?: RequestInit) => get<Activity>("/activity", {}, init)

/** CISA KEV catalog additions of the last `days`. With no limit, a week or less comes back whole. */
export const getKev = (days = 7, limit?: number, init?: RequestInit) => get<KevRow[]>("/kev", { days, limit }, init)
