// Live updates on the wire: what a poll brings shows by itself, where a reload would put it, and a
// page that was away or cut off catches up. The polls are answered here, from the board's own rows;
// the page's clock is moved on, so no test waits a minute.
//   npm run test:e2e                              (http://localhost:3000)
import { expect, test, type Page } from "@playwright/test"

type Row = { id: number; headline: string; last_event_at: string } & Record<string, unknown>
const MINUTE = 60_000
const isPoll = (url: URL) => url.pathname === "/feed" && url.searchParams.has("since")

/** The wire, open, with its polls answered by `answer` (null: the API is out of reach). */
async function open(page: Page, answer: (url: URL) => Row[] | null) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.clock.install()
  const status = page.waitForRequest((r) => new URL(r.url()).pathname === "/status")
  await page.route(isPoll, async (route) => {
    const items = answer(new URL(route.request().url()))
    if (!items) return route.abort()
    await route.fulfill({ json: { items, total: items.length }, headers: { "access-control-allow-origin": "*" } })
  })
  await page.goto("/wire", { waitUntil: "networkidle" })
  const api = new URL((await status).url()).origin
  const rows = ((await (await page.request.get(`${api}/feed?limit=50`)).json()) as { items: Row[] }).items
  await expect(page.locator("article").first()).toHaveAttribute("id", `row-${rows[0].id}`)
  return rows
}
const order = (page: Page) => page.locator("article").evaluateAll((els) => els.map((e) => Number(e.id.replace("row-", ""))))

/** A story read just now, dated between two rows on screen; `below` is the row it goes above. */
function late(rows: Row[]) {
  const n = rows.findIndex((r, i) => i > 3 && Date.parse(rows[i - 1].last_event_at) - Date.parse(r.last_event_at) > 2 * MINUTE)
  const at = new Date(Date.parse(rows[n].last_event_at) + MINUTE).toISOString()
  return { above: rows[n - 1].id, below: rows[n].id, story: { ...rows[n], id: 999_001, headline: "A late story (made up for a test)", last_event_at: at } }
}

test("a story its outlet dated hours ago shows by itself, where its time puts it", async ({ page }) => {
  let story: Row | null = null
  const rows = await open(page, () => (story ? [story] : []))
  const it = late(rows)
  story = it.story
  await page.clock.fastForward(MINUTE + 1000)
  const row = page.locator("#row-999001")
  await expect(row).toBeVisible()
  await expect(row.locator("span.bg-critical.rounded-full")).toHaveCount(1)
  const ids = await order(page)
  expect(ids.slice(ids.indexOf(999_001) - 1, ids.indexOf(999_001) + 2)).toEqual([it.above, 999_001, it.below])
  // The same answer a minute later adds nothing.
  await page.clock.fastForward(MINUTE + 1000)
  await expect(row).toHaveCount(1)
  expect(await order(page)).toEqual(ids)
})

test("scrolled down, a late story waits behind the button, then goes in", async ({ page }) => {
  let story: Row | null = null
  const rows = await open(page, () => (story ? [story] : []))
  await page.evaluate(() => window.scrollTo(0, 900))
  story = late(rows).story
  await page.clock.fastForward(MINUTE + 1000)
  const button = page.getByRole("button", { name: "1 new ↑" })
  await expect(button).toBeVisible()
  await expect(page.locator("#row-999001")).toHaveCount(0)
  await button.click()
  await expect(page.locator("#row-999001")).toBeVisible()
})

test("what changed while the API was out of reach is asked for once it is back", async ({ page }) => {
  let down = false
  const asked: number[] = []
  await open(page, (url) => {
    asked.push(Date.parse(url.searchParams.get("changed_since")!))
    return down ? null : []
  })
  await page.clock.fastForward(MINUTE + 1000)
  await expect.poll(() => asked.length).toBe(1)
  await page.waitForTimeout(500)
  down = true
  const cut = await page.evaluate(() => Date.now())
  for (let n = 2; n <= 7; n++) {
    await page.clock.fastForward(MINUTE + 1000)
    await expect.poll(() => asked.length).toBe(n)
    await page.waitForTimeout(200)
  }
  down = false
  await page.clock.fastForward(MINUTE + 1000)
  await expect.poll(() => asked.length).toBe(8)
  expect(asked[7]).toBeLessThan(cut)
})

test("a page looked at again after its timers were held reads the feed at once", async ({ page }) => {
  let polls = 0
  await open(page, () => (polls++, []))
  await page.clock.setSystemTime(Date.now() + 20 * MINUTE)
  await page.waitForTimeout(500)
  expect(polls).toBe(0)
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
  await expect.poll(() => polls).toBe(1)
})
