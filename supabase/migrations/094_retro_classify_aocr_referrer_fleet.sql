-- Migration 094: label the aocr.org referrer-spam fleet in page views already recorded (2026-12-09, analytics-005)
--
-- From 2026-12-04 11:14 UTC signed-out page views arrived with the referrer "https://www.aocr.org/": 2,996 rows to
-- 2026-12-09 02:16 UTC (12-05: 2,455), about one view per IP (~2,900 IPs, nearly all US), desktop Windows Chrome (146,
-- a few 102), article pages, almost no reading time, never signed in, no other page view or search from the same IPs.
-- None of the existing labels (bot_name, hosting ranges, stale browser) matched them, and they kept arriving after Vercel
-- Bot Protection was set to Challenge (2026-12-04 14:51 UTC), so Admin → Analytics counted them as people.
-- Since 2026-12-09 11:35:29 UTC a Vercel Firewall rule denies requests whose HTTP Referer contains "aocr.org" (Roi's
-- yes). The tracker stores document.referrer from the page, not that header, so a new row with this referrer is still
-- possible in principle (e.g. a client that strips the header); there is no live tag in code — watch for it.
--
-- This labels the recorded cohort (production read 2026-12-09, Roi's yes): signed out, untagged (traffic_class and
-- bot_name NULL), referrer exactly 'https://www.aocr.org/', created between 2026-12-04 00:00 UTC and the firewall rule
-- (fixed bounds — a later apply or re-run never reaches newer rows) → traffic_class 'suspected_fleet', the existing label
-- for a bot fleet (no constraint change). A signed-in reader is never given a traffic_class. It is an estimate: rows are
-- kept, and "Include likely automated" shows them. Reversible: analytics_maintenance_log keeps the ids actually updated,
-- undo (leaves any later re-classification alone) =
--   UPDATE public.page_views SET traffic_class = NULL
--   WHERE traffic_class = 'suspected_fleet'
--     AND id IN (SELECT jsonb_array_elements_text(details -> 'fleet_ids')::uuid FROM public.analytics_maintenance_log
--                WHERE action = '094_retro_classify_aocr_referrer_fleet');
-- Re-runnable: a second run updates nothing. On an empty database (replay) the count is 0.

DO $$
DECLARE
  v_fleet uuid[];
BEGIN
  WITH updated AS (
    UPDATE public.page_views SET traffic_class = 'suspected_fleet'
    WHERE traffic_class IS NULL AND bot_name IS NULL AND user_id IS NULL
      AND referrer = 'https://www.aocr.org/'
      AND created_at >= timestamptz '2026-12-04T00:00:00Z'
      AND created_at < timestamptz '2026-12-09T11:35:29Z'
    RETURNING id
  )
  SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO v_fleet FROM updated;

  INSERT INTO public.analytics_maintenance_log (action, details)
  VALUES ('094_retro_classify_aocr_referrer_fleet', jsonb_build_object(
    'fleet', cardinality(v_fleet), 'fleet_ids', to_jsonb(v_fleet)));
  RAISE NOTICE '094: suspected_fleet %', cardinality(v_fleet);
END;
$$;
