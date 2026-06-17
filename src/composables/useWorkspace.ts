import { reactive } from 'vue'

import { createLogger } from '@/utils/logger'

import type { TabEntry } from '@/types/workspace'
import type { SessionMeta } from '@/types/browser'

const log = createLogger('composables:useWorkspace')

/** Options for opening a new tab. */
export interface OpenTabOptions {
  sessionId?: string | null
  sessionMeta?: SessionMeta | null
  pinned?: boolean
}

// Module-level reactive state for singleton behavior (design decision #5).
// All consumers share the same Maps via the composable function.
const tabsByContext = reactive(new Map<string, TabEntry[]>())
const activeTabByContext = reactive(new Map<string, string | null>())
const lastClosedByContext = reactive(new Map<string, TabEntry | null>())

function ensureContext(contextId: string): void {
  if (!tabsByContext.has(contextId)) {
    tabsByContext.set(contextId, [])
    activeTabByContext.set(contextId, null)
    lastClosedByContext.set(contextId, null)
  }
}

/**
 * Composable for managing workspace tab state.
 *
 * Manages per-context open tabs, active tab selection, ordering,
 * and single-level undo for closed tabs. Pure frontend state --
 * no IPC calls.
 *
 * Uses module-level reactive Maps so all consumers share the same
 * singleton state.
 *
 * All operations are keyed on `tabId` (stable local UUID), not `sessionId`.
 */
