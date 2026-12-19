// growth-007: which recent posts a candidate repeats — pure helpers, the incremental check, and the ranking's use of it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import { checkTopicRepeats, parseVerdicts, recentPosts, repeatedPost, topicInputHash, TOPIC_PROMPT_VERSION, TOPIC_REST_DAYS, type TopicArticle } from '../../lib/growth/topicRepeat'
import { rankGrowthCandidates } from '../../lib/growth/candidates'

const NOW = Date.parse('2026-12-19T09:00:00Z')
const DAY = 86_400_000
const ago = (days: number) => new Date(NOW - days * DAY).toISOString()
const art = (id: string, title = `T ${id}`): TopicArticle => ({ id, title, clinical_bottom_line: 'x' })
const map = (...a: TopicArticle[]) => new Map(a.map(x => [x.id, x]))

test('recentPosts: approved, already_published and 3+ clicks count; other outcomes, 2 clicks and old posts do not', () => {
  const posts = recentPosts([
    { article_id: 'a', outcome: 'approved', created_at: ago(10) },
    { article_id: 'b', outcome: 'already_published', created_at: ago(5) },
    { article_id: 'c', outcome: 'irrelevant', created_at: ago(5) },
    { article_id: 'old', outcome: 'approved', created_at: ago(TOPIC_REST_DAYS + 1) },
  ], new Map([['d', [NOW - 3 * DAY, NOW - 2 * DAY, NOW - DAY]], ['e', [NOW - DAY, NOW]], ['old', [NOW, NOW, NOW]]]), NOW)
  // a recorded date wins over later clicks on the same article ('old')
  assert.deepEqual(posts.map(p => p.id), ['d', 'b', 'a'])
})

test('repeatedPost: newest matching post; a changed post text, an expired post or itself never hides', () => {
  const posts = [{ id: 'p2', postedAt: NOW - DAY }, { id: 'p1', postedAt: NOW - 9 * DAY }]
  const m = (a: TopicArticle) => ({ hash: topicInputHash(a), reason: `like ${a.id}` })
  const check = { matches: { p1: m(art('p1')), p2: m(art('p2')), gone: m(art('gone')) }, compared: {} }
  assert.equal(repeatedPost('c', check, posts, map(art('p1'), art('p2')))?.reason, 'like p2')
  assert.equal(repeatedPost('c', check, posts, map(art('p1'), art('p2', 'edited')))?.post.id, 'p1')
  assert.equal(repeatedPost('c', { matches: { gone: check.matches.gone }, compared: {} }, posts, map(art('gone'))), null)
  assert.equal(repeatedPost('p2', { matches: { p2: check.matches.p2 }, compared: {} }, posts, map(art('p2'))), null)
  assert.equal(repeatedPost('c', undefined, posts, map(art('p1'))), null)
})

test('parseVerdicts: prose or fences around the array are fine; unknown ids and malformed entries stay unchecked', () => {
  const raw = 'Note [1] first.\n```json\n[{"id":"a","close":[{"post":"p","candidate_about":"drug X in cats","post_about":"drug X","same":true},{"post":"q","same":false}]},{"id":"b","close":[{"post":"nope","same":true}]},{"id":"c"},{"id":"x","close":[]},{"id":"d","close":[]},{"id":"e","close":[{"post":"p","candidate_about":" ","same":true}]}]\n```'
  assert.deepEqual(parseVerdicts(raw, ['a', 'b', 'c', 'd', 'e'], ['p', 'q']), [
    { id: 'a', matches: { p: 'drug X in cats' } }, { id: 'd', matches: {} }])
  // a self-corrected reply: the second array counts
  assert.deepEqual(parseVerdicts('[{"id":"a","close":[{"post":"zz","same":false}]}]\n\nCorrection:\n[{"id":"a","close":[]}]', ['a'], ['p']), [{ id: 'a', matches: {} }])
  // pretty-printed, with a nested list opening on its own line
  assert.deepEqual(parseVerdicts('[\n  {\n    "id": "a",\n    "close":\n    []\n  },\n  {\n    "id": "b",\n    "close":\n    [\n      { "post": "p", "candidate_about": "x", "same": true }\n    ]\n  }\n]', ['a', 'b'], ['p']),
    [{ id: 'a', matches: {} }, { id: 'b', matches: { p: 'x' } }])
  // key order doesn't matter, nor do brackets inside strings
  assert.deepEqual(parseVerdicts('[{"close":[{"same":true,"post":"p","candidate_about":"dogs [n=3]"}],"id":"a"}]', ['a'], ['p']), [{ id: 'a', matches: { p: 'dogs [n=3]' } }])
  assert.throws(() => parseVerdicts('[{"id":"a","close":[', ['a'], ['p']), /no JSON array/)
  assert.throws(() => parseVerdicts('I cannot do that', ['a'], ['p']), /no JSON array/)
})

/** In-memory growth_topic_checks */
function checksDb(rows = new Map<string, Record<string, unknown>>()) {
  const db = { from: () => ({
    select: () => ({ in: (_: string, ids: string[]) => ({ eq: async () => ({ data: ids.filter(i => rows.has(i)).map(i => rows.get(i)), error: null }) }) }),
    upsert: (list: Record<string, unknown>[]) => ({ abortSignal: async () => { for (const r of list) rows.set(r.article_id as string, r); return { error: null } } }),
  }) } as unknown as SupabaseClient
  return { db, rows }
}

