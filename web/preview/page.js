// The saved copy's own script: filters, tabs, rows, the 24-hour line and the bar at the bottom.
{
  const D = JSON.parse(document.getElementById("data").textContent)
  const $ = (q, el = document) => el.querySelector(q)
  const rows = (html) => html.replace(/<!--(row-\d+)-->/g, (_, id) => D.rows[id])
  const strip = $("#trending-title").closest(".grid").firstElementChild
  const tabs = $("#stories").nextElementSibling
  const rail = $('aside[aria-label="Context"]')
  const feed = rail.previousElementSibling
  let state = "all"

  const outside = () => {
    for (const a of document.querySelectorAll('a[href^="/"]')) a.href = "https://darkwire.tech" + a.getAttribute("href")
    for (const a of document.querySelectorAll('a[href^="http"]')) Object.assign(a, { target: "_blank", rel: "noopener noreferrer" })
  }
  const show = (next) => {
    state = next
    strip.innerHTML = D.states[next].strip
    tabs.innerHTML = D.states[next].tabs
    feed.innerHTML = rows(D.states[next].feed)
    outside()
  }
  const isOpen = (row) => !!$('button[aria-expanded="true"]', row)
  const toggle = (row) => {
    const html = isOpen(row) ? D.rows[row.id] : D.open[row.id]
    if (!html) return
    row.outerHTML = html
    outside()
  }
  const openStory = (id) => {
    const key = `row-${id}`
    if (!document.getElementById(key)) show("all")
    const row = document.getElementById(key)
    if (!row) return say("That story is further down than this copy goes")
    if (!isOpen(row)) toggle(row)
    document.getElementById(key).scrollIntoView({ block: "center" })
  }

  // The 24-hour line, drawn by the site's own code at the width there is.
  const box = $("[data-trace]")
  const nameOf = spikeNamer(D.items, D.vendors, new Map(Object.entries(D.byCve)))
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
  const ago = (iso) => {
    const m = Math.floor((D.now - Date.parse(iso)) / 60000)
    return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h`
  }
  let trace
  const C = D.classes
  const draw = () => {
    const size = { ...(innerWidth < 768 ? TRACE.phone : TRACE.wide), width: Math.max(200, box.clientWidth) }
    trace = traceOf(D.items, D.now, size, nameOf)
    const end = size.width - size.end
    box.style.height = `${size.height}px`
    box.innerHTML =
      trace.hits.map((h, i) => {
        const red = isHeld(h.items[0])
        return `<button type="button" data-hit="${i}" aria-label="${esc(h.items[0].headline)}" tabindex="${red ? 0 : -1}" style="left:${h.from}px;width:${h.width}px;top:${size.height - 40}px" class="absolute -bottom-2 cursor-pointer outline-offset-[-1px]"></button>`
      }).join("") +
      `<svg viewBox="0 0 ${size.width} ${size.height}" font-size="${size.font}" class="${C.svg} pointer-events-none relative">
        ${trace.cold === undefined ? `<path d="${trace.line}" class="${C.line}"/>` : `<path d="M0 ${size.base}H${end}" class="${C.base}"/><path d="${trace.cold}" class="${C.line}"/>`}<path d="${trace.hot}" class="${C.hot}"/>
        ${trace.labels.map((l) => `<g>${l.from === null ? "" : `<path d="M${l.left ? l.x - 1 : l.x + 1} ${l.from}V${l.y + 4}" class="${C.lead}"/>`}<text x="${l.x}" y="${l.y}" text-anchor="${l.left ? "end" : "start"}" data-hit="${l.hit}" class="pointer-events-auto cursor-pointer font-medium fill-fg">${esc(l.text)}</text></g>`).join("")}
        <circle id="now" cx="${end}" cy="${size.base}" r="3.5" class="fill-critical"/><text x="${end + 9}" y="${size.base + 4}" class="fill-muted">now</text></svg>
      <div id="tip" hidden class="pointer-events-none absolute top-full z-20 mt-2.5 w-max max-w-[min(420px,calc(100vw-32px))] rounded-control border border-rule bg-surface px-3 py-2 text-[13px] leading-[18px] text-fg"></div>`
  }
  const tip = (i) => {
    for (const b of box.querySelectorAll("button")) b.classList.toggle("bg-surface", b.dataset.hit === i)
    const t = $("#tip")
    const h = trace.hits[i]
    if (!(t.hidden = !h)) {
      const s = h.items[0]
      const w = box.clientWidth
      const slack = Math.max(0, w - 420)
      const who = isHeld(s) && s.vendor ? nameOf(s) : null
      const more = h.items.length - 1
      t.innerHTML = `${esc(s.headline)}<p class="mt-1 font-mono text-xs text-muted">${esc([s.cve_id, s.cvss?.toFixed(1), who && `${who.name}, ${who.stories} ${who.stories === 1 ? "story" : "stories"} this week`, `${ago(s.last_event_at)} ago`, more && `${more} more here`].filter(Boolean).join(" · "))}</p>`
      t.style.left = h.x > w / 2 ? "" : `${Math.min(h.x, slack)}px`
      t.style.right = h.x > w / 2 ? `${Math.min(w - h.x, slack)}px` : ""
    }
  }
  const hitOf = (e) => e.target.closest?.("[data-hit]")?.dataset.hit
  box.addEventListener("pointerover", (e) => tip(hitOf(e)))
  box.addEventListener("pointerleave", () => tip())
  box.addEventListener("focusin", (e) => tip(hitOf(e)))
  box.addEventListener("focusout", () => tip())

  const say = (text) => parent.postMessage({ say: text }, "*")

  // Search looks through the stories this copy holds.
  tabs.addEventListener("input", (e) => {
    if (!e.target.matches('input[type="search"]')) return
    const q = e.target.value.trim().toLowerCase()
    if (!q) return void (feed.innerHTML = rows(D.states[state].feed), outside())
    const found = Object.values(D.rows).filter((html) => html.replace(/<[^>]+>/g, " ").toLowerCase().includes(q))
    feed.innerHTML = found.join("") || '<p class="py-10 text-[15px] text-muted">Nothing here in this copy.</p>'
    outside()
  })

  document.addEventListener("click", (e) => {
    const t = e.target
    const hit = hitOf(e)
    if (hit !== undefined) return openStory(trace.hits[hit].items[0].id)
    const link = t.closest("a")
    if (link) {
      const item = /\/item\/(\d+)/.exec(link.href)?.[1]
      if (item && rail.contains(link)) {
        e.preventDefault()
        openStory(item)
      }
      return
    }
    const b = t.closest("button")
    if (b && strip.contains(b)) {
      const key = `s${[...strip.querySelectorAll("button")].indexOf(b)}`
      return show(key === state ? "all" : key)
    }
    if (b && b.closest('nav[aria-label="Categories"]')) {
      const i = [...b.parentElement.querySelectorAll("button")].indexOf(b)
      return show(i ? `t${i}` : "all")
    }
    const row = t.closest("article")
    if (row && (t.closest('[role="group"]') || b)) return toggle(row)
    if (b && !t.closest("input")) say("That part only works on the real site")
  })
  document.addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() === "h" && !e.metaKey && !e.ctrlKey && !e.target.closest?.("input")) parent.postMessage({ hide: true }, "*")
  })

  // The bar that takes over at the top, and the rail that keeps its place, as on the site.
  const root = document.documentElement
  const measure = () => {
    root.style.setProperty("--tabs-h", `${tabs.offsetHeight}px`)
    rail.style.setProperty("--rail-h", `${rail.offsetHeight}px`)
    root.toggleAttribute("data-wire-stuck", $("#stories").getBoundingClientRect().top < (parseFloat(getComputedStyle(root).getPropertyValue("--bar-h")) || 0))
  }
  addEventListener("scroll", measure, { passive: true })
  const sizes = new ResizeObserver(() => { draw(); measure() })
  sizes.observe(box.parentElement)
  const heights = new ResizeObserver(measure)
  heights.observe(rail)
  show("all")
  draw()
  measure()
}
