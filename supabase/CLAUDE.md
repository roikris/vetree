# Supabase Guide — Vetree

## Connection
```ts
// Client components
import { createClient } from '@/lib/supabase/client'
// Server components / API routes (respects RLS, reads session from cookies)
import { createClient } from '@/lib/supabase/server'
// Admin (bypasses RLS) — API routes only, NEVER in client or server components
import { createClient } from '@supabase/supabase-js'
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
```
One narrow exception: `lib/queries/savedThisWeek.ts` (homepage "Articles saved this week", feed-002) uses the
service role from the home page's server render — only to call `saved_this_week()` (083), which returns article ids
and counts, never user data. It is a plain server module, never a `'use server'` action (an action is callable from
any browser). Anything else that needs the service role stays in an API route.

**Never import `@/lib/supabase/client` in server-side code.** It uses the anon key, so RLS applies
and reads return empty 200 instead of errors — silent data corruption. ESLint enforces this.

## Public Article Filter (always apply for user-facing queries)
```ts
.eq('needs_enrichment', false)
.not('summary', 'is', null)
.not('clinical_bottom_line', 'is', null)
.or('quarantined.is.null,quarantined.eq.false')
```

**Article counts on a request path: read `public_article_stats`, never a live count (perf-003, 2026-12-11).** A count
over every article as anon (3 s limits) failed on fresh connections — 2026-12-10/11, 24 h: 74 failed app refreshes,
61 Postgres statement timeouts of these counts; `lib/queries/publicStats.ts`
(site total, "new this week") and `/api/stats/public` read the precomputed row instead. A new public figure → add a
column to it and to `refresh_public_article_stats()` (095). The sitemap still counts live: it runs rarely, retries,
and needs the exact total to size its shards.

## Article List Select (never use select('*') for lists)
```ts
// For article cards — summary fetched lazily on expand
// Column name is publication_date — verified in information_schema; schema is source of truth
.select('id, title, clinical_bottom_line, labels, source_journal, publication_date, strength_of_evidence, authors, article_url, doi, pubmed_id')

// For individual article page only
.select('id, title, clinical_bottom_line, summary, labels, source_journal, publication_date, strength_of_evidence, authors, article_url, doi, pubmed_id')
```

## Large Animal Exclusion — JS ONLY (Supabase syntax unreliable)
```ts
const LARGE_ANIMAL = ['Equine','equine','Large Animal','large animal','Livestock','livestock','Poultry','poultry','Food Animal','food animal']
const filtered = articles.filter(a => !a.labels?.some((l: string) => LARGE_ANIMAL.includes(l)))
```

## Exclude Admin + TEST_USER_ID from Analytics
Always use the shared helper — never hand-roll the filter:
```ts
import { excludedUsersOrFilter, EXCLUDED_USER_IDS } from '@/lib/analytics-excluded-ids'
// In queries:
.or(excludedUsersOrFilter())
```
- `EXCLUDED_USER_IDS` = admin UUID + TEST_USER_ID (if env var is set and UUID-valid)
- For 2+ IDs the helper uses `and(neq.A,neq.B)` — flat OR would wrongly include excluded users
- The `analytics_daily_snapshot` table is pre-filtered (aggregate route excludes them)
- Raw table queries (page_views, search_logs, etc.) are NOT pre-filtered — add the helper manually

## Tables

Column names verified against information_schema and migrations. Schema is the source of truth.

### `articles`
| Column | Type | Notes |
|--------|------|-------|
| id | text PK | PubMed ID |
| title | text | |
| summary | text | AI-generated, fetch lazily |
| abstract | text | source abstract (migration 057) — the ONLY thing enrichment summarizes; never overwritten |
| abstract_fetched_at | timestamptz | when the abstract was fetched |
| prompt_version | text | which enrichment prompt produced summary/bottom line (migration 049); `…+fallback:codex:gpt-6-astra` = Claude refused and the Codex fallback wrote it (rule 0 exception) |
| clinical_bottom_line | text | AI-generated — must exist to show publicly |
| labels | text[] | GIN indexed |
| source_journal | text | |
| publication_date | date | NOT published_date |
| article_url | text | |
| doi | text | |
| authors | text | |
| pubmed_id | text | UNIQUE constraint |
| needs_enrichment | boolean | false = ready |
| enrichment_attempts | integer | the queue retries while < 3 (or force_retry); admin retries keep counting up |
| force_retry | boolean | admin override |
| quarantined | boolean | hidden from public |
| quarantine_reason | text | `enrichment_failed` (lifted only by admin "Retry failed") \| `no_abstract` \| `admin` \| `ai_refused` (Claude refused; lifted by the Codex fallback when it saves a summary — migration 073) \| NULL = unknown/older, never lifted automatically (migration 072) |
| last_enrichment_error | text | |
| last_enrichment_at | timestamptz | |

### `user_roles`
| Column | Type |
|--------|------|
| user_id | uuid FK → auth.users |
| role | text ('admin'/'user') |

Use `.maybeSingle()` not `.single()` — non-admin users have no row, `.single()` returns 406.

