// Unit tests for lib/board.ts: row sizes, today's counts, and the 24-hour line (names, heights,
// click targets). Run: npm test (node --test, no browser).
import assert from "node:assert/strict"
import { test } from "node:test"

import type { FeedItem, KevRow } from "../../lib/api.ts"
import { ALERT_WITHIN_HOURS, isNews, kevByVendor, rowSize, span, spikeNamer, todayCounts, TRACE, traceOf } from "../../lib/board.ts"

const NOW = Date.parse("2026-12-24T05:24:00Z") // 9:24 PM on Dec 23 in Los Angeles
const HOUR = 3_600_000

let id = 0
function row(hoursAgo: number, over: Partial<FeedItem> = {}): FeedItem {
  id += 1
  return {
    id, headline: `Row ${id}`, primary_url: "https://example.com", vendor: null, category: "vulnerability",
    cve_id: `CVE-2026-${1000 + id}`, cvss: 9.8, severity: "critical", kev: false, kev_due_date: null, exploited: false,
    patch_status: "unverified", stale: false, epss: null, sources: [{ name: `Outlet ${id}`, url: `https://example.com/${id}`, published_at: null }],
    last_event_at: new Date(NOW - hoursAgo * HOUR).toISOString(), last_event_kind: null, expandable: true, summary: null, poc: false,
    ...over,
  }
}
const vendor = (name: string) => ({ slug: name.toLowerCase(), name }) as FeedItem["vendor"]
const none = () => ({ name: "", stories: 1 })
const noNames = new Map<string, string>()

test("one large size for what matters, and an old CVE is always plain", () => {
  const sizes = [
    row(1), row(1, { severity: "high" }), row(1, { severity: "medium", kev: true }), row(1, { severity: null, exploited: true }),
    row(1, { severity: "medium" }), row(1, { severity: null, category: "breach" }), row(1, { stale: true }),
  ].map(rowSize)
  assert.deepEqual(sizes, ["large", "large", "large", "large", "plain", "plain", "plain"])
})

test("a critical story still raises the red strip hours after its own time, not days", () => {
  const dated = (h: number) => isNews(new Date(NOW - h * HOUR).toISOString(), NOW)
  // CISA's alert of Dec 30 was dated 12:00 UTC and read at 19:41.
  assert.deepEqual([dated(0), dated(7.7), dated(ALERT_WITHIN_HOURS - 0.1), dated(ALERT_WITHIN_HOURS + 0.1)], [true, true, true, false])
})

test("today's counts use the viewer's own day and leave old CVEs out of the criticals", () => {
  const now = new Date(2026, 11, 23, 21, 24).getTime()
  const at = (h: number, over = {}) => row(0, { last_event_at: new Date(now - h * HOUR).toISOString(), ...over })
  assert.deepEqual(todayCounts([at(1), at(20), at(21, { stale: true }), at(22), at(2, { severity: "high" })], now), { stories: 4, critical: 2 })
})

test("span", () => {
  assert.deepEqual([span(30_000), span(45 * 60_000), span(6.4 * HOUR), span(6 * HOUR), span(50 * HOUR, false)], ["1m", "45m", "6h 24m", "6h", "2d"])
})

test("the line stays inside its box and marks only critical, KEV or exploited stories red", () => {
  const items = [row(1), row(1.01), row(5, { severity: null, category: "news" }), row(23.9), row(30)]
  for (const size of [{ ...TRACE.wide, width: 632 }, { ...TRACE.phone, width: 358 }]) {
    const t = traceOf(items, NOW, size, spikeNamer([], [], noNames))
    const numbers = [...t.line.matchAll(/([\d.-]+) ([\d.-]+)/g)].map((m) => [Number(m[1]), Number(m[2])])
    assert.ok(numbers.every(([x, y]) => x >= -size.half && x <= size.width && y > 0 && y <= size.base), t.line)
    assert.equal(t.hot.split("M").length - 1, 2) // two merge into one spike, the 24h-old one is another
    assert.ok(t.labels.every((l) => l.y >= size.font))
  }
  assert.equal(traceOf([], NOW, { ...TRACE.wide, width: 632 }, none).line, "M0 70.5L594 70.5")
})

test("the count is every story of the last 24 hours, those sharing a spike included, and the quietest one still stands out", () => {
  const items = [row(1), row(1.01), row(5, { severity: null, category: "news" }), row(23.9), row(30)]
  const t = traceOf(items, NOW, { ...TRACE.wide, width: 506 }, none)
  assert.equal(t.stories, 4)
  assert.equal(traceOf([], NOW, { ...TRACE.wide, width: 506 }, none).stories, 0)
  const quiet = traceOf([row(5, { severity: null, category: "news" })], NOW, { ...TRACE.wide, width: 506 }, none)
  assert.ok(TRACE.wide.base - Math.min(...[...quiet.line.matchAll(/[\d.-]+ ([\d.-]+)/g)].map((m) => Number(m[1]))) >= 13)
})

