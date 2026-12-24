"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import { cn } from "cn"
import { ChevronRight } from "lucide-react"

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

// TEMPORARY, while Eric picks: which strip this build draws. The other goes before a merge.
const SLIM = process.env.NEXT_PUBLIC_STRIP !== "tight"

type WeekRow = [key: Severity, label: string, n: number, fill: string]

/** The strip above the feed: the week's most active vendors, its severities and (`children`) the last
 * 24 hours. Vendors and severities filter the feed below (the active one is underlined; again clears it). */
export function TrendStrip(props: {
  active: VendorOut[]
  vendor: string
  onVendor: (slug: string) => void
  status: Status | null
  /** The feed's 7-day ?severity= filter. */
  severity: Severity | ""
  onSeverity: (s: Severity) => void
  query?: string
  /** The 24-hour line. */
  children?: ReactNode
}) {
  const counts = props.status?.counts
  const week: WeekRow[] = counts
    ? [
        ["critical", "Critical", counts.critical_7d, "bg-critical"],
        ["high", "High", counts.high_7d, "bg-accent"],
        ["medium", "Medium", counts.medium_7d, "bg-medium"],
        ["low", "Low", counts.low_7d, "bg-dim"],
      ]
    : []
  const Strip = SLIM ? SlimStrip : TightStrip
  return <Strip {...props} week={week} />
}

type StripProps = Parameters<typeof TrendStrip>[0] & { week: WeekRow[] }

const vendorTitle = (v: VendorOut, on: boolean) => (on ? "Clear the vendor filter" : `Show only ${v.name}`)
const severityTitle = (label: string, on: boolean) =>
  on ? "Clear the severity filter" : `Show ${label.toLowerCase()} rows from the last 7 days`

/** Two lines of counts, no bars, with the 24-hour line beside them from 1280px. On a phone each line
 * scrolls sideways. */
function SlimStrip({ active, vendor, onVendor, severity, onSeverity, week, children }: StripProps) {
  return (
    <div className="grid grid-cols-1 gap-y-3 pt-5 md:pt-6 min-[1280px]:grid-cols-[minmax(0,auto)_minmax(360px,38%)] min-[1280px]:items-end min-[1280px]:justify-between min-[1280px]:gap-x-12 min-[2200px]:grid-cols-[minmax(0,auto)_33%]">
      <div className="min-w-0 md:space-y-2">
        <SlimLine id="trending-title" title="Trending">
          {active.map((v) => (
            <SlimCount
              key={v.slug}
              label={v.name}
              n={v.items_7d}
              on={vendor === v.slug}
              title={vendorTitle(v, vendor === v.slug)}
              onClick={() => onVendor(v.slug)}
            />
          ))}
          {active.length === 0 && <li className="text-dim-text">No tagged rows this week.</li>}
        </SlimLine>
        {week.length > 0 && (
          <SlimLine id="severity-title" title="Severity">
            {week.map(([key, label, n]) => (
              <SlimCount
                key={key}
                label={label}
                n={n}
                red={key === "critical" && n > 0}
                on={severity === key}
                title={severityTitle(label, severity === key)}
                onClick={n > 0 ? () => onSeverity(key) : undefined}
              />
            ))}
          </SlimLine>
        )}
      </div>
      <div className={cn("min-w-0", TRACE_BESIDE)}>{children}</div>
    </div>
  )
}

// From 1700px the 24-hour line's words stand left of it, on the same two lines as the counts.
const TRACE_BESIDE =
  "min-[1700px]:[&>section]:grid min-[1700px]:[&>section]:grid-cols-[10rem_minmax(0,1fr)] min-[1700px]:[&>section]:items-end min-[1700px]:[&_[data-trace-head]]:flex-col min-[1700px]:[&_[data-trace-head]]:items-start min-[1700px]:[&_[data-trace-head]]:gap-2 min-[1700px]:[&_[data-trace-head]]:leading-6"

