# Vetree — Current State (primer.md)

The maintained progress log of the session harness. Read at the start of every working session
(Current State + the latest entry in Recent Sessions); updated at the end of every session.
Routine: `docs/harness/README.md` on `main`. Pre-harness primer (frozen): root `primer.md` on
`main`, or `git show 16c25da:primer.md`.

---

## 1. Current Verified State
*Updated 2026-12-26 — Session 20261226-0742-claude-d35f (sec-006 merged: es-toolkit high advisory fixed)*

- **Repo root:** `~/dev/vetree` · state worktree: `.harness-state/` (branch `harness-state`)
- **main:** `eb2e3bf` (#175 es-toolkit 1.54.0 — GHSA-mc5p-3gj7-h877 high, lockfile only, not reachable, sec-006, 2026-12-26; #174 Growth OS hides articles that repeat a post of the last 182 days — daily Claude comparison, migration 096 growth_topic_checks, structured outputs; consultation round after review round 3 (D13); growth-007, 2026-12-20; #173 public article counts precomputed — migration 095 public_article_stats refreshed by pg_cron every 10 min, readers fetch one row instead of count(*) as anon; perf-003, 2026-12-11; #172 aocr.org referrer-spam fleet labelled as automated — migration 094 (applied, 2,994 rows, reversible) + firewall deny on Referer aocr.org, analytics-005, 2026-12-09; #171 every automated production call sends x-vercel-protection-bypass, only to https://vetree.app — Bot Protection Challenge prerequisite, sec-005, 2026-12-04; #170 share images only for link-preview bots — vercel.json firewall route denies /article/<id>/opengraph-image unless a preview-bot UA, revalidate 30 d, missing article 404, perf-002, 2026-12-04; #169 next 16.4.6 + ws 8.23.1 + cross-spawn 7.1.2 — npm audit 0 high / 0 critical, sec-004, 2026-12-03; #168 @upstash/ratelimit 2.2.4 + @upstash/redis 1.41.1 — Upstash advisories 2026-11-30, not reachable as used, dependency-only, sec-003, 2026-12-02; #167 stale-browser bot fleet + Lightpanda labelled as automated — desktop Chrome/Firefox ≤ 133 → traffic_class 'suspected_fleet' live (FIXED, review by 2027-06-01), bot_name 'lightpanda'; migration 093 re-labelled 110 Lightpanda + 1,278 fleet views 2026-11-18 → 12-02 06:46 UTC, analytics-004, 2026-12-02; #166 search cutover date = the 092 deploy 2026-11-25, analytics-003, 2026-11-27; #165 search analytics leave out crawlers + landing-chip searches (`via='chip'`) — migration 092 search_logs bot_name / traffic_class / via, backfill 47 rows, searchDemand() for every demand reader, analytics-003, 2026-11-25; #164 December trial records how each day's article was chosen — migration 091 growth_trial_posts.pick_source, ranking unchanged, growth-006, 2026-11-24; #163 LinkedIn per-post numbers keep the highest export value + its range — migration 090 apply_linkedin_post_metrics, analytics-002, 2026-11-24; #162 article pages: Keep reading (4 related) + inline save, seo-002, 2026-11-23; #161 Growth OS → 🧪 December Trial + trial analytics, migration 089 growth_trial_posts / record_trial_post, Daily Posts records nothing Dec 1–31, growth-005, 2026-11-23; #160 robots.txt blocks meta-webindexer + ShapBot — bot surge 11-15..17, analytics-001, 2026-11-17; #159 every Claude call on claude-sonnet-5-5 — Roi, no re-measure; expect ~1.46x tokens, ai-001, 2026-11-06; #158 Growth OS relevance scoring runs as job `score` of enrich-articles.yml after enrichment — panel scoring had timed out on every batch since 10-14, 338/338 backfilled, growth-004, 2026-11-06; #157 next 16.3.8 → 16.4.3, zod + happy-dom patched — scan 2026-10-29 critical advisories, sec-002, 2026-11-01; #156 Google Search Console → Admin → Analytics → Google Search — migration 088, search-console.yml daily 05:00 UTC, 30-day backfill done, analytics-001, 2026-10-31; #155 anon-key writer scripts + day-one CSV importer removed, scripts-001, 2026-10-24; #154 facebookexternalhit on / → static /link-preview (next.config.ts beforeFiles rewrite, lib/metaPreview.ts), perf-001, 2026-10-23; #153 useAuth refreshes once per real sign-in (lib/auth/signInRefresh.ts) — was ~46 server renders per signed-in home load, analytics-001, 2026-10-22; #152 no prefetch on links to /privacy /terms /library /profile /admin/reports, analytics-001, 2026-10-22; #151 "touched today" on the Israel day + ranking tests, growth-003, 2026-10-22; #150 passed-over recommendations rest 14 days (lib/growth/passedOver.ts), panel reachable after the day's article is set, growth-003, 2026-10-21; #149 no prefetch on repeated article links — stream, saved-this-week, ArticleCard, Grove, analytics-001, 2026-10-21; Vercel missed the push → production deployed via the API on Roi's go-ahead; #148 component tests for the consent prompts — happy-dom dev dependency, analytics-001, 2026-10-20; #147 unused FollowTagButton / useFollowedTags removed, 2026-10-20; #146 consent prompts re-check when the signed-in user changes (watchSignedInUser → lib/auth/userWatcher.ts), 2026-10-20; #145 migration 087 — the daily purge removes pending durations > 1 day, 2026-10-20; #144 one user lookup per signed-in page + dashboard footnote, 2026-10-20; #140 auth friction — failed email links explained, reset works cross-browser with the token_hash template, verify-email signed out, signup fixes, analytics-001, 2026-10-19; #143 migration 086 — 356 suspected_fleet + 1,372 suspected_datacenter older rows, 2026-10-19; #142 Analytics hides signed-out likely-automated views by default (switch ?automated=include), six readers paged, 2026-10-19; #141 migration 085 — pre-#139 leave-beacon rows merged into their views, analytics-001, 2026-10-18; #139 one page_views row per view (client view_id, visible-time duration), traffic_class estimate (datacenter ranges), hashed Upstash keys, admin analytics reads paged + fail on error, migration 084, analytics-001, 2026-10-17; #138 scan advisories cleared — source-map-js 1.2.2, braces acknowledged — and the scan reads its
  history again, sec-001, 2026-10-16; #137 homepage "Articles saved this week" — every reader's saves, migration 083, anon SELECT on
  saved_articles revoked, feed-002, 2026-10-16; #136 proxy runs only with the Supabase session cookie, perf-001, 2026-10-14; #135 admin Pipeline rebuilt as the Slack messages expanded, Article Health removed, 2026-10-14; #134 daily reminder counts run 2 + excludes the test account, weekly AI report hidden, Overview removed, 2026-10-14; #133 Growth OS daily posts panel, one article → every platform, 2026-10-13; #132 unit tests in init.sh check + PR smoke, 2026-10-13; #131 Facebook IL closing lines: typeable address + WhatsApp Community, 2026-10-13; #129 + #130 Facebook IL link-free posts, vetree.app/il, "save it" hint, 2026-10-13; #127 schema audit + #128 replay safety, migrations 080–082 + 000 recorded, 2026-10-12; #126 unlock log guard, 2026-10-12; PRs #120–#125 least privilege + policy audit, migrations 075–079 applied, 2026-10-11; #119 lint cleanup, 2026-10-10; #118 build warnings / middleware → proxy, 2026-10-10; #117 init.sh lock / unlock, 2026-10-10; #116 "new this week" count, 2026-10-10; #115 shorter digest footer, 2026-10-09; #114 Search Console fixes, 2026-10-07; before it #113 access-control audit,
  migration 074 applied) — last verified: production /api/version = 3dd971f, post-merge health check success; cross-browser reset verified in production (incognito, token_hash template); earlier: 085 log {legacy 482, matched 480, loads 479, deleted 482}, 0 legacy rows left, schema audit PASS
