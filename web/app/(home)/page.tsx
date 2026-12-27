import type { Metadata } from "next"
import { connection } from "next/server"

import { HomeBoard } from "@/components/home/HomeBoard"
import { JsonLd } from "@/components/JsonLd"
import { getActivity, getFeed, getStatus } from "@/lib/api"
import { pageMeta, SITE_DESCRIPTION, SITE_TITLE, siteLd } from "@/lib/meta"

// Home is a landing page, not a feed: date and clock, the board's activity over the last
// 24 hours and its latest event, the latest headline, and the way into the wire. /wire is the all-day screen.
// In a route group so its loading.tsx covers this page only, not every page below it.
export const metadata: Metadata = pageMeta({ title: SITE_TITLE, description: SITE_DESCRIPTION, path: "/", absolute: true })

export default async function Home() {
  await connection()
  const [activity, latest, status] = await Promise.allSettled([
    getActivity(),
    getFeed({ limit: 10 }),
    getStatus(),
  ])
  const value = <T,>(r: PromiseSettledResult<T>, fallback: T) => (r.status === "fulfilled" ? r.value : fallback)
  return (
    <>
      <JsonLd data={siteLd()} />
      <HomeBoard
        initial={{
          activity: value(activity, null),
          latest: value(latest, { items: [], total: 0 }).items,
          status: value(status, null),
          failed: latest.status === "rejected",
        }}
      />
    </>
  )
}
