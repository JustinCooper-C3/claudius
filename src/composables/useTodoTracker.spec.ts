import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { TaskFile } from '@/types/todo'

// Mock Tauri event API
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Mock IPC browser module
const mockInvokeReadTasks = vi.fn<(sessionId: string, configDir: string) => Promise<TaskFile[]>>()

vi.mock('@/ipc/browser', () => ({
  invokeListProjects: vi.fn().mockResolvedValue({ version: 1, projects: {}, groups: {} }),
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
  onProjectsUpdated: vi.fn().mockResolvedValue(() => {}),
  invokeReadTasks: (...args: unknown[]) =>
    mockInvokeReadTasks(args[0] as string, args[1] as string),
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTaskFile(overrides: Partial<TaskFile> & { id: string; subject: string }): TaskFile {
  return {
    description: '',
    status: 'pending',
    blocks: [],
    blockedBy: [],
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useTodoTracker', () => {
  beforeEach(() => {
    mockInvokeReadTasks.mockReset()
  })

  async function createTracker() {
    const { useTodoTracker } = await import('./useTodoTracker')
    return useTodoTracker()
  }

  // -------------------------------------------------------------------------
  // restoreFromFiles
  // -------------------------------------------------------------------------

  describe('restoreFromFiles', () => {
    it('loads tasks from task files', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockResolvedValue([
        makeTaskFile({ id: '1', subject: 'Build widget', status: 'completed' }),
        makeTaskFile({ id: '2', subject: 'Write tests', status: 'in_progress' }),
        makeTaskFile({ id: '3', subject: 'Deploy', status: 'pending' }),
      ])

      const found = await tracker.restoreFromFiles('session-1', '/config')

      expect(found).toBe(true)
      expect(tracker.totalCount.value).toBe(3)
      expect(tracker.doneCount.value).toBe(1)
      expect(tracker.currentTask.value?.subject).toBe('Write tests')
      expect(tracker.progressPercent.value).toBe(33)
    })

    it('returns false when no task files exist', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockResolvedValue([])

      const found = await tracker.restoreFromFiles('session-1', '/config')

      expect(found).toBe(false)
      expect(tracker.totalCount.value).toBe(0)
    })

    it('maps blockedBy and blocks from TaskFile', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockResolvedValue([
        makeTaskFile({ id: '1', subject: 'Foundation', status: 'completed' }),
        makeTaskFile({ id: '2', subject: 'Feature', status: 'pending', blockedBy: ['1'] }),
      ])

      await tracker.restoreFromFiles('session-1', '/config')

      const feature = tracker.todoState.value.items.get('2')
      expect(feature?.blockedBy).toEqual(['1'])
      expect(tracker.blockers.value).toHaveLength(1)
      expect(tracker.blockers.value[0].blockedByIds).toEqual(['1'])
    })

    it('clears previous state before loading', async () => {
      const tracker = await createTracker()

      // First load
      mockInvokeReadTasks.mockResolvedValue([makeTaskFile({ id: '1', subject: 'Old task' })])
      await tracker.restoreFromFiles('session-1', '/config')
      expect(tracker.totalCount.value).toBe(1)

      // Second load — should not accumulate
      mockInvokeReadTasks.mockResolvedValue([
        makeTaskFile({ id: '10', subject: 'New task A' }),
        makeTaskFile({ id: '11', subject: 'New task B' }),
      ])
      await tracker.restoreFromFiles('session-2', '/config')
      expect(tracker.totalCount.value).toBe(2)
      expect(tracker.todoState.value.items.has('1')).toBe(false)
    })

    it('validates status values', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockResolvedValue([
        makeTaskFile({ id: '1', subject: 'Bad status', status: 'banana' as any }),
      ])

      await tracker.restoreFromFiles('session-1', '/config')

      // Invalid status falls back to 'pending'
      expect(tracker.todoState.value.items.get('1')?.status).toBe('pending')
    })

    it('handles IPC errors gracefully', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockRejectedValue(new Error('IPC failed'))

      const found = await tracker.restoreFromFiles('session-1', '/config')

      expect(found).toBe(false)
      expect(tracker.totalCount.value).toBe(0)
    })
  })

  // -------------------------------------------------------------------------
  // Derived computations
  // -------------------------------------------------------------------------

  describe('derived computations', () => {
    it('doneCount counts completed items', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockResolvedValue([
        makeTaskFile({ id: '1', subject: 'A', status: 'completed' }),
        makeTaskFile({ id: '2', subject: 'B', status: 'completed' }),
        makeTaskFile({ id: '3', subject: 'C', status: 'pending' }),
      ])

      await tracker.restoreFromFiles('s-1', '/c')
      expect(tracker.doneCount.value).toBe(2)
    })

    it('currentTask returns first in_progress item', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockResolvedValue([
        makeTaskFile({ id: '1', subject: 'Done', status: 'completed' }),
        makeTaskFile({ id: '2', subject: 'Working', status: 'in_progress' }),
      ])

      await tracker.restoreFromFiles('s-1', '/c')
      expect(tracker.currentTask.value?.subject).toBe('Working')
    })

    it('currentTask is null when nothing in_progress', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockResolvedValue([
        makeTaskFile({ id: '1', subject: 'A', status: 'pending' }),
      ])

      await tracker.restoreFromFiles('s-1', '/c')
      expect(tracker.currentTask.value).toBeNull()
    })

    it('allComplete when all done', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockResolvedValue([
        makeTaskFile({ id: '1', subject: 'A', status: 'completed' }),
        makeTaskFile({ id: '2', subject: 'B', status: 'completed' }),
      ])

      await tracker.restoreFromFiles('s-1', '/c')
      expect(tracker.allComplete.value).toBe(true)
    })

    it('allComplete false when empty', async () => {
      const tracker = await createTracker()
      expect(tracker.allComplete.value).toBe(false)
    })

    it('progressPercent computes correctly', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockResolvedValue([
        makeTaskFile({ id: '1', subject: 'A', status: 'completed' }),
        makeTaskFile({ id: '2', subject: 'B', status: 'pending' }),
        makeTaskFile({ id: '3', subject: 'C', status: 'pending' }),
        makeTaskFile({ id: '4', subject: 'D', status: 'pending' }),
      ])

      await tracker.restoreFromFiles('s-1', '/c')
      expect(tracker.progressPercent.value).toBe(25)
    })
  })

  // -------------------------------------------------------------------------
  // Deleted task handling
  // -------------------------------------------------------------------------

  describe('deleted task handling', () => {
    it('excludes deleted tasks from counts', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockResolvedValue([
        makeTaskFile({ id: '1', subject: 'Keep', status: 'completed' }),
        makeTaskFile({ id: '2', subject: 'Gone', status: 'deleted' }),
        makeTaskFile({ id: '3', subject: 'Also keep', status: 'pending' }),
      ])

      await tracker.restoreFromFiles('s-1', '/c')
      expect(tracker.totalCount.value).toBe(2)
      expect(tracker.doneCount.value).toBe(1)
      expect(tracker.itemsArray.value.map((i) => i.subject)).toEqual(['Keep', 'Also keep'])
    })
  })

  // -------------------------------------------------------------------------
  // Reset
  // -------------------------------------------------------------------------

  describe('reset', () => {
    it('clears all state', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockResolvedValue([makeTaskFile({ id: '1', subject: 'A' })])

      await tracker.restoreFromFiles('session-1', '/c')
      expect(tracker.totalCount.value).toBe(1)

      tracker.reset()
      expect(tracker.totalCount.value).toBe(0)
      expect(tracker.todoState.value.sessionId).toBeNull()
      expect(tracker.doneCount.value).toBe(0)
      expect(tracker.allComplete.value).toBe(false)
    })
  })

  // -------------------------------------------------------------------------
  // Realistic session
  // -------------------------------------------------------------------------

  describe('realistic session', () => {
    it('matches the quill session: 6 tasks, 2 done, 4 open', async () => {
      const tracker = await createTracker()
      mockInvokeReadTasks.mockResolvedValue([
        makeTaskFile({
          id: '12',
          subject: 'B0: Schema & Plumbing',
          status: 'completed',
          blocks: ['13'],
        }),
        makeTaskFile({
          id: '13',
          subject: 'B1: The Drop',
          status: 'completed',
          blockedBy: ['12'],
          blocks: ['14'],
        }),
        makeTaskFile({
          id: '14',
          subject: 'B2: The Discovery',
          status: 'pending',
          blockedBy: ['13'],
        }),
        makeTaskFile({ id: '15', subject: 'B3: The Polish', status: 'pending', blockedBy: ['14'] }),
        makeTaskFile({ id: '16', subject: 'B4: The Review', status: 'pending', blockedBy: ['14'] }),
        makeTaskFile({ id: '17', subject: 'Build beta readiness roadmap', status: 'pending' }),
      ])

      await tracker.restoreFromFiles('73f3629c-fb6f-4962-b2aa-f5b797efcdef', '/config')

      expect(tracker.totalCount.value).toBe(6)
      expect(tracker.doneCount.value).toBe(2)
      expect(tracker.progressPercent.value).toBe(33)
      expect(tracker.currentTask.value).toBeNull() // no in_progress
      expect(tracker.blockers.value).toHaveLength(4) // tasks 13, 14, 15, 16 have blockers
    })
  })
})
