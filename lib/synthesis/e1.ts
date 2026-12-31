/**
 * E1 (synthesis-001): auto-run vs a button for the synthesis panel on TYPED searches, one arm per browser.
 * Pure functions shared by the browser (SynthesisWrapper, the article page) and the server (generate route, the
 * /admin/campaign analysis). Design: plan reviewed with Codex over 3 rounds + a consultation round (D13); Roi chose
 * the consultation's merge on 2026-12-29.
 *
 * - A search is ENROLLED only when it starts at a typed submission (the search box: Enter / arrow, or the landing
 *   page's form), which leaves a one-use marker in sessionStorage that the results page consumes within 60 s. Chip
 *   links, direct URLs, reloads, back / forward and filter clicks never enroll.
 * - Enrolled searches carry a random search_id. The result links and the synthesis citations of THAT search render
 *   `/article/<id>?e1=<search_id>`; the article page reports `synthesis_e1_view` and strips the parameter. The
 *   analysis joins views to enrollments on (search_id, unit_id) within 30 minutes.
 * - Arm per browser (unit_id + arm in localStorage), drawn 50/50 once.
 */

import { newUuid } from '@/lib/utils/uuid'

export type E1Arm = 'auto' | 'button'
export type SynthesisTrigger = 'auto' | 'click' | 'explicit'
export type E1Unit = { unit_id: string; arm: E1Arm }
export type E1Search = { search_id: string; unit_id: string; arm: E1Arm }

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// Every article id in production (2026-12-29, 21,989 rows): 24 hex characters, or pubmed-<PMID>
export const ARTICLE_ID_RE = /^(?:[0-9a-f]{24}|pubmed-[0-9]{1,12})$/
export const E1_UNIT_KEY = 'vetree_synthesis_e1'
export const E1_PENDING_KEY = 'vetree_synthesis_e1_pending'
export const E1_PENDING_MAX_MS = 60_000
export const E1_OUTCOME_MS = 30 * 60_000
/** Fewer browsers than this in either arm at the end → counts only, and the decision defaults to the button */
export const E1_MIN_UNITS = 10

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v)
export const isArm = (v: unknown): v is E1Arm => v === 'auto' || v === 'button'

/** This browser's unit, or null (none yet, malformed, or storage unavailable) */
export function readUnit(storage: StorageLike | null | undefined): E1Unit | null {
  try {
    const raw = storage?.getItem(E1_UNIT_KEY)
    if (!raw) return null
    const v = JSON.parse(raw)
    return isUuid(v?.unit_id) && isArm(v?.arm) ? { unit_id: v.unit_id, arm: v.arm } : null
  } catch {
    return null
  }
}

/** This browser's unit, drawn once (50/50) and kept. null when storage is unavailable — such a browser is not enrolled. */
export function ensureUnit(
  storage: StorageLike | null | undefined,
  newId: () => string = newUuid,
  coin: () => number = () => crypto.getRandomValues(new Uint8Array(1))[0] & 1,
): E1Unit | null {
  if (!storage) return null
  const existing = readUnit(storage)
  if (existing) return existing
  const unit: E1Unit = { unit_id: newId(), arm: coin() === 1 ? 'auto' : 'button' }
  try {
    storage.setItem(E1_UNIT_KEY, JSON.stringify(unit))
    return readUnit(storage)   // null if the write did not stick
  } catch {
    return null
  }
}

/**
 * The current page load (document): a fresh id per load, so a reload or a new tab is a different document. Used to
 * bind a typed-search marker to the page that set it.
 */
export const DOCUMENT_ID: string = typeof window !== 'undefined' ? newUuid() : ''

/**
 * Called by the typed-submission paths just before they navigate. `from` = the address being left (path + query): a
 * submission that does not change the address starts no new results page. `sameDocument` = true for an in-app
 * navigation (the search box: router.push), false for a full page load (the landing page's GET form).
 */
export function markTypedSearch(
  storage: StorageLike | null | undefined, query: string, from: string, sameDocument: boolean, now = Date.now(),
  to: string | null = null,
): void {
  const q = query.trim()
  if (!q) return
  try {
    storage?.setItem(E1_PENDING_KEY, JSON.stringify({ query: q, from, to, doc: sameDocument ? DOCUMENT_ID : null, at: now }))
  } catch { /* unavailable */ }
}

/**
 * Where the reader is now: the address, this document's id, how this document was loaded (Navigation Timing type:
 * 'navigate' | 'reload' | 'back_forward' | …) and whether it is the first results page of this document.
 */
export type ArrivalContext = { here: string; doc: string; navType: string; firstInDocument: boolean }

