// The wire's filters: the counts of the strip show one thing at a time, a vendor and a severity never
// stack, and there is always a way back: the same count again, All, the WIRE tab, Clear, or Back.
//   npm run test:e2e                              (http://localhost:3000)
import { expect, test, type Page } from "@playwright/test"

const SIZES = [
  [2536, 1277],
  [1440, 900],
  [390, 844],
] as const

async function open(page: Page, query = "", width = 1440, height = 900) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width, height })
  await page.goto(`/wire${query}`, { waitUntil: "networkidle" })
  await expect(page.locator('[aria-label="Vendor"]')).toHaveCount(1)
}
const counts = (page: Page, title: "Trending" | "Severity") => page.getByRole("region", { name: new RegExp(`^${title}`) }).getByRole("button")
const strip = (page: Page) => page.getByRole("region", { name: /^(Trending|Severity)/ })
const lit = (page: Page) => strip(page).locator('button[aria-pressed="true"]')
const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Categories" }).getByRole("button", { name, exact: true })
const search = (page: Page) => new URL(page.url()).search

/** Nothing narrows the feed, and nothing says it does. */
async function everything(page: Page) {
  await expect(page).toHaveURL(/\/wire$/)
  await expect(lit(page)).toHaveCount(0)
  await expect(tab(page, "All")).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("combobox", { name: "Vendor" })).toHaveText("All vendors")
  await expect(page.getByRole("searchbox")).toHaveValue("")
  await expect(page.locator("article")).toHaveCount(50)
  await expect(page.getByRole("button", { name: /^(Clear|Show everything)$/ })).toHaveCount(0)
}

for (const [width, height] of SIZES) {
  test(`each count of the strip replaces the one before, at ${width}x${height}`, async ({ page }) => {
    await open(page, "", width, height)
    // One row, then the other, and back, so every step but the first has something to replace.
    const all = [...(await counts(page, "Trending").all()), ...(await counts(page, "Severity").all())]
    const mixed = all.flatMap((one, i) => [one, all[all.length - 1 - i]]).filter((one, i, a) => one !== a[i - 1])
    for (const one of mixed) {
      const [answer] = await Promise.all([page.waitForResponse((r) => /\/feed\?.*(vendor|severity)=/.test(r.url()) && !r.url().includes("since=")), one.click()])
      const { items, total } = (await answer.json()) as { items: unknown[]; total: number }
      await expect(one).toHaveAttribute("aria-pressed", "true")
      await expect(lit(page)).toHaveCount(1)
      expect([...new URLSearchParams(search(page)).keys()]).toHaveLength(1)
      // The number beside it is what the feed shows, so it is never empty.
      expect(total).toBeGreaterThanOrEqual(Number(/\d+$/.exec((await one.innerText()).trim())![0]))
      await expect(page.locator("article")).toHaveCount(items.length)
      await expect(tab(page, "All")).toHaveAttribute("aria-pressed", "false")
    }
    await lit(page).click()
    await everything(page)
  })
}

test("a count of the strip starts afresh from a tab, the menu and a search", async ({ page }) => {
  await open(page)
  await tab(page, "Ransomware").click()
  await page.getByRole("searchbox").fill("a")
  await expect(page).toHaveURL(/tab=ransomware.*q=a/)
  await counts(page, "Severity").first().click()
  await expect(page).toHaveURL(/\/wire\?severity=critical$/)
  await expect(page.getByRole("searchbox")).toHaveValue("")
  // A search still being typed does not come back after it.
  await page.getByRole("searchbox").pressSequentially("zz")
  await counts(page, "Trending").first().click()
  await page.waitForTimeout(500)
  expect([...new URLSearchParams(search(page)).keys()]).toEqual(["vendor"])
  await expect(lit(page)).toHaveCount(1)
})

test("the tab, the vendor menu and the search narrow together, and a vendor replaces a severity", async ({ page }) => {
  await open(page, "?severity=critical")
  await page.getByRole("combobox", { name: "Vendor" }).click()
  await page.getByRole("option", { name: "Microsoft", exact: true }).click()
  await expect(page).toHaveURL(/\/wire\?vendor=microsoft$/)
  await expect(lit(page)).toHaveCount(1)
  await tab(page, "Vulnerabilities").click()
  await page.getByRole("searchbox").pressSequentially("update")
  await expect(page).toHaveURL(/q=update/)
  const params = new URLSearchParams(search(page))
  expect([params.get("vendor"), params.get("tab"), params.get("q")]).toEqual(["microsoft", "vulnerabilities", "update"])
  await tab(page, "All").click()
  await everything(page)
})

