// The CVE list: a plain click anywhere on any row, its CVE ID included, opens the row in place, and
// again closes it. The ID stays a real link to the CVE's page for a new tab, the keyboard and search.
//   npm run test:e2e                              (http://localhost:3000)
import { expect, test, type Page } from "@playwright/test"

const LIST = /\/cves(\?.*)?$/

async function open(page: Page, width: number, height: number, query = "") {
  await page.setViewportSize({ width, height })
  await page.goto(`/cves${query}`)
  // The dates are written by the browser: once one shows, the rows answer clicks. Just after load a
  // hidden streamed copy of the table can still be in the document.
  await expect(page.locator("tbody time:visible").first()).toBeVisible()
  await expect(page.locator("table")).toHaveCount(1)
}

/** Clicks the row of `id` at a point of one of its parts, and expects it to open there, then close. */
async function opensInPlace(page: Page, id: string, spot: string) {
  const row = page.locator("tbody tr").filter({ has: page.locator(`a[href="/cve/${id}"]`) })
  await row.scrollIntoViewIfNeeded()
  const link = row.locator(`a[href="/cve/${id}"]:visible`)
  const at = async () => {
    const r = (await row.boundingBox())!
    const l = (await link.boundingBox())!
    const y = l.y + l.height / 2
    if (spot === "the CVE ID") return [l.x + l.width / 2, y]
    if (spot === "the space right of the CVE ID") return [l.x + l.width + (r.x + r.width - l.x - l.width) * 0.3, y]
    if (spot === "the line under the CVE ID") return [l.x + 60, l.y + l.height + 9]
    return spot === "its left edge" ? [r.x + 6, r.y + r.height / 2] : [r.x + r.width - 6, r.y + r.height / 2]
  }
  for (const state of ["Expanded.", "Collapsed."]) {
    const [x, y] = await at()
    await page.mouse.click(x, y)
    await expect(row.locator("span.sr-only", { hasText: state }).first(), `${id}, ${spot}`).toBeAttached()
    expect(page.url(), `${id}, ${spot}`).toMatch(LIST)
  }
}

const ids = (page: Page) =>
  page.locator('tbody a[href^="/cve/"]:visible').evaluateAll((els) => els.map((e) => e.getAttribute("href")!.slice(5)))
const SPOTS = ["the CVE ID", "the space right of the CVE ID", "the line under the CVE ID", "its left edge", "its right edge"]

for (const [width, height] of [[2536, 1277], [1440, 900], [390, 844]]) {
  test(`a click anywhere on a row opens it in place, at ${width}x${height}`, async ({ page }) => {
    test.setTimeout(90_000)
    await open(page, width, height)
    const all = await ids(page)
    // The first rows as loaded, one further down and the last after scrolling to it.
    for (const id of [all[0], all[1], all[Math.floor(all.length / 2)], all.at(-1)!]) for (const spot of SPOTS) await opensInPlace(page, id, spot)
  })
}

test("rows still open in place after a filter, a search and a sort", async ({ page }) => {
  test.setTimeout(90_000)
  await open(page, 1440, 900)
  const first = async () => {
    for (const spot of SPOTS.slice(0, 3)) await opensInPlace(page, (await ids(page))[0], spot)
  }
  await page.getByRole("button", { name: "Critical", exact: true }).click()
  await first()
  await page.getByRole("button", { name: "Published" }).click()
  await first()
  await page.getByRole("searchbox").fill((await ids(page))[1])
  await expect(page.locator("tbody tr")).toHaveCount(1)
  await first()
})

test("the CVE ID is a link: Ctrl and middle click open its page in a new tab, Enter opens it here", async ({ page, context }) => {
  test.setTimeout(60_000)
  await page.addInitScript(() => {
    for (const type of ["click", "auxclick"]) addEventListener(type, (e) => setTimeout(() => (document.documentElement.dataset.left = String(!e.defaultPrevented))), true)
  })
  await open(page, 1440, 900)
  const link = page.locator('tbody a[href^="/cve/"]:visible').first()
  const href = (await link.getAttribute("href"))!
  for (const click of [{ modifiers: ["ControlOrMeta" as const] }, { button: "middle" as const }]) {
    // Headless Chromium opens no tab for about 1 such click in 11, on any version of this page:
    // click again then. What the page does with each click is checked every time.
    await expect(async () => {
      const opened = context.waitForEvent("page", { timeout: 3000 })
      const [tab] = await Promise.all([opened, link.click(click)])
      await tab.waitForURL(new RegExp(`${href}$`), { waitUntil: "commit" })
      await tab.close()
    }).toPass({ timeout: 20_000 })
    await expect(page.locator("html")).toHaveAttribute("data-left", "true")
    expect(page.url()).toMatch(LIST)
    await expect(page.getByText("Expanded.")).toHaveCount(0)
  }
  await link.focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(new RegExp(`${href}$`))
})

test("the list's HTML links every CVE to its page", async ({ request }) => {
  const html = await (await request.get("/cves")).text()
  expect(new Set(html.match(/href="\/cve\/CVE-\d{4}-\d+"/g)).size).toBeGreaterThan(5)
})
