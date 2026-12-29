// The wire: header, strip and feed fit every window, the rail stands level with the first story and
// stays in view, and everything that looks clickable opens what it should: every row, every spike of
// the 24-hour line, every item of the rail. A page left scrolled and filtered goes back to the top.
//   npm run test:e2e                              (http://localhost:3000)
import { expect, test, type Page } from "@playwright/test"

const SIZES = [
  [2536, 1277],
  [1800, 1010],
  [1920, 1080],
  [2560, 1440],
  [3440, 1440],
  [1440, 900],
  [1280, 720],
  [1080, 1920],
  [820, 1180],
  [390, 844],
] as const
const CLICKED = [
  [2536, 1277],
  [1920, 1080],
  [1440, 900],
  [390, 844],
] as const

async function open(page: Page, width: number, height: number, query = "") {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width, height })
  await page.goto(`/wire${query}`, { waitUntil: "networkidle" })
  await expect(page.locator("[data-spike]").first()).toBeAttached()
}
const rail = (page: Page) => page.getByRole("complementary", { name: "Context" })

for (const [width, height] of SIZES) {
  test(`fits a ${width}x${height} window`, async ({ page }) => {
    await open(page, width, height)
    await expect(page.locator("h1")).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    const look = await page.evaluate(() => {
      const rect = (e: Element) => e.getBoundingClientRect()
      const rows = [...document.querySelectorAll("article")]
      const names = [...document.querySelectorAll("[data-trace] svg text")].map(rect)
      const title = document.createRange()
      title.selectNodeContents(document.getElementById("trace-title")!.parentElement!)
      return {
        first: rect(rows[0]).top,
        inside: rows.filter((r) => rect(r).bottom <= innerHeight).length,
        biggest: Math.max(...rows.map((r) => parseFloat(getComputedStyle(r.querySelector("p")!).fontSize))),
        rail: rect(document.querySelector("aside")!).top,
        // Names over the line stay clear of the words above it and of the drawing's sides.
        high: names.filter((r) => { const t = title.getBoundingClientRect(); return r.top + 2 < t.bottom - 2 && r.left < t.right && r.right > t.left }).length,
        out: names.filter((r) => r.right > innerWidth || r.left < 0).length,
        // The title with its count, and whether it runs into the line beside it.
        count: document.getElementById("trace-title")!.textContent,
        touch: (() => { const t = title.getBoundingClientRect(), d = rect(document.querySelector("[data-trace]")!); return t.left < d.right && t.bottom > d.top + 2 && t.top < d.bottom })(),
        // No single-line label of the strip or rail runs into its neighbor.
        cut: [...document.querySelectorAll<HTMLElement>("main h2, main section button span, header a, header p")]
          .filter((e) => e.offsetParent && !e.className.includes("max-md:tap") && getComputedStyle(e).overflow !== "hidden" && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline")
          .map((e) => e.textContent),
      }
    })
    console.log(`${width}x${height}`, JSON.stringify(look))
    expect(look.biggest).toBeLessThanOrEqual(18)
    expect(look).toMatchObject({ high: 0, out: 0, cut: [], touch: false })
    expect(look.count).toMatch(/^Last 24 hours \d+ stor(y|ies)$/)
    if (width > height && width >= 1024) {
      expect(Math.abs(look.rail - look.first)).toBeLessThanOrEqual(2)
      expect(look.inside).toBeGreaterThanOrEqual(height >= 1000 ? 12 : 3)
    }
  })
}

test("the rail stays in view as the feed scrolls, all of it when it fits and its end when it does not", async ({ page }) => {
  for (const [width, height] of [[2536, 1277], [1920, 1080], [1440, 900], [1280, 720]]) {
    await open(page, width, height)
    const before = (await rail(page).boundingBox())!
    await page.evaluate(() => window.scrollTo(0, 1200))
    await page.waitForTimeout(300)
    const after = (await rail(page).boundingBox())!
    console.log(`${width}x${height} rail`, before.y, after.y, after.height)
    expect(after.y + after.height).toBeLessThanOrEqual(height)
    expect(after.y + after.height).toBeGreaterThan(height * 0.5)
    const room = height - after.height - 24
    if (room > 150) expect(after.y).toBeGreaterThanOrEqual(120)
    // Nothing sticky covers its first line where it fits.
    if (room > 150) await expect(rail(page).getByRole("heading").first()).toBeInViewport()
  }
})

for (const [width, height] of CLICKED) {
  test(`every row opens on a click anywhere but its links, at ${width}x${height}`, async ({ page }) => {
    test.setTimeout(180_000)
    await open(page, width, height)
    const rows = page.locator("article")
    const n = await rows.count()
    let opened = 0
    for (let i = 0; i < n; i++) {
      const row = rows.nth(i)
      const chevron = row.locator("button[aria-expanded]")
      if (!(await chevron.count())) continue
      // The row's bottom left corner: under the mark, no link there.
      const head = row.locator('[role="group"]')
      await head.scrollIntoViewIfNeeded()
      const box = (await head.boundingBox())!
      await head.click({ position: { x: 5, y: box.height - 4 } })
      await expect(chevron).toHaveAttribute("aria-expanded", "true")
      const time = head.locator("time:visible").first()
      await time.click()
      await expect(chevron).toHaveAttribute("aria-expanded", "false")
      opened++
    }
    console.log(`${width}x${height} rows`, opened, "of", n)
    expect(opened).toBeGreaterThan(n * 0.6)
  })

  test(`every spike opens its story, at ${width}x${height}`, async ({ page }) => {
    test.setTimeout(180_000)
    await open(page, width, height)
    const ids = await page.locator("[data-spike]").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.item!))
    expect(ids.length).toBeGreaterThan(5)
    for (const id of ids) {
      await page.evaluate(() => window.scrollTo(0, 0))
      const spike = page.locator(`[data-item="${id}"]`)
      const box = (await spike.boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(width < 768 ? 24 : 12)
      expect(box.height).toBeGreaterThanOrEqual(44)
      await spike.click()
      const row = page.locator(`#row-${id}`)
      await expect(row).toBeInViewport()
      // A row with nothing more to show has no chevron; every other one is open.
      const chevron = row.locator("button[aria-expanded]")
      if (await chevron.count()) {
        await expect(chevron).toHaveAttribute("aria-expanded", "true")
        await chevron.click()
      }
    }
    const names = page.locator("[data-trace] svg g text")
    for (let i = 0; i < (await names.count()); i++) {
      await page.evaluate(() => window.scrollTo(0, 0))
      await names.nth(i).click()
      const open = page.locator('article button[aria-expanded="true"]').first()
      await expect(open).toBeInViewport()
      await open.click()
    }
    console.log(`${width}x${height} spikes`, ids.length, "names", JSON.stringify(await names.allTextContents()))
  })

  test(`everything in the rail goes somewhere, at ${width}x${height}`, async ({ page, request }) => {
    test.setTimeout(120_000)
    await open(page, width, height)
    const vendors = rail(page).locator("details")
    for (let i = 0; i < (await vendors.count()); i++) {
      const one = vendors.nth(i)
      const was = await one.evaluate((e) => (e as HTMLDetailsElement).open)
      await one.locator("summary").click()
      expect(await one.evaluate((e) => (e as HTMLDetailsElement).open)).toBe(!was)
      if (was) await one.locator("summary").click()
    }
    const links = await vendors.locator("a").evaluateAll((els) => els.map((e) => ({ id: e.textContent!, href: e.getAttribute("href")! })))
    let onPage = 0
    for (const { id, href } of links) {
      const item = /^\/item\/(\d+)/.exec(href)?.[1]
      if (!item) expect(href).toBe(`https://nvd.nist.gov/vuln/detail/${id}`)
      else if (await page.locator(`#row-${item}`).count()) {
        onPage++
        await vendors.getByRole("link", { name: id, exact: true }).first().click()
        await expect(page.locator(`#row-${item} button[aria-expanded]`)).toHaveAttribute("aria-expanded", "true")
        await expect(page.locator(`#row-${item}`)).toBeInViewport()
        await page.locator(`#row-${item} button[aria-expanded]`).click()
      } else expect((await request.get(href)).status(), href).toBe(200)
    }
    const services = rail(page).locator('section[aria-label="Services"] a')
    console.log(`${width}x${height} rail: vendors`, await vendors.count(), "CVEs", links.length, "in the feed", onPage, "services", await services.count())
    for (const href of await services.evaluateAll((els) => els.map((e) => e.getAttribute("href")!))) expect(href).toMatch(/^\/services/)
    for (const href of await rail(page).locator("section").last().locator("li a").evaluateAll((els) => els.map((e) => e.getAttribute("href")!))) expect(href).toMatch(/^https?:/)
    await services.nth(1).click()
    await expect(page).toHaveURL(/\/services\?.*open=/)
  })
}

