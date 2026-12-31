'use client'

import { createContext, useContext } from 'react'
import type { E1Search } from '@/lib/synthesis/e1'

/**
 * The enrolled E1 search the results below belong to (null = not enrolled). Provided by SynthesisWrapper around the
 * search results; read by ProgressiveResults, which passes the search_id to the result links (synthesis-001). The
 * Grove view fetches its own feed and is never tagged.
 */
export const E1SearchContext = createContext<E1Search | null>(null)

export function useE1Search(): E1Search | null {
  return useContext(E1SearchContext)
}
