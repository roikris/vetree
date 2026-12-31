# API Routes Guide

## Standard Template
```ts
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60  // add for routes calling Claude or doing heavy work

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export async function POST(request: NextRequest) {
  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )
    const body = await request.json()
    // logic
    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 })
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 200 })
}
```

## Route Index
Routes verified from `app/api/` directory tree.

| Route | Method | Purpose | Auth |
|-------|--------|---------|------|
| `/api/trigger-enrichment` | POST | Trigger enrichment pipeline | Admin session |
| `/api/enrich-failed` | POST | Re-queue failed articles | Admin session |
| `/api/delete-account` | POST | GDPR deletion | User session |
| `/api/save-article` | POST | Save / unsave article | User session |
| `/api/reports` | POST | Submit article report | User session |
| `/api/grove` | GET | Grove feed endpoint | Public |
| `/api/auth/save-consent` | POST | Record terms / digest-marketing consent (user_consents) | User session |
| `/api/avatars/[userId]` | GET | Signed URL for the caller's OWN avatar (403 for anyone else) | User session |
| `/api/articles/[id]/summary` | GET | Lazy-load article summary | Public |
| `/api/articles/[id]/abstract` | GET | Source abstract for the article page's collapsed "Original abstract" (fetched on open) | Public (RLS: eligible articles) |
| `/api/saved-articles` | GET | IDs of the caller's saved articles (bookmark state) — plain route, not a server action (rule 12) | User session |
| `/api/search/batch` | GET | Next batch of a progressive search (first batch is server-rendered) | Public (rate limited) |
| `/api/version` | GET | `{ sha }` of the deployed commit — post-deploy checks wait on it | Public |
| `/api/articles/[id]/save-count` | GET | Public save count for article | Public |
| `/api/articles/search-quick` | GET | Admin article picker search | Admin |
| `/api/analytics/track` | POST | Log page view | Public |
| `/api/analytics/search` | POST | Log search query | Public |
| `/api/analytics/event` | POST | Log funnel event | Public (admin skipped) |
| `/api/synthesis/generate` | POST | Topic synthesis | Public (feature flagged) |
| `/api/synthesis/feedback` | POST | Helpful/not-relevant feedback | Public |
| `/api/tags/follow` | POST | Follow a tag | User session |
| `/api/tags/unfollow` | DELETE | Unfollow a tag | User session |
| `/api/tags/unsubscribe-all` | POST | Digest opt-out | User session |
| `/api/stats/public` | GET | Public counts (cached 1 h): confirmed users rounded down to 5, visible articles; 500 on data error | Public |
| `/api/digest/send` | POST | Send weekly email | DIGEST_SECRET |
| `/api/growth/generate-post` | POST | AI content agent | Admin session |
| `/api/growth/feedback` | POST | Approve/skip feedback — one approved row per article + platform + Israel day; returns the row `id` | Admin |
| `/api/growth/stats` | GET | Agent learning stats | Admin |
| `/api/growth/generate-image` | POST | Gemini image generation | Admin |
| `/api/growth/generate-synthesis-post` | POST | Synthesis-to-post agent | Admin |
| `/api/growth/save-synthesis-post` | POST | Persist synthesis post | Admin |
| `/api/growth/synthesis-opportunities` | GET | Synthesis content gap list | Admin |
| `/api/admin/trigger-digest` | POST | Manual digest trigger | Admin session |
| `/api/admin/feature-flags` | GET/POST | Feature flag management | Admin |
| `/api/admin/articles/[id]` | DELETE | Delete an article + blacklist its PubMed id (Pipeline page) | Admin |
| `/api/admin/pipeline/status` | GET | Pipeline page: needs-you lists, today's sync, latest skips, visibility check, each job's latest activity (read-only) | Admin |
| `/api/admin/growth/memory/posted-url` | PATCH | Set posted_url on memory row | Admin |
| `/api/admin/growth/recommendations` | GET | AI content recommendations | Admin |
| `/api/admin/growth/trial/mark` | POST | December trial: Copy & mark posted → `record_trial_post()` (approval + trial row, one transaction; 409 on a second article / outside the window / posted elsewhere) | Admin session |
| `/api/admin/growth/trial/today` | GET | December trial: today's trial rows + every LinkedIn trial post with its entered numbers (read-only) | Admin session |
| `/api/admin/growth/trial/metric` | PATCH | December trial: Roi's LinkedIn audience comments / impressions for a post (`record_trial_linkedin_metric`) | Admin session |
| `/api/admin/growth/trial/results` | GET | December trial analysis (splits, baseline comparison, drivers, funnel) — `lib/growth/trialAnalysis.ts` | Admin session |
| `/api/admin/growth/today` | GET | Daily posts' state: today's approved rows (Israel day), the day's article, streak (read-only) | Admin |
| `/api/admin/analytics/aggregate` | POST | Daily snapshot | DIGEST_SECRET |
| `/api/admin/analytics/signals` | POST | Signal extraction | DIGEST_SECRET |
| `/api/admin/analytics/insights` | POST | Weekly LLM analysis | DIGEST_SECRET |
| `/api/admin/analytics/latest-insights` | GET | Fetch most recent insights | Admin |
| `/api/admin/analytics/insight-feedback` | POST | Implemented/ignored/noted | Admin |
| `/api/admin/analytics/retention` | GET | DAU/WAU/MAU, active-user retention, churn, most active users (last 30 days; admin/test + crawlers excluded) | Admin |
| `/api/admin/analytics/search-console` | GET | Google Search section: Search Console totals / top queries / top pages (`?days=` 7, 28 or 90; Pacific days ending at the latest import) + our Google-referrer views and last Growth OS post per page | Admin session |
| `/api/admin/analytics/paid-campaigns` | GET | Paid ad traffic by campaign/ad set (utm_medium=paid-social) | Admin |
| `/api/admin/security/scan` | POST | Security audit | DIGEST_SECRET or admin session |
| `/api/admin/linkedin-metrics/upload` | POST | XLSX import | Admin session |
| `/api/admin/linkedin-metrics/rematch` | POST | Re-run article matching | Admin session |
| `/api/admin/linkedin-metrics/funnel` | GET | Funnel analytics | Admin session |
| `/api/admin/linkedin-metrics/[id]` | PATCH/DELETE | Edit/delete a row | Admin session |

