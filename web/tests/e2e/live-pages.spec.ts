// The pages beside the wire keep themselves up to date, and the red strip speaks of a critical story
// that arrives hours after its own time. The API's own answers, changed on the way.
//   npm run test:e2e                              (http://localhost:3000)
import { expect, test, type Page, type Route } from "@playwright/test"

const MINUTE = 60_000
type Json = Record<string, unknown>

/** Answers `path` with the API's own answer put through `change`, or not at all while it returns null. */
async function changed<T>(page: Page, path: string, change: (body: T, url: URL) => T | null) {
  await page.route((url) => url.pathname === path && url.port !== "3000", async (route: Route) => {
    const res = await route.fetch()
    const body = change((await res.json()) as T, new URL(route.request().url()))
    if (body === null) return route.abort()
    await route.fulfill({ response: res, json: body })
  })
}

test("the CVE list takes in a new CVE by itself, keeps its filter and its open row, and outlives a failed read", async ({ page }) => {
  await page.clock.install()
  let mode: "as is" | "new" | "down" = "as is"
  let reads = 0
  await changed<Json[]>(page, "/cves", (rows, url) => {
    reads++
    if (mode === "down") return null
    if (mode === "as is" || url.searchParams.get("offset") !== "0") return rows
    return [{ ...rows[0], id: "CVE-2026-999001", cvss: 10, severity: "critical", kev: true, description: "Made up for a test." }, ...rows]
  })
  await page.goto("/cves?sev=critical", { waitUntil: "networkidle" })
  await expect(page.locator("tbody time:visible").first()).toBeVisible()
  const row = page.locator("tbody tr").filter({ has: page.locator('a[href="/cve/CVE-2026-999001"]') })
  const open = page.locator("tbody tr").first()
  await open.click({ position: { x: 6, y: 20 } })
  await expect(open.locator("span.sr-only", { hasText: "Expanded." }).first()).toBeAttached()
  await expect(row).toHaveCount(0)

  mode = "new"
  await page.clock.fastForward(3 * MINUTE + 1000)
  await expect(row).toHaveCount(1)
  await expect(page.getByRole("button", { name: "Critical", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(page.locator("tbody span.sr-only", { hasText: "Expanded." }).first()).toBeAttached()

  mode = "down"
  const before = reads
  await page.clock.fastForward(3 * MINUTE + 1000)
  await expect.poll(() => reads).toBeGreaterThan(before)
  await page.waitForTimeout(300)
  await expect(row).toHaveCount(1)
})

test("the vendor list and a vendor's page count again by themselves", async ({ page }) => {
  await page.clock.install()
  let more = 0
  await changed<Json[]>(page, "/vendors", (all) => all.map((v) => (v.slug === "microsoft" ? { ...v, items_7d: Number(v.items_7d) + more } : v)))
  await changed<{ items: Json[]; total: number }>(page, "/feed", (f, url) =>
    more && url.searchParams.get("vendor") === "microsoft"
      ? { total: f.total + 1, items: [{ ...f.items[0], id: 999_002, headline: "A new Microsoft story (made up for a test)" }, ...f.items] }
      : f,
  )
  await page.goto("/vendors", { waitUntil: "networkidle" })
  const count = page.locator('main a[href^="/vendor/microsoft"] span.font-mono:not([aria-hidden])')
  const was = Number(await count.textContent())
  more = 7
  await page.clock.fastForward(3 * MINUTE + 1000)
  await expect(count).toHaveText(String(was + 7))

  more = 0
  await page.goto("/vendor/microsoft", { waitUntil: "networkidle" })
  const story = page.getByText("A new Microsoft story (made up for a test)")
  await expect(story).toHaveCount(0)
  more = 1
  await page.clock.fastForward(3 * MINUTE + 1000)
  await expect(story.first()).toBeVisible()
})

/** The wire at the top, with a critical story dated `hours` ago coming in on the next poll. */
async function late(page: Page, hours: number) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 700 })
  await page.clock.install()
  let story: Json | null = null
  await changed<{ items: Json[]; total: number }>(page, "/feed", (f, url) => {
    if (url.searchParams.has("since")) return { items: story ? [story] : [], total: story ? 1 : 0 }
    return story ? { ...f, items: [...f.items, story] } : f
  })
  await page.goto("/wire", { waitUntil: "networkidle" })
  const shown = page.locator("article")
  await expect(shown.first()).toBeVisible()
  const at = new Date(Date.now() - hours * 60 * MINUTE).toISOString()
  story = {
    id: 999_003, headline: "A late critical (made up for a test)", primary_url: "https://news.example/late", vendor: null,
    category: "vulnerability", cve_id: null, cvss: 9.8, severity: "critical", kev: true, kev_due_date: null, exploited: false,
    patch_status: "unverified", stale: false, epss: null, sources: [{ name: "CISA", url: "https://news.example/late", published_at: at }],
    last_event_at: at, last_event_kind: "published", expandable: true, summary: null, poc: false,
  }
  await page.clock.fastForward(MINUTE + 1000)
  await expect(page.locator("#row-999003")).toHaveCount(1)
  return page.getByRole("button", { name: "New critical: A late critical (made up for a test)" })
}

test("a critical story dated 20 hours ago raises the red strip at the top of the page, until its row is in view", async ({ page }) => {
  const strip = await late(page, 20)
  await expect(page.locator("#row-999003")).not.toBeInViewport()
  await expect(strip).toBeVisible()
  await page.screenshot({ path: "shots/strip.png" })
  // Still there a few minutes later: nobody has seen the story.
  await page.clock.fastForward(4 * MINUTE)
  await expect(strip).toBeVisible()
  await strip.click()
  await expect(page.locator("#row-999003")).toBeInViewport()
  await expect(strip).toHaveCount(0)
})

test("scrolling to the late story takes the strip down", async ({ page }) => {
  const strip = await late(page, 20)
  await expect(strip).toBeVisible()
  await page.locator("#row-999003").scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 200)
  await expect(strip).toHaveCount(0)
})

test("a critical story more than a day old does not raise it", async ({ page }) => {
  const strip = await late(page, 26)
  await page.waitForTimeout(500)
  await expect(strip).toHaveCount(0)
})
