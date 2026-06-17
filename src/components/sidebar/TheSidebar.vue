<script setup lang="ts">
import { ref, computed } from 'vue'

import SidebarRail from './SidebarRail.vue'
import SidebarContentPanel from './SidebarContentPanel.vue'
import { useBrowserStore } from '@/stores/useBrowserStore'
import { useSidebarResize } from '@/composables/useSidebarResize'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

defineProps<{
  isVisible: boolean
}>()

const emit = defineEmits<{
  /** Emitted when the user selects a different group in the rail. */
  'select-group': [groupId: string]
  /** Emitted when user clicks a session to preview/open it. */
  'open-session': [sessionMeta: import('@/types/browser').SessionMeta]
  /** Emitted when user explicitly resumes a session. */
  'resume-session': [sessionMeta: import('@/types/browser').SessionMeta]
  /** Passthrough for the "Open in terminal" session action (T-014). */
  'open-in-terminal': [sessionMeta: import('@/types/browser').SessionMeta]
}>()

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

const store = useBrowserStore()

// ---------------------------------------------------------------------------
// Resize
// ---------------------------------------------------------------------------

const { sidebarWidth, isDragging, onDragStart } = useSidebarResize({
  minWidth: 200,
  maxWidth: 500,
  defaultWidth: 280,
})

// ---------------------------------------------------------------------------
// Group selection (local state)
// ---------------------------------------------------------------------------

const selectedGroupId = computed(() => {
  // Default: first sorted group, or '__ungrouped__' if no groups exist
  const first = store.sortedGroups[0]
  return first?.id ?? '__ungrouped__'
})

const selectedGroupIdOverride = ref<string | null>(null)

const activeGroupId = computed(() => selectedGroupIdOverride.value ?? selectedGroupId.value)

const selectedGroupName = computed(() => {
  if (activeGroupId.value === '__ungrouped__') return 'Ungrouped'

  const group = store.findGroupById(activeGroupId.value)
  return group?.name ?? 'Unknown'
})

const selectedProjectCount = computed(() => {
  if (activeGroupId.value === '__ungrouped__') {
    return store.sortedProjects.filter((p) => !p.group_id).length
  }
  return store.sortedProjects.filter((p) => p.group_id === activeGroupId.value).length
})

function handleSelectGroup(groupId: string) {
  selectedGroupIdOverride.value = groupId
  emit('select-group', groupId)
}
</script>

<template>
  <aside
    v-show="isVisible"
    class="sidebar"
    :style="{ width: `${sidebarWidth}px` }"
    :class="{ 'sidebar--dragging': isDragging }"
  >
    <!-- Group rail (48px fixed) -->
    <SidebarRail
      :selected-group-id="activeGroupId"
      @select-group="handleSelectGroup"
    />

    <!-- Content panel (flex: 1) -->
    <SidebarContentPanel
      :context-id="activeGroupId"
      :context-name="selectedGroupName"
      :codebase-count="selectedProjectCount"
      @open-session="(meta) => emit('open-session', meta)"
      @resume-session="(meta) => emit('resume-session', meta)"
      @open-in-terminal="(meta) => emit('open-in-terminal', meta)"
    />

    <!-- Resize handle -->
    <div
      class="sidebar__resize-handle"
      @mousedown="onDragStart"
    />
  </aside>
</template>

<style scoped>
.sidebar {
  position: relative;
  display: flex;
  flex-direction: row;
  height: 100%;
  background-color: var(--surface);
  border-right: 1px solid var(--stroke);
  flex-shrink: 0;
  overflow: hidden;
}

.sidebar--dragging {
  user-select: none;
}

/* Resize handle */
.sidebar__resize-handle {
  position: absolute;
  top: 0;
  right: -3px;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  z-index: 10;
}

.sidebar__resize-handle:hover {
  background-color: var(--info);
  opacity: 0.3;
}
</style>