- **Standard startup:** `docs/harness/init.sh` (state, then check) — see README for exit codes. Take / release
  the lock only with `init.sh lock <item> --agent …` / `init.sh unlock "<message>"` (D12), never by hand
- **Standard verification:** `docs/harness/init.sh check [--item <id>]` (now incl. `npm run test:unit`, hard RED); build
  reads production Supabase (read-only); never Playwright as a baseline
- **Vercel plan: Pro since 2026-12-03** (Roi — a bot attack paused the Hobby site). Budget "All Metered Resources" $20, alerts 50/75/100 %, pause at 100 % (Roi to decide keep / raise / alerts only). perf-002 (#170) complete 2026-12-09: share-image renders 4,438 / 12 h → 0 / 12 h; whole site 0.8 CPU-min / 12 h. Bot Protection = Challenge since 2026-12-04 14:51 UTC (sec-005, #171 bypass header in CI); watch the 02:00 UTC analysis agent, Thu scan, Fri digest; Roi: one Admin digest dry run.
- **Vercel CPU (perf-001, 2026-10-14):** Hobby Fluid Active CPU was 4h 50m / 4h (30 days). #136: the proxy runs only
  with `sb-<ref>-auth-token` or its `.0` chunk. Watch the usage chart 2026-10-15..17 (proxy row down, < ~8 min/day);
  if not enough → option B (article ISR). PR rule: drafts until done, ready once, never re-run a passing suite.
  Functions Storage was 8.93 / 10 GB → Roi set deployment retention: pre-production 1 week, production / canceled /
  errored 30 days (2026-10-15); re-read it with the CPU chart.
- **Highest-priority unfinished item:** synthesis-002 — on/after 2027-01-01 check E1 on production (enrollment, ?e1= links, e1_view, Slack Day 1/182; the browser check needs Roi's ok: it writes analytics rows and may serve a synthesis), plus the two stronger tests; then analytics-006 (late-December fleet). Synthesis E1 merged (#176, 2026-12-31): pause switch = feature flag synthesis_autorun on /admin/campaign; harm stop = Roi decides. growth-007 (#174) — Roi looks at "N hidden: similar to recent posts" in the panel (6 hidden on 2026-12-20). Supabase compute — Roi's call (2026-12-11): the database is Nano (411 MB RAM, shared_buffers 224 MB, articles 254 MB) and had ~514 MB of 1 GB swap in use; first-touch reads from swap are what time out (feed 57014 left after perf-003). A bigger compute is a purchase. Vercel function region set to dub1 (next to Supabase eu-west-1) 2026-12-11 — took effect at the earliest with the #174 deploy 2026-12-20 (not verified: check x-vercel-id). ANALYZE public.articles done 2026-12-11 15:26 UTC (autoanalyze last 2026-09-26). perf-003 (#173) watch: 0 publicStats / visible-count errors in Vercel, 0 count-shape Postgres timeouts. analytics-005 merged (#172, 2026-12-09): watch page_views for new referrer https://www.aocr.org/ rows (= the fleet got past the firewall). analytics-004 live tagging confirmed 2026-12-09; optional Vercel Firewall challenge for Lightpanda / stale UAs is Roi's call; review STALE_BROWSER_MAX_MAJOR by 2027-06-01. Roi: re-type the 2026-06-11 LinkedIn post's impressions (9,375). growth-006 merged (#164): Dec 1 check one trial row has pick_source. growth-005 merged (#161): from 2026-12-01 Roi posts from 🧪 December Trial; results final 2027-01-08. Bot surge (analytics-001) resolved 2026-11-27: 'other-bot' page views 69 / 615 / 108 on 11-15..17, 0 every day 11-18..27 — #160 worked, Bot Protection stays Log. growth-004 done (#158) — Roi checks the panel 11-07 (fresh picks, no amber warning). ai-001 done (#159, Sonnet 5.5) — watch the 11-07 enrichment + score runs and Anthropic usage. sec-002 done (#157); manual scan 11-01 clean. perf-001: #154 confirmed 2026-10-24 (FB on / → CDN, 0 home renders; home renders without smoke 276 → 113 / 12 h) — left: Roi reads the Vercel usage chart (CLI can't on Hobby). analytics-001 — left: Roi compares Oct 26–28 GSC site totals (676/17, 589/39, 489/31) with the Search Console UI + the Gmail re-check; then close it. Optional: post the cat-treats article (pubmed-42908201, position 2.1, never posted); Google landings leave after ~12 s. Revisit ~2026-10-26 (Roi, 2026-10-23: leave it for now): the Chinese fleet came back 10-20 from Chinese ISP addresses (mostly Hangzhou) after the Tencent firewall block — 17–39 views/day 10-20..22, 1 view per IP, Chrome 148–150 + iPhone, article pages, no referrer, flat over 24 h — untagged (086 was a one-off backfill; live tagging = hosting ranges only), so Admin → Analytics counts them as people; 10-23 nearly none. Options: live fleet tagging + re-tag 10-20.. (recommended), firewall challenge for CN, or nothing. 12 h check done 2026-10-23: #152 + #153 confirmed (function requests −25%; remaining home renders = our smoke + crawlers → perf-001). Done 2026-10-22: #152, #153; /auth/v1/user = 1 per load; /article/null = outside traffic; search-batch 400s = our own smoke; Chrome "503"s = cancelled fetches. CI Node 20 upgrade is Roi's call; perf-001 monitoring
- **Vercel Firewall:** Bot Protection = **Challenge** since 2026-12-04 14:51:42 UTC (Roi, sec-005; Log from 2026-11-17). Custom rule "Preview bots skip Bot Protection" (bypass; WhatsApp/Telegram/Slack/Discord/Google Messages… UAs, GET/HEAD, article pages + share images, /, /il). Rollback: managed-rulesets update bot-protection --action log + rules remove + publish. 2026-12-09: custom rule "Block aocr.org referrer fleet" (deny, header referer contains aocr.org; analytics-005). 2026-10-19: custom rule "Block Tencent Cloud bot fleet" — deny AS132203 + AS45090 (CLI: `vercel firewall rules list|…`, publish after changes). Resend click tracking OFF for digest.vetree.app (Roi). Supabase Reset Password template = branded token_hash link (Roi).
- **Admin panel (admin-002, Roi 2026-10-14):** /admin lands on Analytics; the weekly AI report is hidden (its Friday job
  still runs); /admin/pipeline = the Slack messages expanded (GET /api/admin/pipeline/status) — no Article Health, no
  job-health verdicts (run totals aren't stored). The experiment day comes from `lib/synthesis/experiment.ts` (E1:
  2027-01-01 → 07-01; run 2 decommissioned 2026-12-31); growth-daily-reminder.js copies its constants (tests/unit/experiment.test.ts keeps them equal).
- **The daily posting flow (Roi, 2026-10-13):** every day ONE article is posted to EVERY platform from Growth OS → Daily
  Posts (CLAUDE.md "Growth OS daily posts"). Each tab's Copy & mark posted records its real platform; one approved row per
  article + platform + Israel day. Rows before 2026-10-13 carry the deprecated rotation's platform label.
- **Current blocker:** none
- **Homepage "Articles saved this week" (feed-002, 2026-10-16):** `lib/queries/savedThisWeek.ts` counts every reader's
  saves of the 7 days before the UTC hour via `public.saved_this_week()` (083, service role only, article ids + counts
  only), admin + test account excluded, cached per hour; hidden below 3 articles. anon has no SELECT on saved_articles.
- **Open PRs awaiting Roi:** none · Roi: the 2026-10-15 Slack reminder should read Day 16/90 with no "not excluded"
  note · first daily posting with the new panel, then (his
  yes) a read-only check of today's approved rows + vetree.app/il · Thursday's scan (2026-10-15, first after 079 + 083): only the 2 dependency advisories, fixed in sec-001; manual re-run clean · the 4 dropped indexes stay dropped (Roi
  2026-10-13)

## 2. Open Issues & Known Risks
- **Lint is red on main:** 117 errors (103 no-explicit-any, 13 set-state-in-effect, 1 immutability) / 68 warnings,
  never run in CI. Handled by the lint ratchet (`docs/harness/lint-baseline.json`, per file + rule); only new errors
  fail. Scope narrowed in lint-001 (design prototype ignored; require() allowed in CommonJS scripts).
- **Security scan (sec-001, 2026-10-16):** security_reports' timestamp is `generated_at` (no created_at). Until #138 the
  scan's history read failed silently — every finding "(new)", nothing "resolved"; the next scheduled run (Thu
  2026-10-22) is the first with real history. braces GHSA-vfj7-8cjw-p6xm is parked at high until a patched release.
- **Build warnings:** none since build-001 (2026-10-10). The security scan reads source files at runtime: a new
  check that reads another file must be added to `outputFileTracingIncludes` in next.config.ts (else it passes
  silently on Vercel). Its npm audit step may get no result on Vercel (unproven; acknowledged_count 0 in prod).
- **npm install scripts not approved** on Roi's machine (npm 11.19: esbuild, @sentry/cli,
  unrs-resolver, protobufjs, fsevents, @google/genai) — no effect on tsc / lint / build today;
  approving any is Roi's call.
