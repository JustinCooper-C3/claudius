<script setup lang="ts">
import { ref, computed } from 'vue'

import type { GroupRecord } from '@/types'
import type { GroupStatus } from '@/composables/useGroupStatus'
import { usePixelarticons } from '@/composables'
import ContextBadge from '@/components/base/ContextBadge.vue'

const { getSvg } = usePixelarticons()

// ---------------------------------------------------------------------------
// Props & Emits
// ---------------------------------------------------------------------------

export type BadgeType = 'group' | 'ungrouped' | 'add'

interface Props {
  /** Group record, or null for special badges (All, Ungrouped, Add). */
  group: GroupRecord | null
  /** Determines rendering behavior. */
  badgeType: BadgeType
  /** Whether this badge is the selected group. */
  isActive: boolean
  /** Aggregate status for this group's sessions. */
  status: GroupStatus
  /** Number of projects in this group (for rich tooltip). */
  projectCount?: number
  /** Whether this badge is currently a drop target. */
  isDropTarget?: boolean
  /** Drop indicator position. */
  dropPosition?: 'before' | 'after' | null
}

const props = withDefaults(defineProps<Props>(), {
  projectCount: 0,
  isDropTarget: false,
  dropPosition: null,
})

const emit = defineEmits<{
  select: []
  contextmenu: [event: MouseEvent]
  dragstart: [event: DragEvent]
  dragend: [event: DragEvent]
  dragover: [event: DragEvent]
  dragleave: [event: DragEvent]
  drop: [event: DragEvent]
  'codebase-drop': [codebaseId: string]
}>()

// ---------------------------------------------------------------------------
// Computed
// ---------------------------------------------------------------------------

/** Badge display text: custom initials > auto-derived 2-letter abbreviation, .., or +. */
const badgeText = computed(() => {
  switch (props.badgeType) {
    case 'ungrouped':
      return '..'
    case 'add':
      return '+'
    case 'group':
      if (props.group?.initials) return props.group.initials
      return props.group?.name.slice(0, 2).toUpperCase() ?? '??'
  }
})

/** Icon name if group has one set, else null. */
const badgeIcon = computed(() => {
  if (props.badgeType !== 'group') return null
  return props.group?.icon ?? null
})

/** Resolved SVG string for the badge icon, or null. */
const iconSvg = computed(() => {
  if (!badgeIcon.value) return null
  return getSvg(badgeIcon.value)
})

/** Full group name for aria-label and tooltip. */
const groupName = computed(() => {
  switch (props.badgeType) {
    case 'ungrouped':
      return 'Ungrouped'
    case 'add':
      return 'Create new group'
    case 'group':
      return props.group?.name ?? 'Unknown'
  }
})

/** Whether this group has a non-idle status. */
const hasStatus = computed(() => props.status.priority !== 'idle')

/** Whether to show the done count next to the status dot. */
const showDoneCount = computed(() => props.status.priority === 'done' && props.status.doneCount > 0)

/** Whether this is the add button (uses different styling). */
const isAddBadge = computed(() => props.badgeType === 'add')

/** Only named groups are draggable. */
const isDraggable = computed(() => props.badgeType === 'group')

/** Whether a codebase is being dragged over this badge. */
const isCodebaseDropTarget = ref(false)

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Tooltip positioning (fixed, escapes overflow clipping)
// ---------------------------------------------------------------------------

const badgeRef = ref<HTMLElement | null>(null)
const tooltipVisible = ref(false)
const tooltipTop = ref(0)
const tooltipLeft = ref(0)

function showTooltip() {
  if (!badgeRef.value) return
  const rect = badgeRef.value.getBoundingClientRect()
  tooltipTop.value = rect.top + rect.height / 2
  tooltipLeft.value = rect.right + 10
  tooltipVisible.value = true
}

function hideTooltip() {
  tooltipVisible.value = false
}

function handleClick() {
  emit('select')
}

function handleContextMenu(event: MouseEvent) {
  emit('contextmenu', event)
}

function handleDragStart(event: DragEvent) {
  if (!isDraggable.value) return
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', props.group!.id)
  }
  emit('dragstart', event)
}

function handleDragEnd(event: DragEvent) {
  emit('dragend', event)
}

function handleDragOver(event: DragEvent) {
  const hasCodebase = event.dataTransfer?.types.includes('application/x-codebase-id')

  if (hasCodebase) {
    // Accept codebase drops on all non-add badges
    event.preventDefault()
    isCodebaseDropTarget.value = true
  } else if (isDraggable.value) {
    // Accept group reorder drops on draggable badges only
    event.preventDefault()
  }

  emit('dragover', event)
}