### `saved_articles`
| Column | Type |
|--------|------|
| user_id | uuid FK |
| article_id | text FK → articles |
| saved_at | timestamptz | NOT created_at |

### `user_preferences`
| Column | Type | Notes |
|--------|------|-------|
| user_id | uuid PK FK → auth.users | |
| digest_opt_out | boolean | DEFAULT false |
| digest_opted_out_at | timestamptz | set when opt-out |
| updated_at | timestamptz | |

Digest exclusion is here, NOT on a profiles table (no profiles table exists). This is the
REVERSIBLE on/off switch the digest send route checks first — see `user_consents` below for
the append-only compliance record of whether they ever consented in the first place.

### `user_consents`
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| user_id | uuid FK → auth.users | |
| terms_accepted | boolean | NOT NULL DEFAULT false |
| marketing_opted_in | boolean | NOT NULL DEFAULT false |
| consent_version | text | DEFAULT '1.0' |
| consent_source | text nullable | 'signup' \| 'in_app_prompt' \| 'settings' \| NULL — added migration 048 |
| consented_at | timestamptz | NOT NULL DEFAULT now() — always populated, never backfilled null |
| terms_language | text nullable | 'en'/'he' — language of the terms wording shown for this row; NULL = not shown, or unknown (pre-2026-09-30 or a legacy pending choice) (migration 067) |
| marketing_language | text nullable | 'en'/'he' — language of the digest question asked for this row; NULL = not asked, or unknown |
| ip_address | text | |
| user_agent | text | |
| created_at | timestamptz | |

