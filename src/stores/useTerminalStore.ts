import { computed, ref } from 'vue'

import { defineStore } from 'pinia'

import { invokeListStaleProjects } from '@/ipc/browser'
import { invokeGetSetting, invokeSaveSetting } from '@/ipc/settings'
import { createLogger } from '@/utils/logger'
import {
  materializeLayout,
  parsePersistedLayout,
  projectNameFromPath,
  serializeLayout,
} from '@/utils/terminalLayout'

import type { PaneId } from '@/types/generated'
import type {
  LayoutNode,
  LeafNode,
  PaneBinding,
  PaneRecord,
  RendererMode,
  SplitDirection,
  SplitNode,
} from '@/types/terminal'

const log = createLogger('terminal:grid')
const layoutLog = createLogger('terminal:layout')

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Settings-store key for the persisted layout (design Section 9). */
const TERMINAL_LAYOUT_KEY = 'terminalLayout'

/** Pane count above which the soft rendering-pressure warning shows (R-002.7). */
const SOFT_WARNING_THRESHOLD = 12

/** Debounce for persisting splitter-resize size changes (R-006.1). */
const RESIZE_PERSIST_DEBOUNCE_MS = 500

// ---------------------------------------------------------------------------
// Pure tree helpers
// ---------------------------------------------------------------------------

function collectLeafIds(node: LayoutNode | null, out: string[]): void {
  if (node === null) return
  if (node.type === 'leaf') {
    out.push(node.leafId)
    return
  }
  for (const child of node.children) collectLeafIds(child, out)
}

/** Finds the split node directly containing the given leaf, with its index. */
function findParentSplit(
  node: LayoutNode,
  leafId: string,
): { parent: SplitNode; index: number } | null {
  if (node.type === 'leaf') return null
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i]
    if (child.type === 'leaf' && child.leafId === leafId) return { parent: node, index: i }
    if (child.type === 'split') {
      const found = findParentSplit(child, leafId)
      if (found !== null) return found
    }
  }
  return null
}

/** Finds a split node by its `nodeId`. */
function findSplitNode(node: LayoutNode | null, nodeId: string): SplitNode | null {
  if (node === null || node.type === 'leaf') return null
  if (node.nodeId === nodeId) return node
  for (const child of node.children) {
    const found = findSplitNode(child, nodeId)
    if (found !== null) return found
  }
  return null
}

/**
 * Removes one leaf from the tree, redistributing sibling sizes proportionally
 * and collapsing single-child split nodes into their child (R-002.4).
 *
 * Untouched subtrees keep their object identity (and thus their stable Vue
 * keys), so sibling panes never remount on a close (R-002.2).
 */
function pruneLeaf(node: LayoutNode, leafId: string): LayoutNode | null {
  if (node.type === 'leaf') return node.leafId === leafId ? null : node

  const children: LayoutNode[] = []
  const sizes: number[] = []
  let changed = false
  node.children.forEach((child, i) => {
    const kept = pruneLeaf(child, leafId)
    if (kept === null) {
      changed = true
      return
    }
    if (kept !== child) changed = true
    children.push(kept)
    sizes.push(node.sizes[i])
  })

  if (!changed) return node
  if (children.length === 0) return null
  if (children.length === 1) return children[0]

  const total = sizes.reduce((sum, s) => sum + s, 0)
  const redistributed =
    total > 0 ? sizes.map((s) => (s / total) * 100) : sizes.map(() => 100 / sizes.length)

  return { ...node, children, sizes: redistributed }
}

/**
 * Canonicalizes a project path the way the browser registry does: forward
 * slashes, uppercased drive letter, no trailing slash. Comparison against
 * `ProjectRecord.canonical_path` is done case-insensitively (Windows).
 */