test("the WIRE tab, All and Clear each show everything again", async ({ page }) => {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await open(page, "", width, height)
    for (const back of [
      page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "WIRE" }).first(),
      tab(page, "All"),
      page.getByRole("button", { name: "Clear", exact: true }),
    ]) {
      await counts(page, "Trending").nth(1).click()
      await expect(lit(page)).toHaveCount(1)
      await expect(page.locator("article").first()).toBeVisible()
      // In plain sight without scrolling, not only in the page.
      const box = (await back.boundingBox())!
      expect(await back.evaluate((e, [x, y]) => e.contains(document.elementFromPoint(x, y)), [box.x + box.width / 2, box.y + box.height / 2])).toBe(true)
      await back.click()
      await everything(page)
    }
  }
})

test("Back undoes one filter at a time, Forward brings it back", async ({ page }) => {
  await open(page)
  await counts(page, "Trending").nth(0).click()
  const first = search(page)
  await counts(page, "Severity").nth(0).click()
  await expect(page).toHaveURL(/severity=critical/)
  await page.getByRole("searchbox").pressSequentially("flaw", { delay: 300 })
  await expect(page).toHaveURL(/q=flaw/)
  await page.goBack()
  await expect(page).toHaveURL(/\?severity=critical$/)
  await expect(page.getByRole("searchbox")).toHaveValue("")
  await page.goBack()
  await expect.poll(() => search(page)).toBe(first)
  await expect(counts(page, "Trending").nth(0)).toHaveAttribute("aria-pressed", "true")
  await expect(lit(page)).toHaveCount(1)
  await page.goBack()
  await everything(page)
  await page.goForward()
  await expect(counts(page, "Trending").nth(0)).toHaveAttribute("aria-pressed", "true")
  await expect.poll(() => page.locator("article").count()).toBeLessThan(50)
})

test("Back from another page finds the filter as it was left", async ({ page }) => {
  await open(page)
  await counts(page, "Trending").nth(0).click()
  await expect.poll(() => page.locator("article").count()).toBeLessThan(50)
  const n = await page.locator("article").count()
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "CVEs" }).first().click()
  await expect(page).toHaveURL(/\/cves/)
  await page.goBack()
  await expect(page).toHaveURL(/vendor=/)
  await expect(counts(page, "Trending").nth(0)).toHaveAttribute("aria-pressed", "true")
  await expect(page.locator("article")).toHaveCount(n)
})

test("an empty feed names its filters and shows everything in one click", async ({ page }) => {
  // An address from before a vendor and a severity stopped stacking.
  await open(page, "?vendor=google&severity=low")
  const empty = page.getByText("Nothing for Google + Low in the last 7 days.")
  await expect(empty).toBeVisible()
  await page.getByRole("button", { name: "Show everything" }).click()
  await everything(page)
  await page.getByRole("searchbox").fill("no such story")
  await expect(page.getByText("Nothing for “no such story” in the last 14 days.")).toBeVisible()
  await page.reload()
  // The page's streamed copy goes away just after load.
  await expect(page.locator('[aria-label="Vendor"]')).toHaveCount(1)
  await expect(page.getByText("Nothing for “no such story” in the last 14 days.")).toBeVisible()
})

test("Elsewhere is not narrowed: it drops the filters, and a search or a vendor leaves it", async ({ page }) => {
  await open(page, "?vendor=google")
  await tab(page, "Elsewhere").click()
  await expect(page).toHaveURL(/\/wire\?tab=elsewhere$/)
  await expect(lit(page)).toHaveCount(0)
  await page.getByRole("searchbox").fill("update")
  await expect(page).toHaveURL(/\/wire\?q=update$/)
  await expect(page.locator("article").first()).toBeVisible()
})

test("a filter picked further down shows its list from the top", async ({ page }) => {
  await open(page)
  await page.mouse.move(400, 500)
  await page.mouse.wheel(0, 2500)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(2000)
  await tab(page, "Vulnerabilities").click()
  await expect(page).toHaveURL(/tab=vulnerabilities/)
  await expect(page.locator("article").first()).toBeInViewport({ ratio: 1 })
})

test("left alone, a filter goes by itself and leaves no step for Back", async ({ page }) => {
  await page.clock.install()
  await open(page)
  const steps = await page.evaluate(() => history.length)
  await counts(page, "Severity").first().click()
  await expect(lit(page)).toHaveCount(1)
  await page.clock.runFor(4 * 60_000)
  await expect(lit(page)).toHaveCount(1)
  await page.clock.runFor(70_000)
  await everything(page)
  expect(await page.evaluate(() => history.length)).toBe(steps + 1)
})
