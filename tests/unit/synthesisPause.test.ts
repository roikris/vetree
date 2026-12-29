// synthesis-001: the E1 pause at the generate route itself. With synthesis_autorun off, missing or unreadable, an
// automatic request, a busy retry or a request without a trigger (a tab opened before the deploy) is answered
// {paused:true} with NO event written, NO budget/lock touched and NO Claude client made; a reader's click passes the
// pause. The rate limiter, Redis, Supabase, Anthropic and Sentry are stubbed through the module cache (same technique as searchLogging.test.ts).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import Module from 'node:module'

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
function fakeModule(filename: string, exports: Record<string, unknown>) {
  const m = new Module(filename)
  m.filename = filename
  m.loaded = true
  m.exports = exports
  require.cache[filename] = m
}

let flagResult: { data: unknown; error: unknown } = { data: [], error: null }
const writes: string[] = []
let anthropicMade = 0
let redisTouched = 0
let redisOps = 0
let limiterCalls = 0
const fakeSupabase = {
  from(table: string) {
    const q: any = {
      select() { return q },
      in() { return Promise.resolve(flagResult) },
      eq() { return q }, gt() { return q }, gte() { return q }, order() { return q }, limit() { return q },
      single() { return Promise.resolve({ data: null, error: null }) },
      insert(row: any) { writes.push(`${table}:${row.event_name ?? 'row'}`); return q },
      update() { writes.push(`${table}:update`); return q },
    }
    return q
  },
}

let POST: any
const env = { ...process.env }
before(() => {
  process.env.VERCEL_ENV = 'production'   // recording on: a paused request must still write nothing
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'
  // Redis configured, so lock / budget work moved ahead of the pause check would show up in the stub
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example'
  process.env.UPSTASH_REDIS_REST_TOKEN = 'x'
  fakeModule(path.join(process.cwd(), 'lib/ratelimit.ts'), {
    synthesisLimiter: { limit: async () => { limiterCalls++; return { success: true } } },
    rateLimitIP: () => 'hash', getClientIP: () => '203.0.113.9',
  })
  fakeModule(require.resolve('@supabase/supabase-js'), { createClient: () => fakeSupabase })
  fakeModule(require.resolve('@anthropic-ai/sdk'), { default: class { constructor() { anthropicMade++ } messages = { create() { throw new Error('no') } } } })
  const op = () => { redisOps++; return Promise.resolve(null) }
  fakeModule(require.resolve('@upstash/redis'), { Redis: { fromEnv() { redisTouched++; return { set: op, get: op, del: op, incr: op, expire: op, eval: op } } } })
  fakeModule(require.resolve('@sentry/nextjs'), { captureMessage() {}, captureException() {} })
  fakeModule(path.join(process.cwd(), 'lib/supabase/server.ts'), {
    createClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }),
  })
  ;({ POST } = require(path.join(process.cwd(), 'app/api/synthesis/generate/route.ts')))
})
after(() => { process.env = env })

const req = (body: Record<string, unknown>, retry = false) => ({
  json: async () => body,
  headers: new Headers({ 'user-agent': 'Mozilla/5.0 (Macintosh) Chrome/140.0', 'x-forwarded-for': '203.0.113.9', ...(retry ? { 'x-synthesis-retry': '1' } : {}) }),
})
const flagsOf = (rows: [string, boolean][]) => ({ data: rows.map(([flag_name, enabled]) => ({ flag_name, enabled })), error: null })

test('paused: off / missing / unreadable flag × auto, no trigger, busy retry → {paused:true}, nothing written or spent', async () => {
  const states = [
    flagsOf([['topic_synthesis', true], ['synthesis_autorun', false]]),
    flagsOf([['topic_synthesis', true]]),
    { data: null, error: { message: 'down' } },
  ]
  for (const state of states) {
    for (const [body, retry] of [[{ query: 'feline hypertension', trigger: 'auto' }, false], [{ query: 'feline hypertension' }, false], [{ query: 'feline hypertension', trigger: 'auto' }, true], [{ query: 'feline hypertension', trigger: 'cron' }, false]] as const) {
      flagResult = state
      writes.length = 0
      const res = await POST(req(body, retry))
      assert.equal(res.status, 200)
      assert.deepEqual(await res.json(), { paused: true }, JSON.stringify({ state, body, retry }))
      assert.deepEqual(writes, [])
    }
  }
  assert.equal(anthropicMade, 0)
  assert.equal(redisTouched, 0)
  assert.equal(redisOps, 0)
  assert.equal(limiterCalls, 0)
})

test('paused: a reader click or an explicit request passes the pause (its attempt is recorded)', async () => {
  for (const trigger of ['click', 'explicit']) {
    flagResult = flagsOf([['topic_synthesis', false], ['synthesis_autorun', false]])
    writes.length = 0
    const res = await POST(req({ query: 'feline hypertension', trigger }))
    assert.notDeepEqual(await res.json(), { paused: true })
    assert.equal(res.status, 503)   // topic_synthesis off in this stub: stops right after the attempt
    assert.deepEqual(writes, ['analytics_events:synthesis_attempt'])
  }
})

test('not paused: an automatic request goes through when synthesis_autorun is on', async () => {
  flagResult = flagsOf([['topic_synthesis', false], ['synthesis_autorun', true]])
  writes.length = 0
  const res = await POST(req({ query: 'feline hypertension', trigger: 'auto' }))
  assert.equal(res.status, 503)
  assert.deepEqual(writes, ['analytics_events:synthesis_attempt'])
})
