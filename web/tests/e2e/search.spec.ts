// What search engines and link previews get from a running site: status codes, and each page's own
// title, description and address. Requests only, no browser.
import { expect, test } from "@playwright/test"

const tag = (html: string, name: string) =>
  html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1] ?? null

// Link preview bots get every tag in the first HTML.
const headers = { "User-Agent": "Twitterbot/1.0" }

test("an address with nothing behind it answers 404", async ({ request }) => {
  for (const path of ["/cve/CVE-1999-99999", "/cve/nope", "/vendor/nope", "/item/999999999", "/nope"]) {
    const res = await request.get(path, { headers })
    expect(res.status(), path).toBe(404)
    const html = await res.text()
    expect(tag(html, "robots"), path).toBe("noindex")
    expect(html, path).toContain("<title>Not found")
  }
})

test("every page has its own title, description and preview address", async ({ request }) => {
  const seen = new Set<string>()
  for (const path of ["/", "/wire", "/cves", "/vendors", "/services", "/vendor/microsoft"]) {
    const res = await request.get(path, { headers })
    expect(res.status(), path).toBe(200)
    const html = await res.text()
    const description = tag(html, "description") ?? ""
    expect(description.length, path).toBeGreaterThan(50)
    expect(seen.has(description), path).toBe(false)
    seen.add(description)
    expect(tag(html, "og:url"), path).toBe(`https://darkwire.tech${path === "/" ? "" : path}`)
    expect(tag(html, "og:description"), path).toBe(description)
  }
})

test("the tab says only darkwire on the main pages, and a CVE's page keeps its own name", async ({ page, request }) => {
  test.setTimeout(60_000)
  const main = ["/", "/wire", "/cves", "/vendors", "/services"]
  for (const path of main) {
    const html = await (await request.get(path, { headers })).text()
    expect(html.match(/<title>(.*?)<\/title>/)?.[1], path).toBe("darkwire")
    expect(tag(html, "og:title")?.length, path).toBeGreaterThan(20)
    expect(tag(html, "twitter:title"), path).toBe(tag(html, "og:title"))
  }
  // In the app too: moving between pages, onto a CVE's page and back.
  await page.goto("/wire")
  await expect(page).toHaveTitle("darkwire")
  const nav = page.getByRole("navigation", { name: "Main" })
  for (const [name, path] of [["Vendors", "/vendors"], ["Services", "/services"], ["CVEs", "/cves"]]) {
    // When something is down, a dot before "Services" says so in the link's name.
    await nav.getByRole("link", { name: new RegExp(`${name}$`) }).click()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(page).toHaveTitle("darkwire")
  }
  await expect(page.locator("table")).toHaveCount(1)
  const cve = page.locator('tbody a[href^="/cve/"]:visible').first()
  const id = (await cve.getAttribute("href"))!.split("/").pop()!
  await cve.focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveTitle(new RegExp(`^${id}: .+ · darkwire$`))
  await page.goBack()
  await expect(page).toHaveURL(/\/cves$/)
  await expect(page).toHaveTitle("darkwire")
})

test("a CVE from the sitemap opens, points at itself and carries structured data", async ({ request }) => {
  const xml = await (await request.get("/sitemap.xml")).text()
  const id = xml.match(/\/cve\/(CVE-\d{4}-\d+)</)?.[1]
  test.skip(!id, "no CVE pages in the sitemap")
  const res = await request.get(`/cve/${id}`, { headers })
  expect(res.status()).toBe(200)
  const html = await res.text()
  expect(html).toContain(`<link rel="canonical" href="https://darkwire.tech/cve/${id}"`)
  const data = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]))
  expect(data.map((d) => d["@type"])).toEqual(["WebPage", "BreadcrumbList"])
})
