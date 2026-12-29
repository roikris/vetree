// Daily Slack message for synthesis experiment E1 (synthesis-001) — auto-run vs button on typed searches.
// Same window and day counter as lib/synthesis/experiment.ts (plain Node can't import the TypeScript;
// tests/unit/experiment.test.ts keeps them in step). Run 2 (2026-09-29 → 2026-12-27) ended; its snapshot traffic
// lights are retired (docs/experiments/synthesis-run2.md) — this reports E1's own counts, humans only.

const E1_START = '2027-01-04'
const E1_END = '2027-07-04'  // day 182, inclusive
const E1_TOTAL_DAYS = 182
// Excluded accounts, as lib/analytics-excluded-ids.ts: the admin, plus the smoke-test account
// (TEST_USER_ID, or found from TEST_USER_EMAIL) — its ordinary production visits are recorded like anyone's
const ADMIN_USER_ID = '90cb8294-b593-4144-a9f5-23ca52dd5e35'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The user_id .or() filter of excludedUsersOrFilter(); throws on a malformed TEST_USER_ID */
function excludedUsersOrFilter(testUserId) {
  const ids = [ADMIN_USER_ID]
  const t = (testUserId || '').trim()
  if (t) {
    if (!UUID_RE.test(t)) throw new Error(`TEST_USER_ID="${t}" is not a valid UUID`)
    ids.push(t)
  }
  const neq = ids.map(id => `user_id.neq.${id}`)
  return `user_id.is.null,${neq.length === 1 ? neq[0] : `and(${neq.join(',')})`}`
}

const DAY_MS = 24 * 60 * 60 * 1000
const utcMidnight = date => Date.parse(`${date}T00:00:00Z`)

/** The E1 day (1–182) of a YYYY-MM-DD date (UTC), clamped */
function dayNumber(date) {
  const days = Math.floor((utcMidnight(date) - utcMidnight(E1_START)) / DAY_MS)
  return Math.min(E1_TOTAL_DAYS, Math.max(1, days + 1))
}

/** 'before' | 'running' | 'ended' at an instant — running from E1_START, ended from E1_END + 1 day 00:00 UTC */
function phase(now) {
  const t = now.getTime()
  if (t < utcMidnight(E1_START)) return 'before'
  if (t >= utcMidnight(E1_END) + DAY_MS) return 'ended'
  return 'running'
}

/** Distinct enrolled searches per arm from synthesis_eligible rows ({detail}) — the dashboard's rule (lib/synthesis/e1.ts) */
function enrolledPerArm(rows) {
  const arms = new Map()
  const withdrawn = new Set(rows.filter(r => r.event_name === 'synthesis_unenrolled').map(r => (r.detail || {}).search_id))
  for (const r of rows) {
    if (r.event_name === 'synthesis_unenrolled' || withdrawn.has((r.detail || {}).search_id)) continue
    const d = r.detail || {}
    if (!UUID_RE.test(d.search_id || '') || !UUID_RE.test(d.unit_id || '') || (d.arm !== 'auto' && d.arm !== 'button')) continue
    if (!arms.has(d.search_id)) arms.set(d.search_id, d.arm)
  }
  const out = { auto: 0, button: 0 }
  for (const arm of arms.values()) out[arm]++
  return out
}

/**
 * The Slack text. enrolled: { auto, button } human typed searches enrolled so far (null when the count failed — never
 * shown as zero); paused: the synthesis_autorun flag is off (null = unknown); now: the send time.
 */
function buildMessage({ enrolled, paused, now, testUserExcluded = true }) {
  const state = phase(now)
  const day = dayNumber(now.toISOString().slice(0, 10))
  const progressPct = state === 'before' ? 0 : Math.min(100, Math.round((day / E1_TOTAL_DAYS) * 100))
  const filled = Math.round(progressPct / 10)
  const bar = '█'.repeat(filled) + '░'.repeat(10 - filled)

  let msg = state === 'ended'
    ? `🏁 *Vetree Synthesis E1 (auto-run vs button) — ended ${E1_END}*\n`
    : state === 'before'
      ? `🧪 *Vetree Synthesis E1 (auto-run vs button) — starts ${E1_START}*\n`
      : `🧪 *Vetree Synthesis E1 (auto-run vs button) — Day ${day}/${E1_TOTAL_DAYS}*\n`
  msg += `\`[${bar}] ${progressPct}%\`  ${E1_START} → ${E1_END}\n`
  msg += `━━━━━━━━━━━━━━━\n`
  if (paused === true) msg += `⏸️ *Auto-run is PAUSED* (synthesis_autorun off) — no new enrollments\n`
  if (paused === null) msg += `⚠️ Could not read the pause switch\n`
  if (state !== 'before') {
    msg += enrolled
      ? `Typed searches enrolled (humans): *${enrolled.auto}* auto-run · *${enrolled.button}* button\n`
      : `Typed searches enrolled: — (count failed)\n`
    msg += `_Descriptive only: results and the harm check are on the dashboard${testUserExcluded ? '' : '; test account not excluded — its id could not be found'}._\n`
  }
  msg += `━━━━━━━━━━━━━━━\n`
  msg += `<https://vetree.app/admin/campaign|View experiment dashboard →>`
  return { msg, day, state }
}

