/** Fire-and-forget synthesis event from the browser (fields are filtered server-side: lib/analytics/synthesisDetail.ts) */
export function sendSynthesisEvent(eventName: string, detail: Record<string, unknown>, keepalive = false): void {
  if (typeof navigator !== 'undefined' && navigator.webdriver) return   // automated browsers are never readers
  fetch('/api/analytics/event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event_name: eventName, detail }),
    keepalive,
  }).catch(() => { /* best effort */ })
}
