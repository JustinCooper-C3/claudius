import { ref, computed } from 'vue'

import { useBrowserStore } from '@/stores/useBrowserStore'
import { createLogger } from '@/utils/logger'
import type { SessionMeta, GroupRecord, ProjectRecord, ConfigDirRecord } from '@/types/browser'

const log = createLogger('composables:useNewSession')

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PickerStep = 'context' | 'codebase' | 'lens'

export interface OpenModalOptions {
  contextId?: string
  codebaseId?: string
}

export interface ContextOption {
  id: string
  name: string
  codebaseCount: number
  icon: string | null
  initials: string | null
}

export interface CodebaseOption {
  id: string
  displayName: string
  path: string
  sessionCount: number
  configDirs: ConfigDirRecord[]
}

export interface LensOption {
  path: string
  slug: string
  accountUuid: string | null
  isDefault: boolean
}

// ---------------------------------------------------------------------------
// Module-level singleton state (like useWorkspace, useCommandPalette)
// ---------------------------------------------------------------------------

export interface PendingSession {
  contextId: string
  codebaseId: string
  configDirPath: string
  workingDirectory: string
}

const isModalOpen = ref(false)
const currentStep = ref<PickerStep>('context')
const selectedContextId = ref<string | null>(null)
const selectedCodebaseId = ref<string | null>(null)
const selectedConfigDirPath = ref<string | null>(null)
const pendingSession = ref<PendingSession | null>(null)

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

/**
 * Composable for new session creation flow.
 *
 * Manages the cascading picker modal state (Context > Codebase > Lens),
 * option derivation from the browser store, and session creation
 * orchestration via useWorkspace.
 *
 * Uses module-level refs for singleton behavior — all consumers (App.vue,
 * NewSessionModal, SidebarContentPanel) share the same state.
 */
