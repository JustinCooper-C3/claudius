<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

import 'splitpanes/dist/splitpanes.css'

import { useCommands, useShortcutLabel, useTerminalControllers } from '@/composables'
import { useBrowserStore } from '@/stores/useBrowserStore'
import { useTerminalStore } from '@/stores/useTerminalStore'
import { createLogger } from '@/utils/logger'
import TerminalSplitNode from './TerminalSplitNode.vue'

import type { PaneBinding, SplitDirection } from '@/types/terminal'

const log = createLogger('terminal:grid')

// Grid host (design Section 1): soft-warning banner, start-all bar for
// restored placeholders, the shared polite aria-live region, the recursive
// split tree, and the empty state. Owns the close/quick-split handlers, the
// six pane-management commands (T-015, the component that performs the
// action owns the command), and the exit-listener lifecycle.

const emit = defineEmits<{
  /**
   * Ask the app shell to open the spawn picker, optionally pre-selected to
   * the focused pane's project (T-015, founder ruling 2).
   */
  'new-pane': [preselect?: { contextId: string; codebaseId: string }]
  /** Ask the app shell to switch the workspace to the terminal view. */
  'show-terminal': []
}>()

// Composables

const store = useTerminalStore()
const browserStore = useBrowserStore()
const registry = useTerminalControllers()
const newPaneShortcut = useShortcutLabel('terminal.newPane')

// Reactive state

/** Latest pane status announcement for the shared live region (R-007.4). */
const announcement = ref('')

// Methods

function handleAnnounce(message: string): void {
  announcement.value = message
}

/**
 * Quick split (founder ruling 2, R-002.3): silently inherits the source
 * pane's project and config dir as a fresh session, no picker.
 */
function handleSplit(leafId: string, direction: SplitDirection): void {
  const source = store.panes.get(leafId)
  if (source === undefined) {
    log.warn('split requested for unknown leaf', { leafId, direction })
    return
  }
  const binding: PaneBinding = {
    projectPath: source.binding.projectPath,
    configDir: source.binding.configDir,
    resumeSessionId: null,
    model: null,
  }
  store.splitLeaf(leafId, direction, binding, { projectName: source.projectName })
}

/**
 * Close (R-002.4): dispose the controller (PTY kill included; already-dead
 * panes are tolerated per R-007.3) and remove the leaf so siblings reflow.
 */
function handleClose(leafId: string): void {
  registry.disposeController(leafId)
  store.removeLeaf(leafId)
}

/** Starts every restored placeholder in canonical order (founder ruling 1). */
function handleStartAll(): void {
  const placeholders = store.leafIdsInOrder.filter(
    (leafId) => store.panes.get(leafId)?.status === 'placeholder',
  )
  log.info('start all placeholders requested', { count: placeholders.length })
  for (const leafId of placeholders) {
    store.resetForRespawn(leafId)
  }
}

// Pane-management commands (T-015, design Section 6, R-005.3/R-005.4)

/**
 * Cheat-sheet description for the "Terminal" group. Documents the known
 * Intel graphics driver collision per the spec review ruling: where the
 * driver's legacy hotkeys are enabled they intercept Ctrl+Alt+Arrow at
 * driver level before the app sees the event.
 */
const TERMINAL_GROUP_DESCRIPTION =
  'Pane shortcuts stay active while typing in a terminal. Note: the default ' +
  'Ctrl+Alt+Arrow focus bindings can collide with Intel graphics driver ' +
  'hotkeys (legacy screen rotation) on some Windows machines; rebind them ' +
  'if the driver intercepts the combo.'

/**
 * Canonicalizes a path for case-insensitive comparison against browser-store
 * project paths (forward slashes, uppercased drive letter, no trailing
 * slash, lowercased for Windows case-insensitivity).
 */
function canonicalizePath(path: string): string {
  let result = path.replace(/\\/g, '/')
  if (/^[a-z]:/i.test(result)) result = result[0].toUpperCase() + result.slice(1)
  return result.replace(/\/+$/, '').toLowerCase()
}

/**
 * `terminal.newPane`: opens the spawn picker pre-selected to the focused
 * pane's project (canonical-path lookup through the browser store), falling
 * back to the plain picker when there is no focused pane or no match.
 */