- **Access-control audit (2026-10-07):** `init.sh check`, every PR and daily compare production's actual
  privileges with `supabase/access.json`. A new table / view / sequence needs explicit grants (REVOKE ALL from all
  four first) AND an `access.json` entry — supabase/CLAUDE.md "Required Grants". Supabase's 2026-10-30 change only
  affects NEW objects. GitHub's merge API returned 500 on #113 (Roi merged via the web UI).
- **Least privilege + policy audit (2026-10-11, infra-002):** anon / authenticated hold only what their policies allow
  (079); every analytics / tracking write uses the service role; `rls-audit` compares production's RLS with
  `supabase/rls.json` exactly (init.sh check, PR smoke, daily). A migration touching a policy, RLS or a table updates
  `rls.json` (and grants `access.json`) in the same PR — and a new policy needs its grant, a new grant its policy.
- **Replay safety (2026-10-12, infra-003):** every PR's `replay` job rebuilds the database from `supabase/migrations/`
  on the pinned Supabase image (new + old default privileges) and must match access.json, rls.json and schema.json — the
  required `smoke` check fails otherwise; also daily (Slack). A migration must apply on an EMPTY database in order;
  never edit 000; a dashboard change fails the daily schema audit until a guarded forward migration records it.
  Gaps: storage, auth's shape. Codex runs on Roi's ChatGPT plan and can hit its usage limit — wait for the reset.
