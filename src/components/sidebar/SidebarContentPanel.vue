<script setup lang="ts">
import { ref, computed, toRef } from 'vue'
import { openPath, revealItemInDir } from '@tauri-apps/plugin-opener'

import { useContentPanel } from '@/composables/useContentPanel'
import type { SessionRowData } from '@/composables/useContentPanel'
import { useWorkspace } from '@/composables/useWorkspace'
import { useBrowserStore } from '@/stores/useBrowserStore'
import { useNewSession } from '@/composables/useNewSession'
import { createLogger } from '@/utils/logger'
import type { ContextMenuItem } from '@/types'

import ContentSessionRow from './ContentSessionRow.vue'
import BaseContextMenu from '@/components/base/BaseContextMenu.vue'
import ProjectStateBadge from '@/components/ProjectStateBadge.vue'
import type { ProjectState } from '@/types/browser'

const log = createLogger('sidebar:ContentPanel')

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

const props = defineProps<{
  /** The selected context (group) ID */
  contextId: string
  /** Display name for the header */
  contextName: string
  /** Number of codebases in the context */
  codebaseCount: number
}>()

const emit = defineEmits<{
  /** Emitted when user clicks a session to preview/open it. App.vue handles controller creation. */
  'open-session': [sessionMeta: import('@/types/browser').SessionMeta]
  /** Emitted when user explicitly resumes a session (context menu). */
  'resume-session': [sessionMeta: import('@/types/browser').SessionMeta]
  /**
   * Emitted for the "Open in terminal" context menu action (T-014, R-003.4).
   * App.vue spawns a resume-bound terminal pane for the session.
   */
  'open-in-terminal': [sessionMeta: import('@/types/browser').SessionMeta]
}>()

// ---------------------------------------------------------------------------
// Stores & Composable
// ---------------------------------------------------------------------------

const store = useBrowserStore()
const workspace = useWorkspace()
const newSession = useNewSession()

const {
  codebaseSections,
  activeCount,
  hasAnySessions,
  expandedCodebases,
  toggleCodebase,
  collapsedActiveSections,
  collapsedRecentSections,
  toggleActiveSection,
  toggleRecentSection,
} = useContentPanel(toRef(props, 'contextId'))

// ---------------------------------------------------------------------------
// Session selection
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Project lifecycle state lookup — used to render <ProjectStateBadge /> and
// apply reduced-opacity styling for offline codebases (per T-016 / R-004.3).
// ---------------------------------------------------------------------------

function getCodebaseState(codebaseId: string): ProjectState {
  const project = store.projects.find((p) => p.id === codebaseId)
  return project?.state ?? 'active'
}

function isSessionSelected(session: SessionRowData): boolean {
  const activeTab = workspace.getActiveTab(props.contextId)
  return activeTab?.sessionId === session.id
}

function isOpenInTab(session: SessionRowData): boolean {
  return workspace.isSessionOpenInContext(props.contextId, session.id)
}

function handleSessionClick(session: SessionRowData) {
  // Emit to App.vue which orchestrates tab + controller + preview loading
  emit('open-session', session.sessionMeta)

  log.info('session selected', { sessionId: session.id, status: session.status })
}

/**
 * Relays a session row's resume affordance into the open-in-terminal chain
 * (R-003.2). App.vue's handleOpenInTerminal spawns the resume-bound pane.
 */
function handleRowOpenInTerminal(session: SessionRowData): void {
  emit('open-in-terminal', session.sessionMeta)
  log.info('open session in terminal', {
    surface: 'sidebar:session-row',
    sessionId: session.id,
    configDir: session.sessionMeta.config_dir,
  })
}

// ---------------------------------------------------------------------------
// Session context menu
// ---------------------------------------------------------------------------

const sessionMenu = ref({ open: false, x: 0, y: 0 })
const sessionMenuTarget = ref<SessionRowData | null>(null)

const sessionMenuItems = computed<ContextMenuItem[]>(() => {
  if (!sessionMenuTarget.value) return []
  const items: ContextMenuItem[] = [
    { label: 'Resume', action: 'resume' },
    { label: 'Open in terminal', action: 'open-in-terminal' },
  ]
  if (sessionMenuTarget.value.sessionMeta.file_path) {
    items.push({ separator: true })
    items.push({ label: 'Open in Explorer', action: 'open-session-file' })
  }
  return items
})

function handleSessionContextmenu(session: SessionRowData, event: MouseEvent) {
  sessionMenuTarget.value = session
  sessionMenu.value = { open: true, x: event.clientX, y: event.clientY }
}

