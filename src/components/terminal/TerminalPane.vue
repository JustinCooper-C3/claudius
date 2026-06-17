<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'

import '@xterm/xterm/css/xterm.css'

import {
  abbreviatePath,
  useContextFlag,
  usePixelarticons,
  useShortcutLabel,
  useTerminalControllers,
  useTerminalResize,
} from '@/composables'
import { useTerminalStore } from '@/stores/useTerminalStore'
import { createLogger } from '@/utils/logger'
import TerminalPaneOverlay from './TerminalPaneOverlay.vue'

import type { TerminalPaneController } from '@/composables'

const log = createLogger('terminal:pane')

// One terminal pane (design Section 4): chrome header, the controller-owned
// xterm host element reparented into the body on mount (buffer survival, Key
// Decision 3), overlay states, focus handling, and the terminalFocus flag.

interface Props {
  /** Leaf id keying this pane's `PaneRecord` and controller. */
  leafId: string
}

const props = defineProps<Props>()

const emit = defineEmits<{
  /** Header split-right action (R-002.2); the grid performs the split. */
  'split-right': [leafId: string]
  /** Header split-down action (R-002.2). */
  'split-down': [leafId: string]
  /** Close action from the header or an overlay (R-002.4). */
  close: [leafId: string]
  /** Status announcement for the grid's shared aria-live region (R-007.4). */
  announce: [message: string]
}>()

// Composables

const store = useTerminalStore()
const registry = useTerminalControllers()
const { getSvg } = usePixelarticons()
const splitRightShortcut = useShortcutLabel('terminal.splitRight')
const splitDownShortcut = useShortcutLabel('terminal.splitDown')
const closeShortcut = useShortcutLabel('terminal.closePane')

// Reactive state

const bodyEl = ref<HTMLElement | null>(null)
const overlayEl = ref<InstanceType<typeof TerminalPaneOverlay> | null>(null)
const controllerRef = shallowRef<TerminalPaneController | null>(
  registry.getController(props.leafId) ?? null,
)

// Computed

const record = computed(() => store.panes.get(props.leafId))

/** Layout focus: drives the visible indicator and aria-current (R-002.5). */
const isFocusedPane = computed(() => store.focusedLeafId === props.leafId)

/** DOM focus inside the terminal: drives the terminalFocus flag (R-005.1). */
const terminalFocused = computed(() => controllerRef.value?.focused.value ?? false)

const abbreviatedPath = computed(() =>
  record.value !== undefined ? abbreviatePath(record.value.binding.projectPath) : '',
)

/** Last path segment of a non-default config dir (lens indicator). */
const lensName = computed(() => {
  const configDir = record.value?.binding.configDir
  if (configDir === undefined || configDir === null) return null
  const segments = configDir.split(/[\\/]/).filter((s) => s.length > 0)
  return segments[segments.length - 1] ?? configDir
})

const splitRightTitle = computed(() =>
  splitRightShortcut.value ? `Split pane right (${splitRightShortcut.value})` : 'Split pane right',
)
const splitDownTitle = computed(() =>
  splitDownShortcut.value ? `Split pane down (${splitDownShortcut.value})` : 'Split pane down',
)
const closeTitle = computed(() =>
  closeShortcut.value ? `Close pane (${closeShortcut.value})` : 'Close pane',
)

// Context flag (ADR-013): ref-counted, cleared on blur/unmount (R-005.5).
useContextFlag('terminalFocus', terminalFocused)

// Methods

/** Reparents the controller-owned host element into this pane's body. */
function ensureAttached(controller: TerminalPaneController): void {
  const container = bodyEl.value
  if (container === null) return
  if (controller.hostEl.parentElement === container) return
  controller.attach(container)
}

/**
 * Drives every spawn path (mount, placeholder Start, retry, start-all): a
 * record in `'spawning'` status gets a controller, an attached host, and a
 * `spawn()` with its binding (R-001.2). The controller guards re-entrancy.
 */
async function ensureSpawned(): Promise<void> {
  const rec = record.value
  if (rec === undefined || rec.status !== 'spawning') return
  if (bodyEl.value === null) return

  let controller = controllerRef.value
  if (controller === null) {
    controller = registry.createController(props.leafId)
    controllerRef.value = controller
  }
  ensureAttached(controller)
  await controller.spawn(rec.binding)
}

/** Click anywhere focuses the pane (R-002.5). */
function handlePaneClick(): void {
  store.focusLeaf(props.leafId)
  if (record.value?.status === 'running') {
    controllerRef.value?.focusTerminal()
  } else {
    overlayEl.value?.focusPrimary()
  }
}

/** Placeholder Start and error Retry: reset to spawning, the watch spawns. */
function handleStart(): void {
  log.debug('start requested', { leafId: props.leafId })
  store.resetForRespawn(props.leafId)
}

/** Exited Respawn: same cwd/config dir, never the resume id (R-007.2). */
function handleRespawn(): void {
  const controller = controllerRef.value
  if (controller === null) {
    // No live controller (should not happen for exited panes): fresh spawn.
    handleStart()
    return
  }
  void controller.respawn()
}

// Resize pipeline (R-001.7): debounced fit-then-resize per pane.
useTerminalResize(bodyEl, {
  measure: () => controllerRef.value?.fitNow() ?? null,
  onResize: (cols, rows) => {
    void controllerRef.value?.resizeTo(cols, rows)
  },
  leafId: props.leafId,
})

