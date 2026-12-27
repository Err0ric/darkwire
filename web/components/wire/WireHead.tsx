"use client"

import Link from "next/link"
import { cn } from "cn"

import { wireTab } from "@/components/nav"
import { Wordmark } from "@/components/Wordmark"
import type { useBoard } from "@/components/wire/useBoard"
import type { Status } from "@/lib/api"
import { todayCounts } from "@/lib/board"
import { useMinuteClock } from "@/lib/clock"
import { usePrefs } from "@/lib/prefs"
import { syncState } from "@/lib/sync"

const LINKS = [
  { href: "/vendors", label: "Vendors" },
  { href: "/cves", label: "CVEs" },
  { href: "/services", label: "Services" },
] as const

/** The wire's own header, in place of the nav: wordmark, the same tabs as the nav, today's counts, and the
 * clock with the date. It scrolls away; the condensed bar (components/nav.tsx) takes over once the
 * feed's tabs reach the top. */
export function WireHead({ board, status }: { board: ReturnType<typeof useBoard>; status: Status | null }) {
  const prefs = usePrefs()
  const { latest, now, local, failed } = board
  const today = local ? todayCounts(latest, now) : null
  return (
    <header className="flex flex-wrap items-center gap-x-10 gap-y-3 pt-5 md:pt-6">
      <h1 className="sr-only">The wire</h1>
      <Link href={`/${prefs.query()}`} aria-label="darkwire.tech" className="max-md:tap outline-none">
        <Wordmark state={status || failed ? syncState(status, failed, now) : null} className="text-[22px] md:text-[26px]" techClassName="text-[0.7em]" />
      </Link>
      <nav aria-label="Main" data-chrome className="flex items-center gap-5 text-[15px] leading-5 text-fg-2 max-sm:order-1 max-sm:w-full md:gap-7">
        {/* This page, so it reads as the active tab. -my-[3px] keeps the row at the links' own height. */}
        <Link href={`/wire${prefs.query()}`} aria-current="page" className={cn("max-md:tap -my-[3px] outline-none", wireTab(true))}>
          WIRE
        </Link>
        {LINKS.map(({ href, label }) => (
          <Link key={href} href={`${href}${prefs.query()}`} className="max-md:tap outline-none hover:text-fg focus-visible:text-fg">
            {label}
          </Link>
        ))}
      </nav>
      <p className="ml-auto text-[15px] leading-5 whitespace-nowrap text-fg-2 max-md:hidden">
        {today && (
          <>
            <span className="font-semibold text-fg">{today.stories}</span> {today.stories === 1 ? "story" : "stories"} today,{" "}
            <span className="font-semibold text-fg">{today.critical}</span> critical
          </>
        )}
      </p>
      <Clock />
    </header>
  )
}

/** "11:05 PM  Wed Dec 23", on the viewer's own clock format. Its room is kept before it is known. */
function Clock() {
  const now = useMinuteClock()
  const parts = now ? new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).formatToParts(now) : []
  const period = parts.find((p) => p.type === "dayPeriod")?.value
  const time = parts
    .filter((p) => p.type !== "dayPeriod")
    .map((p) => p.value)
    .join("")
    .trim()
  return (
    <p className="flex h-8 items-baseline gap-1.5 font-mono whitespace-nowrap text-fg-2 max-md:ml-auto">
      <time dateTime={now?.toISOString()} className="text-[20px] leading-8 tracking-[-0.04em] text-fg md:text-[24px]">
        {time}
      </time>
      {period && <span className="text-[13px]">{period}</span>}
      {now && (
        <span className="ml-2 font-sans text-[15px] max-sm:hidden">
          {now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }).replace(",", "")}
        </span>
      )}
    </p>
  )
}
