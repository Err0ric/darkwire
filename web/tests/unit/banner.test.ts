// The email banner at the fixed path /brief-banner.gif is the current link-preview GIF, byte for
// byte: scripts/make-og.py writes both, and this fails if one was changed without the other.
// Run: npm test.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const og = JSON.parse(readFileSync(new URL("../../lib/og-images.json", import.meta.url), "utf8")) as { gif: string }
const read = (name: string) => readFileSync(new URL(`../../public${name}`, import.meta.url))

test("brief-banner.gif is the current og GIF", () => {
  const banner = read("/brief-banner.gif")
  assert.equal(banner.subarray(0, 6).toString("latin1"), "GIF89a")
  assert.ok(banner.equals(read(og.gif)), `public/brief-banner.gif differs from public${og.gif}: run npm run og`)
})
