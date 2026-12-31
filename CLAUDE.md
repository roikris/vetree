# Vetree — Claude Code Guide

## WORK STYLE
- Read this file + app/api/CLAUDE.md + supabase/CLAUDE.md before every task
- Show only changed code, never entire files
- After committing, explain what changed and why — this helps catch mismatches
- Keep explanations focused: what changed, what it affects, what to watch for
- Always run `npm run build` before committing (two exceptions — see BRANCH & PR POLICY)
- Do NOT explore files freely — ask if blocked

## SESSION HARNESS
- Every **working** session (Claude Code or Codex) follows `docs/harness/README.md`: read where
  things stand, take the session lock, work on ONE backlog item, verify it with evidence, write the
  session entry, release the lock. Reviewers (the other agent's review loop) never run the routine.
- Progress state (current state, backlog, session log, lock) lives on the branch `harness-state`,
  worked in the git-ignored folder `.harness-state/` (set up by `docs/harness/init.sh`).
  **Never merge `harness-state` into `main`.**
- One working session at a time (Roi, 2026-10-04). Design and decisions: `docs/harness/DESIGN.md`.
- `primer.md` at the repo root is frozen and superseded; the current one is
  `docs/harness/primer.md` on `harness-state`.

## BRANCH & PR POLICY (non-negotiable)
- **Never commit directly to `main`** — all work goes on a feature branch
- Open a PR; the smoke suite must be green before merging
- **Adversarial review by the other agent before merge** — every change (and every non-trivial
  plan, before building it) goes through a review loop run by the agent that did NOT do the work
  (Roi, 2026-10-05): Claude Code worked → Codex reviews (`codex exec --sandbox read-only` in its
  **own Terminal.app window** so Roi can watch it live, never as a silent background job); Codex
  worked → Claude Code reviews, the same way. Fix and re-run until the reviewer reports
  `BLOCKING: none`. Verify the reviewer's claims before acting on them. Nobody reviews its own work.
  **Review depth follows risk (D11, Roi 2026-10-05) — `docs/harness/review-checklist.md`:** tier 0
  (state commits; typo/formatting fixes that can't change meaning, never in a sensitive file) none; tier 1 (small, no sensitive area) one focused round at
  medium effort; tier 2 (auth/sessions, Supabase writes + migrations, security + secrets, paid AI
  calls, email sending, the harness and every rule/policy document) full loop at high effort, **max
  3 rounds** — still significant BLOCKING issues after round 3 → stop patching, hold a **consultation round** with the other agent
  (its own solution first, then its view of yours), evaluate that input as a separate option, and bring Roi the comparison + a
  recommendation before choosing the way forward (Roi, 2026-12-20; checklist §2); a sensitive area always overrides tiers 0 and 1 (exception 1's
  state commits on `harness-state` stay review-free). Round 2+ reviews only the delta since the last reviewed commit. Reviewers get the diff, the
  checklist and only the relevant CLAUDE.md sections; output is BLOCKING / NON-BLOCKING only.
- **Merge only on Roi's explicit word for that specific PR.** A green smoke run, a finished review,
  or a request to fix the PR is not permission to merge.
- Branch naming: `feat/`, `fix/`, `chore/` prefix
- **Vercel CPU budget (Hobby: ~4 h Fluid Active CPU / month).** Every Playwright smoke run costs
  ~0.7 CPU-minutes, previews included. 2026-09-24→10-02, ~108 runs (a full-suite run on every push to
  every PR, plus one after every merge) used ~70 extra minutes and hit the 100% alert. So:
  - **Open PRs as drafts** (`gh pr create --draft`) and push freely: on a draft the required `smoke`
    check fails in seconds ("mark ready to run") without running the suite. Mark ready (`gh pr ready`)
    once, when the PR is done — that runs the suite. The gate reads the PR's current state via the API, and a
    run for a commit that is no longer the head fails in seconds (re-run the head's run, not that one).
  - Docs-only PRs (`*.md`, `docs/**`) skip smoke automatically.
  - **Batch related changes into one PR**; don't open a PR per small fix.
  - **Never push an empty commit to retrigger.** Smoke failed but the build is fine → re-run the job
    (`gh run rerun <id> --failed`). Preview build failed transiently → `npx vercel redeploy <url>`.
  - After a merge, production gets an HTTP health check, not the Playwright suite.
  - **Share images are for link-preview bots only (perf-002, 2026-12-04).** `vercel.json` has a firewall
    rule that denies `/article/<id>/opengraph-image` unless the user agent is on its preview-bot allowlist
    (Facebook, X, LinkedIn, WhatsApp — Signal Android sends that agent too, Telegram, Slack, Discord, Teams' Skype
    previewer, Google Messages, KakaoTalk, LINE, Pinterest, Reddit, Mastodon, Bluesky, Google, Bing, Apple…; iMessage,
    Outlook and Google Chat image fetches are unverified). Why: on 2026-12-03 a residential-proxy crawler
    with rotating browser agents fetched ~4,400 share images in 12 hours, each a billed PNG render; real preview
    bots made 3. A new share app whose preview loses its image → add its agent to that regex. The image itself is
    cached 30 days (`revalidate` in `app/article/[id]/opengraph-image.tsx`) and never draws an error.
  - **Every automated call to production sends `x-vercel-protection-bypass` (sec-005, 2026-12-04).** Vercel Bot
    Protection challenges non-browser clients (curl, headless Chrome, server-side fetch), and a challenged call fails.
    So the cron curls (digest, analysis agent, security scan), qa-smoke's version wait + health check, production
    Playwright (`e2e/global-setup.ts` → host cookie) and `/api/admin/trigger-digest` send the automation bypass secret
    (GitHub `secrets.VERCEL_AUTOMATION_BYPASS_SECRET`; Vercel system env in functions) — **only to the literal
    `https://vetree.app` origin, never following redirects**: it opens every deployment. A new job or route that calls
    production must do the same, or it breaks the day Bot Protection challenges it.
- GitHub branch protection on `main` (enabled 2026-09-29, verified via the GraphQL API): PR
  required (0 approvals — solo repo), status check `smoke` must pass, force pushes and deletion
  blocked, and **enforced for admins** — neither Roi nor a session using his credentials can push
  directly to `main` or merge a red PR. (The REST `/branches/main/protection` endpoint may still
  answer 404 for this rule; check `branchProtectionRules` via GraphQL.)
- **Exception 1 — harness state (Roi, 2026-10-04):** commits on `harness-state` that change only
  the state files under `docs/harness/` (primer.md, feature_list.json, session-log.md,
  session.lock) go directly to that branch — no PR, no Codex review, no `npm run build`.
- **Exception 2 — WIP commits (Roi, 2026-10-04):** unfinished code at the end of a session may be
  committed as `WIP (build red): <what's unfinished>` on its **draft** branch without a build.
  Never mark a PR ready while its head is a WIP commit.
- Everything else in this section applies unchanged.

## Project Overview
Vetree (vetree.app) is an evidence-based veterinary research platform.
Aggregates PubMed articles, enriches with AI clinical summaries, serves veterinary professionals.
Solo DVM developer. Target: Israeli + international vets.

## Stack
- **Frontend/Backend:** Next.js 16 (App Router, Turbopack) on Vercel
- **Database:** Supabase (PostgreSQL + Auth + Storage + RLS)
- **AI:** Claude Sonnet 5.5 `claude-sonnet-5-5` for every AI call (`lib/ai/model.ts`; Haiku is retired)
- **Email:** Resend — weekly digest from `digest@digest.vetree.app`; auth emails via Resend custom SMTP (`auth@digest.vetree.app`)
- **xlsx:** pinned to SheetJS CDN tarball `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` (no CVE; do NOT upgrade via npm)
- **Monitoring:** Sentry (@sentry/nextjs@9) — error reports only, no tracing/replay. Browser: `instrumentation-client.ts`; server + edge: `instrumentation.ts` `register()` → `sentry.server.config.ts` / `sentry.edge.config.ts` (that file was missing until 2026-10-03, so no server error — rule 13's "fail loud" alerts included — ever reached Sentry). All three share `lib/sentry/options.ts`, which strips email addresses from every event and breadcrumb (`lib/sentry/scrub.ts`). Never log emails; never pass request bodies or user text to `captureException`/`captureMessage`.
- **Rate limiting:** Upstash Redis (@upstash/ratelimit)
- **Analytics:** Vercel Analytics + custom Supabase tables (page_views, search_logs, analytics_events)
- **Search:** progressive ranked batches (`search_articles_batch` RPC, migration 060 — `lib/search/progressive.ts`, `/api/search/batch`); only when that finds nothing, a fallback (`fallbackSearch` in `lib/queries/articles.ts`): title FTS (negation queries only) → ILIKE → pg_trgm fuzzy RPC

## Repo & Services
- GitHub: `roikris/vetree`
- Supabase: `gnykidzijppxvrvvchxq`
- Live: `vetree.app`
- Admin: `vetree.app/admin`

## CRITICAL RULES — Never violate these

### 0. AI model — Claude Sonnet 5.5 for ALL calls
```ts
// ✅ ONLY valid model in this project — always import the constant, never hard-code the ID
import { CLAUDE_MODEL } from '@/lib/ai/model'   // = 'claude-sonnet-5-5'
// scripts/*.mjs and .github/workflows/scripts/*.js can't import TS: they repeat the same ID

// ❌ NEVER use — Haiku is retired from this project
// 'claude-haiku-4-5-20251001'
```
Every Claude API call — enrichment, synthesis, content agent, analysis agent, security agent, LinkedIn matcher, Growth OS scoring, QA triage — must use `CLAUDE_MODEL` (`claude-sonnet-5-5`). **Sonnet 5.5 since 2026-11-06 (Roi, ai-001: switch without re-measuring).** History: 5.5 first ran 2026-09-30 → 10-01 and was reverted to `claude-sonnet-4-6` for ~1.46x the tokens on identical production prompts (mostly tokenizer). Sonnet 5.x calls send `thinking: { type: 'between_tools' }` (`NO_UPFRONT_THINKING`; the scripts write it inline) so no upfront thinking eats `max_tokens`. Switching models is one line in `lib/ai/model.ts` plus the three scripts. Do not introduce Haiku for any reason, including cost optimisation.

**Exception (Roi, 2026-10-06): enrichment only — when Claude refuses an article (stop_reason: refusal), the same prompt goes once to the fallback model via Codex on Roi's machine; every other AI call stays on Claude.** The daily job hides the refused article as `quarantine_reason = 'ai_refused'` after ONE attempt; Roi runs `npm run enrich:refused` (`scripts/enrich-refused.mjs`) on his Mac, which sends the identical prompt (`.github/workflows/scripts/enrichment-prompt.js`, shared with the job) to Codex — `gpt-6-astra`, on his **ChatGPT plan** (the script refuses to run unless Codex is signed in with ChatGPT, and never in CI; no OpenAI API key or billing anywhere). Same validation; `prompt_version` = `v2-context-framing+fallback:codex:gpt-6-astra` (internal only). Why: Claude refuses some livestock/poultry pathogen papers (FMD, ASF, HPAI, tularemia…) that `gpt-6-astra` summarizes well (24-article side-by-side review, 2026-10-06). Not in GitHub Actions: OpenAI advises against ChatGPT-account auth in CI, and never for public repositories.

### 1. API Routes — always add
```ts
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60  // for routes calling Claude or doing heavy work
```

### 2. Client init — always INSIDE the function
```ts
// ❌ WRONG - causes 404 in serverless
const anthropic = new Anthropic(...)
export async function POST() {}

// ✅ CORRECT
export async function POST() {
  const anthropic = new Anthropic(...)
}
```

### 3. Admin routes — service role key
```ts
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)
```

### 4. Large animal filtering — JS only, NOT Supabase
```ts
// Supabase array syntax unreliable for this
// Always fetch broader set, filter in JS:
const LARGE_ANIMAL = ['Equine','equine','Large Animal','large animal','Livestock','livestock','Poultry','poultry','Food Animal','food animal']
const filtered = articles.filter(a => !a.labels?.some((l: string) => LARGE_ANIMAL.includes(l)))
```

### 5. Supabase nullable columns — use .or() not .neq()
```ts
// ❌ .neq() also excludes NULL rows
.neq('user_id', adminId)

// ✅ Correct
.or(`user_id.is.null,user_id.neq.${adminId}`)
```

### 6. HTTP status codes
- 404 = route not found ONLY (never use for "no data" — use 500)
- 500 = application/data errors
- 429 = rate limited
- 401 = unauthenticated, 403 = forbidden

### 7. Parse Claude JSON responses — always strip markdown fences
```ts
const raw = responseText(response)   // lib/ai/model — text blocks only; throws if cut off at max_tokens
const clean = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim()
const parsed = JSON.parse(clean)
```

### 8. Article list queries — never select('*')
```ts
// ❌ WRONG - fetches summary (long text) unnecessarily
.select('*')

// ✅ CORRECT - only fields needed for card display
.select('id, title, clinical_bottom_line, labels, source_journal, publication_date, strength_of_evidence, authors, article_url, doi, pubmed_id')
// NOTE: the column is publication_date (verified in information_schema).
// Schema is the source of truth — never copy column names from docs without verifying.

// Summary is fetched lazily via /api/articles/[id]/summary only when user expands card
```

### 9. Auth pattern for protected routes
```ts
// Use server client to read session from cookies
import { createClient } from '@/lib/supabase/server'
const supabase = await createClient()   // async factory
const { data: { user } } = await supabase.auth.getUser()
if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

// Check admin
const { data: role } = await supabase
  .from('user_roles').select('role').eq('user_id', user.id).maybeSingle()   // non-admins have no row
if (role?.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
```

### 10. Analytics exclusions — always use lib/analytics-excluded-ids.ts
```ts
import { excludedUsersOrFilter, EXCLUDED_USER_IDS } from '@/lib/analytics-excluded-ids'

// In Supabase queries:
.or(excludedUsersOrFilter())

// EXCLUDED_USER_IDS contains: admin UUID + TEST_USER_ID (if set and UUID-valid)
// For 2+ IDs the filter uses nested and() semantics — flat OR would wrongly include
// excluded users. Never hand-roll this filter; always use the helper.
```

### 11. Server code must never import @/lib/supabase/client
```ts
// ❌ WRONG — client.ts uses anon key; server code using it reads via RLS
// (returns empty 200 instead of error — silently corrupt data)
import { createClient } from '@/lib/supabase/client'  // in a route or server component

// ✅ Correct for server components / API routes
import { createClient } from '@/lib/supabase/server'   // respects RLS with user session
// OR for admin bypassing RLS:
import { createClient } from '@supabase/supabase-js'   // with SUPABASE_SERVICE_ROLE_KEY
```
ESLint enforces this rule automatically.

### 12. Save flow — plain API route, not server action
```ts
// Save/unsave goes through /api/save-article (plain fetch, not a server action).
// Server actions go through Next.js's sequential router action queue —
// concurrent auth refreshes can queue ahead and delay the save 15+ seconds.
// Plain fetch() dispatches immediately.

// Client code:
await fetch('/api/save-article', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ articleId, action: 'save' | 'unsave' }),
})

// Funnel events go to /api/analytics/event (analytics_events table), NOT as
// synthetic page_views paths. Event names: save_intent_arrived,
// save_intent_auth_shown, save_intent_completed. Synthesis experiment events
// (synthesis_*) too — they once lived in page_views and skewed every traffic
// chart (moved out by migration 065). Analytics writers record only in
// production (lib/analytics/recording.ts): previews + local dev share the DB.
```

### 13. Rate limiting — noop outside production only
```ts
// lib/ratelimit.ts: makeRatelimit() returns a noop limiter when Upstash env vars
// are absent. In non-production this is silent fail-open.
// In production (VERCEL_ENV === 'production') missing Upstash causes:
//   console.error + Sentry.captureMessage — fails LOUD, not silently.
// Never suppress the production warning; never add noop fallback to prod.
```

### 14. Rebuild-vs-patch circuit breaker
If the same component (file, route, or feature area) has received **3 fixes within a rolling 7-day window**, a 4th patch requires a mandatory rebuild-vs-patch cost assessment first:
1. List the root causes of the 3 prior fixes — were they symptoms of the same underlying design flaw?
2. Estimate: patch cost (complexity, risk of regression) vs. rewrite cost (scope, test surface)
3. Present the assessment to Roi before writing any code; get explicit go-ahead on the chosen path

This rule exists because iterating on a broken design is more expensive than replacing it.
`CampaignCalendar.tsx` + `generate-post/route.ts` in 2026-07 week 3 paid the tuition (PRs #21–#24).

### 15. Schema changes — migration files + db push, never dashboard SQL
All schema changes (new tables, columns, constraints, indexes, RLS policies, functions) MUST:
1. Be written as a numbered SQL file in `supabase/migrations/` (e.g. `044_my_change.sql`)
2. Applied via `npx supabase db push --linked` — **never** typed raw into the Supabase dashboard editor

`db push` is a **production schema change** and counts as an ASK — Claude Code will:
- Create the migration file
- Show the SQL to Roi
- Wait for explicit "yes" before running `db push`

**Dashboard drift rule:** If a schema change was previously applied via the dashboard editor
(not via a migration file), a backfill migration must be created to record it so
`supabase/migrations/` matches the live schema exactly. Run `npx supabase db diff --linked`
to detect drift; Docker is required for this command. Since infra-003 (2026-10-12) drift is caught for you: the daily
schema audit compares production with `supabase/schema.json`, and every PR's `replay` job rebuilds the database from
`supabase/migrations/` on an empty Supabase image and must match production's snapshots — so a migration must also
apply on an EMPTY database (in order), and a dashboard change fails the next audit until a migration records it.

**Constraint history for `linkedin_post_metrics.match_method`** (fully reconciled):
- 038 → ('slug', 'date', 'haiku', 'manual')
- 040 → + 'activity_id'
- 042 → + 'ai'  (backfill for dashboard change)
- 043 → + 'no_article'
- 045 → + 'cleared'  (admin manually unassigned an erroneous match; excluded from auto-rematch)
Current live constraint: `('activity_id', 'slug', 'date', 'ai', 'haiku', 'manual', 'no_article', 'cleared')`

### 16. security-acknowledged.json — Roi's decisions only, never a session's own judgment
```
// Parks specific npm audit advisories (by GHSA ID) that were reviewed and consciously
// deferred — e.g. the fix requires a major version bump, or the vulnerable code path
// isn't reachable in Vetree's config. Schema: { advisory_id, package, reason, decision,
// decided_on, severity }. `severity` records the severity AT the time of the decision —
// required so the security scan's dependency check (CHECK 14) can detect escalation.
// `advisory_id` may be a single GHSA string, or an array of GHSA strings when one
// decision covers several sibling advisories bundled into the same vendored/pinned
// copy (e.g. postcss vendored inside next carries 3 separate GHSA IDs for one
// "upgrade later" call — that's one parked decision, not three).
//
// A session may propose an entry, but adding or editing one requires Roi's explicit
// go-ahead first — a session deciding an advisory is "probably fine" is not the same
// as Roi deciding to park it. Never add/edit this file without that sign-off.
//
// The safety valve: an acknowledgment only covers the severity it was made at. If the
// same advisory later escalates (e.g. high -> critical), or a different advisory shows
// up against the same package, it alarms as NEW regardless of this file's contents.
```

## Environment Variables
```
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
ANTHROPIC_API_KEY
RESEND_API_KEY
DIGEST_SECRET
SENTRY_DSN
UPSTASH_REDIS_REST_URL
UPSTASH_REDIS_REST_TOKEN
NCBI_API_KEY
GITHUB_PAT
SLACK_WEBHOOK_URL
GOOGLE_AI_API_KEY
TEST_USER_ID          # smoke-test account UUID; excluded from analytics if set
VERCEL_TOKEN          # used by qa-smoke-pr to poll Vercel preview URL
TEST_USER_EMAIL       # Playwright smoke credentials
TEST_USER_PASSWORD
NEXT_PUBLIC_LINKEDIN_PARTNER_ID  # LinkedIn Insight Tag partner ID; script is a no-op if unset
NEXT_PUBLIC_FB_PIXEL_ID          # Meta Pixel ID; script is a no-op if unset
GSC_SERVICE_ACCOUNT_JSON         # GitHub Actions secret ONLY (not Vercel): read-only Search Console service account key file
```

## Auth & Roles
- Admin ID: `90cb8294-b593-4144-a9f5-23ca52dd5e35`
- Admin check: `user_roles` table WHERE `role = 'admin'`; use `.maybeSingle()` not `.single()` (no row for non-admins)
- `useAdmin` hook: `lib/hooks/useAdmin.ts`
- Email verification enforced in `proxy.ts` (Next 16 name for middleware; pages only — /api/* excluded). Since perf-001
  (2026-10-14) the proxy runs only for requests carrying the Supabase session cookie (`sb-<ref>-auth-token` or its
  `.0` chunk) — visitors without one have no session to refresh or verify, and each run is billed Vercel CPU
- User-facing API routes must also check `email_confirmed_at` after auth: return 403 'Email verification required' if null
- Exclude admin + TEST_USER_ID from ALL analytics queries — use `excludedUsersOrFilter()`
- **Post-login navigation must never be `router.push()` + `router.refresh()`.** That combo
  is a known App Router race: `push()` schedules an async client transition, and a `refresh()`
  fired immediately after can apply to the wrong route or lose to the Router Cache — the
  destination can render before the session cookie is actually visible server-side. Email/password
  login (`app/login/page.tsx`): confirm the session with `getSession()` after `signInWithPassword()`,
  then hard-navigate (`window.location.assign`). Google OAuth (`app/login/page.tsx`,
  `app/signup/page.tsx`): `redirectTo` must point at `/auth/callback?next=<destination>`, never at
  the destination directly — `app/auth/callback/route.ts` exchanges the code for a session
  **server-side** before redirecting, so a hard-redirect guard (`redirect('/login')` in
  `app/profile/page.tsx`, `app/library/page.tsx`, `app/admin/layout.tsx`) never renders before the
  session exists. `lib/hooks/useAuth.ts`'s shared `_userPromise` is replaced with an already-resolved
  promise (not nulled) on `SIGNED_IN`/`SIGNED_OUT`/`USER_UPDATED`/`TOKEN_REFRESHED`/`PASSWORD_RECOVERY` (the reset
  link's `verifyOtp` sign-in emits that instead of `SIGNED_IN`), and it calls
  `router.refresh()` **once** on a `SIGNED_IN` that changes who is signed in — closes the same class of race for any
  other sign-in path. Not on every `SIGNED_IN`: auth-js also emits it on each page start and tab refocus, and a refresh
  per `useAuth()` cost ~46 server renders per signed-in home load (`lib/auth/signInRefresh.ts`, 2026-10-22). The root-layout consent
  prompts (ConsentGate, DigestConsentPrompt) re-check on every change of signed-in user via `watchSignedInUser`
  (`lib/auth/userWatcher.ts`), not only on mount.

## OPS NOTES

- **Auth testing is incognito only.** Password reset, PKCE flows, and session state must always be tested in a fresh incognito window. Shared sessions cause false passes.
- **Credential rotation order:** Supabase dashboard first → GitHub secret second → manual smoke dispatch immediately after. Never rotate in the wrong order (GitHub without Supabase first = broken workflows mid-run).
- **Vercel env dashboard is truth.** `vercel env pull` can be stale or incomplete. If a value looks wrong, check the Vercel dashboard directly.
- **Any metric hitting zero is a broken sensor until proven otherwise.** Investigate the logging pipeline before concluding a feature is unused. A zero in search_logs means the logger stopped, not that users stopped searching.
- **`analytics_daily_snapshot` is pre-filtered** (aggregate route excludes admin+TEST_USER_ID). Raw table queries are NOT — add `excludedUsersOrFilter()` manually.

## Key Features Built
- Article enrichment pipeline (GitHub Action, daily at 07:00 UTC)
- Admin dashboard: /admin (overview, users, reports, pipeline, analytics, growth, security)
- Growth OS: daily posts (one article → every platform, Generate All, AI Photos tab) + Synthesis Posts + Digest Preview (dry-run)
- Topic Synthesis: AI evidence synthesis with citations, cached in topic_syntheses table — see "Synthesis experiment E1" below
- Analysis Agent: daily SQL aggregation + signal extraction; Friday insights → Slack
- Security Agent: weekly scan (19+ checks) → noise removal → persistence tracking → dynamic checks → Claude-generated fix prompts → Slack
- Weekly email digest (Resend, Friday 10:00 UTC, all confirmed users)
- PWA support (manifest, service worker, install prompt)
- Analytics: page_views, search_logs, analytics_events, UTM tracking, retention (DAU/WAU/MAU/registered_mau)
- Follow tags + personalized feed
- Evidence badges (gold/silver/bronze) based on strength_of_evidence
- Schema.org structured data (MedicalScholarlyArticle on article pages)
- SEO: robots.txt, sitemap.ts (dynamic), canonical tags, OG tags
- Security headers in next.config.js (X-Frame-Options, X-Content-Type-Options, etc.)
- Accessibility: <main> landmark, skip nav link, aria-labels on inputs
- Mobile UI: bottom nav + responsive cards + mobile article hero
- Soft registration wall (3 articles free)
- Landing page for the completely unfiltered logged-out view, with a search box (plain GET form → `/?search=`); "Browse articles" goes straight to the Stream (the guests' second hero was removed 2026-10-03)
- "Personalize later" card (`components/home/PersonalizeCard.tsx`): signed-in readers who follow no specialties see it atop the Stream; Follow → `/api/tags/follow`; "Not now" snoozes 14 days, gone after the 2nd; events `personalize_card_shown|saved|snoozed`
- Library shows saved articles only — Collections / Reading list tabs hidden until built
- Search: progressive ranked batches with a zero-result fallback (title FTS → ILIKE → pg_trgm fuzzy) + synonym mapping; activates on form submit (Enter or tap the arrow button) — NOT on keystroke; logged by the results component after navigation
- Articles blacklist (prevents re-adding deleted articles)
- Feature flags table (on/off switches for features)
- Pagination performance: cached journal/evidence filters, no select('*'), lazy summary load
- GDPR-complete account deletion: `/api/delete-account` deletes the user's rows itself (page_views, search_logs, analytics_events, digest_logs, topic_syntheses, user_preferences, user_consents, synthesis_feedback, followed_tags, saved_articles, reports, user_roles), removes the avatar from Storage, then the auth user; the SQL function `delete_user_account()` (migration 070) covers the same tables for direct use
- Medical disclaimer on article pages (components/ui/MedicalDisclaimer.tsx) — regulatory compliance
- Avatars bucket private with signed URLs via /api/avatars/[userId] (1-hour TTL, service role)
- Save intent deep links: ?intent=save on article URL; handled by SaveIntentHandler; funnel tracked in analytics_events
- LinkedIn metrics: manual XLSX upload → match to Growth OS articles → funnel analytics (linkedin_post_metrics + linkedin_daily_metrics)

## UTM Pattern
Content Agent auto-embeds UTM in article links:
```ts
const utmParams = {
  twitter: 'utm_source=twitter&utm_medium=social',
  linkedin: 'utm_source=linkedin&utm_medium=social',
  facebook: 'utm_source=facebook&utm_medium=social',
  facebook_il: 'utm_source=facebook&utm_medium=social&utm_campaign=il',
  whatsapp: 'utm_source=whatsapp&utm_medium=social',
  instagram: 'utm_source=instagram&utm_medium=social',
  telegram: 'utm_source=telegram&utm_medium=social',
  tiktok: 'utm_source=tiktok&utm_medium=social',
  threads: 'utm_source=threads&utm_medium=social',
  reddit: 'utm_source=reddit&utm_medium=social',
}
const articleUrl = `https://vetree.app/article/${article.id}?${utmParams[platform]}`
```

## Growth OS daily posts (growth-002)
- **The daily flow (Roi, 2026-10-13): every day ONE article is posted to EVERY platform** — Facebook IL, WhatsApp,
  Telegram, LinkedIn, Facebook Intl, X (`POSTING_PLATFORMS`, `lib/growth/daily.ts`; no Instagram). The panel is
  `app/admin/growth/DailyPosts.tsx`: pick / auto-pick the article, ⚡ Generate All (one post per platform for that
  article, generated by the Content Agent route, echo-checked), one tab per platform, 🎨 AI Photos.
- **Telegram = the WhatsApp post with every `utm_source=whatsapp` switched to `telegram`** (`telegramFromWhatsapp`) — no
  model call; it follows WhatsApp's rewrites and has no rewrite buttons of its own.
- **Each tab's "Copy & mark posted" records THAT platform and language** in growth_agent_memory (outcome `approved`).
  `/api/growth/feedback` keeps **one approved row per article + platform + Israel day** (`approvedRowToday`,
  `lib/growth/approvals.ts`): a second click / reload / browser returns the same row id; a later day is a new row.
  Only these daily posts write approved rows with an article — keep it that way: `vetree.app/il` opens the newest one
  (`lib/growth/ilTarget.ts`), and LinkedIn metrics matching reads the `linkedin` rows. The LinkedIn URL is saved on the
  approval row by its id (`/api/admin/growth/memory/posted-url` PATCH `{ id, posted_url }`).
- **Today's state comes from the database** (`GET /api/admin/growth/today`: today's approved rows, the day's article, the
  posting streak), not localStorage. **Once anything is marked posted today, that article is the day's article**:
  drafts for another article are dropped, Generate All / Retry / rewrites are forced to it (`reconcileDay`).
- Days are **Israel days** (Asia/Jerusalem, incl. DST): `israelDate`, `israelDayBounds`.
- Drafts only live in this browser: localStorage `vetree_daily_posts_YYYY-MM-DD` (Israel date; kept 7 days — the
  previous days feed "recent posts, avoid repetition"). The old `vetree_campaign_*` keys are cleaned up.
- **Removed (2026-10-13):** the 90-day platform rotation (it stopped at day 90 → "Twitter/X" from ~2026-06-07 and
  labelled every main-button record `twitter`), `CampaignCalendar.tsx`, the single-post flow, the standalone Content
  Agent tab, the growth_tasks server actions (the table stays), six unused components. Approved rows from before
  2026-10-13 may carry the rotation's platform label, not where Roi posted.
- GitHub Action: growth-daily-reminder.yml (03:00 UTC = 06:00 Israel)
- **December 2026 trial (growth-005, Roi 2026-11-23):** Growth OS → **🧪 December Trial** (`TrialTab.tsx`, DailyPosts
  `mode="trial"`) is the posting surface for all of December; Daily Posts stays as it is but **records nothing in
  December** (`/api/growth/feedback` answers 409 for 'approved'; its panel shows a banner). Rules in `lib/growth/trial.ts`:
  no X; WhatsApp + Telegram Sun / Mon / Tue / Thu only; LinkedIn daily (cadence constraint) in a new format with Roi's
  own take (`[YOUR TAKE …]` must be rewritten before copying); two randomised splits fixed in advance (`TRIAL_SCHEDULE`
  = migration 089's `trial_variant()`): LinkedIn link in the post vs the first comment, WhatsApp short vs current.
  Trial links carry `utm_campaign=trial-YYYYMMDD` (Facebook Intl `intl-trial-YYYYMMDD`). Marking posted =
  `record_trial_post()` (approval row + `growth_trial_posts` row, one transaction, one article per Israel day). Results:
  `/api/admin/growth/trial/results` (`lib/growth/trialAnalysis.ts`) — final 2027-01-08; only the splits are
  like-for-like, the baseline (Oct 13 – Nov 30), Facebook and Dec 2025 are descriptive. Plan: Codex 3 rounds.
- **Repeated topics are hidden (growth-007, Roi 2026-12-19):** an article that says the same as something posted in the
  last 182 days leaves the recommendations and the auto-pick (`lib/growth/topicRepeat.ts`; details in app/api/CLAUDE.md).
  This changes which articles are offered **mid-trial**: recommendation sets from then on carry `ranking_policy`
  `max-dimension-v2-topic-rest` — the January analysis must treat the pool as changed from that date (the two splits
  are assigned by date and are not affected).
- **How each trial day's article was chosen (growth-006, Roi 2026-11-24 "logging only"):** the ranking is unchanged —
  on 39 posted articles (Oct 13 – Nov 23) no score predicted social visits or LinkedIn response. The 🧪 tab sends
  `pick_source` (`auto` = server pick, `recommendation`, `search`, else `unknown`; `lib/growth/pickSource.ts`, bound to
  the article in the day's store) with each mark; the mark route writes it onto the trial row AFTER
  `record_trial_post()` commits — best effort, 5 s, a failure answers `pick_logged: false` (amber note), never an
  error. Results list `picks` per day; scores are in growth_article_scores, positions in growth_recommendation_sets.

## Rate Limiting (Upstash)
Applied to (lib/ratelimit.ts limiters, verified 2026-10-04): /api/delete-account (`deleteAccountLimiter`),
/api/save-article, /api/auth/save-consent, /api/growth/generate-post, /api/growth/generate-synthesis-post and the
digest-consent server action in `app/actions/profile.ts` (`ratelimitModerate`), /api/analytics/track and
/api/search/batch (`ratelimitLoose`), /api/digest/send (`ratelimitStrict`), /api/synthesis/generate (`synthesisLimiter`
+ its own Redis daily cap). NOT rate limited: /api/admin/security/scan (secret or admin only).
```ts
import { ratelimitStrict, rateLimitIP } from '@/lib/ratelimit'  // or ratelimitModerate / ratelimitLoose
const ip = rateLimitIP(request)  // hashed IP (lib/ipHash.ts) — never pass the raw getClientIP() to a limiter
const { success } = await ratelimit.limit(`prefix:${ip}`)
if (!success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
```

## Enrichment Rules
- Cap: enrichment_attempts < 3 (normal) OR force_retry = true
- **Claude refusal → `ai_refused` after one attempt** (rule 0 exception): hidden, never re-queued to Claude (migration 073), excluded from "requiring manual review"; the Slack report shows "waiting for the Codex fallback: N" → Roi runs `npm run enrich:refused` (add `-- --dry-run` to preview). A refusal is not a systemic failure (doesn't turn the run red).
- **Third failed attempt = hidden, not published.** The job records each failure with the database function
  `record_enrichment_failure` (migration 072, one locked statement): the attempt that reaches 3 sets
  `quarantined = true, quarantine_reason = 'enrichment_failed'` — unless the article is already quarantined, whose
  quarantine and reason stay as they are. (It used to set `needs_enrichment = false`, which the visibility rule reads
  as done.) `articles.quarantine_reason`: `enrichment_failed` | `no_abstract` | `admin` | NULL (unknown/older).
- "Retry failed" (`/api/enrich-failed`, the Pipeline page's button) uses
  `lib/enrichment/requeueFailed.ts`: only unpublished 3+-attempt articles with a source abstract (never live ones that
  succeeded later); only `quarantine_reason = 'enrichment_failed'` is lifted, by an UPDATE that re-checks it. Any
  other quarantine reason is never lifted automatically, and a successful enrichment never lifts one by itself.
- An incomplete result counts as a failure. The job exits 1 when ≥ 3 real AI attempts in a run all failed
  (systemic: key, model, database), so the workflow goes red
- Skip articles where abstract is null or < 50 chars (quarantine immediately)
- Mark needs_enrichment = false ONLY when BOTH summary AND clinical_bottom_line are populated
- If Claude returns "INSUFFICIENT_ABSTRACT" → quarantine article
- Articles hidden until: needs_enrichment=false AND summary IS NOT NULL AND clinical_bottom_line IS NOT NULL AND (quarantined=false OR quarantined IS NULL)
- Blacklist: check articles_blacklist before inserting; add to blacklist when admin deletes

## Content Ranking Clock
Ranking by "new" means new-to-Vetree (`created_at`), not `publication_date` — `publication_date`
is display metadata only. A future-dated preprint permanently tops any `publication_date`-desc
sort until its cover date actually arrives, which can be months away (~30 articles currently
carry a future `publication_date`).
- Uses `created_at`: weekly digest (`/api/digest/send`), Growth OS daily auto-pick
  (`/api/growth/generate-post`), personalized "For You" feed (`app/actions/personalized-feed.ts`).
- Exceptions (deliberate product decision, do not "fix"): the homepage/stream browsing feed and
  hero (a hot preprint front-and-center is correct editorial behavior for a browsing surface) and
  synthesis/related-article pools (want the best evidence on a topic regardless of arrival date —
  recency is not their ranking clock).

## Metrics (definitions — Batch C, 2026-10-04)
Admin → Analytics → **Activation** (`lib/analytics/activation.ts`, `getActivationMetrics`). Admin + TEST_USER_ID
excluded, crawlers (`bot_name`) excluded.
- **Cohort:** confirmed accounts that signed up in [now − N days − 7, now − 7) — each has had a full 7 days
- **First save:** cohort members who saved ≥ 1 article between signup and 7 days after (`saved_articles.saved_at`)
  — a lower bound: unsaving deletes the row
- **Return visit:** a human page view on a later UTC calendar day than signup, within 7 days (can be minutes later,
  across midnight — not necessarily a separate session). Confirmation is required now, not 7 days before.
- **Returning signed-out visitors:** of the `ip_hash`es seen in the last N days, the share seen on ≥ 2 UTC days
  (approximate both ways — mobile IPs change, shared IPs merge people); the likely-automated estimate is left out
- **Likely automated (analytics-001, Roi 2026-10-19):** Admin → Analytics leaves out signed-out rows with a
  `traffic_class` estimate (hosting network / bot fleet) by default — `LIKELY_HUMAN_OR` in `lib/analytics/readAll.ts`;
  "Include likely automated" shows them, labelled. Signed-in readers are never hidden. Rows are kept, never deleted.
  Tagging started at the #139 deploy (2026-10-17 ~18:18 UTC): older rows are untagged until migration 086
- **Stale-browser fleet (analytics-004, Roi 2026-11-29):** a desktop Chrome / Firefox at major
  ≤ 133 (`STALE_BROWSER_MAX_MAJOR`, `lib/analytics/staleBrowser.ts`; phones / tablets never judged) gets
  `traffic_class = 'suspected_fleet'` live, unless its IP is a hosting range (`datacenter:<provider>` wins) —
  `trafficClassFor()` in the page-view, event and search writers. Why: from 2026-11-23 a residential-proxy fleet on
  2023 browsers (2026-11-28: 864 views, 855 IPs) passed both older checks; `Lightpanda` (headless) is now a crawler
  (`bot_name = 'lightpanda'`). Migration 093 re-labelled page_views from 2026-11-18 (ids in
  analytics_maintenance_log, reversible). **Accepted trade-off:** ~1% of signed-out Google arrivals (Sep 1 – Nov 27:
  11 / 1,071 — Windows 7 Chrome 109, ChromeOS, Firefox ESR 115) are hidden by default; 0 of 314 signed-in views
  matched, and signed-in readers are never hidden. The number is FIXED (Chrome releases every 2 weeks since 153):
  **review by 2027-06-01** with a fresh false-positive test. Downstream: "Our visits from Google" (Google Search) and
  returning signed-out visitors always apply `LIKELY_HUMAN_OR`; search snapshots go through `searchDemand()`;
  page-view MAU snapshots still count `traffic_class` rows
- **Referrer-spam fleet (analytics-005, Roi 2026-12-09):** from 2026-12-04 ~3,000 signed-out views with referrer
  `https://www.aocr.org/` (about one view per IP, mostly desktop Chrome 146 with a few Chrome 102) matched no label and kept arriving under Bot Protection
  Challenge. A Vercel Firewall custom rule denies any HTTP Referer containing `aocr.org`; migration 094 labelled the
  2026-12-04 → 12-09 rows `suspected_fleet` (ids in analytics_maintenance_log, reversible). No live code tag: the tracker
  stores `document.referrer`, not the header, so watch for new rows with that referrer. A new spam referrer → the same
  two steps (firewall rule + a bounded backfill like 094)
- Cohorts were 5–25 accounts on 2026-10-04: read percentages as direction, not trend
- User Retention's "7/30-day retention" = users active in the window ÷ ALL registered users (not cohort retention);
  its windows include today, so they span 8 / 31 UTC dates
**Searches (analytics-003, Roi 2026-11-25)** — every search demand reader counts typed demand only, through
`searchDemand()` (`lib/analytics/searchFilters.ts`): admin + test, crawlers (`bot_name`) and **suggestion-chip searches
(`via = 'chip'`) always out**, the signed-out likely-automated estimate (`traffic_class`) out unless "Include likely
automated". Why: 44 of 78 searches Sep 1 – Nov 25 were JavaScript-running crawlers following the landing page's four
"Try —" chips (signed out, a new IP each, no article opened). Chip links carry `&via=chip` (`lib/search/chips.ts`);
the logger tags rows like page_views (migration 092). Rows before the deploy (2026-11-25 ~19:50 UTC) have no traffic labels;
before the 092 push (19:31 UTC) `via` was backfilled from signed-out exact chip text, and rows in between have no `via`; earlier snapshots, signals and insights counted everything.
`data_gap` ("search logging may be broken") = zero RECORDED rows of any kind in 7 days, not zero demand (that count and
the panel's chip count are the only raw reads).
**Google Search (analytics-001, Roi 2026-10-31)** — Admin → Analytics → Google Search, from the daily import
(`.github/workflows/search-console.yml`, domain property `sc-domain:vetree.app`, read-only service account; route
`/api/admin/analytics/search-console`). Search Console days are **Pacific time** and run **2–3 days behind**; the
newest days are preliminary until Google finalises them (the import re-fetches them). Three figures that are NOT
interchangeable: **site totals** (search_console_daily, = the Search Console UI), **top queries** (Google withholds rare
queries — they add up to less), **per page** (a result showing two of our pages counts for both — never sum as site
totals). "Our visits from Google" = human page_views on vetree.app with a Google referrer hostname (google.<tld> or the
Android Google app) over the same dates (UTC bounds of Pacific days — approximate); page_views keeps the referrer on
later in-app pages, so it can include later pages of a visit. "No recorded post" = no Growth OS approved row.
**Data quality:** analytics writers record only in production and skip QA traffic since **2026-09-29**
(`lib/analytics/recording.ts`); earlier rows may include test traffic. `search_logs` before **2026-09-27** certainly
do (smoke runs searched production). Synthesis events moved out of page_views by migration 065.
User Retention (`/api/admin/analytics/retention`) reads every signed-in human page view of the last 30 days with
admin/test excluded (before 2026-10-04 it included them and could stop at 1,000 rows).

## Synthesis experiment E1 (synthesis-001, Roi 2026-12-29)
Run 2 of the auto-run experiment (2026-09-29 → 12-27) closed **inconclusive on value, cheap to run** —
`docs/experiments/synthesis-run2.md` (findings, both agents' reviews, the 3 agreed changes, the E1 design). Rules:
- **Chip arrivals never auto-run** (`via=chip`, `searchVia()`): they get the "Synthesize the evidence" button. Neither do
  automated browsers. `?synthesize=true` and `/synthesis/[query]` are explicit requests (trigger `explicit`).
- **Run 2 is decommissioned** (Roi, 2026-12-31): its window helpers, its Friday-insights status line, the
  `synthesis_engaged` snapshot count (column kept, written 0) and `run_recorded` are gone; only the frozen summary on
  /admin/campaign remains.
- **E1 = auto-run vs button per browser on TYPED searches, 2027-01-01 → 2027-07-01, descriptive** (`E1_START`/`E1_END` in
  `lib/synthesis/experiment.ts`, copied in the Slack reminder; logic in `lib/synthesis/e1.ts`). Outside the window typed
  searches auto-run as in run 2. Enrollment needs the one-use typed-search marker (search box Enter, landing form —
  `markTypedSearch`), bound to the page load that set it; chips, direct URLs, reloads, back / forward and filter clicks
  never enroll. An enrolled search's result links and
  synthesis citations carry `?e1=<search_id>`; the article page reports `synthesis_e1_view` and strips it
  (`E1ViewReporter`). **A new link to an article from search results or the panel must use `e1ArticleHref()`**, or its
  visits are lost to the experiment; the Grove view (own feed) is deliberately untagged.
- **Pause switch = feature flag `synthesis_autorun`** (migration 097; toggle on /admin/campaign). Off / absent /
  unreadable → no automatic synthesis, no enrollment, and `/api/synthesis/generate` serves only `click` / `explicit`
  triggers (`{paused:true}` otherwise). The search page reads flags fresh on every search.
- **Events** (analytics_events): server — attempt / run / blocked (`detail.reason`) / insufficient / failed, now with
  `traffic_class` and `detail {search_id, arm, trigger, attempt_id, ip_hash}`; browser — `synthesis_eligible` (sent at
  mount; `synthesis_unenrolled` withdraws it when the fresh flags say paused / off),
  `synthesis_seen` (replaces `synthesis_engaged`, retired), `synthesis_citation_click`, `synthesis_e1_view`,
  `synthesis_client_error`, `synthesis_busy_timeout`, each stored through a per-event allowlist
  (`lib/analytics/synthesisDetail.ts`, no query text). `/api/analytics/event` refuses every other `synthesis_*` name
  (the server-only ones included).
- **Dashboard** /admin/campaign: E1 per-arm results (Wilson / Newcombe; first search per browser; humans only), the harm
  stop (≥ 20 attempts and > 25% harmful in 28 days, or any daily-cap refusal in 7 days → Roi decides), the pause toggle,
  run 2's frozen summary. The traffic lights and snapshot KPIs are retired. Below 10 browsers per arm at the end → the
  button (cheaper) by default.

## Filter Caching (pagination performance)
```ts
// Cache journal and evidence level lists — they rarely change
// Use Next.js unstable_cache with 1 hour revalidation
import { unstable_cache } from 'next/cache'
export const getUniqueJournals = unstable_cache(async () => { ... }, ['unique-journals'], { revalidate: 3600 })
export const getDistinctEvidenceLevels = unstable_cache(async () => { ... }, ['distinct-evidence-levels'], { revalidate: 3600 })
```

## GitHub Actions
| Workflow | Schedule | Purpose |
|----------|----------|---------|
| daily-sync.yml | 06:00 UTC daily | Fetch new PubMed articles |
| enrich-articles.yml | 07:00 UTC daily | Enrich pending articles (1h after sync); then job `score` rates unscored Growth OS candidates and compares them with recent posts (`scripts/score-growth-articles.mts`, growth-004 / 007) |
| backfill-articles.yml | Manual | Historical article import |
| weekly-digest.yml | Friday 10:00 UTC | Send email digest |
| growth-daily-reminder.yml | 03:00 UTC daily | Slack: synthesis E1 day n/182, enrolled searches per arm, pause state |
| analysis-agent.yml | 02:00 UTC daily (aggregate+signals) + Friday 12:00 UTC (insights) | Analytics agent |
| security-agent.yml | Thursday 19:00 UTC | Security scan |
| qa-smoke.yml | Mon–Sat 06:00 UTC (essentials); Sunday 06:00 UTC (full); every deploy (HTTP health check only); manual | Production smoke (job `smoke-production`); tests tagged `@weekly` run only in the full suite; post-deploy waits for `/api/version` to serve the pushed commit, then checks home, `/api/version`, `/api/stats/public` and a sitemap article (Slack on failure); Slack only on failure/flaky |
| qa-smoke-pr.yml | PRs to main: opened / pushed / ready for review | Full suite on the protected Vercel preview — the required `smoke` check; fails fast on drafts ("mark ready to run"), skipped (= passed) only for proven docs-only PRs; runs whenever docs-only can't be proven |
| search-console.yml | 05:00 UTC daily; manual (`days` 1–60) | Google Search Console → `search_console_*` (migration 088); failed / preliminary days retried every run until final; Slack on failure |
| reset-enrichment.yml | Manual | Reset enrichment flags |
| fix-encoding.yml | Manual | Fix HTML entities |

## Commands
```bash
npm run dev
npm run build   # always run before commit
git add . && git commit -m "..." && git push
```