async function handleSessionMenuSelect(action: string) {
  const session = sessionMenuTarget.value
  if (!session) return

  switch (action) {
    case 'resume': {
      emit('resume-session', session.sessionMeta)
      log.info('resume session', { sessionId: session.id })
      break
    }
    case 'open-in-terminal': {
      emit('open-in-terminal', session.sessionMeta)
      log.info('open session in terminal', {
        surface: 'sidebar:context-menu',
        sessionId: session.id,
        configDir: session.sessionMeta.config_dir,
      })
      break
    }
    case 'open-session-file':
      try {
        await revealItemInDir(session.sessionMeta.file_path)
        log.info('revealed session file', { path: session.sessionMeta.file_path })
      } catch (err) {
        log.error('failed to reveal session file', { error: err })
      }
      break
  }
}

function handleSessionMenuClose() {
  sessionMenu.value.open = false
  sessionMenuTarget.value = null
}

// ---------------------------------------------------------------------------
// Codebase context menu
// ---------------------------------------------------------------------------

const codebaseMenu = ref({ open: false, x: 0, y: 0 })
const codebaseMenuTarget = ref<{
  codebaseId: string
  codebasePath: string
  groupId: string | null
} | null>(null)

const codebaseMenuItems = computed<ContextMenuItem[]>(() => {
  const items: ContextMenuItem[] = [
    { label: 'New session here', action: 'new-session' },
    { separator: true },
    { label: 'Copy path', action: 'copy-path' },
    { label: 'Open in explorer', action: 'open-explorer' },
  ]

  // "Move to" options for other groups
  const currentGroupId = codebaseMenuTarget.value?.groupId ?? null
  const moveToItems: ContextMenuItem[] = []

  for (const group of store.sortedGroups) {
    if (group.id === (currentGroupId ?? '')) continue
    moveToItems.push({
      label: `Move to ${group.name}`,
      action: `move-to:${group.id}`,
    })
  }

  // If currently in a group (not ungrouped), offer "Move to Ungrouped"
  if (currentGroupId !== null) {
    moveToItems.push({
      label: 'Move to Ungrouped',
      action: 'move-to:__ungrouped__',
    })
  }

  if (moveToItems.length > 0) {
    items.push({ separator: true })
    items.push(...moveToItems)
  }

  // Danger zone
  items.push({ separator: true })
  items.push({
    label: 'Remove from context',
    action: 'remove-from-context',
    className: 'context-menu__item--danger',
  })

  return items
})

function handleCodebaseContextmenu(
  codebaseId: string,
  codebasePath: string,
  groupId: string | null,
  event: MouseEvent,
) {
  codebaseMenuTarget.value = { codebaseId, codebasePath, groupId }
  codebaseMenu.value = { open: true, x: event.clientX, y: event.clientY }
}

async function handleCodebaseMenuSelect(action: string) {
  const target = codebaseMenuTarget.value
  if (!target) return

  switch (action) {
    case 'new-session': {
      const project = store.projects.find((p) => p.id === target.codebaseId)
      if (!project || project.config_dirs.length === 0) {
        log.warn('new session here: no config dirs', { codebaseId: target.codebaseId })
        break
      }
      if (project.config_dirs.length === 1) {
        // Single lens — instant launch
        newSession.createSession(props.contextId, target.codebaseId, project.config_dirs[0].path)
        log.info('new session here (instant)', { codebaseId: target.codebaseId })
      } else {
        // Multi-lens — open modal at lens step
        newSession.openModal({
          contextId: props.contextId,
          codebaseId: target.codebaseId,
        })
        log.info('new session here (modal)', { codebaseId: target.codebaseId })
      }
      break
    }
    case 'copy-path':
      try {
        await navigator.clipboard.writeText(target.codebasePath)
        log.info('copied codebase path', { path: target.codebasePath })
      } catch (err) {
        log.error('failed to copy path', { error: err })
      }
      break
    case 'open-explorer':
      try {
        await openPath(target.codebasePath)
        log.info('opened in explorer', { path: target.codebasePath })
      } catch (err) {
        log.error('failed to open in explorer', { error: err })
      }
      break
    case 'remove-from-context':
      await store.updateGroup(target.codebaseId, null)
      log.info('removed codebase from context', { codebaseId: target.codebaseId })
      break
    default:
      if (action.startsWith('move-to:')) {
        const targetGroupId = action.replace('move-to:', '')
        const newGroupId = targetGroupId === '__ungrouped__' ? null : targetGroupId
        await store.updateGroup(target.codebaseId, newGroupId)
        log.info('moved codebase to context', { codebaseId: target.codebaseId, targetGroupId })
      }
      break
  }
}

function handleCodebaseMenuClose() {
  codebaseMenu.value.open = false
  codebaseMenuTarget.value = null
}

// ---------------------------------------------------------------------------
// Drag support — lets user drag codebase header onto rail badges
// ---------------------------------------------------------------------------

const draggingCodebase = ref<string | null>(null)

