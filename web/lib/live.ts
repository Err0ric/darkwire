// Live updates (CLAUDE.md "Live updates"): /wire and / poll /feed?since=<newest last_event_at>
// every 60s. The API returns rows with a newer event or any newer change; this decides what
// each one means for the screen.
//
// NEW: a row that is not on screen and belongs among the rows that are, or an on-screen row that
// escalated (became KEV, became Critical, or got the EXPLOITED flag). New rows count toward the
// unseen title and dot, and get the new-row dot. They go to the top, except a late one: an outlet
// can date a story hours before its feed carries it, so it goes in where its time puts it.
// Everything else (a source added, a summary filled in, EPSS moved) replaces the row in place,
// silently. A row older than everything on screen belongs below "Show more": ignored.

import type { FeedItem } from "@/lib/api"

export const LIVE_POLL_MS = 60_000
// Changes are asked for since the previous poll, with room for clock skew and a slow poll.
const CHANGE_MARGIN_MS = 3 * 60_000

/** ?changed_since= for a poll: the last answered poll's time, less a margin. */
export function changedSince(lastPoll: number): string {
  return new Date(lastPoll - CHANGE_MARGIN_MS).toISOString()
}

export function escalated(prev: FeedItem, next: FeedItem): boolean {
  return (
    (!prev.kev && next.kev) ||
    (prev.severity !== "critical" && next.severity === "critical") ||
    (!prev.exploited && next.exploited)
  )
}

/** Newest event on screen: the ?since= cursor. */
export function cursorOf(items: FeedItem[]): string | undefined {
  let best: string | undefined
  for (const i of items) if (!best || i.last_event_at > best) best = i.last_event_at
  return best
}

export interface Diff {
  /** New and escalated rows, newest first. */
  fresh: FeedItem[]
  /** Of those, how many were not on screen at all (for the list's total). */
  added: number
  /** On-screen rows that changed without escalating: replace in place. */
  updated: Map<number, FeedItem>
}

/** `whole`: the screen holds every row there is, so there is no "further down" to leave a row to. */
export function diff(current: FeedItem[], incoming: FeedItem[], whole = false): Diff {
  const byId = new Map(current.map((i) => [i.id, i]))
  let oldest: string | undefined
  for (const i of current) if (!oldest || i.last_event_at < oldest) oldest = i.last_event_at
  const fresh: FeedItem[] = []
  const updated = new Map<number, FeedItem>()
  let added = 0
  for (const next of incoming) {
    const prev = byId.get(next.id)
    if (!prev) {
      if (whole || !oldest || next.last_event_at > oldest) {
        fresh.push(next)
        added += 1
      }
    } else if (escalated(prev, next)) {
      fresh.push(next)
    } else if (JSON.stringify(prev) !== JSON.stringify(next)) {
      updated.set(next.id, next)
    }
  }
  fresh.sort(newestFirst)
  return { fresh, added, updated }
}

const newestFirst = (a: FeedItem, b: FeedItem) => (a.last_event_at < b.last_event_at ? 1 : -1)

/** Apply a diff: new rows on top, late ones where their time puts them, the rest in place with
 * their updates. */
export function apply(current: FeedItem[], d: Pick<Diff, "fresh" | "updated">): FeedItem[] {
  const newest = cursorOf(current)
  const shown = new Set(current.map((i) => i.id))
  const moving = new Set(d.fresh.map((i) => i.id))
  const late = (i: FeedItem) => !shown.has(i.id) && newest !== undefined && i.last_event_at <= newest
  const rows = current.filter((i) => !moving.has(i.id)).map((i) => d.updated.get(i.id) ?? i)
  for (const row of d.fresh.filter(late)) {
    // After the last row that is as new: an escalated row at the top can be older than those under it.
    rows.splice(rows.findLastIndex((i) => i.last_event_at >= row.last_event_at) + 1, 0, row)
  }
  return [...d.fresh.filter((i) => !late(i)).sort(newestFirst), ...rows]
}
