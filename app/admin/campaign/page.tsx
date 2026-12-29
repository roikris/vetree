import { createClient } from '@supabase/supabase-js'
import { excludedUsersOrFilter } from '@/lib/analytics-excluded-ids'
import { readAll } from '@/lib/analytics/readAll'
import { EXPERIMENT_KICKOFF_DATE, EXPERIMENT_END_DATE, E1_START, E1_END, E1_TOTAL_DAYS, e1DayNumber, e1Phase } from '@/lib/synthesis/experiment'
import { analyzeE1, harmSummary, E1_MIN_UNITS, E1_OUTCOME_MS, HARM_MIN_ATTEMPTS, HARM_MAX_RATE, type ArmStats, type E1Arm } from '@/lib/synthesis/e1'
import { AutorunToggle } from './AutorunToggle'

export const dynamic = 'force-dynamic'

/**
 * Synthesis experiments (synthesis-001). Run 2's traffic lights, KPI cards and snapshot charts are retired: the verdict
 * compared one day's snapshot of site-wide metrics with a baseline, and bot fleets + daily posting drove those metrics
 * (docs/experiments/synthesis-run2.md). E1 is read from its own events, humans only.
 */

// Run 2, frozen at its end (2026-09-29 → 12-27; humans: no crawler, admin excluded) — docs/experiments/synthesis-run2.md
const RUN2 = {
  attempts: 89, runs: 72, engaged: 12, engagedChipCrawlers: 11, insufficient: 11, clientErrors: 2,
  failedBlockedBusy: 0, feedbackVotes: 0, signedInUsers: 5, cacheRows: 38,
}

const DAY = 24 * 3600 * 1000
// The human cohort for E1 (agreed in review): no crawler, not admin / test, and signed in or not a likely-automated
// signed-out visitor. Applied to enrollments and outcomes alike.
const HUMAN_OR = 'traffic_class.is.null,user_id.not.is.null'
type Row = { event_name: string; created_at: string; detail: Record<string, unknown> | null }