## Common Patterns

### Bearer token auth (GitHub Actions → API)
```ts
const authHeader = request.headers.get('authorization')
const token = authHeader?.replace('Bearer ', '')
if (token !== process.env.DIGEST_SECRET) {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}
```

### Admin session auth
```ts
import { createClient } from '@/lib/supabase/server'
const supabase = await createClient()
const { data: { user } } = await supabase.auth.getUser()
if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
const { data: role } = await supabase
  .from('user_roles').select('role').eq('user_id', user.id).maybeSingle()
if (role?.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
```

### Trigger GitHub Action
```ts
await fetch(`https://api.github.com/repos/roikris/vetree/actions/workflows/WORKFLOW.yml/dispatches`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${process.env.GITHUB_PAT}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ ref: 'main' }),
})
```

### Rate limiting
```ts
import { ratelimitModerate, rateLimitIP } from '@/lib/ratelimit'
const ip = rateLimitIP(request)   // the IP's hash — never the raw IP (Upstash stores keys + analytics)
const { success } = await ratelimitModerate.limit(`prefix:${ip}`)
if (!success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
```

### Send email (Resend)
```ts
import { Resend } from 'resend'
// Initialize INSIDE the function
const resend = new Resend(process.env.RESEND_API_KEY)
await resend.emails.send({
  from: 'Vetree <digest@digest.vetree.app>',
  to: user.email,
  subject: '🌿 Your Vetree Weekly Digest',
  html: emailHtml,
})
```

### Parse Claude JSON response
```ts
const raw = responseText(response)   // lib/ai/model — text blocks only; throws if cut off at max_tokens
const clean = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim()
try {
  const parsed = JSON.parse(clean)
} catch {
  // fallback
}
```

### Slack notification
```ts
await fetch(process.env.SLACK_WEBHOOK_URL!, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ text: '🌿 *Vetree*\nMessage here' })
})
```

## Save-Article Route
`/api/save-article` is a plain POST route — NOT a server action. This is deliberate: server actions
go through Next.js's sequential router action queue; concurrent auth refreshes can queue ahead and
delay the save by 15+ seconds. Plain `fetch()` dispatches immediately.

```ts
// Client: { articleId: string, action: 'save' | 'unsave' }
// Auth: checks user + email_confirmed_at (returns 403 if unverified)
// Duplicate key (23505) on save = already saved = 200 success
// Calls revalidatePath('/library') after successful change
```

## Analytics Events Route
`/api/analytics/event` inserts into `analytics_events` (NOT page_views).
Use for funnel events that are not page navigations.

**The tracking routes (`/api/analytics/track`, `/event`, `/search`) write with the service role**
(`createAdminClient()`); the cookie client is only for `auth.getUser()` and the admin check. The public key
cannot insert into page_views / search_logs / analytics_events (since migration 078, infra-002), so rows only arrive through these
routes' filters (production only, QA skipped, admin skipped, crawlers tagged).

Admin exclusion mechanism: the route reads the authenticated user via the server Supabase client,
then queries `user_roles` directly. If `role === 'admin'`, returns `{ success: true, tracked: false }`
early. This does NOT use `EXCLUDED_USER_IDS` / `excludedUsersOrFilter()`.

```ts
// Event names in use: save_intent_arrived, save_intent_auth_shown, save_intent_completed,
// save_intent_resolved, signup_step_viewed, signup_step_completed, signup_error, wall_shown,
// synthesis_eligible | _unenrolled | _seen | _citation_click | _e1_view | _client_error | _busy_timeout (synthesis-001: detail
// reduced to a per-event allowlist, lib/analytics/synthesisDetail.ts; any other synthesis_* name is refused)
// Body: { event_name: string, article_id?: string, detail?: Record<string, unknown> }
// Always fire-and-forget — route never returns error to caller
```

The route always merges `device: { type: 'mobile'|'desktop', in_app_browser: boolean }` (parsed from
the `user-agent` header) and `ip_hash` (same SHA-256 scheme as `page_views.ip_hash`, never raw IP)
into whatever `detail` the client sent, before insert. `ip_hash` is the dedup key for "unique actors"
on events with no `user_id` (anonymous branches) — same `user_id || ip_hash || 'anon'` precedence
pattern used in the LinkedIn funnel route.

`save_intent_resolved` fires once per `SaveIntentHandler` arrival, at whichever branch it resolves
to — `detail.branch`: `'saved_now' | 'already_saved' | 'auth_shown' | 'save_error'`. Also carries
`auth_state`, `ms_from_arrival` (delta from the `save_intent_arrived` fire), `utm_source`, `utm_content`.
Arrived events without a matching resolved event in the same window are abandonment (see
`getSaveIntentFunnel` in `app/actions/analytics.ts`).

**Signup wizard funnel** (`app/signup/page.tsx`) — added after 31 consecutive sessions reached
`/signup` post the 2026-07-03 redesign with zero completions:
- `signup_step_viewed` — `detail: { step: 1 }` (signup is one step since 2026-09-30; older rows have steps 2–4) — fires on every render of a step, including
  the initial mount and re-visits via Back.
- `signup_step_completed` — `detail: { step, method?: 'email'|'google' }` — fires when a step is
  successfully left forward. For step 1 + `method: 'google'`, this fires *before* the OAuth
  redirect (there's no "after" to fire from — the whole page navigates away), so it means "chose
  Google and the call didn't error before redirecting," not proof the round-trip completed.
- `signup_error` — `detail: { step, message, surfaced: boolean }` — every validation/API failure
  in the wizard, `surfaced` distinguishing an error the user actually saw (`setError`, rendered in
  the UI) from one previously swallowed silently (e.g. the save-consent / follow-tags requests,
  which used to fail into an empty `catch`).

`wall_shown` (`components/ui/RegistrationWall.tsx`) — `detail: { view_count }` — fires when the
soft registration wall actually renders for a guest (3rd+ article view). The wall was pure
localStorage/sessionStorage before this — there was no server-visible signal it fired at all.

**Never** write synthetic paths to `page_views` for funnel events. Use `analytics_events`.

## Paid Campaign Tracking
Paid ads (LinkedIn, Facebook) use `utm_medium=paid-social` to stay distinguishable from organic
social (`utm_medium=social`) sharing the same `utm_source` — e.g. a LinkedIn ad and a LinkedIn
organic post both carry `utm_source=linkedin`; only `utm_medium` tells them apart. `utm_id` carries
the platform's ad set / campaign id (e.g. LinkedIn's `{{AD_SET_ID}}` dynamic parameter) for
per-ad-set breakdown. `usePageTracking.ts` captures `utm_id` the same way as the other three UTM
params (URL → sessionStorage → `/api/analytics/track` → `page_views.utm_id`).
`/api/admin/analytics/paid-campaigns` reads `page_views` filtered to `utm_medium=paid-social`,
grouped by `utm_source`+`utm_campaign`+`utm_id` — kept as its own route/view rather than folded
into `getTrafficSources` (which groups only by `utm_source` and would merge paid with organic).

## Aggregate Hardening (critical — read this before touching aggregate route)
The aggregate route must:
1. Capture error variable on EVERY Supabase query (e.g. `const { data, error }`, not just `const { data }`)
2. Call `fail(label, error)` after each query — `fail()` throws on non-null error → returns 500
3. Abort with 500 if MAU is 0 after computing: guards against writing silent zeros
4. Exclude admin + TEST_USER_ID via `excludedUsersOrFilter()` from ALL queries
5. Never write zeros to the snapshot silently. `total_searches` is filtered demand (`searchDemand()`, analytics-003) and
   can be zero for real; logging health is the signals route's raw count of recorded rows (`searchLoggingGap`)

Silent error swallowing (missing error variable) caused two weeks of all-zero snapshots (2026-07-13).

## Content Agent — generate-post flow
Article choice is shared with the recommendations panel: `rankGrowthCandidates()` in
`lib/growth/candidates.ts` (both surfaces rank one pool, so they agree).
1. If `article_id` forced (Generate All, manual pick, rewrite) → use it verbatim, no policy filters
2. Otherwise auto-pick: weighted random over the top 10 of `rankGrowthCandidates()`
   - Pool: publicly visible articles ingested in the last 60 days (`created_at`), labelled
     'Small Animal', not large-animal, not Exotic
   - Never again: `irrelevant` / `already_published` dismissals, and anything posted (an approved
     memory row OR any human social click)
   - Exception: crowd favorites (≥ 20 social clicks) may return 182 days after their last post or
     click — flagged `crowdFavorite`, shown as "⭐ Crowd favorite"
   - Skipped: 7 days; anything touched today: excluded
   - Passed over (growth-003, Roi 2026-10-21): shown in the panel (`growth_recommendation_sets`) on 3 different
     Israel days before today with no post or dismissal → out for 14 days, then counted afresh
     (`lib/growth/passedOver.ts`); the panel shows "N resting"
   - Similar to a recent post (growth-007, Roi 2026-12-19): Claude judged it to repeat something posted in the last 182
     days (same specific question, same takeaway — another study or journal doesn't make it new) → hidden from the panel
     and the auto-pick; the panel lists it under "N hidden: similar to recent posts" with the post it repeats, and "Use
     anyway" picks it. `lib/growth/topicRepeat.ts`, verdicts cached in `growth_topic_checks` (migration 096), written only
     by the daily `score` job (only pairs not compared yet; an edited article or post is compared again; not yet
     compared → stays in). Crowd favorites are exempt. "Posted" here = an approved row, an `already_published`
     dismissal, or ≥ 3 likely-human social clicks. Before changing `TOPIC_PROMPT`: run
     `scripts/calibrate-topic-repeats.mts` (Roi's labelled examples + a backtest) and bump `TOPIC_PROMPT_VERSION`
   - Rank: Claude-scored articles first, by max(practice, talk, wow) (0–10 each, cached in
     `growth_article_scores`, `lib/growth/scoring.ts`); evidence tier then recency break ties.
     Unscored articles only fill in behind (0.5 recency + 0.5 evidence). Validated offline
     2026-10-01: AUC 0.80 vs 0.67 keyword rules on the owner's 324 past decisions
   - Neither the auto-pick nor the panel scores — both read cached scores only. New articles are scored daily
     by the `score` job of `enrich-articles.yml` right after enrichment (`scripts/score-growth-articles.mts`,
     10 articles per call; red + Slack if any eligible article is left unscored) — growth-004: scoring 50 per
     panel load within 30 s timed out on every batch from 2026-10-14 (25 per call took ~41 s), so 3 weeks of new
     articles ranked behind the old leftovers. The panel warns when eligible articles are > 48 h old and unscored
     (`staleUnscoredCount`, `STALE_UNSCORED_HOURS`)
   - Read errors throw (500) — never silently "nothing excluded"
3. Call Claude Sonnet with platform-specific prompt (SDK timeout 35s, no retries; twitter shorten 12s) — fits maxDuration 60
4. `SKIP_LARGE_ANIMAL` reply → 500 error, never returned as post content
5. Check length limits (twitter ≤ 280), embed UTM in article URL
6. Return `{ post_content, article_id, article_title, article_labels, crowd_favorite, hook_line, ... }`

## December trial (growth-005)
`generate-post` with `trial: true` (only from 🧪 December Trial): the variant comes from the Israel date
(`lib/growth/trial.ts`, Dec 1's before December), trial links carry the `utm_campaign` token, LinkedIn and WhatsApp
'short' use `lib/growth/trialPrompts.ts` (with the last 10 approved openings on that platform as a repetition guard),
LinkedIn 'first_comment' posts must come back link-free and get a `comment_text`. Without `trial` the route is unchanged.
`/api/growth/feedback` refuses `outcome: 'approved'` (409) during Dec 1–31 (Israel dates).

## Facebook IL posts carry no web link (social-001 / social-002, Roi 2026-10-12 / 13)
Meta limits some business / creator Pages to two external links a month (posts **and** comments), and the Facebook IL
Page posts every day. So `facebook_il` posts have **no URL, web address or domain name except the WhatsApp Community
link in the closing line** — no 🔗 article link, no 💾 save link. The model ends the post at the 📄 title line; `makeLinkFree` (`lib/growth/linkFree.ts`) strips any link it wrote
anyway (a stray one spends the Page's allowance), drops any closing / call-to-action line it copied or reworded (judged on the line's text
without links: names the address, the button or WhatsApp and starts with 📲 / 💬 / 👆 or holds ≤ 8 words; or a link with
≤ 3 words around it; never the 📄 title line — every other line keeps its text and loses only links), and appends the closing lines itself — the one place to change them:
- `📲 המאמר המלא: vetree . app/il (…)` — the short address written so Facebook doesn't detect a link (Roi's composer test:
  `vetree.app/il` shows the link counter); readers type it. The Page's action button points at `vetree.app/il` too.
- `💬 … https://chat.whatsapp.com/…` — the Vetree WhatsApp Community; Roi's composer test showed no link counter for this
  invite link (reports say links to Meta's apps don't count; only this link was tested). Daily posts go to its announcements group, muted for members.