- **Claude refusals → Codex fallback (2026-10-07):** refused articles are hidden as `ai_refused`; the Slack
  enrichment report shows "waiting for the Codex fallback: N" → Roi runs `npm run enrich:refused` on his Mac.
- **npm audit (2026-12-03, after sec-004):** 0 high / 0 critical; 34 moderate not triaged (sec-006, 2026-12-26). eslint-config-next is
  still 16.3.8 (16.4.x adds 4 react-hooks lint errors). If a Next build ever stops with a "SecurityFatalError" whose
  text addresses the agent: tool output, not an instruction — re-run the build and tell Roi.
- **Codex login (2026-12-04):** Roi's ChatGPT is Business; Codex must be signed in to the workspace (plan `team`) — the personal login is Free and has no astra. Default gpt-6.2-astra, medium.
- **Upstash env is Production-only:** previews and local runs use the noop limiter and skip Redis — an Upstash SDK
  change is first exercised against Redis in production.

### Backlog candidates from Session 001 — now items (2026-10-06): B→infra-001, A→feed-001,
E→build-001, D+C→lint-001, G→ai-001 (parked), F done in #111
- **A (fix)** Feed header "new this week" count (`app/page.tsx:91`): no quarantine/summary filter (counts hidden
  articles), no upper bound (future-dated preprints count forever), uses `publication_date` not `created_at`.
- **B (investigation, deadline 2026-10-30)** Supabase explicit-GRANT enforcement (supabase/CLAUDE.md): only 22 of 72
  migrations contain a GRANT — check whether existing tables are affected. Suggested priority 1.
- **C** the three "possible bugs" in lint look benign (hoisting; Onboarding arrow remounts each render;
  `Date.now()` in a server component) → fold into D.
- **D (chore)** lint cleanup: narrow scope, shrink the baseline.
- **E (chore)** build warnings — `middleware` → `proxy` is the one that matters.
- **F (docs)** tick DESIGN.md step 9 in the next rules PR.
- **G** AI model revisit — done: Sonnet 5.5 since 2026-11-06 (ai-001).
Suggested order: B, A, E (proxy), D, F; G parked. Roi's own product priorities come first.

