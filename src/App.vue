<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'

import { getCurrentWindow } from '@tauri-apps/api/window'

import { useBrowserStore } from '@/stores/useBrowserStore'
import { useTerminalStore } from '@/stores/useTerminalStore'
import {
  initCommandSystem,
  cheatSheetOpen,
  getCommands,
  useCommands,
  useCommandPalette,
  useContextFlag,
  useLoadingScreen,
  useWorkspace,
  useSessionControllers,
} from '@/composables'
import { useNewSession } from '@/composables/useNewSession'
import { useCleanupStaleModal } from '@/composables/useCleanupStaleModal'
import { createLogger } from '@/utils/logger'

import TheHeader from '@/components/layout/TheHeader.vue'
import TheSidebar from '@/components/sidebar/TheSidebar.vue'
import SessionView from '@/components/SessionView.vue'
import LoadingScreen from '@/components/LoadingScreen.vue'
import CommandPalette from '@/components/CommandPalette.vue'
import WorkspaceTabBar from '@/components/workspace/WorkspaceTabBar.vue'
import NewSessionModal from '@/components/sidebar/NewSessionModal.vue'
import { TerminalGrid } from '@/components/terminal'
import CleanupStaleModal from '@/components/CleanupStaleModal.vue'
import ShortcutCheatSheet from '@/components/base/ShortcutCheatSheet.vue'
import type { SessionMeta } from '@/types/browser'
import type { PaletteAction } from '@/types/palette'

const log = createLogger('app:workspace')

// ---------------------------------------------------------------------------
// Store & Composables
// ---------------------------------------------------------------------------

const browserStore = useBrowserStore()
const terminalStore = useTerminalStore()
const workspace = useWorkspace()
const controllerRegistry = useSessionControllers()
const { isOpen: isPaletteOpen, close: closePalette, toggle: togglePalette } = useCommandPalette()
const { isLoading, currentActivity } = useLoadingScreen()
const newSession = useNewSession()
const cleanupStaleModal = useCleanupStaleModal()

// ---------------------------------------------------------------------------
// Active context (group) — drives which tab set is displayed
// ---------------------------------------------------------------------------

const activeContextIdOverride = ref<string | null>(null)

/** Active context ID derived from sidebar's selected group, with fallback. */
const activeContextId = computed(() => {
  if (activeContextIdOverride.value) return activeContextIdOverride.value
  const first = browserStore.sortedGroups[0]
  return first?.id ?? '__ungrouped__'
})

function handleSelectGroup(groupId: string) {
  activeContextIdOverride.value = groupId
}

// ---------------------------------------------------------------------------
// Tab state — derived from workspace composable for the active context
// ---------------------------------------------------------------------------

const currentTabs = computed(() => workspace.getTabsForContext(activeContextId.value))

const activeTab = computed(() => workspace.getActiveTab(activeContextId.value))

const activeTabId = computed(() => activeTab.value?.tabId ?? null)

// ---------------------------------------------------------------------------
// Active controller — derived from workspace active tab → registry
// ---------------------------------------------------------------------------

const activeController = computed(() => {
  const tab = activeTab.value
  if (!tab) return null
  return controllerRegistry.getController(tab.tabId) ?? null
})

// ---------------------------------------------------------------------------
// Workspace view switch (T-012, design Section 1)
//
// The terminal grid is a single global workspace view kept alive with v-show
// (never v-if) so xterm instances and PTY channels survive preview reading.
// ---------------------------------------------------------------------------

const workspaceView = ref<'terminal' | 'preview'>('terminal')

function showTerminalView() {
  workspaceView.value = 'terminal'
}

// When the last preview tab closes (or the active context has none), fall
// back to the terminal view so the workspace never renders an empty pane.
watch(
  () => currentTabs.value.length,
  (count) => {
    if (count === 0) {
      workspaceView.value = 'terminal'
    }
  },
)

// ---------------------------------------------------------------------------
// Sidebar visibility
// ---------------------------------------------------------------------------

const isSidebarVisible = ref(true)

