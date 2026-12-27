// CVSS base vectors: 3.x "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", and 4.0
// "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N" when a CVE has no 3.x score.

const V3_METRICS = ["AV", "AC", "PR", "UI", "S", "C", "I", "A"] as const
const V4_METRICS = ["AV", "AC", "AT", "PR", "UI", "VC", "VI", "VA", "SC", "SI", "SA"] as const
export type BaseMetric = (typeof V3_METRICS)[number] | (typeof V4_METRICS)[number]

const IMPACT = { N: "None", L: "Low", H: "High" }
const NAMES: Record<BaseMetric, Record<string, string>> = {
  AV: { N: "Network", A: "Adjacent", L: "Local", P: "Physical" },
  AC: { L: "Low", H: "High" },
  AT: { N: "None", P: "Present" },
  PR: { N: "None", L: "Low", H: "High" },
  UI: { N: "None", R: "Required", P: "Passive", A: "Active" },
  S: { U: "Unchanged", C: "Changed" },
  C: IMPACT, I: IMPACT, A: IMPACT,
  VC: IMPACT, VI: IMPACT, VA: IMPACT,
  SC: IMPACT, SI: IMPACT, SA: IMPACT,
}

export const IMPACT_METRICS: ReadonlySet<BaseMetric> = new Set(["C", "I", "A", "VC", "VI", "VA", "SC", "SI", "SA"])

export interface VectorChip {
  metric: BaseMetric
  value: string | null // "N", or null when the vector is unknown
  label: string | null // "Network"
}

export function parseVector(vector: string | null): VectorChip[] {
  const parts = new Map<string, string>()
  for (const part of vector?.split("/") ?? []) {
    const [k, v] = part.split(":")
    if (k && v) parts.set(k, v)
  }
  const metrics: readonly BaseMetric[] = vector?.startsWith("CVSS:4") ? V4_METRICS : V3_METRICS
  return metrics.map((metric) => {
    const value = parts.get(metric) ?? null
    return { metric, value, label: value ? (NAMES[metric][value] ?? value) : null }
  })
}

/** One plain-English line from the NVD vector, built in code (no model): "Remote, no auth, no
 * user interaction". Attack complexity only when high, 4.0's attack requirements only when
 * present. Null without an attack vector. */
export function plainVector(vector: string | null): string | null {
  const v = new Map(parseVector(vector).map((c) => [c.metric, c.value]))
  const where = { N: "Remote", A: "Adjacent network", L: "Local access", P: "Physical access" }[v.get("AV") ?? ""]
  if (!where) return null
  const parts = [where]
  if (v.get("AC") === "H") parts.push("hard to exploit")
  if (v.get("AT") === "P") parts.push("only in some setups")
  const auth = { N: "no auth", L: "low-privilege account", H: "admin account" }[v.get("PR") ?? ""]
  if (auth) parts.push(auth)
  const needsUser = "needs user interaction"
  const user = { N: "no user interaction", R: needsUser, P: needsUser, A: needsUser }[v.get("UI") ?? ""]
  if (user) parts.push(user)
  return parts.join(", ")
}