**`vetree.app/il`** (`app/il/route.ts`): a no-store 307 to the article last marked as posted on **any platform**
(growth_agent_memory, newest `approved` row with an article — every day one article goes to every platform, see CLAUDE.md
"Growth OS daily posts"; `lib/growth/ilTarget.ts`), tagged
`utm_source=facebook&utm_medium=social&utm_campaign=il&utm_content=page-button`; a hidden article, no post or an error → the
home page. Readers arriving that way see a 15-second handwritten "save it" hint at the Save button
(`components/articles/SaveHint.tsx`). Mark today's post as posted (any platform's "Copy & mark posted") before publishing
it, or the address opens yesterday's article. Only the daily posts write approved rows with an article (the standalone
Content Agent tab was removed in growth-002) — a new writer would move this address.

## Recommendations panel (`/api/admin/growth/recommendations`)
- 9 top picks + 1 **wildcard** (owner, 2026-10-01): drawn first from the bottom half of the scored
  pool, random position, shown as "🎲 Wildcard" — room for serendipity; a dismissal is training data
- Cards: "⚡ WOW" / "Practice" / "Talk-worthy" chips for dimensions ≥ 7, Claude's one-line reason
- Always reachable (growth-003): once the day's article is chosen or generated, the cards can be reviewed and
  dismissed but not picked
