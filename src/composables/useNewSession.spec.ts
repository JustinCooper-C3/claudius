import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useBrowserStore } from '@/stores/useBrowserStore'
import { makeGroup, makeProject, makeConfigDir, resetFactoryIds } from '@/test/factories'

// Mock Tauri event API (used by logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Mock IPC module — required by useBrowserStore
vi.mock('@/ipc/browser', () => ({
  invokeListProjects: vi.fn().mockResolvedValue({
    version: 1,
    projects: {},
    groups: {},
  }),
  invokeListSessions: vi.fn().mockResolvedValue([]),
  invokeLoadSession: vi.fn().mockResolvedValue([]),
  invokeReorderGroups: vi.fn().mockResolvedValue(undefined),
  invokeUpdateProjectGroup: vi.fn(),
  invokeUpdateProjectOrder: vi.fn(),
  invokeCreateGroup: vi.fn(),
  invokeRenameGroup: vi.fn(),
  invokeDeleteGroup: vi.fn(),
  invokeRenameProject: vi.fn(),
  invokeHideProject: vi.fn(),
  invokeBulkUpdateProjects: vi.fn(),
  invokeUpdateSortPreference: vi.fn(),
  invokeUpdateGroupAppearance: vi.fn(),
  onProjectsUpdated: vi.fn().mockResolvedValue(() => {}),
}))

// Mock crypto.randomUUID
vi.stubGlobal('crypto', {
  randomUUID: vi.fn(() => 'mock-uuid-1234'),
})

// Import AFTER mocks are set up
import { useNewSession } from './useNewSession'

