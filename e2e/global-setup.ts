import { request, type FullConfig } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * Preview deployments are behind Vercel Deployment Protection: they share the production database,
 * so nobody outside CI may reach them. Production is behind Vercel Bot Protection (sec-005), which
 * challenges headless browsers. CI holds VERCEL_AUTOMATION_BYPASS_SECRET for both.
 *
 * The secret is sent exactly once, here, to the tested origin only (a preview, or exactly https://vetree.app). Vercel answers with a redirect
 * carrying a bypass cookie for the preview host, saved as the tests' storageState. The secret is
 * never set as a global header: Playwright's extraHTTPHeaders go to EVERY origin a page contacts
 * (Supabase auth, third-party scripts), which would leak a credential that bypasses protection
 * project-wide.
 */
export const BYPASS_STATE = 'playwright/.auth/vercel-bypass.json'

export default async function globalSetup(_config: FullConfig) {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
  const baseURL = process.env.SMOKE_BASE_URL
  if (!secret || !baseURL) return

  // Only ever for a Vercel preview host or the production origin itself — never another domain or localhost
  const url = new URL(baseURL)
  const isPreview = url.protocol === 'https:' && url.hostname.endsWith('.vercel.app')
  const isProduction = url.origin === 'https://vetree.app'
  if (!isPreview && !isProduction) {
    throw new Error(`Refusing to send the Vercel bypass secret to ${url.origin} (not a *.vercel.app preview or https://vetree.app)`)
  }
  const host = url.hostname

  // Playwright's request errors carry a call log with the request headers, and the JSON report (uploaded as an
  // artifact, outside GitHub's log masking) records them — so a failure becomes a fresh, credential-free error.
  const exchange = await request.newContext()
  let res
  try {
    res = await exchange.get(new URL('/', url).toString(), {
      headers: { 'x-vercel-protection-bypass': secret, 'x-vercel-set-bypass-cookie': 'true' },
      maxRedirects: 0,   // Vercel answers with a redirect that sets the cookie; no need to follow it
    })
  } catch {
    await exchange.dispose()
    throw new Error(`Bypass cookie exchange with ${host} failed (network error; details withheld — they include the secret)`)
  }
  const state = await exchange.storageState()
  await exchange.dispose()

  // Keep only cookies for exactly the tested host, host-only (no leading dot → no subdomains)
  state.cookies = state.cookies
    .filter(c => c.domain.replace(/^\./, '') === host)
    .map(c => ({ ...c, domain: host }))
  state.origins = []
  if (state.cookies.length === 0 && isProduction && res.status() === 200) {
    // Production has no Deployment Protection: Vercel answers 200 and sets no cookie when nothing stands in the way
    // (Bot Protection on Log). Run without one. If Bot Protection challenges headless Chrome later, the tests fail
    // loudly on the challenge page — that is the post-cutover check (sec-005), not something to hide here.
    console.log(`No bypass cookie needed for ${host} (HTTP 200, nothing to bypass) — running without one`)
    mkdirSync(dirname(BYPASS_STATE), { recursive: true })
    writeFileSync(BYPASS_STATE, JSON.stringify({ cookies: [], origins: [] }))
    return
  }
  if (state.cookies.length === 0) {
    throw new Error(`Vercel set no bypass cookie for ${host} (HTTP ${res.status()}) — check VERCEL_AUTOMATION_BYPASS_SECRET`)
  }

  // Prove the cookie alone (no secret) opens the preview
  const check = await request.newContext({ storageState: state })
  let ok
  try {
    ok = await check.get(new URL('/', url).toString(), { maxRedirects: 0 })
  } catch {
    throw new Error(`Bypass cookie check on ${host} failed (network error; details withheld — they include the cookie)`)
  } finally {
    await check.dispose()
  }
  if (ok.status() !== 200) {
    throw new Error(`${host} returned HTTP ${ok.status()} with the bypass cookie — protection bypass is not working`)
  }

  mkdirSync(dirname(BYPASS_STATE), { recursive: true })
  writeFileSync(BYPASS_STATE, JSON.stringify(state))
}