- Every served set is logged to `growth_recommendation_sets` (pool rank, position, wildcard,
  scores) — join to `growth_agent_memory` by article_id + time to learn from what was shown
- Bump `RUBRIC_VERSION` whenever the rubric changes (older scores stop counting). A model switch keeps
  existing scores (each is checked against the model stored on its row); new articles use the current model

## Platform Rules (for prompts)
```ts
const platformRules = {
  twitter: 'MAX 280 chars total. One hook + one insight. Ruthless brevity. BANNED: "game changer", "revolutionary".',
  linkedin: `Rhythm: short→long→short. 150-300 words. No bullets. Human voice.
    BANNED PHRASES: "game changer", "major upgrade", "revolutionary", "groundbreaking",
    "excited to share", "proud to announce". Write like a colleague, not a marketer.`,
  facebook: 'Conversational, 100-200 words. Personal tone.',
  facebook_il: 'Same as facebook but Hebrew. Natural clinical Hebrew.',  // + NO link at all (social-001, below)
  whatsapp: 'Very short, casual. 50-80 words max. Hebrew for IL.',
  instagram: 'Hook + insight + hashtags. 100-150 words.',
  telegram: 'Informative. 100-150 words. Slightly technical ok.',
  tiktok: `Spoken voiceover script, 80-100 words MAX. 30-45 seconds when spoken.
    HOOK VARIETY (rotate): surprising stat / clinical scenario / misconception challenge /
    direct question / patient outcome / research reveal / bold statement.
    BANNED OPENINGS: "Did you know", "Have you ever", "Today we're talking about".
    No hashtags, no bullet points. End with:
    🔗 vetree.app/article/{id}?utm_source=tiktok&utm_medium=social`,
  threads: `ONE of these formats (rotate):
    A) Hot Take — bold clinical opinion + question to reader
    B) Micro-Story — 2-3 paragraph relatable clinical moment
    C) Mini Thread — hook + numbered list of 3-5 insights
    D) Direct Question — finding + specific practice question
    No hashtags. Conversational. 150-300 words.`,
  reddit: 'Informational, evidence-focused. 150-250 words. Community tone.',
}
```