function canonicalizePath(path: string): string {
  let result = path.replace(/\\/g, '/')
  if (/^[a-z]:/i.test(result)) result = result[0].toUpperCase() + result.slice(1)
  return result.replace(/\/+$/, '')
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/**
 * Terminal grid store: the serializable half of the ADR-014 pane split.
 *
 * Owns the recursive split-tree layout, per-leaf `PaneRecord`s, focus
 * tracking, the soft pane-count warning, and layout persistence (settings key
 * `terminalLayout`). Live, non-serializable objects (xterm `Terminal`,
 * addons, output Channels) belong to `TerminalPaneController`, never here.
 */
export const useTerminalStore = defineStore('terminal', () => {
  // State

  /** Root of the recursive split tree, or null for the empty grid. */
  const root = ref<LayoutNode | null>(null)

  /** Pane records keyed by leaf id (R-007.5 observability surface). */
  const panes = ref<Map<string, PaneRecord>>(new Map())

  /** The single focused leaf, or null when no panes exist (R-002.5). */
  const focusedLeafId = ref<string | null>(null)

  /** True after the user dismisses the soft warning; re-armed on re-crossing. */
  const warningDismissed = ref(false)

  // Getters

  /** Depth-first leaf order: the canonical pane order for focus traversal. */
  const leafIdsInOrder = computed<string[]>(() => {
    const out: string[] = []
    collectLeafIds(root.value, out)
    return out
  })

  /** Number of pane leaves in the tree. */
  const paneCount = computed(() => leafIdsInOrder.value.length)

  /** The focused pane's record, or null. */
  const focusedPane = computed<PaneRecord | null>(() =>
    focusedLeafId.value !== null ? (panes.value.get(focusedLeafId.value) ?? null) : null,
  )

  /** Soft rendering-pressure warning visibility (R-002.7). */
  const showSoftWarning = computed(
    () => paneCount.value > SOFT_WARNING_THRESHOLD && !warningDismissed.value,
  )

  /** True while any restored placeholder pane exists (start-all bar trigger). */
  const hasPlaceholders = computed(() => {
    for (const record of panes.value.values()) {
      if (record.status === 'placeholder') return true
    }
    return false
  })

  // Internal helpers

  function makeRecord(leafId: string, binding: PaneBinding, projectName?: string): PaneRecord {
    return {
      leafId,
      paneId: null,
      status: 'spawning',
      binding: { ...binding },
      projectName: projectName ?? projectNameFromPath(binding.projectPath),
      exitCode: null,
      errorMessage: null,
      rendererMode: 'dom',
      cwdMissing: false,
    }
  }

  /**
   * Inserts `newLeaf` beside the target leaf along `direction`: a sibling
   * insert at half the target's size when the parent split already runs in
   * that direction, otherwise the target wraps into a new 50/50 split node.
   */
  function insertLeafBeside(
    targetLeafId: string,
    direction: SplitDirection,
    newLeaf: LeafNode,
  ): void {
    const current = root.value
    if (current === null) {
      root.value = newLeaf
      return
    }

    if (current.type === 'leaf' && current.leafId === targetLeafId) {
      root.value = {
        type: 'split',
        nodeId: crypto.randomUUID(),
        direction,
        sizes: [50, 50],
        children: [current, newLeaf],
      }
      return
    }

    const found = findParentSplit(current, targetLeafId)
    if (found === null) {
      // Target vanished between lookup and insert: fall back to a root wrap so
      // the new pane still lands somewhere visible.
      log.warn('insert target leaf not found, wrapping root', { targetLeafId })
      root.value = {
        type: 'split',
        nodeId: crypto.randomUUID(),
        direction,
        sizes: [50, 50],
        children: [current, newLeaf],
      }
      return
    }

    const { parent, index } = found
    if (parent.direction === direction) {
      const half = parent.sizes[index] / 2
      parent.sizes[index] = half
      parent.sizes.splice(index + 1, 0, half)
      parent.children.splice(index + 1, 0, newLeaf)
    } else {
      parent.children[index] = {
        type: 'split',
        nodeId: crypto.randomUUID(),
        direction,
        sizes: [50, 50],
        children: [parent.children[index], newLeaf],
      }
    }
  }

  /** Re-arms (un-dismisses) the soft warning when count crosses above 12. */
  function rearmWarningOnCrossing(previousCount: number): void {
    if (previousCount <= SOFT_WARNING_THRESHOLD && paneCount.value > SOFT_WARNING_THRESHOLD) {
      warningDismissed.value = false
      log.info('soft pane warning triggered', { paneCount: paneCount.value })
    }
  }

  function getRecordOrWarn(leafId: string, action: string): PaneRecord | null {
    const record = panes.value.get(leafId)
    if (record === undefined) {
      log.warn(`${action} for unknown leaf`, { leafId })
      return null
    }
    return record
  }

  // Layout actions (pure tree mutations)

  /**
   * Appends a new pane leaf next to the focused leaf (or as root) and
   * focuses it. Used by the spawn picker, "Open in terminal", and the first
   * spawn into an empty grid. Returns the new leaf id.
   */
  function addLeaf(binding: PaneBinding, opts?: { projectName?: string }): string {
    const previousCount = paneCount.value
    const newLeaf: LeafNode = { type: 'leaf', leafId: crypto.randomUUID() }

    if (root.value === null) {
      root.value = newLeaf
    } else {
      const anchor =
        focusedLeafId.value !== null && panes.value.has(focusedLeafId.value)
          ? focusedLeafId.value
          : leafIdsInOrder.value[leafIdsInOrder.value.length - 1]
      insertLeafBeside(anchor, 'row', newLeaf)
    }

    panes.value.set(newLeaf.leafId, makeRecord(newLeaf.leafId, binding, opts?.projectName))
    focusedLeafId.value = newLeaf.leafId
    rearmWarningOnCrossing(previousCount)

    log.info('leaf added', {
      leafId: newLeaf.leafId,
      projectPath: binding.projectPath,
      resume: binding.resumeSessionId !== null,
      paneCount: paneCount.value,
    })
    void persistLayout()
    return newLeaf.leafId
  }

  /**
   * Splits the given leaf along `direction` (row: new pane to the right,
   * column: below), inserting a sibling at half size when the parent split
   * direction matches, otherwise wrapping the leaf in a new 50/50 split
   * (R-002.2: untouched panes keep their nodes). The new leaf starts in
   * `'spawning'` status and takes focus. Returns the new leaf id, or null
   * when the source leaf does not exist.
   */
  function splitLeaf(
    leafId: string,
    direction: SplitDirection,
    binding: PaneBinding,
    opts?: { projectName?: string },
  ): string | null {
    if (getRecordOrWarn(leafId, 'splitLeaf') === null) return null

    const previousCount = paneCount.value
    const newLeaf: LeafNode = { type: 'leaf', leafId: crypto.randomUUID() }
    insertLeafBeside(leafId, direction, newLeaf)
    panes.value.set(newLeaf.leafId, makeRecord(newLeaf.leafId, binding, opts?.projectName))
    focusedLeafId.value = newLeaf.leafId
    rearmWarningOnCrossing(previousCount)

    log.info('leaf split', {
      sourceLeafId: leafId,
      newLeafId: newLeaf.leafId,
      direction,
      paneCount: paneCount.value,
    })
    void persistLayout()
    return newLeaf.leafId
  }

  /**
   * Removes a leaf: siblings absorb the freed space proportionally,
   * single-child splits collapse, and focus transfers deterministically to
   * the leaf now occupying the closed leaf's index in `leafIdsInOrder`, else
   * the previous one, else null (empty state) (R-002.6).
   */
  function removeLeaf(leafId: string): void {
    const order = leafIdsInOrder.value
    const removedIndex = order.indexOf(leafId)
    if (removedIndex === -1) {
      log.warn('removeLeaf for unknown leaf', { leafId })
      return
    }

    const wasFocused = focusedLeafId.value === leafId
    root.value = root.value === null ? null : pruneLeaf(root.value, leafId)
    panes.value.delete(leafId)

    if (wasFocused) {
      const remaining = leafIdsInOrder.value
      const next = remaining[removedIndex] ?? remaining[removedIndex - 1] ?? null
      focusedLeafId.value = next
      log.debug('focus transferred after close', { from: leafId, to: next })
    }

    log.info('leaf removed', { leafId, paneCount: paneCount.value })
    void persistLayout()
  }

  /** Applies splitter-drag sizes to a split node (Splitpanes `resized`). */
  function setSizes(nodeId: string, sizes: number[]): void {
    const node = findSplitNode(root.value, nodeId)
    if (node === null) {
      log.warn('setSizes for unknown split node', { nodeId })
      return
    }
    if (sizes.length !== node.children.length) {
      log.warn('setSizes length mismatch', {
        nodeId,
        sizes: sizes.length,
        children: node.children.length,
      })
      return
    }
    node.sizes = [...sizes]
    log.debug('split sizes updated', { nodeId, sizes })
    schedulePersist()
  }

  /** Moves focus to the given leaf (R-002.5: exactly one focused pane). */
  function focusLeaf(leafId: string): void {
    if (getRecordOrWarn(leafId, 'focusLeaf') === null) return
    if (focusedLeafId.value === leafId) return
    log.debug('focus transferred', { from: focusedLeafId.value, to: leafId })
    focusedLeafId.value = leafId
  }

  // Pane record actions

  /** Marks a pane as running with its backend handle (post `pty_spawn`). */
  function bindSpawned(leafId: string, paneId: PaneId): void {
    const record = getRecordOrWarn(leafId, 'bindSpawned')
    if (record === null) return
    record.paneId = paneId
    record.status = 'running'
    record.exitCode = null
    record.errorMessage = null
    // Spawn success implies the cwd exists (backend fail-fasts otherwise).
    record.cwdMissing = false
    log.info('pane spawned', { leafId, paneId })
  }

  /** Transitions the pane owning `paneId` to the exited state (R-007.1). */
  function markExited(paneId: PaneId, exitCode: number | null): void {
    for (const record of panes.value.values()) {
      if (record.paneId === paneId) {
        record.status = 'exited'
        record.exitCode = exitCode
        record.paneId = null
        log.info('pane exited', { leafId: record.leafId, paneId, exitCode })
        return
      }
    }
    log.warn('markExited for unknown pane', { paneId })
  }

  /** Puts a leaf into the error overlay state with the typed IPC message. */
  function markError(leafId: string, message: string): void {
    const record = getRecordOrWarn(leafId, 'markError')
    if (record === null) return
    record.status = 'error'
    record.errorMessage = message
    record.paneId = null
    log.warn('pane errored', { leafId, message })
  }

  /** Records the active xterm renderer for a pane (R-007.5). */
  function setRendererMode(leafId: string, mode: RendererMode): void {
    const record = getRecordOrWarn(leafId, 'setRendererMode')
    if (record === null) return
    if (record.rendererMode === mode) return
    record.rendererMode = mode
    log.debug('renderer mode recorded', { leafId, mode })
  }

  /** Returns a pane to `'spawning'` ahead of a respawn/retry/start (R-007.2). */
  function resetForRespawn(leafId: string): void {
    const record = getRecordOrWarn(leafId, 'resetForRespawn')
    if (record === null) return
    record.status = 'spawning'
    record.paneId = null
    record.exitCode = null
    record.errorMessage = null
    log.info('pane reset for respawn', { leafId })
  }

  /** Dismisses the soft warning until the count crosses 12 again. */
  function dismissWarning(): void {
    warningDismissed.value = true
    log.debug('soft pane warning dismissed', { paneCount: paneCount.value })
  }

  // Persistence (design Section 9)

  let persistTimer: ReturnType<typeof setTimeout> | null = null

  function cancelScheduledPersist(): void {
    if (persistTimer !== null) {
      clearTimeout(persistTimer)
      persistTimer = null
    }
  }

  /**
   * Serializes and saves the layout to the settings store. Failures are
   * logged as warnings and never block the UI (R-006.1).
   */
  async function persistLayout(): Promise<void> {
    cancelScheduledPersist()
    try {
      const persisted = serializeLayout(root.value, panes.value)
      await invokeSaveSetting(TERMINAL_LAYOUT_KEY, persisted)
      layoutLog.debug('layout persisted', { leafCount: paneCount.value })
    } catch (error: unknown) {
      layoutLog.warn('layout persist failed', { error: String(error) })
    }
  }

  /** Debounced persist for splitter-resize storms (500 ms, R-006.1). */
  function schedulePersist(): void {
    cancelScheduledPersist()
    persistTimer = setTimeout(() => {
      persistTimer = null
      void persistLayout()
    }, RESIZE_PERSIST_DEBOUNCE_MS)
  }

  /** Flushes any pending debounced persist (app shutdown path). */
  function flushPendingPersist(): void {
    if (persistTimer === null) return
    cancelScheduledPersist()
    void persistLayout()
  }

  // R-006.1: persist on shutdown without waiting out the debounce window.
  window.addEventListener('beforeunload', flushPendingPersist)

  let restoreAttempted = false

  /**
   * Restores the persisted layout once, producing placeholder panes
   * (R-006.2). Missing, unreadable, or schema-invalid data logs a warning
   * and falls back to the empty grid without crashing (R-006.4). Leaves
   * bound to stale (deleted) project paths are marked `cwdMissing`
   * (R-006.3).
   */
  async function restoreLayout(): Promise<void> {
    if (restoreAttempted) {
      layoutLog.debug('restoreLayout skipped, already attempted')
      return
    }
    restoreAttempted = true

    let raw: unknown
    try {
      raw = await invokeGetSetting<unknown>(TERMINAL_LAYOUT_KEY)
    } catch (error: unknown) {
      layoutLog.warn('persisted layout unreadable, falling back to empty grid', {
        error: String(error),
      })
      return
    }

    if (raw === null || raw === undefined) {
      layoutLog.warn('no persisted layout found, starting with empty grid')
      return
    }

    const parsed = parsePersistedLayout(raw)
    if (parsed === null) {
      layoutLog.warn('persisted layout failed schema validation, falling back to empty grid')
      return
    }

    const materialized = materializeLayout(parsed)
    root.value = materialized.root
    panes.value = materialized.panes
    focusedLeafId.value = leafIdsInOrder.value[0] ?? null
    layoutLog.info('layout restored', { leafCount: materialized.panes.size })

    await markStaleProjectPaths()
  }

  /** Flags restored leaves whose bound cwd is a known-stale project path. */
  async function markStaleProjectPaths(): Promise<void> {
    try {
      const stale = await invokeListStaleProjects()
      if (stale.length === 0) return
      const stalePaths = new Set(stale.map((p) => p.canonical_path.toLowerCase()))
      for (const record of panes.value.values()) {
        if (stalePaths.has(canonicalizePath(record.binding.projectPath).toLowerCase())) {
          record.cwdMissing = true
          layoutLog.warn('restored pane cwd missing', {
            leafId: record.leafId,
            projectPath: record.binding.projectPath,
          })
        }
      }
    } catch (error: unknown) {
      // Marking is best-effort: spawn fail-fast remains the backstop (R-006.3).
      layoutLog.warn('stale project check failed', { error: String(error) })
    }
  }

  return {
    // State
    root,
    panes,
    focusedLeafId,
    warningDismissed,

    // Getters
    leafIdsInOrder,
    paneCount,
    focusedPane,
    showSoftWarning,
    hasPlaceholders,

    // Layout actions
    addLeaf,
    splitLeaf,
    removeLeaf,
    setSizes,
    focusLeaf,

    // Pane record actions
    bindSpawned,
    markExited,
    markError,
    setRendererMode,
    resetForRespawn,
    dismissWarning,

    // Persistence
    persistLayout,
    restoreLayout,
  }
})
