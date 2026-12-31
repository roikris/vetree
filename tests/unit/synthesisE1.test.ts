// synthesis-001 (E1): the arrival decision, typed-search marker, unit draw, citation links, per-event schemas, the
// analysis (Wilson / Newcombe, one outcome per enrollment) and the harm rule — plus the real SynthesisWrapper +
// SynthesisPanel rendered in happy-dom with fetch stubbed, COUNTING /api/synthesis/generate requests (paid calls).
import { test, before, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import Module from 'node:module'
import { Window } from 'happy-dom'
import {
  decideArrival, consumeTypedSearch, markTypedSearch, ensureUnit, readUnit, e1ArticleHref, citationsToMarkdown,
  citationNumber, synthesisRequestMeta, wilson, newcombeDiff, analyzeE1, harmSummary, E1_UNIT_KEY, E1_PENDING_KEY,
  DOCUMENT_ID, enrolledSearches, enrollmentsBefore, secondaryCounts, type ArrivalInput, type ArrivalContext,
} from '../../lib/synthesis/e1'
import { sanitizeSynthesisDetail, isAcceptedSynthesisName } from '../../lib/analytics/synthesisDetail'
import { E1_START } from '../../lib/synthesis/experiment'

const U1 = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const S1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const S2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

class MemStorage {
  m = new Map<string, string>()
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
  removeItem(k: string) { this.m.delete(k) }
}

// ── Pure rules ───────────────────────────────────────────────────────────────────────────────────────────────────
const base: ArrivalInput = {
  query: 'feline hypertension', synthesisOn: true, autorunOn: true, automated: false, chip: false, explicit: false,
  inWindow: true, typed: true, unfiltered: true, unit: { unit_id: U1, arm: 'auto' },
}

test('decideArrival: typed + unfiltered + unit → enrolled; the arm decides auto-run', () => {
  assert.deepEqual(decideArrival(base), { canSynthesize: true, open: 'auto', enroll: true })
  assert.deepEqual(decideArrival({ ...base, unit: { unit_id: U1, arm: 'button' } }), { canSynthesize: true, open: null, enroll: true })
})

test('decideArrival: chips, automated browsers and a pause never auto-run or enroll; explicit opens regardless', () => {
  for (const o of [{ chip: true }, { automated: true }, { autorunOn: false }]) {
    assert.deepEqual(decideArrival({ ...base, ...o }), { canSynthesize: true, open: null, enroll: false }, JSON.stringify(o))
  }
  assert.deepEqual(decideArrival({ ...base, explicit: true, autorunOn: false }), { canSynthesize: true, open: 'explicit', enroll: false })
  assert.equal(decideArrival({ ...base, explicit: true, automated: true }).open, null)
})

test('decideArrival: not typed / filtered / no storage → not enrolled; outside the window → run 2 behaviour', () => {
  assert.equal(decideArrival({ ...base, typed: false }).enroll, false)
  assert.equal(decideArrival({ ...base, typed: false, unit: { unit_id: U1, arm: 'button' } }).open, null, 'a browser keeps its arm')
  assert.equal(decideArrival({ ...base, unfiltered: false }).enroll, false)
  assert.deepEqual(decideArrival({ ...base, unit: null }), { canSynthesize: true, open: 'auto', enroll: false })
  assert.deepEqual(decideArrival({ ...base, inWindow: false, unit: { unit_id: U1, arm: 'button' } }), { canSynthesize: true, open: 'auto', enroll: false })
  assert.equal(decideArrival({ ...base, query: 'ab' }).canSynthesize, false)
  assert.equal(decideArrival({ ...base, synthesisOn: false }).open, null)
})

test('typed marker: one use, this query only, a real navigation of this page load, at most 60 s old', () => {
  const s = new MemStorage()
  const target = '/?search=feline+hypertension'
  const here = (o: Partial<ArrivalContext> = {}): ArrivalContext => ({ here: target, doc: DOCUMENT_ID, navType: 'navigate', firstInDocument: false, ...o })
  // search box (in-app navigation): valid in this same document only
  markTypedSearch(s, '  feline hypertension ', '/', true, 1000)
  assert.equal(consumeTypedSearch(s, 'feline hypertension', here(), 2000), true)
  assert.equal(consumeTypedSearch(s, 'feline hypertension', here(), 2000), false, 'one use')
  markTypedSearch(s, 'feline hypertension', '/', true, 1000)
  assert.equal(consumeTypedSearch(s, 'feline hypertension', here({ doc: 'another-load' }), 2000), false, 'a reload is another document')
  markTypedSearch(s, 'feline hypertension', '/', true, 0)
  assert.equal(consumeTypedSearch(s, 'feline hypertension', here(), 60_001), false, 'stale')
  markTypedSearch(s, 'cats', '/', true, 0)
  assert.equal(consumeTypedSearch(s, 'dogs', here({ here: '/?search=dogs' }), 10), false)
  assert.equal(s.getItem(E1_PENDING_KEY), null, 'removed even when it did not match')
  // the same search submitted again on its own results page: no navigation
  markTypedSearch(s, 'feline hypertension', target, true, 0)
  assert.equal(consumeTypedSearch(s, 'feline hypertension', here(), 10), false)
  // landing form (full page load): only the first results page of a document loaded by that navigation
  const landing = () => markTypedSearch(s, 'feline hypertension', '/', false, 0)
  landing(); assert.equal(consumeTypedSearch(s, 'feline hypertension', here({ doc: 'new-load', firstInDocument: true }), 10), true)
  landing(); assert.equal(consumeTypedSearch(s, 'feline hypertension', here({ navType: 'reload', firstInDocument: true }), 10), false, 'reload while searching')
  landing(); assert.equal(consumeTypedSearch(s, 'feline hypertension', here({ navType: 'back_forward', firstInDocument: true }), 10), false)
  landing(); assert.equal(consumeTypedSearch(s, 'feline hypertension', here({ firstInDocument: false }), 10), false)
  landing(); assert.equal(consumeTypedSearch(s, 'feline hypertension', here({ navType: 'unknown', firstInDocument: true }), 10), false, 'no timing entry: not confirmed')
  // the search box names its destination: a view switch before results mount is another address
  markTypedSearch(s, 'renal', '/', true, 0, '/?search=renal')
  assert.equal(consumeTypedSearch(s, 'renal', here({ here: '/?search=renal&view=list' }), 10), false)
  markTypedSearch(s, 'renal', '/', true, 0, '/?search=renal')
  assert.equal(consumeTypedSearch(s, 'renal', here({ here: '/?search=renal' }), 10), true)
  assert.equal(consumeTypedSearch(null, 'x', here()), false)
})

test('unit: drawn once and kept; malformed or unavailable storage → none', () => {
  const s = new MemStorage()
  const u = ensureUnit(s, () => U1, () => 0)
  assert.deepEqual(u, { unit_id: U1, arm: 'button' })
  assert.deepEqual(ensureUnit(s, () => U2, () => 1), u, 'not redrawn')
  s.setItem(E1_UNIT_KEY, '{"unit_id":"x","arm":"auto"}')
  assert.equal(readUnit(s), null)
  assert.equal(ensureUnit(null), null)
  const broken = { getItem: () => null, setItem: () => { throw new Error('quota') }, removeItem: () => {} }
  assert.equal(ensureUnit(broken), null)
})

test('links: tagged only for an enrolled search', () => {
  assert.equal(e1ArticleHref('abc'), '/article/abc')
  assert.equal(e1ArticleHref('abc', S1), `/article/abc?e1=${S1}`)
})

test('citations: anchored and bare [n] become #cite-n links; unknown hrefs are not citations', () => {
  const html = 'Lower BP <a href="/article/x" class="citation-link" title="T">[1]</a> and [2]; see [3](https://x.y).'
  assert.equal(citationsToMarkdown(html), 'Lower BP [\\[1\\]](#cite-1) and [\\[2\\]](#cite-2); see [3](https://x.y).')
  assert.equal(citationNumber('#cite-12'), 12)
  assert.equal(citationNumber('https://evil.example/#cite-1'), null)
})

test('request meta: only well-formed values are recorded', () => {
  assert.deepEqual(synthesisRequestMeta({ search_id: S1, arm: 'auto', trigger: 'click', attempt_id: S2 }), { search_id: S1, arm: 'auto', trigger: 'click', attempt_id: S2 })
  assert.deepEqual(synthesisRequestMeta({ search_id: 'x', arm: 'yes', trigger: 'cron', query: 'q' }), { search_id: null, arm: null, trigger: null, attempt_id: null })
})

test('event schemas: allowlisted fields only — no query text, bad values dropped; other events untouched', () => {
  assert.deepEqual(sanitizeSynthesisDetail('synthesis_seen', { search_id: S1, unit_id: U1, arm: 'auto', query: 'secret' }), { search_id: S1, unit_id: U1, arm: 'auto' })
  assert.deepEqual(sanitizeSynthesisDetail('synthesis_citation_click', { search_id: S1, arm: 'button', citation_id: 99, article_id: 'a b', location: 'inline' }), { search_id: S1, arm: 'button', location: 'inline' })
  assert.deepEqual(sanitizeSynthesisDetail('synthesis_e1_view', { search_id: S1, unit_id: U1, arm: 'auto', article_id: 'felinehypertension' }), { search_id: S1, unit_id: U1, arm: 'auto' }, 'a typed word is not an article id')
  assert.equal(sanitizeSynthesisDetail('synthesis_e1_view', { article_id: 'pubmed-29708273' })?.article_id, 'pubmed-29708273')
  assert.equal(sanitizeSynthesisDetail('synthesis_e1_view', { article_id: '694a7cbefaa7b8756b80f062' })?.article_id, '694a7cbefaa7b8756b80f062')
  assert.deepEqual(sanitizeSynthesisDetail('synthesis_engaged', { query: 'q' }), {})
  assert.equal(sanitizeSynthesisDetail('wall_shown', { view_count: 3 }), null)
})

test('event route names: synthesis_* only with a browser schema — server-only names and typos refused', () => {
  for (const n of ['synthesis_seen', 'synthesis_e1_view', 'synthesis_client_error', 'wall_shown', 'signup_error']) assert.equal(isAcceptedSynthesisName(n), true, n)
  for (const n of ['synthesis_attempt', 'synthesis_run', 'synthesis_blocked', 'synthesis_failed', 'synthesis_insufficient', 'synthesis_engaged', 'synthesis_seeen']) assert.equal(isAcceptedSynthesisName(n), false, n)
})

test('wilson / newcombe: textbook values', () => {
  const [lo, hi] = wilson(5, 10)!
  assert.ok(Math.abs(lo - 0.2366) < 1e-3 && Math.abs(hi - 0.7634) < 1e-3)
  assert.equal(wilson(0, 0), null)
  // Newcombe (1998) example: 56/70 vs 48/80 → 0.2000, 95% CI 0.0524 to 0.3339
  const d = newcombeDiff(56, 70, 48, 80)!
  assert.ok(Math.abs(d.estimate - 0.2) < 1e-9)
  assert.ok(Math.abs(d.lo - 0.0524) < 1e-3 && Math.abs(d.hi - 0.3339) < 1e-3, JSON.stringify(d))
})

test('analyzeE1: first search per browser, view within 30 min with the same (search, unit), each enrollment once', () => {
  const t = (min: number) => new Date(Date.UTC(2027, 0, 10, 12, 0) + min * 60_000).toISOString()
  const eligible = [
    { created_at: t(0), detail: { search_id: S1, unit_id: U1, arm: 'auto' } },
    { created_at: t(1), detail: { search_id: S1, unit_id: U1, arm: 'auto' } },            // duplicate delivery
    { created_at: t(40), detail: { search_id: S2, unit_id: U1, arm: 'auto' } },           // the same browser's 2nd search
    { created_at: t(0), detail: { search_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', unit_id: U2, arm: 'button' } },
  ]
  const views = [
    { created_at: t(10), detail: { search_id: S1, unit_id: U1 } },
    { created_at: t(12), detail: { search_id: S1, unit_id: U1 } },                        // counted once
    { created_at: t(5), detail: { search_id: S2, unit_id: U2 } },                         // another browser: not S2's
    { created_at: t(80), detail: { search_id: S2, unit_id: U1 } },                        // 40 min after S2: too late
  ]
  const a = analyzeE1(eligible, views)
  assert.deepEqual([a.arms.auto.units, a.arms.auto.unitsWithView, a.arms.auto.searches, a.arms.auto.searchesWithView], [1, 1, 2, 1])
  assert.deepEqual([a.arms.button.units, a.arms.button.unitsWithView], [1, 0])
  assert.equal(a.enoughUnits, false)
  assert.equal(a.difference, null, 'below 10 browsers per arm: counts only')
  assert.equal(a.arms.auto.share, null, 'no per-arm share below the threshold either')
  assert.equal(a.arms.auto.interval, null)
  const w = analyzeE1(eligible, views, [{ created_at: t(0), detail: { search_id: S1, unit_id: U1 } }])
  assert.deepEqual([w.arms.auto.units, w.arms.auto.searches], [1, 1], 'the withdrawn S1 is gone; S2 is now the first search')
})

test('analyzeE1: a view row recorded just before its enrollment row still counts; 10 vs 9 browsers → counts only', () => {
  const t = (min: number) => new Date(Date.UTC(2027, 0, 10, 12, 0) + min * 60_000).toISOString()
  const unit = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
  const search = (i: number) => `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`
  const eligible = [
    ...Array.from({ length: 10 }, (_, i) => ({ created_at: t(1), detail: { search_id: search(i), unit_id: unit(i), arm: 'auto' } })),
    ...Array.from({ length: 9 }, (_, i) => ({ created_at: t(1), detail: { search_id: search(100 + i), unit_id: unit(100 + i), arm: 'button' } })),
  ]
  const views = [{ created_at: t(0), detail: { search_id: search(0), unit_id: unit(0) } }]
  const a = analyzeE1(eligible, views)
  assert.equal(a.arms.auto.unitsWithView, 1)
  assert.equal(a.enoughUnits, false)
  assert.equal(a.arms.auto.share, null)
  eligible.push({ created_at: t(2), detail: { search_id: search(200), unit_id: unit(200), arm: 'button' } })
  const b = analyzeE1(eligible, views)
  assert.equal(b.enoughUnits, true)
  assert.equal(b.arms.auto.share, 0.1)
  assert.ok(b.arms.button.interval && b.difference)
})

test('reminder: enrolled per arm = distinct well-formed searches, as the dashboard', async () => {
  const reminder = (await import('../../.github/workflows/scripts/growth-daily-reminder.js')).default
  const rows = [
    { detail: { search_id: S1, unit_id: U1, arm: 'auto' } }, { detail: { search_id: S1, unit_id: U1, arm: 'auto' } },
    { detail: { search_id: S2, unit_id: U2, arm: 'button' } }, { detail: { search_id: U2, arm: 'button' } }, { detail: null },
  ].map(r => ({ event_name: 'synthesis_eligible', ...r }))
  assert.deepEqual(reminder.enrolledPerArm(rows), { auto: 1, button: 1 })
  rows.push({ event_name: 'synthesis_unenrolled', detail: { search_id: S2, unit_id: U2 } as never })
  assert.deepEqual(reminder.enrolledPerArm(rows), { auto: 1, button: 0 }, 'a withdrawn enrollment is not counted')
})

test('harm: distinct attempts; harmful once, even after a run; flag at ≥ 20 and > 25%', () => {
  const ids = Array.from({ length: 20 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
  const rows = ids.flatMap(id => [{ event_name: 'synthesis_attempt', detail: { attempt_id: id } }, { event_name: 'synthesis_run', detail: { attempt_id: id } }])
  for (const id of ids.slice(0, 5)) rows.push({ event_name: 'synthesis_client_error', detail: { attempt_id: id } }, { event_name: 'synthesis_failed', detail: { attempt_id: id } })
  assert.deepEqual(harmSummary(rows), { attempts: 20, harmful: 5, rate: 0.25, flagged: false })
  rows.push({ event_name: 'synthesis_busy_timeout', detail: { attempt_id: ids[6] } })
  assert.equal(harmSummary(rows).flagged, true)
  assert.equal(harmSummary([{ event_name: 'synthesis_failed', detail: {} }]).attempts, 0)
})

// ── Rendered: SynthesisWrapper + SynthesisPanel (happy-dom) ─────────────────────────────────────────────────────
const win = new Window({ url: 'https://vetree.app/' })
const g = globalThis as Record<string, unknown>
for (const key of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'Node', 'Element', 'Event', 'getComputedStyle', 'localStorage', 'sessionStorage']) {
  g[key] = (win as unknown as Record<string, unknown>)[key === 'window' ? 'window' : key] ?? (key === 'window' ? win : undefined)
}
g.window = win
g.IS_REACT_ACT_ENVIRONMENT = true
if (typeof g.navigator === 'undefined') g.navigator = win.navigator
Object.defineProperty(g.navigator as object, 'webdriver', { value: false, configurable: true })
g.IntersectionObserver = class { observe() {} disconnect() {} unobserve() {} }

let flags: Record<string, boolean> = {}
let flagGate: Promise<void> = Promise.resolve()
let generateBodies: Record<string, unknown>[] = []
let events: { event_name: string; detail: Record<string, unknown> }[] = []
let generateAnswers: (() => { status: number; body: unknown })[] = []
const okSynthesis = () => ({ status: 200, body: { synthesis_html: 'Text [1]', articles: [{ citation_id: 1, id: 'art1', title: 'T', journal: 'J', year: 2026 }] } })
g.fetch = async (url: string, init?: { body?: string }) => {
  let status = 200, body: unknown = {}
  if (url.startsWith('/api/admin/feature-flags')) await flagGate
  if (url.startsWith('/api/admin/feature-flags')) body = { flags: Object.entries(flags).map(([flag_name, enabled]) => ({ flag_name, enabled })) }
  else if (url === '/api/synthesis/generate') {
    generateBodies.push(JSON.parse(init!.body!))
    ;({ status, body } = (generateAnswers.shift() ?? okSynthesis)())
  } else if (url === '/api/analytics/event') events.push(JSON.parse(init!.body!))
  return { ok: status >= 200 && status < 300, status, json: async () => body, clone() { return this } }
}

const abs = (p: string) => path.join(process.cwd(), p)
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
function fakeModule(filename: string, exports: Record<string, unknown>) {
  const m = new Module(filename)
  m.filename = filename
  m.loaded = true
  m.exports = exports
  require.cache[filename] = m
}
let React: any, act: any, createRoot: any, SynthesisWrapper: any, useE1Search: any
let childSearchId: string | null | undefined
before(() => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse(`${E1_START}T12:00:00Z`) + 3 * 86400000 })
  fakeModule(require.resolve('next/navigation'), { useSearchParams: () => new URLSearchParams(win.location.search) })
  React = require('react')
  act = React.act
  createRoot = require('react-dom/client').createRoot
  ;({ SynthesisWrapper } = require(abs('components/synthesis/SynthesisWrapper.tsx')))
  ;({ useE1Search } = require(abs('lib/synthesis/e1Context.ts')))
})
beforeEach(() => {
  win.localStorage.clear(); win.sessionStorage.clear()
  flags = { topic_synthesis: true, synthesis_autorun: true }
  generateBodies = []; events = []; generateAnswers = []; childSearchId = undefined; flagGate = Promise.resolve()
})

const flush = async (ms = 0) => { await act(async () => { await new Promise(r => setTimeout(r, ms)) }) }
function Child() {
  const e1 = useE1Search()
  React.useEffect(() => { childSearchId = e1?.search_id ?? null })
  return null
}

async function arrive(url: string, opts: { typed?: boolean; arm?: 'auto' | 'button'; from?: string; waitFlags?: boolean } = {}) {
  if (opts.arm) win.localStorage.setItem(E1_UNIT_KEY, JSON.stringify({ unit_id: U1, arm: opts.arm }))
  win.happyDOM.setURL(`https://vetree.app${url}`)
  const q = new URLSearchParams(url.slice(url.indexOf('?'))).get('search') ?? ''
  if (opts.typed) markTypedSearch(win.sessionStorage, q, opts.from ?? '/', true, Date.now())
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  const render = () => root.render(React.createElement(SynthesisWrapper, { searchQuery: q, unfiltered: true }, React.createElement(Child)))
  await act(async () => { render() })
  await flush(); await flush()
  return { el, root, render }
}
const opened = (el: any) => !el.querySelector('[data-testid="synthesis-open"]')

test('rendered: typed search, auto arm → one auto request, enrolled, results get the search id', async () => {
  const { el, root } = await arrive('/?search=feline%20hypertension', { typed: true, arm: 'auto' })
  assert.equal(generateBodies.length, 1)
  assert.equal(generateBodies[0].trigger, 'auto')
  assert.equal(generateBodies[0].arm, 'auto')
  const eligible = events.filter(e => e.event_name === 'synthesis_eligible')
  assert.equal(eligible.length, 1)
  assert.equal(childSearchId, eligible[0].detail.search_id)
  assert.equal(generateBodies[0].search_id, eligible[0].detail.search_id)
  // its citation carries the search id and is a real link
  const cite = el.querySelector('a[title="T"]')
  assert.equal(cite?.getAttribute('href'), `/article/art1?e1=${eligible[0].detail.search_id}`)
  assert.ok(opened(el))
  await act(async () => { root.unmount() })
})

test('rendered: typed search, button arm → no request until the button is clicked (trigger click)', async () => {
  const { el, root } = await arrive('/?search=feline%20hypertension', { typed: true, arm: 'button' })
  assert.equal(generateBodies.length, 0)
  assert.equal(events.filter(e => e.event_name === 'synthesis_eligible').length, 1)
  await act(async () => { (el.querySelector('[data-testid="synthesis-open"]') as unknown as { click(): void }).click() })
  await flush()
  assert.equal(generateBodies.length, 1)
  assert.equal(generateBodies[0].trigger, 'click')
  await act(async () => { root.unmount() })
})

test('rendered: a chip arrival → button, no request, not enrolled, results untagged', async () => {
  const { root } = await arrive('/?search=feline%20hypertension&via=chip', { typed: true, arm: 'auto' })
  assert.equal(generateBodies.length, 0)
  assert.equal(events.filter(e => e.event_name === 'synthesis_eligible').length, 0)
  assert.equal(childSearchId, null)
  await act(async () => { root.unmount() })
})

test('rendered: the same text arriving as a chip closes an open auto panel, with no new request', async () => {
  const { el, root, render } = await arrive('/?search=feline%20hypertension', { typed: true, arm: 'auto' })
  assert.equal(generateBodies.length, 1)
  win.happyDOM.setURL('https://vetree.app/?search=feline%20hypertension&via=chip')
  await act(async () => { render() })
  await flush(); await flush()
  assert.equal(generateBodies.length, 1)
  assert.ok(!opened(el), 'the button is shown, the panel is gone')
  assert.equal(childSearchId, null)
  await act(async () => { root.unmount() })
})

test('rendered: a reload (marker already used) is not enrolled again', async () => {
  const first = await arrive('/?search=canine%20diabetes', { typed: true, arm: 'auto' })
  await act(async () => { first.root.unmount() })
  const second = await arrive('/?search=canine%20diabetes', { arm: 'auto' })
  assert.equal(events.filter(e => e.event_name === 'synthesis_eligible').length, 1)
  assert.equal(childSearchId, null)
  await act(async () => { second.root.unmount() })
})

test('rendered: paused (flag off) → no request, the enrollment is withdrawn; an explicit request is still served', async () => {
  flags.synthesis_autorun = false
  const a = await arrive('/?search=feline%20hypertension', { typed: true, arm: 'auto' })
  assert.equal(generateBodies.length, 0)
  const sid = events.find(e => e.event_name === 'synthesis_eligible')?.detail.search_id
  assert.ok(sid)
  assert.deepEqual(events.filter(e => e.event_name === 'synthesis_unenrolled').map(e => e.detail.search_id), [sid])
  assert.equal(childSearchId, null)
  await act(async () => { a.root.unmount() })
  const b = await arrive('/?search=feline%20hypertension&synthesize=true', { arm: 'auto' })
  await flush(10)
  assert.equal(generateBodies.length, 1)
  assert.equal(generateBodies[0].trigger, 'explicit')
  await act(async () => { b.root.unmount() })
})

test('rendered: a pause during a busy wait stops the retries — no further call, no busy timeout', async () => {
  generateAnswers = [() => ({ status: 409, body: { error: 'busy' } }), () => ({ status: 200, body: { paused: true } })]
  const { el, root } = await arrive('/?search=lymphoma%20chemotherapy', { typed: true, arm: 'auto' })
  assert.equal(generateBodies.length, 1)
  await flush(4100)   // BUSY_RETRY_MS
  await flush()
  assert.equal(generateBodies.length, 2)
  assert.equal(new Set(generateBodies.map(b => b.attempt_id)).size, 1, 'retries share the attempt id')
  await flush(4100)
  assert.equal(generateBodies.length, 2, 'no further request after {paused:true}')
  assert.equal(events.filter(e => e.event_name === 'synthesis_busy_timeout').length, 0)
  assert.ok(!opened(el), 'back to the button')
  await act(async () => { root.unmount() })
})

test('rendered: the article page reports one e1 view with this browser\'s unit and drops only ?e1', async () => {
  const { E1ViewReporter } = require(abs('components/articles/E1ViewReporter.tsx'))
  const show = async (url: string) => {
    win.happyDOM.setURL(`https://vetree.app${url}`)
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => { root.render(React.createElement(E1ViewReporter, { articleId: 'art1' })) })
    await flush()
    await act(async () => { root.unmount() })
  }
  win.localStorage.setItem(E1_UNIT_KEY, JSON.stringify({ unit_id: U1, arm: 'button' }))
  await show(`/article/art1?utm_source=x&e1=${S1}`)
  assert.deepEqual(events.map(e => [e.event_name, e.detail]), [['synthesis_e1_view', { search_id: S1, unit_id: U1, arm: 'button', article_id: 'art1' }]])
  assert.equal(win.location.search, '?utm_source=x')
  events = []
  await show('/article/art1?e1=not-a-uuid')
  assert.equal(events.length, 0)
  assert.equal(win.location.search, '')
  win.localStorage.clear()
  await show(`/article/art1?e1=${S1}`)   // a link opened in another browser: no unit, nothing reported
  assert.equal(events.length, 0)
})

