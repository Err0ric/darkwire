import type { Metadata } from "next"
import { connection } from "next/server"

import { CveTable } from "@/components/CveTable"
import { PageHeader } from "@/components/PageHeader"
import { RetryLoad } from "@/components/RetryLoad"
import { SiteFooter } from "@/components/SiteFooter"
import { getAllCves } from "@/lib/api"
import { pageMeta } from "@/lib/meta"
import { parseFilters } from "@/lib/cve-filters"

export const metadata: Metadata = pageMeta({
  title: "CVE list with CVSS, EPSS, KEV and patch status",
  description: "Every CVE in the news right now in one sortable table, with CVSS, EPSS, CISA KEV, known exploitation and patch status.",
  path: "/cves",
  main: true,
})

// Every CVE on the board; the table filters and sorts client-side, and keeps itself up to date.
export default async function Cves({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection()
  const [rows, params] = await Promise.all([getAllCves().catch(() => null), searchParams])

  return (
    <main className="flex-1 page-frame pb-24">
      <PageHeader title="CVEs">{rows ? undefined : "The API is unreachable right now."}</PageHeader>
      {!rows && <RetryLoad />}
      {rows && <CveTable rows={rows} initial={parseFilters(params)} />}
      <SiteFooter className="mt-16" />
    </main>
  )
}
