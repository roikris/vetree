// Growth OS: hide recommendations that repeat a topic already posted (growth-007, Roi 2026-12-19).
// The other exclusions compare article ids, so a different study with the same message as a recent post looked new
// (gabapentin vs pregabalin in difficult cats, six days after posting one). Rule: a candidate Claude judged to repeat a
// post stays out of the list and the auto-pick for TOPIC_REST_DAYS after that post; the panel lists what it hid.
//
// Claude runs only in the daily job (scripts/score-growth-articles.mts); requests read the cached verdicts in
// growth_topic_checks (migration 096). Title similarity can't do this: the gabapentin pair scores 0.32 (pg_trgm), an
// unrelated gabapentin study 0.30. Calibrated with scripts/calibrate-topic-repeats.mts.
//
// Bump TOPIC_PROMPT_VERSION whenever TOPIC_PROMPT changes — older verdicts then stop counting as checked.

import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CLAUDE_MODEL, NO_UPFRONT_THINKING, responseText } from '@/lib/ai/model'

export const TOPIC_REST_DAYS = 182
export const TOPIC_PROMPT_VERSION = 1
/** A post never marked in the panel counts from this many social clicks: 1–2 can be a reader of another post moving on
 *  to this article, because later pages of a visit keep the first link's utm. */
export const UNRECORDED_POST_MIN_CLICKS = 3
const BATCH_SIZE = 20
const DAY = 24 * 60 * 60 * 1000

export const TOPIC_PROMPT = `A veterinarian posts one research article a day to the same audience of small-animal vets. You get the articles already POSTED and new CANDIDATES. For each candidate, list the posts it would feel like a repeat of.

A repeat: a follower who saw the post would say "you already posted this" — the same specific question (same drug, test, procedure or issue, for the same use in the same kind of patient or people) with the same kind of takeaway. A different study, journal or sample does not make it new. Papers from one guideline project are repeats when they are sections of the same chapter (the same chapter name in the title), not when they are different chapters.

Not a repeat: only the broad subject is shared — the same drug for another use, the same disease but another question (diagnosis vs treatment, accuracy of a device vs how owners feel about it) or another intervention (a trial of a different drug, product, diet or procedure for it), the same treatment type for another disease, or the same audience theme with another message. When unsure, it is not a repeat.

For every posted article that comes close, first write what each of the two is specifically about — name the exact drug, product, diet, test, procedure or issue, its use and the patients — then decide "same". Two different named products or diets for one disease are not the same. The one exception to comparing specifics: two sections of the same guideline chapter are the same, whatever each section covers.`

export type TopicArticle = { id: string; title: string; clinical_bottom_line: string | null }
export type RecentPost = { id: string; postedAt: number }
export type TopicMatch = { hash: string; reason: string | null }
/** matches / compared are keyed by posted article id and carry that post's text hash: an edited post is compared again */
export type TopicCheck = { matches: Record<string, TopicMatch>; compared: Record<string, string> }

/** What was posted in the last TOPIC_REST_DAYS, newest first. `clickTimes` = social clicks per article, likely-automated
 *  ones left out. */
export function recentPosts(
  memory: { article_id: string | null; outcome: string; created_at: string }[],
  clickTimes: Map<string, number[]>,
  now: number,
): RecentPost[] {
  const approved = new Map<string, number>()
  const published = new Map<string, number>()   // dismissed as "already published": Roi saying he posted it
  for (const m of memory) {
    const into = m.outcome === 'approved' ? approved : m.outcome === 'already_published' ? published : null
    if (!into || !m.article_id) continue
    into.set(m.article_id, Math.max(into.get(m.article_id) ?? 0, Date.parse(m.created_at)))
  }
  const posts = new Map<string, number>()
  for (const [id, times] of clickTimes) {
    if (times.length >= UNRECORDED_POST_MIN_CLICKS) posts.set(id, [...times].sort((a, b) => a - b)[UNRECORDED_POST_MIN_CLICKS - 1])
  }
  for (const [id, at] of published) posts.set(id, at)
  for (const [id, at] of approved) posts.set(id, at)
  return [...posts].map(([id, postedAt]) => ({ id, postedAt }))
    .filter(p => p.postedAt > now - TOPIC_REST_DAYS * DAY)
    .sort((a, b) => b.postedAt - a.postedAt || a.id.localeCompare(b.id))
}

/** The newest recent post this article repeats, or null. Expires by itself: `posts` only holds recent ones. */
export function repeatedPost(
  articleId: string, check: TopicCheck | undefined, posts: RecentPost[], postArticles: Map<string, TopicArticle>,
): { post: RecentPost; article: TopicArticle; reason: string | null } | null {
  if (!check) return null
  for (const post of posts) {
    const match = check.matches[post.id]
    const article = postArticles.get(post.id)
    if (match && article && post.id !== articleId && match.hash === topicInputHash(article)) return { post, article, reason: match.reason }
  }
  return null
}

