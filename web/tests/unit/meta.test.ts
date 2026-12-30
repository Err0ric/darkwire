// Unit tests for lib/meta.ts: what search results, link previews and structured data say.
// Run: npm test (node --test, no browser).
import assert from "node:assert/strict"
import { test } from "node:test"

import { breadcrumbLd, clip, cveDescription, cveLd, ldJson, pageDates, pageMeta, SITE_DESCRIPTION, SITE_TITLE, siteLd } from "../../lib/meta.ts"

const item = (over: object = {}) =>
  ({
    id: 7, headline: "Fortinet warns of exploited FortiOS flaw", primary_url: "https://a.example/1", vendor: null, category: "vulnerability",
    cve_id: "CVE-2026-10001", cvss: 9.8, severity: "critical", kev: true, kev_due_date: null, exploited: false, patch_status: "patched",
    stale: false, epss: 0.4, sources: [{ name: "Outlet", url: "https://a.example/1", published_at: null }],
    last_event_at: "2026-12-26T00:00:00Z", last_event_kind: null, expandable: true, summary: "A flaw lets attackers in.", poc: false,
    article_facts: null, excerpt: null, action: null, patch_url: null, first_seen_at: "2026-12-25T00:00:00Z", msrc: null,
    cve: { description: "An improper check in FortiOS.", exploited_source: null },
    ...over,
  }) as never

test("clip cuts at a word and never over the limit", () => {
  assert.equal(clip("short  text\n here", 40), "short text here")
  const cut = clip("one two three four five six seven", 20)
  assert.equal(cut, "one two three four…")
  assert.ok(clip("x".repeat(300), 160).length <= 160)
})

test("the home title and description fit a search result", () => {
  assert.ok(SITE_TITLE.length <= 60)
  assert.ok(SITE_DESCRIPTION.length <= 160)
})

test("a shared page carries its own title, description and address", () => {
  const m = pageMeta({ title: "CVE list", description: "All of them.", path: "/cves" })
  assert.equal(m.title, "CVE list")
  assert.equal(m.alternates?.canonical, "/cves")
  assert.equal(m.openGraph?.url, "/cves")
  assert.equal(m.openGraph?.title, "CVE list")
  assert.equal(m.twitter?.title, "CVE list")
  assert.equal(m.twitter?.description, "All of them.")
})

test("a main page's tab says darkwire, and its link preview says what the page is", () => {
  const m = pageMeta({ title: "CVE list", description: "All of them.", path: "/cves", main: true })
  assert.deepEqual(m.title, { absolute: "darkwire" })
  assert.equal(m.openGraph?.title, "CVE list")
  assert.equal(m.twitter?.title, "CVE list")
})

test("a story with a CVE points search engines at the CVE's page", () => {
  const m = pageMeta({ title: "t", description: "d", path: "/item/7", canonical: "/cve/CVE-2026-10001" })
  assert.equal(m.alternates?.canonical, "/cve/CVE-2026-10001")
  assert.equal(m.openGraph?.url, "/cve/CVE-2026-10001")
})

test("a CVE's description leads with its facts and claims only what is known", () => {
  assert.equal(cveDescription(item()), "CVSS 9.8 critical, in CISA KEV, patch available. A flaw lets attackers in.")
  assert.equal(
    cveDescription(item({ cvss: null, severity: null, kev: false, patch_status: "unverified", summary: null })),
    "An improper check in FortiOS.",
  )
  assert.equal(
    cveDescription(item({ cvss: null, kev: false, patch_status: "no_fix", summary: null, cve: null })),
    "Fortinet warns of exploited FortiOS flaw",
  )
})

test("structured data uses full addresses and never calls the page a news article", () => {
  assert.equal(siteLd()["@type"], "WebSite")
  const ld = cveLd(item(), "CVE-2026-10001")
  assert.equal(ld["@type"], "WebPage")
  assert.equal(ld.url, "https://darkwire.tech/cve/CVE-2026-10001")
  assert.equal(ld.citation[0].url, "https://a.example/1")
  assert.deepEqual(
    breadcrumbLd([{ name: "CVEs", path: "/cves" }, { name: "X", path: "/cve/X" }]).itemListElement.map((e) => [e.position, e.item]),
    [[1, "https://darkwire.tech/cves"], [2, "https://darkwire.tech/cve/X"]],
  )
})

test("a headline cannot close the structured data's script tag", () => {
  const evil = `</script><script>alert(1)</script>`
  const out = ldJson(cveLd(item({ headline: evil }), "CVE-2026-10001"))
  assert.ok(!out.includes("<"))
  assert.equal(JSON.parse(out).name, `CVE-2026-10001: ${evil}`)
})

test("a page is never updated before it is published", () => {
  const at = (first_seen_at: string, last_event_at: string) => pageDates(item({ first_seen_at, last_event_at }))
  assert.deepEqual(at("2026-12-24T09:38:38Z", "2026-12-24T09:24:16Z"), { published: "2026-12-24T09:38:38Z", modified: "2026-12-24T09:38:38Z" })
  assert.deepEqual(at("2026-12-24T09:38:38Z", "2026-12-26T00:00:00Z"), { published: "2026-12-24T09:38:38Z", modified: "2026-12-26T00:00:00Z" })
})
