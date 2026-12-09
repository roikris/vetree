-- Migration 094: label the aocr.org referrer-spam fleet in page views already recorded (2026-12-09, analytics-005)
--
-- From 2026-12-04 11:14 UTC a fleet sent signed-out page views with the referrer "https://www.aocr.org/": 2,996 rows to
-- 2026-12-09 02:16 UTC (12-05: 2,455), about one view per IP (~2,900 IPs, nearly all US), desktop Windows Chrome 146,
-- article pages, almost no reading time, never signed in, no other page view or search from the same IPs. A current
-- browser on residential addresses that runs JavaScript: neither bot_name, the hosting-range lookup nor the stale-browser
-- rule sees it, and it passes Vercel Bot Protection's challenge, so Admin → Analytics counted it as people.
-- Since 2026-12-09 11:35 UTC a Vercel Firewall rule denies any request whose Referer contains "aocr.org" (Roi's yes), so
-- no new rows arrive and there is no live tag in code.
--
-- This labels the recorded rows (production read 2026-12-09, Roi's yes): signed out, untagged (traffic_class and
-- bot_name NULL), referrer exactly 'https://www.aocr.org/' → traffic_class 'suspected_fleet' — the existing label for a
-- residential-proxy bot fleet (no constraint change). A signed-in reader is never given a traffic_class. It is an
-- estimate: rows are kept, and "Include likely automated" shows them. Reversible: analytics_maintenance_log keeps the
-- ids, undo =
--   UPDATE public.page_views SET traffic_class = NULL
--   WHERE id IN (SELECT jsonb_array_elements_text(details -> 'fleet_ids')::uuid FROM public.analytics_maintenance_log
--                WHERE action = '094_retro_classify_aocr_referrer_fleet');
-- Re-runnable: a second run finds no untagged matching rows. On an empty database (replay) the count is 0.

DO $$
DECLARE
  v_fleet uuid[];
  v_fleet_n integer;
BEGIN
  SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO v_fleet
  FROM public.page_views
  WHERE traffic_class IS NULL AND bot_name IS NULL AND user_id IS NULL
    AND referrer = 'https://www.aocr.org/';

  UPDATE public.page_views SET traffic_class = 'suspected_fleet'
  WHERE id = ANY (v_fleet) AND traffic_class IS NULL;
  GET DIAGNOSTICS v_fleet_n = ROW_COUNT;

  INSERT INTO public.analytics_maintenance_log (action, details)
  VALUES ('094_retro_classify_aocr_referrer_fleet', jsonb_build_object(
    'fleet', v_fleet_n, 'fleet_ids', to_jsonb(v_fleet)));
  RAISE NOTICE '094: suspected_fleet %', v_fleet_n;
END;
$$;