function toggleSidebar() {
  isSidebarVisible.value = !isSidebarVisible.value
}

// ---------------------------------------------------------------------------
// Command system: register app-level commands and context flags
// ---------------------------------------------------------------------------

useContextFlag('paletteOpen', isPaletteOpen)
useContextFlag(
  'hasActiveTab',
  computed(() => currentTabs.value.length > 0),
)
// Note: modalOpen is handled by BaseModal via useContextFlag (T-009), not here.

useCommands([
  {
    id: 'session.new',
    label: 'New Session',
    group: 'Session',
    // '!terminalFocus' (T-015, R-005.2): yields to the TUI while a pane is focused
    when: ['!modalOpen', '!paletteOpen', '!terminalFocus'],
    handler: () => {
      // Pre-select from active context (sidebar rail or fallback to first group).
      // If there's an active tab, also pre-select its codebase.
      const contextId = activeContextId.value
      const codebaseId = activeTab.value?.sessionMeta?.project_id ?? undefined
      newSession.openModal({ contextId, ...(codebaseId ? { codebaseId } : {}) })
    },
  },
  {
    id: 'tab.close',
    label: 'Close Tab',
    group: 'Tab',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
    handler: () => {
      const tabId = activeTabId.value
      if (tabId) {
        handleTabClose(tabId)
      }
    },
  },
  {
    id: 'app.preventClose',
    label: 'Prevent Window Close',
    group: 'App',
    when: ['!hasActiveTab', '!terminalFocus'],
    handler: () => {
      // Empty handler — dispatcher calls preventDefault() to block WebView2 close
    },
  },
  {
    id: 'tab.next',
    label: 'Next Tab',
    group: 'Tab',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
    handler: () => {
      const tabs = currentTabs.value
      if (tabs.length === 0) return
      const currentTabId = activeTabId.value
      const currentIndex = currentTabId ? tabs.findIndex((t) => t.tabId === currentTabId) : -1
      const nextIndex = currentIndex >= tabs.length - 1 ? 0 : currentIndex + 1
      handleTabSelect(tabs[nextIndex].tabId)
    },
  },
  {
    id: 'tab.previous',
    label: 'Previous Tab',
    group: 'Tab',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
    handler: () => {
      const tabs = currentTabs.value
      if (tabs.length === 0) return
      const currentTabId = activeTabId.value
      const currentIndex = currentTabId ? tabs.findIndex((t) => t.tabId === currentTabId) : -1
      const prevIndex = currentIndex <= 0 ? tabs.length - 1 : currentIndex - 1
      handleTabSelect(tabs[prevIndex].tabId)
    },
  },
  {
    id: 'tab.reopenClosed',
    label: 'Reopen Closed Tab',
    group: 'Tab',
    when: ['!modalOpen', '!terminalFocus'],
    handler: () => {
      const before = currentTabs.value.length
      workspace.reopenLastClosed(activeContextId.value)
      // A successful reopen focuses the restored preview tab; show it.
      if (currentTabs.value.length > before) {
        workspaceView.value = 'preview'
      }
    },
  },
  // Ctrl+1 through Ctrl+9: switch to Nth tab
  ...Array.from({ length: 9 }, (_, i) => ({
    id: `tab.goTo${i + 1}` as const,
    label: `Go to Tab ${i + 1}`,
    group: 'Tab',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
    handler: () => {
      const tabs = currentTabs.value
      if (i < tabs.length) {
        handleTabSelect(tabs[i].tabId)
      }
    },
  })),
  {
    id: 'app.commandPalette',
    label: 'Command Palette',
    group: 'App',
    when: ['!modalOpen', '!terminalFocus'],
    handler: () => {
      togglePalette()
    },
  },
  {
    id: 'app.toggleSidebar',
    label: 'Toggle Sidebar',
    group: 'App',
    when: ['!modalOpen', '!terminalFocus'],
    handler: () => {
      toggleSidebar()
    },
  },
  {
    id: 'app.showShortcuts',
    label: 'Keyboard Shortcuts',
    group: 'App',
    when: ['!modalOpen', '!inputFocused'],
    handler: () => {
      cheatSheetOpen.value = !cheatSheetOpen.value
    },
  },
  {
    id: 'project.cleanupStale',
    label: 'Cleanup stale projects',
    group: 'Project',
    when: ['!modalOpen'],
    handler: () => {
      cleanupStaleModal.open()
    },
  },
])