test('rendered: the same search submitted again on its own page, then reloaded — never enrolled', async () => {
  const url = '/?search=feline%20hypertension'
  const { root } = await arrive(url, { typed: true, arm: 'auto', from: url })
  assert.equal(events.filter(e => e.event_name === 'synthesis_eligible').length, 0)
  assert.equal(childSearchId, null)
  await act(async () => { root.unmount() })
})

test('rendered: enrollment is recorded and results tagged before the flags arrive (an immediate click away is safe)', async () => {
  let release!: () => void
  flagGate = new Promise(r => { release = r })
  const { root } = await arrive('/?search=canine%20diabetes', { typed: true, arm: 'button' })
  const early = childSearchId
  assert.ok(early, 'links tagged while the flag read is still pending')
  const eligible = events.filter(e => e.event_name === 'synthesis_eligible')
  assert.equal(eligible.length, 1, 'sent at mount, not after the flags')
  assert.equal(eligible[0].detail.search_id, early)
  await act(async () => { release() })
  await flush(); await flush()
  assert.equal(events.filter(e => e.event_name === 'synthesis_eligible').length, 1)
  assert.equal(events.filter(e => e.event_name === 'synthesis_unenrolled').length, 0)
  assert.equal(childSearchId, early)
  await act(async () => { root.unmount() })
})

