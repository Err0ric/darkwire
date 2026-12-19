// Unit tests for lib/site.ts: what the sitemap lists and what security.txt says.
// Run: npm test (node --test, no browser).
import assert from "node:assert/strict"
import { test } from "node:test"

import { securityTxt, sitemapPaths, STATIC_ROUTES } from "../../lib/site.ts"
import { VENDOR_SLUGS } from "../../lib/stack.ts"

test("the sitemap lists every static page and one page per vendor, once each", () => {
  const paths = sitemapPaths(VENDOR_SLUGS)
  for (const route of STATIC_ROUTES) assert.ok(paths.includes(route), route)
  for (const slug of VENDOR_SLUGS) assert.ok(paths.includes(`/vendor/${slug}`), slug)
  assert.equal(paths.length, STATIC_ROUTES.length + VENDOR_SLUGS.size)
  assert.equal(new Set(paths).size, paths.length)
  assert.ok(paths.every((p) => p.startsWith("/") && !p.includes("?")))
})

test("security.txt has the required fields and an expiry 180 days out", () => {
  const txt = securityTxt(new Date("2026-12-19T15:30:00Z"))
  const fields = Object.fromEntries(txt.trim().split("\n").map((line) => line.split(/: (.*)/s).slice(0, 2)))
  assert.equal(fields.Contact, "https://github.com/Err0ric/darkwire/security/advisories/new")
  assert.equal(fields.Expires, "2027-06-17T00:00:00Z")
  assert.equal(fields.Canonical, "https://darkwire.tech/.well-known/security.txt")
  assert.ok(fields.Policy.startsWith("https://github.com/Err0ric/darkwire/"))
})