function SlimLine({ id, title, children }: { id: string; title: string; children: ReactNode }) {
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

function SlimCount({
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

/** Counts over bars of one width, each scaled to the largest of its group, under their titles. */
function TightStrip({ active, vendor, onVendor, severity, onSeverity, query = "", week, children }: StripProps) {
  const top = Math.max(1, ...active.map((v) => v.items_7d))
  const peak = Math.max(1, ...week.map(([, , n]) => n))
  return (
    <div className="grid grid-cols-1 gap-x-12 gap-y-5 pt-6 min-[1200px]:grid-cols-[8fr_5fr] min-[1700px]:grid-cols-[8fr_4fr_6fr] min-[2200px]:grid-cols-[7fr_4fr_7fr] min-[1700px]:items-stretch min-[1700px]:gap-x-14">
      <section aria-labelledby="trending-title" className={TIGHT_PART}>
        <StripTitle id="trending-title" title="Trending this week">
          <Link href={`/vendors${query}`} className="max-md:tap text-[13px] text-muted outline-none hover:text-fg-2 focus-visible:text-fg-2">
            All vendors
          </Link>
        </StripTitle>
        {active.length > 0 ? (
          // Phones: one line that scrolls sideways, every bar still one width.
          <ul className="mt-1 grid auto-cols-[minmax(0,1fr)] grid-flow-col gap-5 max-md:-mr-4 max-md:auto-cols-[8.5rem] max-md:overflow-x-auto max-md:pr-4 max-md:[scrollbar-width:none]">
            {active.map((v) => (
              <li key={v.slug} className="min-w-0">
                <StripButton
                  label={v.name}
                  n={v.items_7d}
                  share={v.items_7d / top}
                  fill="bg-medium"
                  on={vendor === v.slug}
                  title={vendorTitle(v, vendor === v.slug)}
                  onClick={() => onVendor(v.slug)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-[13px] text-dim-text">No tagged rows this week.</p>
        )}
      </section>
      {week.length > 0 && (
        <section aria-labelledby="severity-title" className={TIGHT_PART}>
          <StripTitle id="severity-title" title="By severity this week" />
          <ul className="mt-1 grid grid-cols-4 gap-3 md:gap-5">
            {week.map(([key, label, n, fill]) => (
              <li key={key} className="min-w-0">
                <StripButton
                  label={label}
                  n={n}
                  share={n / peak}
                  fill={fill}
                  on={severity === key}
                  title={severityTitle(label, severity === key)}
                  onClick={n > 0 ? () => onSeverity(key) : undefined}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="min-w-0 min-[1200px]:col-span-2 min-[1700px]:col-span-1 min-[1700px]:col-start-3">{children}</div>
    </div>
  )
}

// Beside the 24-hour line: titles on one line at the top, bars level with its base.
const TIGHT_PART = "flex min-w-0 flex-col justify-between min-[1700px]:pb-[5px]"

function StripTitle({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <h2 id={id} className="text-[15px] leading-5 font-medium text-fg">
        {title}
      </h2>
      {children}
    </div>
  )
}

function StripButton({
  label,
  n,
  share,
  fill,
  on,
  title,
  onClick,
}: {
  label: string
  n: number
  share: number
  fill: string
  on: boolean
  title: string
  /** None: nothing to show for it, so it is not a button. */
  onClick?: () => void
}) {
  const body = (
    <>
      <span className="block font-mono text-[20px] leading-6 text-fg max-md:text-[17px]">{n}</span>
      <span className={cn("block truncate", on ? "text-fg underline underline-offset-4" : "text-muted", onClick && !on && "group-hover:text-fg-2")}>{label}</span>
      <span aria-hidden className="mt-1.5 block h-[3px] bg-rule">
        <span className={cn("block h-full", fill)} style={{ width: `${share * 100}%` }} />
      </span>
    </>
  )
  const box = "flex min-h-11 w-full flex-col justify-end text-left text-[13px] leading-5"
  return onClick ? (
    <button type="button" onClick={onClick} aria-pressed={on} title={title} className={cn(box, "group outline-none")}>
      {body}
    </button>
  ) : (
    <span className={box}>{body}</span>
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