function handleNewPaneCommand(): void {
  const focused = store.focusedPane
  if (focused !== null) {
    const target = canonicalizePath(focused.binding.projectPath)
    const project = browserStore.projects.find((p) => canonicalizePath(p.path) === target)
    if (project !== undefined) {
      log.debug('new pane picker pre-selected from focused pane', {
        leafId: focused.leafId,
        codebaseId: project.id,
      })
      emit('new-pane', {
        contextId: project.group_id ?? '__ungrouped__',
        codebaseId: project.id,
      })
      return
    }
  }
  log.debug('new pane picker opened without pre-selection')
  emit('new-pane')
}

/** `terminal.splitRight` / `terminal.splitDown`: quick split, no picker. */
function handleSplitCommand(direction: SplitDirection): void {
  const focusedLeafId = store.focusedLeafId
  if (focusedLeafId === null) {
    log.debug('split command ignored, no focused pane', { direction })
    return
  }
  handleSplit(focusedLeafId, direction)
  emit('show-terminal')
}

/** `terminal.closePane`: closes the focused pane. */
function handleClosePaneCommand(): void {
  const focusedLeafId = store.focusedLeafId
  if (focusedLeafId === null) {
    log.debug('close pane command ignored, no focused pane')
    return
  }
  handleClose(focusedLeafId)
}

/**
 * `terminal.focusNext` / `terminal.focusPrevious`: cycles focus through
 * `leafIdsInOrder` with wrap-around. DOM focus follows for running panes so
 * subsequent keystrokes land in the newly focused terminal.
 */
function handleFocusCycle(offset: 1 | -1): void {
  const order = store.leafIdsInOrder
  const focusedLeafId = store.focusedLeafId
  if (focusedLeafId === null || order.length === 0) {
    log.debug('focus cycle command ignored, no focused pane', { offset })
    return
  }
  const index = order.indexOf(focusedLeafId)
  const next = order[(index + offset + order.length) % order.length]
  store.focusLeaf(next)
  if (store.panes.get(next)?.status === 'running') {
    registry.getController(next)?.focusTerminal()
  }
  emit('show-terminal')
}

// All six commands: group "Terminal", rebindable, palette/cheat-sheet
// visible. Intentionally NO '!terminalFocus' so they fire while typing in a
// pane; the registry's capture-phase preventDefault + stopPropagation
// guarantees consumed combos never also reach the PTY (R-005.4).
useCommands([
  {
    id: 'terminal.newPane',
    label: 'New Terminal Pane',
    group: 'Terminal',
    groupDescription: TERMINAL_GROUP_DESCRIPTION,
    when: ['!modalOpen', '!paletteOpen'],
    handler: () => handleNewPaneCommand(),
  },
  {
    id: 'terminal.splitRight',
    label: 'Split Pane Right',
    group: 'Terminal',
    groupDescription: TERMINAL_GROUP_DESCRIPTION,
    when: ['!modalOpen', '!paletteOpen'],
    handler: () => handleSplitCommand('row'),
  },
  {
    id: 'terminal.splitDown',
    label: 'Split Pane Down',
    group: 'Terminal',
    groupDescription: TERMINAL_GROUP_DESCRIPTION,
    when: ['!modalOpen', '!paletteOpen'],
    handler: () => handleSplitCommand('column'),
  },
  {
    id: 'terminal.closePane',
    label: 'Close Pane',
    group: 'Terminal',
    groupDescription: TERMINAL_GROUP_DESCRIPTION,
    when: ['!modalOpen', '!paletteOpen'],
    handler: () => handleClosePaneCommand(),
  },
  {
    id: 'terminal.focusNext',
    label: 'Focus Next Pane',
    group: 'Terminal',
    groupDescription: TERMINAL_GROUP_DESCRIPTION,
    when: ['!modalOpen', '!paletteOpen'],
    handler: () => handleFocusCycle(1),
  },
  {
    id: 'terminal.focusPrevious',
    label: 'Focus Previous Pane',
    group: 'Terminal',
    groupDescription: TERMINAL_GROUP_DESCRIPTION,
    when: ['!modalOpen', '!paletteOpen'],
    handler: () => handleFocusCycle(-1),
  },
])

// Lifecycle

onMounted(() => {
  // Restore produces placeholders, never auto-respawned terminals (R-006.2).
  void store.restoreLayout()
  void registry.startExitListener()
})

onBeforeUnmount(() => {
  registry.stopExitListener()
})
</script>