test("the mark pulses red on exactly the rows with the red edge, in step, and holds still for reduced motion", async ({ page }) => {
  const marks = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("article [role=group]")].map((row) => {
        const mark = row.firstElementChild!
        const run = mark.getAnimations()[0]
        return {
          edge: getComputedStyle(row, "::before").content !== "none",
          red: getComputedStyle(mark).color === "rgb(220, 38, 38)",
          start: run ? run.startTime : null,
          opacity: getComputedStyle(mark).opacity,
          left: mark.getBoundingClientRect().left,
        }
      }),
    )
  await page.goto("/wire", { waitUntil: "networkidle" })
  await expect(page.locator('[aria-label="Vendor"]')).toHaveCount(1)
  const moving = await marks()
  expect(moving.filter((m) => m.edge).length).toBeGreaterThan(1)
  for (const m of moving) expect(m).toMatchObject({ red: m.edge, start: m.edge ? 0 : null, left: moving[0].left })
  // Rows that come later join in: another filter draws its rows anew.
  await page.getByRole("button", { name: /^Critical \d/ }).click()
  await expect(page).toHaveURL(/severity=critical/)
  await expect.poll(async () => (await marks()).every((m) => m.edge && m.start === 0)).toBe(true)
  await page.emulateMedia({ reducedMotion: "reduce" })
  for (const m of await marks()) expect(m).toMatchObject({ red: true, start: null, opacity: "1" })
})

