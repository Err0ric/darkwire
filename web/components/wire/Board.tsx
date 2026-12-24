"use client"

import Link from "next/link"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react"
import { cn } from "cn"

import { BAR_FILL, VendorMark } from "@/components/FeedRow"
import { byImpact, isImpacted } from "@/components/ServiceBits"
import { Wordmark } from "@/components/Wordmark"
import type { useBoard } from "@/components/wire/useBoard"
import type { FeedItem, KevRow, ServicesOut, Status, VendorOut } from "@/lib/api"
import { deadline, kevByVendor, span, todayCounts, TRACE, traceOf } from "@/lib/board"
import { useClock, useMinuteClock, utcHHMM } from "@/lib/clock"
import { usePrefs } from "@/lib/prefs"
import { lastSyncAt, syncState } from "@/lib/sync"
import { age } from "@/lib/time"

import css from "./board.module.css"

const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" } as const
// Rendered; the column shows as many as fit (board.module.css) and the rest are made inert.
const LATEST = 24

/** Anchor ids of the page below the board; the menu and the red strip scroll to them. */
export const SECTIONS = { stories: "stories", cves: "cves", trending: "trending", services: "services" } as const

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

/** Scrolls without touching the URL, so a reload or a wall display starts on the board again. */
export function scrollToSection(id: string | null) {
  const behavior = calm() ? "auto" : "smooth"
  if (id === null) window.scrollTo({ top: 0, behavior })
  else document.getElementById(id)?.scrollIntoView({ behavior })
}

/** The wire's first screen, readable across a room and complete with nobody touching it: what is
 * critical or exploited with CISA's date, the latest stories, the last 24 hours as a trace, and
 * one quiet line each for trending vendors, new KEV entries and services. It fills the window at
 * any size (sizes are in --b, a 192nd of a 16:9 screen's width; board.module.css). */
export function Board({
  board,
  status,
  vendors,
  kev,
  services,
}: {
  board: ReturnType<typeof useBoard>
  status: Status | null
  vendors: VendorOut[]
  kev: KevRow[]
  services: ServicesOut | null
}) {
  const prefs = usePrefs()
  const { held, latest, now, local, checkedAt, checks, failed, arrived } = board
  const today = local ? todayCounts(latest, now) : null
  const newest = latest[0]?.last_event_at ?? null

  const heldList = useRef<HTMLOListElement>(null)
  const latestList = useRef<HTMLOListElement>(null)
  useSlide(heldList, held.rows.map((i) => i.cve_id ?? i.id).join())
  useSlide(latestList, latest.map((i) => i.id).join())
  useFits(latestList, latest)

  const jump = (id: string) => ({
    href: `#${id}`,
    onClick: (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return
      e.preventDefault()
      scrollToSection(id)
    },
  })

  return (
    <section aria-label="Board" className={css.board}>
      <div className={css.frame}>
        <header className={css.head}>
          <h1 className="sr-only">The wire</h1>
          <Link href={`/${prefs.query()}`} aria-label="darkwire.tech" className={css.mark}>
            <Wordmark state={status || failed ? syncState(status, failed, now) : null} className={css.word} />
          </Link>
          <nav aria-label="Main" data-chrome className={css.menu}>
            <a {...jump(SECTIONS.stories)}>All stories</a>
            <a {...jump(SECTIONS.cves)}>CVEs</a>
            <a {...jump(SECTIONS.trending)}>Trending</a>
            <a {...jump(SECTIONS.services)}>Services</a>
          </nav>
          <p className={css.counts}>
            {today && (
              <>
                <b>{today.stories}</b> {today.stories === 1 ? "story" : "stories"} today, <b>{today.critical}</b> critical
              </>
            )}
          </p>
          <BoardClock />
        </header>

        <div className={css.main}>
          <section aria-labelledby="board-held" className={css.held}>
            <h2 id="board-held">
              Critical and exploited{" "}
              <span>{held.total > held.rows.length ? `${held.rows.length} of ${held.total}` : held.total}</span>
            </h2>
            {held.rows.length > 0 ? (
              <ol ref={heldList}>
                {held.rows.map((item, i) => (
                  <HeldRow key={item.cve_id ?? item.id} item={item} lead={i === 0} hit={arrived.has(item.id)} now={now} local={local} />
                ))}
              </ol>
            ) : (
              <p className={css.none}>{failed ? "The feed is unreachable right now." : "Nothing critical in the last 48 hours."}</p>
            )}
          </section>

          <section aria-labelledby="board-latest" className={css.latest}>
            <h2 id="board-latest">
              Latest
              <a {...jump(SECTIONS.stories)} data-chrome>
                All stories
              </a>
            </h2>
            <div className={css.fit}>
              <ol ref={latestList}>
                {latest.slice(0, LATEST).map((item) => (
                  <LatestRow key={item.id} item={item} now={local ? now : null} />
                ))}
              </ol>
            </div>
          </section>
        </div>

        <section aria-label="Last 24 hours" className={css.line}>
          <Pulse newest={newest} checkedAt={checkedAt} failed={failed} status={status} />
          <TraceLine items={latest} now={now} local={local} checks={checks} />
        </section>

        <footer className={css.foot}>
          <Quiet vendors={vendors} kev={kev} services={services} />
        </footer>
      </div>
    </section>
  )
}

