-- Migration 096: Growth OS "repeats a recent post" verdicts (2026-12-19, growth-007)
--
-- Why: the recommendation list only excluded articles by id, so a different study with the same message as a recent
-- post was offered again (three of ten on 2026-12-19). The daily job asks Claude which recent posts each candidate
-- repeats and stores the answer here; the panel and the auto-pick read it (lib/growth/topicRepeat.ts).
--
-- One row per candidate article:
--   matches  {"<posted article id>": {"hash": "<its text hash>", "reason": "<why, or null>"}} — posts it repeats
--   compared {"<posted article id>": "<its text hash>"} — every post it was compared with
-- A verdict counts only while both articles' texts are unchanged (input_hash, the hashes above) and prompt_version is
-- current. No personal data. New table only; undo = drop it (after the code that reads it is gone).

CREATE TABLE public.growth_topic_checks (
  article_id     text PRIMARY KEY REFERENCES public.articles(id) ON DELETE CASCADE,
  matches        jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(matches) = 'object'),
  compared       jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(compared) = 'object'),
  prompt_version integer NOT NULL,
  model          text NOT NULL,
  input_hash     text NOT NULL,
  checked_at     timestamptz NOT NULL DEFAULT now()
);

-- Service role only: the daily job writes, the admin routes read (RLS on, no policies)
REVOKE ALL ON public.growth_topic_checks FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.growth_topic_checks TO service_role;
ALTER TABLE public.growth_topic_checks ENABLE ROW LEVEL SECURITY;
