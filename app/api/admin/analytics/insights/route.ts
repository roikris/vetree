export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300 // 3 sequential AI calls: Sonnet insights + Sonnet critique + Sonnet report

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import Anthropic from '@anthropic-ai/sdk'
import { excludedUsersOrFilter } from '@/lib/analytics-excluded-ids'
import { searchDemand, SEARCH_CUTOVER_NOTE } from '@/lib/analytics/searchFilters'
import { scrubIdentifiers } from '@/lib/analytics/scrubIdentifiers'
import { CLAUDE_MODEL, NO_UPFRONT_THINKING, responseText } from '@/lib/ai/model'
import { E1_START, E1_END, E1_TOTAL_DAYS, e1DayNumber, e1Phase } from '@/lib/synthesis/experiment'

export async function POST(request: NextRequest) {
  try {
    console.log('[insights] Starting analysis generation...')

    // Verify authorization - allow both Bearer token (for cron) and admin user (for UI)
    const authHeader = request.headers.get('Authorization')
    const token = authHeader?.replace('Bearer ', '')

    let isAuthorized = false

    // Check Bearer token first (for cron job)
    if (token === process.env.DIGEST_SECRET) {
      isAuthorized = true
      console.log('[insights] Authorized via Bearer token')
    } else {
      // Check admin user (for UI)
      try {
        const { createClient: createServerClient } = await import('@/lib/supabase/server')
        const userSupabase = await createServerClient()
        const { data: { user } } = await userSupabase.auth.getUser()

        if (user) {
          const { data: roleData } = await userSupabase
            .from('user_roles')
            .select('role')
            .eq('user_id', user.id)
            .single()

          if (roleData?.role === 'admin') {
            isAuthorized = true
            console.log('[insights] Authorized via admin user')
          }
        }
      } catch (authError) {
        console.error('[insights] Auth check error:', authError)
      }
    }

    if (!isAuthorized) {
      console.log('[insights] Authorization failed')
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    console.log('[insights] Initializing Supabase and Anthropic clients...')
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )

    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

    // Load top signals (sorted by severity)
    console.log('[insights] Loading signals...')
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
    const { data: rawSignals, error: signalsError } = await supabase
      .from('analytics_signals')
      .select('*')
      .gte('date', sevenDaysAgo)
      .order('severity', { ascending: false })
      .limit(15)

    if (signalsError) {
      console.error('[insights] Signals fetch failed:', signalsError)
      throw new Error(`Signals fetch failed: ${signalsError.message}`)
    }
    // Everything below goes into Anthropic prompts and on to Slack: never account identifiers,
    // whatever older rows contain (lib/analytics/scrubIdentifiers)
    const signals = scrubIdentifiers(rawSignals)
    console.log('[insights] Signals loaded:', signals?.length || 0)

    // Load latest snapshot
    console.log('[insights] Loading snapshot...')
    const { data: snapshot, error: snapshotError } = await supabase
      .from('analytics_daily_snapshot')
      .select('*')
      .order('date', { ascending: false })
      .limit(1)
      .single()

    if (snapshotError && snapshotError.code !== 'PGRST116') {
      console.error('[insights] Snapshot fetch failed:', snapshotError)
      throw new Error(`Snapshot fetch failed: ${snapshotError.message}`)
    }
    console.log('[insights] Snapshot loaded:', snapshot?.date || 'none')
    // synthesis_engaged was retired with run 2 (written 0 since): keep it out of the prompts, or a 0 reads as a fact
    const snapshotForPrompt = snapshot ? Object.fromEntries(Object.entries(snapshot).filter(([k]) => k !== 'synthesis_engaged')) : snapshot

    // Load past insights to avoid repetition (last 3 runs)
    console.log('[insights] Loading past insights...')
    const { data: pastInsights, error: pastInsightsError } = await supabase
      .from('analytics_insights')
      .select('insights_json, top_3_actions')
      .order('generated_at', { ascending: false })
      .limit(3)

    if (pastInsightsError) {
      console.error('[insights] Past insights fetch failed:', pastInsightsError)
      // Non-critical, continue
    }
    console.log('[insights] Past insights loaded:', pastInsights?.length || 0)

    // Specific row-level data for actionable insights
    const sevenDaysAgoISO = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()

    // Zero-result searches (exact queries users searched with no results)
    const { data: zeroResultQueries } = await searchDemand(supabase
      .from('search_logs')
      .select('query, results_count, created_at')
      .eq('results_count', 0)
      .gte('created_at', sevenDaysAgoISO))
      .order('created_at', { ascending: false })
      .limit(20)

    // Thin-result searches (1-4 results — sparse coverage)
    const { data: thinResultQueries } = await searchDemand(supabase
      .from('search_logs')
      .select('query, results_count, created_at')
      .gt('results_count', 0)
      .lte('results_count', 4)
      .gte('created_at', sevenDaysAgoISO))
      .order('created_at', { ascending: false })
      .limit(20)

    // Top saved articles this week (what content resonates)
    const { data: recentSaves } = await supabase
      .from('saved_articles')
      .select('article_id, saved_at, articles(title, labels)')
      .gte('saved_at', sevenDaysAgoISO)
      .order('saved_at', { ascending: false })
      .limit(20)

    // Users active 8-28 days ago but not in last 7 days (churn candidates)
    const twentyEightDaysAgoISO = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString()
    const { data: recentActiveUsers } = await supabase
      .from('page_views')
      .select('user_id, created_at')
      .not('user_id', 'is', null)
      .or(excludedUsersOrFilter())
      .gte('created_at', twentyEightDaysAgoISO)
      .lt('created_at', sevenDaysAgoISO)
      .order('created_at', { ascending: false })
      .limit(200)

    const { data: recentReturnedUsers } = await supabase
      .from('page_views')
      .select('user_id')
      .not('user_id', 'is', null)
      .or(excludedUsersOrFilter())
      .gte('created_at', sevenDaysAgoISO)
      .limit(500)

    const returnedUserIds = new Set((recentReturnedUsers || []).map(r => r.user_id))
    const churnCandidateIds = [...new Set((recentActiveUsers || []).map(r => r.user_id))]
      .filter(id => !returnedUserIds.has(id))

    // Aggregate zero-result queries by term
    const zeroResultCounts = (zeroResultQueries || []).reduce((acc: Record<string, number>, row) => {
      acc[row.query] = (acc[row.query] || 0) + 1
      return acc
    }, {})
    const topZeroResults = Object.entries(zeroResultCounts)
      .sort(([, a], [, b]) => (b as number) - (a as number))
      .slice(0, 10)
      .map(([query, count]) => ({ query, count }))

    // Aggregate thin-result queries by term
    const thinResultCounts = (thinResultQueries || []).reduce((acc: Record<string, number>, row) => {
      acc[row.query] = (acc[row.query] || 0) + 1
      return acc
    }, {})
    const topThinResults = Object.entries(thinResultCounts)
      .sort(([, a], [, b]) => (b as number) - (a as number))
      .slice(0, 10)
      .map(([query, count]) => ({ query, count }))

    // LinkedIn per-post performance (last 30 days)
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
    const { data: linkedinMetrics } = await supabase
      .from('linkedin_post_metrics')
      .select('post_date, impressions, engagements, impressions_period_start, impressions_period_end, engagements_period_start, engagements_period_end, article_id, match_method, metrics_updated_at, articles(title, labels)')
      .gte('post_date', thirtyDaysAgo)
      .order('post_date', { ascending: false })
      .limit(30)

    const linkedinSummary = linkedinMetrics && linkedinMetrics.length > 0
      ? linkedinMetrics.map((m: any) => {
          // Each number is the highest any export reported, counted over its own range (analytics-002): a rate is only
          // meaningful when both numbers share one range
          const range = (a: string | null, b: string | null) => (a && b ? `${a}→${b}` : 'range unknown')
          const impRange = range(m.impressions_period_start, m.impressions_period_end)
          const engRange = range(m.engagements_period_start, m.engagements_period_end)
          const sameRange = !!m.impressions_period_start && impRange === engRange
          const engRate = sameRange && (m.impressions ?? 0) > 0
            ? `${((m.engagements / m.impressions) * 100).toFixed(1)}% rate`
            : 'rate n/a — different or unknown ranges'
          const labels = (m.articles?.labels ?? []).join(', ') || 'no tags'
          return `  ${m.post_date}: ${m.impressions ?? '—'} impressions [${impRange}], ${m.engagements ?? '—'} engagements [${engRange}] (${engRate}) [${labels}] — "${m.articles?.title || m.article_id || 'unmatched'}" (matched via ${m.match_method ?? 'none'})`
        }).join('\n')
      : '  No LinkedIn post data uploaded yet'

    // LinkedIn daily account totals (last 30 days)
    const { data: linkedinDaily } = await supabase
      .from('linkedin_daily_metrics')
      .select('metric_date, impressions, new_followers')
      .gte('metric_date', thirtyDaysAgo)
      .order('metric_date', { ascending: false })
      .limit(30)

    const totalLinkedInImpressions = (linkedinDaily ?? []).reduce((s: number, r: any) => s + (r.impressions ?? 0), 0)
    const totalNewFollowers = (linkedinDaily ?? []).reduce((s: number, r: any) => s + (r.new_followers ?? 0), 0)
    const linkedinDailySummary = linkedinDaily && linkedinDaily.length > 0
      ? `  ${linkedinDaily.length} days tracked | Total impressions: ${totalLinkedInImpressions.toLocaleString()} | New followers: ${totalNewFollowers}`
      : '  No daily LinkedIn metrics uploaded yet'

    console.log('[insights] Specific data — zero-result queries:', topZeroResults.length, 'thin-result:', topThinResults.length, 'churn candidates:', churnCandidateIds.length, 'recent saves:', recentSaves?.length || 0, 'linkedin posts:', linkedinMetrics?.length || 0, 'linkedin daily:', linkedinDaily?.length || 0)

    const specificDataSection = `
SPECIFIC DATA — cite these exact items in your insights:

SEARCH DATA NOTE: ${SEARCH_CUTOVER_NOTE}

ZERO-RESULT SEARCHES (users searched, found nothing — content gaps):
${topZeroResults.length > 0 ? topZeroResults.map(r => `  "${r.query}" — searched ${r.count}x this week, 0 results`).join('\n') : '  None this week'}

THIN-RESULT SEARCHES (1-4 results — sparse coverage):
${topThinResults.length > 0 ? topThinResults.map(r => `  "${r.query}" — searched ${r.count}x, only ${(thinResultQueries || []).find(q => q.query === r.query)?.results_count ?? '<5'} results`).join('\n') : '  None this week'}

CHURN CANDIDATES (active 8-28 days ago, not seen since):
${churnCandidateIds.length > 0 ? `  ${churnCandidateIds.length} user(s) went quiet` : '  None — good retention this week'}

RECENTLY SAVED ARTICLES (what content resonates):
${recentSaves && recentSaves.length > 0 ? (recentSaves as any[]).slice(0, 5).map((s: any) => `  "${s.articles?.title || s.article_id}" — saved`).join('\n') : '  No saves this week'}

LINKEDIN PER-POST PERFORMANCE (last 30 days — impressions, engagements, engagement rate):
NOTE: Each per-post number is the highest a LinkedIn export reported, counted over the date range in brackets (an export counts only its own range and lists only its top 50 posts) — a LOWER BOUND, not the lifetime total. Numbers over different or unknown ranges are not comparable: do not rank posts or compare rates across them. The daily account totals below are complete.
${linkedinSummary}

LINKEDIN DAILY ACCOUNT TOTALS (last 30 days):
${linkedinDailySummary}
`

    const pastActionsText = scrubIdentifiers(pastInsights?.flatMap(i =>
      (i.top_3_actions as string[]) || []
    ).slice(0, 10) ?? []).join('\n- ') || 'None yet'

    const systemPrompt = `You are the Lead Product Analyst for Vetree, an evidence-based veterinary research platform built for DVMs (veterinarians).

STANDING CONSTRAINTS — set by the owner, not derived from data. These override any pattern you see below, no matter how compelling the numbers look. Preserve this section verbatim in any future rewrite of this prompt.
- NEVER suggest increasing (or decreasing) LinkedIn posting frequency or cadence. Posting cadence is a fixed owner decision — not something this agent recommends changing, regardless of impressions, engagement rate, or follower growth.

PLATFORM CONTEXT — what already exists (do NOT suggest these):
- Hero section with CTA and "New!" synthesis banner on homepage
- Soft registration wall after 3 article views
- Weekly email digest (Fridays) with tag-based personalization
- Follow tags system with "For You" personalized feed
- Topic Synthesis: AI evidence synthesis from multiple papers with citations
- Full-text search with fuzzy matching (pg_trgm) and spelling correction
- Article pages with evidence badges, clinical bottom line, save button
- Mobile-optimized UI with bottom navigation
- PWA support with install prompt
- Growth OS: AI-generated social posts for 9 platforms daily
- Analysis Agent (this system) running weekly
- User retention analytics dashboard (DAU/WAU/MAU, churn detection)
- "Related articles" suggestions on article pages
- Re-engagement section in digest for at-risk users

TECH STACK (important for recommendations):
- Next.js App Router on Vercel
- Supabase (PostgreSQL + Auth + RLS)
- Claude Sonnet for AI features
- Upstash Redis for rate limiting
- Resend for email
- Solo developer — 1 person builds everything

KNOWN CONSTRAINTS:
- Solo developer: recommendations must be achievable in 1 day max
- No budget for external services unless free tier
- Article views are unreliable (social promotion bias) — use saves/search/synthesis instead
- ~${snapshot?.registered_mau ?? '?'} registered MAU (from latest snapshot), early stage

WHAT GOOD RECOMMENDATIONS LOOK LIKE:
Good: "52% zero-result searches — add these 5 specific missing topics to the search synonym map in lib/utils/normalizeQuery.ts"
Good: "3 users haven't returned in 7 days — trigger re-engagement section in their next Friday digest automatically"
Good: "Synthesis engagement rate is 12% (4 helpful / 33 runs), up from 6% last week — surface the synthesis_feedback 'not relevant' notes in next week's signal extraction so the gap is diagnosable"

Bad: "Create a landing page" (already have hero section)
Bad: "Add a search feature" (already have fuzzy search)
Bad: "Send email notifications" (already have weekly digest)
Bad: "Add related content" (already have related articles)
Bad: "Improve mobile experience" (already mobile-optimized)
Bad: "Post more frequently on LinkedIn" / "increase LinkedIn cadence" — violates the STANDING CONSTRAINT above, even when impressions or engagement look strong this week
Bad: Suggesting a content_roadmap topic not found in the signals data — fabricating topics wastes synthesis tokens and produces empty output
Bad: "Mobile users convert 2x better than desktop this week" when the underlying metric has fewer than 100 events — sample size does not support a segment claim

YOUR PRIORITIES (in order):
1. Retention — what specific friction prevents vets from returning?
2. Content gaps — which exact search queries have no results?
3. Growth — which platforms/channels are converting best?
4. Feature depth — which existing features are underused and why?

OUTPUT STRUCTURE — every run must produce exactly this shape, in this order:
(a) FACTS — this week's numbers with deltas vs. the prior period. State them plainly: what changed and by how much. No interpretation, no "because," no recommendation here — that comes next.
(b) ONE INSIGHT — not a list. The single most decision-relevant pattern found in the FACTS above. Must cite at least one specific number from FACTS. If nothing this week clears the bar (e.g. everything is flat, or the only signal is too thin — see sample-size rule below), say so plainly instead of manufacturing a pattern.
(c) MAX TWO ACTIONS — at most 2, never more. Each action must:
    - Name the exact metric/number it is intended to move (e.g., "would reduce the 52% zero-result rate on these 5 queries")
    - Respect sample size: never conclude, suggest an A/B test, or make a per-segment/per-cohort claim from a metric with fewer than 100 events this week
    - Reference a specific file, feature, or existing system to modify — never "build from scratch" when something similar already ships (see PLATFORM CONTEXT)
    - Comply with every STANDING CONSTRAINT above

FORBIDDEN — never include any of the following:
- Generic growth advice not grounded in this week's specific data (e.g., "post more on social", "improve SEO", "add more content")
- Any suggestion that repeats something already built (see PLATFORM CONTEXT)
- Any conclusion, trend claim, or recommendation drawn from a metric with fewer than 30 events total this week
- Anything that violates a STANDING CONSTRAINT above, however well the data seems to support it

RULES:
- FACTS must be real numbers pulled from the SPECIFIC DATA / METRICS SNAPSHOT / TOP SIGNALS sections below — never invented. Generic percentage observations with no source number are not acceptable.
- Achievable by a solo developer in under 1 day
- Veterinary clinical relevance > generic SaaS patterns
- Return ONLY valid JSON, no markdown, no preamble`

    const userPrompt = `Analyze these signals from the past 7 days and produce the strict FACTS / ONE INSIGHT / MAX TWO ACTIONS output defined in your system prompt.

METRICS SNAPSHOT:
${JSON.stringify(snapshotForPrompt, null, 2)}
${specificDataSection}
TOP SIGNALS (sorted by severity):
${JSON.stringify(signals, null, 2)}

PREVIOUS RECOMMENDATIONS (avoid repeating these):
- ${pastActionsText}

Return this exact JSON structure:
{
  "insights": [
    {
      "area": "content|ux|growth|retention|feature",
      "facts": ["this week's numbers with deltas, no interpretation — e.g. '140/270 searches (52%) returned zero results, up from 31% last week'"],
      "observation": "the ONE most decision-relevant pattern — must cite a specific number from facts above",
      "why_it_matters": "clinical or business relevance for DVMs",
      "recommendation": "the primary action — see top_3_actions for the full (max 2) list",
      "time_to_implement": "1h|half-day|1-day|1-week",
      "impact": "low|medium|high",
      "confidence": 0.0
    }
  ],
  "top_3_actions": ["action 1 — names the metric it would move", "action 2 — names the metric it would move"],
  "content_roadmap": ["synthesis topic 1", "synthesis topic 2", "synthesis topic 3"],
  "churn_risks": ["plain text description of churn risk — NEVER include user IDs, UUIDs, or any personal identifiers"],
  "weekly_summary": "2-3 sentence summary for Slack notification"
}

insights MUST contain EXACTLY ONE item — the single most decision-relevant pattern this week, not a survey of everything that moved. top_3_actions MUST contain AT MOST TWO items (the field name is historical; two is the hard cap, not a target — return fewer, or none, if fewer clear the bar). Every action must respect sample size (no A/B tests or per-segment/per-cohort conclusions on any metric with fewer than 100 events this week) and must not violate a STANDING CONSTRAINT from your system prompt.

CONTENT ROADMAP RULE: Populate content_roadmap ONLY from signals with type=content_opportunity (zero-result or thin-result searches). These are topics users actually searched for and found nothing. Do NOT invent topics. If no content_opportunity signals exist, return an empty array []. An empty content_roadmap is correct when there is no evidence of unmet demand.`

    console.log('[insights] Calling Claude Sonnet for analysis...')
    console.log('[insights] Prompt length:', userPrompt.length, 'chars')

    const response = await anthropic.messages.create({
      ...NO_UPFRONT_THINKING,
      model: CLAUDE_MODEL,
      max_tokens: 8000,
      messages: [{ role: 'user', content: userPrompt }],
      system: systemPrompt
    })

    console.log('[insights] Claude response received, tokens:', response.usage.input_tokens, 'in /', response.usage.output_tokens, 'out')

    const rawText = responseText(response)
    console.log('[insights] Raw response preview:', rawText.slice(0, 200))

    // Strip markdown code fences if present
    const cleanText = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim()

    let insightsData
    try {
      insightsData = JSON.parse(cleanText)
      console.log('[insights] JSON parsed successfully, insights count:', insightsData.insights?.length || 0)
    } catch (parseError) {
      console.error('[insights] JSON parse failed:', parseError)
      console.error('[insights] Raw text was:', rawText)
      console.error('[insights] Clean text was:', cleanText)
      throw new Error(`Failed to parse Claude response: ${parseError}`)
    }

    // Run critique pass
    console.log('[insights] Running critique pass...')
    const critiquePrompt = `Review this output for quality and contract compliance. Check:
1. Are the facts real numbers pulled from the data provided, not invented, with no interpretation mixed in?
2. Does the insight's observation cite at least one specific number from facts?
3. Does top_3_actions contain more than 2 items? If so, trim it down to at most 2, keeping the strongest.
4. Does each remaining action name the specific metric/number it would move?
5. Does any insight or action violate a STANDING CONSTRAINT — most notably, recommending any change to LinkedIn posting frequency or cadence?
6. Does any conclusion, trend claim, or action rest on a metric with fewer than 30 events this week, or a segment/cohort claim on a metric with fewer than 100 events?
7. Does anything repeat a feature that already exists on the platform?
8. Is it relevant for veterinarians, not generic SaaS advice?
9. Score the insight 0-1 for quality.

If the insight scores below 0.6, or violates a STANDING CONSTRAINT, or fails the sample-size rule with no fix possible, remove it (return an empty insights array). Otherwise return the corrected result in the same JSON format — trimmed, not rewritten.

Output to review:
${JSON.stringify(insightsData, null, 2)}`

    const critiqueResponse = await anthropic.messages.create({
      ...NO_UPFRONT_THINKING,
      model: CLAUDE_MODEL,
      max_tokens: 4000,
      messages: [{ role: 'user', content: critiquePrompt }],
      system: 'You are a quality and contract-compliance checker for product insights. Return only valid JSON matching the input format, with low-quality or non-compliant content removed or trimmed.'
    })

    console.log('[insights] Critique response received, tokens:', critiqueResponse.usage.input_tokens, 'in /', critiqueResponse.usage.output_tokens, 'out')

    // A cut-off or empty critique falls back to the first draft
    let critiqueRaw = rawText
    try { critiqueRaw = responseText(critiqueResponse) || rawText } catch { /* truncated: keep the draft */ }

    // Strip markdown code fences (Sonnet sometimes wraps JSON in ```json ... ```)
    const cleanCritique = critiqueRaw
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim()

    let finalInsights
    try {
      finalInsights = JSON.parse(cleanCritique)
      console.log('[insights] Critique parsed successfully, final insights:', finalInsights.insights?.length || 0)
    } catch (critiqueParseError) {
      console.error('[insights] Critique parse failed, using original:', critiqueParseError)
      console.error('[insights] Attempted to parse:', cleanCritique.slice(0, 200))
      finalInsights = insightsData // fallback to uncritiqued if parse fails
    }

    // Generate full metrics report
    console.log('[insights] Generating full metrics report...')
    const currentDate = new Date().toISOString().split('T')[0]
    // Computed here, copied verbatim by the model — it used to guess the day ("Day 117/90")
    const phase = e1Phase(new Date())
    const campaignStatus = phase === 'before'
      ? `synthesis experiment E1 (auto-run vs button) starts ${E1_START}`
      : phase === 'ended'
        ? `synthesis experiment E1 ended ${E1_END}`
        : `synthesis experiment E1 (auto-run vs button) — Day ${e1DayNumber(currentDate)}/${E1_TOTAL_DAYS} (${E1_START} → ${E1_END})`

    const reportResponse = await anthropic.messages.create({
      ...NO_UPFRONT_THINKING,
      model: CLAUDE_MODEL,
      max_tokens: 4000,
      system: `You are generating a status briefing for Vetree, an evidence-based veterinary research platform. Output clean markdown only. No preamble.`,
      messages: [{
        role: 'user',
        content: `Generate a complete status briefing from this data.

SNAPSHOT: ${JSON.stringify(snapshotForPrompt, null, 2)}
SIGNALS: ${JSON.stringify(signals?.slice(0, 10), null, 2)}
INSIGHTS: ${JSON.stringify(finalInsights.insights, null, 2)}
TOP ACTIONS: ${JSON.stringify(finalInsights.top_3_actions, null, 2)}
ZERO-RESULT QUERIES (use these exactly for the zero-result section — do NOT guess from top_searches): ${JSON.stringify(topZeroResults, null, 2)}

Output this exact markdown structure:

# Vetree Status Briefing — ${currentDate}

## 📊 Platform Metrics (Last 7 Days)
- DAU / WAU / MAU: X / X / X
- DAU/MAU Stickiness: X%
- Total Searches: X (X% zero results)
- Articles Saved: X
- Synthesis Runs: X (X% helpful)
- Avg Session Duration: Xm Xs
- Top Traffic Sources: [list]
- Top Countries: [list if available]

## 🔍 Search Intelligence
- Top searched queries: [list top 5 with counts]
- Zero-result queries: [list top 5 — these are content gaps]

## 🧠 AI Analysis
### [area]: [observation]
- Facts: [each item in facts, one per line]
- Why it matters: [why_it_matters]
- Recommended action: [recommendation]
- Time to implement: [time] | Impact: [impact] | Confidence: [confidence]
(If INSIGHTS is empty, write: "No insight cleared the bar this week — see Facts above.")

## 🎯 Priority Actions
[Number each item in TOP ACTIONS in order, 1 line each. There will be at most 2 — never invent a 3rd. If TOP ACTIONS is empty, write "None this week."]

## 📚 Content Roadmap (Unmet Search Demand)
[list topics]

## ⚠️ Churn Risks
[list or "None detected"]

## 🌱 Growth OS Status
- Campaign: ${campaignStatus}

---
*Generated by Vetree Analysis Agent on ${currentDate}*
*Paste this into Claude.ai for strategic discussion*`
      }]
    })

    const reportText = responseText(reportResponse)

    console.log('[insights] Report generated, length:', reportText.length, 'chars')

    // Save to DB
    console.log('[insights] Saving to database...')
    const runId = `analysis_${Date.now()}`
    const { error: insertError } = await supabase.from('analytics_insights').insert({
      run_id: runId,
      insights_json: finalInsights.insights || [],
      top_3_actions: finalInsights.top_3_actions || [],
      content_roadmap: finalInsights.content_roadmap || [],
      churn_risks: finalInsights.churn_risks || [],
      report_markdown: reportText,
      model_used: CLAUDE_MODEL,
      tokens_used: response.usage.input_tokens + response.usage.output_tokens + (reportResponse.usage.input_tokens + reportResponse.usage.output_tokens)
    })

    if (insertError) {
      console.error('[insights] Database insert error:', insertError)
      throw new Error(`Database insert failed: ${insertError.message}`)
    }
    console.log('[insights] Saved to database successfully, run_id:', runId)

    // Send to Slack
    if (process.env.SLACK_WEBHOOK_URL) {
      console.log('[insights] Sending Slack notification...')

      // Safety check before building message
      if (!finalInsights || typeof finalInsights !== 'object') {
        console.error('[insights] finalInsights is invalid, skipping Slack')
      } else {
        const slackMessage = {
          text: `🧠 *Vetree Weekly Analysis*\n\n${finalInsights.weekly_summary || 'Weekly analysis complete.'}\n\n*PRIORITY ACTIONS:*\n${
            (finalInsights.top_3_actions || []).map((a: string, i: number) => `${i+1}. ${a}`).join('\n') || 'None'
          }\n\n*CONTENT ROADMAP:*\n${
            (finalInsights.content_roadmap || []).map((t: string) => `• ${t}`).join('\n') || 'None'
          }\n\n*CHURN RISKS:*\n${
            (finalInsights.churn_risks || []).length > 0
              ? (finalInsights.churn_risks || []).map((r: string) => `⚠️ ${r}`).join('\n')
              : 'None detected'
          }\n\n<https://vetree.app/admin/analytics|Open Analytics →>`
        }

        try {
          const slackResponse = await fetch(process.env.SLACK_WEBHOOK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(slackMessage)
          })

          if (!slackResponse.ok) {
            console.error('[insights] Slack response not ok:', slackResponse.status, slackResponse.statusText)
          } else {
            console.log('[insights] Slack notification sent successfully')
          }
        } catch (slackError) {
          console.error('[insights] Slack error:', slackError)
          // Non-critical, continue
        }
      }
    } else {
      console.log('[insights] No Slack webhook configured, skipping notification')
    }

    console.log('[insights] Analysis generation complete!')
    return NextResponse.json({ success: true, run_id: runId, insights: finalInsights })

  } catch (error) {
    console.error('[insights] FATAL ERROR:', error)
    console.error('[insights] Error stack:', error instanceof Error ? error.stack : 'no stack')
    return NextResponse.json(
      { error: String(error) },
      { status: 500 }
    )
  }
}
