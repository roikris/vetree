'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useSearchParams } from 'next/navigation'
import { SynthesisPanel } from './SynthesisPanel'
import { useFeatureFlags, isFeatureEnabled } from '@/lib/hooks/useFeatureFlags'
import { searchVia } from '@/lib/search/chips'
import { e1Phase } from '@/lib/synthesis/experiment'
import {
  consumeTypedSearch, currentAddress, decideArrival, documentNavigationType, ensureUnit, readUnit, DOCUMENT_ID,
  type E1Search, type E1Unit, type SynthesisTrigger,
} from '@/lib/synthesis/e1'
import { newUuid } from '@/lib/utils/uuid'
import { E1SearchContext } from '@/lib/synthesis/e1Context'
import { sendSynthesisEvent } from '@/lib/synthesis/sendEvent'

type SynthesisWrapperProps = {
  searchQuery: string
  children: React.ReactNode
  isLoggedIn?: boolean
  view?: string
  /** the search has no filter beyond its default species filter — only such searches are enrolled in E1 */
  unfiltered?: boolean
}

// Results pages shown in this document so far (a landing-form marker is valid only for the first one)
let resultsPagesInDocument = 0

const safeStorage = (kind: 'localStorage' | 'sessionStorage'): Storage | null => {
  try { return window[kind] } catch { return null }
}

/**
 * The synthesis panel above a search's results. One "arrival" per query + how it came (typed / chip): a chip link to
 * the text already on screen starts a new arrival, so a panel opened for one never carries over to the other.
 */
export function SynthesisWrapper(props: SynthesisWrapperProps) {
  const searchParams = useSearchParams()
  const chip = searchVia(`?${searchParams.toString()}`, props.searchQuery) === 'chip'
  return <SynthesisArrival key={`${props.searchQuery}|${chip ? 'chip' : ''}`} {...props} chip={chip} explicit={searchParams.get('synthesize') === 'true'} />
}