test('rendered: paused once the flags arrive → the provisional tag is dropped and nothing is enrolled', async () => {
  let release!: () => void
  flagGate = new Promise(r => { release = r })
  flags.synthesis_autorun = false
  const { root } = await arrive('/?search=canine%20diabetes', { typed: true, arm: 'auto' })
  assert.ok(childSearchId)
  await act(async () => { release() })
  await flush(); await flush()
  assert.equal(childSearchId, null)
  assert.equal(events.filter(e => e.event_name === 'synthesis_unenrolled').length, 1)
  assert.equal(generateBodies.length, 0)
  await act(async () => { root.unmount() })
})

test('rendered: a gateway error is reported with its attempt id; a cost-control refusal is not; Try again is a click', async () => {
  generateAnswers = [() => ({ status: 504, body: {} })]
  const { el, root } = await arrive('/?search=tplo%20complications', { typed: true, arm: 'auto' })
  const errs = events.filter(e => e.event_name === 'synthesis_client_error')
  assert.equal(errs.length, 1)
  assert.equal(errs[0].detail.attempt_id, generateBodies[0].attempt_id)
  generateAnswers = [() => ({ status: 429, body: { error: 'Too many', retryable: false } })]
  const retry = [...el.querySelectorAll('button')].find((b: any) => b.textContent === 'Try again') as unknown as { click(): void }
  await act(async () => { retry.click() })
  await flush(); await flush()
  assert.equal(generateBodies.length, 2)
  assert.equal(generateBodies[1].trigger, 'click')
  assert.notEqual(generateBodies[1].attempt_id, generateBodies[0].attempt_id)
  assert.equal(events.filter(e => e.event_name === 'synthesis_client_error').length, 1, 'the refusal is recorded by the route, not as harm')
  await act(async () => { root.unmount() })
})

