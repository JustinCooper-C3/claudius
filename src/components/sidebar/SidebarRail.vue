<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onBeforeUnmount } from 'vue'

import { useBrowserStore } from '@/stores/useBrowserStore'
import { useGroupStatus } from '@/composables/useGroupStatus'
import SidebarRailBadge from './SidebarRailBadge.vue'
import BaseContextMenu from '@/components/base/BaseContextMenu.vue'
import BaseModal from '@/components/base/BaseModal.vue'
import ContextSettingsModal from './ContextSettingsModal.vue'

import type { ContextMenuItem } from '@/types'
import type { GroupRecord } from '@/types'
import type { GroupStatus } from '@/composables/useGroupStatus'

// ---------------------------------------------------------------------------
// Props & Emits
// ---------------------------------------------------------------------------

interface Props {
  /** Currently selected group ID (a UUID or '__ungrouped__'). */
  selectedGroupId: string
}

const props = defineProps<Props>()

const emit = defineEmits<{
  'select-group': [groupId: string]
}>()

// ---------------------------------------------------------------------------
// Store & Composables
// ---------------------------------------------------------------------------

const store = useBrowserStore()
const { getGroupStatus } = useGroupStatus()

// ---------------------------------------------------------------------------
// Badge list — computed ordering
// ---------------------------------------------------------------------------

/** Whether ungrouped projects exist. */
const hasUngrouped = computed(() => store.sortedProjects.some((p) => !p.group_id))

/** Number of projects per group. */
const projectCountByGroup = computed(() => {
  const counts = new Map<string, number>()

  for (const group of store.sortedGroups) {
    counts.set(group.id, store.sortedProjects.filter((p) => p.group_id === group.id).length)
  }

  counts.set('__ungrouped__', store.sortedProjects.filter((p) => !p.group_id).length)

  return counts
})

// ---------------------------------------------------------------------------
// Keyboard navigation
// ---------------------------------------------------------------------------

const railRef = ref<HTMLElement | null>(null)

/** Collect all focusable badge elements inside the rail. */
function getBadgeElements(): HTMLElement[] {
  if (!railRef.value) return []
  return Array.from(railRef.value.querySelectorAll<HTMLElement>('[role="tab"]'))
}

function handleKeydown(event: KeyboardEvent) {
  const badges = getBadgeElements()
  if (badges.length === 0) return

  const currentIndex = badges.findIndex((el) => el === document.activeElement)

  switch (event.key) {
    case 'ArrowDown': {
      event.preventDefault()
      const next = currentIndex < badges.length - 1 ? currentIndex + 1 : 0
      badges[next].focus()
      break
    }
    case 'ArrowUp': {
      event.preventDefault()
      const prev = currentIndex > 0 ? currentIndex - 1 : badges.length - 1
      badges[prev].focus()
      break
    }
    case 'Enter':
    case ' ':
      // Handled by the badge's own click handler via native button behavior
      break
  }
}

// ---------------------------------------------------------------------------
// Context menu
// ---------------------------------------------------------------------------

const contextMenuOpen = ref(false)
const contextMenuX = ref(0)
const contextMenuY = ref(0)
const contextMenuGroupId = ref<string | null>(null)

// Settings modal state
const settingsModalOpen = ref(false)
const settingsModalGroup = ref<GroupRecord | null>(null)

const contextMenuItems = computed<ContextMenuItem[]>(() => {
  if (!contextMenuGroupId.value) return []

  const status = getGroupStatus(contextMenuGroupId.value)
  const items: ContextMenuItem[] = [
    { label: 'Settings', action: 'settings' },
    { label: 'Rename group', action: 'rename' },
    { label: 'Delete group', action: 'delete' },
  ]

  if (status.priority !== 'idle') {
    items.push({ separator: true })
    items.push({ label: 'Clear all alerts', action: 'clear-alerts' })
  }

  return items
})

