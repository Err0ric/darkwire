// What the wire's header, 24-hour line and exploited list show, as plain functions: today's counts,
// the line's spikes, names and click targets, and this week's KEV additions by vendor. No browser,
// no React: tests/unit/board.test.ts runs them as they are.

import type { FeedItem, KevRow } from "@/lib/api"

const MINUTE_MS = 60_000
export const BOARD_DAY_MS = 24 * 60 * MINUTE_MS

/** Days since 1970 of the calendar day `ms` falls on, in the viewer's zone. */
function calendarDay(ms: number): number {
  const d = new Date(ms)
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / BOARD_DAY_MS)
}

/** "6h 24m", "45m"; without minutes past an hour: "6h", then "2d". */
export function span(ms: number, withMinutes = true): string {
  const m = Math.max(1, Math.floor(ms / MINUTE_MS))
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (!withMinutes) return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`
  return m % 60 ? `${h}h ${m % 60}m` : `${h}h`
}

/** Critical, KEV or exploited, and not an old CVE: the rows with a red edge and a red spike. */
export function isHeld(item: Pick<FeedItem, "stale" | "severity" | "kev" | "exploited">): boolean {
  return !item.stale && (item.severity === "critical" || item.kev || item.exploited)
}

/** How late a critical story may arrive and still raise the red strip, in hours after its own time.
 * CISA and some outlets date a story up to about 13 hours before their feed carries it. */
export const ALERT_WITHIN_HOURS = 24

/** Whether the red strip still speaks of a story dated `at`. */
export function isNews(at: string, nowMs: number): boolean {
  return nowMs - Date.parse(at) < ALERT_WITHIN_HOURS * 60 * MINUTE_MS
}

export type RowSize = "large" | "plain"

/** How big a story is written on the wire. The list is newest first, so size is what says which ones
 * matter: Critical, High, KEV and exploited in one large size, then the rest. An old CVE is always
 * plain. */
export function rowSize(item: Pick<FeedItem, "stale" | "severity" | "kev" | "exploited">): RowSize {
  return isHeld(item) || (!item.stale && item.severity === "high") ? "large" : "plain"
}

/** Rows since the viewer's midnight, and how many of them are Critical. */
export function todayCounts(items: readonly FeedItem[], nowMs: number): { stories: number; critical: number } {
  const today = calendarDay(nowMs)
  const rows = items.filter((i) => calendarDay(Date.parse(i.last_event_at)) === today)
  return { stories: rows.length, critical: rows.filter((i) => i.severity === "critical" && !i.stale).length }
}

// ---------------------------------------------------------------- the 24-hour line

/** All in px: the line is drawn at the width it has on the page. */
export interface TraceSize {
  width: number
  height: number
  /** y of the flat line. */
  base: number
  /** Room right of "now" for its label. */
  end: number
  font: number
  /** Half a spike's width. */
  half: number
  /** Spikes closer than this are drawn as one. */
  merge: number
  /** The narrowest click target: spikes closer than this share one. */
  hit: number
  /** The tallest spike. */
  high: number
  /** Rows of names, and the step from one to the next. */
  rows: number
  gap: number
}

export const TRACE: Record<"wide" | "phone", Omit<TraceSize, "width">> = {
  // On half pixels, so the flat line is one sharp row of them.
  wide: { height: 76, base: 70.5, end: 38, font: 12, half: 3.5, merge: 3, hit: 14, high: 36, rows: 2, gap: 14 },
  phone: { height: 88, base: 82.5, end: 34, font: 11, half: 2.5, merge: 2, hit: 28, high: 38, rows: 3, gap: 14 },
}

/** Spike heights, px. A red one grows from `low` to its drawing's `high` with its vendor's stories. */
const SPIKE = { low: 26, breach: 22, plain: 18, quiet: 13 } as const

/** Who a red spike is about, and how many stories that vendor has: this week for one Darkwire tags,
 * else among the newest rows. */
export interface SpikeName {
  /** None: nothing says whose product it is, so the spike goes unnamed. */
  name: string | null
  stories: number
}

/** The vendor's name: the story's own, else the one its CVE's record gives (`byCve`: CISA, NVD). With
 * neither, none: never the outlet that ran it or a bare CVE ID. */
export function spikeNamer(
  latest: readonly FeedItem[],
  vendors: readonly { slug: string; items_7d: number }[],
  byCve: ReadonlyMap<string, string>,
): (item: FeedItem) => SpikeName {
  const weeks = new Map(vendors.map((v) => [v.slug, v.items_7d]))
  const known = (item: FeedItem) => item.vendor?.name ?? (item.cve_id ? byCve.get(item.cve_id) : undefined)
  const counts = new Map<string, number>()
  for (const item of latest) {
    const name = known(item)
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return (item) => {
    const name = known(item)
    if (!name) return { name: null, stories: 1 }
    return { name, stories: Math.max(counts.get(name) ?? 1, item.vendor ? (weeks.get(item.vendor.slug) ?? 0) : 0) }
  }
}

export interface Trace {
  /** The flat line with every spike on it. */
  line: string
  /** The red spikes alone. */
  hot: string
  /** Names over the red spikes. `from`: where the lead line up to a raised name starts. `hit`: the
   * click target it belongs to. */
  labels: { x: number; y: number; text: string; from: number | null; left: boolean; hit: number }[]
  /** Click targets, left to right, never overlapping: the tallest spike's story first, then any
   * others under the same target. */
  hits: { x: number; from: number; width: number; items: FeedItem[] }[]
  /** How many stories are on the line, those sharing a spike included. */
  stories: number
}

/** The last 24 hours as one line, a spike per story: red for what is critical, KEV or
 * exploited, with its vendor's name, taller the more stories its vendor has; gray and low for the rest. */
export function traceOf(items: readonly FeedItem[], nowMs: number, size: TraceSize, nameOf: (item: FeedItem) => SpikeName): Trace {
  const { base, half, high } = size
  const now = size.width - size.end
  const n = (v: number) => Number(v.toFixed(1))

  const rows = items
    .map((item) => ({ item, t: Date.parse(item.last_event_at), who: isHeld(item) ? nameOf(item) : null }))
    .filter(({ t }) => t <= nowMs && nowMs - t < BOARD_DAY_MS)
    .sort((a, b) => a.t - b.t)
  const busiest = Math.max(1, ...rows.map((r) => r.who?.stories ?? 0))
  const spikes: { x: number; h: number; red: boolean; name: string | null; items: FeedItem[] }[] = []
  for (const { item, t, who } of rows) {
    const h = who
      ? SPIKE.low + (high - SPIKE.low) * Math.sqrt((who.stories - 1) / busiest)
      : item.category === "breach" || item.category === "ransomware"
        ? SPIKE.breach
        : item.category === "news" || item.category === "research"
          ? SPIKE.quiet
          : SPIKE.plain
    const spike = { x: now - ((nowMs - t) / BOARD_DAY_MS) * now, h, red: who !== null, name: who?.name ?? null, items: [item] }
    const last = spikes.at(-1)
    if (!last || spike.x - last.x >= size.merge) spikes.push(spike)
    else if (spike.h > last.h) Object.assign(last, { h, red: spike.red, name: spike.name, items: [item, ...last.items] })
    // Two gray ones in one place stand a little taller, never as tall as a red one.
    else Object.assign(last, { h: last.red ? last.h : Math.min(SPIKE.low - 1, last.h + 2), items: [...last.items, item] })
  }

  let line = `M0 ${base}`
  let hot = ""
  spikes.forEach((s, i) => {
    // Neighbors closer than two half-widths meet partway up instead of crossing.
    const side = (other: { x: number; h: number } | undefined, dir: 1 | -1) => {
      const gap = other ? Math.abs(other.x - s.x) : Infinity
      return gap < 2 * half && other
        ? `${n((s.x + other.x) / 2)} ${n(base - Math.min(s.h, other.h) * (1 - gap / (2 * half)))}`
        : `${n(s.x + dir * half)} ${base}`
    }
    const path = `${side(spikes[i - 1], -1)}L${n(s.x)} ${n(base - s.h)}L${side(spikes[i + 1], 1)}`
    line += `L${path}`
    if (s.red) hot += `M${path}`
  })
  line += `L${n(now)} ${base}`

  // Spikes too close to click apart share a target.
  const groups: (typeof spikes)[] = []
  for (const s of spikes) {
    const group = groups.at(-1)
    if (group && s.x - group[0].x < size.hit) group.push(s)
    else groups.push([s])
  }
  const middle = (g: typeof spikes) => (g[0].x + g[g.length - 1].x) / 2
  const hits = groups.map((g, i) => {
    const at = middle(g)
    const left = i ? (middle(groups[i - 1]) + at) / 2 : -Infinity
    const right = i < groups.length - 1 ? (at + middle(groups[i + 1])) / 2 : Infinity
    const from = Math.max(at - size.hit, left)
    const tallest = [...g].sort((a, b) => b.h - a.h || b.x - a.x)
    return { x: n(tallest[0].x), from: n(from), width: n(Math.min(at + size.hit, right) - from), items: tallest.flatMap((s) => s.items) }
  })

  // Names in rows above the tallest spike, set right to left, so a name never sits on its neighbor or
  // its neighbor's lead line. Right of its spike where there is room, else left of it, else a row up;
  // one with no room at all is left out (the pointer still names it).
  const labels: Trace["labels"] = []
  const taken = Array<number>(size.rows).fill(Infinity)
  const rowY = (row: number) => base - high - 5 - row * size.gap
  for (const s of [...spikes].reverse()) {
    if (!s.name) continue
    const width = s.name.length * size.font * 0.58 + 8
    const hit = groups.findIndex((g) => g.includes(s))
    const label = (row: number, left: boolean) => {
      const y = rowY(row)
      const tip = base - s.h - 3
      labels.push({ x: n(left ? s.x + 1 : s.x - 1), y, text: s.name ?? "", from: tip - y > 6 ? n(tip) : null, left, hit })
    }
    const fits = s.x + width <= size.width
    if (!fits || s.x + width >= taken[0]) {
      const start = s.x - width
      const free = start >= 0 && s.x + 1 < taken[0] && !spikes.some((o) => o !== s && o.red && o.x > start - 4 && o.x < s.x)
      if (free) {
        taken[0] = start
        label(0, true)
        continue
      }
      if (!fits) continue
    }
    const row = taken.findIndex((from) => s.x + width < from)
    if (row < 0) continue
    for (let r = 0; r <= row; r++) taken[r] = s.x - 6
    label(row, false)
  }
  return { line, hot, labels, hits, stories: rows.length }
}

// ---------------------------------------------------------------- KEV by vendor

export interface KevGroup {
  vendor: string
  top: number | null
  rows: KevRow[]
}

/** This week's KEV additions by vendor: the highest score first, then the most CVEs. */
export function kevByVendor(rows: readonly KevRow[]): KevGroup[] {
  const groups = new Map<string, KevRow[]>()
  for (const row of rows) {
    const vendor = row.vendor ?? "Other"
    groups.set(vendor, [...(groups.get(vendor) ?? []), row])
  }
  const score = (r: number | null) => r ?? -1
  return [...groups]
    .map(([vendor, list]) => {
      const sorted = list.sort((a, b) => score(b.cvss) - score(a.cvss) || a.cve_id.localeCompare(b.cve_id))
      return { vendor, top: sorted[0].cvss, rows: sorted }
    })
    .sort((a, b) => score(b.top) - score(a.top) || b.rows.length - a.rows.length || a.vendor.localeCompare(b.vendor))
}
