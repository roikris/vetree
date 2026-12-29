'use client'

import { useState } from 'react'
import { SynthesisPanel } from '@/components/synthesis/SynthesisPanel'

// A synthesis page the reader opened on purpose: an explicit request (served even while auto-run is paused), never E1
export function SynthesisPanelClient({ query }: { query: string }) {
  const [searchId] = useState(() => crypto.randomUUID())
  return <SynthesisPanel query={query} searchId={searchId} arm={null} trigger="explicit" e1SearchId={null} />
}
