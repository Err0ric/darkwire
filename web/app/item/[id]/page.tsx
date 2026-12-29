import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { cache } from "react"

import { FeedRow } from "@/components/FeedRow"
import { QLink } from "@/components/QLink"
import { ApiError, getItem } from "@/lib/api"
import { clip, cveDescription, pageMeta } from "@/lib/meta"

// No loading.tsx here or above, so an address with no row answers 404 (see app/cve/[id]).
const load = cache(async (id: string) => {
  const n = Number(id)
  if (!Number.isInteger(n) || n <= 0) notFound()
  try {
    return await getItem(n)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound()
    throw e
  }
})

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const item = await load(id).catch(() => null)
  if (!item) return {}
  return pageMeta({
    title: item.headline,
    description: item.cve_id ? cveDescription(item) : clip(item.summary ?? item.headline, 160),
    path: `/item/${item.id}`,
    // A row with a CVE is that CVE's page too: search engines get the lasting one.
    canonical: item.cve_id ? `/cve/${item.cve_id}` : undefined,
    article: { published: item.first_seen_at, modified: item.last_event_at },
  })
}

// Permalink: one row, already expanded.
export default async function Item({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  const item = await load((await params).id)
  return (
    <main className="flex-1 page-frame pb-24">
      <div className="@container pt-6 min-[1200px]:max-w-[1200px] md:pt-[33px]">
        <QLink href="/wire" className="max-md:tap text-[13px] text-muted outline-none hover:text-fg-2 focus-visible:text-fg-2">
          ← The wire
        </QLink>
        {/* The row's headline is a link to the source; the page heading names it for screen readers. */}
        <h1 className="sr-only">{item.headline}</h1>
        <div className="mt-4 border-t border-rule">
          <FeedRow item={item} detail={item} defaultExpanded />
        </div>
      </div>
    </main>
  )
}
