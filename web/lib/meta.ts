// What search engines and link previews read: titles, descriptions and structured data. Plain
// module, no React, so the unit tests (plain Node) can load it. Every page builds its metadata
// with pageMeta(), so a shared link carries that page's own title, description and address.
import type { Metadata } from "next"

import type { ItemDetail } from "@/lib/api"
import OG from "./og-images.json" with { type: "json" }
import { REPO_URL, SITE_URL } from "./site.ts"

export const SITE_NAME = "darkwire"
export const SITE_TITLE = "darkwire: live cybersecurity news and CVE board"
export const SITE_DESCRIPTION =
  "Live cybersecurity news and CVEs on one board, with CVSS, EPSS, CISA KEV and patch status. No accounts. No ads. No bullshit."

/** Cut at a word, with an ellipsis, so a description never ends mid-word. */
export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim()
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max - 1)
  const space = cut.lastIndexOf(" ")
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`
}

export interface PageMeta {
  /** What link previews show. In the tab and in search results the root layout's template adds " · darkwire". */
  title: string
  description: string
  path: string
  /** The address search engines should use, when it is another page's. */
  canonical?: string
  /** A main page (home, the wire, a list): the tab says only "darkwire". */
  main?: boolean
  /** A page about one dated thing (a CVE), not a board. */
  article?: { published: string; modified: string }
}

/** Next replaces openGraph and twitter whole rather than merging them, so each page sets both. */
export function pageMeta({ title, description, path, canonical, main, article }: PageMeta): Metadata {
  const shared = clip(title, 110)
  return {
    title: main ? { absolute: SITE_NAME } : title,
    description,
    alternates: { canonical: canonical ?? path },
    openGraph: {
      ...(article
        ? { type: "article", publishedTime: article.published, modifiedTime: article.modified }
        : { type: "website" }),
      siteName: "darkwire.tech",
      url: canonical ?? path,
      title: shared,
      description,
      images: [{ url: OG.gif, width: 1200, height: 630, type: "image/gif", alt: "darkwire" }],
    },
    twitter: { card: "summary_large_image", title: shared, description, images: [OG.png] },
  }
}

const SEVERITY: Record<string, string> = { critical: "critical", high: "high", medium: "medium", low: "low" }

/** One line for a CVE's search result: the facts people scan for, then what it is. */
export function cveDescription(item: ItemDetail): string {
  const facts: string[] = []
  if (item.cvss !== null) facts.push(`CVSS ${item.cvss.toFixed(1)}${item.severity && SEVERITY[item.severity] ? ` ${SEVERITY[item.severity]}` : ""}`)
  if (item.kev) facts.push("in CISA KEV")
  else if (item.cve?.exploited_source) facts.push(`exploited per ${item.cve.exploited_source}`)
  if (item.patch_status === "patched") facts.push("patch available")
  const what = item.summary ?? item.cve?.description ?? item.headline
  return clip(facts.length ? `${facts.join(", ")}. ${what}` : what, 160)
}

/** An address with nothing behind it. */
export const NOT_FOUND = { title: "Not found", description: "Nothing at this address." }

const abs = (path: string) => (path === "/" ? `${SITE_URL}/` : `${SITE_URL}${path}`)

/** Home: the site's name for search results, and who runs it. */
export function siteLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    alternateName: "darkwire.tech",
    url: abs("/"),
    description: SITE_DESCRIPTION,
    inLanguage: "en",
    publisher: { "@type": "Organization", name: SITE_NAME, url: abs("/"), logo: abs("/icon-512.png"), sameAs: [REPO_URL] },
  }
}

/** "CVEs > CVE-2026-1234": the path a search result shows in place of the address. */
export function breadcrumbLd(trail: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, item: abs(t.path) })),
  }
}

/** Published: when Darkwire put it up. The newest event is often the article's own time, a little
 * before that, and a page is never updated before it is published. */
export function pageDates(item: ItemDetail) {
  const published = item.first_seen_at
  return { published, modified: Date.parse(item.last_event_at) > Date.parse(published) ? item.last_event_at : published }
}

/** A CVE's page. A WebPage about the CVE that cites the outlets, never a NewsArticle: the reporting
 * is theirs. */
export function cveLd(item: ItemDetail, id: string) {
  const dates = pageDates(item)
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: `${id}: ${item.headline}`,
    url: abs(`/cve/${id}`),
    description: cveDescription(item),
    datePublished: dates.published,
    dateModified: dates.modified,
    isPartOf: { "@type": "WebSite", name: SITE_NAME, url: abs("/") },
    about: {
      "@type": "Thing",
      name: id,
      ...(item.cve?.description ? { description: clip(item.cve.description, 500) } : {}),
      sameAs: `https://nvd.nist.gov/vuln/detail/${id}`,
    },
    citation: item.sources.map((s) => ({ "@type": "CreativeWork", name: s.name, url: s.url })),
  }
}

/** JSON for a <script type="application/ld+json">. Headlines come from outside: "<" is escaped so
 * nothing in one can close the tag. */
export const ldJson = (data: object) => JSON.stringify(data).replace(/</g, "\\u003c")
