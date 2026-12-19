// /sitemap.xml: the static pages and one page per vendor. No lastModified: every page is live,
// so any date here would be a guess.
import type { MetadataRoute } from "next"

import { SITE_URL, sitemapPaths } from "@/lib/site"
import { VENDOR_SLUGS } from "@/lib/stack"

export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapPaths(VENDOR_SLUGS).map((path) => ({
    url: path === "/" ? SITE_URL : `${SITE_URL}${path}`,
    changeFrequency: path.startsWith("/vendor/") ? "daily" : "hourly",
    priority: path === "/" || path === "/wire" ? 1 : path.startsWith("/vendor/") ? 0.4 : 0.7,
  }))
}
