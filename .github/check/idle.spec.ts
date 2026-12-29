// The idle test's own steps, with where the page stands after each.
import { expect, test } from "@playwright/test"
for (const wait of [0, 2500, 5000]) test(`idle steps, KEV answer ${wait} ms late`, async ({ page }) => {
  await page.route(/feed\?.*tab=kev/, async (r) => { await new Promise((f) => setTimeout(f, wait)); await r.continue() })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.clock.install()
  const at: unknown[] = []
  const note = async (what: string) => at.push([what, await page.evaluate(() => [Math.round(scrollY), document.documentElement.scrollHeight, document.querySelectorAll("article").length, document.querySelectorAll('article button[aria-expanded="true"]').length])])
  let answered = false
  page.on("response", (r) => { if (r.url().includes("/feed?") && r.url().includes("tab=kev")) { answered = true; at.push(["kev answer"]) } })
  await page.goto("/wire", { waitUntil: "networkidle" })
  await page.getByRole("button", { name: "KEV", exact: true }).click()
  await page.locator('article button[aria-expanded="false"]').first().click()
  await note("opened"); const early = !answered
  await page.evaluate(() => window.scrollTo(0, 2000)); await note("scrolled")
  await page.clock.runFor(4 * 60_000); await note("4 min")
  console.log("STEPS", process.env.WHICH, wait, JSON.stringify({ early, at }))
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300)
})