const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(1)}%`)
const range = (r: [number, number] | null) => (r ? `${pct(r[0])} – ${pct(r[1])}` : '—')

export default async function CampaignPage() {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const now = new Date()
  const phase = e1Phase(now)
  const e1From = `${E1_START}T00:00:00Z`
  const e1To = new Date(Math.min(now.getTime(), Date.parse(`${E1_END}T00:00:00Z`) + DAY)).toISOString()
  // Outcomes keep arriving up to 30 minutes after the last enrollment
  const viewTo = new Date(Math.min(now.getTime(), Date.parse(e1To) + E1_OUTCOME_MS)).toISOString()

  const events = (names: string[], from: string, to: string, humanOnly = true) =>
    readAll<Row>(`campaign ${names.join('/')}`, (a, b) => {
      let q = supabase.from('analytics_events').select('event_name, created_at, detail')
        .in('event_name', names).gte('created_at', from).lt('created_at', to)
      if (humanOnly) q = q.is('bot_name', null).or(excludedUsersOrFilter()).or(HUMAN_OR)
      return q.order('created_at', { ascending: true }).order('id', { ascending: true }).range(a, b)
    })

  const harmFrom = new Date(now.getTime() - 28 * DAY).toISOString()
  const capFrom = new Date(now.getTime() - 7 * DAY).toISOString()
  const started = phase !== 'before'
  const [eligible, views, engagement, harmRows, flagRow, capCount] = await Promise.all([
    started ? events(['synthesis_eligible', 'synthesis_unenrolled'], e1From, viewTo) : Promise.resolve([] as Row[]),
    started ? events(['synthesis_e1_view'], e1From, viewTo) : Promise.resolve([] as Row[]),
    started ? events(['synthesis_seen', 'synthesis_citation_click', 'synthesis_run'], e1From, viewTo) : Promise.resolve([] as Row[]),
    events(['synthesis_attempt', 'synthesis_run', 'synthesis_failed', 'synthesis_insufficient', 'synthesis_client_error', 'synthesis_busy_timeout'], harmFrom, now.toISOString()),
    supabase.from('feature_flags').select('enabled').eq('flag_name', 'synthesis_autorun').maybeSingle(),
    // The daily cap is shared by everyone, crawlers included — any refusal counts
    supabase.from('analytics_events').select('id', { count: 'exact', head: true })
      .eq('event_name', 'synthesis_blocked').eq('detail->>reason', 'daily_cap').gte('created_at', capFrom),
  ])
  if (flagRow.error) throw new Error(`campaign flag read failed: ${flagRow.error.message}`)
  if (capCount.error) throw new Error(`campaign daily-cap count failed: ${capCount.error.message}`)

  // Enrollments inside the window; withdrawals (paused at arrival) wherever they landed
  const enrollRows = eligible.filter(r => r.event_name === 'synthesis_eligible' && r.created_at < e1To)
  const analysis = analyzeE1(enrollRows, views, eligible.filter(r => r.event_name === 'synthesis_unenrolled'))
  const harm = harmSummary(harmRows)
  const capHits = capCount.count ?? 0

  // Secondary, per enrolled search: served (a run for that search), seen, citation clicks
  const armOf = new Map<string, E1Arm>()
  for (const e of enrollRows) {
    const s = e.detail?.search_id, arm = e.detail?.arm
    if (typeof s === 'string' && (arm === 'auto' || arm === 'button') && !armOf.has(s)) armOf.set(s, arm)
  }
  const secondary: Record<E1Arm, { served: Set<string>; seen: Set<string>; clicks: number }> = {
    auto: { served: new Set(), seen: new Set(), clicks: 0 },
    button: { served: new Set(), seen: new Set(), clicks: 0 },
  }
  for (const r of engagement) {
    const s = r.detail?.search_id
    const arm = typeof s === 'string' ? armOf.get(s) : undefined
    if (!arm || typeof s !== 'string') continue
    if (r.event_name === 'synthesis_run') secondary[arm].served.add(s)
    else if (r.event_name === 'synthesis_seen') secondary[arm].seen.add(s)
    else secondary[arm].clicks++
  }

  const autorunOn = flagRow.data?.enabled === true
  const dayLabel = phase === 'before' ? `starts ${E1_START}` : phase === 'ended' ? `ended ${E1_END}` : `day ${e1DayNumber(now.toISOString().slice(0, 10))}/${E1_TOTAL_DAYS}`

  const card = 'rounded-lg border border-zinc-200 dark:border-zinc-800 p-6 mb-6'
  const h2 = 'text-xl font-semibold text-[#1A1A1A] dark:text-[#E8E8E8] mb-3'
  const muted = 'text-sm text-zinc-600 dark:text-zinc-400'
  const armRow = (arm: E1Arm, a: ArmStats) => (
    <tr key={arm} className="border-t border-zinc-200 dark:border-zinc-800">
      <td className="py-2 pr-4 font-medium">{arm === 'auto' ? 'Auto-run' : 'Button'}</td>
      <td className="py-2 pr-4">{a.units}</td>
      <td className="py-2 pr-4">{a.unitsWithView} ({pct(a.share)})</td>
      <td className="py-2 pr-4">{range(a.interval)}</td>
      <td className="py-2 pr-4">{a.searchesWithView} / {a.searches}</td>
      <td className="py-2 pr-4">{secondary[arm].served.size}</td>
      <td className="py-2 pr-4">{secondary[arm].seen.size}</td>
      <td className="py-2 pr-4">{secondary[arm].clicks}</td>
    </tr>
  )

  return (
    <div className="min-h-screen bg-white dark:bg-[#0F0F0F] p-8 text-[#1A1A1A] dark:text-[#E8E8E8]">
      <h1 className="text-3xl font-semibold mb-6">Synthesis experiments</h1>

      <section className={card}>
        <h2 className={h2}>E1 — auto-run vs button on typed searches ({dayLabel})</h2>
        <p className={`${muted} mb-4`}>
          {E1_START} → {E1_END}, 26 weeks, one arm per browser, descriptive (no winner is declared). Primary: of browsers
          (each by its first typed search), the share that opened one of that search&apos;s result or citation articles
          within 30 minutes. Humans only. Below {E1_MIN_UNITS} browsers in either arm: counts only, and the default
          decision is the button (cheaper).
        </p>
        <div className="overflow-x-auto">
          <table className="text-sm w-full">
            <thead>
              <tr className="text-left text-zinc-500">
                <th className="pr-4 font-medium">Arm</th>
                <th className="pr-4 font-medium">Browsers</th>
                <th className="pr-4 font-medium">Opened an article (30 min)</th>
                <th className="pr-4 font-medium">95% interval</th>
                <th className="pr-4 font-medium">All searches with a view</th>
                <th className="pr-4 font-medium">Served</th>
                <th className="pr-4 font-medium">Seen</th>
                <th className="pr-4 font-medium">Citation clicks</th>
              </tr>
            </thead>
            <tbody>{armRow('auto', analysis.arms.auto)}{armRow('button', analysis.arms.button)}</tbody>
          </table>
        </div>
        <p className="text-sm mt-4">
          {analysis.difference
            ? <>Difference (auto − button): <strong>{pct(analysis.difference.estimate)}</strong>, 95% interval {pct(analysis.difference.lo)} to {pct(analysis.difference.hi)} (Newcombe).</>
            : <>Difference: not shown until both arms have {E1_MIN_UNITS} browsers.</>}
        </p>
      </section>

      <section className={card}>
        <h2 className={h2}>Harm check (stop rule)</h2>
        <p className="text-sm mb-1">
          Last 28 days: {harm.harmful} of {harm.attempts} synthesis requests ended badly ({pct(harm.rate)}) — failed,
          not enough studies, a client error or a busy timeout.{' '}
          {harm.flagged
            ? <strong className="text-red-600">Over the limit ({HARM_MIN_ATTEMPTS}+ requests, over {HARM_MAX_RATE * 100}%) — consider pausing.</strong>
            : <span className={muted}>Flag at {HARM_MIN_ATTEMPTS}+ requests and over {HARM_MAX_RATE * 100}%.</span>}
        </p>
        <p className="text-sm">
          Daily cap refusals in the last 7 days (all traffic): {capHits}{' '}
          {capHits > 0 ? <strong className="text-red-600">— the shared budget ran out; consider pausing.</strong> : null}
        </p>
      </section>

      <section className={card}>
        <h2 className={h2}>Pause</h2>
        <p className={`${muted} mb-3`}>
          Off: nobody gets an automatic synthesis, nobody new is enrolled, and the server serves only a reader&apos;s click
          or an explicit request. Searches already enrolled keep collecting their 30-minute outcome. Takes effect on the
          next search.
        </p>
        <AutorunToggle initialEnabled={autorunOn} flagExists={flagRow.data !== null} />
      </section>

      <section className={card}>
        <h2 className={h2}>Run 2 (concluded {EXPERIMENT_END_DATE})</h2>
        <p className="text-sm mb-3">
          {EXPERIMENT_KICKOFF_DATE} → {EXPERIMENT_END_DATE}: <strong>inconclusive on value, cheap to run.</strong> The server
          recorded {RUN2.runs} serves from {RUN2.attempts} requests after excluding crawlers and the admin — an upper bound,
          since server events had no traffic class then. {RUN2.signedInUsers} signed-in readers used it. No failures, blocks
          or busy timeouts were recorded. Of {RUN2.engaged} &ldquo;engaged&rdquo; events, {RUN2.engagedChipCrawlers} were
          landing-chip searches by one-view visitors (crawlers), no engagement was followed by an article visit, and no
          reader voted. Citations were not clickable. Site-wide metrics moved, but bot fleets and daily posting drove them.
        </p>
        <p className={muted}>
          Frozen counts: {RUN2.attempts} requests · {RUN2.runs} served · {RUN2.insufficient} not enough studies ·{' '}
          {RUN2.clientErrors} client errors · {RUN2.feedbackVotes} votes · {RUN2.cacheRows} cached topics. Write-up:
          docs/experiments/synthesis-run2.md.
        </p>
      </section>
    </div>
  )
}
