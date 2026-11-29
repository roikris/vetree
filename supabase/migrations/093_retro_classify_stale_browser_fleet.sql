-- Migration 093: label the stale-browser bot fleet and Lightpanda in page views already recorded (2026-11-29, analytics-004)
--
-- From 2026-11-23 a residential-proxy fleet (2026-11-28: 864 signed-out views from 855 IPs, AR / PK / BR / BD / CO / ZA /
-- MX / IN, no referrer, a different article almost every view) sent ordinary desktop UAs of Chrome 118–120 / Firefox
-- 120–121, and the headless browser "Lightpanda/1.0" visited too. Neither was caught: bot_name only knows crawler UA
-- patterns, traffic_class only hosting-network IPs. Since this PR's deploy the writers tag them live
-- (lib/bot-detection.ts 'lightpanda'; lib/analytics/staleBrowser.ts → 'suspected_fleet'). This tags the rows before
-- that, with the same rules and fixed bounds (production read 2026-11-29, Roi's yes):
--
--   lightpanda       bot_name IS NULL and the UA contains "Lightpanda" — any date, any user: a confirmed crawler UA,
--                    exactly as the live rule (first seen 2026-11-23: 73 rows by 11-29).
--   suspected_fleet  signed out, untagged, 2026-11-18 → the push time below, a desktop UA (no Mobile / Android /
--                    iPhone / iPad) whose Chrome/ or Firefox/ major is ≤ 133 (= STALE_BROWSER_MAX_MAJOR). Only 1–4
--                    digit versions are ever cast, so an absurd stored UA (Chrome/9999999999) cannot abort the run.
--                    Before 11-18 only ~50 scattered rows match, mixed with real people on legacy desktops: left alone.
--
-- A signed-in reader is never given a traffic_class. It is an estimate, like the live tag: rows are kept, and
-- "Include likely automated" shows them again. Reversible: analytics_maintenance_log keeps the ids, undo =
--   UPDATE public.page_views SET traffic_class = NULL
--   WHERE id IN (SELECT jsonb_array_elements_text(details -> 'fleet_ids')::uuid FROM public.analytics_maintenance_log
--                WHERE action = '093_retro_classify_stale_browser_fleet');
--   UPDATE public.page_views SET bot_name = NULL
--   WHERE id IN (SELECT jsonb_array_elements_text(details -> 'lightpanda_ids')::uuid FROM public.analytics_maintenance_log
--                WHERE action = '093_retro_classify_stale_browser_fleet');
-- Re-runnable: a second run finds no untagged matching rows. On an empty database (replay) every count is 0.

DO $$
DECLARE
  v_lp uuid[];
  v_fleet uuid[];
  v_lp_n integer;
  v_fleet_n integer;
BEGIN
  SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO v_lp
  FROM public.page_views
  WHERE bot_name IS NULL
    AND user_agent ~* 'Lightpanda';

  SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO v_fleet
  FROM public.page_views
  WHERE traffic_class IS NULL AND bot_name IS NULL AND user_id IS NULL
    AND created_at >= timestamptz '2026-11-18T00:00:00Z'
    AND created_at < timestamptz '2026-11-29T23:59:00Z'
    AND user_agent !~* '(Mobile|Android|iPhone|iPad)'
    AND CASE WHEN user_agent ~ '(Chrome|Firefox)/[0-9]{1,4}([^0-9]|$)'
             THEN substring(user_agent from '(?:Chrome|Firefox)/([0-9]{1,4})(?:[^0-9]|$)')::int
        END <= 133
    AND NOT (id = ANY (v_lp));

  UPDATE public.page_views SET bot_name = 'lightpanda'
  WHERE id = ANY (v_lp) AND bot_name IS NULL;
  GET DIAGNOSTICS v_lp_n = ROW_COUNT;

  UPDATE public.page_views SET traffic_class = 'suspected_fleet'
  WHERE id = ANY (v_fleet) AND traffic_class IS NULL;
  GET DIAGNOSTICS v_fleet_n = ROW_COUNT;

  INSERT INTO public.analytics_maintenance_log (action, details)
  VALUES ('093_retro_classify_stale_browser_fleet', jsonb_build_object(
    'lightpanda', v_lp_n, 'fleet', v_fleet_n,
    'lightpanda_ids', to_jsonb(v_lp), 'fleet_ids', to_jsonb(v_fleet)));
  RAISE NOTICE '093: lightpanda %, suspected_fleet %', v_lp_n, v_fleet_n;
END;
$$;
