// /sitemap.xml: the static pages, one page per vendor, and every CVE page. Only the CVE pages have
// a lastModified (their row's newest event): the others are live, so any date would be a guess.
import type { MetadataRoute } from "next"

import { getCvePages } from "@/lib/api"
import { SITE_URL, sitemapPaths } from "@/lib/site"
import { VENDOR_SLUGS } from "@/lib/stack"

// Built per request from an hourly copy of the CVE list, never at build time.
export const dynamic = "force-dynamic"

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const fixed: MetadataRoute.Sitemap = sitemapPaths(VENDOR_SLUGS).map((path) => ({
    url: path === "/" ? SITE_URL : `${SITE_URL}${path}`,
    changeFrequency: path.startsWith("/vendor/") ? "daily" : "hourly",
    priority: path === "/" || path === "/wire" ? 1 : path.startsWith("/vendor/") ? 0.4 : 0.7,
  }))
  // The API not answering must not take the whole sitemap down.
  const cves = await getCvePages().catch(() => [])
  return [...fixed, ...cves.map((c) => ({ url: `${SITE_URL}/cve/${c.id}`, lastModified: c.updated_at, priority: 0.6 }))]
}
