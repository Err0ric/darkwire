"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { getFeed, type FeedItem } from "@/lib/api"
import { heldRows } from "@/lib/board"
import { LIVE_POLL_MS } from "@/lib/live"
import { isPreviewRow } from "@/lib/preview"
import { useNow } from "@/lib/time"
import { boardQueries, type BoardData } from "@/lib/wire"

/** The board's own data, apart from the feed's filters below it: the rows that may stay up
 * (Critical, KEV and exploited of the last 48 hours, plus KEV rows whose date is still ahead) and
 * the latest rows of everything. Read again every minute, hidden or not. `checks` counts the
 * answers; a failed poll keeps the last good rows and sets `failed`. */
export function useBoard(initial: BoardData, onHeld: (fresh: FeedItem[]) => void) {
  const [data, setData] = useState(initial)
  const [preview, setPreview] = useState<FeedItem[]>([])
  const [checks, setChecks] = useState(0)
  const [failed, setFailed] = useState(initial.latest.length === 0)
  const minute = useNow()
  const local = minute !== null
  // Rows can be newer than the minute ticker: the time of the last check counts too.
  const now = Math.max(minute ?? 0, data.at)

  useEffect(() => {
    let gone = false
    const poll = async () => {
      const answers = await Promise.allSettled(boardQueries().map((q) => getFeed(q)))
      if (gone) return
      const [pinned, kev, latest] = answers.map((a) => (a.status === "fulfilled" ? a.value.items : null))
      setFailed(!latest)
      if (!latest) return
      setData((prev) => ({ at: Date.now(), pinned: pinned ?? prev.pinned, kev: kev ?? prev.kev, latest }))
      setChecks((n) => n + 1)
    }
    const timer = setInterval(poll, LIVE_POLL_MS)
    return () => {
      gone = true
      clearInterval(timer)
    }
  }, [])

  const latest = useMemo(() => [...preview, ...data.latest], [preview, data.latest])
  const held = useMemo(
    () => heldRows([...preview, ...data.pinned, ...data.kev, ...data.latest], now, local),
    [preview, data, now, local],
  )

  // Rows that join the held list after the first render: the board marks them, and the page says so
  // when it is scrolled down.
  const known = useRef<Set<string> | null>(null)
  const [arrived, setArrived] = useState<ReadonlySet<number>>(new Set())
  useEffect(() => {
    const keyOf = (i: FeedItem) => i.cve_id ?? `row-${i.id}`
    const before = known.current
    known.current = new Set([...(before ?? []), ...held.rows.map(keyOf)])
    if (!before) return
    // Only what just happened: an older row moving up into a free place is not news.
    const fresh = held.rows.filter((i) => !before.has(keyOf(i)) && now - Date.parse(i.last_event_at) < NEWS_MS)
    if (!fresh.length) return
    const timer = setTimeout(() => {
      setArrived(new Set(fresh.map((i) => i.id)))
      onHeld(fresh)
    }, 0)
    return () => clearTimeout(timer)
  }, [held, now, onHeld])

  /** Rows of ?preview=unseen: shown like real ones, in this tab only. */
  const show = useCallback((rows: FeedItem[]) => setPreview(rows.filter(isPreviewRow)), [])

  return { held, latest, now, local, checkedAt: data.at, checks, failed, arrived, show }
}

const NEWS_MS = 30 * 60_000