// Track when loading finishes for perf measurement.
watch(isLoading, (loading) => {
  if (!loading) {
    performance.mark('app-interactive')
    try {
      const total = performance.measure('total-startup', 'app-start', 'app-interactive')
      console.info(`[perf] total startup: ${total.duration.toFixed(1)}ms`)
    } catch {
      console.info(`[perf] app interactive at ${performance.now().toFixed(0)}ms`)
    }
  }
})

let unlistenFocus: (() => void) | null = null

onMounted(async () => {
  performance.mark('vue-mounted')
  console.info(`[perf] App.vue — vue mounted at ${performance.now().toFixed(0)}ms`)

  // !! SPLASH REMOVAL — DO NOT MOVE !!
  // This is the ONLY place that removes the HTML splash from index.html.
  // It MUST live in App.vue.onMounted because:
  // - LoadingScreen may never mount (isLoading already false after Vite boot)
  // - Watchers with { immediate: true } fire before the component renders
  // - Only onMounted + rAF guarantees Vue has painted something to replace the splash
  // This has broken 3 times. See memory: feedback_splash_ownership.md
  requestAnimationFrame(() => {
    const splash = document.getElementById('splash')
    if (splash) splash.remove()
  })

  await initCommandSystem()
  // Load projects
  const dataStart = performance.now()
  await browserStore.loadProjects()
  const dataEnd = performance.now()
  performance.mark('data-loaded')
  console.info(`[perf] App.vue - data loaded: ${(dataEnd - dataStart).toFixed(1)}ms`)

  // Refresh projects and sessions when window regains focus
  const appWindow = getCurrentWindow()
  let lastFocusRefresh = 0
  const FOCUS_DEBOUNCE_MS = 5000

  unlistenFocus = await appWindow.onFocusChanged(({ payload: focused }) => {
    if (focused && Date.now() - lastFocusRefresh > FOCUS_DEBOUNCE_MS) {
      lastFocusRefresh = Date.now()
      browserStore.loadProjects()
      browserStore.refreshExpandedSessions()
    }
  })
})

onUnmounted(() => {
  unlistenFocus?.()
  controllerRegistry.disposeAll()
})

// ---------------------------------------------------------------------------
// Tab bar event handlers
// ---------------------------------------------------------------------------

/**
 * Handle tab selection from WorkspaceTabBar (emits tabId directly).
 * Selecting any preview tab also switches the workspace to the preview view.
 */
function handleTabSelect(tabId: string) {
  workspace.focusTab(activeContextId.value, tabId)
  workspaceView.value = 'preview'
}

/**
 * Handle tab close. Accepts tabId directly.
 */
function handleTabClose(tabId: string) {
  controllerRegistry.disposeController(tabId)
  workspace.closeTab(activeContextId.value, tabId)
}

function handleTabReorder(fromIndex: number, toIndex: number) {
  workspace.reorderTabs(activeContextId.value, fromIndex, toIndex)
}

// ---------------------------------------------------------------------------
// Pending session → terminal pane spawn (T-013, design Section 5)
// ---------------------------------------------------------------------------

// When the spawn picker (repurposed NewSessionModal) confirms, it stores a
// pendingSession. Confirming appends a pane leaf bound to the picked project
// and lens and shows the terminal view; no preview tab and no
// SessionController are created. `model` is the reserved, always-null field
// (Key Decision 4: the pinned pty-core SpawnConfig carries no model).
watch(
  () => newSession.pendingSession.value,
  (pending) => {
    if (!pending) return
    newSession.consumePending()

    terminalStore.addLeaf({
      projectPath: pending.workingDirectory,
      configDir: pending.configDirPath,
      resumeSessionId: null,
      model: null,
    })
    workspaceView.value = 'terminal'
  },
)

