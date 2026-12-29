-- synthesis-001 (Roi 2026-12-29): the pause switch for experiment E1 — feature flag `synthesis_autorun`.
-- On: typed searches follow the browser's E1 arm (auto-run or button). Off, absent or unreadable: nobody gets an
-- automatic synthesis, nobody new is enrolled, and /api/synthesis/generate serves only a reader's click or an explicit
-- article-page request ({paused:true} for anything else). Roi flips it on /admin/campaign (the existing admin
-- POST /api/admin/feature-flags, which only updates existing rows — hence this row).
-- Starts ON, the same as run 2's behaviour. Inserts only when missing: a row Roi already set is left alone.
INSERT INTO public.feature_flags (flag_name, enabled)
VALUES ('synthesis_autorun', true)
ON CONFLICT (flag_name) DO NOTHING;
