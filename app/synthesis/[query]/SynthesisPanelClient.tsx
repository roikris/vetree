'use client'

import { useEffect, useState } from 'react'
import { SynthesisPanel } from '@/components/synthesis/SynthesisPanel'
import { newUuid } from '@/lib/utils/uuid'

// A synthesis page the reader opened on purpose: an explicit request (served even while auto-run is paused), never E1.
// Automated browsers get nothing: an explicit request on an uncached topic is a paid Claude call.
export function SynthesisPanelClient({ query }: { query: string }) {
  const [searchId] = useState(() => newUuid())
  const [human, setHuman] = useState(false)
  // navigator is only known in the browser
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setHuman(navigator.webdriver !== true) }, [])
  if (!human) return null
  return <SynthesisPanel query={query} searchId={searchId} arm={null} trigger="explicit" e1SearchId={null} />
}
