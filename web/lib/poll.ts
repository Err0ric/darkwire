// The clock behind the live updates: run something every `ms`, hidden or not. A browser can hold a
// background tab's timers, and a computer that slept ran none: a run that is overdue when the page
// is looked at again happens at once, and so does one when the network comes back.

const ONLINE_MS = 5_000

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
