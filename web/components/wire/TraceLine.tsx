"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { cn } from "cn"

import type { useBoard } from "@/components/wire/useBoard"
import { getCves, type FeedItem, type KevRow, type Status, type VendorOut } from "@/lib/api"
import { isHeld, span, spikeNamer, TRACE, traceOf } from "@/lib/board"
import { useClock } from "@/lib/clock"
import { lastSyncAt, syncState } from "@/lib/sync"
import { age } from "@/lib/time"

import css from "./trace.module.css"

// TEMPORARY, while the layout is picked: the line's words under it in the tabs row, or right of it.
export const UNDER = process.env.NEXT_PUBLIC_LAYOUT === "under"

/** The 24-hour line's words again, for the end of the tabs row under it (the line keeps its own for
 * screen readers). Gone once that row sticks to the top and the line is off screen. */
export function TraceWords({ board, status }: { board: ReturnType<typeof useBoard>; status: Status | null }) {
  return (
    <div aria-hidden className="mb-[15px] hidden w-(--rail-w) shrink-0 items-baseline justify-end gap-4 text-[13px] leading-5 wide-wire:flex wire-stuck:invisible">
      <span className="text-[15px] font-medium whitespace-nowrap text-fg">Last 24 hours</span>
      <Checked checkedAt={board.checkedAt} failed={board.failed} status={status} />
    </div>
  )
}

/** The last 24 hours, one spike per story. Red: critical, KEV or exploited, named by vendor (or not at all) and
 * taller the more stories that vendor has. The pointer or keyboard focus shows a spike's
 * story and CVE; a click opens it in the feed (`onOpen`). Two stories too close to click apart share
 * a target, which opens the taller one: in the feed they are neighbors anyway. */
