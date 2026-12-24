"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import { cn } from "cn"
import { ChevronRight } from "lucide-react"

import { UNDER } from "@/components/wire/TraceLine"
import type { ElsewhereItem, KevRow, Severity, Status, VendorOut } from "@/lib/api"
import { kevByVendor } from "@/lib/board"
import { NewDot, type DotState } from "@/lib/dots"
import { age, useNow } from "@/lib/time"

const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" } as const
const ELSEWHERE_SHOWN = 6

function Section({
  title,
  aside,
  children,
  className,
}: {
  title: string
  aside?: string
  children: ReactNode
  className?: string
}) {
  return (
    <section className={className}>
      <div className="flex items-baseline justify-between">
        <h2 className="text-[13px] font-medium text-fg-2">{title}</h2>
        {aside && <span className="text-[11px] min-[2200px]:text-[12px] text-dim-text">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

// Model not usable (no key, bad key, out of quota, failing): new rows arrive without summaries.
const SUMMARIES_PAUSED: ReadonlySet<string> = new Set(["no_key", "auth_failing", "quota", "error"])

/** The six most recent Elsewhere items: headline (2 lines) over "source · age · topic"; new ones get
 * the new-row dot. "+ N more" opens the wire's Elsewhere tab (all of the last 7 days). */
export function Elsewhere({
  elsewhere,
  dots,
  onSeen,
  onMore,
}: {
  elsewhere: ElsewhereItem[]
  dots?: ReadonlyMap<number, DotState>
  onSeen?: (id: number) => void
  onMore?: () => void
}) {
  const now = useNow()
  const more = elsewhere.length - ELSEWHERE_SHOWN
  const shown = elsewhere.slice(0, ELSEWHERE_SHOWN)
  // The subtitle: this week's three most common topics.
  const counts = new Map<string, number>()
  for (const e of elsewhere) if (e.topic) counts.set(e.topic, (counts.get(e.topic) ?? 0) + 1)
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([t]) => t)
  return (
    <Section title="Elsewhere" aside={top.length ? top.join(" · ") : undefined}>
      <ul className="mt-1.5">
        {shown.map((e) => {
          const dot = dots?.get(e.id)
          return (
            <li key={e.id} className="relative -mx-2 px-2 py-1.5 hover:bg-surface">
              {dot && <NewDot state={dot} className="top-[12px] -left-[7px]" />}
              <a
                href={e.url}
                {...EXTERNAL}
                onClick={() => onSeen?.(e.id)}
                className="max-md:tap line-clamp-2 leading-[18px] text-fg-2 outline-none hover:text-fg hover:underline focus-visible:underline"
              >
                {e.headline}
              </a>
              <p className="text-[11px] leading-4 text-dim-text min-[2200px]:text-[12px]">
                {e.source}
                {e.published_at && now !== null && <> · {age(e.published_at, now)}</>}
                {e.topic && <span className="font-mono text-[11px]"> · {e.topic}</span>}
              </p>
            </li>
          )
        })}
        {elsewhere.length === 0 && <li className="text-dim-text">Nothing yet.</li>}
        {onMore && more > 0 && (
          <li>
            <button
              type="button"
              onClick={onMore}
              className="max-md:tap text-dim-text outline-none hover:text-fg-2 focus-visible:text-fg-2"
            >
              + {more} more
            </button>
          </li>
        )}
      </ul>
    </Section>
  )
}

/** The strip above the feed: the week's most active vendors and its severities as two lines of counts,
 * with the last 24 hours (`children`) beside them from 1280px. Vendors and severities filter the feed
 * below (the active one is underlined; again clears it). On a phone each line scrolls sideways. */
export function TrendStrip({
  active,
  vendor,
  onVendor,
  status,
  severity,
  onSeverity,
  children,
}: {
  active: VendorOut[]
  vendor: string
  onVendor: (slug: string) => void
  status: Status | null
  /** The feed's 7-day ?severity= filter. */
  severity: Severity | ""
  onSeverity: (s: Severity) => void
  /** The 24-hour line. */
  children?: ReactNode
}) {
  const counts = status?.counts
  const week: [key: Severity, label: string, n: number][] = counts
    ? [
        ["critical", "Critical", counts.critical_7d],
        ["high", "High", counts.high_7d],
        ["medium", "Medium", counts.medium_7d],
        ["low", "Low", counts.low_7d],
      ]
    : []
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-y-3 pt-5 md:pt-6 min-[1280px]:grid-cols-[minmax(0,auto)_minmax(360px,38%)] min-[1280px]:items-end min-[1280px]:justify-between min-[1280px]:gap-x-12",
        UNDER
          ? "min-[1700px]:grid-cols-[minmax(0,auto)_29%] min-[2200px]:grid-cols-[minmax(0,auto)_26%]"
          : "wide-wire:grid-cols-[minmax(0,auto)_44%] min-[1700px]:grid-cols-[minmax(0,auto)_39%] min-[2200px]:grid-cols-[minmax(0,auto)_34%]",
      )}
    >
      <div className="min-w-0 md:space-y-2">
        <CountLine id="trending-title" title="Trending">
          {active.map((v) => (
            <Count
              key={v.slug}
              label={v.name}
              n={v.items_7d}
              on={vendor === v.slug}
              title={vendor === v.slug ? "Clear the vendor filter" : `Show only ${v.name}`}
              onClick={() => onVendor(v.slug)}
            />
          ))}
          {active.length === 0 && <li className="text-dim-text">No tagged rows this week.</li>}
        </CountLine>
        {week.length > 0 && (
          <CountLine id="severity-title" title="Severity">
            {week.map(([key, label, n]) => (
              <Count
                key={key}
                label={label}
                n={n}
                red={key === "critical" && n > 0}
                on={severity === key}
                title={severity === key ? "Clear the severity filter" : `Show ${label.toLowerCase()} rows from the last 7 days`}
                onClick={n > 0 ? () => onSeverity(key) : undefined}
              />
            ))}
          </CountLine>
        )}
      </div>
      <div className={cn("min-w-0", !UNDER && TRACE_BESIDE)}>{children}</div>
    </div>
  )
}

