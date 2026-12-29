import type { ParsedFilters } from '@/types/search'
import { defaultQuickFilterFor } from '@/lib/utils/species'

/** A search with nothing but its default species filter — the searches that are logged, and enrolled in E1 */
export function isUnfilteredSearch(filters: ParsedFilters): boolean {
  return filters.quickFilter === defaultQuickFilterFor(filters.search.trim()) &&
    filters.labels.length === 0 && filters.evidence.length === 0 && filters.journals.length === 0
}
