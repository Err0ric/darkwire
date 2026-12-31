// Unit tests for what a poll does to the rows on screen (lib/live.ts). Run: npm test (node --test, no browser).
import assert from "node:assert/strict"
import { test } from "node:test"

import type { FeedItem } from "../../lib/api.ts"
import { apply, cursorOf, diff } from "../../lib/live.ts"

const row = (id: number, time: string, over: Partial<FeedItem> = {}) =>
  ({ id, last_event_at: `2026-12-30T${time}Z`, severity: null, kev: false, exploited: false, ...over }) as FeedItem
const ids = (rows: FeedItem[]) => rows.map((i) => i.id)
const poll = (screen: FeedItem[], incoming: FeedItem[], whole = false) => {
  const d = diff(screen, incoming, whole)
  return { ...d, rows: apply(screen, d) }
}

test("a story newer than everything on screen goes to the top", () => {
  const { rows, fresh, added } = poll([row(2, "15:00:00"), row(1, "14:00:00")], [row(3, "16:00:00")])
  assert.deepEqual(ids(rows), [3, 2, 1])
  assert.deepEqual([ids(fresh), added], [[3], 1])
})

// Dec 30 2026: CISA's alert, dated 12:00, was read at 19:41, when a story of 18:30 was already on
// screen. The page dropped it, and only a reload showed it.
test("a story dated before the newest on screen goes in where its time puts it", () => {
  const screen = [row(4722, "18:30:00"), row(4718, "16:31:42"), row(4709, "12:51:52"), row(4708, "11:42:48")]
  const { rows, fresh, added } = poll(screen, [row(4723, "12:00:00", { severity: "critical", kev: true })])
  assert.deepEqual(ids(rows), [4722, 4718, 4709, 4723, 4708])
  assert.deepEqual([ids(fresh), added], [[4723], 1])
  // It is on screen now, so the same answer a minute later changes nothing.
  assert.deepEqual(diff(rows, [row(4723, "12:00:00", { severity: "critical", kev: true })]).fresh, [])
})

test("a day of polls leaves the same rows, in the same order, as a reload", () => {
  // [when it was read, its own time]: in the order the feeds gave them.
  const day = ["05:18", "07:23", "07:57", "09:06", "09:16", "11:42", "12:51", "00:00", "13:15", "14:00", "15:18", "15:07", "16:31", "18:30", "12:00", "19:55", "20:52", "21:00", "22:00", "22:47"]
  let screen = [row(1, "02:38:42"), row(2, "02:00:00")].concat(row(0, "00:00:00", { last_event_at: "2026-12-29T23:17:21Z" }))
  const board = [...screen]
  day.forEach((time, n) => {
    const story = row(100 + n, `${time}:00`)
    board.push(story)
    screen = poll(screen, [story]).rows
  })
  board.sort((a, b) => (a.last_event_at < b.last_event_at ? 1 : -1))
  assert.deepEqual(ids(screen), ids(board))
})

test("a row older than everything on screen is left to Show more, unless the screen has every row", () => {
  const screen = [row(2, "15:00:00"), row(1, "14:00:00")]
  const old = row(9, "13:00:00")
  assert.deepEqual([ids(poll(screen, [old]).rows), poll(screen, [old]).added], [[2, 1], 0])
  assert.deepEqual([ids(poll(screen, [old], true).rows), poll(screen, [old], true).added], [[2, 1, 9], 1])
  assert.deepEqual(ids(poll([], [old]).rows), [9])
})

test("an escalated row goes to the top, and a late story still finds its place under it", () => {
  const screen = [row(3, "15:00:00"), row(2, "14:00:00"), row(1, "10:00:00")]
  const up = poll(screen, [row(1, "10:00:00", { severity: "critical" })])
  assert.deepEqual([ids(up.rows), ids(up.fresh), up.added], [[1, 3, 2], [1], 0])
  assert.deepEqual(ids(poll(up.rows, [row(4, "14:30:00")]).rows), [1, 3, 4, 2])
  assert.equal(cursorOf(up.rows), "2026-12-30T15:00:00Z")
})

test("a change that is not news stays in place", () => {
  const screen = [row(2, "15:00:00"), row(1, "14:00:00")]
  const { rows, fresh } = poll(screen, [row(1, "14:00:00", { summary: "Now it has one." })])
  assert.deepEqual([ids(rows), rows[1].summary, fresh], [[2, 1], "Now it has one.", []])
})
