// Shared article selection for Growth OS — the "recommended articles" panel
// (/api/admin/growth/recommendations) and the daily auto-pick (/api/growth/generate-post
// without an article_id). Both surfaces rank the same eligible pool, so they agree.
//
// Policy (Roi, 2026-10-01):
// - An article marked 'irrelevant' or 'already_published' never comes back.
// - A posted article never comes back. "Posted" = an approved post in growth_agent_memory,
//   or any human social click on it (covers posts made before the memory existed).
// - Exception — crowd favorites: posted articles with ≥ CROWD_FAVORITE_MIN_CLICKS social
//   clicks may resurface once CROWD_FAVORITE_REST_DAYS have passed since they were last
//   posted or clicked. They are marked crowdFavorite so the UI can say so.
// - Eligible = publicly visible, labelled 'Small Animal', not large-animal, not Exotic.
// - "New" = created_at (new to Vetree), never publication_date — see CLAUDE.md.
// - Passed over (Roi, 2026-10-21, growth-003): shown in the panel on 3 days without a post or dismissal →
//   out for 14 days (lib/growth/passedOver.ts), so the list doesn't repeat itself day after day.
// - Repeats a recent post (Roi, 2026-12-19, growth-007): Claude judged it to say the same as something posted in the last
//   182 days → hidden, listed separately with the post it repeats (lib/growth/topicRepeat.ts). Not yet judged → stays in.
//   Crowd favorites are exempt: they return on purpose.
//
// Supabase errors throw: a failed exclusion read must never look like "nothing excluded".

import type { SupabaseClient } from '@supabase/supabase-js'
import { excludedUsersOrFilter } from '@/lib/analytics-excluded-ids'
import { getEvidenceLevel } from '@/lib/utils/evidenceBadge'
import { loadValidScores, scoreArticles, type ArticleScore } from '@/lib/growth/scoring'
import { restingPassedOver } from '@/lib/growth/passedOver'
import { isLikelyAutomated } from '@/lib/analytics/readAll'
import { loadTopicArticles, loadTopicChecks, recentPosts, repeatedPost, type RecentPost, type TopicArticle } from '@/lib/growth/topicRepeat'
import { israelDate, israelDayBounds } from '@/lib/growth/daily'

export const CANDIDATE_WINDOW_DAYS = 60
export const CROWD_FAVORITE_MIN_CLICKS = 20   // ≈ top 15% of posted articles (2026-10)
export const CROWD_FAVORITE_REST_DAYS = 182
const SKIP_REST_DAYS = 7                       // calendar "skip" = not today, not never
// The daily job scores new articles right after enrichment (growth-004). An eligible article older than this with no
// score means that job is failing — the panel says so instead of quietly ranking it behind the scored leftovers.
export const STALE_UNSCORED_HOURS = 48

const LARGE_ANIMAL = ['Equine', 'equine', 'Large Animal', 'large animal', 'Livestock', 'livestock',
  'Poultry', 'poultry', 'Food Animal', 'food animal']
const EXCLUDED_LABELS = [...LARGE_ANIMAL, 'Exotic', 'exotic']

const CANDIDATE_SELECT = 'id, title, clinical_bottom_line, labels, source_journal, publication_date, strength_of_evidence, created_at'

export type GrowthCandidate = {
  id: string
  title: string
  clinical_bottom_line: string | null
  labels: string[] | null
  source_journal: string | null
  publication_date: string | null
  strength_of_evidence: string | null
  created_at: string
  crowdFavorite: boolean
  socialClicks: number
  /** Cached Claude scores (lib/growth/scoring.ts); null = not scored yet */
  scores: Pick<ArticleScore, 'practice' | 'talk' | 'wow' | 'reason'> | null
  /** max(practice, talk, wow) / 10 when scored, else the recency+evidence heuristic. 0..1 */
  score: number
}

type ArticleRow = Omit<GrowthCandidate, 'crowdFavorite' | 'socialClicks' | 'scores' | 'score'>

/** A candidate hidden because it repeats `post` */
export type SimilarCandidate = GrowthCandidate & { post: { id: string; title: string; postedAt: string }; repeatReason: string | null }