// ---------------------------------------------------------------------------
// Sidebar session open → tab + controller creation
// ---------------------------------------------------------------------------

/**
 * Open a session from the sidebar (or command palette) as a tab.
 *
 * If the session is already open in a tab, focuses it.
 * Otherwise creates a new tab, controller, and loads preview.
 */
function openSessionAsTab(sessionMeta: import('@/types/browser').SessionMeta, pinned = false) {
  const ctx = activeContextId.value

  // Check if already open
  const existingTab = workspace.findTabBySessionId(ctx, sessionMeta.id)
  if (existingTab) {
    // If promoting from preview to pinned, update the flag
    if (pinned && !existingTab.pinned) {
      existingTab.pinned = true
    }
    workspace.focusTab(ctx, existingTab.tabId)
    workspaceView.value = 'preview'
    return
  }

  const tabId = crypto.randomUUID()

  if (pinned) {
    // Explicit action (Resume) — always pinned, never replaces
    workspace.openTab(ctx, tabId, {
      sessionId: sessionMeta.id,
      sessionMeta,
      pinned: true,
    })
  } else {
    // Preview click — unpinned, replaces existing preview tab
    const unpinned = workspace.getUnpinnedTab(ctx)
    if (unpinned) {
      controllerRegistry.disposeController(unpinned.tabId)
      workspace.replaceUnpinnedTab(ctx, tabId, {
        sessionId: sessionMeta.id,
        sessionMeta,
        pinned: false,
      })
    } else {
      workspace.openTab(ctx, tabId, {
        sessionId: sessionMeta.id,
        sessionMeta,
        pinned: false,
      })
    }
  }

  // Create controller and load preview
  const project = browserStore.projects.find((p) => p.id === sessionMeta.project_id)
  const controller = controllerRegistry.createController(tabId, {
    projectId: sessionMeta.project_id,
    configDir: sessionMeta.config_dir,
    workingDirectory: project?.path ?? '',
    sessionId: sessionMeta.id,
    sessionMeta,
  })
  controller.loadPreview(sessionMeta)
  workspaceView.value = 'preview'
}

// ---------------------------------------------------------------------------
// Open in terminal (T-014, design Section 5, founder ruling 4)
// ---------------------------------------------------------------------------

/**
 * Spawn a resume-bound terminal pane for a historical session (R-003.4).
 *
 * The backend appends `--resume <id>` and sets `CLAUDE_CONFIG_DIR`; the
 * frontend only supplies the binding. The session's project path resolves
 * through the browser store; unknown projects fall back to the raw
 * `project_id` (path-shaped by the data contract) so the action still works.
 */
function handleOpenInTerminal(sessionMeta: SessionMeta) {
  const project = browserStore.projects.find((p) => p.id === sessionMeta.project_id)
  if (!project) {
    log.warn('open-in-terminal: project not in registry, using project_id as cwd', {
      sessionId: sessionMeta.id,
      projectId: sessionMeta.project_id,
    })
  }

  terminalStore.addLeaf({
    projectPath: project?.path ?? sessionMeta.project_id,
    configDir: sessionMeta.config_dir,
    resumeSessionId: sessionMeta.id,
    model: null,
  })
  workspaceView.value = 'terminal'

  log.info('session opened in terminal pane', {
    sessionId: sessionMeta.id,
    projectPath: project?.path ?? sessionMeta.project_id,
    configDir: sessionMeta.config_dir,
  })
}

// ---------------------------------------------------------------------------
// Header handlers
// ---------------------------------------------------------------------------

function handleNewSession() {
  newSession.openModal(
    activeContextIdOverride.value ? { contextId: activeContextIdOverride.value } : undefined,
  )
}

/**
 * Open the spawn picker for the grid's new-pane request (T-015). With a
 * pre-selection (focused pane's project, resolved by the grid) the picker
 * starts at the lens step or auto-confirms single-lens projects; otherwise
 * it falls back to the plain picker.
 */