/**
 * True once for the search the reader just typed. The marker must name this query, be at most 60 s old, have been set
 * on a different address (a real navigation happened), and belong to this navigation:
 * - set by the search box (in-app) → this same document — a reload or a new tab is another document;
 * - set by the landing form (full load) → this document was loaded by that navigation ('navigate', not a reload or
 *   back / forward) and this is its first results page.
 * When the marker names its destination (`to`, the search box), the arrival must be that address.
 * Every results page consumes the marker on arrival (chips included), whatever the answer.
 */
export function consumeTypedSearch(storage: StorageLike | null | undefined, query: string, ctx: ArrivalContext, now = Date.now()): boolean {
  try {
    const raw = storage?.getItem(E1_PENDING_KEY)
    if (!raw) return false
    storage?.removeItem(E1_PENDING_KEY)
    const v = JSON.parse(raw)
    const age = now - Number(v?.at)
    if (typeof v?.query !== 'string' || v.query !== query.trim()) return false
    if (typeof v?.from !== 'string' || v.from === ctx.here || !(age >= 0 && age <= E1_PENDING_MAX_MS)) return false
    // The search box knows its destination: only that address counts (a view switch before results mount does not)
    if (typeof v.to === 'string' && v.to !== ctx.here) return false
    return typeof v.doc === 'string' ? v.doc === ctx.doc : ctx.navType === 'navigate' && ctx.firstInDocument
  } catch {
    return false
  }
}

/** Enrollment rows before the window's end, compared as instants (ISO strings with microseconds do not sort right) */
export function enrollmentsBefore<T extends { event_name: string; created_at: string }>(rows: T[], cutoffMs: number): T[] {
  return rows.filter(r => r.event_name === 'synthesis_eligible' && Date.parse(r.created_at) < cutoffMs)
}

/** How this document was loaded (Navigation Timing); 'unknown' when the browser cannot say */
export function documentNavigationType(): string {
  try {
    const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    return entry?.type ?? 'unknown'
  } catch {
    return 'unknown'   // never treated as a confirmed 'navigate'
  }
}

/** path + query of the current address — the form markTypedSearch / consumeTypedSearch compare */
export const currentAddress = (loc: { pathname: string; search: string }) => `${loc.pathname}${loc.search}`

export type ArrivalInput = {
  query: string
  /** topic_synthesis flag */
  synthesisOn: boolean
  /** synthesis_autorun flag (off, absent or unreadable = paused) */
  autorunOn: boolean
  automated: boolean
  /** the landing chip link (searchVia = 'chip') */
  chip: boolean
  /** ?synthesize=true — an explicit request from an article page */
  explicit: boolean
  inWindow: boolean
  typed: boolean
  unfiltered: boolean
  /** the unit to use (created only for a search that will be enrolled), or null */
  unit: E1Unit | null
}
export type ArrivalDecision = {
  canSynthesize: boolean
  /** open the panel now, with this trigger; null = closed (the button is shown) */
  open: SynthesisTrigger | null
  enroll: boolean
}

/** What a search arrival does with the synthesis panel */
export function decideArrival(a: ArrivalInput): ArrivalDecision {
  const len = a.query.trim().length
  const canSynthesize = a.synthesisOn && len >= 3 && len <= 200
  if (!canSynthesize) return { canSynthesize, open: null, enroll: false }
  // An explicit request opens whatever the arm or pause (the route admits 'explicit'); never enrolled
  if (a.explicit && !a.automated) return { canSynthesize, open: 'explicit', enroll: false }
  // Automated browsers and chip arrivals (operational change 1: 11 of run 2's 12 "engaged" were chip crawlers): button
  if (a.automated || a.chip || !a.autorunOn) return { canSynthesize, open: null, enroll: false }
  if (!a.inWindow) return { canSynthesize, open: 'auto', enroll: false }   // outside E1: run 2's behaviour
  const enroll = a.typed && a.unfiltered && a.unit !== null
  // A browser with an arm keeps it on every search (enrolled or not); one without (storage unavailable, or no typed
  // search yet) gets today's auto-run
  const open = a.unit && a.unit.arm === 'button' ? null : 'auto'
  return { canSynthesize, open, enroll }
}

/** The article link of a result or citation — tagged with the search it came from when that search is enrolled */
export function e1ArticleHref(articleId: string, searchId?: string | null): string {
  return searchId ? `/article/${articleId}?e1=${encodeURIComponent(searchId)}` : `/article/${articleId}`
}

