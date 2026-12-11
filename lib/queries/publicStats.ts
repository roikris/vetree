import { createClient } from '@supabase/supabase-js'
import { unstable_cache } from 'next/cache'

/**
 * The site's public article counts, precomputed (migration 095, perf-003): `public_article_stats` holds ONE row —
 * publicly visible articles (needs_enrichment = false, summary and bottom line present, not quarantined) and those
 * that arrived in the last 7 days — recomputed every 10 minutes by pg_cron. Reading it is a primary-key lookup.
 * Why: live count(*) over ~21.8k articles as anon ran past the 3 s limits on fresh connections (2026-12-10/11:
 * 54 failed visible-count refreshes + 20 new-this-week failures a day), and each failure was retried by the next
 * request. Cached 10 minutes under one fixed key; a failed read is thrown, so Next keeps the last good value.
 */
const STATS_STALE_MS = 60 * 60 * 1000   // the job runs every 10 min: a row older than 1 h = no refresh succeeded in over an hour

export type PublicArticleStats = { visibleCount: number; newThisWeek: number; refreshedAt: string }

const cachedStats = unstable_cache(
  async (): Promise<PublicArticleStats> => {
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
    const { data, error } = await client
      .from('public_article_stats')
      .select('visible_count, new_this_week, refreshed_at')
      .eq('id', 1)
      // Root-layout metadata awaits this on every route when the cache is cold: bound it
      .abortSignal(AbortSignal.timeout(3000))
      .maybeSingle()
    if (error || !data) throw new Error(`public article stats read failed: ${error?.message ?? 'no row'}`)
    return { visibleCount: data.visible_count, newThisWeek: data.new_this_week, refreshedAt: data.refreshed_at }
  },
  ['public-article-stats'],
  { revalidate: 600 }
)

async function readStats(): Promise<PublicArticleStats | null> {
  try {
    return await cachedStats()
  } catch (e) {
    console.error('[publicStats]', e)
    return null
  }
}

/** Publicly visible articles; null when unavailable (callers then omit or soften the figure) — never throws */
export async function getVisibleArticleCount(): Promise<number | null> {
  return (await readStats())?.visibleCount ?? null
}

/** "20,000+" — rounded DOWN to the nearest thousand so the claim is always true. */
export function formatArticleCount(count: number | null): string | null {
  if (count == null || count <= 0) return null
  if (count < 1000) return String(count)
  return `${(Math.floor(count / 1000) * 1000).toLocaleString('en-US')}+`
}

/**
 * Visible articles that arrived on Vetree in the last 7 days — the feed header's "N new this week".
 * "New" = new-to-Vetree (created_at, CLAUDE.md Content Ranking Clock), not publication_date.
 * null when unavailable or when the precomputed row is over an hour old (the refresh job stopped: a frozen
 * "new this week" would drift wrong, unlike the rounded total) — never throws.
 */
export async function getNewThisWeekCount(): Promise<number | null> {
  const stats = await readStats()
  if (!stats) return null
  const n = freshNewThisWeek(stats, Date.now())
  // May be a stale cache entry served while Next refreshes it in the background (idle hour): check refreshed_at
  // in the table before suspecting the pg_cron job
  if (n == null) console.warn(`[publicStats] served public_article_stats snapshot is over 1 h old or has an unreadable refreshed_at (refreshed_at ${stats.refreshedAt})`)
  return n
}

/** The row's "new this week", or null when it is over an hour old or its timestamp is unreadable (pure; tested) */
export function freshNewThisWeek(stats: PublicArticleStats, now: number): number | null {
  const age = now - Date.parse(stats.refreshedAt)
  return age <= STATS_STALE_MS ? stats.newThisWeek : null
}