// The 24-hour line's words stand right of it, on the same two lines as the counts.
const TRACE_BESIDE =
  "wide-wire:[&>section]:grid wide-wire:[&>section]:grid-cols-[minmax(0,1fr)_10.5rem] wide-wire:[&>section]:items-end wide-wire:[&_[data-trace-head]]:order-1 wide-wire:[&_[data-trace-head]]:flex-col wide-wire:[&_[data-trace-head]]:items-end wide-wire:[&_[data-trace-head]]:gap-2 wide-wire:[&_[data-trace-head]]:leading-6"

function CountLine({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={id}
      className="flex items-baseline text-[15px] leading-6 max-md:-mr-4 max-md:overflow-x-auto max-md:pr-4 max-md:text-[13px] max-md:leading-11 max-md:[scrollbar-width:none]"
    >
      <h2 id={id} className="shrink-0 font-medium whitespace-nowrap text-fg max-md:pr-4 md:w-44">
        {title}
        <span className="max-md:sr-only"> this week</span>
      </h2>
      <ul className="flex gap-x-4 md:flex-wrap md:gap-x-7">{children}</ul>
    </section>
  )
}

function Count({
  label,
  n,
  red = false,
  on,
  title,
  onClick,
}: {
  label: string
  n: number
  red?: boolean
  on: boolean
  title: string
  /** None: nothing to show for it, so it is not a button. */
  onClick?: () => void
}) {
  const body = (
    <>
      <span className={cn(on ? "text-fg underline underline-offset-4" : onClick ? "text-muted group-hover:text-fg group-focus-visible:text-fg" : "text-dim-text")}>{label}</span>{" "}
      <span className={cn("ml-0.5 font-mono", red ? "text-critical-text" : onClick ? "text-fg" : "text-dim-text")}>{n}</span>
    </>
  )
  return (
    <li className="shrink-0 whitespace-nowrap">
      {onClick ? (
        <button type="button" onClick={onClick} aria-pressed={on} title={title} className="group cursor-pointer">
          {body}
        </button>
      ) : (
        <span>{body}</span>
      )}
    </li>
  )
}

/** Scroll to a row on the current wire view, expand it and put the focus on it. False when the row
 * is not on this view. */
export function openRow(itemId: number): boolean {
  const row = document.getElementById(`row-${itemId}`)
  if (!row) return false
  row.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click()
  row.querySelector<HTMLElement>('[role="group"], a')?.focus({ preventScroll: true })
  row.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
  return true
}

const MINI_FILL: Partial<Record<Severity, string>> = {
  critical: "bg-critical",
  high: "bg-accent",
  medium: "bg-medium",
  low: "bg-dim",
}