function handleDragLeave(event: DragEvent) {
  isCodebaseDropTarget.value = false
  emit('dragleave', event)
}

function handleDrop(event: DragEvent) {
  event.preventDefault()
  isCodebaseDropTarget.value = false

  // Check for codebase drop first
  if (event.dataTransfer?.types.includes('application/x-codebase-id')) {
    const codebaseId = event.dataTransfer.getData('application/x-codebase-id')
    if (codebaseId) {
      emit('codebase-drop', codebaseId)
      return
    }
  }

  // Otherwise it's a group reorder drop
  emit('drop', event)
}
</script>

<template>
  <button
    v-if="isAddBadge"
    ref="badgeRef"
    class="sidebar-rail-badge sidebar-rail-badge--add"
    :aria-label="groupName"
    role="tab"
    :aria-selected="false"
    @click="handleClick"
    @mouseenter="showTooltip"
    @mouseleave="hideTooltip"
  >
    <span class="sidebar-rail-badge__text sidebar-rail-badge__text--add">{{ badgeText }}</span>
  </button>

  <button
    v-else
    ref="badgeRef"
    class="sidebar-rail-badge"
    :class="{
      'sidebar-rail-badge--active': isActive,
      'sidebar-rail-badge--has-status': hasStatus,
      'sidebar-rail-badge--drop-before': isDropTarget && dropPosition === 'before',
      'sidebar-rail-badge--drop-after': isDropTarget && dropPosition === 'after',
      'sidebar-rail-badge--codebase-drop-target': isCodebaseDropTarget,
    }"
    role="tab"
    :aria-selected="isActive"
    :aria-label="groupName"
    :draggable="isDraggable ? 'true' : 'false'"
    @click="handleClick"
    @contextmenu.prevent="handleContextMenu"
    @mouseenter="showTooltip"
    @mouseleave="hideTooltip"
    @dragstart="handleDragStart"
    @dragend="handleDragEnd"
    @dragover="handleDragOver"
    @dragleave="handleDragLeave"
    @drop="handleDrop"
  >
    <ContextBadge
      :icon="badgeIcon"
      :initials="badgeText"
      :size="36"
      :active="isActive"
    />

    <!-- Status indicator dot (bottom-right) -->
    <span
      v-if="hasStatus"
      class="sidebar-rail-badge__status"
      aria-hidden="true"
    >
      <span
        class="sidebar-rail-badge__status-dot"
        :class="`sidebar-rail-badge__status-dot--${status.priority}`"
      />
      <span
        v-if="showDoneCount"
        class="sidebar-rail-badge__status-count"
      >{{ status.doneCount }}</span>
    </span>
  </button>

  <!-- Tooltip (teleported to body to escape rail overflow clipping) -->
  <Teleport to="body">
    <div
      v-if="tooltipVisible"
      class="sidebar-rail-badge-tooltip"
      :class="{ 'sidebar-rail-badge-tooltip--rich': hasStatus }"
      :style="{ top: `${tooltipTop}px`, left: `${tooltipLeft}px` }"
    >
      <template v-if="hasStatus">
        <span class="sidebar-rail-badge-tooltip__title">
          {{ groupName }} ({{ projectCount }} project{{ projectCount !== 1 ? 's' : '' }})
        </span>
        <span v-if="status.errorCount > 0" class="sidebar-rail-badge-tooltip__line">
          <span class="sidebar-rail-badge-tooltip__dot sidebar-rail-badge-tooltip__dot--error" />
          {{ status.errorCount }} errored
        </span>
        <span v-if="status.runningCount > 0" class="sidebar-rail-badge-tooltip__line">
          <span class="sidebar-rail-badge-tooltip__dot sidebar-rail-badge-tooltip__dot--running" />
          {{ status.runningCount }} running
        </span>
        <span v-if="status.doneCount > 0" class="sidebar-rail-badge-tooltip__line">
          <span class="sidebar-rail-badge-tooltip__dot sidebar-rail-badge-tooltip__dot--done" />
          {{ status.doneCount }} finished
        </span>
      </template>
      <template v-else>
        {{ groupName }}
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
/* ========== BASE BADGE ========== */

.sidebar-rail-badge {
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-heading);
  font-size: 8px;
  color: var(--text-secondary);
  background: var(--surface);
  border: none;
  cursor: pointer;
  position: relative;
  transition: background var(--transition-fast), color var(--transition-fast);
  letter-spacing: -0.5px;
  user-select: none;
  padding: 0;
}

