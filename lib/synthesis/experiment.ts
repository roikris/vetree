/**
 * The synthesis experiment window. Run 2 (2026-09-29 → 12-27) is over and decommissioned: its frozen summary lives on
 * /admin/campaign and in docs/experiments/synthesis-run2.md. Run 1 (2026-06-20 → 09-28) was not comparable.
 */
const DAY_MS = 24 * 3600 * 1000

// ── E1 (synthesis-001, Roi 2026-12-29: "go with E1") ─────────────────────────────────────────────────────────────
// Run 2 ended 2026-12-27: inconclusive on value, cheap to run (docs/experiments/synthesis-run2.md). E1 compares,
// per browser, auto-run vs a "Synthesize the evidence" button on TYPED searches for 26 weeks, descriptive only.
// E1_START = the day the E1 code is live in production (set on the final commit, checked after the deploy). Before it,
// and after E1_END, typed searches auto-run as in run 2 and nobody is enrolled. Copied in the Slack reminder.
export const E1_START = '2027-01-01'   // Roi, 2026-12-31
export const E1_END = '2027-07-01'   // day 182, inclusive
export const E1_TOTAL_DAYS = 182

/** The E1 day (1–182) of a YYYY-MM-DD date (UTC), clamped */
export function e1DayNumber(date: string): number {
  const days = Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${E1_START}T00:00:00Z`)) / DAY_MS)
  return Math.min(E1_TOTAL_DAYS, Math.max(1, days + 1))
}

/** Where E1 stands at an instant: running from E1_START 00:00 UTC, ended from E1_END + 1 day 00:00 UTC */
export function e1Phase(now: Date): 'before' | 'running' | 'ended' {
  const t = now.getTime()
  if (t < Date.parse(`${E1_START}T00:00:00Z`)) return 'before'
  if (t >= Date.parse(`${E1_END}T00:00:00Z`) + DAY_MS) return 'ended'
  return 'running'
}
