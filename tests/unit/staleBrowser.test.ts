// analytics-004: the stale-desktop-browser estimate (lib/analytics/staleBrowser.ts), Lightpanda in the crawler list,
// and migration 093's fixed bounds.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { isStaleDesktopBrowser, trafficClassFor, STALE_BROWSER_MAX_MAJOR } from '../../lib/analytics/staleBrowser'
import { detectBotName } from '../../lib/bot-detection'

const win = (v: number) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36`
const mac = (v: number) => `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36`
const ff = (v: number, os = 'Windows NT 10.0; Win64; x64') => `Mozilla/5.0 (${os}; rv:${v}.0) Gecko/20100101 Firefox/${v}.0`

test('the fleet: desktop Chrome 118–120 / Firefox 120–121 are stale', () => {
  for (const ua of [win(118), win(119), win(120), mac(119), mac(120), ff(120), ff(121), ff(121, 'Macintosh; Intel Mac OS X 10.15')]) {
    assert.equal(isStaleDesktopBrowser(ua), true, ua)
  }
})

test('the boundary is the tested 133, inclusive', () => {
  assert.equal(STALE_BROWSER_MAX_MAJOR, 133)
  assert.equal(isStaleDesktopBrowser(win(133)), true)
  assert.equal(isStaleDesktopBrowser(win(134)), false)
  assert.equal(isStaleDesktopBrowser(ff(133)), true)
  assert.equal(isStaleDesktopBrowser(ff(134)), false)
})

test('current browsers and Chromium forks are not stale', () => {
  assert.equal(isStaleDesktopBrowser(win(157)), false)
  assert.equal(isStaleDesktopBrowser(ff(158)), false)
  assert.equal(isStaleDesktopBrowser(`${win(157)} Edg/157.0.0.0`), false)
  assert.equal(isStaleDesktopBrowser(`${win(157)} OPR/142.0.0.0`), false)
  assert.equal(isStaleDesktopBrowser(ff(140, 'X11; Linux x86_64')), false)   // Firefox ESR 140
  assert.equal(isStaleDesktopBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'), false)
})

test('accepted false positives: legacy desktops (documented trade-off)', () => {
  assert.equal(isStaleDesktopBrowser('Mozilla/5.0 (Windows NT 6.1; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.0.0 Safari/537.36'), true)
  assert.equal(isStaleDesktopBrowser(ff(115, 'X11; Linux x86_64')), true)    // Firefox ESR 115
})

test('phones and tablets are never judged (frozen Chrome versions in Samsung Internet / in-app browsers)', () => {
  assert.equal(isStaleDesktopBrowser('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36'), false)
  assert.equal(isStaleDesktopBrowser('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.0.0 Safari/537.36'), false)
  assert.equal(isStaleDesktopBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/110.0 Mobile/15E148 Safari/604.1'), false)
  assert.equal(isStaleDesktopBrowser('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Chrome/100.0 Safari/604.1'), false)
})

test('no UA, unknown UA, absurd version tokens → not stale', () => {
  assert.equal(isStaleDesktopBrowser(null), false)
  assert.equal(isStaleDesktopBrowser(undefined), false)
  assert.equal(isStaleDesktopBrowser(''), false)
  assert.equal(isStaleDesktopBrowser('curl/8.4.0'), false)
  assert.equal(isStaleDesktopBrowser('Mozilla/5.0 (Windows NT 10.0) Chrome/9999999999.0'), false)
  assert.equal(isStaleDesktopBrowser('Mozilla/5.0 (Windows NT 10.0) Chrome/12345.0'), false)
})

test('trafficClassFor: hosting range wins, else suspected_fleet for a stale desktop browser, else null', () => {
  assert.equal(trafficClassFor('203.0.113.7', win(119)), 'suspected_fleet')   // TEST-NET-3: never a hosting range
  assert.equal(trafficClassFor('203.0.113.7', win(157)), null)
  assert.equal(trafficClassFor(null, win(119)), 'suspected_fleet')
  assert.equal(trafficClassFor(null, null), null)
})

test('trafficClassFor: a hosting-range IP keeps its datacenter class even on a stale browser', () => {
  // A real AWS address from the bundled ranges (the first v4 range's start), so the test follows the data file
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ranges = require('../../lib/analytics/datacenter-ranges.json') as { v4: [number, number, number][]; providers: string[] }
  const n = ranges.v4[0][0]
  const ip = [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')
  assert.equal(trafficClassFor(ip, win(119)), `datacenter:${ranges.providers[ranges.v4[0][2]]}`)
})

test('Lightpanda is a crawler, labelled on its own', () => {
  assert.equal(detectBotName('Lightpanda/1.0'), 'lightpanda')
  assert.equal(detectBotName('Mozilla/5.0 (X11; Linux x86_64) Lightpanda/1.0'), 'lightpanda')
})

test('migration 093: fixed bounds, signed-out fleet only, a cast that never overflows', () => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/093_retro_classify_stale_browser_fleet.sql'), 'utf8')
  const body = sql.slice(sql.indexOf('DO $$'))
  assert.doesNotMatch(body, /now\(\)/i)
  assert.match(body, /created_at >= timestamptz '2026-11-18T00:00:00Z'/)
  assert.match(body, /created_at < timestamptz '\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z'/)
  assert.match(body, /traffic_class IS NULL AND bot_name IS NULL AND user_id IS NULL/)
  assert.match(body, /\[0-9\]\{1,4\}/)
  assert.doesNotMatch(body, /\\d\+/)
  assert.match(body, /END <= 133/)
  assert.equal(Number(/END <= (\d+)/.exec(body)![1]), STALE_BROWSER_MAX_MAJOR)
  assert.match(body, /!~\* '\(Mobile\|Android\|iPhone\|iPad\)'/)
  assert.match(body, /analytics_maintenance_log/)
})
