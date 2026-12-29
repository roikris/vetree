'use client'

import { useEffect } from 'react'
import { isUuid, readUnit } from '@/lib/synthesis/e1'
import { sendSynthesisEvent } from '@/lib/synthesis/sendEvent'

/**
 * E1 outcome (synthesis-001): an article opened from an enrolled search's result or citation link arrives with
 * ?e1=<search_id>. Reports synthesis_e1_view {search_id, unit_id, arm, article_id} with this browser's unit, then drops
 * the parameter from the address (a copied or shared link never carries it). Rendered only when the article page
 * itself rendered — a missing article never counts. A browser without a unit (a link opened elsewhere) reports
 * nothing: the analysis joins on (search_id, unit_id) anyway.
 */
export function E1ViewReporter({ articleId }: { articleId: string }) {
  useEffect(() => {
    const url = new URL(window.location.href)
    const searchId = url.searchParams.get('e1')
    if (searchId === null) return
    url.searchParams.delete('e1')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    if (!isUuid(searchId)) return
    let unit = null
    try { unit = readUnit(window.localStorage) } catch { /* storage unavailable */ }
    if (!unit) return
    sendSynthesisEvent('synthesis_e1_view', { search_id: searchId, unit_id: unit.unit_id, arm: unit.arm, article_id: articleId })
  }, [articleId])
  return null
}