/** "9:24 PM  Wed Dec 23  05:24 UTC", on the viewer's own clock format. */
function BoardClock() {
  const now = useMinuteClock()
  const parts = now ? new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).formatToParts(now) : []
  const period = parts.find((p) => p.type === "dayPeriod")?.value
  const time = parts
    .filter((p) => p.type !== "dayPeriod")
    .map((p) => p.value)
    .join("")
    .trim()
  return (
    <p className={css.clock}>
      <time dateTime={now?.toISOString()}>{time}</time>
      {period && <small>{period}</small>}
      {now && (
        <span>
          {now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }).replace(",", "")}
          <i>{utcHHMM(now)} UTC</i>
        </span>
      )}
    </p>
  )
}

function HeldRow({ item, lead, hit, now, local }: { item: FeedItem; lead: boolean; hit: boolean; now: number; local: boolean }) {
  const due = deadline(item, now, local)
  const outlets = item.sources.slice(0, 2).map((s) => s.name)
  return (
    <li data-slide={item.cve_id ?? item.id} className={cn(css.row, lead && css.lead, hit && css.hit)}>
      <VendorMark item={item} className={css.icon} />
      <div className={css.text}>
        <p className={css.title}>
          <a href={item.primary_url} {...EXTERNAL}>
            {item.headline}
          </a>
        </p>
        {lead && item.summary && <p className={css.summary}>{item.summary}</p>}
        <p className={css.meta}>
          {outlets.length ? outlets.join(", ") : "NVD"}
          {item.sources.length > 2 && ` +${item.sources.length - 2}`}
          {item.cve_id && <span>{item.cve_id}</span>}
        </p>
      </div>
      <p className={cn(css.due, due.urgent && css.urgent)}>
        <b>{due.text}</b> <span>{due.note}</span>
      </p>
      <div className={css.score}>
        {item.cvss !== null && (
          <>
            <strong>{item.cvss.toFixed(1)}</strong>
            <span role="img" aria-label={`CVSS ${item.cvss}`} className={css.bar}>
              {Array.from({ length: 10 }, (_, i) => (
                <i key={i} className={i < Math.round(item.cvss ?? 0) ? cn(css.on, (item.severity && BAR_FILL[item.severity]) || "bg-medium") : "bg-rule"} />
              ))}
            </span>
          </>
        )}
      </div>
    </li>
  )
}