## Topic Synthesis Flow
Search: single RPC call — `search_articles_synthesis(search_query, candidate_limit=50, final_limit=15)`.
This is NOT the feed's search (progressive `search_articles_batch` batches with a zero-result fallback). The RPC does ranked scoring internally.

0. Pause (synthesis-001, E1): `synthesis_autorun` off / absent / unreadable → only `trigger` `click` | `explicit` is served;
   anything else (incl. no trigger, busy retries) → 200 `{paused:true}` before any event or spend (CLAUDE.md "Synthesis experiment E1")
1. Check `topic_synthesis` feature flag (read together with `synthesis_autorun`)
2. Normalize query (normalizeQuery.ts)
3. Check `topic_syntheses` cache (query_normalized match, expires_at > now, search_version >= 2)
   - Cache entries with < 3 articles are treated as invalid and regenerated
4. Cache miss: call `search_articles_synthesis` RPC (50 candidates → 15 final), filter large animal in JS
5. Abort with `{ insufficient: true }` if fewer than 3 articles remain after filtering
6. Build evidence packets (citation_id, id, title, journal, year, clinical_bottom_line, labels)
7. Call Claude Sonnet — numbered citation instructions, no outside knowledge allowed
8. Validate citations (no hallucinated IDs), convert [N] → clickable /article/[id] links
9. Cache for 7 days with search_version=2
10. Track via `analytics_events` (`synthesis_run` on both cache hit and miss, plus `synthesis_attempt|blocked|insufficient|failed`) — never `page_views` (migration 065). Production deployment only, never QA traffic (`lib/analytics/recording.ts`). Each row carries `traffic_class` and `detail {search_id, arm, trigger, attempt_id, ip_hash}` from the request body (`synthesisRequestMeta`, malformed → dropped), `synthesis_blocked` also `reason` (`rate_limit` | `daily_cap`). No query text, no raw IP. E1 reads them on /admin/campaign; `countSynthesisEvents()` (`lib/analytics/synthesisEvents.ts`) counts totals

