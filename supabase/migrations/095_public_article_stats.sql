-- Migration 095: precomputed public article counts (2026-12-11, perf-003)
--
-- Why: the site's two public counts — "20,000+ articles" (root metadata + landing page) and the feed header's
-- "N new this week" — were live count(*) queries over articles as anon (statement_timeout 3 s, client abort 3 s).
-- Warm they take ~30 ms, but on a fresh PostgREST connection the first statement repeatedly ran past 3 s
-- (Postgres logs 2026-12-10/11: 61 of 66 statement timeouts were these counts, 65 of 66 were a new session's
-- first statement). A failed refresh was retried on the next request, so one slow moment became a stream of full
-- scans (Vercel 24 h: 54 failed visible-count refreshes, 20 new-this-week failures).
--
-- Now: one row, recomputed every 10 minutes by pg_cron (runs as postgres: no 3 s limit, off the request path).
-- Readers fetch it by primary key. Same eligibility as every public surface (supabase/CLAUDE.md "Public Article
-- Filter"); "new" = created_at in the last 7 days (CLAUDE.md "Content Ranking Clock").
-- No data is copied or deleted; undo = unschedule the job, drop the function and the table.

CREATE TABLE public.public_article_stats (
  id            smallint    PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  visible_count integer     NOT NULL CHECK (visible_count >= 0),
  new_this_week integer     NOT NULL CHECK (new_this_week >= 0),
  refreshed_at  timestamptz NOT NULL
);

REVOKE ALL ON public.public_article_stats FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.public_article_stats TO anon;          -- lib/queries/publicStats.ts (anon key)
GRANT SELECT ON public.public_article_stats TO service_role;  -- /api/stats/public

ALTER TABLE public.public_article_stats ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read" ON public.public_article_stats FOR SELECT TO anon USING (true);

-- One statement = one snapshot for both numbers. SECURITY INVOKER, run only by pg_cron as postgres.
CREATE FUNCTION public.refresh_public_article_stats()
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
  INSERT INTO public.public_article_stats AS s (id, visible_count, new_this_week, refreshed_at)
  SELECT 1,
         count(*)::integer,
         (count(*) FILTER (WHERE a.created_at >= now() - interval '7 days'))::integer,
         now()
  FROM public.articles a
  WHERE a.needs_enrichment = false
    AND a.summary IS NOT NULL
    AND a.clinical_bottom_line IS NOT NULL
    AND a.quarantined IS NOT TRUE
  ON CONFLICT (id) DO UPDATE
    SET visible_count = EXCLUDED.visible_count,
        new_this_week = EXCLUDED.new_this_week,
        refreshed_at  = EXCLUDED.refreshed_at
$$;

-- Only pg_cron (postgres) runs it; no API role may (service_role has SELECT only on the table anyway)
REVOKE ALL ON FUNCTION public.refresh_public_article_stats() FROM PUBLIC, anon, authenticated, service_role;

-- The row exists from the moment the migration lands
SELECT public.refresh_public_article_stats();

-- Every 10 minutes
CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'refresh-public-article-stats';
SELECT cron.schedule('refresh-public-article-stats', '*/10 * * * *', 'SELECT public.refresh_public_article_stats()');