export type RankResult = {
  ranked: GrowthCandidate[]
  /** eligible otherwise, hidden because they repeat a recent post; best first */
  similar: SimilarCandidate[]
  /** For the daily job: every eligible article before topic hiding, how many are scored, and the posts to compare with */
  pool: { articles: GrowthCandidate[]; scoredCount: number; posts: RecentPost[]; postArticles: Map<string, TopicArticle> }
  /** true when no article has a usable score because reading or scoring failed — heuristic order only */
  degraded: boolean
  scoredCount: number
  scoringErrors: string[]
  /** eligible articles left out today because they were passed over (shown on 3 days, no action) */
  restingCount: number
  /** eligible articles new to Vetree more than STALE_UNSCORED_HOURS ago that still have no valid score */
  staleUnscoredCount: number
}

export const RANKING_POLICY = 'max-dimension-v2-topic-rest'

const DAY = 24 * 60 * 60 * 1000

function fail(label: string, error: { message: string } | null) {
  if (error) throw new Error(`[growth/candidates] ${label}: ${error.message}`)
}

async function readAll<T>(label: string, page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999)
    fail(label, error)
    out.push(...(data || []))
    if (!data || data.length < 1000) return out
  }
}

function isEligible(a: { labels: string[] | null }) {
  const labels = a.labels || []
  return labels.includes('Small Animal') && !labels.some(l => EXCLUDED_LABELS.includes(l))
}

function articleIdFromPath(path: string) {
  return path.replace('/article/', '').split('?')[0].trim()
}

const EVIDENCE_POINTS = { gold: 1, silver: 0.6, bronze: 0.2, unknown: 0.4 } as const