export function useWorkspace() {
  /**
   * Open a tab. If a tab with the same `tabId` already exists in the
   * context, focuses it instead of creating a duplicate. Otherwise
   * appends a new tab and sets it as active.
   */
  function openTab(contextId: string, tabId: string, options: OpenTabOptions = {}): void {
    ensureContext(contextId)
    const tabs = tabsByContext.get(contextId)!
    const existing = tabs.find((t) => t.tabId === tabId)

    if (existing) {
      log.debug('tab already open, focusing', { contextId, tabId })
      activeTabByContext.set(contextId, tabId)
      return
    }

    const entry: TabEntry = {
      tabId,
      sessionId: options.sessionId ?? null,
      sessionMeta: options.sessionMeta ?? null,
      pinned: options.pinned ?? true,
    }
    tabs.push(entry)
    activeTabByContext.set(contextId, tabId)
    log.info('tab opened', { contextId, tabId, pinned: entry.pinned })
  }

  /**
   * Close a tab by tabId. If it was the active tab, activates the nearest
   * neighbor (prefer right, fallback left). Stores the closed tab
   * for single-level undo via reopenLastClosed.
   */
  function closeTab(contextId: string, tabId: string): void {
    ensureContext(contextId)
    const tabs = tabsByContext.get(contextId)!
    const index = tabs.findIndex((t) => t.tabId === tabId)

    if (index === -1) {
      log.debug('close no-op, tab not found', { contextId, tabId })
      return
    }

    const [removed] = tabs.splice(index, 1)
    lastClosedByContext.set(contextId, removed)

    // If the closed tab was active, pick a neighbor
    if (activeTabByContext.get(contextId) === tabId) {
      if (tabs.length === 0) {
        activeTabByContext.set(contextId, null)
      } else if (index < tabs.length) {
        // Right neighbor exists (same index after splice)
        activeTabByContext.set(contextId, tabs[index].tabId)
      } else {
        // No right neighbor, fall back to left
        activeTabByContext.set(contextId, tabs[index - 1].tabId)
      }
    }

    log.info('tab closed', { contextId, tabId })
  }

  /**
   * Set a tab as the active tab in its context by tabId.
   * No-op if the tab is not open in the context.
   */
  function focusTab(contextId: string, tabId: string): void {
    ensureContext(contextId)
    const tabs = tabsByContext.get(contextId)!
    const exists = tabs.some((t) => t.tabId === tabId)

    if (!exists) {
      log.debug('focus no-op, tab not found', { contextId, tabId })
      return
    }

    activeTabByContext.set(contextId, tabId)
    log.debug('tab focused', { contextId, tabId })
  }

  /**
   * Move a tab from one position to another within the same context.
   * Preserves active tab selection.
   */
  function reorderTabs(contextId: string, fromIndex: number, toIndex: number): void {
    ensureContext(contextId)
    const tabs = tabsByContext.get(contextId)!

    if (
      fromIndex < 0 ||
      fromIndex >= tabs.length ||
      toIndex < 0 ||
      toIndex >= tabs.length ||
      fromIndex === toIndex
    ) {
      log.debug('reorder no-op, invalid indices', { contextId, fromIndex, toIndex })
      return
    }

    const [moved] = tabs.splice(fromIndex, 1)
    tabs.splice(toIndex, 0, moved)
    log.debug('tabs reordered', { contextId, fromIndex, toIndex })
  }

  /**
   * Reopen the last closed tab in a context (single-level undo).
   * Appends the tab and makes it active. No-op if nothing was closed.
   */
  function reopenLastClosed(contextId: string): void {
    ensureContext(contextId)
    const lastClosed = lastClosedByContext.get(contextId)

    if (!lastClosed) {
      log.debug('reopen no-op, no last closed tab', { contextId })
      return
    }

    const tabs = tabsByContext.get(contextId)!

    // Prevent duplicate if somehow already open
    if (tabs.some((t) => t.tabId === lastClosed.tabId)) {
      log.debug('reopen no-op, tab already open', { contextId, tabId: lastClosed.tabId })
      lastClosedByContext.set(contextId, null)
      return
    }

    tabs.push(lastClosed)
    activeTabByContext.set(contextId, lastClosed.tabId)
    lastClosedByContext.set(contextId, null)
    log.info('tab reopened', { contextId, tabId: lastClosed.tabId })
  }

  /**
   * Get the ordered tab array for a context. Returns an empty array
   * if the context has no tabs. The returned array is reactive.
   */
  function getTabsForContext(contextId: string): TabEntry[] {
    ensureContext(contextId)
    return tabsByContext.get(contextId)!
  }

  /**
   * Get the active tab entry for a context, or null if no tab is active.
   */
  function getActiveTab(contextId: string): TabEntry | null {
    ensureContext(contextId)
    const activeId = activeTabByContext.get(contextId)
    if (!activeId) return null

    const tabs = tabsByContext.get(contextId)!
    return tabs.find((t) => t.tabId === activeId) ?? null
  }

  /**
   * Find a tab by its sessionId across all tabs in a context.
   * Returns the TabEntry if found, null otherwise.
   * Used for event routing — looking up which tab owns a given session.
   */
  function findTabBySessionId(contextId: string, sessionId: string): TabEntry | null {
    if (!tabsByContext.has(contextId)) return null
    return tabsByContext.get(contextId)!.find((t) => t.sessionId === sessionId) ?? null
  }

  /**
   * Get the single unpinned (preview) tab in a context, or null if none exists.
   * By convention there is at most one unpinned tab per context.
   */
  function getUnpinnedTab(contextId: string): TabEntry | null {
    if (!tabsByContext.has(contextId)) return null
    return tabsByContext.get(contextId)!.find((t) => !t.pinned) ?? null
  }

  /**
   * Replace the existing unpinned tab in-place with new content.
   * If no unpinned tab exists, this is a no-op and returns false.
   * The new tab inherits the position of the old one in the tab array.
   */
  function replaceUnpinnedTab(
    contextId: string,
    tabId: string,
    options: OpenTabOptions = {},
  ): boolean {
    ensureContext(contextId)
    const tabs = tabsByContext.get(contextId)!
    const index = tabs.findIndex((t) => !t.pinned)

    if (index === -1) {
      log.debug('replaceUnpinnedTab no-op, no unpinned tab', { contextId })
      return false
    }

    const oldTab = tabs[index]
    const newEntry: TabEntry = {
      tabId,
      sessionId: options.sessionId ?? null,
      sessionMeta: options.sessionMeta ?? null,
      pinned: options.pinned ?? false,
    }

    tabs[index] = newEntry

    // If the old unpinned tab was active, activate the new one
    if (activeTabByContext.get(contextId) === oldTab.tabId) {
      activeTabByContext.set(contextId, tabId)
    }

    log.info('unpinned tab replaced', { contextId, oldTabId: oldTab.tabId, newTabId: tabId })
    return true
  }

  /**
   * Check whether a session is open as a tab in a given context.
   * Used for sidebar open-in-tab indicator.
   */
  function isSessionOpenInContext(contextId: string, sessionId: string): boolean {
    if (!tabsByContext.has(contextId)) return false
    return tabsByContext.get(contextId)!.some((t) => t.sessionId === sessionId)
  }

  /**
   * Reset all workspace state. Primarily for testing.
   */
  function _reset(): void {
    tabsByContext.clear()
    activeTabByContext.clear()
    lastClosedByContext.clear()
  }

  return {
    // Operations
    openTab,
    closeTab,
    focusTab,
    reorderTabs,
    reopenLastClosed,
    replaceUnpinnedTab,

    // Queries
    getTabsForContext,
    getActiveTab,
    findTabBySessionId,
    getUnpinnedTab,
    isSessionOpenInContext,

    // Testing
    _reset,
  }
}
