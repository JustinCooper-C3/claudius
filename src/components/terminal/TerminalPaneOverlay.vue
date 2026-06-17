<script setup lang="ts">
import { computed, ref } from 'vue'

import type { PaneStatus } from '@/types/terminal'

// Pure presentational pane-state overlay (design Section 4): placeholder,
// spawning, exited, and error states with their affordances. Fully testable
// without xterm; the live terminal renders underneath in TerminalPane.vue.

interface Props {
  status: PaneStatus
  projectName: string
  projectPath: string
  configDir?: string | null
  cwdMissing?: boolean
  exitCode?: number | null
  errorMessage?: string | null
}

const props = withDefaults(defineProps<Props>(), {
  configDir: null,
  cwdMissing: false,
  exitCode: null,
  errorMessage: null,
})

const emit = defineEmits<{
  /** Placeholder Start affordance activated (R-006.2). */
  start: []
  /** Exited-state Respawn affordance activated (R-007.1). */
  respawn: []
  /** Error-state Retry affordance activated (R-003.5). */
  retry: []
  /** Close affordance activated (exited and error states). */
  close: []
}>()

// Reactive state

/** Whichever primary action button the active state renders. */
const primaryButton = ref<HTMLButtonElement | null>(null)

// Computed

const exitText = computed(() =>
  props.exitCode !== null ? `exited (code ${props.exitCode})` : 'exited (signal/unknown)',
)

/** Last path segment of the config dir, for the lens line. */
const lensName = computed(() => {
  if (props.configDir === null) return null
  const segments = props.configDir.split(/[\\/]/).filter((s) => s.length > 0)
  return segments[segments.length - 1] ?? props.configDir
})

// Methods

/** Moves DOM focus to the state's primary action (Enter then activates it). */
function focusPrimary(): void {
  primaryButton.value?.focus()
}

defineExpose({ focusPrimary })
</script>

<template>
  <!-- Placeholder: restored leaf awaiting an explicit start (R-006.2) -->
  <div v-if="status === 'placeholder'" class="pane-overlay pane-overlay--cover">
    <p class="pane-overlay__title">{{ projectName }}</p>
    <p class="pane-overlay__detail" :title="projectPath">{{ projectPath }}</p>
    <p v-if="lensName" class="pane-overlay__detail" :title="configDir ?? undefined">
      lens {{ lensName }}
    </p>
    <p v-if="cwdMissing" class="pane-overlay__warning">
      directory not found: {{ projectPath }}
    </p>
    <div class="pane-overlay__actions">
      <button ref="primaryButton" type="button" class="pane-overlay__button" @click="emit('start')">
        Start
      </button>
    </div>
  </div>

  <!-- Spawning: subtle progress hint -->
  <div v-else-if="status === 'spawning'" class="pane-overlay pane-overlay--cover" aria-busy="true">
    <p class="pane-overlay__detail">starting claude in {{ projectName }}...</p>
  </div>

  <!-- Exited: footer strip over the preserved, scrollable buffer (R-007.1) -->
  <div v-else-if="status === 'exited'" class="pane-overlay pane-overlay--strip">
    <span class="pane-overlay__exit-text">{{ exitText }}</span>
    <div class="pane-overlay__actions">
      <button
        ref="primaryButton"
        type="button"
        class="pane-overlay__button"
        @click="emit('respawn')"
      >
        Respawn
      </button>
      <button
        type="button"
        class="pane-overlay__button pane-overlay__button--secondary"
        @click="emit('close')"
      >
        Close
      </button>
    </div>
  </div>

  <!-- Error: typed IPC message, no orphan leaf (R-003.5) -->
  <div v-else-if="status === 'error'" class="pane-overlay pane-overlay--cover">
    <p class="pane-overlay__title">failed to start</p>
    <p v-if="errorMessage" class="pane-overlay__warning">{{ errorMessage }}</p>
    <div class="pane-overlay__actions">
      <button ref="primaryButton" type="button" class="pane-overlay__button" @click="emit('retry')">
        Retry
      </button>
      <button
        type="button"
        class="pane-overlay__button pane-overlay__button--secondary"
        @click="emit('close')"
      >
        Close
      </button>
    </div>
  </div>
</template>

<style scoped>
.pane-overlay {
  position: absolute;
  z-index: 2;
  font-family: var(--font-body);
  font-size: 0.8125rem;
  color: var(--text-default);
}

.pane-overlay--cover {
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  padding: 1rem;
  text-align: center;
  background: var(--base);
}

.pane-overlay--strip {
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.375rem 0.75rem;
  background: var(--surface);
  border-top: 1px solid var(--stroke);
}

.pane-overlay__title {
  margin: 0;
  font-weight: 600;
}

.pane-overlay__detail {
  margin: 0;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}

.pane-overlay__warning {
  margin: 0;
  color: var(--warning);
  overflow-wrap: anywhere;
}

.pane-overlay__exit-text {
  color: var(--text-secondary);
}

.pane-overlay__actions {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.pane-overlay--strip .pane-overlay__actions {
  margin-top: 0;
}

.pane-overlay__button {
  padding: 0.25rem 0.75rem;
  font: inherit;
  color: var(--text-default);
  background: var(--surface);
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.pane-overlay__button:hover {
  background: var(--surface-hover);
}

.pane-overlay__button--secondary {
  border-color: var(--stroke);
}

.pane-overlay__button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
</style>