export function topicInputHash(a: TopicArticle): string {
  return createHash('sha256').update(JSON.stringify([a.title, a.clinical_bottom_line])).digest('hex').slice(0, 16)
}

/** Valid cached verdicts (prompt version + input unchanged). Throws on a read error: an exclusion read never fails open. */
export async function loadTopicChecks(supabase: SupabaseClient, articles: TopicArticle[]): Promise<Map<string, TopicCheck>> {
  const out = new Map<string, TopicCheck>()
  const byId = new Map(articles.map(a => [a.id, a]))
  const ids = [...byId.keys()]
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('growth_topic_checks')
      .select('article_id, matches, compared, prompt_version, input_hash')
      .in('article_id', ids.slice(i, i + 100))
      .eq('prompt_version', TOPIC_PROMPT_VERSION)
    if (error) throw new Error(`[growth/topics] load checks: ${error.message}`)
    for (const r of data || []) {
      const a = byId.get(r.article_id)
      if (a && r.input_hash === topicInputHash(a)) out.set(r.article_id, { matches: r.matches, compared: r.compared })
    }
  }
  return out
}

/** matches: posted article id → why */
export type TopicVerdict = { id: string; matches: Record<string, string | null> }

/**
 * The last top-level JSON array of verdict objects in a reply. Claude sometimes writes a sentence before the array,
 * wraps it in a markdown fence, or corrects itself with a second array. Arrays nested inside one are never considered.
 */
function lastVerdictArray(raw: string): Record<string, unknown>[] | null {
  let found: Record<string, unknown>[] | null = null
  for (let i = raw.indexOf('['); i >= 0; i = raw.indexOf('[', i)) {
    let depth = 0, inString = false, end = -1
    for (let j = i; j < raw.length && end < 0; j++) {
      const ch = raw[j]
      if (inString) { if (ch === '\\') j++; else if (ch === '"') inString = false }
      else if (ch === '"') inString = true
      else if (ch === '[') depth++
      else if (ch === ']' && --depth === 0) end = j + 1
    }
    if (end < 0) { i++; continue }
    try {
      const value: unknown = JSON.parse(raw.slice(i, end))
      if (Array.isArray(value) && value.length && value.every(v => typeof v?.id === 'string')) found = value
      i = end
    } catch { i++ }
  }
  return found
}

/** Parse + validate one reply. Omitted candidates and malformed entries stay unchecked; unknown post ids are rejected. */
export function parseVerdicts(raw: string, candidateIds: string[], postIds: string[]): TopicVerdict[] {
  const parsed = lastVerdictArray(raw)
  if (!parsed) throw new Error('topic reply has no JSON array')
  const wanted = new Set(candidateIds)
  const known = new Set(postIds)
  const out = new Map<string, TopicVerdict>()
  for (const r of parsed) {
    const id = r?.id
    if (typeof id !== 'string' || !wanted.has(id) || out.has(id) || !Array.isArray(r.close)) continue
    const close = r.close as Record<string, unknown>[]
    const about = (c: Record<string, unknown>) => typeof c.candidate_about === 'string' ? c.candidate_about.trim().slice(0, 300) : ''
    // a repeat must say why: without it the candidate stays unchecked and is asked again
    if (!close.every(c => typeof c?.post === 'string' && known.has(c.post) && typeof c.same === 'boolean' && (!c.same || about(c)))) continue
    const matches: TopicVerdict['matches'] = {}
    for (const c of close) {
      if (c.same !== true || c.post === id) continue
      matches[c.post as string] = about(c)
    }
    out.set(id, { id, matches })
  }
  return [...out.values()]
}

/** One Claude call: which of `posts` does each candidate repeat? No database access. */
export async function judgeTopics(candidates: TopicArticle[], posts: TopicArticle[], signal: AbortSignal): Promise<TopicVerdict[]> {
  const Anthropic = (await import('@anthropic-ai/sdk')).default
  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  const line = (a: TopicArticle) => JSON.stringify({ id: a.id, title: a.title, bottom_line: a.clinical_bottom_line })
  // the posts are the same for every batch of a run: cached after the first call (the SDK's types predate cache_control)
  const system = [{ type: 'text' as const, text: `${TOPIC_PROMPT}\n\nPOSTED (one JSON per line):\n${posts.map(line).join('\n')}`, cache_control: { type: 'ephemeral' } }]
  const res = await anthropic.messages.create({
    ...NO_UPFRONT_THINKING,
    model: CLAUDE_MODEL,
    max_tokens: 8000,
    system,
    messages: [{ role: 'user', content: `CANDIDATES (one JSON per line):\n${candidates.map(line).join('\n')}\n\nReturn ONLY a JSON array, no text before or after it, covering every candidate: [{"id":"<candidate id>","close":[{"post":"<posted id>","candidate_about":"<max 100 characters>","post_about":"<max 100 characters>","same":true|false}]}]. List EVERY posted article it repeats, plus at most 2 that only come close. Use "close":[] when nothing comes close.` }],
  }, { signal, maxRetries: 0 })
  return parseVerdicts(responseText(res), candidates.map(c => c.id), posts.map(p => p.id))
}