/**
 * The smoke-test account's id: TEST_USER_ID when set, else looked up (read-only) from
 * TEST_USER_EMAIL — GitHub has the email secret, and Vercel won't reveal the id. null if neither works.
 */
async function resolveTestUserId(supabase, env) {
  if ((env.TEST_USER_ID || '').trim()) return env.TEST_USER_ID.trim()
  const email = (env.TEST_USER_EMAIL || '').trim().toLowerCase()
  if (!email) return null
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) { console.error('test account lookup failed:', error.message); return null }
    const hit = data.users.find(u => (u.email || '').toLowerCase() === email)
    if (hit) return hit.id
    if (data.users.length < 1000) break
  }
  console.error('test account lookup: no user with TEST_USER_EMAIL')
  return null
}

async function sendDailyReminder() {
  const { createClient } = require('@supabase/supabase-js')
  const ws = require('ws')
  const supabaseUrl = process.env.SUPABASE_URL
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const slackWebhookUrl = process.env.SLACK_WEBHOOK_URL

  if (!supabaseUrl || !supabaseKey || !slackWebhookUrl) {
    console.error('Missing required environment variables')
    process.exit(1)
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    realtime: { transport: ws },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  try {
    const testUserId = await resolveTestUserId(supabase, process.env)

    // Enrolled typed searches per arm, as /admin/campaign counts them (humans: no crawler, not admin / test, signed in
    // or not a likely-automated signed-out visitor; each search once, well-formed rows only)
    let countError = null
    const rows = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('analytics_events')
        .select('event_name, created_at, detail')
        .in('event_name', ['synthesis_eligible', 'synthesis_unenrolled'])
        .is('bot_name', null)
        .or(excludedUsersOrFilter(testUserId))
        .or('traffic_class.is.null,user_id.not.is.null')
        .gte('created_at', `${E1_START}T00:00:00Z`)
        // withdrawals may land up to 30 minutes after the window, as on the dashboard; enrollments are cut at the end
        .lt('created_at', new Date(utcMidnight(E1_END) + DAY_MS + 30 * 60 * 1000).toISOString())
        .order('created_at', { ascending: true }).order('id', { ascending: true })
        .range(from, from + 999)
      if (error) { countError = error; break }
      rows.push(...(data || []))
      if (!data || data.length < 1000) break
    }
    const flagRes = await supabase.from('feature_flags').select('enabled').eq('flag_name', 'synthesis_autorun').maybeSingle()
    if (countError) console.error('E1 enrollment count failed:', countError.message)
    if (flagRes.error) console.error('synthesis_autorun read failed:', flagRes.error.message)

    const { msg, day, state } = buildMessage({
      enrolled: countError ? null : enrolledPerArm(rows.filter(r =>
        r.event_name === 'synthesis_unenrolled' || Date.parse(r.created_at) < utcMidnight(E1_END) + DAY_MS)),
      paused: flagRes.error ? null : flagRes.data?.enabled !== true,
      now: new Date(),
      testUserExcluded: Boolean(testUserId),
    })

    const response = await fetch(slackWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: msg, mrkdwn: true }),
    })

    if (!response.ok) throw new Error(`Slack webhook failed: ${response.statusText}`)

    console.log(`✅ Reminder sent — ${state === 'running' ? `Day ${day}/${E1_TOTAL_DAYS}` : state}`)
    if (countError || flagRes.error) process.exit(1)  // sent, but the run is red: a read failed
  } catch (err) {
    console.error('❌ Error sending daily reminder:', err)
    process.exit(1)
  }
}

module.exports = { E1_START, E1_END, E1_TOTAL_DAYS, dayNumber, phase, buildMessage, enrolledPerArm, excludedUsersOrFilter, resolveTestUserId }

if (require.main === module) sendDailyReminder()