/** The synthesis-generate request fields the route records (anything malformed → null) */
export function synthesisRequestMeta(body: Record<string, unknown>): {
  search_id: string | null; arm: E1Arm | null; trigger: SynthesisTrigger | null; attempt_id: string | null
} {
  const t = body.trigger
  return {
    search_id: isUuid(body.search_id) ? body.search_id : null,
    arm: isArm(body.arm) ? body.arm : null,
    trigger: t === 'auto' || t === 'click' || t === 'explicit' ? t : null,
    attempt_id: isUuid(body.attempt_id) ? body.attempt_id : null,
  }
}

/**
 * The stored synthesis has citations as `<a href="/article/<id>" …>[n]</a>` (generate route, step 6), which
 * ReactMarkdown never rendered as links — run 2 stripped them to plain `[n]`, so no citation was ever clickable.
 * Turn every citation (anchored or bare) into a markdown link `[\[n\]](#cite-n)` for the panel's link renderer.
 */
export function citationsToMarkdown(html: string): string {
  return html
    .replace(/<a\b[^>]*>\s*\[(\d+)\]\s*<\/a>/g, '[\\[$1\\]](#cite-$1)')
    .replace(/(?<![\\(])\[(\d+)\](?!\()/g, '[\\[$1\\]](#cite-$1)')
}

/** The citation number of a `#cite-n` link, else null */
export function citationNumber(href: unknown): number | null {
  const m = typeof href === 'string' ? href.match(/^#cite-(\d{1,2})$/) : null
  return m ? Number(m[1]) : null
}

// ── Analysis (/admin/campaign) ─────────────────────────────────────────────────────────────────────────────────────

export type E1EventRow = { created_at: string; detail: Record<string, unknown> | null }

/** Wilson score 95% interval for k of n (null when n = 0) */
export function wilson(k: number, n: number, z = 1.96): [number, number] | null {
  if (n <= 0) return null
  const p = k / n
  const z2 = z * z
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n)
  const half = (z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / (1 + z2 / n)
  return [Math.max(0, centre - half), Math.min(1, centre + half)]
}

/** Newcombe's hybrid score 95% interval for p1 − p2 (method 10) */
export function newcombeDiff(k1: number, n1: number, k2: number, n2: number): { estimate: number; lo: number; hi: number } | null {
  const w1 = wilson(k1, n1)
  const w2 = wilson(k2, n2)
  if (!w1 || !w2) return null
  const p1 = k1 / n1
  const p2 = k2 / n2
  const d = p1 - p2
  return {
    estimate: d,
    lo: d - Math.sqrt((p1 - w1[0]) ** 2 + (w2[1] - p2) ** 2),
    hi: d + Math.sqrt((w1[1] - p1) ** 2 + (p2 - w2[0]) ** 2),
  }
}

export type ArmStats = {
  /** browsers, each counted by its FIRST enrolled search (the primary estimand) */
  units: number
  unitsWithView: number
  share: number | null
  interval: [number, number] | null
  /** every enrolled search (secondary, descriptive) */
  searches: number
  searchesWithView: number
}
export type E1Analysis = {
  arms: Record<E1Arm, ArmStats>
  /** auto − button, primary estimand; null below E1_MIN_UNITS in either arm */
  difference: { estimate: number; lo: number; hi: number } | null
  enoughUnits: boolean
}

/**
 * eligible: synthesis_eligible rows {search_id, unit_id, arm}; views: synthesis_e1_view rows {search_id, unit_id}.
 * An enrolled search has the outcome when a view with the same (search_id, unit_id) was recorded no later than 30
 * minutes after its enrollment — counted once, however many views or devices. No lower bound: a tagged view can only
 * follow the search on screen, and both writes are fire-and-forget, so the view's row may land first. Duplicate
 * eligible rows for a search_id count once; a search withdrawn by synthesis_unenrolled (the flags said paused / off
 * after enrollment was recorded) does not count. Below E1_MIN_UNITS browsers in either arm, shares and intervals are not
 * given (counts only).
 */
/** The counted enrollments, in time order: search_id → {unit, arm, t} (well-formed, first row per search, not withdrawn) */
export function enrolledSearches(eligible: E1EventRow[], unenrolled: E1EventRow[] = []): Map<string, { unit: string; arm: E1Arm; t: number }> {
  const withdrawn = new Set(unenrolled.map(r => r.detail?.search_id).filter(isUuid))
  const searches = new Map<string, { unit: string; arm: E1Arm; t: number }>()
  for (const e of [...eligible].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))) {
    const s = e.detail?.search_id, u = e.detail?.unit_id, arm = e.detail?.arm
    if (!isUuid(s) || !isUuid(u) || !isArm(arm) || searches.has(s) || withdrawn.has(s)) continue
    searches.set(s, { unit: u, arm, t: Date.parse(e.created_at) })
  }
  return searches
}

/** Secondary counts per arm for the counted enrollments only: searches served (a run), seen, and citation clicks */
export function secondaryCounts(
  searches: Map<string, { arm: E1Arm }>, rows: { event_name: string; detail: Record<string, unknown> | null }[],
): Record<E1Arm, { served: number; seen: number; clicks: number }> {
  const served = { auto: new Set<string>(), button: new Set<string>() }
  const seen = { auto: new Set<string>(), button: new Set<string>() }
  const clicks = { auto: 0, button: 0 }
  for (const r of rows) {
    const s = r.detail?.search_id
    const arm = typeof s === 'string' ? searches.get(s)?.arm : undefined
    if (!arm || typeof s !== 'string') continue
    if (r.event_name === 'synthesis_run') served[arm].add(s)
    else if (r.event_name === 'synthesis_seen') seen[arm].add(s)
    else if (r.event_name === 'synthesis_citation_click') clicks[arm]++
  }
  return {
    auto: { served: served.auto.size, seen: seen.auto.size, clicks: clicks.auto },
    button: { served: served.button.size, seen: seen.button.size, clicks: clicks.button },
  }
}

export function analyzeE1(eligible: E1EventRow[], views: E1EventRow[], unenrolled: E1EventRow[] = []): E1Analysis {
  const viewTimes = new Map<string, number[]>()
  for (const v of views) {
    const s = v.detail?.search_id, u = v.detail?.unit_id
    if (!isUuid(s) || !isUuid(u)) continue
    const key = `${s}|${u}`
    viewTimes.set(key, [...(viewTimes.get(key) ?? []), Date.parse(v.created_at)])
  }
  const searches = enrolledSearches(eligible, unenrolled)
  const hasView = (searchId: string, s: { unit: string; t: number }) =>
    (viewTimes.get(`${searchId}|${s.unit}`) ?? []).some(t => t - s.t <= E1_OUTCOME_MS)

  const empty = (): ArmStats => ({ units: 0, unitsWithView: 0, share: null, interval: null, searches: 0, searchesWithView: 0 })
  const arms: Record<E1Arm, ArmStats> = { auto: empty(), button: empty() }
  const firstOfUnit = new Set<string>()
  for (const [searchId, s] of searches) {   // insertion order = time order
    const a = arms[s.arm]
    const viewed = hasView(searchId, s)
    a.searches++
    if (viewed) a.searchesWithView++
    if (!firstOfUnit.has(s.unit)) {
      firstOfUnit.add(s.unit)
      a.units++
      if (viewed) a.unitsWithView++
    }
  }
  const enoughUnits = arms.auto.units >= E1_MIN_UNITS && arms.button.units >= E1_MIN_UNITS
  if (enoughUnits) {
    for (const a of Object.values(arms)) {
      a.share = a.unitsWithView / a.units
      a.interval = wilson(a.unitsWithView, a.units)
    }
  }
  return {
    arms,
    difference: enoughUnits ? newcombeDiff(arms.auto.unitsWithView, arms.auto.units, arms.button.unitsWithView, arms.button.units) : null,
    enoughUnits,
  }
}

export const HARMFUL_SYNTHESIS_EVENTS = ['synthesis_failed', 'synthesis_insufficient', 'synthesis_client_error', 'synthesis_busy_timeout'] as const
export const HARM_MIN_ATTEMPTS = 20
export const HARM_MAX_RATE = 0.25

/**
 * Harm stop: distinct attempt_ids (one per reader request, shared by its busy retries and the client's report) seen
 * in any synthesis event; an attempt is harmful once if it has a failure, "not enough studies", or a reader-visible
 * client error / busy timeout — even after a recorded run (the response was lost). Flag at ≥ 20 attempts and > 25%.
 */
export function harmSummary(rows: { event_name: string; detail: Record<string, unknown> | null }[]) {
  const attempts = new Set<string>()
  const harmful = new Set<string>()
  for (const r of rows) {
    const id = r.detail?.attempt_id
    if (!isUuid(id)) continue
    attempts.add(id)
    if ((HARMFUL_SYNTHESIS_EVENTS as readonly string[]).includes(r.event_name)) harmful.add(id)
  }
  const rate = attempts.size ? harmful.size / attempts.size : null
  return {
    attempts: attempts.size,
    harmful: harmful.size,
    rate,
    flagged: attempts.size >= HARM_MIN_ATTEMPTS && rate !== null && rate > HARM_MAX_RATE,
  }
}
