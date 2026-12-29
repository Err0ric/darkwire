// Shared by the /wire server page and the client board (plain values cannot cross the
// "use client" boundary, so they live here).

import type { ElsewhereItem, FeedItem, FeedPage, FeedQuery, KevRow, ServicesOut, Severity, Status, Tab, VendorOut } from "@/lib/api"

/** "stack" is the My stack tab: every category, only the viewer's vendors. "elsewhere" lists
 * the Elsewhere stream (policy, privacy, courts) of the last 7 days instead of the feed. */
export type WireTab = Tab | "stack" | "elsewhere"

export interface Filters {
  tab: WireTab
  vendor: string // slug, "" for all
  q: string
  /** ?severity=: this severity over the last 7 days; "" for none. */
  severity: Severity | ""
  /** Severity window: "24h" from the header counts, "" = 7 days from the rail. */
  window: "24h" | ""
}

export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"]

export function parseSeverity(raw: string | undefined): Severity | "" {
  return SEVERITIES.find((s) => s === raw) ?? ""
}

/** The newest rows of everything, whatever the feed is filtered to: the header's counts and the
 * 24-hour line (components/wire/useBoard.ts). */
export interface BoardData {
  /** When they were read, ms. */
  at: number
  latest: FeedItem[]
}

export const BOARD_QUERY: FeedQuery = { limit: 100 }

export interface WireData {
  board: BoardData
  filters: Filters
  feed: FeedPage
  status: Status | null
  vendors: VendorOut[] // by activity this week
  elsewhere: ElsewhereItem[]
  kev: KevRow[]
  services: ServicesOut | null
  error: boolean
  /** Stack in the request URL (?stack=); storage is read on the client. */
  stack: string[]
  /** Critical/KEV rows for the stack in the last 24h, null without a stack. */
  stackCritical: number | null
}

export const DAY_MS = 24 * 3600 * 1000

export const NO_FILTERS: Filters = { tab: "all", vendor: "", q: "", severity: "", window: "" }

/** Whether the feed is narrowed. */
export const isFiltered = (f: Filters) => f.tab !== "all" || !!(f.vendor || f.q || f.severity)

/** The filters a /wire address asks for: the server's first render, and Back, Forward or a link to
 * /wire afterwards. My stack needs a stack. */
export function parseFilters(get: (key: string) => string, stack: string[]): Filters {
  const tab = get("tab") as WireTab
  const severity = parseSeverity(get("severity"))
  return {
    tab: TABS.some(([t]) => t === tab) || (tab === "stack" && stack.length > 0) ? tab : "all",
    vendor: get("vendor"),
    q: get("q"),
    severity,
    window: severity && get("window") === "24h" ? "24h" : "",
  }
}

export const sameFilters = (a: Filters, b: Filters) =>
  a.tab === b.tab && a.vendor === b.vendor && a.q === b.q && a.severity === b.severity && a.window === b.window

// What each control does to the filters. A count of the strip (a trending vendor, a severity) shows
// just that, in place of whatever was filtered, so the list matches its number; again, everything.
// The tab, the vendor menu and the search narrow together. A vendor and a severity never stack:
// most pairs have no story. All is everything.

export function pickCount(f: Filters, pick: Pick<Filters, "vendor"> | Pick<Filters, "severity" | "window">): Filters {
  const on = "vendor" in pick ? f.vendor === pick.vendor : f.severity === pick.severity && f.window === pick.window
  return on ? NO_FILTERS : { ...NO_FILTERS, ...pick }
}

/** Elsewhere is another list, which no vendor, severity or search narrows. */
export function pickTab(f: Filters, tab: WireTab): Filters {
  return tab === "all" || tab === "elsewhere" ? { ...NO_FILTERS, tab } : { ...f, tab }
}

const feedTab = (tab: WireTab): WireTab => (tab === "elsewhere" ? "all" : tab)

export function pickVendor(f: Filters, vendor: string): Filters {
  return vendor ? { ...f, tab: feedTab(f.tab), vendor, severity: "", window: "" } : { ...f, vendor }
}

export function search(f: Filters, q: string): Filters {
  return q ? { ...f, tab: feedTab(f.tab), q } : { ...f, q }
}

/** The filters in words, as their controls name them: "Google + Ransomware". */
export function filterWords(f: Filters, vendors: Pick<VendorOut, "slug" | "name">[]): string {
  const words = [
    f.vendor && (vendors.find((v) => v.slug === f.vendor)?.name ?? f.vendor),
    f.severity && f.severity[0].toUpperCase() + f.severity.slice(1),
    f.tab === "stack" ? "My stack" : f.tab !== "all" && TABS.find(([t]) => t === f.tab)?.[1],
    f.q && `“${f.q}”`,
  ]
  return words.filter(Boolean).join(" + ")
}

/** API query for the wire's filters. My stack is the All tab narrowed to the stack's vendors. */
export function feedQuery(f: Filters, stack: string[]): FeedQuery {
  const base = {
    vendor: f.vendor || undefined,
    q: f.q || undefined,
    severity: f.severity || undefined,
    window: f.severity && f.window ? f.window : undefined,
  }
  if (f.tab === "stack") return { ...base, tab: "all", vendors: stack.join(",") || undefined }
  if (f.tab === "elsewhere") return { ...base, tab: "all" } // the tab shows Elsewhere items, not this feed
  return { ...base, tab: f.tab }
}

/** Anything Critical or KEV for these vendors today? */
export const stackCriticalQuery = (stack: string[]) => ({
  vendors: stack.join(","),
  critical: true,
  since: new Date(Date.now() - DAY_MS).toISOString(),
  limit: 1,
})

export const TABS: [WireTab, string][] = [
  ["all", "All"],
  ["vulnerabilities", "Vulnerabilities"],
  ["breaches", "Breaches"],
  ["ransomware", "Ransomware"],
  ["advisories", "Advisories"],
  ["research", "Research"],
  ["kev", "KEV"],
  ["elsewhere", "Elsewhere"],
]
