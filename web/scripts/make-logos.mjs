// Vendor logos as small PNGs for the API's GET /logo/{vendor} (api/app/routers/logo.py), which
// HTML email uses because mail clients do not render SVG.
//
//     npm run logos        (from /web; uses sharp, which Next.js already installs)
//
// Reads public/vendors/{slug}.svg, the same monochrome marks the site shows, and writes
// ../api/app/logos/{slug}.png (32x32) and {slug}@2x.png (64x64) in the site's --muted gray on a
// transparent background, plus _shield.png / _shield@2x.png, the Lucide shield the API returns for
// a vendor with no logo. Re-run after adding or changing a file in public/vendors and commit the
// result; api/tests/test_logo.py fails when the two folders disagree.
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

import sharp from "sharp"

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const SRC = path.join(ROOT, "public", "vendors")
const OUT = path.join(ROOT, "..", "api", "app", "logos")
const COLOR = "#8b8b8b" // --muted: readable on a dark and on a white email background
const SIZES = [
  ["", 32],
  ["@2x", 64],
]
// Lucide "shield" (ISC license), the fallback mark.
const SHIELD = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${COLOR}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></svg>`

async function render(svg, name) {
  for (const [suffix, size] of SIZES) {
    // 2px of padding so a mark that touches its viewBox does not touch the next thing in the email.
    const inner = size - 4 * (size / 32)
    const png = await sharp(Buffer.from(svg), { density: 72 * (size / 24) * 4 })
      .resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .extend({ top: (size - inner) / 2, bottom: (size - inner) / 2, left: (size - inner) / 2, right: (size - inner) / 2, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9, palette: true })
      .toBuffer()
    await writeFile(path.join(OUT, `${name}${suffix}.png`), png)
  }
}

await rm(OUT, { recursive: true, force: true })
await mkdir(OUT, { recursive: true })
const files = (await readdir(SRC)).filter((f) => f.endsWith(".svg")).sort()
for (const file of files) {
  const svg = (await readFile(path.join(SRC, file), "utf8")).replace("<svg ", `<svg fill="${COLOR}" `)
  await render(svg, file.slice(0, -4))
}
await render(SHIELD, "_shield")
console.log(`${files.length} logos + shield -> ${path.relative(ROOT, OUT)}`)