function handleBadgeContextMenu(groupId: string, event: MouseEvent) {
  // Suppress context menu on special badges
  if (groupId === '__ungrouped__' || groupId === '__add__') {
    return
  }

  contextMenuGroupId.value = groupId
  contextMenuX.value = event.clientX
  contextMenuY.value = event.clientY
  contextMenuOpen.value = true
}

function handleContextMenuClose() {
  contextMenuOpen.value = false
  contextMenuGroupId.value = null
}

async function handleContextMenuSelect(action: string) {
  const groupId = contextMenuGroupId.value
  if (!groupId) return

  switch (action) {
    case 'settings': {
      settingsModalGroup.value = store.findGroupById(groupId) ?? null
      settingsModalOpen.value = true
      handleContextMenuClose()
      return
    }
    case 'rename': {
      handleContextMenuClose()
      startRename(groupId)
      return
    }
    case 'delete': {
      await store.deleteGroup(groupId)
      // If the deleted group was selected, fall back to first group or ungrouped
      if (props.selectedGroupId === groupId) {
        const firstGroup = store.sortedGroups.find((g) => g.id !== groupId)
        emit('select-group', firstGroup?.id ?? '__ungrouped__')
      }
      break
    }
    case 'clear-alerts': {
      // No-op until status tracking is wired
      break
    }
  }

  handleContextMenuClose()
}

// ---------------------------------------------------------------------------
// Settings modal handlers
// ---------------------------------------------------------------------------

function handleSettingsModalClose() {
  settingsModalOpen.value = false
  settingsModalGroup.value = null
}

async function handleSettingsModalSave(icon: string | null, initials: string | null) {
  const groupId = settingsModalGroup.value?.id
  if (!groupId) return

  await store.updateGroupAppearance(groupId, icon, initials)
  handleSettingsModalClose()
}

// ---------------------------------------------------------------------------
// Inline input (shared for add + rename)
// ---------------------------------------------------------------------------

const groupModalOpen = ref(false)
const inlineInputValue = ref('')
const inlineInputMode = ref<'add' | 'rename'>('add')
const inlineInputGroupId = ref<string | null>(null)
const groupInputRef = ref<HTMLInputElement | null>(null)

async function handleAddGroup() {
  inlineInputMode.value = 'add'
  inlineInputValue.value = ''
  inlineInputGroupId.value = null
  groupModalOpen.value = true
  await nextTick()
  groupInputRef.value?.focus()
}

function startRename(groupId: string) {
  const group = store.findGroupById(groupId)
  inlineInputMode.value = 'rename'
  inlineInputValue.value = group?.name ?? ''
  inlineInputGroupId.value = groupId
  groupModalOpen.value = true
  nextTick(() => {
    groupInputRef.value?.focus()
    groupInputRef.value?.select()
  })
}

async function handleInlineInputConfirm() {
  const trimmed = inlineInputValue.value.trim()
  if (!trimmed) {
    handleInlineInputCancel()
    return
  }

  if (inlineInputMode.value === 'add') {
    const group = await store.createGroup(trimmed)
    if (group) {
      emit('select-group', group.id)
    }
  } else if (inlineInputMode.value === 'rename' && inlineInputGroupId.value) {
    await store.renameGroup(inlineInputGroupId.value, trimmed)
  }

  groupModalOpen.value = false
  inlineInputValue.value = ''
  inlineInputGroupId.value = null
}

function handleInlineInputCancel() {
  groupModalOpen.value = false
  inlineInputValue.value = ''
  inlineInputGroupId.value = null
}

function handleGroupInputKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault()
    handleInlineInputConfirm()
  }
}

const groupModalTitle = computed(() =>
  inlineInputMode.value === 'add' ? 'New Group' : 'Rename Group',
)

const groupModalConfirmLabel = computed(() =>
  inlineInputMode.value === 'add' ? 'Create' : 'Rename',
)

const groupModalConfirmDisabled = computed(() => inlineInputValue.value.trim() === '')

// ---------------------------------------------------------------------------
// Drag-reorder groups
// ---------------------------------------------------------------------------

const dragSourceId = ref<string | null>(null)
const dropTargetId = ref<string | null>(null)
const dropPosition = ref<'before' | 'after' | null>(null)

