<script setup lang="ts">
// 1. Vue core
import { computed } from 'vue'

// Props & Emits

const emit = defineEmits<{
  /** Emitted when the user clicks "New Session". */
  'new-session': []
  /** Emitted when the sidebar toggle button is clicked. */
  'toggle-sidebar': []
}>()

// Status is now per-controller (shown in SessionBar), not global in the header
const statusState = computed<'idle' | 'running' | 'error'>(() => 'idle')

// Methods

function handleNewSession() {
  emit('new-session')
}
</script>

<template>
  <header class="the-header">
    <div class="the-header__left">
      <button
        class="the-header__sidebar-toggle"
        title="Toggle sidebar (Ctrl+B)"
        @click="emit('toggle-sidebar')"
      >
        &#9776;
      </button>
      <span class="the-header__app-name">Claudius</span>
      <span
        class="the-header__status-dot"
        :class="{
          'the-header__status-dot--idle': statusState === 'idle',
          'the-header__status-dot--running': statusState === 'running',
          'the-header__status-dot--error': statusState === 'error',
        }"
      />
      <!-- Session ID display removed — per-controller state now shown in SessionBar -->
    </div>

    <div class="the-header__right">
      <button
        class="the-header__button"
        @click="handleNewSession"
      >
        New Session
      </button>
    </div>
  </header>
</template>

<style scoped>
.the-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--header-height);
  min-height: var(--header-height);
  padding: 0 1rem;
  background-color: var(--surface);
  border-bottom: 1px solid var(--stroke);
}

.the-header__left {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.the-header__sidebar-toggle {
  background: transparent;
  border: none;
  color: var(--text-secondary);
  font-size: 1.1rem;
  cursor: pointer;
  padding: 0.1rem 0.3rem;
  line-height: 1;
  border-radius: 4px;
  transition: color var(--transition-fast), background-color var(--transition-fast);
}

.the-header__sidebar-toggle:hover {
  color: var(--text-default);
  background-color: var(--surface-hover);
}

.the-header__app-name {
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-default);
  letter-spacing: 0.02em;
}

.the-header__status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.the-header__status-dot--idle {
  background-color: var(--success);
}

.the-header__status-dot--running {
  background-color: var(--success);
  animation: pulse 1.5s ease-in-out infinite;
}

.the-header__status-dot--error {
  background-color: var(--danger);
}

@keyframes pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.3;
  }
}

.the-header__session-id {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-secondary);
  cursor: default;
}

.the-header__right {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.the-header__button {
  padding: 0.25rem 0.75rem;
  font-size: 12px;
  font-family: var(--font-body);
  color: var(--text-secondary);
  background-color: transparent;
  border: 1px solid var(--stroke);
  border-radius: 4px;
  cursor: pointer;
  transition: color var(--transition-fast), background-color var(--transition-fast),
    border-color var(--transition-fast);
}

.the-header__button:hover {
  color: var(--text-default);
  background-color: var(--surface-hover);
  border-color: var(--text-muted);
}
</style>