test("a spike shows its story and CVE under the pointer and on keyboard focus", async ({ page }) => {
  await open(page, 1920, 1080)
  const red = page.locator('[data-spike="red"]').first()
  await red.hover()
  const tip = page.locator("[data-trace-tip]")
  await expect(tip).toBeVisible()
  await expect(tip).toContainText("ago")
  await page.mouse.move(5, 5)
  await expect(tip).toHaveCount(0)
  await red.focus()
  await expect(tip).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(page.locator('article button[aria-expanded="true"]').first()).toBeInViewport()
})

test("a spike whose story the filters hide clears them and opens it", async ({ page }) => {
  await open(page, 1920, 1080)
  await page.getByRole("button", { name: "Ransomware", exact: true }).click()
  await expect.poll(() => page.locator("article").count()).toBeLessThan(50)
  const ids = await page.locator("[data-spike]").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.item!).filter((id) => !document.getElementById(`row-${id}`)))
  await page.locator(`[data-item="${ids[0]}"]`).click()
  await expect(page.locator(`#row-${ids[0]}`)).toBeInViewport()
  await expect(page.getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true")
  expect(new URL(page.url()).search).toBe("")
})

for (const [width, height] of CLICKED) {
  test(`every vendor and severity of the strip filters the feed, and again clears it, at ${width}x${height}`, async ({ page }) => {
    test.setTimeout(120_000)
    await open(page, width, height)
    const seen: string[] = []
    for (const [title, param] of [["Trending this week", "vendor"], ["severity", "severity"]] as const) {
      const buttons = page.getByRole("region", { name: new RegExp(title, "i") }).getByRole("button")
      expect(await buttons.count()).toBeGreaterThanOrEqual(2)
      for (let i = 0; i < (await buttons.count()); i++) {
        const one = buttons.nth(i)
        const box = (await one.boundingBox())!
        expect(box.height).toBeGreaterThanOrEqual(width < 768 ? 44 : 24)
        const words = (await one.innerText()).replace(/\s+/g, " ").trim()
        const count = Number(/\d+/.exec(words)![0])
        const [answer] = await Promise.all([page.waitForResponse((r) => r.url().includes("/feed?") && r.url().includes(`${param}=`) && !r.url().includes("since=")), one.click()])
        await expect(one).toHaveAttribute("aria-pressed", "true")
        expect(new URL(page.url()).searchParams.get(param)).toBeTruthy()
        const shown = ((await answer.json()) as { items: unknown[] }).items.length
        await expect(page.locator("article")).toHaveCount(shown)
        // At least the week's: a vendor's feed goes further back.
        expect(shown).toBeGreaterThanOrEqual(Math.min(count, 50))
        await one.click()
        await expect(one).toHaveAttribute("aria-pressed", "false")
        expect(new URL(page.url()).searchParams.get(param)).toBeNull()
        await expect.poll(() => page.locator("article").count()).toBe(50)
        seen.push(`${words}: ${shown}`)
      }
    }
    console.log(`${width}x${height} strip`, JSON.stringify(seen))
  })
}

