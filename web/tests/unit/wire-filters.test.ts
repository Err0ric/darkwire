// Unit tests for the filter rules of lib/wire.ts. Run: npm test (node --test, no browser).
import assert from "node:assert/strict"
import { test } from "node:test"

import { filterWords, NO_FILTERS, parseFilters, pickCount, pickTab, pickVendor, search } from "../../lib/wire.ts"

const f = (over: object) => ({ ...NO_FILTERS, ...over })
const parse = (query: string, stack: string[] = []) => {
  const params = new URLSearchParams(query)
  return parseFilters((key) => params.get(key) ?? "", stack)
}

test("a count of the strip shows just that, and again shows everything", () => {
  const google = pickCount(f({ tab: "kev", q: "x", severity: "medium" }), { vendor: "google" })
  assert.deepEqual(google, f({ vendor: "google" }))
  const medium = pickCount(google, { severity: "medium", window: "" })
  assert.deepEqual(medium, f({ severity: "medium" }))
  assert.deepEqual(pickCount(medium, { severity: "medium", window: "" }), NO_FILTERS)
  // The same severity over the last 24 hours is another count.
  assert.deepEqual(pickCount(medium, { severity: "medium", window: "24h" }), f({ severity: "medium", window: "24h" }))
})

test("tab, vendor and search narrow together; a vendor replaces a severity; All is everything", () => {
  const all = search(pickTab(pickVendor(f({ severity: "high", window: "24h" }), "cisco"), "kev"), "asa")
  assert.deepEqual(all, f({ vendor: "cisco", tab: "kev", q: "asa" }))
  assert.deepEqual(pickVendor(all, ""), f({ tab: "kev", q: "asa" }))
  assert.deepEqual(pickTab(all, "all"), NO_FILTERS)
})

test("nothing narrows Elsewhere", () => {
  const elsewhere = pickTab(f({ vendor: "cisco", q: "asa" }), "elsewhere")
  assert.deepEqual(elsewhere, f({ tab: "elsewhere" }))
  assert.deepEqual(search(elsewhere, "asa"), f({ q: "asa" }))
  assert.deepEqual(pickVendor(elsewhere, "cisco"), f({ vendor: "cisco" }))
})

test("an address is read the same way everywhere", () => {
  assert.deepEqual(parse(""), NO_FILTERS)
  assert.deepEqual(parse("vendor=google&severity=medium"), f({ vendor: "google", severity: "medium" }))
  assert.deepEqual(parse("tab=nope&severity=nope&window=24h"), NO_FILTERS)
  assert.equal(parse("tab=stack").tab, "all")
  assert.equal(parse("tab=stack", ["cisco"]).tab, "stack")
})

test("the filters in words", () => {
  const vendors = [{ slug: "palo-alto-networks", name: "Palo Alto Networks" }]
  assert.equal(filterWords(f({ vendor: "palo-alto-networks", tab: "ransomware", q: "vpn" }), vendors), "Palo Alto Networks + Ransomware + “vpn”")
  assert.equal(filterWords(f({ vendor: "gone", severity: "low" }), vendors), "gone + Low")
})
