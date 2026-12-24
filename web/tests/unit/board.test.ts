// Unit tests for lib/board.ts: which rows the board holds and in what order, the deadline words,
// and the trace. Run: npm test (node --test, no browser).
import assert from "node:assert/strict"
import { test } from "node:test"

import type { FeedItem, KevRow } from "../../lib/api.ts"
import { BOARD, deadline, dueInDays, heldRows, kevByVendor, span, TRACE, traceOf } from "../../lib/board.ts"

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
const due = (day: string) => ({ kev: true, kev_due_date: `${day}T00:00:00Z` })
const ids = (items: FeedItem[]) => items.map((i) => i.id)

test("only critical, KEV or exploited rows stay up, never an old CVE", () => {
  const kept = [row(1), row(2, { severity: "high", kev: true }), row(3, { severity: null, cve_id: null, exploited: true })]
  const dropped = [row(1, { severity: "high" }), row(1, { stale: true }), row(1, { severity: null, category: "news" })]
  assert.deepEqual(ids(heldRows([...dropped, ...kept], NOW).rows).sort(), ids(kept).sort())
})

test("a row leaves after 48 hours, unless CISA's date is still ahead", () => {
  const old = row(49)
  const waiting = row(24 * 9, due("2026-12-26"))
  const passed = row(24 * 9, due("2026-12-22"))
  const farOff = row(24 * 9, due("2027-01-20"))
  assert.deepEqual(ids(heldRows([old, waiting, passed, farOff], NOW, false).rows), [waiting.id])
})

test("one row per CVE: the newest, with every outlet once", () => {
  const first = row(20, { cve_id: "CVE-2026-1" })
  const second = row(10, { cve_id: "CVE-2026-1" })
  const { rows, total } = heldRows([first, second, second], NOW)
  assert.equal(total, 1)
  assert.equal(rows[0].id, second.id)
  assert.deepEqual(rows[0].sources.map((s) => s.name), [second.sources[0].name, first.sources[0].name])
})

test("a new row leads, then the nearest dates, then the newest", () => {
  const fresh = row(0.2)
  const friday = row(20, due("2026-12-25"))
  const saturday = row(5, due("2026-12-26"))
  const newer = row(12)
  const older = row(14)
  assert.deepEqual(ids(heldRows([older, saturday, newer, friday, fresh], NOW, false).rows), ids([fresh, friday, saturday, newer, older]))
})

test("dates never crowd out newer criticals, and fill the board when there are none", () => {
  const dated = Array.from({ length: 6 }, (_, i) => row(10 + i, due("2026-12-26")))
  const others = [row(12), row(13), row(14)]
  const mixed = heldRows([...dated, ...others], NOW, false)
  assert.equal(mixed.total, 9)
  assert.equal(mixed.rows.length, BOARD.shown)
  assert.deepEqual(ids(mixed.rows).slice(BOARD.dated), ids(others.slice(0, 2)))
  assert.equal(heldRows(dated, NOW, false).rows.length, BOARD.shown)
})

test("the deadline is a date, not a count of days", () => {
  assert.deepEqual(deadline(row(1, due("2026-12-25")), NOW, false), { text: "Due Fri Dec 25", note: "CISA patch deadline", urgent: true })
  assert.equal(deadline(row(1, due("2026-12-28")), NOW, false).urgent, false)
  assert.equal(deadline(row(1, due("2026-12-22")), NOW, false).text, "Past due")
  assert.equal(deadline(row(1, { kev: true }), NOW).text, "Exploited")
  assert.equal(deadline(row(13), NOW).text, "13h ago")
})

test("CISA's date is compared with the viewer's own calendar day", () => {
  const item = row(1, due("2026-12-24"))
  const now = new Date(2026, 11, 24, 21, 24).getTime() // 9:24 PM on the 24th, wherever this runs
  assert.equal(dueInDays(item, now), 0)
  assert.equal(deadline(item, now).text, "Due today")
  assert.equal(dueInDays(item, now - 24 * HOUR), 1)
})

test("span", () => {
  assert.deepEqual([span(30_000), span(45 * 60_000), span(6.4 * HOUR), span(6 * HOUR), span(50 * HOUR, false)], ["1m", "45m", "6h 24m", "6h", "2d"])
})

test("the trace stays inside its box and marks only held rows red", () => {
  const items = [row(1), row(1.01), row(5, { severity: null, category: "news" }), row(23.9), row(30)]
  for (const size of [{ ...TRACE.board, width: 1824 }, { ...TRACE.phone, width: 358 }]) {
    const t = traceOf(items, NOW, size)
    const numbers = [...t.line.matchAll(/([\d.-]+) ([\d.-]+)/g)].map((m) => [Number(m[1]), Number(m[2])])
    assert.ok(numbers.every(([x, y]) => x >= -size.half && x <= size.width && y > 0 && y <= size.base), t.line)
    assert.equal(t.hot.split("M").length - 1, 2) // two merge into one spike, the 24h-old one is another
    assert.ok(t.labels.every((l) => l.y > 0))
    assert.equal(traceOf(items, NOW, size, false).ticks.length, 0)
  }
  assert.equal(traceOf([], NOW, { ...TRACE.board, width: 1824 }).line, "M0 118L1728 118")
})

test("a red spike by the right edge is named on its left, and never over another red one", () => {
  const size = { ...TRACE.board, width: 1824 }
  const [near] = traceOf([row(0.2)], NOW, size).labels
  assert.ok(near.left && near.x < size.width - size.end)
  assert.equal(traceOf([row(0.2), row(1.5)], NOW, size).labels.filter((l) => l.left).length, 0)
})

test("KEV additions group by vendor, highest score first, and lose none", () => {
  const kev = (cve_id: string, vendor: string | null, cvss: number | null) => ({ cve_id, vendor, cvss }) as KevRow
  const groups = kevByVendor([kev("CVE-1", "Mitel", 7.8), kev("CVE-2", "ServiceNow", 10), kev("CVE-3", "Mitel", 9.9), kev("CVE-4", null, null)])
  assert.deepEqual(groups.map((g) => [g.vendor, g.top, g.rows.length]), [["ServiceNow", 10, 1], ["Mitel", 9.9, 2], ["Other", null, 1]])
  assert.equal(groups[1].rows[0].cve_id, "CVE-3")
})
