"use client"

import { useEffect } from "react"

const EVENTS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const
const CHECK_MS = 5_000

/** Calls `onIdle` once each time nobody has touched the page for `ms` (no pointer, key, wheel or
 * touch; the page scrolling by itself does not count), and marks <html data-idle> until someone
 * does, which hides the pointer (globals.css). `onIdle` must be stable. */
export function useIdle(ms: number, onIdle: () => void) {
  useEffect(() => {
    const root = document.documentElement
    let touched = Date.now()
    let idle = false
    const wake = () => {
      touched = Date.now()
      if (!idle) return
      idle = false
      root.removeAttribute("data-idle")
    }
    const timer = setInterval(() => {
      if (idle || Date.now() - touched < ms) return
      idle = true
      onIdle()
      root.setAttribute("data-idle", "")
    }, CHECK_MS)
    EVENTS.forEach((e) => window.addEventListener(e, wake, { passive: true }))
    return () => {
      clearInterval(timer)
      EVENTS.forEach((e) => window.removeEventListener(e, wake))
      root.removeAttribute("data-idle")
    }
  }, [ms, onIdle])
}
