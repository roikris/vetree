# Synthesis auto-run experiment — run 2 (2026-09-29 → 2026-12-27): findings, decisions, and E1

Closed 2026-12-29 (synthesis-001). Aggregated figures only: no user, IP or query-level data.

## Verdict

**Inconclusive on value, cheap to run.** Auto-run served syntheses to a handful of real readers with no recorded server
failures. Nothing measured showed that it helped them, and the dashboard metrics could not have shown it either way.

## What was tested

- **Change under test.** Topic synthesis (an AI evidence summary with citations) started automatically on every search
  of 3+ characters. Before that, it ran only when the reader clicked a button.
- **Window and baseline.** 90 days, 2026-09-29 → 12-27. The baseline was 2026-05-21 → 06-19, with no auto-run. Run 1
  (06-20 → 09-28) is unusable: CI smoke traffic was counted as runs and the cache was broken.
- **Design.** Before/after, no control group, no success threshold written in advance beyond the dashboard's traffic
  lights (green ≥ +15% vs baseline, red < −5%).

## Results

Raw synthesis events in the window, excluding crawlers, suspected test traffic and the admin:

| event | n | signed in |
|---|---|---|
| request (attempt) | 89 | 21 |
| served (run; cache hit or new) | 72 | 12 |
| "engaged" (panel ≥ 30% in view) | 12 | 1 |
| not enough studies | 11 | 4 |
| client error | 2 | 1 |
| failed / blocked / busy timeout | 0 | 0 |

- **Feedback:** no helpful / not-relevant votes at all.
- **Cost:** 38 new Claude generations (cached topics) in 90 days. The 7-day cache absorbs repeats.
- **By month (requests / served / engaged):** October 18/11/0 · November 46/41/10 · December 24/20/2.
- **"Engaged" was mostly crawlers.** 11 of the 12 were the landing page's suggestion-chip searches, each by a signed-out
  desktop visitor with one page view and no article opened. This is the JavaScript-running crawler pattern from
  analytics-003. The one plausible human engagement was not followed by an article visit within 30 minutes.
- **Real readers exposed:** 5 signed-in readers used synthesis. About 34 plausibly human typed searches happened in 90
  days, roughly 2–3 per week. That is a planning figure, not a count.
- **Dashboard KPIs (30-day averages of daily snapshots):**

  | period | median session | registered MAU | DAU | DAU/MAU |
  |---|---|---|---|---|
  | baseline | 11 s | 9.6 | 15.3 | 3.8% |
  | run 2, month 1 | 23 s | 19.4 | 52.6 | 8.3% |
  | run 2, month 2 | 7 s | 21.6 | 72.7 | 9.0% |
  | run 2, month 3 | 7 s | 16.3 | 160.4 | 18.1% |

  None of these can be attributed to synthesis:
  - DAU rose with bot fleets (analytics-004, analytics-005, and a late-December fleet, analytics-006).
  - Registered MAU rose with daily social posting (from 2026-10-13).
  - The baseline predates QA exclusion and bot tagging.
  - The dashboard's verdict compared a single day's snapshot with the baseline average.

## Sensor and design gaps found

1. **Citations were not clickable.** The panel stripped the stored `<a>[n]</a>` links to plain `[n]`, so the only route
   to the evidence was the collapsed source list.
2. **Server events were untagged.** None of the 174 attempt / run / insufficient rows had a traffic class, search
   origin, or anonymous visitor key, so runs could not be split by human vs crawler or chip vs typed.
3. **Requests were counted per panel mount, not per search.** Signed-in readers made 21 requests from 15 typed searches.
4. **"Engaged" measured visibility, not reading.** It fired on any intersection (even below 30%) with no dwell time,
   and the crawlers that render the page triggered it.
5. **Six requests have no recorded outcome** (89 − 72 − 11). "0 failures" means none recorded, not proven reliability.
6. **No outcome was linked to a synthesis.** "Did it lead to an article visit?" could only be guessed by matching IPs.

## Reviews and discussion

Claude and Codex reviewed the findings separately, then held a discussion round. They agreed on the verdict, on every
gap above, and on three operational changes, each tied to a finding:

1. **Chip arrivals show the button instead of auto-running.** Grounds: 11 of 12 engagements were chip crawlers, while
   auto-run stays cheap for real typed searches. A reader who types a chip's text is a typed search.
