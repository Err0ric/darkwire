// The clock behind the live updates: run something every `ms`, hidden or not. A browser can hold a
// background tab's timers, and a computer that slept ran none: a run that is overdue when the page
// is looked at again happens at once, and so does one when the network comes back.

import { useEffect, useRef, useState } from "react"

const ONLINE_MS = 5_000

/** The pages that are not the wire: the data behind them moves every 15 minutes. */
export const PAGE_POLL_MS = 3 * 60_000

/** Data a page loaded with, read again every PAGE_POLL_MS. A failed read keeps what is shown (the
 * nav says when the API is out of reach). `onNews` runs before the new data goes in. */
export function useLive<T>(initial: T, load: () => Promise<T>, onNews?: (next: T) => void): T {
  const [data, setData] = useState(initial)
  const latest = useRef({ load, onNews })
  useEffect(() => {
    latest.current = { load, onNews }
  })
  useEffect(() => {
    let gone = false
    const stop = every(PAGE_POLL_MS, async () => {
      const next = await latest.current.load().catch(() => null)
      if (gone || next === null) return
      latest.current.onNews?.(next)
      setData(next)
    })
    return () => {
      gone = true
      stop()
    }
  }, [])
  return data
}

/** Starts it; returns the stop. The first run is after `ms`. */
export function every(ms: number, run: () => unknown): () => void {
  let last = Date.now()
  const tick = () => {
    last = Date.now()
    void run()
  }
  let timer = setInterval(tick, ms)
  const catchUp = (after: number) => {
    if (document.hidden || Date.now() - last < after) return
    clearInterval(timer)
    timer = setInterval(tick, ms)
    tick()
  }
  const onShow = () => catchUp(ms)
  const onOnline = () => catchUp(ONLINE_MS)
  document.addEventListener("visibilitychange", onShow)
  window.addEventListener("pageshow", onShow)
  window.addEventListener("online", onOnline)
  return () => {
    clearInterval(timer)
    document.removeEventListener("visibilitychange", onShow)
    window.removeEventListener("pageshow", onShow)
    window.removeEventListener("online", onOnline)
  }
}