function SynthesisArrival({ searchQuery, children, isLoggedIn, view, unfiltered = false, chip, explicit }: SynthesisWrapperProps & { chip: boolean; explicit: boolean }) {
  // Fresh flags on every search: synthesis_autorun is the E1 pause switch (/admin/campaign)
  const { flags, loading } = useFeatureFlags({ fresh: true })
  const synthesisPanelRef = useRef<HTMLDivElement>(null)
  const decidedRef = useRef(false)
  const seenSentRef = useRef(false)
  const [searchId] = useState(() => newUuid())
  // Set on mount, before the flags are read: whether this arrival is a typed search, and the enrollment (unit + search
  // id). synthesis_eligible is sent right away (keepalive: it survives an immediate click away) and the result links
  // are tagged from then on. If the flags then say paused / off, synthesis_unenrolled withdraws it and the tag goes.
  const typedRef = useRef<{ typed: boolean; unit: E1Unit | null } | null>(null)
  const [provisional, setProvisional] = useState<E1Search | null>(null)
  // The arrival's decision (null until the flags are in) and whether the panel is open, with its trigger
  const [arrival, setArrival] = useState<{ canSynthesize: boolean; e1: E1Search | null; arm: E1Search['arm'] | null } | null>(null)
  const [open, setOpen] = useState<SynthesisTrigger | null>(null)
  const e1 = arrival ? arrival.e1 : provisional
  const automated = typeof navigator !== 'undefined' && navigator.webdriver === true

  useEffect(() => {
    if (typedRef.current) return
    // Every arrival consumes (removes) the typed-search marker, chips included, so it can never enroll a later one
    const consumed = consumeTypedSearch(safeStorage('sessionStorage'), searchQuery, {
      here: currentAddress(window.location), doc: DOCUMENT_ID, navType: documentNavigationType(),
      firstInDocument: resultsPagesInDocument === 0,
    })
    resultsPagesInDocument++
    const typed = consumed && !chip && !explicit
    const local = safeStorage('localStorage')
    const len = searchQuery.trim().length   // the landing form accepts 2 characters; synthesis needs 3–200
    const enrollable = typed && unfiltered && !automated && len >= 3 && len <= 200 && e1Phase(new Date()) === 'running'
    const unit = enrollable ? ensureUnit(local) : readUnit(local)
    typedRef.current = { typed, unit }
    if (enrollable && unit) {
      const enrolled = { search_id: searchId, unit_id: unit.unit_id, arm: unit.arm }
      sendSynthesisEvent('synthesis_eligible', enrolled, true)
      // Reads browser storage, so it can only happen after mount
       
      setProvisional(enrolled)
    }
  }, [searchQuery, chip, explicit, unfiltered, automated, searchId])

  // Decide once, when the flags are in. Automated browsers (Playwright smoke, CI) never auto-run: they would spend a
  // Claude call and count as runs (139 of September 2026's 304 runs were CI smoke).
  useEffect(() => {
    if (loading || decidedRef.current || !typedRef.current) return
    decidedRef.current = true
    const inWindow = e1Phase(new Date()) === 'running'
    const { typed, unit } = typedRef.current
    const d = decideArrival({
      query: searchQuery,
      synthesisOn: isFeatureEnabled(flags, 'topic_synthesis'),
      autorunOn: isFeatureEnabled(flags, 'synthesis_autorun'),
      automated, chip, explicit, inWindow, typed, unfiltered, unit,
    })
    const enrolled = d.enroll && unit ? { search_id: searchId, unit_id: unit.unit_id, arm: unit.arm } : null
    if (!enrolled && provisional) {
      sendSynthesisEvent('synthesis_unenrolled', { search_id: provisional.search_id, unit_id: provisional.unit_id }, true)
    }
    // The decision reads browser storage and the just-fetched flags, so it can only be made here, once per arrival
     
    setArrival({ canSynthesize: d.canSynthesize, e1: enrolled, arm: inWindow ? unit?.arm ?? null : null })
    setOpen(d.open)
    if (d.open === 'explicit') {
      // Drop only the trigger. Keep every other param: a search with no quickFilter now means ALL species
      // (lib/utils/species.ts), so rebuilding the URL from the query alone would silently widen the search.
      const params = new URLSearchParams(window.location.search)
      params.delete('synthesize')
      const qs = params.toString()
      window.history.replaceState(null, '', qs ? `/?${qs}` : '/')
      setTimeout(() => synthesisPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 600)
    }
  }, [loading, flags, chip, explicit, searchQuery, unfiltered, searchId, automated, provisional])

  // synthesis_seen (replaces synthesis_engaged): a displayed synthesis whose first lines stayed on screen ≥ 5 s —
  // once per search (SynthesisPanel decides; the panel's sessionStorage replay counts too: the reader saw it).
  const onSeen = useCallback(() => {
    if (seenSentRef.current || !searchId) return
    seenSentRef.current = true
    sendSynthesisEvent('synthesis_seen', { search_id: searchId, unit_id: e1?.unit_id, arm: e1?.arm })
  }, [searchId, e1])

  const onPaused = useCallback(() => setOpen(null), [])
  const showButton = arrival !== null && arrival.canSynthesize && open === null

  return (
    <>
      {/* The way in for the button arm, chip arrivals, a paused auto-run, automated browsers, and after closing.
          Hidden until the arrival is decided, so it never flashes before an auto-run. */}
      {showButton && (
        <div style={{ maxWidth: view === 'list' ? 844 : 704, margin: '0 auto', padding: '4px 32px 0' }}>
          <button
            type="button"
            data-testid="synthesis-open"
            onClick={() => setOpen('click')}
            title="An AI summary of what the top studies on this topic agree and disagree on, with citations"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 9,
              padding: '9px 16px', borderRadius: 999, cursor: 'pointer',
              background: 'rgba(var(--al-acct, 95,140,51), .08)',
              border: '1px solid rgba(var(--al-acct, 95,140,51), .35)',
              color: 'var(--al-accent)',
              font: '600 13.5px/1 var(--font-instrument, sans-serif)',
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h10M4 18h7M17 15l2 2 4-4" />
            </svg>
            Synthesize the evidence
            <span className="hidden md:inline" style={{ font: '400 12.5px/1 var(--font-instrument, sans-serif)', color: 'var(--al-mut4)' }}>
              · AI summary of the top studies
            </span>
          </button>
        </div>
      )}

      {/* Synthesis panel — constrained to same width as ArticleList */}
      {open !== null && (
        <div ref={synthesisPanelRef} style={{ maxWidth: view === 'list' ? 844 : 704, margin: '0 auto', padding: '0 32px' }}>
          <SynthesisPanel
            query={searchQuery}
            searchId={searchId}
            arm={arrival?.arm ?? null}
            trigger={open}
            e1SearchId={e1?.search_id ?? null}
            onClose={() => setOpen(null)}
            onPaused={onPaused}
            onSeen={onSeen}
            isLoggedIn={isLoggedIn}
          />
        </div>
      )}

      <E1SearchContext.Provider value={e1}>
        {children}
      </E1SearchContext.Provider>
    </>
  )
}
