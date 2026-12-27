import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { cache } from "react"

import { FeedRow } from "@/components/FeedRow"
import { JsonLd } from "@/components/JsonLd"
import { QLink } from "@/components/QLink"
import { ApiError, getCvePage } from "@/lib/api"
import { breadcrumbLd, cveDescription, cveLd, pageMeta } from "@/lib/meta"
import { kevDate } from "@/lib/todo"

// No loading.tsx here or above: once a placeholder is sent the status is fixed at 200, and an
// address with no CVE must answer 404 (search engines drop it, and do not index an empty page).

const CVE_ID = /^CVE-\d{4}-\d{4,19}$/

const idOf = (raw: string) => {
  try {
    return decodeURIComponent(raw).toUpperCase()
  } catch {
    return ""
  }
}

/** The CVE's row while it is on the board, else its stored page. Null when there is neither. */
const load = cache(async (id: string) => {
  if (!CVE_ID.test(id)) return null
  try {
    return await getCvePage(id)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null
    throw e
  }
})

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = idOf((await params).id)
  const page = await load(id).catch(() => undefined)
  if (page === undefined) return { title: id }
  if (page === null) return {} // app/not-found.tsx names it
  const { item } = page
  return pageMeta({
    title: `${id}: ${item.headline}`,
    description: cveDescription(item),
    path: `/cve/${id}`,
    article: { published: item.first_seen_at, modified: item.last_event_at },
  })
}

// A CVE's lasting page: its row, already expanded, and NVD's own description. Once the row has left
// the board (14 days) it says so, with the day its scores are from.
export default async function CvePage({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  const id = idOf((await params).id)
  const page = await load(id)
  if (!page) notFound()
  const { item, archived_at } = page
  return (
    <main className="flex-1 page-frame pb-24">
      <JsonLd data={cveLd(item, id)} />
      <JsonLd data={breadcrumbLd([{ name: "CVEs", path: "/cves" }, { name: id, path: `/cve/${id}` }])} />
      <div className="@container pt-6 min-[1200px]:max-w-[1200px] md:pt-[33px]">
        <QLink href="/cves" className="max-md:tap text-[13px] text-muted outline-none hover:text-fg-2 focus-visible:text-fg-2">
          ← CVEs
        </QLink>
        {/* The row's headline is a link to the source; the page heading names it for screen readers. */}
        <h1 className="sr-only">{`${id} ${item.headline}`}</h1>
        {archived_at && (
          <p className="mt-4 text-[13px] leading-5 text-muted">
            Off the board since <time dateTime={archived_at}>{kevDate(new Date(archived_at))}</time>. Scores and patch status are from that
            day. KEV is current.
          </p>
        )}
        <div className="mt-4 border-t border-rule">
          <FeedRow item={item} detail={item} defaultExpanded />
        </div>
        {item.cve?.description && (
          <section className="mt-6 pl-8 md:pl-10">
            <h2 className="text-[13px] leading-4 font-medium text-muted">NVD description</h2>
            <p className="mt-2 max-w-[720px] text-[15px] leading-[1.6] break-words text-fg-2">{item.cve.description}</p>
          </section>
        )}
      </div>
    </main>
  )
}