function LatestRow({ item, now }: { item: FeedItem; now: number | null }) {
  // The newest stories are the brightest; they step down through the text tokens as they age.
  const hours = now === null ? 0 : (now - Date.parse(item.last_event_at)) / 3_600_000
  return (
    <li data-slide={item.id} className={cn(css.story, hours < 3 ? css.now : hours < 8 ? css.recent : css.older)}>
      <time dateTime={item.last_event_at}>{now === null ? "" : age(item.last_event_at, now)}</time>
      <div>
        <p>
          <a href={item.primary_url} {...EXTERNAL}>
            {item.headline}
          </a>
        </p>
        <span>
          {item.sources[0]?.name ?? "NVD"}
          {item.cvss !== null && <b className={item.cvss >= 7 && !item.stale ? "text-critical-text" : undefined}>{item.cvss.toFixed(1)}</b>}
        </span>
      </div>
    </li>
  )
}

/** "Quiet for 6h 24m, checked 12 seconds ago": that nothing moved is itself the news, and the
 * second half says the page is alive. Ticks on its own, so the board does not re-render. */
function Pulse({ newest, checkedAt, failed, status }: { newest: string | null; checkedAt: number; failed: boolean; status: Status | null }) {
  const clock = useClock()
  if (!clock) return <p className={css.pulse}>&nbsp;</p>
  const now = clock.getTime()
  const quiet = newest ? now - Date.parse(newest) : null
  const seconds = Math.max(0, Math.round((now - checkedAt) / 1000))
  const synced = lastSyncAt(status)
  const stalled = !failed && (status?.sync.last_ok === false || syncState(status, false, now) === "stale")
  return (
    <p className={css.pulse}>
      {quiet !== null && <>{quiet >= 3_600_000 ? `Quiet for ${span(quiet)}` : `Last story ${span(quiet)} ago`} </>}
      {failed ? (
        <span className={css.alarm}>Feed unreachable, trying again every minute</span>
      ) : stalled && synced ? (
        <span className={css.alarm}>Sources last read {span(now - synced)} ago</span>
      ) : (
        <span>{seconds < 2 ? "checked just now" : seconds < 120 ? `checked ${seconds} seconds ago` : `checked ${span(seconds * 1000)} ago`}</span>
      )}
    </p>
  )
}

/** The last 24 hours, one spike per story, red and named where the board holds it. A bright pulse
 * runs along it once per check (every minute), so an idle wall still shows a heartbeat. */
function TraceLine({ items, now, local, checks }: { items: FeedItem[]; now: number; local: boolean; checks: number }) {
  const box = useRef<HTMLDivElement>(null)
  // Drawn at its real width in board units, so text keeps its size on any screen shape.
  const [size, setSize] = useState({ ...TRACE.board, width: 1824 })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      const unit = parseFloat(getComputedStyle(el).fontSize) || 10
      const phone = el.clientWidth / unit < 76
      setSize({ ...(phone ? TRACE.phone : TRACE.board), width: Math.max(200, Math.round((el.clientWidth / unit) * 10)) })
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const trace = useMemo(() => traceOf(items, now, size, local), [items, now, size, local])
  const end = size.width - size.end
  const hourName = (hour: number) => new Intl.DateTimeFormat([], { hour: "numeric" }).format(new Date(2026, 0, 1, hour))
  return (
    <div ref={box} className={css.trace}>
      <svg role="img" aria-label="Stories over the last 24 hours" viewBox={`0 0 ${size.width} ${size.height}`} fontSize={size.font}>
        <path d={trace.line} className={css.base} />
        <path d={trace.hot} className={css.hot} />
        <path key={checks} d={trace.line} pathLength={1000} className={css.beat} />
        {trace.ticks.map((t) => (
          <g key={t.x}>
            <path d={`M${t.x} ${size.base + size.font / 2}v${size.font / 3}`} className={css.tick} />
            <text x={t.x} y={size.base + size.font * 2} textAnchor="middle" className={css.hour}>
              {hourName(t.hour)}
            </text>
          </g>
        ))}
        {trace.labels.map((l) => (
          <g key={`${l.text}-${l.x}`}>
            {l.from !== null && <path d={`M${l.x + 1} ${l.from}V${l.y + 4}`} className={css.tick} />}
            <text x={l.x} y={l.y} textAnchor={l.left ? "end" : "start"} className={css.name}>
              {l.text}
            </text>
          </g>
        ))}
        <circle cx={end} cy={size.base} r={size.font * 0.3} className={css.dot} />
        <text x={end + size.font * 0.85} y={size.base + size.font * 0.34} className={css.hour}>
          now
        </text>
      </svg>
    </div>
  )
}

