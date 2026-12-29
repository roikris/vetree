import { ARTICLE_ID_RE, isArm, isUuid } from '@/lib/synthesis/e1'
import { isSynthesisEvent } from '@/lib/analytics/recording'

/**
 * Per-event schemas for synthesis events sent by the browser to /api/analytics/event (synthesis-001). Only these keys
 * are stored; a malformed value drops that field; anything else (query text included) is dropped. ip_hash and device
 * are added by the route itself. Non-synthesis events are not touched (null = no schema applies).
 */
const isArticleId = (v: unknown) => typeof v === 'string' && ARTICLE_ID_RE.test(v)
const isCitation = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 50

const SCHEMAS: Record<string, Record<string, (v: unknown) => boolean>> = {
  synthesis_eligible: { search_id: isUuid, unit_id: isUuid, arm: isArm },
  synthesis_seen: { search_id: isUuid, unit_id: isUuid, arm: isArm },
  synthesis_e1_view: { search_id: isUuid, unit_id: isUuid, arm: isArm, article_id: isArticleId },
  synthesis_citation_click: {
    search_id: isUuid, arm: isArm, citation_id: isCitation, article_id: isArticleId,
    location: v => v === 'inline' || v === 'sources',
  },
  synthesis_client_error: { attempt_id: isUuid, search_id: isUuid },
  synthesis_busy_timeout: { attempt_id: isUuid, search_id: isUuid },
}

/** Events only the generate route writes — a browser posting one would forge the harm and served counts */
export const SERVER_ONLY_SYNTHESIS_EVENTS = [
  'synthesis_attempt', 'synthesis_run', 'synthesis_blocked', 'synthesis_insufficient', 'synthesis_failed',
] as const

/** The stored detail for a browser-sent synthesis event; null when the name is not a synthesis event */
export function sanitizeSynthesisDetail(eventName: string, detail: unknown): Record<string, unknown> | null {
  if (!isSynthesisEvent(eventName)) return null
  const schema = SCHEMAS[eventName] ?? {}   // e.g. the retired synthesis_engaged: nothing kept
  const src = detail && typeof detail === 'object' ? detail as Record<string, unknown> : {}
  const out: Record<string, unknown> = {}
  for (const [key, valid] of Object.entries(schema)) {
    if (valid(src[key])) out[key] = src[key]
  }
  return out
}
