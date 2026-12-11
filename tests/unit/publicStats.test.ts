// lib/queries/publicStats.ts — "new this week" is shown only from a fresh precomputed row (perf-003).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freshNewThisWeek, formatArticleCount } from '../../lib/queries/publicStats'

const now = Date.parse('2026-12-11T12:00:00Z')
const row = (refreshedAt: string) => ({ visibleCount: 21790, newThisWeek: 56, refreshedAt })

test('a row refreshed within the hour is used', () => {
  assert.equal(freshNewThisWeek(row('2026-12-11T11:50:00Z'), now), 56)
  assert.equal(freshNewThisWeek(row('2026-12-11T11:00:00Z'), now), 56)   // exactly 1 h: still fresh
})

test('a row over an hour old (the pg_cron job stopped) is not shown', () => {
  assert.equal(freshNewThisWeek(row('2026-12-11T10:59:59Z'), now), null)
})

test('an unreadable timestamp is not shown', () => {
  assert.equal(freshNewThisWeek(row('not a date'), now), null)
})

test('the total stays a true lower bound', () => {
  assert.equal(formatArticleCount(21790), '21,000+')
  assert.equal(formatArticleCount(null), null)
})
