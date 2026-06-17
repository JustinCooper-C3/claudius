import { WebglAddon } from '@xterm/addon-webgl'

import { useTerminalStore } from '@/stores/useTerminalStore'
import { createLogger } from '@/utils/logger'

import type { IDisposable, Terminal } from '@xterm/xterm'
import type { RendererMode } from '@/types/terminal'

const log = createLogger('terminal:renderer')

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Maximum live WebGL contexts across all panes (design Key Decision 14):
 * deterministic, and safely under Chromium's ~16-context page cap.
 */
export const WEBGL_BUDGET = 8

/** Why a pane changed renderer mode (logged with every transition). */
type RendererCause = 'register' | 'focus' | 'budget' | 'contextlost' | 'dispose' | 'move'

// ---------------------------------------------------------------------------
// Module-level singleton state
// ---------------------------------------------------------------------------

interface PaneRendererEntry {
  term: Terminal
  /** Loaded WebGL addon while promoted, null while on the DOM renderer. */
  addon: WebglAddon | null
  /** Subscription to the addon's context-loss event. */
  contextLossListener: IDisposable | null
  /**
   * Permanent exclusion from promotion after `webglcontextlost` or a failed
   * addon load (Key Decision 8). Cleared only by re-registration
   * (respawn/close).
   */
  contextLost: boolean
  /** Monotonic focus sequence; higher means more recently focused (LRU key). */
  lastFocusSeq: number
  /** True between `demoteForMove` and `restoreAfterMove` for promoted panes. */
  promotedBeforeMove: boolean
}

const entries = new Map<string, PaneRendererEntry>()
let focusSeq = 0

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function promotedCount(): number {
  let count = 0
  for (const entry of entries.values()) {
    if (entry.addon !== null) count += 1
  }
  return count
}

/** Updates the store's `rendererMode`, skipping records that no longer exist. */
function setStoreMode(leafId: string, mode: RendererMode): void {
  const store = useTerminalStore()
  if (!store.panes.has(leafId)) return
  store.setRendererMode(leafId, mode)
}

function paneIdFor(leafId: string): string | null {
  return useTerminalStore().panes.get(leafId)?.paneId ?? null
}

function logBudgetSnapshot(): void {
  log.debug('budget snapshot', {
    promoted: promotedCount(),
    registered: entries.size,
    budget: WEBGL_BUDGET,
  })
}

/** Disposes a pane's WebGL addon, freeing its context (R-004.6). */
function demote(leafId: string, entry: PaneRendererEntry, cause: RendererCause): void {
  if (entry.addon === null) return
  entry.contextLossListener?.dispose()
  entry.contextLossListener = null
  entry.addon.dispose()
  entry.addon = null
  setStoreMode(leafId, 'dom')
  log.info('pane demoted to dom renderer', { leafId, paneId: paneIdFor(leafId), cause })
  logBudgetSnapshot()
}

/**
 * Runtime context loss (R-004.3): dispose the addon and permanently exclude
 * the pane from promotion until respawn or close (Key Decision 8). Buffer
 * contents live in xterm core and are unaffected.
 */
function handleContextLoss(leafId: string): void {
  const entry = entries.get(leafId)
  if (entry === undefined) return
  log.warn('webgl context lost', { leafId, paneId: paneIdFor(leafId) })
  demote(leafId, entry, 'contextlost')
  entry.contextLost = true
}

/**
 * Promotes a pane to WebGL when allowed: under budget, or by demoting the
 * least-recently-focused promoted pane when this pane outranks it (R-004.2,
 * demote-before-promote).
 */
