import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { cache } from "react"

import { JsonLd } from "@/components/JsonLd"
import { SiteFooter } from "@/components/SiteFooter"
import { VendorBoard } from "@/components/VendorBoard"
import { getFeed, getVendorArchive, getVendors } from "@/lib/api"
import { NOT_FOUND, breadcrumbLd, pageMeta } from "@/lib/meta"

// Everything tagged to one vendor over the board's 14 days, newest first, with the same row as
// the wire. The wire's vendor filter (/wire?vendor=) adds tabs, search and live updates. Under them,
// the vendor's CVEs that have left the board, linking to their lasting pages. No loading.tsx here or
// above, so an unknown vendor answers 404 (see app/cve/[id]). VendorBoard keeps itself up to date.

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

  return (
    <main className="flex-1 page-frame pb-24">
      <JsonLd data={breadcrumbLd([{ name: "Vendors", path: "/vendors" }, { name: vendor.name, path: `/vendor/${vendor.slug}` }])} />
      <VendorBoard key={vendor.slug} vendor={vendor} feed={feed} archive={archive} />
      <SiteFooter className="mt-16" />
    </main>
  )
}
