import { ref, watch, computed } from 'vue'
import type { Ref } from 'vue'

import { useBrowserStore } from '@/stores/useBrowserStore'
import {
  getCommands,
  getBindingForCommand,
  formatKeyComboForDisplay,
} from '@/composables/useCommandRegistry'
import { fuzzyScore, recencyBoost, categoryWeight, ACTION_SCORE } from '@/utils/fuzzySearch'
import type { PaletteItem, PaletteCategory, PaletteCategoryGroup } from '@/types/palette'
import { PALETTE_CATEGORY_LABELS } from '@/types/palette'
import type { SessionMeta } from '@/types/browser'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DEBOUNCE_MS = 50
const MAX_RESULTS = 20
const MAX_RECENT_SESSIONS = 10

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

/**
 * Search composable for the command palette.
 *
 * Assembles searchable items from the browser store and command registry,
 * scores them against the query using the 5-tier fuzzy algorithm, applies
 * category weights and recency boost, and groups results by category.
 */
export function usePaletteSearch(query: Ref<string>) {
  const browserStore = useBrowserStore()

  const results = ref<PaletteItem[]>([])
  const groupedResults = ref<PaletteCategoryGroup[]>([])

  let debounceTimer: ReturnType<typeof setTimeout> | null = null

  // Watch query with manual debounce
  watch(
    query,
    (newQuery) => {
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer)
      }
      debounceTimer = setTimeout(() => {
        computeResults(newQuery)
      }, DEBOUNCE_MS)
    },
    { immediate: true },
  )

  /** Total result count for screen reader announcement. */
  const resultCount = computed(() => results.value.length)

  function computeResults(q: string) {
    const trimmed = q.trim()

    if (trimmed.length === 0) {
      buildEmptyQueryResults()
    } else {
      buildSearchResults(trimmed)
    }

    // Group results by category for display
    groupedResults.value = groupByCategory(results.value)
  }

  /**
   * Empty query: show recent sessions, then projects, then registry commands.
   */
  function buildEmptyQueryResults() {
    const items: PaletteItem[] = []

    // Recent sessions: all loaded sessions sorted by modified_at descending
    const allSessions = collectAllSessions()
    const recentSessions = allSessions
      .sort((a, b) => new Date(b.modified_at).getTime() - new Date(a.modified_at).getTime())
      .slice(0, MAX_RECENT_SESSIONS)

    for (const session of recentSessions) {
      const project = browserStore.projects.find((p) => p.id === session.project_id)
      items.push({
        id: `session-${session.id}`,
        label: session.last_prompt ?? 'Untitled session',
        hint: project?.display_name ?? '',
        category: 'recent',
        score: 2000, // High score to sort above everything else
        matchIndices: [],
        action: { type: 'select-session', session },
      })
    }

    // Projects
    for (const project of browserStore.projects) {
      const sessionCount = browserStore.sessions.get(project.id)?.length ?? 0
      items.push({
        id: `project-${project.id}`,
        label: project.display_name,
        hint: sessionCount > 0 ? `${sessionCount} sessions` : '',
        category: 'projects',
        score: 1000,
        matchIndices: [],
        action: { type: 'select-project', projectId: project.id },
      })
    }

    // Registry commands
    for (const [, cmd] of getCommands()) {
      const binding = getBindingForCommand(cmd.id)
      const hint = binding ? formatKeyComboForDisplay(binding) : ''
      items.push({
        id: `command-${cmd.id}`,
        label: cmd.label,
        hint,
        category: 'commands',
        score: 500,
        matchIndices: [],
        action: { type: 'execute-command', commandId: cmd.id },
      })
    }

    results.value = items
  }

  /**
   * Query-based search: score all items and rank them.
   */
  function buildSearchResults(q: string) {
    const scored: PaletteItem[] = []

    // Score projects
    for (const project of browserStore.projects) {
      const match = fuzzyScore(q, project.display_name)
      if (match === null) continue

      const isTracked = project.group_id !== null
      const isUntracked = project.group_id === null
      const weight = categoryWeight({ isTracked, isUntracked })
      const finalScore = match.baseScore + weight

      scored.push({
        id: `project-${project.id}`,
        label: project.display_name,
        hint:
          (browserStore.sessions.get(project.id)?.length ?? 0) > 0
            ? `${browserStore.sessions.get(project.id)!.length} sessions`
            : '',
        category: 'projects',
        score: finalScore,
        matchIndices: match.matchIndices,
        action: { type: 'select-project', projectId: project.id },
      })
    }

    // Score sessions
    const allSessions = collectAllSessions()
    for (const session of allSessions) {
      const searchText = session.last_prompt ?? ''
      if (searchText.length === 0) continue

      const match = fuzzyScore(q, searchText)
      if (match === null) continue

      const hoursSince = (Date.now() - new Date(session.modified_at).getTime()) / (1000 * 60 * 60)
      const isRecent = hoursSince < 24
      const weight = categoryWeight({ isRunning: false, isRecent })
      const recency = recencyBoost(session.modified_at)
      const finalScore = match.baseScore + weight + recency

      const project = browserStore.projects.find((p) => p.id === session.project_id)

      scored.push({
        id: `session-${session.id}`,
        label: searchText,
        hint: project?.display_name ?? '',
        category: 'sessions',
        score: finalScore,
        matchIndices: match.matchIndices,
        action: { type: 'select-session', session },
      })
    }

    // Score registry commands by label
    for (const [, cmd] of getCommands()) {
      const labelMatch = fuzzyScore(q, cmd.label)
      if (labelMatch === null) continue

      const binding = getBindingForCommand(cmd.id)
      const hint = binding ? formatKeyComboForDisplay(binding) : ''

      scored.push({
        id: `command-${cmd.id}`,
        label: cmd.label,
        hint,
        category: 'commands',
        score: ACTION_SCORE,
        matchIndices: labelMatch.matchIndices,
        action: { type: 'execute-command', commandId: cmd.id },
      })
    }

    // Sort by score descending, then by label alphabetically for ties
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return a.label.localeCompare(b.label)
    })

    results.value = scored.slice(0, MAX_RESULTS)
  }

  /**
   * Collect all loaded sessions from the browser store.
   */
  function collectAllSessions(): SessionMeta[] {
    const all: SessionMeta[] = []
    for (const [, sessionList] of browserStore.sessions) {
      all.push(...sessionList)
    }
    return all
  }

  /**
   * Group flat results into categories for display rendering.
   */
  function groupByCategory(items: PaletteItem[]): PaletteCategoryGroup[] {
    const categoryOrder: PaletteCategory[] = ['recent', 'sessions', 'projects', 'commands']
    const groups: PaletteCategoryGroup[] = []

    for (const cat of categoryOrder) {
      const catItems = items.filter((item) => item.category === cat)
      if (catItems.length > 0) {
        groups.push({
          category: cat,
          label: PALETTE_CATEGORY_LABELS[cat],
          items: catItems,
        })
      }
    }

    return groups
  }

  return {
    results,
    groupedResults,
    resultCount,
  }
}
