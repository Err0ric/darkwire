"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { getFeed, type FeedItem } from "@/lib/api"
import { isHeld } from "@/lib/board"
import { LIVE_POLL_MS } from "@/lib/live"
import { every } from "@/lib/poll"
import { isPreviewRow } from "@/lib/preview"
import { useNow } from "@/lib/time"
import { BOARD_QUERY, type BoardData } from "@/lib/wire"

/** The newest rows of everything, apart from the feed's filters: the header's counts, the 24-hour
 * line, and the word that something critical has just come in. Read again every minute, hidden or
 * not. `checks` counts the answers; a failed poll keeps the last good rows and sets `failed`. */
export function useBoard(initial: BoardData, onCritical: (item: FeedItem) => void) {
  const [data, setData] = useState(initial)
  const [preview, setPreview] = useState<FeedItem[]>([])
  const [checks, setChecks] = useState(0)
  const [failed, setFailed] = useState(initial.latest.length === 0)
  const minute = useNow()
  // Rows can be newer than the minute ticker: the time of the last check counts too.
  const now = Math.max(minute ?? 0, data.at)

  useEffect(() => {
    let gone = false
    const poll = async () => {
      const page = await getFeed(BOARD_QUERY).catch(() => null)
      if (gone) return
      setFailed(!page)
      if (!page) return
      setData({ at: Date.now(), latest: page.items })
      setChecks((n) => n + 1)
    }
    const stop = every(LIVE_POLL_MS, poll)
    return () => {
      gone = true
      stop()
    }
  }, [])

  const latest = useMemo(() => [...preview, ...data.latest], [preview, data.latest])

  // Critical, KEV and exploited rows that were not there before and have just happened.
  const known = useRef<Set<number> | null>(null)
  useEffect(() => {
    const held = latest.filter(isHeld)
    const before = known.current
    known.current = new Set([...(before ?? []), ...held.map((i) => i.id)])
    const fresh = before && held.find((i) => !before.has(i.id) && Date.now() - Date.parse(i.last_event_at) < NEWS_MS)
    if (!fresh) return
    const timer = setTimeout(() => onCritical(fresh), 0)
    return () => clearTimeout(timer)
  }, [latest, onCritical])

  /** Rows of ?preview=unseen: shown like real ones, in this tab only. */
  const show = useCallback((rows: FeedItem[]) => setPreview(rows.filter(isPreviewRow)), [])

  return { latest, now, local: minute !== null, checkedAt: data.at, checks, failed, show }
}

const NEWS_MS = 30 * 60_000
