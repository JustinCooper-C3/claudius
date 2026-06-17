<script setup lang="ts">
// ---------------------------------------------------------------------------
// WorkspaceTabBar
// ---------------------------------------------------------------------------
// Horizontal tab strip for the workspace. Renders a fixed, non-closable
// leading "Terminal" entry (the terminal-grid workspace view) followed by
// preview tabs with close buttons, drag-to-reorder, and correct ARIA
// attributes. Fixed 38px height with horizontal scroll on overflow.
//
// The Terminal entry is NOT part of the `tabs` array, so tab commands
// (tab.goTo1-9, tab.next, tab.previous, tab.close) never touch it (T-012).
// ---------------------------------------------------------------------------

import { ref } from 'vue'
import type { TabEntry } from '@/types/workspace'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  /** Ordered tab array for the current context. */
  tabs: TabEntry[]
  /** Tab ID of the currently active tab, or null if none. */
  activeTabId: string | null
  /** True while the terminal workspace view is shown (Terminal entry active). */
  terminalActive?: boolean
}

withDefaults(defineProps<Props>(), {
  terminalActive: false,
})

// ---------------------------------------------------------------------------
// Emits
// ---------------------------------------------------------------------------

const emit = defineEmits<{
  /** Tab clicked: switch to this tab. */
  select: [tabId: string]
  /** Close button clicked: remove this tab. */
  close: [tabId: string]
  /** Drag-and-drop reorder completed. */
  reorder: [fromIndex: number, toIndex: number]
  /** Fixed Terminal entry clicked: switch to the terminal workspace view. */
  'select-terminal': []
}>()

// ---------------------------------------------------------------------------
// Tab display helpers
// ---------------------------------------------------------------------------

/** Derive a display title from session metadata. */
function getTabTitle(tab: TabEntry): string {
  if (!tab.sessionMeta) return 'New Session'
  return tab.sessionMeta.last_prompt || tab.sessionMeta.slug || tab.sessionMeta.id
}

/** Derive a codebase name from the session's project_id (last path segment). */
function getCodebaseName(tab: TabEntry): string {
  const path = tab.sessionMeta?.project_id
  if (!path) return ''
  // Extract last path segment from project_id (e.g. "C:/Dev/claudius" -> "claudius")
  const segments = path.replace(/\\/g, '/').split('/')
  return segments[segments.length - 1] || path
}

/** Derive the lens tag from the config dir slug (non-default only). */
function getLensTag(tab: TabEntry): string | null {
  const configDir = tab.sessionMeta?.config_dir
  if (!configDir) return null
  // The slug is the last segment of the config dir path
  const segments = configDir.replace(/\\/g, '/').split('/')
  const slug = segments[segments.length - 1] || null
  // Convention: default config dirs have the project slug; non-default have a custom name.
  // We show the lens tag only for non-default. Since we can't check is_default from
  // SessionMeta alone, we show the slug if it differs from the project slug.
  const projectSlug = tab.sessionMeta?.slug
  if (slug && slug !== projectSlug) return slug
  return null
}

// ---------------------------------------------------------------------------
// Drag-and-drop state
// ---------------------------------------------------------------------------

const dragSourceIndex = ref<number | null>(null)
const dragOverIndex = ref<number | null>(null)
const dragOverSide = ref<'left' | 'right' | null>(null)

function handleDragStart(event: DragEvent, index: number): void {
  if (!event.dataTransfer) return
  dragSourceIndex.value = index
  event.dataTransfer.setData('text/plain', String(index))
  event.dataTransfer.effectAllowed = 'move'
}

function handleDragEnd(): void {
  dragSourceIndex.value = null
  dragOverIndex.value = null
  dragOverSide.value = null
}

function handleDragOver(event: DragEvent, index: number): void {
  event.preventDefault()
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move'
  }

  if (dragSourceIndex.value === null || index === dragSourceIndex.value) {
    dragOverIndex.value = null
    dragOverSide.value = null
    return
  }

  dragOverIndex.value = index
  dragOverSide.value = index < dragSourceIndex.value ? 'left' : 'right'
}

function handleDragLeave(index: number): void {
  if (dragOverIndex.value === index) {
    dragOverIndex.value = null
    dragOverSide.value = null
  }
}

function handleDrop(event: DragEvent, targetIndex: number): void {
  event.preventDefault()
  const srcIdx = Number(event.dataTransfer?.getData('text/plain'))
  if (Number.isNaN(srcIdx) || srcIdx === targetIndex) return

  emit('reorder', srcIdx, targetIndex)

  dragSourceIndex.value = null
  dragOverIndex.value = null
  dragOverSide.value = null
}

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

function handleTabClick(tabId: string): void {
  emit('select', tabId)
}

function handleCloseClick(event: MouseEvent, tabId: string): void {
  event.stopPropagation()
  emit('close', tabId)
}
</script>

