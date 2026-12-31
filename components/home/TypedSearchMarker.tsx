'use client'

import { useEffect, useRef } from 'react'
import { currentAddress, markTypedSearch } from '@/lib/synthesis/e1'

/**
 * Rendered inside the landing page's plain GET search form (a server component): marks the submitted text as a typed
 * search just before the browser navigates, so the results page can enroll it in E1 (lib/synthesis/e1.ts). The form
 * still works without JavaScript — it is then simply not enrolled.
 */
export function TypedSearchMarker() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const form = ref.current?.closest('form')
    if (!form) return
    const onSubmit = () => {
      const input = form.elements.namedItem('search')
      if (input instanceof HTMLInputElement) {
        try { markTypedSearch(window.sessionStorage, input.value, currentAddress(window.location), false) } catch { /* storage unavailable */ }
      }
    }
    form.addEventListener('submit', onSubmit)
    return () => form.removeEventListener('submit', onSubmit)
  }, [])
  return <span ref={ref} hidden />
}