describe('useNewSession', () => {
  let newSession: ReturnType<typeof useNewSession>
  let browserStore: ReturnType<typeof useBrowserStore>

  beforeEach(() => {
    setActivePinia(createPinia())
    resetFactoryIds()
    browserStore = useBrowserStore()
    vi.clearAllMocks()

    // Reset module-level singleton state
    newSession = useNewSession()
    newSession._reset()
  })

  // =========================================================================
  // Modal lifecycle
  // =========================================================================

  describe('modal lifecycle', () => {
    it('openModal sets isModalOpen to true and currentStep to context', () => {
      newSession.openModal()
      expect(newSession.isModalOpen.value).toBe(true)
      expect(newSession.currentStep.value).toBe('context')
    })

    it('closeModal resets all state', () => {
      newSession.openModal()
      newSession.selectContext('group-1')
      newSession.closeModal()

      expect(newSession.isModalOpen.value).toBe(false)
      expect(newSession.currentStep.value).toBe('context')
      expect(newSession.selectedContextId.value).toBeNull()
      expect(newSession.selectedCodebaseId.value).toBeNull()
      expect(newSession.selectedConfigDirPath.value).toBeNull()
    })

    it('openModal is a no-op when already open', () => {
      newSession.openModal()
      newSession.selectContext('group-1')
      newSession.openModal() // should not reset

      expect(newSession.currentStep.value).toBe('codebase')
      expect(newSession.selectedContextId.value).toBe('group-1')
    })
  })

  // =========================================================================
  // Step navigation
  // =========================================================================

  describe('step navigation', () => {
    it('selectContext advances to codebase step and clears child selections', () => {
      newSession.openModal()
      newSession.selectContext('group-1')

      expect(newSession.currentStep.value).toBe('codebase')
      expect(newSession.selectedContextId.value).toBe('group-1')
      expect(newSession.selectedCodebaseId.value).toBeNull()
      expect(newSession.selectedConfigDirPath.value).toBeNull()
    })

    it('selectCodebase advances to lens step when multi-lens', () => {
      const project = makeProject({
        id: 'proj-multi',
        config_dirs: [
          makeConfigDir({ path: '/config/a' }),
          makeConfigDir({ path: '/config/b', is_default: false }),
        ],
      })
      browserStore.projects = [project]

      newSession.openModal()
      newSession.selectContext('__ungrouped__')
      newSession.selectCodebase('proj-multi')

      expect(newSession.currentStep.value).toBe('lens')
      expect(newSession.selectedCodebaseId.value).toBe('proj-multi')
    })

    it('goBack from codebase returns to context and clears selections', () => {
      newSession.openModal()
      newSession.selectContext('group-1')
      newSession.goBack()

      expect(newSession.currentStep.value).toBe('context')
      expect(newSession.selectedContextId.value).toBeNull()
    })

    it('goBack from lens returns to codebase and clears lens selection', () => {
      const project = makeProject({
        id: 'proj-ml',
        config_dirs: [
          makeConfigDir({ path: '/a' }),
          makeConfigDir({ path: '/b', is_default: false }),
        ],
      })
      browserStore.projects = [project]

      newSession.openModal()
      newSession.selectContext('__ungrouped__')
      newSession.selectCodebase('proj-ml')
      newSession.goBack()

      expect(newSession.currentStep.value).toBe('codebase')
      expect(newSession.selectedCodebaseId.value).toBeNull()
      expect(newSession.selectedConfigDirPath.value).toBeNull()
    })

    it('goBack from context is a no-op', () => {
      newSession.openModal()
      newSession.goBack()

      expect(newSession.currentStep.value).toBe('context')
    })
  })

  // =========================================================================
  // Auto-skip
  // =========================================================================

  describe('auto-skip', () => {
    it('selectCodebase auto-confirms when single lens', () => {
      const project = makeProject({
        id: 'proj-single',
        path: '/projects/single',
        config_dirs: [makeConfigDir({ path: '/only-config' })],
      })
      browserStore.projects = [project]

      newSession.openModal()
      newSession.selectContext('__ungrouped__')
      newSession.selectCodebase('proj-single')

      // Should have auto-confirmed and stored pending
      expect(newSession.isModalOpen.value).toBe(false)
      expect(newSession.pendingSession.value).toEqual({
        contextId: '__ungrouped__',
        codebaseId: 'proj-single',
        configDirPath: '/only-config',
        workingDirectory: '/projects/single',
      })
    })

    it('openModal with contextId and codebaseId auto-creates pending session for single lens', () => {
      const project = makeProject({
        id: 'proj-auto',
        group_id: 'grp-1',
        path: '/projects/proj-auto',
        config_dirs: [makeConfigDir({ path: '/auto-config' })],
      })
      browserStore.projects = [project]

      newSession.openModal({ contextId: 'grp-1', codebaseId: 'proj-auto' })

      // Single-lens with pre-selected codebase stores a pending session
      // (App.vue's handleSendFromEmpty creates the tab and controller)
      expect(newSession.isModalOpen.value).toBe(false)
      expect(newSession.pendingSession.value).toEqual({
        contextId: 'grp-1',
        codebaseId: 'proj-auto',
        configDirPath: '/auto-config',
        workingDirectory: '/projects/proj-auto',
      })
    })
  })

  // =========================================================================
  // Pre-selection
  // =========================================================================

  describe('pre-selection', () => {
    it('openModal with contextId starts at codebase step', () => {
      newSession.openModal({ contextId: 'grp-1' })

      expect(newSession.isModalOpen.value).toBe(true)
      expect(newSession.currentStep.value).toBe('codebase')
      expect(newSession.selectedContextId.value).toBe('grp-1')
    })

    it('openModal with contextId and codebaseId starts at lens step for multi-lens', () => {
      const project = makeProject({
        id: 'proj-ml2',
        group_id: 'grp-2',
        config_dirs: [
          makeConfigDir({ path: '/x' }),
          makeConfigDir({ path: '/y', is_default: false }),
        ],
      })
      browserStore.projects = [project]

      newSession.openModal({ contextId: 'grp-2', codebaseId: 'proj-ml2' })

      expect(newSession.isModalOpen.value).toBe(true)
      expect(newSession.currentStep.value).toBe('lens')
      expect(newSession.selectedContextId.value).toBe('grp-2')
      expect(newSession.selectedCodebaseId.value).toBe('proj-ml2')
    })

    it('openModal with unknown codebaseId still opens at lens step gracefully', () => {
      // No matching project in store — openModal should still work
      newSession.openModal({ contextId: 'grp-x', codebaseId: 'nonexistent' })

      expect(newSession.isModalOpen.value).toBe(true)
      expect(newSession.currentStep.value).toBe('lens')
    })
  })

  // =========================================================================
  // Session creation
  // =========================================================================

  describe('session creation', () => {
    it('confirmSelection stores pendingSession instead of opening tab', () => {
      const project = makeProject({
        id: 'proj-c',
        path: '/projects/proj-c',
        config_dirs: [
          makeConfigDir({ path: '/c1' }),
          makeConfigDir({ path: '/c2', is_default: false }),
        ],
      })
      browserStore.projects = [project]

      newSession.openModal()
      newSession.selectContext('__ungrouped__')
      newSession.selectCodebase('proj-c')
      newSession.selectLens('/c2')

      expect(newSession.pendingSession.value).toEqual({
        contextId: '__ungrouped__',
        codebaseId: 'proj-c',
        configDirPath: '/c2',
        workingDirectory: '/projects/proj-c',
      })
    })

    it('confirmSelection closes the modal', () => {
      const project = makeProject({
        id: 'proj-d',
        config_dirs: [
          makeConfigDir({ path: '/d1' }),
          makeConfigDir({ path: '/d2', is_default: false }),
        ],
      })
      browserStore.projects = [project]

      newSession.openModal()
      newSession.selectContext('__ungrouped__')
      newSession.selectCodebase('proj-d')
      newSession.selectLens('/d1')

      expect(newSession.isModalOpen.value).toBe(false)
    })

    it('consumePending clears pending session', () => {
      const project = makeProject({
        id: 'proj-cp',
        config_dirs: [
          makeConfigDir({ path: '/cp1' }),
          makeConfigDir({ path: '/cp2', is_default: false }),
        ],
      })
      browserStore.projects = [project]

      newSession.openModal()
      newSession.selectContext('__ungrouped__')
      newSession.selectCodebase('proj-cp')
      newSession.selectLens('/cp1')

      expect(newSession.pendingSession.value).not.toBeNull()
      newSession.consumePending()
      expect(newSession.pendingSession.value).toBeNull()
    })

    it('createSession stores pending session without opening modal', () => {
      const project = makeProject({ id: 'proj-direct', path: '/projects/proj-direct' })
      browserStore.projects = [project]

      newSession.createSession('ctx-1', 'proj-direct', '/direct-config')

      expect(newSession.isModalOpen.value).toBe(false)
      expect(newSession.pendingSession.value).toEqual({
        contextId: 'ctx-1',
        codebaseId: 'proj-direct',
        configDirPath: '/direct-config',
        workingDirectory: '/projects/proj-direct',
      })
    })

    it('confirmSelection is no-op when selection is incomplete', () => {
      newSession.openModal()
      newSession.confirmSelection()

      expect(newSession.pendingSession.value).toBeNull()
    })
  })

  // =========================================================================
  // Option derivation
  // =========================================================================

  describe('option derivation', () => {
    it('contextOptions includes groups and ungrouped when applicable', () => {
      browserStore.groups = [
        makeGroup({ id: 'g1', name: 'Alpha' }),
        makeGroup({ id: 'g2', name: 'Beta' }),
      ]
      browserStore.projects = [
        makeProject({ id: 'p1', group_id: 'g1' }),
        makeProject({ id: 'p2', group_id: 'g2' }),
        makeProject({ id: 'p3', group_id: null }),
      ]

      const options = newSession.contextOptions.value
      expect(options).toHaveLength(3)
      expect(options[0].id).toBe('g1')
      expect(options[0].codebaseCount).toBe(1)
      expect(options[1].id).toBe('g2')
      expect(options[2].id).toBe('__ungrouped__')
      expect(options[2].codebaseCount).toBe(1)
    })

    it('contextOptions omits ungrouped when no ungrouped projects', () => {
      browserStore.groups = [makeGroup({ id: 'g1' })]
      browserStore.projects = [makeProject({ group_id: 'g1' })]

      const options = newSession.contextOptions.value
      expect(options).toHaveLength(1)
      expect(options[0].id).toBe('g1')
    })

    it('codebaseOptions filters by selected context', () => {
      browserStore.projects = [
        makeProject({ id: 'p1', group_id: 'g1', display_name: 'Alpha' }),
        makeProject({ id: 'p2', group_id: 'g2', display_name: 'Beta' }),
        makeProject({ id: 'p3', group_id: 'g1', display_name: 'Gamma' }),
      ]

      newSession.openModal()
      newSession.selectContext('g1')

      const options = newSession.codebaseOptions.value
      expect(options).toHaveLength(2)
      expect(options.map((o) => o.id)).toEqual(['p1', 'p3'])
    })

    it('codebaseOptions maps __ungrouped__ to null group_id', () => {
      browserStore.projects = [
        makeProject({ id: 'p1', group_id: null }),
        makeProject({ id: 'p2', group_id: 'g1' }),
      ]

      newSession.openModal()
      newSession.selectContext('__ungrouped__')

      const options = newSession.codebaseOptions.value
      expect(options).toHaveLength(1)
      expect(options[0].id).toBe('p1')
    })

    it('lensOptions returns config dirs for selected project', () => {
      const project = makeProject({
        id: 'proj-lens',
        config_dirs: [
          makeConfigDir({ path: '/a', project_slug: 'slug-a', is_default: true }),
          makeConfigDir({
            path: '/b',
            project_slug: 'slug-b',
            is_default: false,
            account_uuid: 'acc-123',
          }),
        ],
      })
      browserStore.projects = [project]

      newSession.openModal()
      newSession.selectContext('__ungrouped__')
      // Manually set codebase to avoid auto-skip logic
      newSession.selectedCodebaseId.value = 'proj-lens'

      const options = newSession.lensOptions.value
      expect(options).toHaveLength(2)
      expect(options[0].slug).toBe('slug-a')
      expect(options[0].isDefault).toBe(true)
      expect(options[1].accountUuid).toBe('acc-123')
    })
  })
})
