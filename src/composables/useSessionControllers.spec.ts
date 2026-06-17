import { describe, it, expect, vi, beforeEach } from 'vitest'
import { resetFactoryIds } from '@/test/factories'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

vi.mock('@/ipc/browser', () => ({
  invokeLoadSessionPage: vi
    .fn()
    .mockResolvedValue({ messages: [], total_count: 0, offset: 0, has_more: false }),
  invokeLoadSession: vi.fn().mockResolvedValue([]),
  invokeListProjects: vi.fn().mockResolvedValue({ version: 1, projects: {}, groups: {} }),
  invokeListSessions: vi.fn().mockResolvedValue([]),
  invokeReorderGroups: vi.fn(),
  invokeUpdateProjectGroup: vi.fn(),
  invokeUpdateProjectOrder: vi.fn(),
  invokeCreateGroup: vi.fn(),
  invokeRenameGroup: vi.fn(),
  invokeDeleteGroup: vi.fn(),
  invokeRenameProject: vi.fn(),
  invokeHideProject: vi.fn(),
  invokeBulkUpdateProjects: vi.fn(),
  invokeUpdateSortPreference: vi.fn(),
  onProjectsUpdated: vi.fn().mockResolvedValue(() => {}),
}))

import { useSessionControllers } from './useSessionControllers'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function defaultOptions(overrides: Record<string, unknown> = {}) {
  return {
    projectId: 'proj-test',
    configDir: '/home/.claude',
    workingDirectory: '/home/user/project',
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useSessionControllers', () => {
  let registry: ReturnType<typeof useSessionControllers>

  beforeEach(() => {
    resetFactoryIds()
    vi.clearAllMocks()

    registry = useSessionControllers()
    registry._resetForTesting()
  })

  // -------------------------------------------------------------------------
  // CRUD
  // -------------------------------------------------------------------------

  describe('createController', () => {
    it('creates and registers a controller', () => {
      const ctrl = registry.createController('tab-1', defaultOptions())
      expect(ctrl).toBeDefined()
      expect(ctrl.tabId).toBe('tab-1')
      const retrieved = registry.getController('tab-1')
      expect(retrieved).toBeDefined()
      expect(retrieved!.tabId).toBe('tab-1')
    })

    it('returns existing controller if tab already has one', () => {
      const ctrl1 = registry.createController('tab-1', defaultOptions())
      const ctrl2 = registry.createController('tab-1', defaultOptions())
      expect(ctrl1.tabId).toBe(ctrl2.tabId)
    })

    it('registers multiple controllers', () => {
      registry.createController('tab-1', defaultOptions())
      registry.createController('tab-2', defaultOptions())
      expect(registry.controllers.size).toBe(2)
    })
  })

  describe('getController', () => {
    it('returns undefined for unknown tabId', () => {
      expect(registry.getController('unknown')).toBeUndefined()
    })

    it('retrieves by tabId', () => {
      registry.createController('tab-1', defaultOptions())
      const retrieved = registry.getController('tab-1')
      expect(retrieved).toBeDefined()
      expect(retrieved!.tabId).toBe('tab-1')
    })
  })

  describe('getControllerBySessionId', () => {
    it('finds controller after sessionId is set', () => {
      const ctrl = registry.createController('tab-1', defaultOptions())
      ctrl.sessionId.value = 'sess-real'
      const found = registry.getControllerBySessionId('sess-real')
      expect(found).toBeDefined()
      expect(found!.tabId).toBe('tab-1')
    })

    it('returns undefined when no match', () => {
      registry.createController('tab-1', defaultOptions())
      expect(registry.getControllerBySessionId('nonexistent')).toBeUndefined()
    })
  })

  describe('disposeController', () => {
    it('removes the controller from the map', () => {
      registry.createController('tab-1', defaultOptions())
      registry.disposeController('tab-1')
      expect(registry.getController('tab-1')).toBeUndefined()
    })

    it('resets the controller state on dispose', () => {
      const ctrl = registry.createController('tab-1', defaultOptions())
      ctrl.sessionId.value = 'sess-1'
      ctrl.previewLoaded.value = true
      registry.disposeController('tab-1')
      // The controller object still exists but is reset
      expect(ctrl.sessionId.value).toBeNull()
      expect(ctrl.previewLoaded.value).toBe(false)
    })

    it('is a no-op for unknown tabId', () => {
      // Should not throw
      registry.disposeController('no-such-tab')
    })
  })

  describe('disposeAll', () => {
    it('clears all controllers from the map', () => {
      registry.createController('tab-1', defaultOptions())
      registry.createController('tab-2', defaultOptions())
      registry.disposeAll()
      expect(registry.controllers.size).toBe(0)
    })

    it('resets controller state on disposeAll', () => {
      const ctrl1 = registry.createController('tab-1', defaultOptions())
      ctrl1.previewLoaded.value = true
      registry.disposeAll()
      expect(ctrl1.previewLoaded.value).toBe(false)
    })
  })
})
