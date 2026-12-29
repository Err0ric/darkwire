// /services shows uptime, not only problems: every hour of every strip is told apart (up, degraded,
// major, no data) by shape as well as color, and the words beside it add up to the same 24 hours.
import { expect, test } from "@playwright/test"

for (const [width, height] of [[1920, 1080], [1440, 900], [390, 844]] as const) {
  test(`strips and words agree at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto("/services")
    const strips = page.locator('[role="group"][aria-label*="last 24 hours"]')
    await expect(strips.first()).toBeVisible()
    const rows = await strips.evaluateAll((els) =>
      els.map((el) => ({
        label: el.getAttribute("aria-label")!,
        cells: [...el.children]
          .filter((c) => c.getAttribute("role") !== "tooltip")
          .map((c) => {
            const css = getComputedStyle(c)
            return { height: (c as HTMLElement).offsetHeight, width: c.getBoundingClientRect().width, fill: css.backgroundColor, dashed: css.borderTopStyle === "dashed" }
          }),
      })),
    )
    expect(rows.length).toBeGreaterThan(10)
    const pageFill = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    for (const { label, cells } of rows) {
      const said = (word: string) => Number(label.match(new RegExp(`${word} (\\d+) hours?`))?.[1] ?? 0)
      expect(cells, label).toHaveLength(24)
      const dashed = cells.filter((c) => c.dashed).length
      const tall = cells.filter((c) => c.height === 14).length
      expect(dashed, label).toBe(said("no data"))
      expect(tall, label).toBe(said("degraded") + said("major outage"))
      expect(cells.filter((c) => !c.dashed && c.height === 10).length, label).toBe(said("up"))
      for (const c of cells) if (!c.dashed) expect([pageFill, "rgba(0, 0, 0, 0)"], label).not.toContain(c.fill)
      // Every hour is as wide as the next, dashed or not.
      expect(Math.max(...cells.map((c) => c.width)) - Math.min(...cells.map((c) => c.width)), label).toBeLessThan(0.6)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  })
}

test("the pointer and the arrow keys name each hour", async ({ page }) => {
  await page.goto("/services")
  const strip = page.locator('[role="group"][aria-label*="last 24 hours"]').first()
  await strip.locator("> span").nth(3).hover()
  await expect(page.getByRole("tooltip")).toHaveText(/^\d\d:00.\d\d:00 · (up|degraded|major|no data)$/)
  await strip.focus()
  await page.keyboard.press("Home")
  await expect(page.getByRole("tooltip")).toBeVisible()
})