/** Eligible articles, best first. Throws on any read error. */
// Ranking (validated offline, see lib/growth/scoring.ts): scored articles first, by
// max(practice, talk, wow); evidence tier then recency only break ties. Unscored articles only
// fill in behind them — a missing score is never treated as a good or a bad one.
//
// `scoreMissing`: score up to `max` unscored eligible articles (newest first) before ranking,
// within `deadline` (epoch ms). Scoring and score-cache failures fail open (heuristic order);
// eligibility and exclusion reads still throw.
export async function rankGrowthCandidates(
  supabase: SupabaseClient,
  { now = Date.now(), scoreMissing }: { now?: number; scoreMissing?: { max: number; deadline: number } } = {},
): Promise<RankResult> {
  // "Today" is the Israel day (Asia/Jerusalem), like the rest of Growth OS — a UTC day kept yesterday's posts and
  // skips "touched today" until 03:00 Israel time
  const todayStart = Date.parse(israelDayBounds(israelDate(now)).start)

  const [memory, socialViews, recent, shownSets] = await Promise.all([
    readAll<{ article_id: string | null; outcome: string; created_at: string }>('memory', (f, t) =>
      supabase.from('growth_agent_memory').select('article_id, outcome, created_at')
        .not('article_id', 'is', null).order('created_at', { ascending: true }).order('id', { ascending: true }).range(f, t)),
    // Human social clicks on article pages, all retained history
    readAll<{ path: string; created_at: string; user_id: string | null; traffic_class: string | null }>('social views', (f, t) =>
      supabase.from('page_views').select('path, created_at, user_id, traffic_class')
        .eq('utm_medium', 'social').like('path', '/article/%').is('bot_name', null)
        .or(excludedUsersOrFilter()).order('created_at', { ascending: true }).order('id', { ascending: true }).range(f, t)),
    readAll<ArticleRow>('recent articles', (f, t) =>
      supabase.from('articles').select(CANDIDATE_SELECT)
        .eq('needs_enrichment', false)
        .not('summary', 'is', null)
        .not('clinical_bottom_line', 'is', null)
        .or('quarantined.is.null,quarantined.eq.false')
        .gte('created_at', new Date(now - CANDIDATE_WINDOW_DAYS * DAY).toISOString())
        .order('created_at', { ascending: false }).order('id', { ascending: true }).range(f, t)),
    // Every recommendation set served to the panel (one row per load)
    readAll<{ served_at: string; items: { article_id: string }[] | null }>('recommendation sets', (f, t) =>
      supabase.from('growth_recommendation_sets').select('served_at, items')
        .order('served_at', { ascending: true }).order('id', { ascending: true }).range(f, t)),
  ])
  const resting = restingPassedOver(
    shownSets.map(s => ({ served_at: s.served_at, article_ids: (s.items || []).map(i => i.article_id) })), now)
  let restingCount = 0

  // Social clicks + last click per article
  const clicks = new Map<string, number>()
  const lastClick = new Map<string, number>()
  const likelyHumanClicks = new Map<string, number[]>()   // what counts as evidence of an unrecorded post
  for (const v of socialViews) {
    const id = articleIdFromPath(v.path)
    if (!id) continue
    clicks.set(id, (clicks.get(id) || 0) + 1)
    lastClick.set(id, Math.max(lastClick.get(id) || 0, Date.parse(v.created_at)))
    if (v.user_id || !isLikelyAutomated(v.traffic_class)) {
      const times = likelyHumanClicks.get(id)
      if (times) times.push(Date.parse(v.created_at))
      else likelyHumanClicks.set(id, [Date.parse(v.created_at)])
    }
  }

  const neverAgain = new Set<string>()        // irrelevant / already_published
  const lastApproved = new Map<string, number>()
  const recentlySkipped = new Set<string>()
  const touchedToday = new Set<string>()      // any outcome today (all platforms share one article)
  for (const m of memory) {
    const id = m.article_id!
    const at = Date.parse(m.created_at)
    if (m.outcome === 'irrelevant' || m.outcome === 'already_published') neverAgain.add(id)
    if (m.outcome === 'approved') lastApproved.set(id, Math.max(lastApproved.get(id) || 0, at))
    if (m.outcome === 'skipped' && at >= now - SKIP_REST_DAYS * DAY) recentlySkipped.add(id)
    if (at >= todayStart) touchedToday.add(id)
  }

  // Posted articles may only return as rested crowd favorites
  const restedFavorites: string[] = []
  const isPosted = (id: string) => lastApproved.has(id) || clicks.has(id)
  for (const id of new Set([...lastApproved.keys(), ...clicks.keys()])) {
    const lastPosted = Math.max(lastApproved.get(id) || 0, lastClick.get(id) || 0)
    if ((clicks.get(id) || 0) >= CROWD_FAVORITE_MIN_CLICKS && lastPosted <= now - CROWD_FAVORITE_REST_DAYS * DAY) {
      restedFavorites.push(id)
    }
  }
  const favoriteSet = new Set(restedFavorites)

  // Favorites are older than the recent window — fetch them by id (batched to keep URLs short),
  // same visibility filters
  const favorites: ArticleRow[] = []
  for (let i = 0; i < restedFavorites.length; i += 100) {
    const batch = restedFavorites.slice(i, i + 100)
    const { data, error } = await supabase.from('articles').select(CANDIDATE_SELECT)
      .in('id', batch)
      .eq('needs_enrichment', false)
      .not('summary', 'is', null)
      .not('clinical_bottom_line', 'is', null)
      .or('quarantined.is.null,quarantined.eq.false')
      .order('id', { ascending: true })
    fail('crowd favorites', error)
    favorites.push(...(data || []))
  }

  const seen = new Set<string>()
  const eligible: (Omit<GrowthCandidate, 'scores' | 'score'> & { heuristic: number; evidence: number; recency: number })[] = []
  for (const a of [...recent, ...favorites]) {
    if (seen.has(a.id)) continue
    seen.add(a.id)
    if (!isEligible(a)) continue
    if (neverAgain.has(a.id) || recentlySkipped.has(a.id) || touchedToday.has(a.id)) continue
    const crowdFavorite = favoriteSet.has(a.id)
    if (isPosted(a.id) && !crowdFavorite) continue
    if (resting.has(a.id)) { restingCount++; continue }

    // 0..1 each. Recency on created_at; favorites get a flat recency in lieu of it.
    const ageDays = Math.max(0, (now - Date.parse(a.created_at)) / DAY)
    const recency = crowdFavorite ? 0.5 : Math.max(0, 1 - ageDays / CANDIDATE_WINDOW_DAYS)
    const evidence = EVIDENCE_POINTS[getEvidenceLevel(a.strength_of_evidence, a.labels)]
    eligible.push({ ...a, crowdFavorite, socialClicks: clicks.get(a.id) || 0, recency, evidence, heuristic: 0.5 * recency + 0.5 * evidence })
  }

  // Cached scores — optional: a failure degrades to the heuristic order, never to an error
  let degraded = false
  const scoringErrors: string[] = []
  let scores = new Map<string, ArticleScore>()
  // With scoreMissing, one deadline bounds every scoring step (cache reads, Claude, upserts)
  const signal = scoreMissing ? AbortSignal.timeout(Math.max(0, scoreMissing.deadline - Date.now())) : undefined
  try {
    scores = await loadValidScores(supabase, eligible, signal)
    if (scoreMissing && scoreMissing.max > 0) {
      const missing = eligible.filter(a => !scores.has(a.id))
        .sort((x, y) => y.created_at.localeCompare(x.created_at))
        .slice(0, scoreMissing.max)
      if (missing.length > 0) {
        const result = await scoreArticles(supabase, missing, { deadline: scoreMissing.deadline })
        scoringErrors.push(...result.errors)
        if (result.scored > 0) {
          const fresh = await loadValidScores(supabase, missing, signal)
          for (const [id, sc] of fresh) scores.set(id, sc)
        }
      }
    }
  } catch (e) {
    scoringErrors.push(String(e))
  }
  degraded = scores.size === 0 && scoringErrors.length > 0
  if (scoringErrors.length) console.error('[growth/candidates] scoring:', scoringErrors)

  const all: GrowthCandidate[] = eligible.map(({ heuristic, evidence, recency, ...a }) => {
    const sc = scores.get(a.id)
    return {
      ...a,
      scores: sc ? { practice: sc.practice, talk: sc.talk, wow: sc.wow, reason: sc.reason } : null,
      score: sc ? Math.max(sc.practice, sc.talk, sc.wow) / 10 : heuristic,
      _tie: [evidence, recency] as const,
    }
  }).sort((x, y) =>
    Number(!!y.scores) - Number(!!x.scores)
    || y.score - x.score
    || y._tie[0] - x._tie[0]
    || y._tie[1] - x._tie[1]
    || x.id.localeCompare(y.id)
  ).map(({ _tie, ...c }) => c)

  // Hide what repeats a recent post (cached verdicts; read errors throw)
  const posts = recentPosts(memory, likelyHumanClicks, now)
  const [postArticles, checks] = await Promise.all([loadTopicArticles(supabase, posts.map(p => p.id)), loadTopicChecks(supabase, all)])
  const ranked: GrowthCandidate[] = []
  const similar: SimilarCandidate[] = []
  for (const c of all) {
    const repeat = c.crowdFavorite ? null : repeatedPost(c.id, checks.get(c.id), posts, postArticles)
    if (!repeat) { ranked.push(c); continue }
    similar.push({ ...c, repeatReason: repeat.reason,
      post: { id: repeat.post.id, title: repeat.article.title, postedAt: new Date(repeat.post.postedAt).toISOString() } })
  }

  const staleBefore = now - STALE_UNSCORED_HOURS * 60 * 60 * 1000
  const staleUnscoredCount = ranked.filter(c => !c.scores && Date.parse(c.created_at) < staleBefore).length

  return {
    ranked, similar, pool: { articles: all, scoredCount: all.filter(c => c.scores).length, posts, postArticles },
    degraded, scoredCount: ranked.filter(c => c.scores).length, scoringErrors, restingCount, staleUnscoredCount,
  }
}

