'use client'

import { useState } from 'react'
import { clearFeatureFlagsCache } from '@/lib/hooks/useFeatureFlags'

/** The E1 pause switch: feature flag synthesis_autorun (migration 097), via the admin feature-flags route */
export function AutorunToggle({ initialEnabled, flagExists }: { initialEnabled: boolean; flagExists: boolean }) {
  const [enabled, setEnabled] = useState(initialEnabled)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!flagExists) {
    return <p className="text-sm text-red-600">The synthesis_autorun flag is missing (migration 097 not applied) — auto-run is paused everywhere.</p>
  }

  const flip = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/feature-flags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flag_name: 'synthesis_autorun', enabled: !enabled }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      setEnabled(!enabled)
      clearFeatureFlagsCache()
    } catch (e) {
      setError(`Could not change it (${e instanceof Error ? e.message : 'error'}) — nothing changed.`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center gap-3 text-sm">
      <span>Auto-run is <strong>{enabled ? 'ON (E1 running)' : 'PAUSED'}</strong></span>
      <button
        type="button"
        onClick={flip}
        disabled={busy}
        className="px-3 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-50"
      >
        {busy ? 'Saving…' : enabled ? 'Pause auto-run' : 'Resume auto-run'}
      </button>
      {error && <span className="text-red-600">{error}</span>}
    </div>
  )
}
