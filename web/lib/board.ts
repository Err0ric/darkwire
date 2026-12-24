// What the board (the wire's first screen, components/wire/Board.tsx) shows, as plain functions:
// which rows stay up and in what order, the deadline words, the 24-hour trace, and this week's
// KEV additions by vendor. No browser, no React: tests/unit/board.test.ts runs them as they are.
//
// Functions that depend on the viewer's time zone take `local`: false while the page renders on the
// server and hydrates (the server does not know the zone), true after.

import type { FeedItem, KevRow } from "@/lib/api"

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
export const BOARD_DAY_MS = 24 * HOUR_MS

export const BOARD = {
  /** Rows that stay up at once. */
  shown: 5,
  /** Of those, at most this many are there for their CISA date while others wait. */
  dated: 3,
  /** A row with no date stays up this long after its last event. */
  holdMs: 48 * HOUR_MS,
  /** A row due within this many days stays up until its date has passed, however old it is. */
  holdDueDays: 7,
  /** Due within this many days: listed first, soonest date first. */
  dueFirstDays: 3,
  /** Due within this many days: the date is red. */
  urgentDays: 2,
  /** A new row leads the board for this long. */
  leadMs: 30 * MINUTE_MS,
} as const

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** Days since 1970 of the calendar day `nowMs` falls on, in the viewer's zone (or UTC). */
function calendarDay(nowMs: number, local: boolean): number {
  const d = new Date(nowMs)
  return Math.floor((local ? Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) : nowMs) / BOARD_DAY_MS)
}

/** Days from the viewer's today to CISA's date (0 today, negative past), null without a date.
 * CISA dates are calendar dates (stored at midnight UTC), compared as calendar dates: a row due
 * on the 25th is due on the viewer's 25th, never a day early in the evening. */
export function dueInDays(item: Pick<FeedItem, "kev" | "kev_due_date">, nowMs: number, local = true): number | null {
  if (!item.kev || !item.kev_due_date) return null
  return Math.floor(Date.parse(item.kev_due_date) / BOARD_DAY_MS) - calendarDay(nowMs, local)
}

export interface Deadline {
  text: string
  note: string
  urgent: boolean
}

/** The words beside a held row: the date itself, never a count of days. Null text while the
 * viewer's clock is unknown and the words would depend on it. */
export function deadline(item: FeedItem, nowMs: number, local = true): Deadline {
  const days = dueInDays(item, nowMs, local)
  if (days !== null) {
    const note = "CISA patch deadline"
    if (days < 0) return { text: "Past due", note, urgent: true }
    if (days === 0 && local) return { text: "Due today", note, urgent: true }
    const d = new Date(item.kev_due_date as string)
    return {
      text: `Due ${WEEKDAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`,
      note,
      urgent: days <= BOARD.urgentDays,
    }
  }
  if (item.kev) return { text: "Exploited", note: "On CISA's list", urgent: true }
  if (item.exploited) return { text: "Exploited", note: "No CISA deadline", urgent: true }
  const ms = nowMs - Date.parse(item.last_event_at)
  return { text: ms < MINUTE_MS ? "Just in" : `${span(ms, false)} ago`, note: "No CISA deadline", urgent: false }
}