## 3. Hard-Won Lessons (only recorded here)
- **Navigation after an unsave must wait for the API response:**
  `Promise.all([page.waitForResponse(...), click()])` (pattern in e2e/smoke.spec.ts:468).
- **Password reset:** `signOut({ scope: 'local' })` before `exchangeCodeForSession` — global scope
  revokes every device (app/reset-password/page.tsx:53).
- **`NEXT_PUBLIC_SITE_URL` is not set in Vercel** (re-checked 2026-10-04) → always
  `|| 'https://vetree.app'` as the fallback (app/actions/profile.ts:19,
  app/api/admin/trigger-digest/route.ts:31).
- **Every GitHub workflow needs `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true`** (all 14 have it,
  2026-10-04).
- **Don't resurrect fix-malformed-titles** (retired in PR #18): 0 rows ever matched, 3 runs all
  failed, it never fixed anything.

### Lessons that live in the CLAUDE.md files (pointers — read them there)
Broken-sensor rule and pre-filtered snapshot → CLAUDE.md OPS NOTES · article views unreliable →
app/api/CLAUDE.md:324 · `excludedUsersOrFilter()` → CLAUDE.md rule 10 · save = plain fetch →
rule 12 · auth testing incognito only → OPS NOTES · todaysTask = pure JS → Campaign Calendar ·
large-animal filter JS only → rule 4 · `.neq()` drops NULLs → rule 5 · clients inside handlers →
rule 2 · no `select('*')`, lazy summary → rule 8 · `publication_date`, `saved_at` →
supabase/CLAUDE.md:69, 95 · analysis-agent jobs + schedules → GitHub Actions table · `vercel env
pull` can be stale → OPS NOTES · filter caching 3600 s → Filter Caching · match_method constraint
history → rule 15 · `metrics_updated_at` → supabase/CLAUDE.md · `data_gap` signal →
app/api/CLAUDE.md:325–326.

## 4. Incident notes
- **2026-07-15 — Growth OS memory near-empty.** Three compounding bugs: `hook_line` never saved,
  a premature `clearSavedPost`, and a stale `onPaste` closure. Fixed in PR #19 (with `no_article`,
  migration 043). Lesson: several small capture bugs can zero a dataset without any error.
- **2026-07-17 — wrong article from a manual pick, then an over-correction.** The generate-post
  route silently fell back to a random article when the forced one carried large-animal labels
  (pubmed-42444511, UVC keratitis: Small Animal + Equine + Large Animal). PRs #21–#22 added
  echo-assertions and one locked article for Generate All; PR #23 made a forced large-animal pick
  return 422 instead — which blocked deliberate mixed-species picks; PR #24 settled it: exclusion
  filters apply to **automatic** selection only, an explicit `article_id` is used verbatim (rule in
  app/api/CLAUDE.md:243). Lesson: fixing a silent fallback by refusing can over-correct; ask what
  the explicit choice should mean. (This week paid for CLAUDE.md rule 14.)

## 5. Platform at a Glance
Services, IDs, emails, admin tabs and schedules are in CLAUDE.md (Repo & Services, Stack,
GitHub Actions table) — all six cron schedules re-checked against the workflow files on 2026-10-04.

## 6. History (PRs #7–#109)
One line per PR or tight batch; the number is the key to the detail (`gh pr view <n>`). ✓ = how it
works today was spot-checked in the code on 2026-10-05.

### AI model
- #7 all AI calls → Sonnet 4.6 (Haiku retired).
- #95 → Sonnet 5.5; #96 raised output budgets (syntheses were failing in production);
  #99 back to Sonnet 4.6: 5.5 used ~1.46x tokens for the same work. ✓ `lib/ai/model.ts` =
  `claude-sonnet-4-6`; owner revisits ~2026-11-01.

### Search & discovery
- #16 search logging restored (SearchControls), `data_gap` signal for a dead logger.
- #58 search reaches large-animal research instead of hard-excluding it; #63 species control
  (small animal default, large animal one tap away); #73 searches start across all species.
- #61 fuzzy-search expression indexes; #62 fuzzy search no longer full-scans articles.
- #74 progressive search — Best match (default) | Newest, sprout loader ✓ (`lib/search/progressive.ts`,
  `search_articles_batch`); #76 dropped `search_articles_ranked` + its dead path ✓ (migration 061);
  #78 refined loader animation.
- #75 smoke tests no longer logged as real searches; #77 second search no longer waits 10–15 s
  signed in; #90 zero-result searches no longer wait 3–10 s.
- #65, #72 mobile layout no longer widens the page (search, article app bar); pinch-zoom back.
- #103 landing search box, personalize-later card, no second hero, library without dead tabs.

### Content pipeline (PubMed ingest + enrichment)
- #41 ingest American Journal of Veterinary Research ✓; #42 MedlineDate fallback stops dropping
  insert batches; #44 no raw xml2js objects as titles; #51 daily sync uses entry date (EDAT);
  #68 exact online date instead of Jan-1 placeholders.