test('rendered: an empty synthesis is a reported failure, not a cached "no synthesis"', async () => {
  generateAnswers = [() => ({ status: 200, body: { synthesis_html: '  ', articles: [] } })]
  const { root } = await arrive('/?search=feline%20asthma', { typed: true, arm: 'auto' })
  assert.equal(events.filter(e => e.event_name === 'synthesis_client_error').length, 1)
  const cached = Array.from({ length: win.sessionStorage.length }, (_, i) => win.sessionStorage.key(i)).filter(k => k?.startsWith('vetree_synthesis_') && k !== E1_PENDING_KEY)
  assert.deepEqual(cached, [], 'nothing cached')
  await act(async () => { root.unmount() })
})

test('secondary counts: only counted enrollments — a withdrawn search that later used the button counts nowhere', () => {
  const t = new Date(Date.UTC(2027, 0, 10, 12)).toISOString()
  const eligible = [
    { created_at: t, detail: { search_id: S1, unit_id: U1, arm: 'auto' } },
    { created_at: t, detail: { search_id: S2, unit_id: U2, arm: 'button' } },
  ]
  const searches = enrolledSearches(eligible, [{ created_at: t, detail: { search_id: S1, unit_id: U1 } }])
  const rows = [S1, S2].flatMap(sid => ['synthesis_run', 'synthesis_run', 'synthesis_seen', 'synthesis_citation_click', 'synthesis_citation_click']
    .map(event_name => ({ event_name, detail: { search_id: sid } })))
  assert.deepEqual(secondaryCounts(searches, rows), { auto: { served: 0, seen: 0, clicks: 0 }, button: { served: 1, seen: 1, clicks: 2 } })
})