function handleBadgeDragStart(groupId: string) {
  dragSourceId.value = groupId
}

function handleBadgeDragEnd() {
  dragSourceId.value = null
  dropTargetId.value = null
  dropPosition.value = null
}

function handleBadgeDragOver(groupId: string, event: DragEvent) {
  if (!groupId || groupId === dragSourceId.value) {
    dropTargetId.value = null
    dropPosition.value = null
    return
  }
  event.preventDefault()
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const midpoint = rect.top + rect.height / 2
  dropTargetId.value = groupId
  dropPosition.value = event.clientY < midpoint ? 'before' : 'after'
}

function handleBadgeDragLeave(groupId: string) {
  if (dropTargetId.value === groupId) {
    dropTargetId.value = null
    dropPosition.value = null
  }
}

function handleBadgeDrop(groupId: string) {
  if (!dragSourceId.value || !groupId || groupId === dragSourceId.value) return

  const ordered = store.sortedGroups.map((g) => g.id)
  const sourceIdx = ordered.indexOf(dragSourceId.value)
  if (sourceIdx === -1) return

  ordered.splice(sourceIdx, 1)
  const targetIdx = ordered.indexOf(groupId)
  const insertIdx = dropPosition.value === 'after' ? targetIdx + 1 : targetIdx
  ordered.splice(insertIdx, 0, dragSourceId.value)

  store.reorderGroups(ordered)
  handleBadgeDragEnd()
}

// ---------------------------------------------------------------------------
// Codebase drag-to-group
// ---------------------------------------------------------------------------

async function handleCodebaseDrop(targetGroupId: string, codebaseId: string) {
  const groupId = targetGroupId === '__ungrouped__' ? null : targetGroupId
  await store.updateGroup(codebaseId, groupId)
}

// ---------------------------------------------------------------------------
// Status computation helpers
// ---------------------------------------------------------------------------

/** Idle status constant to avoid creating new objects on every render. */
const IDLE_STATUS: GroupStatus = {
  priority: 'idle',
  errorCount: 0,
  runningCount: 0,
  doneCount: 0,
}

function getStatusForGroup(groupId: string): GroupStatus {
  return getGroupStatus(groupId)
}

// ---------------------------------------------------------------------------
// Aria live region for status announcements
// ---------------------------------------------------------------------------

const statusAnnouncement = ref('')

// Lifecycle — could watch status changes and update announcement in the future

onMounted(() => {
  // Placeholder for future status change watching
})

onBeforeUnmount(() => {
  // Cleanup if needed
})
</script>