test("a red spike is named by vendor, else its CVE record's vendor, else not at all", () => {
  const nameOf = spikeNamer([row(3, { cve_id: "CVE-1" }), row(9, { cve_id: "CVE-1" })], [{ slug: "microsoft", items_7d: 12 }], new Map([["CVE-1", "Mitel"]]))
  assert.deepEqual(nameOf(row(1, { vendor: vendor("Microsoft") })), { name: "Microsoft", stories: 12 })
  assert.deepEqual(nameOf(row(1, { cve_id: "CVE-1" })), { name: "Mitel", stories: 2 })
  assert.equal(nameOf(row(1, { cve_id: "CVE-2" })).name, null)
  const bare = row(1, { cve_id: null, exploited: true })
  assert.equal(nameOf(bare).name, null)
  // Unnamed, it is still red and still there to click.
  const t = traceOf([bare, row(5, { severity: null, category: "news" })], NOW, { ...TRACE.wide, width: 632 }, nameOf)
  assert.equal(t.labels.length, 0)
  assert.equal(t.hot.split("M").length - 1, 1)
  assert.equal(t.hits.length, 2)
})

test("a red spike is taller the more stories its vendor has, and always above the gray ones", () => {
  const nameOf = spikeNamer([], [{ slug: "google", items_7d: 14 }, { slug: "cisco", items_7d: 2 }], noNames)
  const top = (item: FeedItem) => {
    const others = [row(20, { vendor: vendor("Google") }), item]
    const ys = [...traceOf(others, NOW, { ...TRACE.wide, width: 632 }, nameOf).line.matchAll(/ ([\d.]+)/g)].map((m) => Number(m[1]))
    return TRACE.wide.base - ys[5] // the second spike's tip
  }
  const heights = [
    top(row(5, { vendor: vendor("Google") })), top(row(5, { vendor: vendor("Cisco") })), top(row(5)),
    top(row(5, { severity: null, category: "breach" })), top(row(5, { severity: null, category: "news" })),
  ]
  assert.deepEqual(heights, [...heights].sort((a, b) => b - a), heights.join())
  assert.equal(new Set(heights).size, heights.length)
})

test("names over the line never touch each other or another name's lead line", () => {
  const names = ["Microsoft", "Palo Alto Networks", "Cisco", "CVE-2026-131524", "Ivanti", "Barracuda Networks", "Google", "ServiceNow"]
  for (const width of [340, 480, 632, 1200]) {
    const size = { ...TRACE.wide, width }
    for (let seed = 1; seed < 60; seed++) {
      const items = names.map((n, i) => row(((seed * (i + 3) * 37) % 2390) / 100, { vendor: vendor(n) }))
      const { labels } = traceOf(items, NOW, size, spikeNamer([], [], noNames))
      const boxes = labels.map((l) => {
        const w = l.text.length * size.font * 0.56
        return { ...l, x1: l.left ? l.x - w : l.x, x2: l.left ? l.x : l.x + w }
      })
      for (const a of boxes) {
        assert.ok(a.x1 >= 0 && a.x2 <= width, `${a.text} at ${a.x}`)
        for (const b of boxes) {
          if (a === b) continue
          if (a.y === b.y) assert.ok(a.x2 < b.x1 || b.x2 < a.x1, `${a.text} on ${b.text}, ${width}, ${seed}`)
          if (b.y < a.y) assert.ok(b.x < a.x1 || b.x > a.x2, `${b.text}'s line through ${a.text}, ${width}, ${seed}`)
        }
      }
    }
  }
})

test("every spike has a click target of its own that overlaps no other, and no story is lost", () => {
  const items = Array.from({ length: 40 }, (_, i) => row(((i * 97) % 235) / 10, i % 4 ? { severity: null, category: "news" } : {}))
  for (const size of [{ ...TRACE.wide, width: 632 }, { ...TRACE.phone, width: 358 }]) {
    const { hits } = traceOf(items, NOW, size, spikeNamer([], [], noNames))
    assert.equal(hits.flatMap((h) => h.items).length, items.length)
    hits.forEach((h, i) => {
      assert.ok(h.width >= size.hit * 0.9, `${h.width}`)
      assert.ok(h.x >= h.from - 0.1 && h.x <= h.from + h.width + 0.1)
      if (i) assert.ok(hits[i - 1].from + hits[i - 1].width <= h.from + 0.2)
    })
  }
})

test("KEV additions group by vendor, highest score first, and lose none", () => {
  const kev = (cve_id: string, vendor: string | null, cvss: number | null) => ({ cve_id, vendor, cvss }) as KevRow
  const groups = kevByVendor([kev("CVE-1", "Mitel", 7.8), kev("CVE-2", "ServiceNow", 10), kev("CVE-3", "Mitel", 9.9), kev("CVE-4", null, null)])
  assert.deepEqual(groups.map((g) => [g.vendor, g.top, g.rows.length]), [["ServiceNow", 10, 1], ["Mitel", 9.9, 2], ["Other", null, 1]])
  assert.equal(groups[1].rows[0].cve_id, "CVE-3")
})
