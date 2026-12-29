import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { cache } from "react"

import { FeedRow } from "@/components/FeedRow"
import { JsonLd } from "@/components/JsonLd"
import { PageHeader } from "@/components/PageHeader"
import { QLink } from "@/components/QLink"
import { SiteFooter } from "@/components/SiteFooter"
import { getFeed, getVendorArchive, getVendors, type ArchivedCve } from "@/lib/api"
import { NOT_FOUND, breadcrumbLd, pageMeta } from "@/lib/meta"
import { kevDate } from "@/lib/todo"

// Everything tagged to one vendor over the board's 14 days, newest first, with the same row as
// the wire. The wire's vendor filter (/wire?vendor=) adds tabs, search and live updates. Under them,
// the vendor's CVEs that have left the board, linking to their lasting pages. No loading.tsx here or
// above, so an unknown vendor answers 404 (see app/cve/[id]).

const load = cache(async (slug: string) => {
  const vendors = await getVendors("name")
  const vendor = vendors.find((v) => v.slug === slug)
  if (!vendor) notFound()
  // Extra, not the page: without it the rows still show.
  const [feed, archive] = await Promise.all([getFeed({ vendor: slug, limit: 100 }), getVendorArchive(slug).catch(() => [])])
  return { vendor, feed, archive }
})

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const { vendor } = await load(slug).catch(() => ({ vendor: null }))
  if (!vendor) return NOT_FOUND
  return pageMeta({
    title: `${vendor.name} vulnerabilities and security news`,
    description: `The latest ${vendor.name} CVEs and security news in one list, with CVSS, EPSS, CISA KEV and patch status.`,
    path: `/vendor/${vendor.slug}`,
  })
}

export default async function VendorPage({ params }: { params: Promise<{ slug: string }> }) {
  await connection()
  const { slug } = await params
  const { vendor, feed, archive } = await load(slug)
  const cves = feed.items.filter((i) => i.cve_id).length
  const kev = feed.items.filter((i) => i.kev).length

  return (
    <main className="flex-1 page-frame pb-24">
      <JsonLd data={breadcrumbLd([{ name: "Vendors", path: "/vendors" }, { name: vendor.name, path: `/vendor/${vendor.slug}` }])} />
      <div className="@container min-[1200px]:max-w-[1200px]">
        <PageHeader title={vendor.name}>
          <span className="text-fg">{feed.total}</span> {feed.total === 1 ? "row" : "rows"} in the last 14 days ·{" "}
          <span className="text-fg">{cves}</span> with a CVE · <span className="text-fg">{kev}</span> in KEV ·{" "}
          <span className="text-fg">{vendor.items_7d}</span> this week
        </PageHeader>
        <p className="mt-1 text-[13px] leading-5">
          <QLink
            href="/wire"
            params={{ vendor: vendor.slug }}
            className="max-md:tap text-fg-2 underline decoration-outline-medium underline-offset-4 outline-none hover:text-fg"
          >
            Open on the wire <span className="text-critical-text">→</span>
          </QLink>
        </p>

        <div className="mt-8 border-t border-rule">
          {feed.items.map((item) => (
            <FeedRow key={item.id} item={item} />
          ))}
          {feed.items.length === 0 && <p className="py-10 text-[15px] text-muted">Nothing tagged to {vendor.name} in the last 14 days.</p>}
        </div>
        {archive.length > 0 && <Earlier cves={archive} />}
      </div>
      <SiteFooter className="mt-16" />
    </main>
  )
}

/** The vendor's CVEs that have left the board: one line each, to its lasting page. */
function Earlier({ cves }: { cves: ArchivedCve[] }) {
  return (
    <section aria-label="Earlier CVEs" className="mt-12">
      <h2 className="border-b border-rule pb-2.5 text-[13px] font-medium text-fg">Earlier CVEs</h2>
      <ul>
        {cves.map((c) => (
          <li key={c.id} className="border-b border-hairline hover:bg-surface">
            <QLink
              href={`/cve/${c.id}`}
              className="flex min-h-11 flex-wrap items-baseline gap-x-4 py-3 text-[13px] leading-5 text-fg-2 outline-none hover:text-fg focus-visible:text-fg"
            >
              <span className="w-[16ch] shrink-0 font-mono text-xs text-muted">{c.id}</span>
              <span className="min-w-0 flex-1 truncate max-md:order-last max-md:basis-full">{c.headline}</span>
              {c.kev && <span className="font-mono text-xs text-critical-text">KEV</span>}
              <span className="w-[4ch] text-right font-mono text-xs max-md:ml-auto">{c.cvss?.toFixed(1)}</span>
              <time dateTime={c.last_event_at} className="w-[12ch] text-right font-mono text-xs text-muted">
                {kevDate(new Date(c.last_event_at))}
              </time>
            </QLink>
          </li>
        ))}
      </ul>
    </section>
  )
}