/** Titles + bottom lines for these posts (deleted articles are simply missing). Throws on a read error. */
export async function loadTopicArticles(supabase: SupabaseClient, ids: string[]): Promise<Map<string, TopicArticle>> {
  const out = new Map<string, TopicArticle>()
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('articles').select('id, title, clinical_bottom_line').in('id', ids.slice(i, i + 100))
    if (error) throw new Error(`[growth/topics] load posts: ${error.message}`)
    for (const a of data || []) out.set(a.id, a)
  }
  return out
}

/**
 * Bring every candidate's verdict up to date with `posts`. Incremental: a candidate is compared only with posts it has
 * not been compared with yet (or whose text changed since); still-valid matches are kept. Stops at `deadline` (epoch
 * ms). Returns how many candidates are still not up to date, and any batch errors.
 */
export async function checkTopicRepeats(
  supabase: SupabaseClient,
  candidates: TopicArticle[],
  posts: RecentPost[],
  postArticles: Map<string, TopicArticle>,
  { deadline, judge = judgeTopics }: { deadline: number; judge?: typeof judgeTopics },
): Promise<{ checked: number; unchecked: number; errors: string[] }> {
  const checks = await loadTopicChecks(supabase, candidates)
  const hashes = new Map<string, string>()
  for (const p of posts) { const a = postArticles.get(p.id); if (a) hashes.set(p.id, topicInputHash(a)) }

  // candidates that need the same posts share calls (normally two groups: never checked, checked yesterday)
  const groups = new Map<string, { postIds: string[]; candidates: TopicArticle[] }>()
  let unchecked = 0
  for (const c of candidates) {
    const compared = checks.get(c.id)?.compared
    const due = [...hashes.keys()].filter(id => id !== c.id && compared?.[id] !== hashes.get(id))
    if (due.length === 0) continue
    unchecked++
    const key = due.join(',')
    const group = groups.get(key) ?? { postIds: due, candidates: [] }
    group.candidates.push(c)
    groups.set(key, group)
  }

  const signal = AbortSignal.timeout(Math.max(0, deadline - Date.now()))
  let checked = 0
  const errors: string[] = []
  for (const { postIds, candidates: list } of groups.values()) {
    for (let i = 0; i < list.length; i += BATCH_SIZE) {
      if (deadline - Date.now() < 10_000) break
      const batch = list.slice(i, i + BATCH_SIZE)
      try {
        const verdicts = await judge(batch, postIds.map(id => postArticles.get(id)!), signal)
        const byId = new Map(batch.map(c => [c.id, c]))
        const rows = verdicts.map(v => {
          const old = checks.get(v.id)
          // keep what was decided about posts that are still recent and unchanged; this reply decides the rest
          const kept = (id: string, hash: string) => hashes.get(id) === hash && !postIds.includes(id)
          const matches: Record<string, TopicMatch> = Object.fromEntries(Object.entries(old?.matches ?? {}).filter(([id, m]) => kept(id, m.hash)))
          const compared: Record<string, string> = Object.fromEntries(Object.entries(old?.compared ?? {}).filter(([id, h]) => kept(id, h)))
          for (const id of postIds) compared[id] = hashes.get(id)!
          for (const [id, reason] of Object.entries(v.matches)) matches[id] = { hash: hashes.get(id)!, reason }
          return {
            article_id: v.id, matches, compared,
            prompt_version: TOPIC_PROMPT_VERSION,
            model: CLAUDE_MODEL,
            input_hash: topicInputHash(byId.get(v.id)!),
            checked_at: new Date().toISOString(),
          }
        })
        if (rows.length) {
          const { error } = await supabase.from('growth_topic_checks').upsert(rows, { onConflict: 'article_id' }).abortSignal(signal)
          if (error) throw new Error(`[growth/topics] upsert: ${error.message}`)
        }
        checked += rows.length
        if (rows.length < batch.length) errors.push(`topic reply covered ${rows.length}/${batch.length} articles`)
      } catch (e) {
        errors.push(String(e))
      }
    }
  }
  return { checked, unchecked: unchecked - checked, errors }
}