/** CVSS score in mono with a 5-cell bar (one cell per 2 points), colored by severity; an
 * unscored CVE keeps the space so the rows line up. */
function MiniScore({ cvss, severity }: { cvss: number | null; severity: Severity | null }) {
  if (cvss === null) return <span className="w-[62px] shrink-0" />
  const filled = Math.round(cvss / 2)
  const fill = (severity && MINI_FILL[severity]) || "bg-medium"
  return (
    <span className="flex w-[62px] shrink-0 items-center justify-end gap-2">
      <span className="font-mono text-xs text-dim-text">{cvss.toFixed(1)}</span>
      <span role="img" aria-label={`CVSS ${cvss}`} className="flex gap-0.5">
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i} className={cn("h-2 w-[4px]", i < filled ? fill : "bg-rule")} />
        ))}
      </span>
    </span>
  )
}

/** Every CISA catalog addition of the last 7 days by vendor (lib/board.ts), as many as the header's
 * "N added to KEV this week": vendor, how many, the highest score. The first is open; each opens to
 * its CVE IDs. A CVE with a row on the board links to that row (scrolled to and expanded when it is
 * on this view, else its permalink); any other CVE links to NVD. `query` carries the stack and
 * theme on internal links. */
export function KevByVendor({ kev, query = "" }: { kev: KevRow[]; query?: string }) {
  const groups = kevByVendor(kev)
  return (
    <Section title="Newly exploited CVEs" aside={`${kev.length} this week`}>
      <div className="mt-1.5">
        {groups.map((g, i) => (
          <details key={g.vendor} open={i === 0} className="group border-b border-rule">
            <summary className="flex min-h-8 cursor-pointer list-none items-center gap-3 outline-none hover:bg-surface max-md:min-h-11 [&::-webkit-details-marker]:hidden">
              <ChevronRight aria-hidden className="size-3 shrink-0 text-chevron group-open:rotate-90" strokeWidth={2} />
              <span className="min-w-0 flex-1 truncate text-fg-2">{g.vendor}</span>
              <span className="shrink-0 text-dim-text">
                {g.rows.length} {g.rows.length === 1 ? "CVE" : "CVEs"}
              </span>
              <MiniScore cvss={g.top} severity={g.rows[0].severity} />
            </summary>
            <ul className="pb-2 pl-6">
              {g.rows.map((k) => (
                <li key={k.cve_id} className="flex min-h-6 items-center justify-between gap-3 max-md:min-h-11">
                  <KevLink k={k} query={query} />
                  <span className="shrink-0 font-mono text-xs text-dim-text">{k.cvss?.toFixed(1)}</span>
                </li>
              ))}
            </ul>
          </details>
        ))}
        {groups.length === 0 && <p className="mt-1 text-dim-text">No additions this week.</p>}
      </div>
      <Link href={`/cves${query}`} className="max-md:tap mt-3 inline-block text-muted outline-none hover:text-fg-2 focus-visible:text-fg-2">
        Every CVE on the board
      </Link>
    </Section>
  )
}

function KevLink({ k, query }: { k: KevRow; query: string }) {
  const title = `Added ${k.date_added}${k.product ? ` · ${k.product}` : ""}`
  const cls = "max-md:tap font-mono text-xs text-muted outline-none hover:text-fg focus-visible:text-fg"
  const itemId = k.item_id
  if (itemId === null) {
    return (
      <a href={`https://nvd.nist.gov/vuln/detail/${k.cve_id}`} {...EXTERNAL} title={`${title} · NVD`} className={cls}>
        {k.cve_id}
      </a>
    )
  }
  return (
    <a
      href={`/item/${itemId}${query}`}
      title={title}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        if (openRow(itemId)) e.preventDefault()
      }}
      className={cls}
    >
      {k.cve_id}
    </a>
  )
}

/** The wire's footer text: sources and their health. */
export function SourcesLine({ status }: { status: Status | null }) {
  if (!status) return null
  return (
    <>
      Sources: NVD, CISA KEV, vendor PSIRTs, {status.sources_total} feeds.{" "}
      {status.sources_failing === 0 ? "All healthy." : `${status.sources_failing} failing.`}
      {SUMMARIES_PAUSED.has(status.summaries.state) && " Summaries paused."} Rows update every minute.
    </>
  )
}