function tryPromote(leafId: string, cause: RendererCause): void {
  const entry = entries.get(leafId)
  if (entry === undefined || entry.addon !== null || entry.contextLost) return

  if (promotedCount() >= WEBGL_BUDGET) {
    let lruLeafId: string | null = null
    let lruEntry: PaneRendererEntry | null = null
    for (const [id, candidate] of entries.entries()) {
      if (candidate.addon === null) continue
      if (candidate.lastFocusSeq >= entry.lastFocusSeq) continue
      if (lruEntry === null || candidate.lastFocusSeq < lruEntry.lastFocusSeq) {
        lruLeafId = id
        lruEntry = candidate
      }
    }
    if (lruEntry === null || lruLeafId === null) {
      log.debug('promotion skipped, budget exhausted by more recent panes', { leafId, cause })
      return
    }
    demote(lruLeafId, lruEntry, 'budget')
  }

  try {
    const addon = new WebglAddon()
    entry.contextLossListener = addon.onContextLoss(() => handleContextLoss(leafId))
    entry.term.loadAddon(addon)
    entry.addon = addon
  } catch (error: unknown) {
    // Treat construction/load failure like context loss: permanent DOM for
    // this pane, so an unavailable WebGL2 environment cannot thrash.
    entry.contextLossListener?.dispose()
    entry.contextLossListener = null
    entry.contextLost = true
    setStoreMode(leafId, 'dom')
    log.warn('webgl addon load failed, pane stays on dom renderer', {
      leafId,
      error: String(error),
    })
    return
  }

  setStoreMode(leafId, 'webgl')
  log.info('pane promoted to webgl renderer', { leafId, paneId: paneIdFor(leafId), cause })
  logBudgetSnapshot()
}

// ---------------------------------------------------------------------------
// Public composable
// ---------------------------------------------------------------------------

/**
 * Module-level WebGL context budget manager (design Section 8).
 *
 * Allocates up to {@link WEBGL_BUDGET} WebGL contexts across panes with an
 * LRU-by-last-focus policy: the focused pane always wins, the
 * least-recently-focused promoted pane demotes first, and demoted panes fall
 * back to xterm's DOM renderer automatically (R-004.1, R-004.2). The
 * deprecated canvas addon is never used. Hidden panes keep their renderer
 * state; demotion is driven only by budget pressure and context loss.
 */
export function useTerminalRenderer() {
  /**
   * Registers a pane's terminal and promotes it if the budget allows. The
   * terminal must already be `open()`ed (the WebGL addon needs a canvas).
   * Re-registering after respawn clears a previous context-loss exclusion.
   */
  function register(leafId: string, term: Terminal): void {
    if (entries.has(leafId)) {
      log.warn('pane already registered, ignoring', { leafId })
      return
    }
    focusSeq += 1
    entries.set(leafId, {
      term,
      addon: null,
      contextLossListener: null,
      contextLost: false,
      lastFocusSeq: focusSeq,
      promotedBeforeMove: false,
    })
    setStoreMode(leafId, 'dom')
    tryPromote(leafId, 'register')
  }

  /** Releases a pane's context (if any) and forgets it (R-004.6). */
  function unregister(leafId: string): void {
    const entry = entries.get(leafId)
    if (entry === undefined) {
      log.debug('unregister no-op, pane not registered', { leafId })
      return
    }
    demote(leafId, entry, 'dispose')
    entries.delete(leafId)
  }

  /** Records focus and promotes the pane, demoting an LRU pane if needed. */
  function notifyFocused(leafId: string): void {
    const entry = entries.get(leafId)
    if (entry === undefined) return
    focusSeq += 1
    entry.lastFocusSeq = focusSeq
    tryPromote(leafId, 'focus')
  }

  /**
   * Disposes the WebGL addon ahead of a host-element reparenting (Key
   * Decision 3): moving a live canvas in the DOM would lose its context.
   */
  function demoteForMove(leafId: string): void {
    const entry = entries.get(leafId)
    if (entry === undefined) return
    if (entry.addon !== null) {
      demote(leafId, entry, 'move')
      entry.promotedBeforeMove = true
    }
  }

  /** Re-promotes a pane demoted by {@link demoteForMove} after the move. */
  function restoreAfterMove(leafId: string): void {
    const entry = entries.get(leafId)
    if (entry === undefined) return
    if (entry.promotedBeforeMove) {
      entry.promotedBeforeMove = false
      tryPromote(leafId, 'move')
    }
  }

  /** Disposes every addon and clears all state (test isolation). */
  function _resetForTesting(): void {
    for (const entry of entries.values()) {
      entry.contextLossListener?.dispose()
      entry.addon?.dispose()
      entry.addon = null
      entry.contextLossListener = null
    }
    entries.clear()
    focusSeq = 0
    log.debug('renderer budget reset for testing')
  }

  return {
    register,
    unregister,
    notifyFocused,
    demoteForMove,
    restoreAfterMove,
    _resetForTesting,
  }
}
