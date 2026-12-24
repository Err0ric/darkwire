// The wire opens on the board: one full screen, nothing cut off at any size, and a page left
// scrolled down and filtered goes back to it after five minutes (lib/idle.ts).
//   npm run test:e2e                              (http://localhost:3000)
import { expect, test, type Page } from "@playwright/test"

const SIZES = [
  [1920, 1080],
  [2560, 1440],
  [3440, 1440],
  [1440, 900],
  [1280, 720],
  [1080, 1920],
  [390, 844],
] as const

const board = (page: Page) => page.getByRole("region", { name: "Board" })

for (const [width, height] of SIZES) {
  test(`the board fits a ${width}x${height} window`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto("/wire", { waitUntil: "networkidle" })
    await expect(page.locator("h1")).toHaveCount(1)
    const box = (await board(page).boundingBox())!
    expect(box.width).toBeLessThanOrEqual(width)
    // Phones read on into the feed; everything else gets exactly one screen (720p may grow a little).
    if (width >= 760) {
      expect(box.height).toBeGreaterThanOrEqual(height - 1)
      expect(box.height).toBeLessThanOrEqual(Math.max(height + 1, 760))
    }
    // Nothing scrolls sideways, and no text of the board runs into its neighbor or out of its box.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    const cut = await board(page).evaluate((el) =>
      [...el.querySelectorAll<HTMLElement>("h2, b, strong, time, nav a")]
        .filter((e) => e.offsetParent && !e.closest("[inert]") && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline")
        .map((e) => e.textContent),
    )
    expect(cut).toEqual([])
    // The names over the trace stay clear of the line of text above it.
    const over = await board(page).evaluate((el) => {
      const line = document.createRange()
      line.selectNodeContents(el.querySelector('[aria-label="Last 24 hours"] > p')!)
      const text = line.getBoundingClientRect()
      return [...el.querySelectorAll("svg[role=img] text")]
        .filter((t) => {
          const r = t.getBoundingClientRect()
          return r.top + r.height * 0.2 < text.bottom - 2 && r.left < text.right && r.right > text.left
        })
        .map((t) => t.textContent)
    })
    expect(over).toEqual([])
  })
}

test("the menu reaches each part of the page and leaves the address alone", async ({ page }) => {
  await page.goto("/wire", { waitUntil: "networkidle" })
  for (const [link, heading] of [
    ["CVEs", "Newly exploited CVEs"],
    ["Trending", "Trending this week"],
    ["Services", "Services"],
  ]) {
    await page.evaluate(() => window.scrollTo(0, 0))
    await board(page).getByRole("navigation").getByRole("link", { name: link, exact: true }).click()
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeInViewport()
    expect(new URL(page.url()).hash).toBe("")
  }
})

test("a link that narrows the feed opens at the stories", async ({ page }) => {
  await page.goto("/wire?severity=critical", { waitUntil: "networkidle" })
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(600)
})

test("left alone for five minutes, the page goes back to the board", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.clock.install()
  await page.goto("/wire", { waitUntil: "networkidle" })
  await page.getByRole("button", { name: "KEV", exact: true }).click()
  await page.locator('article button[aria-expanded="false"]').first().click()
  await page.evaluate(() => window.scrollTo(0, 2000))
  await page.clock.runFor(4 * 60_000)
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(600)
  await page.clock.runFor(70_000)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await expect(page.locator('article button[aria-expanded="true"]')).toHaveCount(0)
  expect(new URL(page.url()).search).toBe("")
})

test("a new critical shows on the board, and as a red strip while reading further down", async ({ page }) => {
  await page.goto("/wire?preview=unseen", { waitUntil: "networkidle" })
  await page.evaluate(() => window.scrollTo(0, 2000))
  const strip = page.getByRole("button", { name: /^New critical: Preview/ })
  await expect(strip).toBeVisible({ timeout: 15_000 })
  await strip.click()
  await expect(board(page).getByRole("listitem").filter({ hasText: "Preview: a Critical KEV row" }).first()).toBeInViewport()
  await expect(strip).toHaveCount(0)
})