<template>
  <div
    ref="railRef"
    class="sidebar-rail"
    role="tablist"
    aria-orientation="vertical"
    aria-label="Project groups"
    @keydown="handleKeydown"
  >
    <!-- Sorted group badges -->
    <SidebarRailBadge
      v-for="group in store.sortedGroups"
      :key="group.id"
      :group="group"
      badge-type="group"
      :is-active="selectedGroupId === group.id"
      :status="getStatusForGroup(group.id)"
      :project-count="projectCountByGroup.get(group.id) ?? 0"
      :is-drop-target="dropTargetId === group.id"
      :drop-position="dropTargetId === group.id ? dropPosition : null"
      @select="emit('select-group', group.id)"
      @contextmenu="(event: MouseEvent) => handleBadgeContextMenu(group.id, event)"
      @dragstart="() => handleBadgeDragStart(group.id)"
      @dragend="handleBadgeDragEnd"
      @dragover="(event: DragEvent) => handleBadgeDragOver(group.id, event)"
      @dragleave="() => handleBadgeDragLeave(group.id)"
      @drop="() => handleBadgeDrop(group.id)"
      @codebase-drop="(codebaseId: string) => handleCodebaseDrop(group.id, codebaseId)"
    />

    <!-- Ungrouped badge (conditional) -->
    <SidebarRailBadge
      v-if="hasUngrouped"
      :group="null"
      badge-type="ungrouped"
      :is-active="selectedGroupId === '__ungrouped__'"
      :status="getStatusForGroup('__ungrouped__')"
      :project-count="projectCountByGroup.get('__ungrouped__') ?? 0"
      @select="emit('select-group', '__ungrouped__')"
      @contextmenu="() => {}"
      @codebase-drop="(codebaseId: string) => handleCodebaseDrop('__ungrouped__', codebaseId)"
    />

    <!-- Divider before add button -->
    <div class="sidebar-rail__divider" role="separator" aria-hidden="true" />

    <!-- Add group button -->
    <SidebarRailBadge
      :group="null"
      badge-type="add"
      :is-active="false"
      :status="IDLE_STATUS"
      @select="handleAddGroup"
      @contextmenu="() => {}"
    />

    <!-- Aria live region for status change announcements -->
    <div
      class="sidebar-rail__live-region"
      aria-live="polite"
      aria-atomic="true"
    >
      {{ statusAnnouncement }}
    </div>

  </div>

  <!-- Group name modal (add / rename) -->
  <BaseModal
    :open="groupModalOpen"
    :title="groupModalTitle"
    max-width="360px"
    @close="handleInlineInputCancel"
  >
    <input
      ref="groupInputRef"
      v-model="inlineInputValue"
      class="group-modal__input"
      type="text"
      placeholder="Group name..."
      @keydown="handleGroupInputKeydown"
    />
    <template #footer>
      <button
        class="group-modal__btn group-modal__btn--cancel"
        type="button"
        @click="handleInlineInputCancel"
      >
        Cancel
      </button>
      <button
        class="group-modal__btn group-modal__btn--primary"
        type="button"
        :disabled="groupModalConfirmDisabled"
        @click="handleInlineInputConfirm"
      >
        {{ groupModalConfirmLabel }}
      </button>
    </template>
  </BaseModal>

  <!-- Context settings modal -->
  <ContextSettingsModal
    :open="settingsModalOpen"
    :group="settingsModalGroup"
    @close="handleSettingsModalClose"
    @save="handleSettingsModalSave"
  />

  <!-- Context menu (teleported to body by BaseContextMenu) -->
  <BaseContextMenu
    :open="contextMenuOpen"
    :x="contextMenuX"
    :y="contextMenuY"
    :items="contextMenuItems"
    @close="handleContextMenuClose"
    @select="handleContextMenuSelect"
  />
</template>

<style scoped>
.sidebar-rail {
  width: 48px;
  flex-shrink: 0;
  background: var(--sunken);
  border-right: 1px solid var(--stroke);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 8px 0;
  gap: 4px;
  overflow-y: auto;
  overflow-x: hidden;
}

.sidebar-rail__divider {
  width: 24px;
  height: 1px;
  background: var(--stroke);
  margin: 4px 0;
  flex-shrink: 0;
}

/* Visually hidden but accessible to screen readers */
.sidebar-rail__live-region {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

/* Group modal input */
.group-modal__input {
  background: var(--surface);
  border: 1px solid var(--stroke);
  border-radius: 0;
  color: var(--text-default);
  font-family: var(--font-input);
  font-size: 14px;
  padding: 8px 10px;
  outline: none;
  width: 100%;
  box-sizing: border-box;
}

.group-modal__input:focus {
  border-color: var(--accent);
}

.group-modal__input::placeholder {
  color: var(--text-muted);
}

/* Group modal buttons */
.group-modal__btn {
  font-family: var(--font-body);
  font-size: 13px;
  padding: 6px 16px;
  border-radius: 0;
  border: none;
  cursor: pointer;
  transition:
    background-color var(--transition-fast),
    opacity var(--transition-fast);
}

.group-modal__btn--cancel {
  background: transparent;
  color: var(--text-secondary);
}

.group-modal__btn--cancel:hover {
  color: var(--text-default);
}

.group-modal__btn--primary {
  background: var(--primary);
  color: var(--text-inverse);
}

.group-modal__btn--primary:hover {
  opacity: 0.9;
}

.group-modal__btn--primary:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
</style>