export function TraceLine({
  board,
  status,
  vendors,
  kev,
  onOpen,
}: {
  board: ReturnType<typeof useBoard>
  status: Status | null
  vendors: VendorOut[]
  kev: KevRow[]
  onOpen: (item: FeedItem) => void
}) {
  const { latest, now, checkedAt, checks, failed } = board
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ ...TRACE.wide, width: 560 })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setSize({ ...(window.innerWidth < 768 ? TRACE.phone : TRACE.wide), width: Math.max(200, el.clientWidth) })
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const byCve = useCveVendors(latest, kev)
  const nameOf = useMemo(() => spikeNamer(latest, vendors, byCve), [latest, vendors, byCve])
  const trace = useMemo(() => traceOf(latest, now, size, nameOf), [latest, now, size, nameOf])
  const [over, setOver] = useState<number | null>(null)
  const hit = over === null ? undefined : trace.hits[over]
  const story = hit?.items[0]
  const who = story && isHeld(story) ? nameOf(story) : null
  const end = size.width - size.end
  // The tooltip starts at its spike, less whatever would push its 420px past the drawing.
  const slack = Math.max(0, size.width - 420)

  return (
    <section aria-labelledby="trace-title">
      <div
        data-trace-head
        className={cn(
          "flex items-baseline justify-between gap-4 text-[13px] leading-5 min-[1280px]:justify-end",
          UNDER && "wide-wire:sr-only",
        )}
      >
        <h2 id="trace-title" className="text-[15px] font-medium whitespace-nowrap text-fg">
          Last 24 hours
        </h2>
        <Checked checkedAt={checkedAt} failed={failed} status={status} />
      </div>
      <div ref={box} data-trace className="relative" style={{ height: size.height }}>
        {trace.hits.map((h, i) => (
          <button
            key={h.items[0].id}
            type="button"
            data-item={h.items[0].id}
            data-spike={isHeld(h.items[0]) ? "red" : "gray"}
            aria-label={[isHeld(h.items[0]) && nameOf(h.items[0]).name, h.items[0].headline].filter(Boolean).join(": ")}
            // The red ones are in the tab order; every other story is a row of the feed.
            tabIndex={isHeld(h.items[0]) ? 0 : -1}
            style={{ left: h.from, width: h.width, top: size.height - 40 }}
            className={cn("absolute -bottom-2 cursor-pointer outline-offset-[-1px]", i === over && "bg-surface")}
            onClick={() => onOpen(h.items[0])}
            onPointerEnter={() => setOver(i)}
            onPointerLeave={() => setOver(null)}
            onFocus={() => setOver(i)}
            onBlur={() => setOver(null)}
          />
        ))}
        <svg role="img" aria-label="Stories over the last 24 hours" viewBox={`0 0 ${size.width} ${size.height}`} className={cn(css.svg, "pointer-events-none relative")} fontSize={size.font}>
          <path d={trace.line} className={css.line} />
          <path d={trace.hot} className={css.hot} />
          {trace.labels.map((l) => (
            <g key={`${l.text}-${l.x}`}>
              {l.from !== null && <path d={`M${l.left ? l.x - 1 : l.x + 1} ${l.from}V${l.y + 4}`} className={css.lead} />}
              {/* The name belongs to its spike: same click, same tooltip. The spike's own button is
                  what the keyboard reaches. */}
              <text
                x={l.x}
                y={l.y}
                textAnchor={l.left ? "end" : "start"}
                className={cn("pointer-events-auto cursor-pointer font-medium", l.hit === over ? "fill-critical-text" : "fill-fg")}
                onClick={() => onOpen(trace.hits[l.hit].items[0])}
                onPointerEnter={() => setOver(l.hit)}
                onPointerLeave={() => setOver(null)}
              >
                {l.text}
              </text>
            </g>
          ))}
          <circle key={checks} cx={end} cy={size.base} r={3.5} className={cn("fill-critical", css.beat)} />
          <text x={end + 9} y={size.base + 4} className="fill-muted">
            now
          </text>
        </svg>
        {hit && story && (
          <div
            data-trace-tip
            aria-hidden
            className="pointer-events-none absolute top-full z-20 mt-2.5 w-max max-w-[min(420px,calc(100vw-32px))] rounded-control border border-rule bg-surface px-3 py-2 text-[13px] leading-[18px] text-fg"
            style={hit.x > size.width / 2 ? { right: Math.min(size.width - hit.x, slack) } : { left: Math.min(hit.x, slack) }}
          >
            {story.headline}
            <p className="mt-1 font-mono text-xs text-muted">
              {[
                story.cve_id,
                story.cvss?.toFixed(1),
                who?.name && story.vendor ? `${who.name}, ${who.stories} ${who.stories === 1 ? "story" : "stories"} this week` : null,
                `${age(story.last_event_at, now)} ago`,
                hit.items.length > 1 ? `${hit.items.length - 1} more here` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

/** Vendor by CVE: CISA's for this week's KEV entries, and for a red story that has neither that nor a
 * vendor of its own, the one on its CVE's record (NVD, the CNA), looked up once each. */
function useCveVendors(latest: FeedItem[], kev: KevRow[]): ReadonlyMap<string, string> {
  const [found, setFound] = useState<ReadonlyMap<string, string>>(new Map())
  const asked = useRef(new Set<string>())
  const listed = useMemo(() => new Map(kev.flatMap((k) => (k.vendor ? [[k.cve_id, k.vendor] as const] : []))), [kev])
  useEffect(() => {
    for (const { cve_id: id, vendor, ...item } of latest) {
      if (!id || vendor || listed.has(id) || asked.current.has(id) || !isHeld(item)) continue
      asked.current.add(id)
      getCves({ q: id, limit: 5 })
        .then((rows) => {
          const name = rows.find((r) => r.id === id)?.vendor_name
          if (name) setFound((prev) => new Map(prev).set(id, name))
        })
        .catch(() => asked.current.delete(id))
    }
  }, [latest, listed])
  return useMemo(() => new Map([...found, ...listed]), [found, listed])
}

/** "checked 12 seconds ago": says the page is alive while nothing happens, and in red when the feed
 * or its sources have stopped. Ticks on its own, so nothing else re-renders. */
function Checked({ checkedAt, failed, status }: { checkedAt: number; failed: boolean; status: Status | null }) {
  const clock = useClock()
  if (!clock) return null
  const now = clock.getTime()
  const seconds = Math.max(0, Math.round((now - checkedAt) / 1000))
  const synced = lastSyncAt(status)
  const stalled = !failed && (status?.sync.last_ok === false || syncState(status, false, now) === "stale")
  if (failed) return <p className="text-critical-text">Feed unreachable, trying again every minute</p>
  if (stalled && synced) return <p className="text-critical-text">Sources last read {span(now - synced)} ago</p>
  return (
    <p className="truncate text-dim-text tabular-nums">
      {seconds < 2 ? "checked just now" : seconds < 120 ? `checked ${seconds} seconds ago` : `checked ${span(seconds * 1000)} ago`}
    </p>
  )
}
