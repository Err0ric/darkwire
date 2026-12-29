import type { ServiceState } from "./api.ts"

/** A service's hours of the 24-hour strip, counted by state. "up" is an hour in which the vendor's
 * status page was read and never reported a problem; an hour with no reading is noData, never up. */
export function tally(hours: ServiceState[]) {
  const count = (state: ServiceState) => hours.filter((h) => h === state).length
  return { up: count("operational"), degraded: count("degraded"), major: count("major"), noData: count("unknown") }
}

/** The strip in words, for screen readers: "up 20 hours, degraded 4 hours". */
export function uptimeWords(hours: ServiceState[]): string {
  const { up, degraded, major, noData } = tally(hours)
  const part = (word: string, n: number) => `${word} ${n} ${n === 1 ? "hour" : "hours"}`
  return [
    part("up", up),
    major > 0 && part("major outage", major),
    degraded > 0 && part("degraded", degraded),
    noData > 0 && part("no data", noData),
  ]
    .filter(Boolean)
    .join(", ")
}