for (const [width, height] of CLICKED) {
  test(`search and the vendor menu filter the feed where they stand, at ${width}x${height}`, async ({ page }) => {
    await open(page, width, height)
    const box = page.getByRole("searchbox")
    const word = (await page.locator("article a").first().innerText()).split(/\s+/).sort((a, b) => b.length - a.length)[0]
    if (width >= 1440) {
      // Their end is the feed's.
      const [ends, feed] = await page.evaluate(() => [document.querySelector("input[type=search]")!, document.querySelector("article")!].map((e) => e.getBoundingClientRect().right))
      expect(Math.abs(ends - feed)).toBeLessThanOrEqual(1)
    }
    await box.click()
    await box.pressSequentially(word)
    await expect(page).toHaveURL(/[?&]q=/)
    await expect.poll(() => page.locator("article").count()).toBeLessThan(50)
    expect(await page.locator("article").count()).toBeGreaterThan(0)
    await page.keyboard.press("Escape")
    await expect.poll(() => page.locator("article").count()).toBe(50)
    await page.getByRole("combobox", { name: "Vendor" }).click()
    await page.getByRole("option", { name: "Microsoft", exact: true }).click()
    await expect(page).toHaveURL(/vendor=microsoft/)
    await expect.poll(() => page.locator("article").count()).toBeLessThan(50)
  })
}

test("with My stack's extra tab, the vendor menu and search stay clear of the tabs and end with the feed", async ({ page }) => {
  for (const [width, height] of [[1440, 900], [1600, 900], [1800, 1010]]) {
    await page.setViewportSize({ width, height })
    await page.goto("/wire?stack=microsoft")
    await expect(page.getByRole("button", { name: "My stack" })).toBeVisible()
    // Just after load the page's streamed copy can still be in the document, hidden: measure once it is gone.
    await expect(page.locator('[aria-label="Vendor"]')).toHaveCount(1)
    const x = await page.evaluate(() => {
      const right = (s: string) => document.querySelector(s)!.getBoundingClientRect().right
      return { tabs: right('nav[aria-label="Categories"] button:last-child'), vendor: document.querySelector('[aria-label="Vendor"]')!.getBoundingClientRect().left, search: right("input[type=search]"), feed: right("article") }
    })
    expect(x.vendor).toBeGreaterThan(x.tabs + 8)
    if (width >= 1600) expect(Math.abs(x.search - x.feed)).toBeLessThanOrEqual(1)
  }
})

test("a link that narrows the feed shows its stories at once", async ({ page }) => {
  for (const [width, height] of [[1920, 1080], [390, 844]]) {
    await open(page, width, height, "?severity=critical")
    await expect(page.locator("article").first()).toBeInViewport()
  }
})

test("left alone for five minutes, the page goes back to the top, unfiltered", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.clock.install()
  await page.goto("/wire", { waitUntil: "networkidle" })
  await page.getByRole("button", { name: "KEV", exact: true }).click()
  await page.locator('article button[aria-expanded="false"]').first().click()
  await page.evaluate(() => window.scrollTo(0, 2000))
  await page.clock.runFor(4 * 60_000)
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300)
  await page.clock.runFor(70_000)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await expect(page.locator('article button[aria-expanded="true"]')).toHaveCount(0)
  expect(new URL(page.url()).search).toBe("")
})

test("a new critical shows as a red strip while reading further down, and opens from it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/wire?preview=unseen", { waitUntil: "networkidle" })
  await page.evaluate(() => window.scrollTo(0, 2000))
  const strip = page.getByRole("button", { name: /^New critical: Preview/ })
  await expect(strip).toBeVisible({ timeout: 15_000 })
  await strip.click()
  await expect(page.locator("article").filter({ hasText: "Preview: a Critical KEV row" }).first()).toBeInViewport()
  await expect(strip).toHaveCount(0)
})