.sidebar-rail-badge:hover {
  background: var(--surface-hover);
  color: var(--text-default);
}

/* Focus ring: visible on keyboard focus only */
.sidebar-rail-badge:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: -2px;
}

/* ========== ACTIVE STATE ========== */

.sidebar-rail-badge--active {
  background: var(--primary);
  color: var(--text-inverse);
}

.sidebar-rail-badge--active:hover {
  background: var(--primary);
  color: var(--text-inverse);
}

/* Drop indicator lines */
.sidebar-rail-badge--drop-before {
  border-top: 2px solid var(--accent);
}

.sidebar-rail-badge--drop-after {
  border-bottom: 2px solid var(--accent);
}

.sidebar-rail-badge--codebase-drop-target {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
  background: var(--surface-hover);
}

/* Active left border indicator (3px accent) */
.sidebar-rail-badge--active::before {
  content: '';
  position: absolute;
  left: -6px;
  top: 6px;
  bottom: 6px;
  width: 3px;
  background: var(--accent);
}

/* Hover left border indicator (shorter, muted) for non-active badges */
.sidebar-rail-badge:hover:not(.sidebar-rail-badge--active):not(.sidebar-rail-badge--add)::before {
  content: '';
  position: absolute;
  left: -6px;
  top: 12px;
  bottom: 12px;
  width: 3px;
  background: var(--text-muted);
}

/* ========== ADD BADGE ========== */

.sidebar-rail-badge--add {
  background: transparent;
  border: 1px dashed var(--stroke);
  color: var(--text-muted);
  font-family: var(--font-body);
  font-size: 18px;
  letter-spacing: 0;
  margin-top: 4px;
}

.sidebar-rail-badge--add:hover {
  color: var(--success);
  border-color: var(--success);
  background: var(--success-bg);
}

.sidebar-rail-badge__text--add {
  line-height: 1;
}

/* ========== CONTEXT BADGE (child) ========== */

/* ContextBadge inherits from the button — disable its own bg/color */
.sidebar-rail-badge :deep(.context-badge) {
  background: transparent;
  color: inherit;
}

.sidebar-rail-badge :deep(.context-badge:hover) {
  background: transparent;
  color: inherit;
}

/* ========== STATUS INDICATOR ========== */

.sidebar-rail-badge__status {
  position: absolute;
  bottom: -1px;
  right: -1px;
  display: flex;
  align-items: center;
  gap: 2px;
  z-index: 10;
  pointer-events: none;
}

.sidebar-rail-badge__status-dot {
  width: 8px;
  height: 8px;
  border: 1.5px solid var(--sunken);
}

.sidebar-rail-badge__status-dot--error {
  background: var(--status-error);
}

.sidebar-rail-badge__status-dot--running {
  background: var(--status-running);
  animation: sidebar-rail-badge-pulse 2s ease-in-out infinite;
}

.sidebar-rail-badge__status-dot--done {
  background: var(--status-done);
}

.sidebar-rail-badge__status-count {
  font-family: var(--font-mono);
  font-size: 8px;
  color: var(--status-done);
  line-height: 1;
  font-weight: bold;
  position: absolute;
  right: -8px;
  bottom: 0;
}

@keyframes sidebar-rail-badge-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

/* Old inline tooltip styles removed — tooltips now teleported to body */
</style>

<!-- Unscoped styles for teleported tooltip (renders outside component scope) -->
<style>
.sidebar-rail-badge-tooltip {
  position: fixed;
  transform: translateY(-50%);
  background: var(--elevated);
  border: 1px solid var(--stroke);
  color: var(--text-default);
  font-family: var(--font-body);
  font-size: 12px;
  padding: 4px 10px;
  white-space: nowrap;
  z-index: 10000;
  box-shadow: var(--shadow-md);
  pointer-events: none;
}

.sidebar-rail-badge-tooltip--rich {
  padding: 6px 10px;
  font-size: 11px;
  line-height: 1.6;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.sidebar-rail-badge-tooltip__title {
  font-size: 12px;
  color: var(--text-default);
  margin-bottom: 2px;
}

.sidebar-rail-badge-tooltip__line {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
}

.sidebar-rail-badge-tooltip__dot {
  width: 6px;
  height: 6px;
  flex-shrink: 0;
  display: inline-block;
}

.sidebar-rail-badge-tooltip__dot--error {
  background: var(--danger);
}

.sidebar-rail-badge-tooltip__dot--running {
  background: var(--accent);
}

.sidebar-rail-badge-tooltip__dot--done {
  background: var(--success);
}
</style>