/** The three lines at the bottom: trending vendors, vendors with several new KEV entries, services. */
function Quiet({ vendors, kev, services }: { vendors: VendorOut[]; kev: KevRow[]; services: ServicesOut | null }) {
  const groups = kevByVendor(kev).sort((a, b) => b.rows.length - a.rows.length)
  const several = groups.filter((g) => g.rows.length > 1).slice(0, 4)
  const named = several.length ? several : groups.slice(0, 4)
  const others = groups.length - named.length
  const impacted = (services?.services ?? []).filter(isImpacted).sort(byImpact)
  const worst = impacted[0]
  const fine = (services?.services.length ?? 0) - impacted.length
  return (
    <>
      {vendors.length > 0 && (
        <p>
          <b>Trending this week</b>
          {vendors.map((v) => (
            <span key={v.slug}>
              {v.name} {v.items_7d}
            </span>
          ))}
        </p>
      )}
      {services && (
        <p className={css.services}>
          {worst ? (
            <>
              <i className={worst.state === "major" ? "bg-critical" : "bg-degraded"} />
              <b>
                {worst.name} {worst.state === "major" ? "down" : "degraded"}
                {impacted.length > 1 && `, ${impacted.length - 1} more`}
              </b>
              <span>{fine} other services normal</span>
            </>
          ) : (
            <span>All {fine} services normal</span>
          )}
        </p>
      )}
      {named.length > 0 && (
        <p>
          <b>Newly exploited</b>
          {named.map((g) => (
            <span key={g.vendor}>
              {g.vendor} {g.rows.length}
            </span>
          ))}
          {others > 0 && (
            <span>
              {others} {others === 1 ? "other" : "others"}
            </span>
          )}
        </p>
      )}
    </>
  )
}

/** When a list changes, rows slide from where they were and new ones drop in. Nothing on the first
 * render, nothing under reduced motion. */
function useSlide(ref: RefObject<HTMLElement | null>, order: string) {
  const before = useRef<Map<string, number> | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const was = before.current
    const at = new Map<string, number>()
    const still = !was || calm()
    for (const row of el.querySelectorAll<HTMLElement>("[data-slide]")) {
      const key = row.dataset.slide ?? ""
      at.set(key, row.offsetTop)
      if (still) continue
      const from = was.get(key)
      if (from === undefined) {
        row.animate([{ opacity: 0, transform: "translateY(-16px)" }, { opacity: 1, transform: "none" }], { duration: 700, easing: "ease-out" })
      } else if (from !== row.offsetTop) {
        row.animate([{ transform: `translateY(${from - row.offsetTop}px)` }, { transform: "none" }], { duration: 900, easing: "cubic-bezier(.3,.8,.3,1)" })
      }
    }
    before.current = at
  }, [ref, order])
}

/** Rows that do not fit wrap into a second column outside the box (CSS): out of sight, so they are
 * also taken out of the tab order and the accessibility tree. */
function useFits(ref: RefObject<HTMLElement | null>, rows: unknown) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => {
      for (const row of el.children) if (row instanceof HTMLElement) row.inert = row.offsetLeft - el.offsetLeft > 8 || row.offsetTop >= el.clientHeight
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref, rows])
}