function onCodebaseDragStart(event: DragEvent, codebaseId: string) {
  if (!event.dataTransfer) return
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-codebase-id', codebaseId)
  draggingCodebase.value = codebaseId
}

function onCodebaseDragEnd() {
  draggingCodebase.value = null
}

// ---------------------------------------------------------------------------
// Status announcement
// ---------------------------------------------------------------------------

const statusAnnouncement = ref('')
</script>

<template>
  <div
    class="content-panel"
    role="tabpanel"
  >
    <!-- Header -->
    <div class="content-panel__header">
      <h2 class="content-panel__title">
        {{ contextName }}
      </h2>
      <span class="content-panel__count">{{ codebaseCount }} codebases</span>
    </div>

    <!-- Scrollable body -->
    <div class="content-panel__body" role="listbox">
      <!-- Empty state -->
      <div
        v-if="!hasAnySessions"
        class="content-panel__empty"
        role="status"
      >
        <p class="content-panel__empty-title">No sessions yet</p>
        <p class="content-panel__empty-hint">Ctrl+N to start one</p>
      </div>

      <template v-else>
        <template v-for="section in codebaseSections" :key="section.codebaseId">
          <!-- Codebase header -->
          <div
            class="content-panel__codebase-header"
            :class="{
              'content-panel__codebase-header--dragging': draggingCodebase === section.codebaseId,
              'content-panel__codebase-header--offline': getCodebaseState(section.codebaseId) === 'offline',
            }"
            role="button"
            tabindex="0"
            :title="section.codebasePath"
            :draggable="true"
            @click="toggleCodebase(section.codebaseId)"
            @keydown.enter.prevent="toggleCodebase(section.codebaseId)"
            @keydown.space.prevent="toggleCodebase(section.codebaseId)"
            @contextmenu.prevent="handleCodebaseContextmenu(section.codebaseId, section.codebasePath, props.contextId === '__ungrouped__' ? null : props.contextId, $event)"
            @dragstart="onCodebaseDragStart($event, section.codebaseId)"
            @dragend="onCodebaseDragEnd"
          >
            <span
              class="content-panel__codebase-chevron"
              :class="{ 'content-panel__codebase-chevron--expanded': expandedCodebases.has(section.codebaseId) }"
              aria-hidden="true"
            >&#x25B8;</span>
            <span
              v-if="section.status !== 'idle'"
              class="content-panel__codebase-dot"
              :class="`content-panel__codebase-dot--${section.status}`"
              aria-hidden="true"
            />
            <span class="content-panel__codebase-name">{{ section.codebaseName }}</span>
            <ProjectStateBadge :state="getCodebaseState(section.codebaseId)" />
            <span class="content-panel__codebase-count">{{ section.totalCount }}</span>
          </div>

          <!-- Expanded codebase contents -->
          <template v-if="expandedCodebases.has(section.codebaseId)">
            <!-- ACTIVE sub-section (open by default) -->
            <template v-if="section.activeSessions.length > 0">
              <div
                class="content-panel__sub-header"
                role="button"
                tabindex="0"
                @click="toggleActiveSection(section.codebaseId)"
                @keydown.enter.prevent="toggleActiveSection(section.codebaseId)"
                @keydown.space.prevent="toggleActiveSection(section.codebaseId)"
              >
                <span
                  class="content-panel__sub-chevron"
                  :class="{ 'content-panel__sub-chevron--expanded': !collapsedActiveSections.has(section.codebaseId) }"
                  aria-hidden="true"
                >&#x25B8;</span>
                <span class="content-panel__sub-label">ACTIVE</span>
                <span class="content-panel__sub-count">{{ section.activeSessions.length }}</span>
              </div>
              <template v-if="!collapsedActiveSections.has(section.codebaseId)">
                <ContentSessionRow
                  v-for="s in section.activeSessions"
                  :key="s.id"
                  :session="s"
                  :is-selected="isSessionSelected(s)"
                  :is-open-in-tab="isOpenInTab(s)"
                  :is-flat="false"
                  :show-codebase-tag="false"
                  @click="handleSessionClick(s)"
                  @contextmenu="handleSessionContextmenu(s, $event)"
                  @open-in-terminal="handleRowOpenInTerminal(s)"
                />
              </template>
            </template>

            <!-- RECENT sub-section (collapsed by default) -->
            <template v-if="section.recentSessions.length > 0">
              <div
                class="content-panel__sub-header"
                role="button"
                tabindex="0"
                @click="toggleRecentSection(section.codebaseId)"
                @keydown.enter.prevent="toggleRecentSection(section.codebaseId)"
                @keydown.space.prevent="toggleRecentSection(section.codebaseId)"
              >
                <span
                  class="content-panel__sub-chevron"
                  :class="{ 'content-panel__sub-chevron--expanded': !collapsedRecentSections.has(section.codebaseId) }"
                  aria-hidden="true"
                >&#x25B8;</span>
                <span class="content-panel__sub-label">RECENT</span>
                <span class="content-panel__sub-count">{{ section.recentSessions.length }}</span>
              </div>
              <template v-if="!collapsedRecentSections.has(section.codebaseId)">
                <ContentSessionRow
                  v-for="s in section.recentSessions"
                  :key="s.id"
                  :session="s"
                  :is-selected="isSessionSelected(s)"
                  :is-open-in-tab="isOpenInTab(s)"
                  :is-flat="false"
                  :show-codebase-tag="false"
                  @click="handleSessionClick(s)"
                  @contextmenu="handleSessionContextmenu(s, $event)"
                  @open-in-terminal="handleRowOpenInTerminal(s)"
                />
              </template>
            </template>
          </template>
        </template>
      </template>
    </div>

    <!-- aria-live region for status announcements -->
    <div class="content-panel__sr-only" aria-live="polite">
      {{ statusAnnouncement }}
    </div>

    <!-- Session context menu -->
    <BaseContextMenu
      :open="sessionMenu.open"
      :x="sessionMenu.x"
      :y="sessionMenu.y"
      :items="sessionMenuItems"
      @select="handleSessionMenuSelect"
      @close="handleSessionMenuClose"
    />

    <!-- Codebase context menu -->
    <BaseContextMenu
      :open="codebaseMenu.open"
      :x="codebaseMenu.x"
      :y="codebaseMenu.y"
      :items="codebaseMenuItems"
      @select="handleCodebaseMenuSelect"
      @close="handleCodebaseMenuClose"
    />
  </div>
