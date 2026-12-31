"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useSearchParams } from "next/navigation"
import { cn } from "cn"

import { FeedRow } from "@/components/FeedRow"
import { Input } from "@/components/ui/input"
import { SiteFooter } from "@/components/SiteFooter"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ThemePicker } from "@/components/ThemePicker"
import { Elsewhere, KevByVendor, openRow, SourcesLine, TrendStrip } from "@/components/wire/Rail"
import { ElsewhereList } from "@/components/wire/ElsewhereList"
import { Services } from "@/components/wire/Services"
import { TraceLine } from "@/components/wire/TraceLine"
import { useBoard } from "@/components/wire/useBoard"
import { WireHead } from "@/components/wire/WireHead"
import { CompactClock } from "@/components/wire/CompactClock"
import { NEW_ROWS_EVENT } from "@/components/Wordmark"
import {
  getElsewhere,
  getFeed,
  getKev,
  getStatus,
  getVendors,
  type FeedItem,
} from "@/lib/api"
import { useDots } from "@/lib/dots"
import { useIdle } from "@/lib/idle"
import { CONDENSED_SLOT } from "@/components/nav"
import { isPreviewRow, PREVIEW_DELAY_MS, PREVIEW_PARAM, previewRows } from "@/lib/preview"
import { useLiveServices } from "@/lib/services-live"
import { every } from "@/lib/poll"
import { usePrefs } from "@/lib/prefs"
import { isImportant } from "@/lib/kev"
import { apply as applyDiff, changedSince, cursorOf, diff, LIVE_POLL_MS } from "@/lib/live"
import { isNews } from "@/lib/board"
import { groupByDay, useNow } from "@/lib/time"
import { useUnseen } from "@/lib/unseen"
import {
  feedQuery,
  filterWords,
  isFiltered,
  NO_FILTERS,
  parseFilters,
  pickCount,
  pickTab,
  pickVendor,
  sameFilters,
  search,
  stackCriticalQuery,
  TABS,
  type Filters,
  type WireData,
  type WireTab,
} from "@/lib/wire"

const PAGE = 50
// Enough for every story of the 24-hour line.
const DEEP_PAGE = 100
// Rows: every 60s (lib/live.ts). The slower rail sections: every 15 minutes.
const RAIL_POLL_MS = 15 * 60 * 1000
// Left alone this long, the page goes back to the top, unfiltered (a wall display someone scrolled).
const IDLE_MS = 5 * 60 * 1000
// The API reads status pages every 3 minutes.
const SEARCH_DEBOUNCE_MS = 250
const ALL_VENDORS = "all"

// Filters live in the URL next to whatever else is there (?stack=, ?theme=). `push` makes the change
// a step the Back button undoes.
function syncUrl(f: Filters, push: boolean) {
  const url = new URL(window.location.href)
  const set = (k: string, v: string) => (v ? url.searchParams.set(k, v) : url.searchParams.delete(k))
  set("tab", f.tab === "all" ? "" : f.tab)
  set("vendor", f.vendor)
  set("q", f.q)
  set("severity", f.severity)
  set("window", f.severity ? f.window : "")
  const next = url.pathname + url.search.replace(/%2C/gi, ",") + url.hash
  if (push) window.history.pushState(null, "", next)
  else window.history.replaceState(null, "", next)
}

const noSubscribe = () => () => {}

/** Whether the page is scrolled into the feed: new rows then wait behind the "N new ↑" button instead
 * of shifting what is being read. */
const SCROLLED_PX = 160
const readingFeed = () => window.scrollY > SCROLLED_PX
const inView = (id: number) => {
  const row = document.getElementById(`row-${id}`)?.getBoundingClientRect()
  return !!row && row.top >= 0 && row.bottom <= window.innerHeight
}

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
const toTop = () => window.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" })

/** The feed's anchor: a link that narrows the feed opens here on a phone. */
const STORIES = "stories"

/** The wire: its header, the strip (trending, severity, the last 24 hours), then the feed with its
 * tabs and filters, newest first with what matters larger, beside the rail (exploited CVEs, services,
 * Elsewhere). */
