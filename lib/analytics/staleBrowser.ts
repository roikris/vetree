import { trafficClassForIP } from './datacenter'

// analytics-004 (Roi 2026-11-29): a residential-proxy bot fleet (2026-11-23 →) sends ordinary-looking desktop UAs of
// Chrome 118–120 / Firefox 120–121 — two years old, while real browsers update themselves. Neither the crawler list
// (bot_name) nor the hosting-range lookup catches it. Tested boundary (production, 2026-11-29): of the surge, 726 / 864
// views; signed-in human views since Sep 1, 0 / 314; signed-out Google arrivals Sep 1 – Nov 27, 11 / 1,071 — real
// people on legacy desktops (Windows 7 Chrome 109, ChromeOS 103, Firefox ESR 115), an accepted trade-off: signed-in
// readers are never hidden, and "Include likely automated" shows the rest.
//
// FIXED on purpose (Chrome moved to two-week releases with 153, so a date-based estimate drifts): as real browsers
// update, a fixed number only gets more lenient. Review by 2027-06-01 — raising it is a new decision with a fresh
// false-positive test.
export const STALE_BROWSER_MAX_MAJOR = 133

// Phone / tablet browsers are never judged: Samsung Internet and some in-app browsers report a frozen Chrome version.
const MOBILE = /Mobile|Android|iPhone|iPad/i
// 1–4 digits not followed by another digit: an absurd token (Chrome/9999999999) matches nothing → not stale.
const MAJOR = /(?:Chrome|Firefox)\/(\d{1,4})(?!\d)/

/** A desktop Chrome / Firefox (or a Chromium fork carrying Chrome/N) at major ≤ STALE_BROWSER_MAX_MAJOR. */
export function isStaleDesktopBrowser(userAgent: string | null | undefined): boolean {
  if (!userAgent || MOBILE.test(userAgent)) return false
  const m = MAJOR.exec(userAgent)
  return m !== null && Number(m[1]) <= STALE_BROWSER_MAX_MAJOR
}

/**
 * traffic_class for a request that is not a known crawler: 'datacenter:<provider>' for a hosting-network IP (more
 * specific, wins), else 'suspected_fleet' for a stale desktop browser, else null. An estimate, never bot_name.
 */
export function trafficClassFor(ip: string | null | undefined, userAgent: string | null | undefined): string | null {
  return trafficClassForIP(ip) ?? (isStaleDesktopBrowser(userAgent) ? 'suspected_fleet' : null)
}