</template>

<style scoped>
.content-panel {
  display: flex;
  flex-direction: column;
  flex: 1;
  background: var(--surface);
  overflow: hidden;
}

.content-panel__header {
  padding: 10px 12px;
  border-bottom: 1px solid var(--stroke);
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
}

.content-panel__title {
  font-family: var(--font-heading);
  font-size: 10px;
  color: var(--text-default);
  letter-spacing: 0.5px;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin: 0;
  line-height: 1;
}

.content-panel__count {
  font-size: 11px;
  color: var(--text-muted);
}

.content-panel__body {
  flex: 1;
  overflow-y: auto;
  padding: 4px 0;
}

/* ---------- Empty state ---------- */
.content-panel__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 4px;
  padding: 24px 12px;
}

.content-panel__empty-title {
  color: var(--text-muted);
  font-size: 12px;
  margin: 0;
}

.content-panel__empty-hint {
  color: var(--text-muted);
  font-family: var(--font-mono);
  font-size: 10px;
  margin: 0;
  opacity: 0.6;
}

/* ---------- Codebase header ---------- */
.content-panel__codebase-header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  cursor: pointer;
  user-select: none;
  transition: background var(--transition-fast);
}

.content-panel__codebase-header:hover {
  background: var(--surface-hover);
}

.content-panel__codebase-header--dragging {
  opacity: 0.5;
}

.content-panel__codebase-header--offline {
  opacity: 0.6;
}

.content-panel__codebase-chevron {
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

.content-panel__codebase-chevron--expanded {
  transform: rotate(90deg);
}

.content-panel__codebase-dot {
  width: 6px;
  height: 6px;
  flex-shrink: 0;
}

.content-panel__codebase-dot--running {
  background: var(--status-running);
  animation: codebase-pulse 2s ease-in-out infinite;
}

.content-panel__codebase-dot--error {
  background: var(--status-error);
}

.content-panel__codebase-dot--done {
  background: var(--status-done);
}

@keyframes codebase-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

.content-panel__codebase-name {
  font-family: var(--font-body);
  font-size: 11px;
  color: var(--text-default);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}

.content-panel__codebase-count {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-muted);
  flex-shrink: 0;
}

/* ---------- Sub-section header (ACTIVE/RECENT inside codebase) ---------- */
.content-panel__sub-header {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px 3px 30px;
  cursor: pointer;
  user-select: none;
  transition: background var(--transition-fast);
}

.content-panel__sub-header:hover {
  background: var(--surface-hover);
}

.content-panel__sub-chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 8px;
  flex-shrink: 0;
  font-size: 6px;
  color: var(--text-muted);
  transition: transform var(--transition-fast);
  transform: rotate(0deg);
}

.content-panel__sub-chevron--expanded {
  transform: rotate(90deg);
}

.content-panel__sub-label {
  font-family: var(--font-heading);
  font-size: 6px;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--text-muted);
  line-height: 1;
}

.content-panel__sub-count {
  font-family: var(--font-mono);
  font-size: 8px;
  color: var(--text-muted);
  line-height: 1;
}

/* ---------- Screen reader only ---------- */
.content-panel__sr-only {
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
</style>
