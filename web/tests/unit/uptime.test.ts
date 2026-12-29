// Unit tests for lib/uptime.ts: what the /services strips say about uptime.
// Run: npm test (node --test, no browser).
import assert from "node:assert/strict"
import { test } from "node:test"

import type { ServiceState } from "../../lib/api.ts"
import { tally, uptimeWords } from "../../lib/uptime.ts"

const hours = (up: number, degraded = 0, major = 0, unknown = 0): ServiceState[] => [
  ...Array<ServiceState>(up).fill("operational"),
  ...Array<ServiceState>(degraded).fill("degraded"),
  ...Array<ServiceState>(major).fill("major"),
  ...Array<ServiceState>(unknown).fill("unknown"),
]

test("every hour is counted once", () => {
  assert.deepEqual(tally(hours(17, 3, 2, 2)), { up: 17, degraded: 3, major: 2, noData: 2 })
  assert.deepEqual(tally(hours(24)), { up: 24, degraded: 0, major: 0, noData: 0 })
})

test("an hour with no reading is never counted as up", () => {
  assert.equal(tally(hours(22, 0, 0, 2)).up, 22)
  assert.equal(tally(hours(0, 0, 0, 24)).up, 0)
})

test("the words name only the states that happened", () => {
  assert.equal(uptimeWords(hours(24)), "up 24 hours")
  assert.equal(uptimeWords(hours(23, 1)), "up 23 hours, degraded 1 hour")
  assert.equal(uptimeWords(hours(17, 3, 2, 2)), "up 17 hours, major outage 2 hours, degraded 3 hours, no data 2 hours")
})