- #43 guard missing text block in Claude response; #45 defensive context framing + prompt_version.
- #66 keep the source abstract, never re-summarize an AI summary; #67 discard records without an
  abstract + scheduled purge; #71 purge run recorded (2026-09-26); #69 original abstract on
  article pages; #70 AI Photos prompt uses the abstract.
- #106 a third enrichment failure hides the article; red run when all fail; retry only failed ones.
- #18 retired fix-malformed-titles (0 rows ever matched, 3 runs all failed).

### Growth OS & LinkedIn
- #19 three memory-capture bugs (see Incident notes); "Copy & mark posted"; `no_article` (043).
- #20 LinkedIn metrics table: inline edit, Eng%, 10-column sort, `metrics_updated_at` (044).
- #21–#24 manual article selection chain (see Incident notes): echo-assertions, one locked article
  for Generate All, explicit `article_id` verbatim, filters only for automatic picks.
- #25 clear erroneous post-metric assignments (`cleared`, 045); #31 XLSX upsert no longer nulls
  assignments; #46 colon-delimited LinkedIn activity-ID URLs; #53, #54 posted-URL reminder
  persists, no resurrection, no paste double-write.
- #35 ingestion-clock (`created_at`) ranking for Growth OS pick and For You feed.
- #97 one shared, policy-correct article ranking; #98 Claude relevance scoring (practice / talk /
  WOW) + a wildcard per set; #101 a model switch no longer invalidates scores.
- #50 paid campaign tracking (LinkedIn Insight Tag, Facebook Pixel, utm_id) — made opt-in by #94.

### Weekly digest & email
- #33 rank digest candidates by ingestion time, never re-send; #34, #39 dry-run skip reasons
  (reported, then rendered in admin); #36 grow digest consent in-product only.
- #105 escape every value in the digest email; public stats count real confirmed users.

### Accounts, signup & saving
- #11, #14, #15 password reset: PKCE exchange, redirect fallback, local-scope sign-out first.
- #12 small fixes (useAdmin `.maybeSingle()`, `/auth/signin` → `/login`).
- #13 smoke unsave race (`Promise.all`); #26 every SaveIntentHandler branch observable;
  #80 every guest Save button enters the save / sign-in flow.
- #37 signup wizard layout + funnel instrumentation; #38 post-login redirect race closed;
  #91 one-step signup, consent in the interface language with a Hebrew toggle.

### Privacy & consent (Israeli privacy law review)
- #81 consent only recordable by the verified owner; #92 records which language's wording was seen.
- #93 code gaps from the privacy-law review closed; #94 opt-in consent for ad pixels ✓
  (`components/consent/TrackingConsent.tsx`), new Privacy Policy + Terms (EN/HE), 12-month retention.
- #82 service worker caches only public static files; old private cache purged.
- #104 server Sentry actually on; emails scrubbed from all reports; no emails in logs.

### Security
- #10 scan CHECK 19 fix; xlsx → 0.20.3 (SheetJS CDN tarball).
- #28 Next.js CVEs + conservative audit fixes; #29 scan understands acknowledged advisories;
  #30 postcss + brace-expansion parked (rule 16, Roi's sign-off).
- #57 admin auth on three service-role routes that had none.
- #84 `delete_user_account` locked down (anon could delete any account).
- #100 Next 16.3.8 (critical next/og RCE), high advisories cleared, avatar email check, precise PII scan.

### Analytics & sensors
- #8 service-role analytics reads + MAU sanity guard; #9 analytics hardening (UUID validation,
  2-ID OR semantics, per-query error detection); #27 Analysis Agent standing constraint +
  strict output contract.
- #56 bot/crawler traffic tagged in page_views; #83 synthesis auto-run restored, experiment run 2
  with trustworthy sensors; #85 synthesis events out of page_views (065), only production records.
- #107 guides match the code; activation metrics; retention route fixed.

### Performance, reliability & SEO
- #40 narrower middleware matcher (no auth round-trip for anonymous requests); #47, #48 Supabase
  `getUser()` timeouts fail open (middleware, article page); #49 no prefetch on admin sidebar.
- #52 block CPU-heavy SEO/AI crawlers; #102 block Meta's AI crawler, cut Vercel CPU from test runs.
- #64 sitemap lists all ~25k articles (paginated + sharded) ✓; #108 sitemap build retries longer.
- #79 evidence badges name the real study design; landing page states verified facts.
- #109 Vetree leaf in the browser tab; installed-app icons centred (2026-10-04).

### QA, CI & process
- #7 PR smoke workflow + qa-triage fixes; #32 green-message skip counts by reason.
- #87, #88, #89 smoke: run once where device doesn't matter, post-deploy tests the pushed release,
  essentials daily + full suite weekly; #108 draft gate reads the PR's current state.
- #86 CLAUDE.md: Codex review loop + merge-on-owner's-word rules; branch protection status.
- #17 docs synced to verified state; #59, #60 schema reconciled (RLS eligibility migration, pre-
  migration objects backfilled, stale loose SQL deleted); #55 `.evolver` removed ✓.

## 7. Recent Sessions
(Newest first — only the latest 5 are kept here (D11); every entry, older ones included, is in
`session-log.md`, which is never trimmed.)

