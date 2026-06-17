<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import BaseModal from '@/components/base/BaseModal.vue'
import { useBrowserStore } from '@/stores/useBrowserStore'
import { createLogger } from '@/utils/logger'

const log = createLogger('components:CleanupStaleModal')

// ---------------------------------------------------------------------------
// Props & Emits — v-model:open style (modelValue + update:modelValue)
// ---------------------------------------------------------------------------

const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

const store = useBrowserStore()

// ---------------------------------------------------------------------------
// Selection state — keyed by project id. Pre-selected on modal open.
// ---------------------------------------------------------------------------

const selectedIds = ref<Set<string>>(new Set())

/** Whether the user is currently confirming a destructive delete. */
const confirmingDelete = ref(false)

/** Busy flag — prevents double-submits while actions are in flight. */
const busy = ref(false)

const staleProjects = computed(() => store.staleProjects)

const hasSelection = computed(() => selectedIds.value.size > 0)

const selectedCount = computed(() => selectedIds.value.size)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatTimestamp(raw: string): string {
  if (!raw) return 'unknown'
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return raw
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function isChecked(id: string): boolean {
  return selectedIds.value.has(id)
}

function toggleChecked(id: string): void {
  const next = new Set(selectedIds.value)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  selectedIds.value = next
}

function preselectAll(): void {
  selectedIds.value = new Set(store.staleProjects.map((p) => p.id))
}

function resetTransientState(): void {
  confirmingDelete.value = false
  busy.value = false
}

// ---------------------------------------------------------------------------
// Lifecycle — fetch on open, reset on close
// ---------------------------------------------------------------------------

watch(
  () => props.modelValue,
  async (isOpen, wasOpen) => {
    if (isOpen && !wasOpen) {
      resetTransientState()
      await store.fetchStaleProjects()
      preselectAll()
      log.info('cleanup modal opened', { count: store.staleProjects.length })
    } else if (!isOpen && wasOpen) {
      resetTransientState()
      selectedIds.value = new Set()
    }
  },
  { immediate: true },
)

// Keep the pre-selection fresh if the stale list repopulates while open.
watch(
  () => store.staleProjects,
  (list) => {
    if (!props.modelValue) return
    // Only auto-select new ids the user hasn't explicitly touched yet —
    // on first populate we seed all; on refetch we leave user picks alone.
    if (selectedIds.value.size === 0) {
      selectedIds.value = new Set(list.map((p) => p.id))
    }
  },
)

// ---------------------------------------------------------------------------
// Close handling
// ---------------------------------------------------------------------------

function close(): void {
  emit('update:modelValue', false)
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

async function handleArchiveSelected(): Promise<void> {
  if (!hasSelection.value || busy.value) return
  busy.value = true
  const ids = Array.from(selectedIds.value)
  log.info('archiving selected stale projects', { count: ids.length })
  try {
    // Run sequentially — keeps optimistic-update rollbacks coherent and
    // avoids hammering the registry's atomic-write lock.
    for (const id of ids) {
      await store.archiveProject(id)
    }
    await store.fetchStaleProjects()
    close()
  } finally {
    busy.value = false
  }
}

function requestDelete(): void {
  if (!hasSelection.value || busy.value) return
  confirmingDelete.value = true
}

function cancelDelete(): void {
  confirmingDelete.value = false
}

async function handleDeleteSelected(): Promise<void> {
  if (!hasSelection.value || busy.value) return
  busy.value = true
  const ids = Array.from(selectedIds.value)
  log.info('deleting selected stale projects', { count: ids.length })
  try {
    for (const id of ids) {
      await store.deleteProject(id)
    }
    await store.fetchStaleProjects()
    confirmingDelete.value = false
    close()
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <BaseModal
    :open="modelValue"
    title="Cleanup stale projects"
    max-width="560px"
    @close="close"
  >
    <div class="cleanup-stale">
      <p v-if="staleProjects.length === 0" class="cleanup-stale__empty">
        No stale projects. Nothing to clean up.
      </p>

      <template v-else>
        <p class="cleanup-stale__intro">
          These projects haven't been seen in 30+ days but their drives are still mounted.
          Review the list below and choose what to do.
        </p>

        <ul class="cleanup-stale__list" role="list">
          <li
            v-for="project in staleProjects"
            :key="project.id"
            class="cleanup-stale__item"
          >
            <label class="cleanup-stale__row">
              <input
                type="checkbox"
                class="cleanup-stale__checkbox"
                :checked="isChecked(project.id)"
                :data-testid="`cleanup-checkbox-${project.id}`"
                :aria-label="`Select ${project.display_name} for cleanup`"
                @change="toggleChecked(project.id)"
              />
              <span class="cleanup-stale__meta">
                <span class="cleanup-stale__name">{{ project.display_name }}</span>
                <span class="cleanup-stale__path">{{ project.display_path }}</span>
                <span class="cleanup-stale__lastseen">
                  Last seen {{ formatTimestamp(project.last_seen_at) }}
                </span>
              </span>
            </label>
          </li>
        </ul>
      </template>

      <p class="cleanup-stale__reassurance" role="note">
        This never modifies Claude Code's own data.
      </p>

      <div
        v-if="confirmingDelete"
        class="cleanup-stale__confirm"
        role="alertdialog"
        aria-label="Confirm delete"
      >
        <p class="cleanup-stale__confirm-text">
          Permanently delete {{ selectedCount }}
          {{ selectedCount === 1 ? 'project' : 'projects' }} from the Claudius registry?
          This cannot be undone.
        </p>
        <div class="cleanup-stale__confirm-actions">
          <button
            type="button"
            class="cleanup-stale__btn cleanup-stale__btn--secondary"
            :disabled="busy"
            data-testid="cleanup-delete-cancel"
            @click="cancelDelete"
          >
            Cancel
          </button>
          <button
            type="button"
            class="cleanup-stale__btn cleanup-stale__btn--danger"
            :disabled="busy"
            data-testid="cleanup-delete-confirm"
            @click="handleDeleteSelected"
          >
            Yes, delete {{ selectedCount }}
          </button>
        </div>
      </div>
    </div>

    <template #footer>
      <button
        type="button"
        class="cleanup-stale__btn cleanup-stale__btn--secondary"
        data-testid="cleanup-close"
        @click="close"
      >
        Close
      </button>
      <button
        type="button"
        class="cleanup-stale__btn cleanup-stale__btn--danger"
        :disabled="!hasSelection || busy || staleProjects.length === 0"
        data-testid="cleanup-delete-selected"
        @click="requestDelete"
      >
        Delete selected
      </button>
      <button
        type="button"
        class="cleanup-stale__btn cleanup-stale__btn--primary"
        :disabled="!hasSelection || busy || staleProjects.length === 0"
        data-testid="cleanup-archive-selected"
        @click="handleArchiveSelected"
      >
        Archive selected
      </button>
    </template>
  </BaseModal>
</template>

<style scoped>
.cleanup-stale {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-width: 0;
}

.cleanup-stale__intro {
  color: var(--text-secondary);
  font-size: 13px;
  margin: 0;
}

.cleanup-stale__empty {
  color: var(--text-muted);
  font-size: 13px;
  margin: 0;
  padding: 1rem 0;
  text-align: center;
}

.cleanup-stale__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  max-height: 50vh;
  overflow-y: auto;
  border: 1px solid var(--stroke);
  border-radius: var(--radius);
}

.cleanup-stale__item {
  border-bottom: 1px solid var(--stroke);
}

.cleanup-stale__item:last-child {
  border-bottom: none;
}

.cleanup-stale__row {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
  padding: 0.55rem 0.75rem;
  cursor: pointer;
  transition: background-color var(--transition-fast);
}

.cleanup-stale__row:hover {
  background-color: var(--surface-hover);
}

.cleanup-stale__checkbox {
  margin-top: 0.2rem;
  flex-shrink: 0;
  cursor: pointer;
}

.cleanup-stale__meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.cleanup-stale__name {
  font-weight: 600;
  color: var(--text-default);
  font-size: 13px;
}

.cleanup-stale__path {
  color: var(--text-secondary);
  font-size: 12px;
  font-family: var(--font-mono, monospace);
  word-break: break-all;
}

.cleanup-stale__lastseen {
  color: var(--text-muted);
  font-size: 11px;
}

.cleanup-stale__reassurance {
  color: var(--text-muted);
  font-size: 11px;
  margin: 0;
  font-style: italic;
}

.cleanup-stale__confirm {
  border: 1px solid var(--danger, var(--warning));
  border-radius: var(--radius);
  padding: 0.75rem;
  background-color: var(--danger-bg, var(--surface-hover));
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.cleanup-stale__confirm-text {
  margin: 0;
  font-size: 13px;
  color: var(--text-default);
}

.cleanup-stale__confirm-actions {
  display: flex;
  gap: 0.5rem;
  justify-content: flex-end;
}

.cleanup-stale__btn {
  border: none;
  border-radius: 6px;
  padding: 0.4rem 1rem;
  font-family: var(--font-sans);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--transition-fast),
    opacity var(--transition-fast);
}

.cleanup-stale__btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.cleanup-stale__btn--primary {
  background-color: var(--info);
  color: #fff;
}

.cleanup-stale__btn--primary:hover:not(:disabled) {
  filter: brightness(1.08);
}

.cleanup-stale__btn--secondary {
  background-color: var(--surface-hover);
  color: var(--text-default);
}

.cleanup-stale__btn--secondary:hover:not(:disabled) {
  background-color: var(--stroke);
}

.cleanup-stale__btn--danger {
  background-color: var(--danger, var(--warning));
  color: #fff;
}

.cleanup-stale__btn--danger:hover:not(:disabled) {
  filter: brightness(1.08);
}

.cleanup-stale__btn:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: 2px;
}
</style>