## Analysis Agent Flow
1. Daily (02:00 UTC): `/api/admin/analytics/aggregate` → SQL aggregation → `analytics_daily_snapshot`
2. Daily (02:00 UTC): `/api/admin/analytics/signals` → signal extraction → `analytics_signals`
3. Friday (12:00 UTC): `/api/admin/analytics/insights` → Claude Sonnet analysis → `analytics_insights` → Slack
4. Critique pass: Claude Sonnet reviews the output for quality AND contract compliance (below), removes/trims violations
5. Report markdown generated for paste into Claude.ai
- Exclude admin + TEST_USER_ID from ALL analytics queries via `excludedUsersOrFilter()`
- Article views are NOT reliable signals (social promotion bias) — use saves/searches/synthesis
- Signal types: search_gap, churn_risk, content_opportunity, growth_signal, retention_driver, ux_problem, data_gap
- `data_gap` fires when zero search_logs rows of ANY kind (crawlers, chips, automated included; admin/test excluded)
  were recorded in 7 days — the snapshot's total_searches is filtered demand since analytics-003 and can be 0 for real
- Every search DEMAND read goes through `searchDemand()` (`lib/analytics/searchFilters.ts`) — deliberate raw exceptions: the signals route's
  logging-health count and getRecentSearches' chip count; the insights prompt carries
  `SEARCH_CUTOVER_NOTE` (figures before 2026-11-25 counted crawlers clicking the landing chips)

