// Same steps as wire.spec.ts "with My stack's extra tab", and what hides the page when it measures 0.
import { expect, test } from "@playwright/test"
test("why", async ({ page }) => {
  const log: string[] = []
  page.on("console", (m) => log.push(m.type() + ": " + m.text().slice(0, 300)))
  page.on("pageerror", (e) => log.push("pageerror: " + e.message.slice(0, 300)))
  page.on("framenavigated", (f) => log.push("nav " + f.url()))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/wire?stack=microsoft")
  await expect(page.getByRole("button", { name: "My stack" })).toBeVisible()
  const look = () => page.evaluate(() => {
    const all = [...document.querySelectorAll('[aria-label="Vendor"]')]
    return { at: Math.round(performance.now()), copies: all.length, left: all.map((e) => Math.round(e.getBoundingClientRect().left)), hiddenBy: all.map((e) => { const up = []; for (let p: Element | null = e; p; p = p.parentElement) if (getComputedStyle(p).display === "none") up.push(p.outerHTML.slice(0, 160)); return up.at(-1) ?? null }), pending: document.querySelectorAll("template[id^='B:']").length, hiddenDivs: document.querySelectorAll("body > div[hidden]").length }
  })
  const first = await look()
  if (first.left[0] === 0) {
    console.log("ZERO", JSON.stringify(first)); await page.waitForTimeout(100); console.log("after 100ms", JSON.stringify(await look())); await page.waitForTimeout(1000); console.log("after 1.1s", JSON.stringify(await look()), JSON.stringify(log))
  }
  expect(first.left[0]).toBeGreaterThan(8)
})
