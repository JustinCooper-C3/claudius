<script setup lang="ts">
import { ref } from 'vue'

import type { SessionRowData } from '@/composables/useContentPanel'
import type { ProjectState } from '@/types/browser'

import ContentSessionRow from './ContentSessionRow.vue'
import ProjectStateBadge from '@/components/ProjectStateBadge.vue'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  /** Display name of the codebase (repo/directory). */
  codebaseName: string
  /** Full filesystem path of the codebase (shown in tooltip). */
  codebasePath?: string | null
  /** Sessions belonging to this codebase group. */
  sessions: SessionRowData[]
  /** Whether the group body is expanded. */
  expanded: boolean
  /** Total session count (shown as badge). */
  sessionCount: number
  /** ID of the currently selected session (for highlight). */
  selectedSessionId?: string | null
  /** Codebase (project) ID — enables drag-to-move between groups. */
  codebaseId?: string | null
  /** Project lifecycle state — drives badge + offline styling. Defaults to `active`. */
  state?: ProjectState
}

const props = withDefaults(defineProps<Props>(), {
  codebasePath: null,
  selectedSessionId: null,
  codebaseId: null,
  state: 'active',
})

// ---------------------------------------------------------------------------
// Emits
// ---------------------------------------------------------------------------

const emit = defineEmits<{
  toggle: []
  'session-click': [session: SessionRowData]
  'session-contextmenu': [session: SessionRowData, event: MouseEvent]
  'header-contextmenu': [event: MouseEvent]
}>()

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

function onHeaderClick() {
  emit('toggle')
}

function onHeaderKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    emit('toggle')
  }
}

function onHeaderContextmenu(event: MouseEvent) {
  event.preventDefault()
  emit('header-contextmenu', event)
}

// ---------------------------------------------------------------------------
// Drag support — lets user drag codebase header onto rail badges
// ---------------------------------------------------------------------------

const isDragging = ref(false)

function onDragStart(event: DragEvent) {
  if (!props.codebaseId || !event.dataTransfer) return
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-codebase-id', props.codebaseId)
  isDragging.value = true
}

function onDragEnd() {
  isDragging.value = false
}
</script>

<template>
  <div class="content-codebase">
    <!-- Header row -->
    <div
      class="content-codebase__header"
      :class="{
        'content-codebase__header--dragging': isDragging,
        'content-codebase__header--offline': state === 'offline',
      }"
      role="button"
      tabindex="0"
      :aria-expanded="expanded"
      :title="codebasePath ?? undefined"
      :draggable="!!codebaseId"
      @click="onHeaderClick"
      @keydown="onHeaderKeydown"
      @contextmenu="onHeaderContextmenu"
      @dragstart="onDragStart"
      @dragend="onDragEnd"
    >
      <span
        class="content-codebase__chevron"
        :class="{ 'content-codebase__chevron--expanded': expanded }"
        aria-hidden="true"
      >&#x25B8;</span>
      <span class="content-codebase__name">{{ codebaseName }}</span>
      <ProjectStateBadge :state="state" />
      <span class="content-codebase__count">{{ sessionCount }}</span>
    </div>

    <!-- Session rows -->
    <div v-show="expanded" class="content-codebase__sessions">
      <ContentSessionRow
        v-for="session in sessions"
        :key="session.id"
        :session="session"
        :is-selected="session.id === props.selectedSessionId"
        :is-open-in-tab="false"
        :is-flat="false"
        :show-codebase-tag="false"
        @click="emit('session-click', session)"
        @contextmenu="emit('session-contextmenu', session, $event)"
      />
    </div>
  </div>
</template>

<style scoped>
/* ---------- Root ---------- */
.content-codebase {
  display: flex;
  flex-direction: column;
}

/* ---------- Header ---------- */
.content-codebase__header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  cursor: pointer;
  user-select: none;
  transition: background var(--transition-fast);
}

.content-codebase__header:hover {
  background: var(--surface-hover);
}

.content-codebase__header--dragging {
  opacity: 0.5;
}

.content-codebase__header--offline {
  opacity: 0.6;
}

/* ---------- Chevron ---------- */
.content-codebase__chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 12px;
  flex-shrink: 0;
  font-size: 10px;
  color: var(--text-muted);
  transition: transform var(--transition-fast);
  transform: rotate(0deg);
}

.content-codebase__chevron--expanded {
  transform: rotate(90deg);
}

/* ---------- Name ---------- */
.content-codebase__name {
  font-family: var(--font-body);
  font-size: 11px;
  color: var(--text-default);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}

/* ---------- Count badge ---------- */
.content-codebase__count {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-muted);
  flex-shrink: 0;
}

/* ---------- Sessions container ---------- */
.content-codebase__sessions {
  display: flex;
  flex-direction: column;
}
</style>