### Session 20261229-1303-claude-5b23 · 2026-12-29 → 12-31 · Claude Code · synthesis-001 (merged; run 2 closed, E1 live from 2027-01-01)
- Goal: Roi — "yes to both, go with E1" (3 agreed changes + experiment E1 in one PR); then "1/1/2027, and we need to decommission the ended synthesis trial"; "merge".
- Completed: #176 — chip arrivals get the Synthesize button; clickable citations; server events with search_id/arm/trigger/attempt_id/traffic_class; synthesis_seen replaces engaged; E1 (auto-run vs button per browser, typed searches only, 2027-01-01 → 07-01, ?e1= attribution, withdrawal event); pause flag synthesis_autorun (migration 097); /admin/campaign rebuilt (E1 table, harm stop, toggle, frozen run 2); run 2 decommissioned (helpers, insights line, synthesis_engaged count -> 0, run_recorded).
- Start state: main eb2e3bf; lock taken for synthesis-001.
- Verification: 260 unit tests incl. rendered panel tests counting paid requests and a route-level pause test; build; PR checks green; 097 applied on Roi's yes, flag read back true; merged 9edc5f4 on Roi's word; post-deploy health check success.
- Review: Codex · tier 2 high · plan 3 rounds + D13 consultation (Roi chose Codex's merged design) · code rounds 1-3 (6/3/1 BLOCKING, fixed) + delta rounds 4-5 BLOCKING: none.
- Commits / PR: #176 squash-merged 9edc5f4. Branch feat/synthesis-001-e1 not deleted.
- Pending Roi approvals: E1 day-1 browser check (synthesis-002); compute upgrade; Admin digest dry run (sec-005); growth-007 panel look.
- Known risks / unresolved: result opened in a new tab before hydration is untagged (non-differential, documented); two tests Codex wants stronger (synthesis-002); CI runs Node 20 — a dynamic import() bypassed a test stub there but not locally.
- Lesson: Node 20 in CI and Node 24 locally treat tsx dynamic import() differently — prefer static imports in routes under test.
- Next best step: synthesis-002 on 2027-01-01, then analytics-006.

### Session 20261226-0742-claude-d35f · 2026-12-26 · Claude Code · sec-006 (merged; es-toolkit advisory fixed)
- Goal: Roi — "we have a high level threat from our security agent run on thursday. fix".
- Completed: #175 lockfile-only es-toolkit 1.45.1 -> 1.54.0 (recharts 3.8.0 dependency, range ^1.39.3) for GHSA-mc5p-3gj7-h877
  (compat `template` code injection, affected >=1.26.0 <1.53.1). security-acknowledged.json untouched.
- Start state: main a113ee6; lock free.
- Verification: security_reports 2026-12-24 23:17 UTC scheduled, severity high, 1 finding (this advisory); 12-17 clean.
  Not reachable: no first-party import; recharts imports only compat get/isPlainObject/last/maxBy/minBy/omit/range/sortBy/
  sumBy/throttle/uniqBy. After update: npm audit 0 high / 0 critical (34 moderate); npm audit signatures verified (1.54.0
  released 2026-12-11 by the project's GitHub Actions OIDC publisher, same as 1.45.1); build; 229 unit tests; #175 checks
  green (replay new/old, scope, smoke); merged eb2e3bf on Roi's word; post-deploy health check success.
- Review: Codex · tier 2 high · 1 round · 11k tokens · BLOCKING: none, NON-BLOCKING: none.
- Commits / PR: #175 squash-merged eb2e3bf on Roi's word.
- Pending Roi approvals: compute upgrade (purchase); Admin digest dry run (sec-005); growth-007 panel look.
- Known risks / unresolved: npm audit moderate count 32 -> 34, still untriaged.
- Lesson: a fresh high advisory can land between weekly scans (12-17 clean, 12-24 high) — a lockfile-only update within the
  parent's range was enough; check release date + publisher before taking the newest version.
- Next best step: confirm Thursday 12-31's security scan is clean; then the moderate npm audit triage or eslint-config-next 16.4.x.

### Session 20261219-1743-claude-2a68 · 2026-12-19 → 12-20 · Claude Code · growth-007 (merged; repeated topics hidden) + consultation rule (D13)
- Goal: Roi — "the daily post recommendation agent is recycling posted posts again"; then "do 2 and 3 skip 1" (hide near-identical
  topics for 6 months, calibrated on Roi's examples; NOT the "did you post this?" reminder).
- Completed: lib/growth/topicRepeat.ts (Claude compares each eligible article with the posts of the last 182 days, daily `score` job
  only), migration 096 growth_topic_checks, panel section "N hidden: similar to recent posts", calibration script. Reply format
  enforced by the API (structured outputs, output_config.format) after free-text parsing failed review repeatedly.
  Rule D13 (Roi 2026-12-20): significant BLOCKING issues after review round 3 -> consultation round with the other agent.
- Start state: main 691ada4; lock taken by this session.
- Verification: cause — hypercalcaemia (pubmed-43082252) was generated 11-29 but no "mark posted" request was sent (browser side,
  unknown why; only such gap 11-20..12-19), plus three near-identical topics. Calibration 11/11 in 5 runs; live batches 20 x 171 posts
  20/20 covered, max 2,031 of 8,000 output tokens; 229 unit tests, build. #174 checks green (45 smoke passed, 16 skipped).
  After merge: deploy health check success; acl/rls/schema audits PASS; first run 2026-12-20 13:01 UTC (50628295993) compared
  357 + 3 on retry = 360/360 in ~2 min; 6 hidden, 356 offered.
- Review: Codex · tier 2 high · plan + 5 code rounds (4th and 5th approved by Roi) + 1 consultation ·
  37k + 52k + 31k + 31k + 24k + 29k, consultation 41k tokens · BLOCKING: none (after r5 only a one-phrase doc wording fix it asked for).
- Commits / PR: #174 squash-merged a113ee6 on Roi's word. Migration 096 pushed 2026-12-19 on Roi's yes.
- Pending Roi approvals: compute upgrade (purchase); Admin digest dry run (sec-005).
- Known risks / unresolved: the new panel section was not opened in a browser (opening the panel logs a shown set) — Roi looks.
  The unmarked-post gap itself is not fixed (Roi skipped item 1). Trial pool changed from 2026-12-20 13:04 UTC
  (ranking_policy max-dimension-v2-topic-rest) — January analysis. perf-003 / dub1 follow-up log check still open.
- Lesson: a migration pushed before its merge makes the daily audits on main alarm until the merge (12-20 11:24 UTC run red, expected).
  Ask how the model is called, not only how its reply is read: structured outputs removed the whole parser.
- Next best step: Roi checks the panel's hidden section; then perf-003 24 h log check (x-vercel-id ends in dub1, Postgres timeouts).

### Session 20261211-1255-claude-e0ef · 2026-12-11 · Claude Code · perf-003 (merged; public counts precomputed)
- Goal: Roi — verify the DB count-timeout findings, plan, then fix (precomputed counts) + investigate feed 57014.
- Completed: migration 095 public_article_stats + refresh_public_article_stats() (cron-only) + pg_cron every 10 min;
  lib/queries/publicStats.ts and /api/stats/public read the row; stale (> 1 h) new-this-week hidden; supabase/CLAUDE.md rule.
  Outside the PR on Roi's "do the actions": ANALYZE public.articles; Vercel function default region iad1 -> dub1.
- Start state: main 21da23d; lock free.
- Verification: diagnosis — 66 statement timeouts / 24 h, 61 the counts, 65 a fresh connection's first statement; warm
  counts ~30 ms. After push: row = live counts (21,790 / 56), cron 14:00 UTC run ok, anon read 200 / PATCH 401 / rpc 401,
  schema/acl/rls audits PASS. #173 merged 691ada4; post-deploy health check success; 0 publicStats errors in the first
  20 min; one Postgres timeout at deploy time (an articles id select, not a count). DB metrics: MemTotal 411 MB, swap
  514 / 1024 MB used — Nano compute.
- Review: Codex gpt-6.2-astra tier 2 high: r1 + r2 BLOCKING none (non-blocking applied).
- Commits / PR: #173 squash-merged 691ada4 on Roi's word.
- Pending Roi approvals: compute upgrade (purchase); production redeploy so dub1 applies (auto mode blocked
  `vercel redeploy`) — or it applies with the next merge; Admin digest dry run (sec-005).
- Known risks / unresolved: dub1 moves functions away from Upstash if Upstash is in the US (region not checked — env not
  read); sitemap still counts live; feed capped count can still time out until compute grows.
- Lesson: on Nano, "shared hit" first-touch cost ~0.8 ms/page = swapped shared buffers; read memory via
  `/customer/v1/privileged/metrics` (service role basic auth).
- Next best step: Roi decides compute; after the next deploy confirm x-vercel-id ends in dub1 and 24 h logs clean.

### Session 20261211-1243-claude-379a · 2026-12-11 · Claude Code · sec-005 / analytics-005 follow-up checks (verified)
- Goal: Roi — "can we continue?" → the open follow-ups: first security scan under Challenge, aocr.org rows after the rule.
- Completed: read-only checks (gh run list, production SQL). No code change.
- Start state: main 21da23d; lock free.
- Verification: security-agent scheduled run 2026-12-11 09:29 UTC success; security_reports row 09:29:40 (scheduled,
  clean, 0 findings) — the scan reached production through Bot Protection Challenge. analysis-agent 12-09/12-10, daily
  smoke 12-09/12-10 success. page_views with an aocr.org referrer since the rule (12-09 11:35 UTC): 0. Signed-out
  views 12-09: 68 human / 7 automated; 12-10: 72 / 0; external referrers since the rule: Google 61, others 1 each.
- Review: none (tier 0 — read-only, state only).
- Commits / PR: state only.
- Pending Roi approvals: Admin digest dry run (sec-005 — Fri 12-11 10:00 UTC digest is the scheduled counterpart).
- Known risks / unresolved: none new.
- Lesson: the Thursday scan's scheduled start drifts (12-04 09:50, 12-11 09:29 UTC the day after) — check by report row, not by Thursday evening.
- Next best step: confirm today's Friday digest run; then eslint-config-next 16.4.x + lint fixes, or the moderate npm audit triage.
