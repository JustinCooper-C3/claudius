<!--
  Pattern: Vue Component (Script Setup + TypeScript)
  Location: src/views/SessionPanel.vue (or feature directory)
  Replace "Session" with your domain concept.

  Naming conventions:
    Base components   -> BaseButton.vue, BaseInput.vue  (src/components/base/)
    Layout singletons -> TheHeader.vue, TheSidebar.vue  (src/components/layout/)
    Feature components -> SessionPanel.vue               (src/views/ or feature dirs)
-->

<!-- REQUIRED: script setup + TypeScript. Options API is PROHIBITED. -->
<script setup lang="ts">
// Import ordering: Vue core -> external -> internal -> types (always `import type`)

// 1. Vue core
import { ref, computed, onMounted, watch } from 'vue'

// 2. External libraries
import { useVModel } from '@vueuse/core'

// 3. Internal modules
import BaseButton from '@/components/base/BaseButton.vue'
import BaseSpinner from '@/components/base/BaseSpinner.vue'
import { useSession } from '@/composables/useSession'
import { useSessionStore } from '@/stores/useSessionStore'

// 4. Types (always use `import type`)
import type { Session, SessionState } from '@/types'

// Props & Emits

interface Props {
  /** The session ID to display. Required. */
  sessionId: string
  /** Whether to render in compact mode. Optional, defaults to false. */
  compact?: boolean
  /** Maximum number of turns to display. Optional. */
  maxTurns?: number
}

const props = withDefaults(defineProps<Props>(), {
  compact: false,
  maxTurns: 50,
})

const emit = defineEmits<{
  /** Emitted when the user closes the panel. */
  close: [sessionId: string]
  /** Emitted when the session state changes. */
  stateChange: [sessionId: string, newState: SessionState]
}>()

// Composables -- called after props/emits, always destructure the returned object

const { session, isLoading, error, load } = useSession(props.sessionId)
const sessionStore = useSessionStore()

// Reactive State

const isExpanded = ref(false)
const searchQuery = ref('')

// Computed

const displayName = computed(() => session.value?.name ?? 'Untitled Session')

const isActive = computed(() => session.value?.state === 'Active')

const filteredTurns = computed(() => {
  if (!session.value?.turns) return []
  if (!searchQuery.value) return session.value.turns.slice(0, props.maxTurns)
  return session.value.turns
    .filter(t => t.content.includes(searchQuery.value))
    .slice(0, props.maxTurns)
})

// Methods -- use `function` declarations for consistency and hoisting

function handleClose() {
  emit('close', props.sessionId)
}

function toggleExpanded() {
  isExpanded.value = !isExpanded.value
}

async function handleRefresh() {
  await load()
}

// Watchers

watch(() => session.value?.state, (newState, oldState) => {
  if (newState && oldState && newState !== oldState) {
    emit('stateChange', props.sessionId, newState)
  }
})

// Lifecycle hooks come last

onMounted(async () => {
  await load()
})
</script>

<template>
  <div
    class="session-panel"
    :class="{ 'session-panel--compact': compact, 'session-panel--expanded': isExpanded }"
  >
    <!-- Loading state -->
    <div v-if="isLoading" class="session-panel__loader">
      <BaseSpinner />
    </div>

    <!-- Error state -->
    <div v-else-if="error" class="session-panel__error">
      <p>{{ error.message }}</p>
      <BaseButton variant="secondary" @click="handleRefresh">
        Retry
      </BaseButton>
    </div>

    <!-- Loaded state -->
    <template v-else-if="session">
      <header class="session-panel__header">
        <h2>{{ displayName }}</h2>
        <span class="session-panel__status" :data-state="session.state">
          {{ session.state }}
        </span>
        <BaseButton variant="ghost" size="sm" @click="toggleExpanded">
          {{ isExpanded ? 'Collapse' : 'Expand' }}
        </BaseButton>
        <BaseButton variant="ghost" size="sm" @click="handleClose">
          Close
        </BaseButton>
      </header>

      <div v-if="isExpanded" class="session-panel__body">
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Search turns..."
          class="session-panel__search"
        />
        <ul class="session-panel__turns">
          <li v-for="turn in filteredTurns" :key="turn.id">
            {{ turn.content }}
          </li>
        </ul>
      </div>
    </template>
  </div>
</template>

<!-- ALWAYS scoped unless there is a documented reason otherwise. -->
<style scoped>
.session-panel {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 1rem;
}

.session-panel--compact {
  padding: 0.5rem;
}

.session-panel__header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.session-panel__status {
  font-size: 0.75rem;
  text-transform: uppercase;
  padding: 0.125rem 0.5rem;
  border-radius: 4px;
}

.session-panel__status[data-state="Active"] {
  background-color: var(--color-success-bg);
  color: var(--color-success);
}

.session-panel__body {
  margin-top: 1rem;
}

.session-panel__search {
  width: 100%;
  padding: 0.5rem;
  margin-bottom: 0.5rem;
}

.session-panel__turns {
  list-style: none;
  padding: 0;
}
</style>
