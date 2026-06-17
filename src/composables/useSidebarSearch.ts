import { ref, computed } from 'vue'
import type { Ref, ComputedRef } from 'vue'

import type { ProjectRecord, GroupRecord } from '@/types/browser'

/**
 * Sidebar search composable — filters projects and groups by query string.
 *
 * Provides real-time filtering, match highlighting, and path abbreviation
 * for the sidebar tree view.
 */
export function useSidebarSearch(projects: Ref<ProjectRecord[]>, groups: Ref<GroupRecord[]>) {
  /** Current search query text. */
  const searchQuery = ref('')

  /** IDs of groups whose name matches the query. */
  const matchedGroupIds: ComputedRef<Set<string>> = computed(() => {
    const q = searchQuery.value.toLowerCase()
    if (!q) return new Set()
    const ids = new Set<string>()
    for (const g of groups.value) {
      if (g.name.toLowerCase().includes(q)) {
        ids.add(g.id)
      }
    }
    // Also match "ungrouped"
    if ('ungrouped'.includes(q)) {
      ids.add('__ungrouped__')
    }
    return ids
  })

  /** Filtered projects based on search query. */
  const filteredProjects: ComputedRef<ProjectRecord[]> = computed(() => {
    const q = searchQuery.value.toLowerCase()
    if (!q) return projects.value

    return projects.value.filter((p) => {
      const nameMatch = p.display_name.toLowerCase().includes(q)
      const pathMatch = p.path.toLowerCase().includes(q)
      const groupMatch = p.group_id
        ? matchedGroupIds.value.has(p.group_id)
        : matchedGroupIds.value.has('__ungrouped__')
      return nameMatch || pathMatch || groupMatch
    })
  })

  /** Whether the search is active (has query text). */
  const isSearchActive: ComputedRef<boolean> = computed(() => searchQuery.value.length > 0)

  /** Count of filtered results. */
  const resultCount: ComputedRef<number> = computed(() => filteredProjects.value.length)

  /** Clear the search query. */
  function clearSearch(): void {
    searchQuery.value = ''
  }

  return {
    searchQuery,
    filteredProjects,
    isSearchActive,
    resultCount,
    clearSearch,
  }
}

/**
 * Highlight the first occurrence of `query` in `text` with a `<mark>` tag.
 *
 * Returns the original text escaped for HTML if no match.
 * Case-insensitive matching.
 */
export function highlightMatch(text: string, query: string): string {
  if (!query) return escapeHtml(text)
  const lower = text.toLowerCase()
  const ql = query.toLowerCase()
  const idx = lower.indexOf(ql)
  if (idx === -1) return escapeHtml(text)
  return (
    escapeHtml(text.slice(0, idx)) +
    '<mark>' +
    escapeHtml(text.slice(idx, idx + query.length)) +
    '</mark>' +
    escapeHtml(text.slice(idx + query.length))
  )
}

/**
 * Abbreviate a file path for sidebar display.
 *
 * Paths longer than 40 characters are truncated to the last 37 characters
 * with a leading `...` prefix.
 */
export function abbreviatePath(path: string): string {
  if (path.length <= 40) return path
  return '...' + path.slice(-37)
}

/** Escape HTML special characters. */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