<template>
  <div class="terminal-grid">
    <!-- Soft warning: non-blocking, dismissible, no hard cap (R-002.7) -->
    <div v-if="store.showSoftWarning" class="terminal-grid__warning" role="status" aria-live="polite">
      <span>{{ store.paneCount }} panes open, rendering may degrade beyond 12</span>
      <button type="button" class="terminal-grid__warning-dismiss" @click="store.dismissWarning()">
        Dismiss
      </button>
    </div>

    <!-- Start-all bar: visible while restored placeholders exist (R-006.2) -->
    <div v-if="store.hasPlaceholders" class="terminal-grid__start-all">
      <span>Restored panes are ready to start</span>
      <button type="button" class="terminal-grid__start-all-button" @click="handleStartAll">
        Start all panes
      </button>
    </div>

    <!-- Shared polite live region for pane status announcements (R-007.4) -->
    <div class="terminal-grid__live-region" role="status" aria-live="polite">
      {{ announcement }}
    </div>

    <!-- Recursive split tree: arbitrary nesting, N rows x M columns (R-002.1) -->
    <div v-if="store.root" class="terminal-grid__tree">
      <TerminalSplitNode
        :node="store.root"
        @split-right="handleSplit($event, 'row')"
        @split-down="handleSplit($event, 'column')"
        @close="handleClose"
        @announce="handleAnnounce"
      />
    </div>

    <!-- Empty state with spawn affordance (R-002.6) -->
    <div v-else class="terminal-grid__empty">
      <p class="terminal-grid__empty-title">No terminals</p>
      <button type="button" class="terminal-grid__empty-button" @click="handleNewPaneCommand">
        New terminal pane
        <kbd v-if="newPaneShortcut" class="terminal-grid__shortcut">{{ newPaneShortcut }}</kbd>
      </button>
    </div>
  </div>
</template>

<style scoped>
.terminal-grid {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--base);
}

.terminal-grid__warning {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.375rem 0.75rem;
  font-family: var(--font-body);
  font-size: 0.8125rem;
  color: var(--warning);
  background: var(--warning-bg);
  border-bottom: 1px solid var(--warning-border);
  flex: none;
}

.terminal-grid__warning-dismiss,
.terminal-grid__start-all-button {
  padding: 0.125rem 0.625rem;
  font: inherit;
  color: var(--text-default);
  background: transparent;
  border: 1px solid var(--stroke);
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.terminal-grid__warning-dismiss:hover,
.terminal-grid__start-all-button:hover {
  background: var(--surface-hover);
}

.terminal-grid__warning-dismiss:focus-visible,
.terminal-grid__start-all-button:focus-visible,
.terminal-grid__empty-button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}

.terminal-grid__start-all {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.375rem 0.75rem;
  font-family: var(--font-body);
  font-size: 0.8125rem;
  color: var(--text-secondary);
  background: var(--surface);
  border-bottom: 1px solid var(--stroke);
  flex: none;
}

/* Visually hidden but announced (screen-reader-only live region). */
.terminal-grid__live-region {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}

.terminal-grid__tree {
  flex: 1;
  min-height: 0;
}

.terminal-grid__empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  font-family: var(--font-body);
  color: var(--text-secondary);
}

.terminal-grid__empty-title {
  margin: 0;
  font-size: 0.9375rem;
}

.terminal-grid__empty-button {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.875rem;
  font: inherit;
  color: var(--text-default);
  background: var(--surface);
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.terminal-grid__empty-button:hover {
  background: var(--surface-hover);
}

.terminal-grid__shortcut {
  padding: 0 0.25rem;
  font-family: var(--font-mono);
  font-size: 0.6875rem;
  color: var(--text-muted);
  background: var(--sunken);
  border: 1px solid var(--stroke);
  border-radius: var(--radius-sm);
}

/*
 * Splitter theming from design tokens. The base splitpanes.css ships layout
 * only; visuals (including splitter thickness) come from these overrides.
 */
.terminal-grid__tree :deep(.splitpanes--vertical > .splitpanes__splitter) {
  width: 5px;
  min-width: 5px;
  background: var(--stroke);
  cursor: col-resize;
}

.terminal-grid__tree :deep(.splitpanes--horizontal > .splitpanes__splitter) {
  height: 5px;
  min-height: 5px;
  background: var(--stroke);
  cursor: row-resize;
}

.terminal-grid__tree :deep(.splitpanes__splitter:hover),
.terminal-grid__tree :deep(.splitpanes__splitter:focus-visible) {
  background: var(--accent);
}

.terminal-grid__tree :deep(.splitpanes__pane) {
  min-width: 0;
  min-height: 0;
}
</style>