export function WireBoard({ initial }: { initial: WireData }) {
  const [filters, setFilters] = useState(initial.filters)
  const [query, setQuery] = useState(initial.filters.q)
  const [items, setItems] = useState(initial.feed.items)
  const [total, setTotal] = useState(initial.feed.total)
  const [fresh, setFresh] = useState<ReadonlySet<number>>(new Set())
  const [status, setStatus] = useState(initial.status)
  const [vendors, setVendors] = useState(initial.vendors)
  const [elsewhere, setElsewhere] = useState(initial.elsewhere)
  const [kev, setKev] = useState(initial.kev)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(initial.error)
  const [stackCritical, setStackCritical] = useState(initial.stackCritical)
  const prefs = usePrefs()
  // Until the provider has read the URL, the server's stack is the truth.
  const stack = prefs.ready ? prefs.stack : initial.stack

  const filtersRef = useRef(filters)
  const itemsRef = useRef(items)
  const totalRef = useRef(total)
  const stackRef = useRef(initial.stack)
  const request = useRef(0)
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null)
  const addUnseen = useUnseen()
  const { dots, add: addDots, clear: clearDot } = useDots()
  // The rail keeps its place as the feed scrolls (`rail-stick` in globals.css), which needs its height.
  const rail = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = rail.current
    if (!el) return
    const size = new ResizeObserver(() => el.style.setProperty("--rail-h", `${el.offsetHeight}px`))
    size.observe(el)
    return () => size.disconnect()
  }, [])

  // The header and the 24-hour line read their own rows, whatever the feed is filtered to. Something
  // critical that comes in while the page is scrolled down or filtered, or that is dated hours ago
  // and goes in further down, shows as a red strip until it is clicked, its row is in view, or its
  // story is a day old (ALERT_WITHIN_HOURS).
  const [alert, setAlert] = useState<FeedItem | null>(null)
  const onCritical = useCallback((item: FeedItem) => {
    if (inView(item.id)) return
    const late = itemsRef.current.some((i) => i.last_event_at > item.last_event_at)
    if (readingFeed() || isFiltered(filtersRef.current) || late) setAlert(item)
  }, [])
  const board = useBoard(initial.board, onCritical)
  const showPreview = board.show

  // The condensed bar (in the nav) shows once the tabs row reaches it: a marker right above the
  // tabs row leaving the area under the bar sets html[data-wire-stuck]. The tabs row's height
  // is published as --tabs-h, so the day labels and "N new" stick right under it.
  const stuckMarker = useRef<HTMLDivElement>(null)
  const tabsRow = useRef<HTMLDivElement>(null)
  // The nav's slot for the compact counts: null on the server and while hydrating, the element after.
  const slot = useSyncExternalStore(
    noSubscribe,
    () => document.getElementById(CONDENSED_SLOT),
    () => null,
  )
  useEffect(() => {
    const root = document.documentElement
    const marker = stuckMarker.current
    const tabs = tabsRow.current
    if (!marker || !tabs) return
    const barH = () => parseFloat(getComputedStyle(root).getPropertyValue("--bar-h")) || 0
    const check = () => root.toggleAttribute("data-wire-stuck", marker.getBoundingClientRect().top < barH())
    check()
    window.addEventListener("scroll", check, { passive: true })
    window.addEventListener("resize", check)
    const size = new ResizeObserver(() => root.style.setProperty("--tabs-h", `${tabs.offsetHeight}px`))
    size.observe(tabs)
    return () => {
      window.removeEventListener("scroll", check)
      window.removeEventListener("resize", check)
      size.disconnect()
      root.removeAttribute("data-wire-stuck")
      root.style.removeProperty("--tabs-h")
    }
  }, [])
  const now = useNow()

  // The strip has done its work once its row is in view, or its story is a day old.
  useEffect(() => {
    if (!alert) return
    const timer = setTimeout(() => {
      if (inView(alert.id) || !isNews(alert.last_event_at, Date.now())) setAlert(null)
    }, 0)
    return () => clearTimeout(timer)
  }, [alert, items, now])
  // New rows found while scrolled down, waiting for "N new ↑" or a scroll back to the top.
  const [pending, setPending] = useState<FeedItem[]>([])
  const pendingRef = useRef<FeedItem[]>([])
  // Cursor for an empty list: rows newer than the moment it loaded.
  const loadedAt = useRef(new Date().toISOString())
  const lastPoll = useRef(0)
  useEffect(() => {
    lastPoll.current = Date.now()
  }, [])

  useEffect(() => {
    itemsRef.current = items
    totalRef.current = total
  }, [items, total])

  const load = useCallback(async (f: Filters, limit = PAGE) => {
    const id = ++request.current
    setLoading(true)
    try {
      const page = await getFeed({
        ...feedQuery(f, stackRef.current),
        limit,
      })
      if (id !== request.current) return
      setItems(page.items)
      setTotal(page.total)
      setFresh(new Set())
      pendingRef.current = []
      setPending([])
      loadedAt.current = new Date().toISOString()
      setFailed(false)
    } catch {
      if (id === request.current) setFailed(true)
    } finally {
      if (id === request.current) setLoading(false)
    }
  }, [])

  // The page's own changes (left alone, the stack edited): no step for Back.
  const apply = useCallback(
    (f: Filters, limit?: number, push = false) => {
      filtersRef.current = f
      setFilters(f)
      syncUrl(f, push)
      void load(f, limit)
    },
    [load],
  )

  /** The viewer's own change. The search box follows, and a feed scrolled past its start goes back to
   * it, so the new list is what they see. */
  const choose = useCallback(
    (f: Filters, limit?: number) => {
      if (debounce.current) clearTimeout(debounce.current)
      setQuery(f.q)
      apply(f, limit, !sameFilters(f, filtersRef.current))
      const stories = document.getElementById(STORIES)
      if (stories && stories.getBoundingClientRect().top < 0) stories.scrollIntoView()
    },
    [apply],
  )

  function onSearch(value: string) {
    setQuery(value)
    if (debounce.current) clearTimeout(debounce.current)
    debounce.current = setTimeout(() => {
      const f = filtersRef.current
      const q = value.trim()
      if (q === f.q) return
      // One step for Back, however many keys.
      apply(search(f, q), undefined, !f.q)
    }, SEARCH_DEBOUNCE_MS)
  }

  // Back, Forward and links to /wire (the WIRE tab) change the address under a page that stays: the
  // filters follow it. The page's own changes are in filtersRef before they are in the address.
  const address = useSearchParams()
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const f = parseFilters((key) => params.get(key) ?? "", stackRef.current)
    if (sameFilters(f, filtersRef.current)) return
    if (debounce.current) clearTimeout(debounce.current)
    filtersRef.current = f
    setFilters(f)
    setQuery(f.q)
    void load(f)
  }, [address, load])

  async function showMore() {
    const f = filtersRef.current
    try {
      const page = await getFeed({
        ...feedQuery(f, stackRef.current),
        limit: PAGE,
        offset: itemsRef.current.length,
      })
      if (f !== filtersRef.current) return
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.id))
        return [...prev, ...page.items.filter((i) => !seen.has(i.id))]
      })
      setTotal(page.total)
    } catch {
      setFailed(true)
    }
  }

  // Services: every tracked service from the shared 3-minute poll (lib/services-live.ts, also
  // read by the nav), seeded by the server's data. A service newly in a major outage fires the
  // unseen indicator like a Critical row, but only one the viewer watches: their ?services=
  // picks, else the API's default set.
  const live = useLiveServices("all", initial.services)
  const services = live ?? initial.services
  const watched = (prefs.services.length ? prefs.services : (services?.defaults ?? [])).join(",")
  const majors = useRef(
    new Set((initial.services?.services ?? []).filter((s) => s.state === "major").map((s) => s.slug)),
  )
  useEffect(() => {
    if (!live) return
    const nowMajor = new Set(live.services.filter((s) => s.state === "major").map((s) => s.slug))
    const mine = watched.split(",")
    const fresh = [...nowMajor].filter((s) => !majors.current.has(s) && mine.includes(s))
    majors.current = nowMajor
    if (fresh.length) void addUnseen(fresh.length, true)
  }, [live, addUnseen, watched])

  // The stack can change after first paint: restored from storage, or edited in another page.
  // Refetch what depends on it; a URL asking for tab=stack gets it once a stack exists.
  useEffect(() => {
    const key = stack.join(",")
    if (key === stackRef.current.join(",")) return
    stackRef.current = stack
    const refresh = async () => {
      setStackCritical(
        stack.length ? ((await getFeed(stackCriticalQuery(stack)).catch(() => null))?.total ?? null) : null,
      )
    }
    void refresh()
    const wantsStack = new URLSearchParams(window.location.search).get("tab") === "stack"
    if (!stack.length && filtersRef.current.tab === "stack") apply({ ...filtersRef.current, tab: "all" })
    else if (stack.length && (filtersRef.current.tab === "stack" || wantsStack)) apply({ ...filtersRef.current, tab: "stack" })
  }, [stack, apply])

  // Put queued rows in (lib/live.ts apply) and give them their dots.
  const flush = useCallback(() => {
    const queued = pendingRef.current
    if (!queued.length) return
    pendingRef.current = []
    setPending([])
    setItems((prev) => applyDiff(prev, { fresh: queued, updated: new Map() }))
    setFresh(new Set(queued.map((i) => i.id)))
    addDots(queued.map((i) => i.id))
  }, [addDots])

  // New and escalated rows (from a poll, or the preview): they count as unseen, re-type the
  // wordmark, and go in with a dot; scrolled down, they wait behind "N new ↑".
  const takeFresh = useCallback(
    (fresh: FeedItem[], countAll = false) => {
      const mine = stackRef.current
      // With a stack, only its rows count toward the unseen title and dot.
      const counted = mine.length && !countAll ? fresh.filter((i) => i.vendor && mine.includes(i.vendor.slug)) : fresh
      void addUnseen(counted.length, counted.some(isImportant))
      // NEW rows re-type the nav wordmark's ".tech".
      window.dispatchEvent(new Event(NEW_ROWS_EVENT))

      const ids = new Set(fresh.map((i) => i.id))
      pendingRef.current = [...fresh, ...pendingRef.current.filter((i) => !ids.has(i.id))]
      if (readingFeed()) setPending(pendingRef.current)
      else flush()
    },
    [addUnseen, flush],
  )

  // Every 60s, hidden or not (the unseen count depends on it): rows with a newer event or any
  // newer change. New and escalated rows go to takeFresh; anything else updates in place,
  // silently. Preview rows (?preview=unseen) are left out of the cursor and the diff.
  useEffect(() => {
    const poll = async () => {
      const f = filtersRef.current
      const mine = stackRef.current
      const current = [...itemsRef.current, ...pendingRef.current].filter((i) => !isPreviewRow(i))
      const since = cursorOf(current) ?? loadedAt.current
      const asked = Date.now()
      const [feed, st, crit] = await Promise.allSettled([
        getFeed({
          ...feedQuery(f, mine),
          limit: PAGE,
          since,
          changed_since: changedSince(lastPoll.current),
        }),
        getStatus(),
        mine.length ? getFeed(stackCriticalQuery(mine)).then((p) => p.total) : Promise.resolve(null),
      ])
      if (crit.status === "fulfilled" && mine === stackRef.current) setStackCritical(crit.value)
      if (st.status === "fulfilled") setStatus(st.value)
      if (feed.status !== "fulfilled" || f !== filtersRef.current) return
      // Only an answer moves the time on: what changed while the API was out of reach is asked for again.
      lastPoll.current = asked

      const d = diff(current, feed.value.items, current.length >= totalRef.current)
      if (d.updated.size) {
        setItems((prev) => prev.map((i) => d.updated.get(i.id) ?? i))
        pendingRef.current = pendingRef.current.map((i) => d.updated.get(i.id) ?? i)
      }
      if (d.added) setTotal((t) => t + d.added)
      if (d.fresh.length) takeFresh(d.fresh)
    }
    return every(LIVE_POLL_MS, poll)
  }, [takeFresh])

  // /wire?preview=unseen: 10s after load, two fake new rows (one Critical) take the same path,
  // in this tab only, so the unseen indicators can be seen by switching tabs (lib/preview.ts).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("preview") !== PREVIEW_PARAM) return
    const timer = setTimeout(() => {
      const rows = previewRows()
      takeFresh(rows, true)
      showPreview(rows)
    }, PREVIEW_DELAY_MS)
    return () => clearTimeout(timer)
  }, [takeFresh, showPreview])

  // Open a story of the 24-hour line, or the red strip's, where it stands in the feed. One waiting
  // behind "N new ↑" goes in first; one the filters hide, or further down than the rows loaded, needs
  // the whole feed; failing that, its own page.
  const wanted = useRef<FeedItem | null>(null)
  const openStory = useCallback(
    (item: FeedItem) => {
      if (openRow(item.id)) return
      wanted.current = item
      if (filtersRef.current.tab !== "elsewhere" && pendingRef.current.some((i) => i.id === item.id)) return flush()
      choose(NO_FILTERS, DEEP_PAGE)
    },
    [choose, flush],
  )
  useEffect(() => {
    const item = wanted.current
    if (!item || loading) return
    wanted.current = null
    if (!openRow(item.id) && !isPreviewRow(item)) window.location.assign(`/item/${item.id}`)
  }, [items, loading])

  // Back at the top: queued rows go in directly.
  useEffect(() => {
    const onScroll = () => {
      setAlert((a) => (a && inView(a.id) ? null : a))
      if (readingFeed()) return
      if (pendingRef.current.length) flush()
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [flush])

  // Nobody has touched the page for a while: close open rows, clear the filters and go back to the
  // top, so a wall display someone scrolled is a wall display again.
  const [epoch, setEpoch] = useState(0)
  const goHome = useCallback(() => {
    const open = document.querySelector('article [aria-expanded="true"]')
    if (window.scrollY < 8 && !open && !isFiltered(filtersRef.current)) return
    // Closes an open menu (Radix listens on the document) and drops the keyboard focus.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    if (debounce.current) clearTimeout(debounce.current)
    setEpoch((n) => n + 1)
    setQuery("")
    if (isFiltered(filtersRef.current)) apply(NO_FILTERS)
    toTop()
  }, [apply])
  useIdle(IDLE_MS, goHome)

  // A link that narrows the feed (a vendor, My stack, a severity) opens at the stories where the
  // header and strip would push them out of sight (phones).
  const opensFiltered = useRef(isFiltered(initial.filters))
  useEffect(() => {
    const stories = document.getElementById(STORIES)
    if (!opensFiltered.current || !stories || window.scrollY > 8) return
    if (stories.getBoundingClientRect().top > window.innerHeight * 0.4) stories.scrollIntoView()
  }, [])

  // Elsewhere: polled every minute like the feed. Items not seen before get the new-row dot
  // (nothing on screen at load does); the rail shows six, the Elsewhere tab all of the week.
  const { dots: elseDots, add: addElseDots, clear: clearElseDot } = useDots()
  const elseSeen = useRef(new Set(initial.elsewhere.map((e) => e.id)))
  useEffect(() => {
    const poll = async () => {
      const next = await getElsewhere(100, 7).catch(() => null)
      if (!next) return
      const fresh = next.filter((e) => !elseSeen.current.has(e.id)).map((e) => e.id)
      fresh.forEach((id) => elseSeen.current.add(id))
      setElsewhere(next)
      addElseDots(fresh)
    }
    return every(LIVE_POLL_MS, poll)
  }, [addElseDots])

  // The slower rail sections.
  useEffect(() => {
    const poll = async () => {
      const [act, kv] = await Promise.allSettled([getVendors("active"), getKev(7)])
      if (act.status === "fulfilled") setVendors(act.value)
      if (kv.status === "fulfilled") setKev(kv.value)
    }
    return every(RAIL_POLL_MS, poll)
  }, [])

  // The condensed bar's counts are 24h numbers, so their filter uses a 24h window; the strip's, 7 days.
  const pick = (what: Parameters<typeof pickCount>[1]) => choose(pickCount(filtersRef.current, what))
  const filtered = isFiltered(filters)
  const words = filterWords(filters, vendors)
  const windowText = filters.severity ? (filters.window === "24h" ? "24 hours" : "7 days") : "14 days"

  const byName = [...vendors].sort((a, b) => a.name.localeCompare(b.name))
  const active = vendors.filter((v) => v.items_7d > 0).slice(0, 5)
  const counts = status?.counts
  const tabs: [WireTab, string][] = stack.length ? [["stack", "My stack"], ...TABS] : TABS

  return (
    <main className="flex-1">
      {/* The header and strip, then the tabs across the whole frame, then the feed. Under 1024px, or on
          any portrait screen, the rail stacks under the feed; landscape from 1024px (wire2) it stands
          beside it, level with the first story, and keeps its place as the feed scrolls. */}
      <div className="wire-frame page-frame pb-24">
        <WireHead board={board} status={status} />
        <TrendStrip
          active={active}
          vendor={filters.vendor}
          onVendor={(vendor) => pick({ vendor })}
          status={status}
          severity={filters.window === "24h" ? "" : filters.severity}
          onSeverity={(severity) => pick({ severity, window: "" })}
        >
          <TraceLine board={board} status={status} vendors={vendors} kev={kev} onOpen={openStory} />
        </TrendStrip>
        {slot &&
          counts &&
          createPortal(
            <>
              <p className="flex min-w-0 items-baseline overflow-hidden text-[13px] leading-5 whitespace-nowrap text-muted">
                <Count
                  n={counts.critical_24h}
                  active={filters.severity === "critical" && filters.window === "24h"}
                  onClick={() => pick({ severity: "critical", window: "24h" })}
                >
                  crit
                </Count>
                <Count
                  n={counts.high_24h}
                  sep="slash"
                  active={filters.severity === "high" && filters.window === "24h"}
                  onClick={() => pick({ severity: "high", window: "24h" })}
                >
                  high
                </Count>
                <Count n={counts.articles_24h} sep="slash">
                  articles
                </Count>
                <Count n={counts.kev_added_7d} sep="dot">
                  KEV
                </Count>
              </p>
              <CompactClock />
            </>,
            slot,
          )}
        {stack.length > 0 && stackCritical === 0 && (
          <p className="mt-8 text-[13px] leading-5 text-muted">Nothing critical in your stack today.</p>
        )}

        {/* Tabs and filters share a line only when the window is wide enough for both; My stack adds a
            tab, so the split moves out. */}
        <div ref={stuckMarker} id={STORIES} className="mt-3 scroll-mt-[calc(var(--bar-h)-1px)]" />
        {/* From 900px the tabs row sticks under the condensed bar; phones keep the space. */}
        <div
          ref={tabsRow}
          className={cn(
            "relative z-[6] flex flex-col-reverse border-b border-rule bg-bg pt-2 min-[900px]:sticky min-[900px]:top-(--bar-h)",
            // Solid over the gutters too, where the rows' red edges scroll under it.
            "md:before:absolute md:before:-inset-x-6 md:before:inset-y-0 md:before:-z-10 md:before:bg-bg",
            stack.length
              ? "min-[1340px]:flex-row min-[1340px]:items-end min-[1340px]:justify-between"
              : "min-[1200px]:flex-row min-[1200px]:items-end min-[1200px]:justify-between",
          )}
        >
          <nav aria-label="Categories" className="-mb-px flex gap-6 overflow-x-auto [scrollbar-width:none]">
            {/* All is lit only when that is what the feed shows; else it is the way back. */}
            {tabs.map(([tab, label]) => {
              const on = tab === "all" ? !filtered : filters.tab === tab
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => choose(pickTab(filtersRef.current, tab))}
                  aria-pressed={on}
                  className={cn(
                    "max-md:tap",
                    "relative shrink-0 pb-[18px] text-[15px] leading-5 whitespace-nowrap outline-none focus-visible:text-fg",
                    on ? "text-fg" : "text-muted hover:text-fg-2",
                  )}
                >
                  {label}
                  {on && <span aria-hidden className="absolute inset-x-0 bottom-[6px] h-px bg-fg" />}
                </button>
              )
            })}
          </nav>
          <div
            className={cn(
              "mb-4 flex items-center gap-5",
              // They filter the feed, so they end where it does.
              stack.length
                ? "min-[1600px]:landscape:mr-[calc(var(--col-gap)+var(--rail-w))] min-[1600px]:landscape:ml-auto"
                : "wide-wire:mr-[calc(var(--col-gap)+var(--rail-w))] wide-wire:ml-auto",
              stack.length
                ? "min-[1340px]:mb-[10px] min-[1340px]:shrink-0"
                : "min-[1200px]:mb-[10px] min-[1200px]:shrink-0",
            )}
          >
            <Select
              value={filters.vendor || ALL_VENDORS}
              onValueChange={(v) => choose(pickVendor(filtersRef.current, v === ALL_VENDORS ? "" : v))}
            >
              <SelectTrigger aria-label="Vendor" className="h-[30px] px-0 text-[15px] max-md:tap">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-80">
                <SelectItem value={ALL_VENDORS}>All vendors</SelectItem>
                {byName.map((v) => (
                  <SelectItem key={v.slug} value={v.slug}>
                    {v.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="search"
              value={query}
              onChange={(e) => onSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && onSearch("")}
              placeholder="Search or CVE ID"
              aria-label="Search headlines or CVE IDs"
              className={cn(
                "h-[30px] min-w-0 flex-1 max-md:h-11",
                stack.length
                  ? "min-[1340px]:w-[180px] min-[1340px]:flex-none"
                  : "min-[1200px]:w-[180px] min-[1200px]:flex-none",
              )}
            />
          </div>
        </div>

        {(alert || pending.length > 0) && (
          // Pinned under the tabs while scrolled; nothing above the viewer moves until asked. A new
          // critical takes the place of the count.
          <div role="status" className="sticky top-[calc(var(--bar-h)+4px)] z-10 flex h-0 justify-center min-[900px]:top-[calc(var(--bar-h)+var(--tabs-h)+4px)]">
            {alert ? (
              <button
                type="button"
                onClick={() => {
                  setAlert(null)
                  openStory(alert)
                }}
                className="max-md:tap mt-2 h-9 max-w-full min-w-0 truncate rounded-control bg-critical px-4 text-[13px] font-medium text-on-critical outline-none hover:underline"
              >
                New critical: {alert.headline}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  document.getElementById(STORIES)?.scrollIntoView()
                  flush()
                }}
                className="max-md:tap mt-2 h-7 rounded-control border border-rule bg-bg px-3 font-mono text-xs text-fg-2 outline-none hover:text-fg focus-visible:text-fg"
              >
                {pending.length} new ↑
              </button>
            )}
          </div>
        )}

        <div className="wire2:flex wire2:items-start wire2:gap-(--col-gap)">
          <div className="@container relative min-w-0 max-w-(--feed-max) flex-1">
            {filters.tab === "elsewhere" ? (
              <ElsewhereList items={elsewhere} dots={elseDots} onSeen={clearElseDot} />
            ) : (
              <>
                <div className={cn(loading && "opacity-60")} aria-busy={loading}>
                  {/* One section per local day of last_event_at (the sort key, also what the age column
                  uses). The day label pins to the top while its rows scroll past; the next day's
                  section pushes it out. Labels are not rows: no dot, not counted, not <article>. */}
                  {(now === null ? [{ key: "all", name: "", date: "", today: true, items }] : groupByDay(items, now)).map(
                    (g, gi) => (
                      <section
                        key={g.key}
                        aria-label={g.name || undefined}
                        className={cn("[&>article:last-child]:border-b-0", gi > 0 && "mt-7")}
                      >
                        {/* Its room before the viewer's day is known, so nothing moves when it comes. */}
                        {now === null && <div className="h-[42px]" />}
                        {g.name && (
                          <div
                            role="separator"
                            aria-label={`${g.name}, ${g.items.length} rows`}
                            className={cn(
                              "sticky top-(--bar-h) z-[5] flex items-center border-t bg-bg py-2.5 text-[13px] leading-5 min-[900px]:top-[calc(var(--bar-h)+var(--tabs-h))]",
                              // Solid across the feed and the gutters an open row's band reaches into,
                              // with a rule under it, so rows scroll cleanly beneath the label.
                              "-mx-4 border-b border-b-rule px-4 md:-mx-6 md:px-6",
                              // The tabs row's rule is already right above the first label.
                              gi === 0 ? "border-transparent" : "border-rule",
                            )}
                          >
                            <span className="font-semibold text-fg-2">{g.name}</span>
                            <span className="text-dim-text">
                              {g.name !== g.date && <>&nbsp;· {g.date}</>}&nbsp;· {g.items.length}{" "}
                              {g.items.length === 1 ? "item" : "items"}
                            </span>
                          </div>
                        )}
                        {g.items.map((item) => (
                          <FeedRow
                            // A new epoch (the page went home) starts every row closed.
                            key={`${epoch}-${item.id}`}
                            item={item}
                            fresh={fresh.has(item.id)}
                            dot={dots.get(item.id)}
                            onSeen={() => clearDot(item.id)}
                            sized
                            clockAge={!g.today}
                            inStack={filters.tab !== "stack" && !!item.vendor && stack.includes(item.vendor.slug)}
                          />
                        ))}
                      </section>
                    ),
                  )}
                </div>
                {/* What the feed is narrowed to, and the way out, on the first day label's line (phones:
                    the way out). Outside the label, whose role hides what is in it, and after it, so it is on top. */}
                {filtered && now !== null && items.length > 0 && (
                  <p className="absolute top-0 right-0 z-[5] flex h-[42px] items-center gap-3 text-[13px] leading-5">
                    <span role="status" className="text-muted max-md:sr-only">
                      {words}
                      {!loading && ` · ${total} in ${windowText}`}
                    </span>
                    <ClearFilters onClick={() => choose(NO_FILTERS)}>Clear</ClearFilters>
                  </p>
                )}

                {failed && items.length === 0 ? (
                  <p className="py-10 text-[15px] text-muted">
                    The feed is unreachable right now. It retries on the next refresh.
                  </p>
                ) : items.length === 0 ? (
                  <p role="status" className="py-10 text-[15px] text-muted">
                    {loading ? (
                      // Its line is kept while the next list is on its way.
                      <>&nbsp;</>
                    ) : filtered ? (
                      <>
                        Nothing for {words} in the last {windowText}.{" "}
                        <ClearFilters onClick={() => choose(NO_FILTERS)}>Show everything</ClearFilters>
                      </>
                    ) : (
                      <>Nothing here in the last {windowText}.</>
                    )}
                  </p>
                ) : (
                  <div className="flex items-baseline justify-between pt-6 text-[15px]">
                    <span className="text-muted">
                      {items.length} of {total} in the last {windowText}
                    </span>
                    {items.length < total && (
                      <button
                        type="button"
                        onClick={showMore}
                        className="max-md:tap text-fg-2 outline-none hover:text-fg focus-visible:text-fg"
                      >
                        Show more
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <aside
            aria-label="Context"
            data-chrome
            ref={rail}
            className="@container mt-16 text-[13px] rail-stick wire2:mt-[42px] wire2:w-(--rail-w) wire2:shrink-0"
          >
            <div className="flex max-w-[640px] flex-col gap-7 wire2:max-w-none wire2:pt-3">
              <KevByVendor kev={kev} query={prefs.query()} />
              <Services data={services} />
              <Elsewhere
                elsewhere={elsewhere}
                dots={elseDots}
                onSeen={clearElseDot}
                onMore={() => {
                  choose(pickTab(filtersRef.current, "elsewhere"))
                  document.getElementById(STORIES)?.scrollIntoView()
                }}
              />
            </div>
          </aside>
        </div>
        <div data-chrome className="mt-16 flex items-baseline gap-6">
          <SiteFooter className="min-w-0 flex-1">
            <SourcesLine status={status} />
          </SiteFooter>
          {/* Under 900px the condensed bar has no room for the theme picker, so it is here. */}
          <div className="min-[900px]:hidden">
            <ThemePicker />
          </div>
        </div>
      </div>
    </main>
  )
}

function ClearFilters({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="max-md:tap cursor-pointer text-fg-2 underline decoration-outline-medium underline-offset-4 outline-none hover:text-fg hover:decoration-fg focus-visible:text-fg focus-visible:decoration-fg"
    >
      {children}
    </button>
  )
}

function Count({
  n,
  sep,
  active = false,
  onClick,
  children,
}: {
  n: number
  /** Before this count: "/" between the 24h counts, "·" before the weekly one. */
  sep?: "slash" | "dot"
  active?: boolean
  /** Critical and high filter the wire to that severity over the last 24h; again clears it. */
  onClick?: () => void
  children: ReactNode
}) {
  // Desktop: "/" between counts, as in wire.png. Narrow screens wrap, so they use a gap instead.
  const body = (
    <>
      <span className="text-fg">{n}</span> {children}
    </>
  )
  return (
    <span className="whitespace-nowrap">
      {sep && (
        <span
          aria-hidden
          className={cn("hidden md:inline", sep === "slash" ? "mx-[13px] text-outline-medium" : "mx-2 text-dim-text")}
        >
          {sep === "slash" ? "/" : "·"}
        </span>
      )}
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          aria-pressed={active}
          title={active ? "Clear the severity filter" : "Show this severity over the last 24 hours"}
          className={cn(
            "max-md:tap",
            "relative outline-none hover:text-fg-2 focus-visible:text-fg-2",
            active && "after:absolute after:inset-x-0 after:-bottom-1 after:h-px after:bg-fg",
          )}
        >
          {body}
        </button>
      ) : (
        body
      )}
    </span>
  )
}