export type Recommendation = GrowthCandidate & { wildcard: boolean; poolRank: number }

/**
 * The panel's set: `size` items, one of them a deliberate low-ranked wildcard (owner, 2026-10-01:
 * room for serendipity; a bad one gets dismissed, which is more data). The wildcard is drawn first
 * from the bottom half of the SCORED pool — a low score, not a missing one — so it can never also
 * be a top pick; the rest are the highest-ranked others. It goes in a random position. Fewer than
 * 2 scored candidates → no wildcard.
 */
export function pickRecommendations(ranked: GrowthCandidate[], size = 10, random = Math.random): Recommendation[] {
  const withRank = ranked.map((c, i) => ({ ...c, poolRank: i + 1, wildcard: false }))
  const scored = withRank.filter(c => c.scores)
  let wildcard: Recommendation | null = null
  if (scored.length >= 2 && size >= 2) {
    const bottomHalf = scored.slice(Math.ceil(scored.length / 2))
    wildcard = { ...bottomHalf[Math.floor(random() * bottomHalf.length)], wildcard: true }
  }
  const top = withRank.filter(c => c.id !== wildcard?.id).slice(0, wildcard ? size - 1 : size)
  if (!wildcard) return top
  const at = Math.floor(random() * (top.length + 1))
  return [...top.slice(0, at), wildcard, ...top.slice(at)]
}
