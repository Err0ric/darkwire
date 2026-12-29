// The public origin and the routes worth listing for crawlers. Plain module with no imports,
// so app/robots.ts, app/sitemap.ts and the unit tests (plain Node) can all load it.

export const SITE_URL = "https://darkwire.tech"
export const REPO_URL = "https://github.com/Err0ric/darkwire"

/** Pages with a stable address. CVE pages last too and are added from the API (app/sitemap.ts);
 * /item permalinks go with the board after 14 days and are left out. */
export const STATIC_ROUTES = ["/", "/wire", "/cves", "/vendors", "/services"] as const

/** The sitemap's fixed addresses: the static pages, then one page per vendor slug. */
export function sitemapPaths(vendorSlugs: Iterable<string>): string[] {
  return [...STATIC_ROUTES, ...[...vendorSlugs].sort().map((slug) => `/vendor/${slug}`)]
}

/** RFC 9116 security.txt. Expires is required and must stay in the future, so it is always
 * 180 days after `now`, at midnight UTC. */
export function securityTxt(now: Date = new Date()): string {
  const expires = new Date(now.getTime() + 180 * 86_400_000).toISOString().slice(0, 10) + "T00:00:00Z"
  return [
    `Contact: ${REPO_URL}/security/advisories/new`,
    `Expires: ${expires}`,
    "Preferred-Languages: en",
    `Canonical: ${SITE_URL}/.well-known/security.txt`,
    `Policy: ${REPO_URL}/security/policy`,
    "",
  ].join("\n")
}
