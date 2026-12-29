import type { Metadata } from "next"
import { connection } from "next/server"

import { WireBoard } from "@/components/wire/WireBoard"
import { BOARD_QUERY, feedQuery, parseSeverity, stackCriticalQuery, TABS, type BoardData, type Filters, type WireData, type WireTab } from "@/lib/wire"
import { parseStack } from "@/lib/stack"
import { getElsewhere, getFeed, getKev, getServices, getStatus, getVendors } from "@/lib/api"
import { pageMeta } from "@/lib/meta"

export const metadata: Metadata = pageMeta({
  title: "Live cybersecurity news feed",
  description: "The wire: security news and CVEs in one live feed, tagged by vendor, scored by CVSS and flagged when CISA lists them as exploited.",
  path: "/wire",
})

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ""

const NO_BOARD: BoardData = { at: 0, latest: [] }

/** The newest rows as of now; when they fail, the page's first poll fills them. */
async function loadBoard(): Promise<BoardData> {
  const { items } = await getFeed(BOARD_QUERY)
  return { at: Date.now(), latest: items }
}

export default async function Wire({ searchParams }: PageProps<"/wire">) {
  await connection()
  const params = await searchParams
  const tab = one(params.tab) as WireTab
  const stack = parseStack(one(params.stack))
  const filters: Filters = {
    tab: TABS.some(([t]) => t === tab) || (tab === "stack" && stack.length > 0) ? tab : "all",
    vendor: one(params.vendor),
    q: one(params.q),
    severity: parseSeverity(one(params.severity)),
    window: one(params.window) === "24h" ? "24h" : "",
  }

  const [feed, status, vendors, elsewhere, kev, critical, services, board] = await Promise.allSettled([
    getFeed({ ...feedQuery(filters, stack), limit: 50 }),
    getStatus(),
    getVendors("active"),
    getElsewhere(100, 7),
    getKev(7), // every addition of the week: the rail matches the header count
    stack.length ? getFeed(stackCriticalQuery(stack)).then((p) => p.total) : Promise.resolve(null),
    getServices("all"),
    loadBoard(),
  ])
  const value = <T,>(r: PromiseSettledResult<T>, fallback: T) => (r.status === "fulfilled" ? r.value : fallback)

  const initial: WireData = {
    board: value(board, NO_BOARD),
    filters,
    feed: value(feed, { items: [], total: 0 }),
    status: value(status, null),
    vendors: value(vendors, []),
    elsewhere: value(elsewhere, []),
    kev: value(kev, []),
    services: value(services, null),
    error: feed.status === "rejected",
    stack,
    stackCritical: value(critical, null),
  }
  return <WireBoard initial={initial} />
}
