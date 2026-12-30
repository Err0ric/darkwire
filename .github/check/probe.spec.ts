import { expect, test } from "@playwright/test"
test("new tabs", async ({ browser }) => {
  test.setTimeout(400_000)
  const miss: Record<string, number> = {}; let n = 0; const end = Date.now() + 100_000
  while (Date.now() < end) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const page = await context.newPage()
    await page.addInitScript(() => { const w = window as unknown as { ev: string[] }; w.ev = []; for (const t of ["mousedown", "mouseup", "click", "auxclick"]) addEventListener(t, (e) => w.ev.push(`${t} b${(e as MouseEvent).button} ctrl${(e as MouseEvent).ctrlKey} ${(e.target as Element).tagName} ${Math.round(performance.now())}`), true); addEventListener("click", (e) => setTimeout(() => w.ev.push("prevented " + e.defaultPrevented)), true) })
    await page.goto("/cves"); await expect(page.locator("tbody time:visible").first()).toBeVisible(); await expect(page.locator("table")).toHaveCount(1)
    const link = page.locator('tbody a[href^="/cve/"]:visible').first()
    for (const [name, click] of [["ctrl", { modifiers: ["ControlOrMeta" as const] }], ["middle", { button: "middle" as const }]] as const) {
      const before = await page.evaluate(() => performance.now())
      const wait = context.waitForEvent("page", { timeout: 3000 }).catch(() => null); await link.click(click as never); const tab = await wait
      if (!tab) { miss[name] = (miss[name] ?? 0) + 1; console.log("MISS", name, "at", Math.round(before), "pages", context.pages().length, page.url(), JSON.stringify(await page.evaluate(() => (window as unknown as { ev: string[] }).ev))) } else await tab.close()
    }
    n++; await context.close()
  }
  console.log("RESULT", n, "rounds, missed", JSON.stringify(miss))
})