// Watchers

watch(
  () => record.value?.status,
  (status, previous) => {
    if (status === 'spawning') void ensureSpawned()

    // Announcements for the shared polite live region (R-007.4); skip the
    // initial observation so mounting never announces stale state.
    if (previous === undefined || status === previous) return
    const rec = record.value
    if (rec === undefined) return
    if (status === 'running') {
      emit('announce', `${rec.projectName} pane started`)
    } else if (status === 'exited') {
      const detail = rec.exitCode !== null ? `, code ${rec.exitCode}` : ''
      emit('announce', `${rec.projectName} pane exited${detail}`)
    } else if (status === 'error') {
      emit('announce', `${rec.projectName} pane failed to start`)
    }
  },
)

// Lifecycle

onMounted(() => {
  const controller = registry.getController(props.leafId)
  if (controller !== undefined) {
    controllerRef.value = controller
    // Surviving buffer from a layout restructure: reattach the host element.
    ensureAttached(controller)
  }
  if (record.value?.status === 'spawning') void ensureSpawned()
})

onBeforeUnmount(() => {
  // Detach only; disposal happens on close, not on layout remounts (Key
  // Decision 3). Stale detaches (host already moved) are skipped.
  controllerRef.value?.detach(bodyEl.value ?? undefined)
})
</script>

<template>
  <section
    v-if="record"
    class="terminal-pane"
    :class="{ 'terminal-pane--focused': isFocusedPane }"
    role="group"
    :aria-label="`Terminal pane: ${record.projectName}`"
    :aria-current="isFocusedPane ? 'true' : undefined"
    :aria-busy="record.status === 'spawning' ? 'true' : undefined"
    @click="handlePaneClick"
  >
    <header class="terminal-pane__header">
      <span
        class="terminal-pane__dot"
        :class="{ 'terminal-pane__dot--filled': isFocusedPane }"
        aria-hidden="true"
      />
      <span class="terminal-pane__name">{{ record.projectName }}</span>
      <span class="terminal-pane__path" :title="record.binding.projectPath">
        {{ abbreviatedPath }}
      </span>
      <span
        v-if="lensName"
        class="terminal-pane__lens"
        :title="record.binding.configDir ?? undefined"
      >
        (lens {{ lensName }})
      </span>
      <span class="terminal-pane__actions">
        <button
          type="button"
          class="terminal-pane__action"
          aria-label="Split pane right"
          :title="splitRightTitle"
          @click.stop="emit('split-right', props.leafId)"
        >
          <span aria-hidden="true" v-html="getSvg('table-column-plus')" />
        </button>
        <button
          type="button"
          class="terminal-pane__action"
          aria-label="Split pane down"
          :title="splitDownTitle"
          @click.stop="emit('split-down', props.leafId)"
        >
          <span aria-hidden="true" v-html="getSvg('table-row-plus')" />
        </button>
        <button
          type="button"
          class="terminal-pane__action"
          aria-label="Close pane"
          :title="closeTitle"
          @click.stop="emit('close', props.leafId)"
        >
          <span aria-hidden="true" v-html="getSvg('close')" />
        </button>
      </span>
    </header>

    <div ref="bodyEl" class="terminal-pane__body">
      <TerminalPaneOverlay
        v-if="record.status !== 'running'"
        ref="overlayEl"
        :status="record.status"
        :project-name="record.projectName"
        :project-path="record.binding.projectPath"
        :config-dir="record.binding.configDir"
        :cwd-missing="record.cwdMissing"
        :exit-code="record.exitCode"
        :error-message="record.errorMessage"
        @start="handleStart"
        @respawn="handleRespawn"
        @retry="handleStart"
        @close="emit('close', props.leafId)"
      />
    </div>
  </section>
</template>

<style scoped>
.terminal-pane {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: var(--base);
}

/*
 * Focus indicator (R-002.5): a 2px accent outline (about 6:1 against base,
 * above the 3:1 interactive-boundary minimum) paired with the filled header
 * dot and aria-current so state is never color-only.
 */
.terminal-pane--focused {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.terminal-pane__header {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.125rem 0.5rem;
  font-family: var(--font-body);
  font-size: 0.75rem;
  color: var(--text-secondary);
  background: var(--surface);
  border-bottom: 1px solid var(--stroke);
  flex: none;
}

.terminal-pane__dot {
  width: 8px;
  height: 8px;
  border: 1px solid var(--text-muted);
  border-radius: var(--radius-full);
  flex: none;
}

.terminal-pane__dot--filled {
  background: var(--accent);
  border-color: var(--accent);
}

.terminal-pane__name {
  color: var(--text-default);
  font-weight: 600;
  white-space: nowrap;
}

.terminal-pane__path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.terminal-pane__lens {
  color: var(--text-muted);
  white-space: nowrap;
}

.terminal-pane__actions {
  display: flex;
  gap: 0.125rem;
  margin-left: auto;
}

.terminal-pane__action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.375rem;
  height: 1.375rem;
  padding: 0;
  color: var(--text-secondary);
  background: transparent;
  border: none;
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.terminal-pane__action:hover {
  color: var(--text-default);
  background: var(--surface-hover);
}

.terminal-pane__action:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}

.terminal-pane__action :deep(svg) {
  width: 14px;
  height: 14px;
}

.terminal-pane__body {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
</style>
