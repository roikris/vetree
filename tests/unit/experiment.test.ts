// lib/synthesis/experiment.ts + the daily Slack reminder (.github/workflows/scripts/growth-daily-reminder.js),
// which copies its window — admin-002: the reminder once counted from run 1 ("Day 117/90"). Since synthesis-001 the
// reminder reports experiment E1; run 2's helpers stay for history (insights route).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  experimentDayNumber, experimentPhase, E1_START, E1_END, E1_TOTAL_DAYS, e1DayNumber, e1Phase,
} from '../../lib/synthesis/experiment'
import reminder from '../../.github/workflows/scripts/growth-daily-reminder.js'

test('run 2 day counter and phase are unchanged history: day 1 → 90, ended from 2026-12-28', () => {
  assert.equal(experimentDayNumber('2026-09-29'), 1)
  assert.equal(experimentDayNumber('2026-12-27'), 90)
  assert.equal(experimentPhase(new Date('2026-12-27T23:59:59Z')), 'running')
  assert.equal(experimentPhase(new Date('2026-12-28T00:00:00Z')), 'ended')
})

test('E1 window: 182 days inclusive, and the reminder uses the same window', () => {
  assert.equal((Date.parse(`${E1_END}T00:00:00Z`) - Date.parse(`${E1_START}T00:00:00Z`)) / 86400000 + 1, E1_TOTAL_DAYS)
  assert.equal(reminder.E1_START, E1_START)
  assert.equal(reminder.E1_END, E1_END)
  assert.equal(reminder.E1_TOTAL_DAYS, E1_TOTAL_DAYS)
})

test('E1 day counter and phase, app and reminder alike', () => {
  const plus = (d: number) => new Date(Date.parse(`${E1_START}T00:00:00Z`) + d * 86400000).toISOString().slice(0, 10)
  for (const [date, day] of [[E1_START, 1], [plus(15), 16], [E1_END, 182], [plus(400), 182], [plus(-30), 1]] as const) {
    assert.equal(e1DayNumber(date), day, date)
    assert.equal(reminder.dayNumber(date), day, `reminder ${date}`)
  }
  const end1 = new Date(Date.parse(`${E1_END}T00:00:00Z`) + 86400000)
  for (const [t, p] of [
    [new Date(Date.parse(`${E1_START}T00:00:00Z`) - 1), 'before'], [new Date(`${E1_START}T00:00:00Z`), 'running'],
    [new Date(end1.getTime() - 1), 'running'], [end1, 'ended'],
  ] as const) {
    assert.equal(e1Phase(t), p, t.toISOString())
    assert.equal(reminder.phase(t), p, `reminder ${t.toISOString()}`)
  }
})

test('message: day n/182 with enrolled counts per arm; a failed count never reads as zero; pause said', () => {
  const day7 = new Date(Date.parse(`${E1_START}T03:00:00Z`) + 6 * 86400000)
  const ok = reminder.buildMessage({ enrolled: { auto: 3, button: 4 }, paused: false, now: day7 })
  assert.equal(ok.state, 'running')
  assert.match(ok.msg, /Day 7\/182/)
  assert.match(ok.msg, /\*3\* auto-run · \*4\* button/)
  assert.doesNotMatch(ok.msg, /PAUSED|🟢|🔴|baseline/)
  const failed = reminder.buildMessage({ enrolled: null, paused: true, now: day7 })
  assert.match(failed.msg, /— \(count failed\)/)
  assert.match(failed.msg, /PAUSED/)
  assert.match(reminder.buildMessage({ enrolled: null, paused: null, now: day7 }).msg, /Could not read the pause switch/)
  const before = reminder.buildMessage({ enrolled: { auto: 0, button: 0 }, paused: false, now: new Date('2026-12-30T03:00:00Z') })
  assert.equal(before.state, 'before')
  assert.match(before.msg, new RegExp(`starts ${E1_START}`))
  assert.doesNotMatch(before.msg, /enrolled/)
  const ended = reminder.buildMessage({ enrolled: { auto: 50, button: 60 }, paused: false, now: new Date(Date.parse(`${E1_END}T00:00:00Z`) + 2 * 86400000) })
  assert.match(ended.msg, new RegExp(`ended ${E1_END}`))
})

test('an unknown test account id is said, not hidden', () => {
  const day7 = new Date(Date.parse(`${E1_START}T03:00:00Z`) + 6 * 86400000)
  const { msg } = reminder.buildMessage({ enrolled: { auto: 1, button: 1 }, paused: false, now: day7, testUserExcluded: false })
  assert.match(msg, /test account not excluded — its id could not be found/)
})

test('the enrollment count excludes the same accounts as excludedUsersOrFilter (admin + TEST_USER_ID)', async () => {
  const { excludedUsersOrFilter, EXCLUDED_USER_IDS } = await import('../../lib/analytics-excluded-ids')
  const admin = '90cb8294-b593-4144-a9f5-23ca52dd5e35'
  assert.ok(EXCLUDED_USER_IDS.includes(admin))
  if (!process.env.TEST_USER_ID) assert.equal(reminder.excludedUsersOrFilter(undefined), excludedUsersOrFilter())
  const t = '11111111-2222-4333-8444-555555555555'
  assert.equal(reminder.excludedUsersOrFilter(` ${t} `), `user_id.is.null,and(user_id.neq.${admin},user_id.neq.${t})`)
  assert.equal(reminder.excludedUsersOrFilter(''), `user_id.is.null,user_id.neq.${admin}`)
  assert.throws(() => reminder.excludedUsersOrFilter('not-a-uuid'), /not a valid UUID/)
})

test('test account id: TEST_USER_ID first, else found by email (paged, case-insensitive), else null', async () => {
  const pages = [
    Array.from({ length: 1000 }, (_, i) => ({ id: `u${i}`, email: `user${i}@example.com` })),
    [{ id: 'qa-id', email: 'QA@Example.com' }],
  ]
  const calls: number[] = []
  const fake = { auth: { admin: { listUsers: async ({ page }: { page: number }) => {
    calls.push(page); return { data: { users: pages[page - 1] ?? [] }, error: null }
  } } } }
  assert.equal(await reminder.resolveTestUserId(fake, { TEST_USER_ID: ' set-id ' }), 'set-id')
  assert.deepEqual(calls, [])
  assert.equal(await reminder.resolveTestUserId(fake, { TEST_USER_EMAIL: 'qa@example.com' }), 'qa-id')
  assert.deepEqual(calls, [1, 2])
  assert.equal(await reminder.resolveTestUserId(fake, { TEST_USER_EMAIL: 'nobody@example.com' }), null)
  assert.equal(await reminder.resolveTestUserId(fake, {}), null)
  const failing = { auth: { admin: { listUsers: async () => ({ data: null, error: { message: 'boom' } }) } } }
  assert.equal(await reminder.resolveTestUserId(failing, { TEST_USER_EMAIL: 'qa@example.com' }), null)
})
