// Unit tests for lib/cvss.ts: the chips for 3.x and 4.0 vectors, and plainVector: the plain-English line is built from the NVD vector in
// code, never by a model. Run: npm test.
import assert from "node:assert/strict"
import { test } from "node:test"

import { IMPACT_METRICS, parseVector, plainVector } from "../../lib/cvss.ts"

test("remote, no auth, no user interaction", () => {
  assert.equal(plainVector("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"), "Remote, no auth, no user interaction")
})

test("high complexity, privileges and user interaction are named", () => {
  assert.equal(
    plainVector("CVSS:3.1/AV:L/AC:H/PR:H/UI:R/S:U/C:H/I:N/A:N"),
    "Local access, hard to exploit, admin account, needs user interaction",
  )
  assert.equal(plainVector("CVSS:3.1/AV:A/AC:L/PR:L/UI:N/S:C/C:L/I:L/A:N"), "Adjacent network, low-privilege account, no user interaction")
})

test("no vector, no line", () => {
  assert.equal(plainVector(null), null)
  assert.equal(plainVector("CVSS:3.1/AC:L"), null)
})

const V4 = "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:L/VI:H/VA:N/SC:N/SI:H/SA:N"

test("a 4.0 vector gives its own 11 chips, and a 3.1 vector its 8", () => {
  const chips = parseVector(V4)
  assert.deepEqual(chips.map((c) => `${c.metric}:${c.value}`), V4.split("/").slice(1))
  assert.ok(chips.every((c) => c.label), "every value has a word")
  assert.deepEqual(chips.filter((c) => c.value === "H" && IMPACT_METRICS.has(c.metric)).map((c) => c.metric), ["VI", "SI"])
  assert.equal(parseVector("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H").filter((c) => c.value).length, 8)
  assert.ok(parseVector(null).every((c) => c.value === null))
})

test("the plain line reads a 4.0 vector", () => {
  assert.equal(plainVector(V4), "Remote, no auth, no user interaction")
  assert.equal(
    plainVector("CVSS:4.0/AV:L/AC:L/AT:P/PR:L/UI:P/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N"),
    "Local access, only in some setups, low-privilege account, needs user interaction",
  )
})