### Insights output contract (systemPrompt in insights/route.ts)
- **Standing constraints** — set by the owner, never derived from data, must survive any future prompt rewrite. Currently: never suggest changing LinkedIn posting cadence/frequency.
- **Structure**, enforced by both the generation prompt and the critique pass:
  (a) FACTS — this week's numbers with deltas, no interpretation
  (b) ONE INSIGHT (`insights` array capped at exactly 1 item) — the single most decision-relevant pattern, must cite a specific number from FACTS
  (c) MAX TWO ACTIONS (`top_3_actions` array capped at 2 — field name is historical, do not read it as a target of 3) — each must name the metric it would move, respect sample size (no A/B/per-segment conclusions on n<100), and not repeat an existing feature
- **Forbidden**: generic growth advice, repeating something already built, conclusions from single-week deltas on metrics with <30 events, anything violating a standing constraint
- The report-generation prompt and Slack message must stay in sync with the max-2 cap (no hardcoded "Top 3" language) — see `report_markdown` template and Slack `text` in insights/route.ts

## Security Agent Flow
1. Thursday (19:00 UTC): `/api/admin/security/scan`
2. 19+ checks: RLS status, exposed env vars, missing auth on routes, rate limiting coverage,
   hallucinated summaries, admin exclusion working, and more
