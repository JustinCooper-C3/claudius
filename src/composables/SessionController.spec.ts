import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  makeSessionController,
  makeSessionPage,
  makeSessionMessages,
  makeSession,
  resetFactoryIds,
} from '@/test/factories'
import type { SessionController } from './SessionController'
import type { SessionPage } from '@/types/browser'

// ---------------------------------------------------------------------------
// Mocks — must be defined before imports that trigger module resolution
// ---------------------------------------------------------------------------

const mockLoadSessionPage = vi.fn<(...args: unknown[]) => Promise<SessionPage>>()

vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

vi.mock('@/ipc/browser', () => ({
  invokeLoadSessionPage: (...args: unknown[]) => mockLoadSessionPage(...args),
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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('SessionController', () => {
  let ctrl: SessionController

  beforeEach(() => {
    resetFactoryIds()
    vi.clearAllMocks()
    mockLoadSessionPage.mockResolvedValue(makeSessionPage())
    ctrl = makeSessionController({ tabId: 'tab-abc' })
  })

  // -------------------------------------------------------------------------
  // Construction
  // -------------------------------------------------------------------------

  describe('construction', () => {
    it('initializes with empty messages', () => {
      expect(ctrl.messages.value).toEqual([])
    })

    it('initializes scrollPosition to Infinity', () => {
      expect(ctrl.scrollPosition.value).toBe(Number.POSITIVE_INFINITY)
    })

    it('initializes with no sessionId', () => {
      expect(ctrl.sessionId.value).toBeNull()
    })

    it('initializes with previewLoaded false', () => {
      expect(ctrl.previewLoaded.value).toBe(false)
    })

    it('initializes pagination state', () => {
      expect(ctrl.hasMoreMessages.value).toBe(false)
      expect(ctrl.isLoadingOlder.value).toBe(false)
      expect(ctrl.totalMessageCount.value).toBe(0)
      expect(ctrl.loadOlderError.value).toBeNull()
    })

    it('stores identity fields from options', () => {
      const c = makeSessionController({
        tabId: 'my-tab',
        projectId: 'proj-x',
        configDir: '/cfg',
        workingDirectory: '/work',
      })
      expect(c.tabId).toBe('my-tab')
      expect(c.projectId).toBe('proj-x')
      expect(c.configDir).toBe('/cfg')
      expect(c.workingDirectory).toBe('/work')
    })

    it('accepts optional sessionId at construction', () => {
      const c = makeSessionController({ sessionId: 'pre-existing' })
      expect(c.sessionId.value).toBe('pre-existing')
    })
  })

  // -------------------------------------------------------------------------
  // loadPreview
  // -------------------------------------------------------------------------

  describe('loadPreview()', () => {
    it('calls invokeLoadSessionPage with offset=0 and limit=200', async () => {
      const meta = makeSession({ id: 'sess-preview', file_path: '/sessions/sess-preview.jsonl' })
      await ctrl.loadPreview(meta)
      expect(mockLoadSessionPage).toHaveBeenCalledWith(
        'sess-preview',
        '/sessions/sess-preview.jsonl',
        0,
        200,
      )
    })

    it('sets previewLoaded to true', async () => {
      await ctrl.loadPreview(makeSession())
      expect(ctrl.previewLoaded.value).toBe(true)
    })

    it('sets totalMessageCount from page response', async () => {
      mockLoadSessionPage.mockResolvedValueOnce(
        makeSessionPage({
          messages: makeSessionMessages(10),
          total_count: 200,
          has_more: true,
        }),
      )
      await ctrl.loadPreview(makeSession())
      expect(ctrl.totalMessageCount.value).toBe(200)
    })

    it('sets hasMoreMessages=true when total > page size', async () => {
      mockLoadSessionPage.mockResolvedValueOnce(
        makeSessionPage({
          messages: makeSessionMessages(50),
          total_count: 200,
          has_more: true,
        }),
      )
      await ctrl.loadPreview(makeSession())
      expect(ctrl.hasMoreMessages.value).toBe(true)
    })

    it('sets hasMoreMessages=false when total <= page size', async () => {
      mockLoadSessionPage.mockResolvedValueOnce(
        makeSessionPage({
          messages: makeSessionMessages(10),
          total_count: 10,
          has_more: false,
        }),
      )
      await ctrl.loadPreview(makeSession())
      expect(ctrl.hasMoreMessages.value).toBe(false)
    })

    it('transforms simple text messages', async () => {
      mockLoadSessionPage.mockResolvedValueOnce(
        makeSessionPage({
          messages: [
            {
              uuid: 'msg-1',
              parent_uuid: null,
              message_type: 'user',
              content: { type: 'Text', data: 'Hello there' },
              timestamp: '2026-01-15T12:00:00Z',
              session_id: 's1',
              model: null,
              git_branch: null,
              is_sidechain: false,
            },
            {
              uuid: 'msg-2',
              parent_uuid: null,
              message_type: 'assistant',
              content: { type: 'Text', data: 'Hi!' },
              timestamp: '2026-01-15T12:01:00Z',
              session_id: 's1',
              model: 'claude-sonnet-4',
              git_branch: null,
              is_sidechain: false,
            },
          ],
          total_count: 2,
          has_more: false,
        }),
      )
      await ctrl.loadPreview(makeSession())
      expect(ctrl.messages.value).toHaveLength(2)
      expect(ctrl.messages.value[0].role).toBe('user')
      expect(ctrl.messages.value[0].blocks[0]).toEqual({ type: 'text', content: 'Hello there' })
      expect(ctrl.messages.value[1].role).toBe('assistant')
    })

    it('does not throw on load error', async () => {
      mockLoadSessionPage.mockRejectedValueOnce(new Error('file not found'))
      await expect(ctrl.loadPreview(makeSession())).resolves.toBeUndefined()
    })
  })

  // -------------------------------------------------------------------------
  // loadOlderMessages — pagination
  // -------------------------------------------------------------------------

  describe('loadOlderMessages()', () => {
    /** Helper: loads an initial preview page to set up pagination state. */
    async function setupPreviewWithMore() {
      const firstPageMessages = makeSessionMessages(50)
      mockLoadSessionPage.mockResolvedValueOnce(
        makeSessionPage({
          messages: firstPageMessages,
          total_count: 200,
          offset: 0,
          has_more: true,
        }),
      )
      const meta = makeSession({ id: 'sess-page', file_path: '/sess.jsonl' })
      ctrl.sessionId.value = 'sess-page'
      await ctrl.loadPreview(meta)
      return firstPageMessages
    }

    it('calls IPC with correct offset after initial load', async () => {
      await setupPreviewWithMore()
      const olderMessages = makeSessionMessages(50)
      mockLoadSessionPage.mockResolvedValueOnce(
        makeSessionPage({
          messages: olderMessages,
          total_count: 200,
          offset: 50,
          has_more: true,
        }),
      )

      await ctrl.loadOlderMessages()
      // Second call (after the loadPreview call)
      expect(mockLoadSessionPage).toHaveBeenLastCalledWith('sess-page', '/sess.jsonl', 50, 200)
    })

    it('prepends older messages before current messages', async () => {
      await setupPreviewWithMore()
      const initialCount = ctrl.messages.value.length

      const olderMessages = makeSessionMessages(10)
      mockLoadSessionPage.mockResolvedValueOnce(
        makeSessionPage({
          messages: olderMessages,
          total_count: 200,
          offset: 50,
          has_more: true,
        }),
      )

      await ctrl.loadOlderMessages()
      // Older messages prepended + original messages
      expect(ctrl.messages.value.length).toBeGreaterThan(initialCount)
    })

    it('updates hasMoreMessages after loading final chunk', async () => {
      await setupPreviewWithMore()
      expect(ctrl.hasMoreMessages.value).toBe(true)

      mockLoadSessionPage.mockResolvedValueOnce(
        makeSessionPage({
          messages: makeSessionMessages(10),
          total_count: 200,
          offset: 50,
          has_more: false,
        }),
      )

      await ctrl.loadOlderMessages()
      expect(ctrl.hasMoreMessages.value).toBe(false)
    })

    it('concurrent guard: second call while first is in flight is a no-op', async () => {
      await setupPreviewWithMore()

      // Create a promise that we can control
      let resolveIpc: (value: SessionPage) => void = () => {}
      const pendingPromise = new Promise<SessionPage>((resolve) => {
        resolveIpc = resolve
      })
      mockLoadSessionPage.mockReturnValueOnce(pendingPromise)

      // Fire two concurrent calls
      const call1 = ctrl.loadOlderMessages()
      const call2 = ctrl.loadOlderMessages() // should be no-op (isLoadingOlder is true)

      // Resolve the first call
      resolveIpc(
        makeSessionPage({
          messages: makeSessionMessages(10),
          total_count: 200,
          offset: 50,
          has_more: true,
        }),
      )

      await call1
      await call2

      // Only 2 total calls: 1 from loadPreview + 1 from the first loadOlderMessages
      expect(mockLoadSessionPage).toHaveBeenCalledTimes(2)
    })

    it('no-op when hasMoreMessages is false', async () => {
      // Load a small session where hasMoreMessages is false
      mockLoadSessionPage.mockResolvedValueOnce(
        makeSessionPage({
          messages: makeSessionMessages(10),
          total_count: 10,
          has_more: false,
        }),
      )
      ctrl.sessionId.value = 'sess-small'
      await ctrl.loadPreview(makeSession({ id: 'sess-small', file_path: '/small.jsonl' }))
      expect(ctrl.hasMoreMessages.value).toBe(false)

      await ctrl.loadOlderMessages()
      // Only 1 call from loadPreview, none from loadOlderMessages
      expect(mockLoadSessionPage).toHaveBeenCalledTimes(1)
    })

    it('caps rapid auto-loads at 5 pages, then resumes after a >1s pause', async () => {
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(100_000)
      try {
        await setupPreviewWithMore()

        // Burn through the auto-load budget with 5 rapid successful loads
        for (let i = 0; i < 5; i++) {
          mockLoadSessionPage.mockResolvedValueOnce(
            makeSessionPage({
              messages: makeSessionMessages(10),
              total_count: 2000,
              offset: 50 + i * 10,
              has_more: true,
            }),
          )
          await ctrl.loadOlderMessages()
        }
        // 1 preview call + 5 older-page calls
        expect(mockLoadSessionPage).toHaveBeenCalledTimes(6)

        // 6th rapid call exceeds the cap — no IPC call is made
        await ctrl.loadOlderMessages()
        expect(mockLoadSessionPage).toHaveBeenCalledTimes(6)

        // User pauses >1s — the budget resets and loading resumes
        nowSpy.mockReturnValue(101_500)
        mockLoadSessionPage.mockResolvedValueOnce(
          makeSessionPage({
            messages: makeSessionMessages(10),
            total_count: 2000,
            offset: 100,
            has_more: true,
          }),
        )
        await ctrl.loadOlderMessages()
        expect(mockLoadSessionPage).toHaveBeenCalledTimes(7)
      } finally {
        nowSpy.mockRestore()
      }
    })

    it('error handling: IPC rejects, isLoadingOlder resets, messages unchanged', async () => {
      await setupPreviewWithMore()
      const messagesBefore = [...ctrl.messages.value]

      mockLoadSessionPage.mockRejectedValueOnce(new Error('network error'))

      await ctrl.loadOlderMessages()
      expect(ctrl.isLoadingOlder.value).toBe(false)
      expect(ctrl.loadOlderError.value).toBe('network error')
      expect(ctrl.messages.value).toEqual(messagesBefore)
    })

    it('sets isLoadingOlder during load', async () => {
      await setupPreviewWithMore()
      expect(ctrl.isLoadingOlder.value).toBe(false)

      let resolveIpc: (value: SessionPage) => void = () => {}
      const pendingPromise = new Promise<SessionPage>((resolve) => {
        resolveIpc = resolve
      })
      mockLoadSessionPage.mockReturnValueOnce(pendingPromise)

      const promise = ctrl.loadOlderMessages()
      expect(ctrl.isLoadingOlder.value).toBe(true)

      resolveIpc(
        makeSessionPage({
          messages: makeSessionMessages(5),
          total_count: 200,
          offset: 50,
          has_more: true,
        }),
      )
      await promise
      expect(ctrl.isLoadingOlder.value).toBe(false)
    })
  })

  // -------------------------------------------------------------------------
  // dispose
  // -------------------------------------------------------------------------

  describe('dispose()', () => {
    it('resets all refs to initial values', () => {
      // Set up dirty state
      ctrl.sessionId.value = 'sess-1'
      ctrl.messages.value = [{ id: 'x', role: 'user', blocks: [], timestamp: null }]
      ctrl.previewLoaded.value = true
      ctrl.scrollPosition.value = 42
      ctrl.hasMoreMessages.value = true
      ctrl.totalMessageCount.value = 99
      ctrl.loadOlderError.value = 'stale'

      ctrl.dispose()

      expect(ctrl.sessionId.value).toBeNull()
      expect(ctrl.messages.value).toEqual([])
      expect(ctrl.previewLoaded.value).toBe(false)
      expect(ctrl.scrollPosition.value).toBe(Number.POSITIVE_INFINITY)
      expect(ctrl.hasMoreMessages.value).toBe(false)
      expect(ctrl.totalMessageCount.value).toBe(0)
      expect(ctrl.loadOlderError.value).toBeNull()
    })
  })

  // -------------------------------------------------------------------------
  // Message ID uniqueness
  // -------------------------------------------------------------------------

  describe('message ID uniqueness', () => {
    it('generates unique message IDs', () => {
      const id1 = ctrl.generateMessageId()
      const id2 = ctrl.generateMessageId()
      expect(id1).not.toBe(id2)
    })

    it('includes tabId prefix in message IDs', () => {
      const id = ctrl.generateMessageId()
      expect(id).toContain('ctrl-tab-abc-')
    })
  })
})
