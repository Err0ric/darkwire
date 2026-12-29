// What is still loading when a page never settles? Prints it; asserts nothing.
import { test, type BrowserContext, type Page } from "@playwright/test"
function track(page: Page) {
  const open = new Map<object, string>(), log: string[] = []; const t0 = Date.now(); const at = () => ((Date.now() - t0) / 1000).toFixed(1)
  page.on("request", (r) => open.set(r, `${at()} ${r.method()} ${r.url().slice(0, 140)} [${r.resourceType()}]`))
  page.on("requestfinished", (r) => { open.delete(r) })
  page.on("requestfailed", (r) => { log.push(`${at()} FAILED ${r.url().slice(0, 120)} ${r.failure()?.errorText}`); open.delete(r) })
  page.on("response", (r) => { if (r.status() >= 400) log.push(`${at()} ${r.status()} ${r.url().slice(0, 120)}`) })
  page.on("load", () => log.push(`${at()} load`))
  return { open, log }
}
for (const path of ["/cves", "/wire"]) test(`settle ${path}`, async ({ browser }) => {
  test.setTimeout(280_000)
  let bad = 0
  for (let i = 0; i < 20; i++) {
    const c: BrowserContext = await browser.newContext(); const p = await c.newPage(); const s = track(p); const t = Date.now()
    const ok = await p.goto(path, { waitUntil: "networkidle", timeout: 10_000 }).then(() => true, () => false)
    if (!ok) { bad++; console.log(`STALL ${path} #${i} open:`, JSON.stringify([...s.open.values()]), "log:", JSON.stringify(s.log.slice(-12))) } else if (i < 2) console.log(`ok ${path} ${Date.now() - t}ms`)
    await c.close()
  }
  console.log(`RESULT ${path} stalled ${bad} of 20`)
})
test("middle click", async ({ page, context }) => {
  test.setTimeout(280_000)
  await page.goto("/cves", { waitUntil: "load" }); await page.waitForTimeout(1500)
  const link = page.locator('tbody a[href^="/cve/"]:visible').first(); let bad = 0
  for (let i = 0; i < 40; i++) {
    const seen: ReturnType<typeof track>[] = []; const on = (p: Page) => { seen.push(track(p)) }; context.on("page", on)
    const [tab] = await Promise.all([context.waitForEvent("page"), link.click({ button: "middle" })])
    const ok = await tab.waitForLoadState("load", { timeout: 6000 }).then(() => true, () => false)
    if (!ok) { bad++; console.log(`STALL tab #${i} url ${tab.url()} open:`, JSON.stringify([...seen[0].open.values()]), "log:", JSON.stringify(seen[0].log)); await tab.bringToFront(); console.log("after bringing it to front:", await tab.waitForLoadState("load", { timeout: 4000 }).then(() => "loaded", () => "still not")) }
    await tab.close(); context.off("page", on)
  }
  console.log(`RESULT middle click stalled ${bad} of 40`)
})