function handleNewPane(preselect?: { contextId: string; codebaseId: string }) {
  if (preselect) {
    newSession.openModal(preselect)
    return
  }
  handleNewSession()
}

// ---------------------------------------------------------------------------
// Command palette handlers
// ---------------------------------------------------------------------------

function handlePaletteSelect(action: PaletteAction) {
  switch (action.type) {
    case 'select-project':
      browserStore.toggleProject(action.projectId)
      break
    case 'select-session':
      openSessionAsTab(action.session)
      break
    case 'new-session':
      newSession.openModal(
        activeContextIdOverride.value ? { contextId: activeContextIdOverride.value } : undefined,
      )
      break
    case 'organize-projects':
      // No-op: organization is now inline in the sidebar
      break
    case 'manage-templates':
      isSidebarVisible.value = true
      window.dispatchEvent(new CustomEvent('claudius:open-template-manager'))
      break
    case 'execute-command': {
      const cmd = getCommands().get(action.commandId)
      if (cmd) {
        cmd.handler(new KeyboardEvent('keydown'))
      }
      break
    }
  }
}
</script>

<template>
  <!-- Loading screen overlay — gates the app layout -->
  <LoadingScreen
    v-if="isLoading"
    :current-activity="currentActivity"
  />

  <div class="app" v-show="!isLoading">
    <!-- Command palette overlay -->
    <CommandPalette
      :open="isPaletteOpen"
      @close="closePalette"
      @select="handlePaletteSelect"
    />

    <!-- Keyboard shortcut cheat sheet overlay -->
    <ShortcutCheatSheet v-if="cheatSheetOpen" />

    <!-- New session modal -->
    <NewSessionModal />

    <!-- Cleanup stale projects modal -->
    <CleanupStaleModal
      :model-value="cleanupStaleModal.isOpen.value"
      @update:model-value="(v) => (v ? cleanupStaleModal.open() : cleanupStaleModal.close())"
    />

    <!-- Sidebar + Main content row -->
    <div class="app__layout">
      <TheSidebar
        :is-visible="isSidebarVisible"
        @select-group="handleSelectGroup"
        @open-session="(meta) => openSessionAsTab(meta)"
        @resume-session="(meta) => openSessionAsTab(meta, true)"
        @open-in-terminal="handleOpenInTerminal"
      />

      <main class="app__workspace">
        <TheHeader
          @new-session="handleNewSession"
          @toggle-sidebar="toggleSidebar"
        />

        <!-- Tab bar: fixed Terminal entry + preview tabs -->
        <WorkspaceTabBar
          :tabs="currentTabs"
          :active-tab-id="activeTabId"
          :terminal-active="workspaceView === 'terminal'"
          @select="handleTabSelect"
          @close="handleTabClose"
          @reorder="handleTabReorder"
          @select-terminal="showTerminalView"
        />

        <!--
          Terminal grid: always mounted, v-show only (never v-if) so xterm
          instances and PTY channels stay alive while reading previews.
        -->
        <TerminalGrid
          v-show="workspaceView === 'terminal'"
          class="app__terminal"
          @new-pane="handleNewPane"
          @show-terminal="showTerminalView"
        />

        <!-- Preview content area -->
        <SessionView
          v-if="workspaceView === 'preview' && activeController"
          :controller="activeController"
          :context-id="activeContextId"
          @open-in-terminal="handleOpenInTerminal"
        />
      </main>
    </div>
  </div>
</template>

<style scoped>
.app {
  height: 100vh;
  width: 100%;
  background-color: var(--base);
  color: var(--text-default);
  overflow: hidden;
}

.app__layout {
  display: flex;
  flex-direction: row;
  height: 100%;
  width: 100%;
}

.app__workspace {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  overflow: hidden;
}

/* Child-root class: lets the grid fill the workspace column. */
.app__terminal {
  flex: 1;
  min-height: 0;
}
</style>
