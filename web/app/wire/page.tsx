import type { Metadata } from "next"
import { connection } from "next/server"

import { WireBoard } from "@/components/wire/WireBoard"
import { boardQueries, feedQuery, parseSeverity, stackCriticalQuery, TABS, type Filters, type WireData, type WireTab } from "@/lib/wire"
import { parseStack } from "@/lib/stack"
import { getElsewhere, getFeed, getKev, getServices, getStatus, getVendors } from "@/lib/api"

export const metadata: Metadata = {
  title: "wire",
  description: "The full board: security news and CVEs in one merged feed, tagged by vendor, scored by CVSS and flagged by KEV.",
  alternates: { canonical: "/wire" },
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ""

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

  const [feed, status, vendors, elsewhere, kev, critical, services, pinned, dated, latest] = await Promise.allSettled([
    getFeed({ ...feedQuery(filters, stack), limit: 50 }),
    getStatus(),
    getVendors("active"),
    getElsewhere(100, 7),
    getKev(7), // every addition of the week: the rail matches the header count
    stack.length ? getFeed(stackCriticalQuery(stack)).then((p) => p.total) : Promise.resolve(null),
    getServices("all"),
    ...boardQueries().map((q) => getFeed(q)),
  ])
  const value = <T,>(r: PromiseSettledResult<T>, fallback: T) => (r.status === "fulfilled" ? r.value : fallback)

  const none = { items: [], total: 0 }
  const initial: WireData = {
    board: {
      at: Date.now(),
      pinned: value(pinned, none).items,
      kev: value(dated, none).items,
      latest: value(latest, none).items,
    },
    filters,
    feed: value(feed, none),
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