export function useNewSession() {
  const browserStore = useBrowserStore()

  // -------------------------------------------------------------------------
  // Computed option lists
  // -------------------------------------------------------------------------

  /** Context options: sorted groups + synthetic ungrouped entry. */
  const contextOptions = computed<ContextOption[]>(() => {
    const options: ContextOption[] = []

    for (const group of browserStore.sortedGroups) {
      const count = browserStore.projects.filter((p) => p.group_id === group.id && !p.hidden).length
      options.push({
        id: group.id,
        name: group.name,
        codebaseCount: count,
        icon: group.icon,
        initials: group.initials,
      })
    }

    // Add ungrouped entry if there are ungrouped projects
    const ungroupedCount = browserStore.projects.filter(
      (p) => p.group_id === null && !p.hidden,
    ).length
    if (ungroupedCount > 0) {
      options.push({
        id: '__ungrouped__',
        name: 'Ungrouped',
        codebaseCount: ungroupedCount,
        icon: null,
        initials: '..',
      })
    }

    return options
  })

  /** Codebase options: projects filtered by selected context. */
  const codebaseOptions = computed<CodebaseOption[]>(() => {
    if (!selectedContextId.value) return []

    const groupId = selectedContextId.value === '__ungrouped__' ? null : selectedContextId.value

    return browserStore.projects
      .filter((p) => p.group_id === groupId && !p.hidden)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((p) => ({
        id: p.id,
        displayName: p.display_name,
        path: p.path,
        sessionCount: browserStore.sessions.get(p.id)?.length ?? 0,
        configDirs: p.config_dirs,
      }))
  })

  /** Lens options: config dirs for the selected project. */
  const lensOptions = computed<LensOption[]>(() => {
    if (!selectedCodebaseId.value) return []

    const project = browserStore.projects.find((p) => p.id === selectedCodebaseId.value)
    if (!project) return []

    return project.config_dirs.map((cd) => ({
      path: cd.path,
      slug: cd.project_slug,
      accountUuid: cd.account_uuid,
      isDefault: cd.is_default,
    }))
  })

  // -------------------------------------------------------------------------
  // Navigation methods
  // -------------------------------------------------------------------------

  /**
   * Open the modal with optional pre-selections.
   *
   * - No options: starts at context step.
   * - contextId: starts at codebase step with context pre-selected.
   * - contextId + codebaseId: starts at lens step, or auto-creates
   *   session if single-lens.
   */
  function openModal(options?: OpenModalOptions): void {
    if (isModalOpen.value) return

    // Reset all state
    selectedContextId.value = null
    selectedCodebaseId.value = null
    selectedConfigDirPath.value = null
    currentStep.value = 'context'

    if (options?.contextId) {
      selectedContextId.value = options.contextId
      currentStep.value = 'codebase'

      if (options?.codebaseId) {
        selectedCodebaseId.value = options.codebaseId

        // Check for single-lens auto-skip
        const project = browserStore.projects.find((p) => p.id === options.codebaseId)
        if (project && project.config_dirs.length === 1) {
          // Single lens — create session directly without showing modal
          createSession(options.contextId, options.codebaseId, project.config_dirs[0].path)
          return
        }

        currentStep.value = 'lens'
      }
    }

    isModalOpen.value = true
    log.info('modal opened', {
      step: currentStep.value,
      contextId: selectedContextId.value,
      codebaseId: selectedCodebaseId.value,
    })
  }

  /** Select a context and advance to the codebase step. */
  function selectContext(contextId: string): void {
    selectedContextId.value = contextId
    selectedCodebaseId.value = null
    selectedConfigDirPath.value = null
    currentStep.value = 'codebase'
    log.debug('context selected', { contextId })
  }

  /**
   * Select a codebase. If single lens, auto-confirms.
   * If multi-lens, advances to lens step.
   */
  function selectCodebase(codebaseId: string): void {
    selectedCodebaseId.value = codebaseId
    selectedConfigDirPath.value = null

    const project = browserStore.projects.find((p) => p.id === codebaseId)
    if (!project) {
      log.warn('selected codebase not found', { codebaseId })
      return
    }

    if (project.config_dirs.length === 1) {
      // Auto-select single lens and confirm
      selectedConfigDirPath.value = project.config_dirs[0].path
      log.debug('single lens auto-selected', {
        codebaseId,
        configDir: project.config_dirs[0].path,
      })
      confirmSelection()
    } else if (project.config_dirs.length > 1) {
      currentStep.value = 'lens'
      log.debug('codebase selected, advancing to lens', { codebaseId })
    } else {
      // No config dirs — shouldn't happen, but handle gracefully
      log.warn('codebase has no config dirs', { codebaseId })
    }
  }

  /** Select a lens (config dir) and confirm the selection. */
  function selectLens(configDirPath: string): void {
    selectedConfigDirPath.value = configDirPath
    log.debug('lens selected', { configDirPath })
    confirmSelection()
  }

  /** Navigate back to the previous step. */
  function goBack(): void {
    switch (currentStep.value) {
      case 'lens':
        currentStep.value = 'codebase'
        selectedCodebaseId.value = null
        selectedConfigDirPath.value = null
        log.debug('navigated back to codebase step')
        break
      case 'codebase':
        currentStep.value = 'context'
        selectedContextId.value = null
        selectedCodebaseId.value = null
        selectedConfigDirPath.value = null
        log.debug('navigated back to context step')
        break
      case 'context':
        // No-op — already at the first step
        break
    }
  }

  /** Close the modal and reset all state. */
  function closeModal(): void {
    isModalOpen.value = false
    currentStep.value = 'context'
    selectedContextId.value = null
    selectedCodebaseId.value = null
    selectedConfigDirPath.value = null
    log.info('modal closed')
  }

  // -------------------------------------------------------------------------
  // Session creation
  // -------------------------------------------------------------------------

  /**
   * Confirm the current selection and store as pending.
   *
   * The pending session is consumed by App.vue, which opens a tab and
   * creates the controller for it.
   */
  function confirmSelection(): void {
    if (!selectedContextId.value || !selectedCodebaseId.value || !selectedConfigDirPath.value) {
      log.warn('confirmSelection called with incomplete selection', {
        contextId: selectedContextId.value,
        codebaseId: selectedCodebaseId.value,
        configDirPath: selectedConfigDirPath.value,
      })
      return
    }

    const project = browserStore.projects.find((p) => p.id === selectedCodebaseId.value)

    pendingSession.value = {
      contextId: selectedContextId.value,
      codebaseId: selectedCodebaseId.value,
      configDirPath: selectedConfigDirPath.value,
      workingDirectory: project?.path ?? '',
    }

    log.info('session pending via modal', {
      contextId: selectedContextId.value,
      codebaseId: selectedCodebaseId.value,
      configDir: selectedConfigDirPath.value,
      codebasePath: project?.path,
    })

    closeModal()
  }

  /** Consume and clear the pending session after it has been launched. */
  function consumePending(): void {
    pendingSession.value = null
    log.debug('pending session consumed')
  }

  /**
   * Create a session directly without opening the modal.
   *
   * Used by the "New session here" context menu for single-lens codebases.
   */
  function createSession(contextId: string, codebaseId: string, configDirPath: string): void {
    const project = browserStore.projects.find((p) => p.id === codebaseId)

    // Store as pending session; App.vue's pendingSession watcher creates
    // the tab and controller.
    pendingSession.value = {
      contextId,
      codebaseId,
      configDirPath,
      workingDirectory: project?.path ?? '',
    }

    closeModal()
    log.info('session pending via createSession', {
      contextId,
      codebaseId,
      configDir: configDirPath,
      codebasePath: project?.path,
    })
  }

  // -------------------------------------------------------------------------
  // Reset (for testing)
  // -------------------------------------------------------------------------

  function _reset(): void {
    isModalOpen.value = false
    currentStep.value = 'context'
    selectedContextId.value = null
    selectedCodebaseId.value = null
    selectedConfigDirPath.value = null
    pendingSession.value = null
  }

  return {
    // State
    isModalOpen,
    currentStep,
    selectedContextId,
    selectedCodebaseId,
    selectedConfigDirPath,
    pendingSession,

    // Computed options
    contextOptions,
    codebaseOptions,
    lensOptions,

    // Navigation
    openModal,
    selectContext,
    selectCodebase,
    selectLens,
    goBack,
    closeModal,

    // Session creation
    confirmSelection,
    consumePending,
    createSession,

    // Testing
    _reset,
  }
}