2. **Instrument the funnel.** Grounds: gaps 1, 2, 3 and 6. The changes:
   - clickable citations, with a citation-click event;
   - a search id carried from the search to the request, the served synthesis and the click;
   - server events tagged like client events (traffic class, anonymous key, search id, attempt id, trigger);
   - "seen" (≥ 50% of the synthesis's top in view for 5 s, in a visible tab) replaces "engaged".
3. **Retire the traffic lights.** Grounds: the KPIs moved with bot fleets and posting. Replace them with a human-only
   funnel read from the experiment's own events.

They proposed two follow-up experiments: **E1** (in-product, below) and **E2** (a recruited-vet task test, 100 per arm,
run only if a pilot week recruits 15+ vets). **Roi chose E1 (2026-12-29).**

## E1 — auto-run vs button on typed searches

- **Hypothesis:** auto-run raises the share of typed human searches followed by a visit to one of that search's own
  result or citation articles within 30 minutes.
- **Unit and arms:** the browser. A random unit id and arm (auto-run or button, 50/50) are kept in localStorage. A
  browser keeps its arm on every search. Without storage, a browser is not enrolled and gets auto-run.
- **Enrollment:** a search is enrolled only when it starts at a typed submission (the search box, or the landing page's
  form) that leaves a one-use marker, consumed within 60 seconds by the results page. The search must have no filter
  beyond its default species and be 3–200 characters, with the synthesis feature on, auto-run not paused, and E1
  running. The marker records the address it was set on (submitting the search already on screen starts nothing) and
  the page load: a search-box marker is valid only in the same page load, a landing-form marker only for the first
  results page of the load that form started (not a reload, not back / forward). Chip links, direct URLs, reloads,
  back / forward and filter clicks never enroll. When the results page mounts it sends
  `synthesis_eligible {search_id, unit_id, arm}` (keepalive, so an immediate click away keeps it) and tags the result
  links. If the fresh flag read then says auto-run is paused (or synthesis is off), `synthesis_unenrolled` withdraws
  the enrollment and the tag is dropped.
- **Accepted gap:** a result opened before the page hydrates (well under a second after results appear) carries no
  tag and is lost. The loss is the same in both arms, since nothing differs between arms before hydration.
- **Outcome attribution:** the enrolled search's result links and synthesis citations render
  `/article/<id>?e1=<search_id>`. The article page reports `synthesis_e1_view {search_id, unit_id, arm, article_id}`
  with its own unit and removes the parameter. Views are joined to enrollments on (search_id, unit_id) within 30
  minutes, and each enrollment is counted once. A view recorded slightly before its enrollment row still counts: both
  are fire-and-forget writes, and a tagged view can only follow the search. Ordinary clicks, "open in new tab" and middle clicks all work, because
  the id is in the link itself.
- **Primary estimand:** among browsers, using each browser's first enrolled search, the share with the outcome, auto
  minus button. Reported with Wilson intervals per arm and Newcombe's interval for the difference. Secondary
  (descriptive): all enrolled searches, served, seen, citation clicks.
- **Humans only:** no crawler, not admin / test, and signed in or not a likely-automated signed-out visitor. The same
  filter applies to enrollments and outcomes.
- **Duration:** fixed 26 weeks: 2027-01-01 → 2027-07-01 inclusive (182 days, `E1_START` / `E1_END` in
  `lib/synthesis/experiment.ts`; start date Roi, 2026-12-31). Descriptive: no winner is
  declared. Below 10 browsers in either arm: counts only, and the default decision is the button, the cheaper arm. If
  the interval crosses zero at the end, keep the button.
- **Harm stop:** over the trailing 28 days, if ≥ 20 distinct requests (attempt ids) and > 25% of them ended in a failure,
  "not enough studies", a reader-visible client error or a busy timeout (even after a recorded serve), or if any daily
  cap refusal happened in 7 days (all traffic, since the budget is shared), the dashboard flags it and Roi decides.
- **Pause:** feature flag `synthesis_autorun` (migration 097), with a toggle on /admin/campaign. When it is off, absent
  or unreadable:
  - nobody gets an automatic synthesis and nobody new is enrolled;
  - the generate route serves only `click` / `explicit` triggers and answers `{paused:true}` to everything else, busy
    retries and tabs opened before the deploy included;
  - outcome collection for searches already enrolled continues.
- **Expected size:** about 2–3 plausibly human typed searches per week, so roughly 50–80 enrollments in 26 weeks. The
  result will likely be imprecise, and that is accepted.