/** "6h 24m", "45m"; without minutes past an hour: "6h", then "2d". */
export function span(ms: number, withMinutes = true): string {
  const m = Math.max(1, Math.floor(ms / MINUTE_MS))
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (!withMinutes) return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`
  return m % 60 ? `${h}h ${m % 60}m` : `${h}h`
}

/** Critical, KEV or exploited, and not an old CVE: the same test as the feed's red edge. */
export function isHeld(item: FeedItem): boolean {
  return !item.stale && (item.severity === "critical" || item.kev || item.exploited)
}

export interface Held {
  /** The rows on the board, in order: the first one leads. */
  rows: FeedItem[]
  /** How many qualify, shown or not. */
  total: number
}

/** The rows that stay up. One per CVE (its newest row, with every outlet of the others). A new
 * one leads for its first half hour; then the rows CISA wants patched within days, soonest first
 * and at most three while others wait; then the newest. */
export function heldRows(items: readonly FeedItem[], nowMs: number, local = true): Held {
  const at = (i: FeedItem) => Date.parse(i.last_event_at)
  const newestFirst = (a: FeedItem, b: FeedItem) => at(b) - at(a) || b.id - a.id

  const byCve = new Map<string, FeedItem>()
  for (const item of [...items].sort(newestFirst)) {
    if (!isHeld(item)) continue
    const due = dueInDays(item, nowMs, local)
    const dueSoon = due !== null && due >= 0 && due <= BOARD.holdDueDays
    if (nowMs - at(item) >= BOARD.holdMs && !dueSoon) continue
    const key = item.cve_id ?? `row-${item.id}`
    const kept = byCve.get(key)
    if (!kept) byCve.set(key, item)
    else if (kept.id !== item.id) {
      const names = new Set(kept.sources.map((s) => s.name))
      byCve.set(key, { ...kept, sources: [...kept.sources, ...item.sources.filter((s) => !names.has(s.name))] })
    }
  }

  const all = [...byCve.values()]
  const isNew = (i: FeedItem) => nowMs - at(i) < BOARD.leadMs
  const isDated = (i: FeedItem) => {
    const due = dueInDays(i, nowMs, local)
    return due !== null && due >= 0 && due <= BOARD.dueFirstDays
  }
  const fresh = all.filter(isNew).sort(newestFirst)
  const dated = all
    .filter((i) => !isNew(i) && isDated(i))
    .sort((a, b) => (dueInDays(a, nowMs, local) ?? 0) - (dueInDays(b, nowMs, local) ?? 0) || (b.cvss ?? 0) - (a.cvss ?? 0) || newestFirst(a, b))
  const rest = all.filter((i) => !isNew(i) && !isDated(i)).sort(newestFirst)

  const room = Math.max(0, BOARD.shown - fresh.length)
  const forDated = Math.min(dated.length, Math.max(Math.min(BOARD.dated, room), room - rest.length))
  return { rows: [...fresh, ...dated.slice(0, forDated), ...rest].slice(0, BOARD.shown), total: all.length }
}

/** Rows since the viewer's midnight, and how many of them are Critical. */
export function todayCounts(items: readonly FeedItem[], nowMs: number): { stories: number; critical: number } {
  const today = calendarDay(nowMs, true)
  const rows = items.filter((i) => calendarDay(Date.parse(i.last_event_at), true) === today)
  return { stories: rows.length, critical: rows.filter((i) => i.severity === "critical" && !i.stale).length }
}

// ---------------------------------------------------------------- the trace

export interface TraceSize {
  width: number
  /** y of the flat line. */
  base: number
  height: number
  /** Room right of "now" for its label. */
  end: number
  /** Label size, px of the drawing. */
  font: number
  scale: number
  /** Half a spike's width. */
  half: number
  /** Spikes closer than this are drawn as one. */
  merge: number
  labelGap: number
  tickHours: number
}

export const TRACE: Record<"board" | "phone", Omit<TraceSize, "width">> = {
  board: { base: 118, height: 156, end: 96, font: 16, scale: 1, half: 6, merge: 4, labelGap: 21, tickHours: 3 },
  phone: { base: 84, height: 108, end: 34, font: 12, scale: 0.62, half: 2, merge: 1.5, labelGap: 14, tickHours: 6 },
}

const SPIKE = { held: 74, breach: 32, plain: 22, quiet: 15 } as const

export interface Trace {
  line: string
  hot: string
  labels: { x: number; y: number; text: string; /** Where its lead line starts, when it sits above another. */ from: number | null; /** Written to the left of its spike. */ left?: boolean }[]
  ticks: { x: number; hour: number }[]
}

/** The last 24 hours as one line, a spike per row, tall and red for the rows the board holds. */
export function traceOf(items: readonly FeedItem[], nowMs: number, size: TraceSize, local = true): Trace {
  const { base, half, scale } = size
  const now = size.width - size.end
  const x = (t: number) => now - ((nowMs - t) / BOARD_DAY_MS) * now
  const n = (v: number) => Number(v.toFixed(1))

  const spikes: { x: number; h: number; name: string | null }[] = []
  const rows = items
    .map((item) => ({ item, t: Date.parse(item.last_event_at) }))
    .filter(({ t }) => t <= nowMs && nowMs - t < BOARD_DAY_MS)
    .sort((a, b) => a.t - b.t)
  for (const { item, t } of rows) {
    const held = isHeld(item)
    const kind = held
      ? SPIKE.held
      : item.category === "breach" || item.category === "ransomware"
        ? SPIKE.breach
        : item.category === "news" || item.category === "research"
          ? SPIKE.quiet
          : SPIKE.plain
    const spike = { x: x(t), h: kind * scale, name: held ? (item.vendor?.name ?? item.cve_id ?? "") : null }
    const last = spikes.at(-1)
    if (!last || spike.x - last.x >= size.merge) spikes.push(spike)
    else if (spike.h > last.h) Object.assign(last, { h: spike.h, name: spike.name })
    else last.h = Math.min(SPIKE.held * scale, last.h + 3 * scale)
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
    if (s.name !== null) hot += `M${path}`
  })
  line += `L${n(now)} ${base}`

  // Names over the red spikes, right to left, so a name never sits on its neighbor's line. Three
  // levels; a name with no room is left out. One too close to the right edge goes on the left of its
  // spike, if no other red spike is under it.
  const labels: Trace["labels"] = []
  const taken = [Infinity, Infinity, Infinity]
  for (const s of [...spikes].reverse()) {
    if (!s.name) continue
    const width = s.name.length * size.font * 0.56 + (size.merge > 2 ? 14 : 6)
    const end = s.x + width
    if (end > size.width) {
      const start = s.x - width
      if (start < 0 || s.x >= taken[0] || spikes.some((o) => o !== s && o.name && o.x > start && o.x < s.x)) continue
      taken[0] = start
      labels.push({ x: n(s.x + 1), y: n(base - s.h - size.labelGap / 3), text: s.name, from: null, left: true })
      continue
    }
    const level = taken.findIndex((from) => end < from)
    if (level < 0) continue
    for (let l = 0; l <= level; l++) taken[l] = s.x - 6
    labels.push({
      x: n(s.x - 1),
      y: n(base - s.h - size.labelGap / 3 - level * size.labelGap),
      text: s.name,
      from: level ? n(base - s.h - 3) : null,
    })
  }

  // Hour marks on the viewer's clock: none until it is known.
  const ticks: Trace["ticks"] = []
  if (local) {
    const first = new Date(nowMs - BOARD_DAY_MS)
    first.setMinutes(0, 0, 0)
    for (let t = first.getTime(); t < nowMs; t += HOUR_MS) {
      const hour = new Date(t).getHours()
      const at = x(t)
      if (hour % size.tickHours === 0 && at > size.font * 1.6 && at < now - size.font * 3) ticks.push({ x: n(at), hour })
    }
  }
  return { line, hot, labels, ticks }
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
