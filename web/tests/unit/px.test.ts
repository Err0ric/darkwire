// public/px-dark.png, the Darkwire Brief email's tiled background, is exactly one opaque #0b0b0c
// pixel. Run: npm test.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { inflateSync } from "node:zlib"

test("px-dark.png is a 1x1 #0b0b0c PNG", () => {
  const png = readFileSync(new URL("../../public/px-dark.png", import.meta.url))
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a")
  // IHDR is always the first chunk: width, height, bit depth, color type (2 = RGB, no alpha).
  assert.equal(png.subarray(12, 16).toString("latin1"), "IHDR")
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]], [1, 1, 8, 2])
  let data = Buffer.alloc(0)
  for (let at = 8; at < png.length; ) {
    const size = png.readUInt32BE(at)
    if (png.subarray(at + 4, at + 8).toString("latin1") === "IDAT") data = Buffer.concat([data, png.subarray(at + 8, at + 8 + size)])
    at += 12 + size
  }
  // One scanline: the filter byte, then R, G, B.
  assert.equal(inflateSync(data).toString("hex"), "000b0b0c")
})