<template>
  <div
    class="tab-bar"
    role="tablist"
    aria-label="Open sessions"
  >
    <!-- Fixed, non-closable Terminal entry (terminal-grid workspace view) -->
    <button
      type="button"
      class="tab-bar__terminal"
      :class="{ 'tab-bar__terminal--active': terminalActive }"
      role="tab"
      aria-label="Terminal"
      :aria-selected="terminalActive"
      :tabindex="terminalActive ? 0 : -1"
      @click="emit('select-terminal')"
    >
      Terminal
    </button>

    <div
      v-for="(tab, index) in tabs"
      :key="tab.tabId"
      class="tab-bar__tab"
      :class="{
        'tab-bar__tab--active': tab.tabId === activeTabId && !terminalActive,
        'tab-bar__tab--unpinned': !tab.pinned,
        'tab-bar__tab--dragging': dragSourceIndex === index,
        'tab-bar__tab--drag-over-left': dragOverIndex === index && dragOverSide === 'left',
        'tab-bar__tab--drag-over-right': dragOverIndex === index && dragOverSide === 'right',
      }"
      role="tab"
      :aria-selected="tab.tabId === activeTabId && !terminalActive"
      :aria-label="getTabTitle(tab)"
      :tabindex="tab.tabId === activeTabId && !terminalActive ? 0 : -1"
      draggable="true"
      @click="handleTabClick(tab.tabId)"
      @auxclick.middle.prevent="emit('close', tab.tabId)"
      @dragstart="handleDragStart($event, index)"
      @dragend="handleDragEnd"
      @dragover="handleDragOver($event, index)"
      @dragleave="handleDragLeave(index)"
      @drop="handleDrop($event, index)"
    >
      <!-- Tab content: title + meta -->
      <div class="tab-bar__content">
        <span class="tab-bar__title">{{ getTabTitle(tab) }}</span>
        <div class="tab-bar__meta">
          <span class="tab-bar__codebase">{{ getCodebaseName(tab) }}</span>
          <span
            v-if="getLensTag(tab)"
            class="tab-bar__lens"
          >{{ getLensTag(tab) }}</span>
        </div>
      </div>

      <!-- Close button -->
      <button
        class="tab-bar__close"
        :aria-label="`Close tab: ${getTabTitle(tab)}`"
        @click="handleCloseClick($event, tab.tabId)"
      >
        &times;
      </button>
    </div>
  </div>
</template>

<style scoped>
/* ---------- Tab bar container ---------- */
.tab-bar {
  display: flex;
  align-items: stretch;
  background: var(--sunken);
  border-bottom: 1px solid var(--stroke);
  min-height: 38px;
  max-height: 38px;
  overflow-x: auto;
  overflow-y: hidden;
  flex-shrink: 0;
}

.tab-bar::-webkit-scrollbar {
  height: 2px;
}

.tab-bar::-webkit-scrollbar-thumb {
  background: var(--stroke);
}

/* ---------- Fixed Terminal entry ---------- */
.tab-bar__terminal {
  display: flex;
  align-items: center;
  padding: 0 16px;
  flex-shrink: 0;
  font-family: var(--font-body);
  font-size: 11px;
  color: var(--text-secondary);
  background: transparent;
  border: none;
  border-right: 1px solid var(--stroke);
  cursor: pointer;
  user-select: none;
  transition: background var(--transition-fast);
}

.tab-bar__terminal:hover {
  background: var(--surface-hover);
}

.tab-bar__terminal--active {
  background: var(--base);
  border-bottom: 2px solid var(--accent);
  color: var(--text-default);
}

.tab-bar__terminal:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}

/* ---------- Individual tab ---------- */
.tab-bar__tab {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 14px;
  min-width: 160px;
  max-width: 240px;
  border-right: 1px solid var(--stroke);
  cursor: pointer;
  user-select: none;
  transition: background var(--transition-fast);
  position: relative;
  flex-shrink: 0;
}

.tab-bar__tab:hover {
  background: var(--surface-hover);
}

/* ---------- Active tab ---------- */
.tab-bar__tab--active {
  background: var(--base);
  border-bottom: 2px solid var(--accent);
}

.tab-bar__tab--active .tab-bar__title {
  color: var(--text-default);
}

/* ---------- Unpinned (preview) tab ---------- */
.tab-bar__tab--unpinned .tab-bar__title {
  font-style: italic;
}

/* ---------- Drag states ---------- */
.tab-bar__tab--dragging {
  opacity: 0.4;
}

.tab-bar__tab--drag-over-left {
  box-shadow: inset 3px 0 0 var(--accent);
}

.tab-bar__tab--drag-over-right {
  box-shadow: inset -3px 0 0 var(--accent);
}

/* ---------- Tab content ---------- */
.tab-bar__content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
}

.tab-bar__title {
  font-family: var(--font-body);
  font-size: 11px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.2;
}

.tab-bar__meta {
  display: flex;
  align-items: center;
  gap: 5px;
  line-height: 1;
}

.tab-bar__codebase {
  font-family: var(--font-body);
  font-size: 9px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab-bar__lens {
  font-family: var(--font-mono);
  font-size: 8px;
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  padding: 0 3px;
  line-height: 1.4;
  flex-shrink: 0;
}

/* ---------- Close button ---------- */
.tab-bar__close {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  color: var(--text-muted);
  background: none;
  border: none;
  cursor: pointer;
  opacity: 0;
  transition: opacity var(--transition-fast);
  padding: 0;
  line-height: 1;
}

.tab-bar__tab:hover .tab-bar__close,
.tab-bar__tab--active .tab-bar__close {
  opacity: 1;
}

.tab-bar__close:hover {
  color: var(--text-default);
  background: var(--surface-hover);
}

/* ---------- Focus visible for keyboard nav ---------- */
.tab-bar__tab:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}

.tab-bar__close:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 1px;
}
</style>
