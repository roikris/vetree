// Score Growth OS candidates that have no valid relevance score yet (lib/growth/scoring.ts).
// Runs daily in enrich-articles.yml right after enrichment (growth-004), so the recommendations panel and the
// auto-pick only read cached scores. Resumable and cache-aware: only articles without a valid score (current
// rubric + unchanged input) are scored, so a re-run picks up where the last one stopped.
// WRITES TO PRODUCTION (growth_article_scores) and makes paid Claude calls (~10 articles per call).
//
//   CI:    the "score" job of enrich-articles.yml (manual run: Actions → Enrich Articles → Run workflow)
//   Local: set -a && source .env.local && set +a && npx tsx scripts/score-growth-articles.mts
//
// Then compares every eligible article with the posts of the last 182 days and stores which ones repeat a post
// (lib/growth/topicRepeat.ts, growth-007; growth_topic_checks) — only pairs not compared yet, so a normal day is a few calls.
//
// Exit 1 (workflow red, Slack alert) when articles are still unscored or not compared at the end. The two steps are
// independent: a scoring failure doesn't skip the comparison.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { rankGrowthCandidates } from '../lib/growth/candidates'
import { checkTopicRepeats } from '../lib/growth/topicRepeat'

// together under HARD_STOP_MS, itself well under the workflow job's 30-minute limit (setup + npm ci come first)
const SCORING_BUDGET_MS = 10 * 60_000
const TOPICS_BUDGET_MS = 5 * 60_000
// The budgets bound the Claude calls; this bounds everything else too (a stalled database read), so the alert still goes out
const HARD_STOP_MS = 17 * 60_000
const ROUND_MS = 180_000

async function slack(text: string) {
  const hook = process.env.SLACK_WEBHOOK_URL
  if (!hook) return
  try {
    const res = await fetch(hook, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) console.error(`Slack post failed: HTTP ${res.status}`)
  } catch (e) {
    console.error('Slack post failed:', e)
  }
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key || !process.env.ANTHROPIC_API_KEY) {
    throw new Error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / ANTHROPIC_API_KEY')
  }
  const supabase = createClient(url, key)
  const scored = await scoreAll(supabase)
  const compared = await compareAll(supabase)
  if (!scored || !compared) process.exit(1)
}

/** Which eligible articles repeat a recent post. Two passes: the second retries what a failed batch left out. */
async function compareAll(supabase: SupabaseClient): Promise<boolean> {
  const { pool } = await rankGrowthCandidates(supabase)
  const candidates = pool.articles.filter(a => !a.crowdFavorite)
  const deadline = Date.now() + TOPICS_BUDGET_MS
  let result = await checkTopicRepeats(supabase, candidates, pool.posts, pool.postArticles, { deadline })
  console.log(`compared ${result.checked} of ${candidates.length} candidates with ${pool.posts.length} recent posts; ${result.unchecked} left`)
  const firstError = result.errors[0]
  if (result.unchecked > 0) {
    result = await checkTopicRepeats(supabase, candidates, pool.posts, pool.postArticles, { deadline })
    console.log(`retry: compared ${result.checked}; ${result.unchecked} left`)
  }
  if (result.unchecked === 0) return true
  console.error(`${result.unchecked} articles not compared with recent posts: ${result.errors[0] ?? firstError ?? 'out of time'}`)
  await slack(`:warning: Growth OS: ${result.unchecked} eligible articles were not compared with recent posts, so a repeat may show up in the recommendations.`
    + ` First error: ${(result.errors[0] ?? firstError ?? 'out of time').slice(0, 300)}`)
  return false
}

async function scoreAll(supabase: SupabaseClient): Promise<boolean> {
  const stopAt = Date.now() + SCORING_BUDGET_MS
  let previous = -1
  let firstError = ''
  for (;;) {
    const { pool: { articles, scoredCount }, scoringErrors, degraded } = await rankGrowthCandidates(supabase, {
      scoreMissing: { max: 100, deadline: Math.min(Date.now() + ROUND_MS, stopAt) },
    })
    if (scoringErrors.length && !firstError) firstError = scoringErrors[0]
    console.log(`scored ${scoredCount}/${articles.length}${scoringErrors.length ? ` — ${scoringErrors.length} batch errors: ${scoringErrors[0]}` : ''}`)
    if (scoredCount >= articles.length) return true
    const unscored = articles.length - scoredCount
    const stuck = degraded || scoredCount === previous
    if (stuck || Date.now() >= stopAt - 15_000) {
      const why = stuck ? 'no progress' : 'out of time'
      console.error(`${why} — ${unscored} eligible articles still unscored`)
      await slack(`:warning: Growth OS scoring: ${unscored} eligible articles still have no relevance score (${why}).`
        + `${firstError ? ` First error: ${firstError.slice(0, 300)}` : ''} They rank last in the recommendations until scored.`)
      return false
    }
    previous = scoredCount
  }
}

setTimeout(async () => {
  console.error('hard stop: still running after 17 minutes')
  await slack(':x: Growth OS scoring / repeat check was stopped after 17 minutes — some articles may be unscored or not compared with recent posts.')
  process.exit(1)
}, HARD_STOP_MS).unref()

main().catch(async e => {
  console.error(e)
  await slack(`:x: Growth OS scoring failed: ${String(e).slice(0, 300)}`)
  process.exit(1)
})