test('rendered: a 2-character typed search (the landing form allows it) is never enrolled', async () => {
  const { root } = await arrive('/?search=IV', { typed: true, arm: 'auto' })
  assert.equal(events.filter(e => e.event_name === 'synthesis_eligible').length, 0)
  assert.equal(childSearchId, null)
  assert.equal(generateBodies.length, 0)
  await act(async () => { root.unmount() })
})

test('window end: enrollments compared as instants — microsecond timestamps at the cutoff are out, as in Slack', () => {
  const cutoff = Date.parse('2027-07-02T00:00:00.000Z')
  const rows = [
    { event_name: 'synthesis_eligible', created_at: '2027-07-01T23:59:59.999+00:00' },
    { event_name: 'synthesis_eligible', created_at: '2027-07-02T00:00:00.000123+00:00' },
    { event_name: 'synthesis_unenrolled', created_at: '2027-07-01T12:00:00+00:00' },
  ]
  assert.deepEqual(enrollmentsBefore(rows, cutoff).map(r => r.created_at), ['2027-07-01T23:59:59.999+00:00'])
  const slack = rows.filter(r => r.event_name === 'synthesis_eligible' && Date.parse(r.created_at) < cutoff)
  assert.deepEqual(enrollmentsBefore(rows, cutoff), slack)
})
