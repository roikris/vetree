// Calibrate the "repeats a recent post" judge (lib/growth/topicRepeat.ts, growth-007) on Roi's own decisions.
// READ-ONLY on the database; makes paid Claude calls (about 85 small calls for the full run). Writes nothing.
//   set -a && source .env.local && set +a && npx tsx scripts/calibrate-topic-repeats.mts [--labels-only]
//
// 1. LABELS — the 2026-12-19 list he reviewed (hide 3, keep the rest) + pairs he dismissed as "already published".
// 2. BACKTEST — every recorded post of the last 90 days against the posts before it: he chose to post these, so a
//    match is an article the rule would have hidden from him. Listed for a person to judge, not a pass/fail.
// The labels run LABEL_RUNS times: a verdict that flips between runs is a weak prompt. Exit 1 when any run gets one wrong.
import { createClient } from '@supabase/supabase-js'
import { judgeTopics, loadTopicArticles, recentPosts, TOPIC_REST_DAYS, type TopicArticle } from '../lib/growth/topicRepeat'

// candidate, the day it was judged, the post it repeats (null = must not be hidden)
const LABELS: [string, string, string | null][] = [
  ['pubmed-43193464', '2026-12-19', 'pubmed-42994090'],  // gabapentin vs pregabalin, difficult cats
  ['pubmed-43200583', '2026-12-19', 'pubmed-42754303'],  // atinvicitinib
  ['pubmed-42981827', '2026-12-19', 'pubmed-42901122'],  // owners and anesthesia risk
  ['pubmed-43049228', '2026-11-29', 'pubmed-43070096'],  // RECOVER CPR, another part — dismissed "already published"
  ['pubmed-42762828', '2026-11-03', 'pubmed-42803133'],  // TPLO infections meta-analysis — same
  ['pubmed-43201067', '2026-12-19', null],  // topical-first pyoderma
  ['pubmed-43008073', '2026-12-19', null],  // low-fat hydrolyzed diet, enteropathy
  ['pubmed-43140813', '2026-12-19', null],  // lymphocyte x albumin, epilepsy
  ['pubmed-43206631', '2026-12-19', null],  // glucose monitor accuracy, cats
  ['pubmed-42991561', '2026-12-19', null],  // access barriers, older owners
  ['pubmed-42936201', '2026-12-19', null],  // diet choice, pet and child caregivers
]
const LABEL_RUNS = 5
const BACKTEST_DAYS = 90
const DAY = 24 * 60 * 60 * 1000

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key || !process.env.ANTHROPIC_API_KEY) throw new Error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / ANTHROPIC_API_KEY')
const db = createClient(url, key)

type Memory = { article_id: string; outcome: string; created_at: string }
const memory: Memory[] = []
for (let from = 0; ; from += 1000) {
  const { data, error } = await db.from('growth_agent_memory').select('article_id, outcome, created_at')
    .not('article_id', 'is', null).order('created_at').order('id').range(from, from + 999)
  if (error) throw new Error(error.message)
  memory.push(...data as Memory[])
  if (data.length < 1000) break
}

/** Posts known before `at` (recorded posts only — enough for a calibration). */
const postsBefore = (at: number) => recentPosts(memory.filter(m => Date.parse(m.created_at) < at), new Map(), at)
const signal = AbortSignal.timeout(20 * 60_000)

/** One call per candidate day: every candidate is judged against what had been posted by then. */
async function judge(items: { id: string; at: number }[]) {
  const days = new Map<number, string[]>()
  for (const i of items) days.set(i.at, [...(days.get(i.at) ?? []), i.id])
  const out = new Map<string, Record<string, string | null>>()
  const run = async ([at, ids]: [number, string[]]) => {
    const posts = postsBefore(at).filter(p => !ids.includes(p.id))
    const text = await loadTopicArticles(db, [...ids, ...posts.map(p => p.id)])
    const pick = (list: string[]) => list.map(i => text.get(i)).filter((a): a is TopicArticle => !!a)
    const ask = () => judgeTopics(pick(ids), pick(posts.map(p => p.id)), signal)
    // one retry on an unreadable reply, like the daily job's second pass
    for (const v of await ask().catch(e => { console.error(`retrying one call: ${String(e).slice(0, 120)}`); return ask() })) out.set(v.id, v.matches)
  }
  const queue = [...days]
  await Promise.all(Array.from({ length: 4 }, async () => { for (let d = queue.shift(); d; d = queue.shift()) await run(d) }))
  return out
}

const israelMorning = (day: string) => Date.parse(`${day}T06:00:00Z`)
const titles = async (ids: string[]) => loadTopicArticles(db, [...new Set(ids)])

const runs = await Promise.all(Array.from({ length: LABEL_RUNS }, () => judge(LABELS.map(([id, day]) => ({ id, at: israelMorning(day) })))))
const t1 = await titles([...LABELS.map(l => l[0]), ...runs.flatMap(v => [...v.values()].flatMap(m => Object.keys(m)))])
let wrong = 0
console.log(`LABELS, ${LABEL_RUNS} runs (rest ${TOPIC_REST_DAYS} days)`)
for (const [id, , want] of LABELS) {
  const right = runs.filter(v => { const m = v.get(id); return !!m && (want ? want in m : Object.keys(m).length === 0) }).length
  if (right < LABEL_RUNS) wrong++
  console.log(`${right}/${LABEL_RUNS} ${want ? 'hide' : 'keep'}  ${t1.get(id)?.title.slice(0, 90)}`)
  const seen = new Map(runs.flatMap(v => Object.entries(v.get(id) ?? {})))
  for (const [m, why] of seen) console.log(`         ~ ${t1.get(m)?.title.slice(0, 80)} — ${why}`)
}
console.log(`${LABELS.length - wrong}/${LABELS.length} labels right in every run\n`)

if (!process.argv.includes('--labels-only')) {
  const first = new Map<string, number>()
  for (const m of memory) if (m.outcome === 'approved' && !first.has(m.article_id)) first.set(m.article_id, Date.parse(m.created_at))
  const since = Date.now() - BACKTEST_DAYS * DAY
  const items = [...first].filter(([, at]) => at > since).map(([id, at]) => ({ id, at }))
  const back = await judge(items)
  const hits = items.filter(i => Object.keys(back.get(i.id) ?? {}).length)
  const t2 = await titles(hits.flatMap(h => [h.id, ...Object.keys(back.get(h.id)!)]))
  console.log(`BACKTEST: ${hits.length} of ${back.size}/${items.length} posts he made would have been hidden`)
  for (const h of hits) {
    console.log(`- ${new Date(h.at).toISOString().slice(0, 10)} ${t2.get(h.id)?.title.slice(0, 110)}`)
    for (const [m, why] of Object.entries(back.get(h.id)!)) console.log(`    ~ ${new Date(first.get(m) ?? 0).toISOString().slice(0, 10)} ${t2.get(m)?.title.slice(0, 90)} — ${why}`)
  }
}
process.exit(wrong ? 1 : 0)