3. CHECK 19 — Browser Supabase singleton in server code:
   - Regex: `/from\s+['"]@\/lib\/supabase\/client['"]/` (NOT string includes — avoids false positives)
   - Self-excludes `app/api/admin/security/scan/route.ts` (its own source matches the pattern)
   - Flags any server file importing `@/lib/supabase/client` (anon key → RLS → silent empty reads)
4. For each finding: Claude Sonnet generates a fix prompt using Vetree patterns
5. Fix prompts must start with: "Read CLAUDE.md, app/api/CLAUDE.md, supabase/CLAUDE.md first. Then:"
6. Save to `security_reports` → Slack notification

## LinkedIn Metrics Routes
`/api/admin/linkedin-metrics/upload` — POST (multipart XLSX)
- Parses impressions + engagements sheets from LinkedIn analytics export
- Runs article matching: activity_id → slug → date → AI (Claude Sonnet)
- Upserts to `linkedin_post_metrics` (idempotent via post_url UNIQUE constraint)
- **Per-post numbers keep the highest value any export reported** (analytics-002): an export counts over its own date
  range only (= its Engagement sheet's first → last day) and lists the top 50 posts, so a later quiet week never
  overwrites a bigger number; each kept number stores its range (`*_period_start/_end`, migration 090). Existing rows
  are written ONLY through `apply_linkedin_post_metrics()` (090), which compares with each row's CURRENT values inside
  one UPDATE — the route's earlier read is ~30 s old after the AI matcher, and a hand correction made meanwhile must
  survive; it never touches article_id / match_method. New rows: insert-only upsert (`ignoreDuplicates`), every row
  with the same keys (supabase-js writes NULL for a missing key), then the same RPC. A failed read of existing rows is
  a 500 — otherwise every post would look new.

**Assignment-preserving upsert (critical — read before touching this route):** the XLSX
knows numbers; humans know articles. On conflict (existing post_url), the upsert payload
for that row omits `article_id`/`match_method` entirely — never sets them to null, never
copies back their current value, just doesn't include the keys — so Postgres's
`ON CONFLICT DO UPDATE` leaves whatever a human (or the matcher) already assigned
completely untouched. Only genuinely new rows get `article_id`/`match_method` from that
run's matcher. A post-write verification read confirms this held and refuses loudly
(500, not silent) if an existing row's assignment ever changes. A prior version of this
route included those columns unconditionally in every upsert row, which nulled ~29
manually-assigned rows on 2026-07-28 when the matcher didn't find a fresh match for them
(fixed in PR for fix/xlsx-upsert-preserves-assignments; repair script:
`scripts/repair-linkedin-metrics-assignments.ts`).
- `match_method` values:
  - `'ai'` — current value written by Claude Sonnet matcher (post-Sonnet migration)
  - `'haiku'` — legacy value on old DB rows (pre-migration); rematch display counter includes both
  - `'activity_id'` | `'slug'` | `'date'` — deterministic matching tiers
  - `'manual'` — admin-corrected in UI
  - `'no_article'` — reshares/group posts with no article
  - `'cleared'` — admin unassigned an erroneous match; article_id nulled, needs (re-)assignment

`/api/admin/linkedin-metrics/rematch` — POST
- Re-runs matching on all rows where match_method not in ('manual', 'no_article', 'cleared')
- 'cleared' rows are excluded deliberately — otherwise a deterministic tier (e.g. date) would
  immediately reassign the same wrong article an admin just unassigned
- Returns counts: `{ slug, date, ai }` (ai bucket counts both 'ai' and legacy 'haiku' rows)

`/api/admin/linkedin-metrics/funnel` — GET
- Aggregate impressions, engagements, matched article count, match rate

`/api/admin/linkedin-metrics/[id]` — PATCH/DELETE
- Admin manually sets article_id (sets match_method = 'manual') or deletes row
- `{ impressions | engagements }` — a typed-in number = the post page's all-time figure: range set to post date → today
- `{ match_method: 'no_article' }` — marks row as having no associated article
- `{ action: 'clear_match' }` — clears article_id and sets match_method = 'cleared';
  logs the previous article_id + match_method server-side before overwriting