Append-only audit log — no unique constraint on `user_id`, multiple rows per user are normal
and expected. No INSERT policy for `authenticated`/`anon` (RLS default-denies inserts) — every
write goes through `/api/auth/save-consent` (service role). Only SELECT policies exist ("Users
can read own consents", "Admins can read all consents").

`consent_source = null` means the row's `marketing_opted_in` value is a placeholder, not a
decline — written by `ConsentGate` (the mandatory terms-acceptance gate), which must supply
*some* boolean for the NOT NULL column even though it isn't asking about marketing. Non-null
`consent_source` means the user was genuinely, dedicatedly asked. This is how the digest send
route tells `'declined'` (has a non-null-source row, none true) apart from `'never_asked'` (no
non-null-source row exists) in its skip-reason breakdown — collapsing both into a single
"no_consent" reason was the bug the 2026-07-31 skip-reason PR fixed for other reasons and this
distinction closes for good.

`consentedIds` (may-receive-digest) is `marketing_opted_in = true` on ANY row, sticky forever —
opting in once satisfies the legal consent requirement permanently; `user_preferences.digest_opt_out`
is the separate, reversible switch for whether they're currently receiving it.

### `followed_tags`
| Column | Type |
|--------|------|
| user_id | uuid FK |
| tag | text |
| created_at | timestamptz |
UNIQUE(user_id, tag)

### `reports`
| Column | Type |
|--------|------|
| id | uuid PK |
| user_id | uuid FK |
| article_id | text |
| type | text ('article_issue'/'bug'/'other') |
| description | text |
| status | text ('open'/'in_progress'/'resolved') |
| admin_notes | text |

### `growth_tasks`
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| day_number | integer | |
| scheduled_date | date | |
| platform | text | |
| language | text | 'he'/'en' |
| status | text | pending/done/skipped |
| content | text | nullable — set on approve |

### `growth_agent_memory`
| Column | Type |
|--------|------|
| article_id | text FK → articles |
| platform | text |
| language | text |
| outcome | text ('approved'/'skipped') |
| skip_reason | text |
| hook_line | text |
| posted_url | text | LinkedIn post URL (migration 039) |
| created_at | timestamptz |

### `growth_agent_preferences`
| Column | Type |
|--------|------|
| preferred_specialties | text[] |
| avoided_specialties | text[] |
| preferred_hook_styles | text[] |
| avoided_hook_styles | text[] |
| approved_count | integer |
| skipped_count | integer |

### `growth_trial_posts` (migration 089, growth-005)
One row per post marked posted in 🧪 December Trial, written only by `record_trial_post()` together with its
growth_agent_memory approval row. `approval_id` PK (FK, cascade), `article_id`, `platform`, `trial_date` (Israel, Dec
2026), `variant` (`in_post` / `first_comment` / `short` / `current` / NULL), `utm_campaign` (the post's token),
`post_text` (exactly what Roi copied), `comment_text`, `char_count`, `ends_with_question`, LinkedIn only:
`li_comments` / `li_impressions` each with `_recorded_at` and `_age_hours` (entered by Roi via
`record_trial_linkedin_metric`; not fixed-age measures). `trial_variant(date, platform)` = `TRIAL_SCHEDULE`. `pick_source` (migration 091, growth-006):
how the day's article was chosen — `auto` / `recommendation` / `search` / `unknown`, NULL = not recorded; written by
the mark route after the RPC, best effort, only while NULL.
Service role only (RLS on, no policies; table SELECT/INSERT/UPDATE, the three functions EXECUTE). No personal data.

### `growth_topic_checks` (migration 096)
| Column | Type | Notes |
|--------|------|-------|
| article_id | text PK FK → articles | ON DELETE CASCADE — the candidate |
| matches | jsonb | `{ "<posted id>": { hash, reason } }` — recent posts it repeats |
| compared | jsonb | `{ "<posted id>": hash }` — every post it was compared with |
| prompt_version / model / input_hash / checked_at | | a verdict counts only at the current `TOPIC_PROMPT_VERSION` with both texts unchanged |

Service role only (SELECT, INSERT, UPDATE). Written by the daily `score` job, read by `rankGrowthCandidates`.

### `growth_article_scores` (migration 071)
| Column | Type | Notes |
|--------|------|-------|
| article_id | text PK FK → articles | ON DELETE CASCADE |
| practice / talk / wow | smallint | 0–10 each; ranking uses the max |
| reason | text | ≤ 300 chars, shown on recommendation cards |
| rubric_version | integer | must equal `RUBRIC_VERSION` (lib/growth/scoring.ts) to count |
| model | text | |
| input_hash | text | sha256 of the row's own `model` + scored article fields; an edited article = re-score. Changing CLAUDE_MODEL does NOT invalidate scores — bump RUBRIC_VERSION for that |
| scored_at | timestamptz | |
Service role only (RLS on, no policies). No personal data.

### `growth_recommendation_sets` (migration 071)
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| served_at | timestamptz | |
| rubric_version / ranking_policy | integer / text | |
| eligible_count / scored_count | integer | |
| items | jsonb | [{article_id, position, pool_rank, wildcard, crowd_favorite, scores}] |
Every recommendation set shown in Growth OS. Service role only. No personal data.

### `page_views`
| Column | Type | Notes |
|--------|------|-------|
| path | text | |
| referrer | text nullable | raw `document.referrer`, empty on direct/in-app opens |
| ip_hash | text | SHA-256, never raw IP |
| user_agent | text nullable | raw UA string — captured but not surfaced in any dashboard read; used by `lib/bot-detection.ts` at write time |
| user_id | uuid nullable | |
| session_id | text | |
| duration_seconds | integer | capped at 1800 (30 min) |
| country | text | from x-vercel-ip-country |
| device_type | text | mobile/desktop/tablet |
| utm_source | text | |
| utm_medium | text | 'social' = organic, 'paid-social' = paid ads |
| utm_campaign | text | |
| utm_id | text | ad set / campaign id from paid platforms (LinkedIn `{{AD_SET_ID}}` etc.) — migration 050 |
| bot_name | text nullable | set by `/api/analytics/track` via `lib/bot-detection.ts` (`meta-externalagent`, `adsbot-google`, `googlebot`, `gptbot`, `headless`, `lightpanda`, `other-bot`, etc.) — migration 051 |
| traffic_class | text nullable | migration 084 — an ESTIMATE, not a bot verdict: `datacenter:<provider>` (request IP in a hosting network's published ranges, `lib/analytics/datacenter.ts`), `suspected_fleet` / `suspected_datacenter` (migration 086: rows from before the 2026-10-17 deploy — rules in the file, affected ids in `analytics_maintenance_log`, reversible). Since analytics-004 also `suspected_fleet` live for a stale desktop browser (Chrome / Firefox major ≤ 133, `trafficClassFor()`, `lib/analytics/staleBrowser.ts`) when the IP is no hosting range; migration 093 labelled such rows from 2026-11-18 (and `bot_name = 'lightpanda'` for the headless Lightpanda browser), ids in `analytics_maintenance_log`. Admin → Analytics leaves out SIGNED-OUT rows with an estimate by default (`LIKELY_HUMAN_OR`, `lib/analytics/readAll.ts`) and shows them, labelled, with "Include likely automated"; signed-in rows always count. Other readers (snapshots, agents) still count them |
| duration_updated_at | timestamptz nullable | migration 084 — set ONLY by the duration functions; a row with a duration and no duration_updated_at was inserted by the pre-084 leave beacon |
| created_at | timestamptz | |

**One row per view (analytics-001, migration 084).** The browser makes the view's id (`page_views.id`) and sends it
with the load and with every duration update; `/api/analytics/track` writes only through
`record_page_view_load()` (a repeated id is a no-op) and `record_page_view_duration()` (raises the duration, never a
new row; a duration that beats its load waits in `page_view_pending_durations`). Until 084 the leave beacon INSERTed a
second row per page left by in-app navigation, so multi-page human visits counted twice.

`page_views` holds real page views ONLY. Funnel events (save_intent_*) and synthesis experiment
events (synthesis_*) go to `analytics_events`. Until migration 065 (2026-09-29) synthesis events
were fake `/synthesis/*` page_views rows that inflated views, top pages, countries and devices;
`/api/analytics/track` now redirects any legacy `/synthesis/*` payload to `analytics_events`.
Every analytics writer records only when `VERCEL_ENV === 'production'` (previews and local dev
share this database) — `lib/analytics/recording.ts`.

**Bot traffic is tagged, not dropped.** Known crawlers (Meta's link-preview bot firing
whenever someone privately shares an article link, `AdsBot-Google` re-fetching an
ad-clicked URL to verify the landing page, generic `bot|crawler|spider` UAs) still get a
row inserted — `bot_name` is set instead of leaving the row indistinguishable from a real
visit. This exists so a crawl burst (e.g. ~140 hits in a few hours from one link-preview
bot) is still visible for resource monitoring instead of silently vanishing. Every
human-facing analytics read (`app/actions/analytics.ts`, the daily aggregate route, the
paid-campaigns/LinkedIn-funnel/Growth-OS-recommendation routes) filters
`.is('bot_name', null)`; `getBotTraffic()` in `app/actions/analytics.ts` reads the
opposite (`.not('bot_name', 'is', null)`) for the admin "Bot Traffic" panel. Don't add a
new page_views-reading query without deciding which side of that filter it belongs on.

### `search_logs`
| Column | Type | Notes |
|--------|------|-------|
| query | text | |
| results_count | integer | |
| user_id | uuid nullable | |
| ip_hash | text | |
| created_at | timestamptz | |
| results_count_is_lower_bound | boolean | progressive search's first batch: "at least" |
| bot_name | text nullable | migration 092 — crawler (user agent), as page_views |
| traffic_class | text nullable | migration 092 — hosting-network estimate, as page_views (same CHECK) |
| via | text nullable | migration 092 — `'chip'` = from a landing-page suggestion chip; before 092 inferred (signed out + exact chip text) |

Readers use `searchDemand()` (`lib/analytics/searchFilters.ts`): no crawlers, no chip searches, signed-out
likely-automated hidden by default (analytics-003).

### `analytics_events`
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| event_name | text | save_intent_arrived / save_intent_auth_shown / save_intent_completed / save_intent_resolved; synthesis_attempt / run / blocked / insufficient / failed / engaged / busy_timeout / client_error |
| article_id | text nullable FK → articles | ON DELETE SET NULL |
| user_id | uuid nullable | |
| detail | jsonb nullable | added migration 046; free-form event context |
| bot_name | text nullable | migration 065 — crawler tag (lib/bot-detection.ts); readers filter IS NULL |
| traffic_class | text nullable | migration 065 — 'suspected_test' (evidence in detail.classification), never counted; 084 adds the page_views estimates (`datacenter:<provider>`, `suspected_*`) — readers filter `isdistinct.suspected_test`; the save-intent funnel also leaves out signed-out estimates unless "Include likely automated" (`LIKELY_HUMAN_OR`) |
| source_page_view_id | uuid nullable UNIQUE | migration 065 — original page_views id for rows moved out of page_views |
| created_at | timestamptz | |

Admin-only read policy. Never write funnel events to page_views.

**page_views, search_logs and analytics_events are written only with the service role** (the
`/api/analytics/*` routes, `/api/synthesis/generate`). Migration 078 dropped their PUBLIC insert policies and
revoked INSERT from anon / authenticated — before it, anyone holding the public key could insert rows directly.

`/api/analytics/event` always merges `device: {type, in_app_browser}` + `ip_hash` into `detail`
server-side (see app/api/CLAUDE.md). `save_intent_resolved.detail` additionally carries `branch`,
`auth_state`, `ms_from_arrival`, `utm_source`, `utm_content`.

### `digest_logs`
| Column | Type |
|--------|------|
| user_id | uuid FK |
| sent_at | timestamptz |
| articles_count | integer |
| tags | text[] |

### `digest_runs`
| Column | Type |
|--------|------|
| id | uuid PK |
| run_at | timestamptz |
| triggered_by | text ('scheduled'/'manual') |
| sent_count | integer |
| status | text ('success'/'error') |

### `topic_syntheses`
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| query_normalized | text | lowercase, stopwords removed |
| query_original | text | |
| synthesis_html | text | markdown rendered |
| articles | jsonb | array of {citation_id, id, title, journal, year} |
| article_ids | text[] | |
| article_count | integer | |
| study_type_breakdown | jsonb | |
| search_version | integer | >= 2 = ranked RPC search (older = legacy, ignored) |
| model_used | text | |
| generation_time_ms | integer | |
| hit_count | integer | increment on reuse |
| cache_hits | integer | increment on reuse |
| expires_at | timestamptz | 7 days from creation |
| user_id | uuid nullable | |
| created_at | timestamptz | |

Service role only since migration 076 (RLS on, no policies; anon / authenticated hold no privileges) — every app
path uses the service role. Before 076 three PUBLIC policies let anyone read, insert and update rows.

### `synthesis_feedback`
| Column | Type |
|--------|------|
| id | uuid PK |
| query_normalized | text |
| feedback | text ('helpful'/'not_relevant') |
| feedback_note | text |
| user_id | uuid nullable |
| created_at | timestamptz |

Written only by app/api/synthesis/feedback with the service role. Since migration 077 nobody else can insert
(before it, "Anyone can insert" let the public key add votes directly); admins read via "Admins read".

### `articles_blacklist`
| Column | Type | Notes |
|--------|------|-------|
| pubmed_id | text PK | |
| reason | text | 'admin_deleted'/'auto_quarantined' |
| blacklisted_at | timestamptz | |

### `feature_flags`
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| flag_name | text UNIQUE | e.g. 'topic_synthesis' |
| enabled | boolean | |
| updated_at | timestamptz | |
| updated_by | uuid FK | |

### `analytics_daily_snapshot`
Written by aggregate route; pre-filtered (admin + TEST_USER_ID excluded).

| Column | Type |
|--------|------|
| date | date UNIQUE |
| dau | integer |
| wau | integer |
| mau | integer |
| registered_mau | integer |
| total_searches | integer |
| zero_result_searches | integer |
| zero_result_rate | float |
| synthesis_runs | integer |
| synthesis_engaged | integer |
| synthesis_helpful | integer |
| synthesis_not_relevant | integer |
| articles_saved | integer |
| avg_session_duration_seconds | integer |
| median_session_duration_seconds | integer |
| top_searches | jsonb |
| top_saved_articles | jsonb |
| device_breakdown | jsonb |
| traffic_sources | jsonb |

### `analytics_signals`
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| date | date | |
| type | text | search_gap / churn_risk / content_opportunity / growth_signal / retention_driver / ux_problem / data_gap |
| severity | float | 0.0–1.0 |
| description | text | |
| data_json | jsonb | |

`data_gap` (severity 0.9) fires when total_searches == 0 in latest snapshot — logging sensor failure.

### `analytics_insights`
| Column | Type |
|--------|------|
| id | uuid PK |
| run_id | text |
| generated_at | timestamptz |
| insights_json | jsonb |
| top_3_actions | jsonb |
| content_roadmap | jsonb |
| churn_risks | jsonb |
| report_markdown | text |
| model_used | text |
| tokens_used | integer |

### `analytics_insight_feedback`
| Column | Type |
|--------|------|
| id | uuid PK |
| insight_id | uuid FK |
| insight_index | integer |
| action | text ('implemented'/'ignored'/'noted') |
| note | text |

### `analytics_opportunities`
| Column | Type |
|--------|------|
| id | uuid PK |
| topic | text |
| search_count | integer |
| zero_result_rate | float |
| opportunity_score | float |
| status | text ('pending'/'in_progress'/'done'/'dismissed') |

### `security_reports`
| Column | Type |
|--------|------|
| id | uuid PK |
| run_id | text |
| generated_at | timestamptz |
| triggered_by | text ('scheduled'/'manual') |
| severity | text ('critical'/'high'/'medium'/'low'/'clean') |
| findings_json | jsonb |
| fixes_json | jsonb |
| summary | text |

### `linkedin_post_metrics`
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| post_url | text UNIQUE | idempotency key |
| post_date | date | |
| article_id | text FK → articles nullable | null if unmatched |
| impressions | integer nullable | |
| engagements | integer nullable | |
| match_method | text | activity_id / slug / date / ai / haiku / manual |
| raw_row | jsonb | original import row |
| uploaded_at | timestamptz | |
| metrics_updated_at | timestamptz | when impressions/engagements last CHANGED (XLSX upload raising a number, or manual edit) |
| impressions_period_start / _end | date nullable | migration 090 — the export range the stored impressions were counted over; NULL = before 090 |
| engagements_period_start / _end | date nullable | the same for engagements |

**Per-post numbers are range-scoped (analytics-002, migration 090).** A LinkedIn export's top-posts sheet counts each
post over the export's date range only and lists the top 50. The upload keeps, per metric, the HIGHEST value any
export reported (`mergeMetric`, `lib/linkedin/postMetrics.ts`) — a lower bound of the post's lifetime number — with its
range; a typed-in number is the post page's all-time figure (range = post date → today). The admin table marks ⚠ an
unknown range or one that misses the post's first week (`undercountReason`). `linkedin_daily_metrics` is complete.

`match_method` constraint (live, fully reconciled via migrations 038→040→042→043→045):
`('activity_id', 'slug', 'date', 'ai', 'haiku', 'manual', 'no_article', 'cleared')`
- `'ai'` — written by current matcher (post-Sonnet migration); added in migration 042
- `'haiku'` — legacy value on pre-migration rows; still accepted
- `'no_article'` — reshares/group posts with no article; added in migration 043
- `'cleared'` — admin manually unassigned an erroneous article match (article_id set to null); added in migration 045. Distinct from `'no_article'`: a cleared row still needs assignment. Excluded from the automatic rematch pass — only resolvable via the manual picker or explicit "no article".

### `linkedin_daily_metrics`
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| metric_date | date UNIQUE | |
| impressions | integer nullable | |
| engagements | integer nullable | |
| new_followers | integer nullable | |
| total_followers | integer nullable | only on LinkedIn snapshot dates |
| uploaded_at | timestamptz | |

### `digest_sent_articles` (migration 047)
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| digest_date | date | |
| article_id | text FK → articles | ON DELETE CASCADE |
| created_at | timestamptz | |
UNIQUE(digest_date, article_id). Articles included in past digests; selection excludes them (best effort: a failed
write is only logged).

### `page_view_pending_durations` (migration 084)
| Column | Type |
|--------|------|
| view_id | uuid PK |
| session_id | text |
| duration_seconds | integer (1..86400) |
| created_at | timestamptz |
Service role only (RLS on, no policies). A duration that reached `/api/analytics/track` before its view's load;
applied and deleted by `record_page_view_load()`; orphans older than a day are deleted whenever the next duration is
queued, and by the daily `purge_expired_logs()` (087).

### `search_console_daily` / `search_console_queries` / `search_console_pages` / `search_console_import_days` (migration 088)
Google Search Console, one Pacific-time day at a time, written only by `.github/workflows/scripts/search-console.js`
through `replace_search_console_day()`; read by `/api/admin/analytics/search-console` via `search_console_summary()`.
| Table | Key | Holds |
|-------|-----|-------|
| `search_console_daily` | day | the property's totals (dimensions [date]) — what the Search Console UI shows |
| `search_console_queries` | day, query | top queries Google provides ([date, query]; anonymised queries omitted) |
| `search_console_pages` | day, page_url | per page ([date, page]); `page_url` verbatim, `host` / `path` derived (path joins `page_views.path` for vetree.app hosts only) |
| `search_console_import_days` | day | `status` ok / failed / expired, `final`, counts, row-cap flags, sanitized `last_error` |
Clicks / impressions / ctr / position as Google reports them; aggregate position impression-weighted. The three data
sets aggregate differently — never sum pages or queries into site totals. Service role only (RLS on, no policies):
SELECT, INSERT, DELETE on the data tables, SELECT, INSERT, UPDATE on import_days. No personal data, no purge.

### `public_article_stats` (migration 095, perf-003)
| Column | Type |
|--------|------|
| id | smallint PK, always 1 (one row) |
| visible_count | integer — publicly visible articles (the Public Article Filter) |
| new_this_week | integer — of those, `created_at` in the last 7 days |
| refreshed_at | timestamptz |
Recomputed every 10 minutes by `refresh_public_article_stats()` (pg_cron job `refresh-public-article-stats`, as
postgres). anon SELECT (policy "Public read"), service_role SELECT; nobody else writes it. A row older than 1 h means
no refresh has succeeded in over an hour. A served snapshot over 1 h old (possibly just a stale cache entry after an idle hour, refreshed in
the background) hides "new this week" for that request and logs `[publicStats] … over 1 h old`; check
`refreshed_at` in the table before suspecting the job.

### `analytics_maintenance_log` (migration 065)
| Column | Type |
|--------|------|
| id | bigserial PK |
| action | text |
| ran_at | timestamptz |
| details | jsonb |
Service role only. Records data migrations and each `purge_expired_logs()` run.

## Database functions (service role only unless noted)
| Function | Migration | Purpose |
|----------|-----------|---------|
| `record_enrichment_failure(id, error)` | 072 | One failed enrichment attempt, locked; the 3rd hides the article (`quarantine_reason = 'enrichment_failed'`) unless already quarantined |
| `harness_acl_report()` | 074 | Read-only: every public relation × (anon, authenticated, service_role, PUBLIC) with its actual privileges (explicit empty arrays), plus informational default-privilege rows — the access-control audit's source |
| `harness_rls_report()` | 075 | Read-only: every public table's row-level security (on / forced) plus every policy on it (command, roles, USING / WITH CHECK) — catalog only, never row data; `node docs/harness/harness.mjs rls-report` prints it (infra-002) |
| `harness_schema_report()` | 080 | Read-only: the public schema's whole structure as ONE jsonb value (relations, columns, constraints, indexes, triggers, views, sequences, routines, types, schema ACL, extensions, default privileges, Supabase roles, event triggers, publications) plus independent counts and every object of an uncovered kind — catalog only, never row data or sequence values; the schema audit's source (infra-003) |
| `requeue_failed_articles()` | 072, 073 | Admin "Retry failed": re-queues failed, unpublished articles; lifts only `enrichment_failed` quarantines; never selects `ai_refused` (073) |
| `record_page_view_load(id, path, …, bot_name, traffic_class)` | 084 | One page view by its client-made id; applies a pending duration; false when the id was already recorded |
| `record_page_view_duration(id, session_id, seconds)` | 084 | Raises that view's visible seconds (monotonic); 'pending' when the load hasn't landed (held in `page_view_pending_durations`), 'ignored' for another session's view |
| `record_legacy_page_view_duration(session_id, path, seconds)` | 084 | Old tracker tabs (no view id): updates the latest duration-less load of that session + path in the last 2 h; never inserts |
| `saved_this_week(since, until, excluded, limit)` | 083 | Homepage "Articles saved this week": save counts per publicly visible article in [since, until), excluded user ids left out, ordered by count, newer article, id — article ids + counts only (feed-002) |
| `replace_search_console_day(day, final, daily, queries, pages, query_truncated, page_truncated)` | 088 | One Search Console day replaced in all three data sets + marked ok, in one locked transaction; payload dates ignored; a malformed payload raises and changes nothing |
| `search_console_summary(from, to, limit)` | 088 | Read-only: daily totals, top queries / pages (impression-weighted position), incomplete days in the window (≤ 121 days, limit ≤ 100) |
| `apply_linkedin_post_metrics(rows, period_start, period_end)` | 090 | One LinkedIn export's numbers for existing posts: per metric keeps the higher of the row's CURRENT value and the export's, with the export range; never touches article_id / match_method; returns rows whose numbers rose |
| `refresh_public_article_stats()` | 095 | Recomputes the one `public_article_stats` row (visible articles + new in 7 days) in one statement; pg_cron every 10 min; no API role may run it (perf-003) |
| `purge_expired_logs()` | 069/070/087 | 12-month retention purge (pg_cron daily 03:15 UTC); since 087 also pending durations older than a day |
| `delete_user_account(uuid)` | 070 | GDPR deletion of a user's rows across all PII tables |
| `search_articles_batch` / `search_articles_fuzzy` / `search_articles_synthesis` | 060 / 054+056 / 026+030 | Search — granted to `anon` (public search) |

## RLS Patterns
```sql
-- Public read
CREATE POLICY "Public read" ON t FOR SELECT USING (true);

-- User owns row
CREATE POLICY "User owns" ON t FOR ALL USING (auth.uid() = user_id);

-- Admin only
CREATE POLICY "Admins only" ON t FOR ALL USING (
  EXISTS (SELECT 1 FROM user_roles WHERE user_id = auth.uid() AND role = 'admin')
);

-- Analytics / tracking writes: NO public insert policy. The API route validates and filters, then inserts
-- with the service role (createAdminClient()), which bypasses RLS. A PUBLIC "WITH CHECK (true)" policy lets
-- anyone holding the public key insert directly, past the route (closed by migrations 077 and 078).
```

## Required Grants + the access-control audit (Supabase change of 2026-10-30, infra-001)
**What changes:** from 2026-10-30 Supabase stops giving NEW tables and sequences in `public` automatic grants for
`anon`, `authenticated` and `service_role` (missing grant → PostgREST `42501 permission denied`). Existing objects
keep their grants; functions are not part of the change. What counts is **when a migration runs**, not its file
number: anything applied after Oct 30 — including old files on a fresh rebuild — gets the new defaults.

**Every migration that creates or changes a public table / view / sequence:**
1. Grants exactly what each role needs — least privilege, "none" allowed. Start EVERY new table and sequence with
   `REVOKE ALL … FROM PUBLIC, anon, authenticated, service_role` so the result is identical before and after Oct 30
   (until then the old defaults would still grant broadly):
```sql
REVOKE ALL ON public.table_name FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.table_name TO anon;                       -- only if anonymous reads go through the Data API
GRANT SELECT, INSERT, UPDATE, DELETE ON public.table_name TO authenticated;  -- only what signed-in clients do directly
GRANT SELECT, INSERT, UPDATE, DELETE ON public.table_name TO service_role;   -- what server code / jobs do
-- serial / bigserial column → its sequence (identity columns don't need this):
REVOKE ALL ON SEQUENCE public.table_name_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.table_name_id_seq TO service_role;    -- + any role that inserts
```
2. Updates `supabase/access.json` in the same PR — the EXACT expected privileges per role (`anon`, `authenticated`,
   `service_role`, `PUBLIC`; `[]` = none).

**The audit** — `node docs/harness/harness.mjs acl-audit` compares production's ACTUAL privileges (the catalog, via
`public.harness_acl_report()`, migration 074 — service role only) with `supabase/access.json`, exactly: a new object
missing from the file, an object gone from the database, a different kind, or any extra / missing privilege fails
(exit 1); a report it can't fetch or that's malformed is UNVERIFIED (exit 2) — never a pass. It runs in
`docs/harness/init.sh check` (every mode; a mismatch is never "transient" or "expected WIP"), in every PR's required
`smoke` job before any Vercel work, and daily / after each deploy in `qa-smoke.yml` (Slack on failure).
`acl-selftest` runs its offline fixtures (docs/harness/test/acl/), including sentinel checks that no output ever
echoes response content. `acl-snapshot` writes the baseline from production — run once when the audit is
introduced, then never to paper over a difference: fix the grants or the file deliberately.
**The policy audit (infra-002)** — `node docs/harness/harness.mjs rls-audit` does the same for row-level security:
production's `public.harness_rls_report()` (075) vs `supabase/rls.json`, exactly — per public table RLS on / forced,
and each policy's command, roles, permissive flag and USING / WITH CHECK text as `pg_get_expr` prints it (byte for
byte; a Postgres upgrade that re-prints an expression is a diff to review, then the file is updated in a PR). Same
exit codes and the same places as acl-audit (`init.sh check`, PR `smoke`, daily `qa-smoke.yml` with Slack); `rls-selftest`
runs its fixtures (docs/harness/test/rls, test/rls-audit). **A migration that creates, changes or drops a policy,
toggles RLS, or adds / drops a table updates `rls.json` in the same PR.** `rls-snapshot` writes the baseline (once,
2026-10-11) — never to paper over a difference. Scope: public ordinary + partitioned tables — not other schemas,
views' security settings, or what a helper function called inside a policy does; a scheduled audit catches drift that
persists, not a change made and reverted between runs.
**The schema audit (infra-003)** — `node docs/harness/harness.mjs schema-audit` compares production's public schema
structure (`public.harness_schema_report()`, 080) with `supabase/schema.json`, exactly. The file is flat — one key per
fact (`relation public.x · column y · default`) — so a PR diff names every change. Same exit codes and places as the
other two audits. Output never shows database text (definitions, defaults): only names, booleans, numbers and short
sha256s. Secret-shaped text (keys, tokens, credentials in a function body…) is stored as `{"sha256": …}` and listed
under `redacted`; an audit refuses a schema.json holding it in clear. An object of a kind outside the contract (rules,
aggregates, range types, operators, statistics objects…) makes it UNVERIFIED — extend 080 + the audit first. A
different PostgreSQL major version is UNVERIFIED too (deparsed text may change): review, re-snapshot in a PR.
`schema-snapshot` after every schema-changing push (never to paper over a difference); `schema-report --out <file>`
writes the full report locally for reading — never commit it.
**Order for a new table:** migration with grants → `db push` (Roi's yes, rule 15) → update `access.json` (and
`rls.json`, `schema.json`) → PR CI audits production against them → merge. (Between push and merge the daily audit on `main` can mismatch.)
**Limits:** direct relation privileges only — not role membership / inherited privileges, column grants, RLS,
schema USAGE or grant options. A match proves neither that the app can do what it needs nor that a role is
effectively denied. **Least privilege since migration 079 (infra-002):** anon / authenticated hold only the commands
their policies allow (anon: SELECT on articles and public_article_stats (095) only — saved_articles revoked in 083, feed-002); nobody but
service_role / postgres holds TRUNCATE, TRIGGER, REFERENCES or MAINTAIN. A new policy for a role needs the matching
grant, and a new grant needs a policy — keep the two in step.
**Replay safety (infra-003, 2026-10-12)** — `docs/harness/replay.sh <new|old>` rebuilds the database from
`supabase/migrations/` on an EMPTY, pinned Supabase Postgres image (Docker, `--network none`, never production), under
the 2026-10-30 default privileges (`new`, proved by a probe table) and the old ones (`old`), and runs the acl, rls and
schema audits against the rebuilt database. It runs on every PR (job `replay`; the required `smoke` check fails unless
it passed) and daily (`qa-smoke.yml`, Slack). A self-check plants catalog changes that must each fail the compare.
How the history was made rebuildable: **000** creates pg_trgm, the fifteen dashboard-era tables (production's shape)
and the dashboard-made `count_short_unquarantined_abstracts()` — NEVER run on production (recorded there with
`supabase migration repair --status applied 000`); **081** adds service_role's missing grants (additive, a no-op on
production); **082** reconciles what production changed in the dashboard (RLS + 7 policies on 8 tables, 3
constraints, 4 dropped indexes, a dropped CHECK and NOT NULL on growth_tasks) — every statement behind a catalog
check, so nothing runs on production. The replay's environment (`docs/harness/test/replay/`): a storage stand-in
(storage is a listed gap, not compared; so is the auth schema's shape — only that `auth.users` and `auth.uid()` exist is checked) and production's project settings (GraphQL off, postgres in
`supabase_privileged_role`). **Every new migration must apply on an empty database in order and keep the replay green.**

## SQL Function Security (required)
```sql
ALTER FUNCTION public.function_name() SET search_path = public;
```

## Feed search (progressive)
Searches run as ranked batches through `search_articles_batch` (migration 060; `lib/search/progressive.ts`, next
batches via `/api/search/batch`). Only when that returns nothing does `fallbackSearch` (`lib/queries/articles.ts`) run:
title full-text (negation queries only), then ILIKE and the pg_trgm `search_articles_fuzzy` RPC (started together;
the first tier with results wins).

## Synthesis Search RPC (synthesis only — different from feed search)
Single RPC call, not the 3-tier fallback:
```ts
const { data } = await supabase.rpc('search_articles_synthesis', {
  search_query: queryNormalized,
  candidate_limit: 50,
  final_limit: 15
})
```

## Storage
- Bucket: `avatars` (private — signed URLs via /api/avatars/[userId], 1-hour TTL, service role)
- Path: `{user_id}/avatar.jpg`

## GIN Index (for labels filtering)
```sql
CREATE INDEX IF NOT EXISTS idx_articles_labels_gin ON articles USING GIN (labels);
-- Use in Supabase: .overlaps('labels', tagsArray)
```

## Filter Caching
```ts
// Journal and evidence level lists are cached 1 hour via unstable_cache
// Do NOT re-fetch these on every page navigation
import { unstable_cache } from 'next/cache'
```