test('checkTopicRepeats: compares each pair once, again when the post text changes, and drops the stale match', async () => {
  const { db, rows } = checksDb()
  const asked: string[][] = []
  let answer = ['p1']
  const judge = async (c: TopicArticle[], p: TopicArticle[]) => {
    asked.push(p.map(x => x.id))
    return c.map(x => ({ id: x.id, matches: Object.fromEntries(answer.filter(a => p.some(y => y.id === a)).map(a => [a, 'r'])) }))
  }
  const opts = () => ({ deadline: Date.now() + 60_000, judge })
  const p1 = { id: 'p1', postedAt: NOW - 2 * DAY }, p2 = { id: 'p2', postedAt: NOW - DAY }
  const matches = () => Object.keys(rows.get('c')!.matches as object)

  assert.deepEqual(await checkTopicRepeats(db, [art('c')], [p1], map(art('p1')), opts()), { checked: 1, unchecked: 0, errors: [] })
  await checkTopicRepeats(db, [art('c')], [p1], map(art('p1')), opts())                        // nothing new
  await checkTopicRepeats(db, [art('c')], [p2, p1], map(art('p1'), art('p2')), opts())         // only the new post
  assert.deepEqual(asked, [['p1'], ['p2']])
  assert.deepEqual(matches(), ['p1'])
  answer = []
  await checkTopicRepeats(db, [art('c')], [p2, p1], map(art('p1', 'edited'), art('p2')), opts())
  assert.deepEqual(asked[2], ['p1'])
  assert.deepEqual(matches(), [])
})

test('checkTopicRepeats: an omitted candidate or a failed call is reported as unchecked', async () => {
  const run = (judge: () => Promise<{ id: string; matches: Record<string, string | null> }[]>) =>
    checkTopicRepeats(checksDb().db, [art('a'), art('b')], [{ id: 'p', postedAt: NOW }], map(art('p')), { deadline: Date.now() + 60_000, judge })
  const partial = await run(async () => [{ id: 'a', matches: {} }])
  assert.deepEqual([partial.checked, partial.unchecked, partial.errors.length], [1, 1, 1])
  const failed = await run(async () => { throw new Error('refused') })
  assert.deepEqual([failed.checked, failed.unchecked, failed.errors.length], [0, 2, 1])
})

// ── in the ranking ──
function rankDb(rows: Record<string, unknown[]>, failing?: string) {
  return { from(table: string) {
    let byId = false
    const b: object = new Proxy({}, { get(_t, prop) {
      if (prop === 'then') {
        const key = table === 'articles' && byId ? 'articles_by_id' : table
        const res = failing === table ? { data: null, error: { message: `${table} unavailable` } } : { data: rows[key] ?? [], error: null }
        return (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(res).then(ok, bad)
      }
      return (...args: unknown[]) => { if (prop === 'in' && args[0] === 'id') byId = true; return b }
    } })
    return b
  } } as unknown as SupabaseClient
}
const full = (id: string, extra = {}) => ({ ...art(id), labels: ['Small Animal'], source_journal: 'J', publication_date: null, strength_of_evidence: null, created_at: ago(5), ...extra })
const row = (id: string, post: TopicArticle) => ({ article_id: id, prompt_version: TOPIC_PROMPT_VERSION, input_hash: topicInputHash(art(id)),
  matches: { [post.id]: { hash: topicInputHash(post), reason: 'same question' } }, compared: {} })

test('ranking: a repeat leaves the list and is returned with its post; the pool still holds it for the daily job', async () => {
  const r = await rankGrowthCandidates(rankDb({
    articles: [full('rep'), full('new')], articles_by_id: [art('post')],
    growth_agent_memory: [{ article_id: 'post', outcome: 'approved', created_at: ago(90) }],   // older than the 60-day window
    growth_topic_checks: [row('rep', art('post'))],
  }), { now: NOW })
  assert.deepEqual(r.ranked.map(c => c.id), ['new'])
  assert.deepEqual(r.similar.map(s => [s.id, s.post.id, s.repeatReason]), [['rep', 'post', 'same question']])
  assert.equal(r.pool.articles.length, 2)
})

test('ranking: back once the post is older than the rest period', async () => {
  const r = await rankGrowthCandidates(rankDb({
    articles: [full('rep')], articles_by_id: [art('post')],
    growth_agent_memory: [{ article_id: 'post', outcome: 'approved', created_at: ago(TOPIC_REST_DAYS + 1) }],
    growth_topic_checks: [row('rep', art('post'))],
  }), { now: NOW })
  assert.deepEqual(r.ranked.map(c => c.id), ['rep'])
})

test('ranking: automated clicks are not evidence of a post; signed-in ones are', async () => {
  const view = (extra: object) => ({ path: '/article/post', created_at: ago(3), user_id: null, traffic_class: 'suspected_fleet', ...extra })
  const run = (v: object) => rankGrowthCandidates(rankDb({
    articles: [full('rep')], articles_by_id: [art('post')], page_views: [v, v, v], growth_topic_checks: [row('rep', art('post'))],
  }), { now: NOW })
  assert.equal((await run(view({}))).similar.length, 0)
  assert.equal((await run(view({ user_id: 'u' }))).similar.length, 1)
})

test('ranking: a failed read of the verdicts throws — never "nothing repeats"', async () => {
  await assert.rejects(rankGrowthCandidates(rankDb({ articles: [full('a')] }, 'growth_topic_checks'), { now: NOW }), /load checks: growth_topic_checks unavailable/)
})
