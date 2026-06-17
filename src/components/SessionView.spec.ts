import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'

import {
  makeConfigDir,
  makeProject,
  makeSession,
  makeSessionController,
  resetFactoryIds,
} from '@/test/factories'
import { useWorkspace } from '@/composables/useWorkspace'
import { useBrowserStore } from '@/stores/useBrowserStore'
import type { SessionController } from '@/composables/SessionController'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onFocusChanged: vi.fn().mockResolvedValue(() => {}),
  }),
}))

const mockInvokeReadTasks = vi.fn().mockResolvedValue([])

vi.mock('@/ipc/browser', () => ({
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
  invokeReadTasks: (...args: unknown[]) => mockInvokeReadTasks(...args),
}))

vi.mock('@/ipc/settings', () => ({
  invokeGetSetting: vi.fn().mockResolvedValue(null),
  invokeSaveSetting: vi.fn().mockResolvedValue(undefined),
}))

import SessionView from './SessionView.vue'
import SessionOverviewCard from './SessionOverviewCard.vue'
import { emit } from '@tauri-apps/api/event'

/** The mocked log bridge: createLogger entries land here as Tauri events. */
const mockLogEmit = vi.mocked(emit)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mountSessionView(
  controller: SessionController,
  stubOverrides: Record<string, unknown> = {},
  pinia = createPinia(),
) {
  return mount(SessionView, {
    props: {
      controller,
      contextId: 'ctx-test',
    },
    global: {
      plugins: [pinia],
      stubs: {
        ChatThread: {
          template: '<div class="chat-thread-stub" />',
          methods: {
            getScrollPosition: () => 0,
            setScrollPosition: () => {},
          },
        },
        SessionBar: {
          template: '<div class="session-bar-stub" />',
        },
        ...stubOverrides,
      },
    },
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('SessionView', () => {
  let ctrl: SessionController

  beforeEach(() => {
    resetFactoryIds()
    vi.clearAllMocks()
    mockInvokeReadTasks.mockResolvedValue([])
    ctrl = makeSessionController({ tabId: 'tab-sv' })
  })

  // -------------------------------------------------------------------------
  // Rendering — read-only preview host
  // -------------------------------------------------------------------------

  describe('rendering', () => {
    it('does not render ChatThread when messages are empty', () => {
      const wrapper = mountSessionView(ctrl)
      expect(wrapper.find('.chat-thread-stub').exists()).toBe(false)
    })

    it('renders ChatThread when messages exist', () => {
      ctrl.messages.value = [
        { id: 'msg-1', role: 'user', blocks: [{ type: 'text', content: 'hi' }], timestamp: null },
      ]
      const wrapper = mountSessionView(ctrl)
      expect(wrapper.find('.chat-thread-stub').exists()).toBe(true)
    })

    it('renders SessionBar', () => {
      const wrapper = mountSessionView(ctrl)
      expect(wrapper.find('.session-bar-stub').exists()).toBe(true)
    })

    it('renders no send or cancel affordance', () => {
      ctrl.messages.value = [
        { id: 'msg-1', role: 'user', blocks: [{ type: 'text', content: 'hi' }], timestamp: null },
      ]
      const wrapper = mountSessionView(ctrl)
      expect(wrapper.find('textarea').exists()).toBe(false)
      expect(wrapper.find('input').exists()).toBe(false)
      expect(wrapper.find('button').exists()).toBe(false)
    })
  })

  // -------------------------------------------------------------------------
  // Todo restore — sessionId-keyed file restore is the single feed
  // -------------------------------------------------------------------------

  describe('todo restore', () => {
    it('restores todos from task files when controller has a sessionId', async () => {
      ctrl.sessionId.value = 'sess-todo'
      mountSessionView(ctrl)
      await flushPromises()
      expect(mockInvokeReadTasks).toHaveBeenCalledWith('sess-todo', '/home/.claude')
    })

    it('does not read task files when no sessionId is set', async () => {
      mountSessionView(ctrl)
      await flushPromises()
      expect(mockInvokeReadTasks).not.toHaveBeenCalled()
    })

    it('re-restores when the sessionId changes', async () => {
      mountSessionView(ctrl)
      await flushPromises()
      ctrl.sessionId.value = 'sess-later'
      await flushPromises()
      expect(mockInvokeReadTasks).toHaveBeenCalledWith('sess-later', '/home/.claude')
    })
  })

  // -------------------------------------------------------------------------
  // Scroll save/restore on tab activation/deactivation
  // -------------------------------------------------------------------------

  describe('scroll save/restore', () => {
    function makeChatThreadStub() {
      const getScrollPosition = vi.fn(() => 123)
      const setScrollPosition = vi.fn()
      const stub = {
        template: '<div class="chat-thread-stub" />',
        methods: { getScrollPosition, setScrollPosition },
      }
      return { stub, getScrollPosition, setScrollPosition }
    }

    beforeEach(() => {
      useWorkspace()._reset()
      ctrl.messages.value = [
        { id: 'msg-1', role: 'user', blocks: [{ type: 'text', content: 'hi' }], timestamp: null },
      ]
    })

    afterEach(() => {
      useWorkspace()._reset()
    })

    it('saves the scroll position to the controller when the tab deactivates', async () => {
      const workspace = useWorkspace()
      workspace.openTab('ctx-test', 'tab-sv') // this view's tab is active

      const { stub, getScrollPosition } = makeChatThreadStub()
      const wrapper = mountSessionView(ctrl, { ChatThread: stub })
      await flushPromises()

      // Another tab takes focus — this view deactivates
      workspace.openTab('ctx-test', 'tab-other')
      await flushPromises()

      expect(getScrollPosition).toHaveBeenCalled()
      expect(ctrl.scrollPosition.value).toBe(123)
      wrapper.unmount()
    })

    it('restores the saved scroll position when the tab reactivates', async () => {
      const workspace = useWorkspace()
      workspace.openTab('ctx-test', 'tab-sv')

      const { stub, setScrollPosition } = makeChatThreadStub()
      const wrapper = mountSessionView(ctrl, { ChatThread: stub })
      await flushPromises()

      // Deactivate (saves 123), then reactivate
      workspace.openTab('ctx-test', 'tab-other')
      await flushPromises()
      workspace.focusTab('ctx-test', 'tab-sv')
      await flushPromises()

      expect(setScrollPosition).toHaveBeenCalledWith(123)
      wrapper.unmount()
    })
  })

  // -------------------------------------------------------------------------
  // Open in terminal relay (T-014)
  // -------------------------------------------------------------------------

  describe('open in terminal', () => {
    beforeEach(() => {
      useWorkspace()._reset()
    })

    afterEach(() => {
      useWorkspace()._reset()
    })

    it('relays SessionBar open-in-terminal upward with the session meta', async () => {
      const meta = makeSession({ id: 'sess-term' })
      useWorkspace().openTab('ctx-test', 'tab-sv', { sessionId: meta.id, sessionMeta: meta })

      const wrapper = mountSessionView(ctrl)
      await flushPromises()

      const sessionBar = wrapper.findComponent('.session-bar-stub')
      sessionBar.vm.$emit('open-in-terminal')
      await nextTick()

      const emitted = wrapper.emitted('open-in-terminal')
      expect(emitted).toBeDefined()
      expect(emitted![0][0]).toMatchObject({ id: 'sess-term' })
      wrapper.unmount()
    })

    it('does not relay when the tab carries no session meta', async () => {
      useWorkspace().openTab('ctx-test', 'tab-sv')

      const wrapper = mountSessionView(ctrl)
      await flushPromises()

      const sessionBar = wrapper.findComponent('.session-bar-stub')
      sessionBar.vm.$emit('open-in-terminal')
      await nextTick()

      expect(wrapper.emitted('open-in-terminal')).toBeUndefined()
      wrapper.unmount()
    })

    it('renders the real SessionBar button while previewing and emits on click', async () => {
      const meta = makeSession({ id: 'sess-btn' })
      useWorkspace().openTab('ctx-test', 'tab-sv', { sessionId: meta.id, sessionMeta: meta })

      const wrapper = mountSessionView(ctrl, {
        SessionBar: false,
        TodoPopover: true,
        TodoChip: true,
      })
      await flushPromises()

      const button = wrapper.find('button[aria-label="Open in terminal"]')
      expect(button.exists()).toBe(true)
      await button.trigger('click')

      const emitted = wrapper.emitted('open-in-terminal')
      expect(emitted).toBeDefined()
      expect(emitted![0][0]).toMatchObject({ id: 'sess-btn' })
      wrapper.unmount()
    })

    it('hides the SessionBar button when no session is previewed', async () => {
      useWorkspace().openTab('ctx-test', 'tab-sv')

      const wrapper = mountSessionView(ctrl, {
        SessionBar: false,
        TodoPopover: true,
        TodoChip: true,
      })
      await flushPromises()

      expect(wrapper.find('button[aria-label="Open in terminal"]').exists()).toBe(false)
      wrapper.unmount()
    })
  })

  // -------------------------------------------------------------------------
  // Session overview card (session-restore-preview)
  // -------------------------------------------------------------------------

  describe('session overview card', () => {
    beforeEach(() => {
      useWorkspace()._reset()
    })

    afterEach(() => {
      useWorkspace()._reset()
    })

    it('renders the card above the transcript when the tab has session meta', async () => {
      const meta = makeSession({ id: 'sess-card' })
      useWorkspace().openTab('ctx-test', 'tab-sv', { sessionId: meta.id, sessionMeta: meta })
      ctrl.messages.value = [
        { id: 'msg-1', role: 'user', blocks: [{ type: 'text', content: 'hi' }], timestamp: null },
      ]

      const wrapper = mountSessionView(ctrl)
      await flushPromises()

      expect(wrapper.findComponent(SessionOverviewCard).exists()).toBe(true)
      // Static header: the card is the first child of the view, above the
      // scrolling content; transcript and SessionBar render unchanged below
      // (R-001.1, R-001.14).
      const root = wrapper.find('.session-view').element
      expect(root.firstElementChild?.classList.contains('session-overview')).toBe(true)
      expect(wrapper.find('.chat-thread-stub').exists()).toBe(true)
      expect(wrapper.find('.session-bar-stub').exists()).toBe(true)
      wrapper.unmount()
    })

    it('does not render the card or a dead resume button when the tab has no session meta', async () => {
      useWorkspace().openTab('ctx-test', 'tab-sv')

      const wrapper = mountSessionView(ctrl)
      await flushPromises()

      // No card and no disabled dead button (R-002.4)
      expect(wrapper.find('.session-overview').exists()).toBe(false)
      expect(wrapper.find('.session-overview__resume').exists()).toBe(false)
      wrapper.unmount()
    })

    it('resolves project path, display-name tooltip, and lens chip from the browser store', async () => {
      const meta = makeSession({
        id: 'sess-reg',
        project_id: 'proj-reg',
        config_dir: '/lens/.claude-work',
      })
      const pinia = createPinia()
      setActivePinia(pinia)
      useBrowserStore().projects = [
        makeProject({
          id: 'proj-reg',
          display_name: 'Claudius',
          display_path: 'C:\\dev\\claudius',
          config_dirs: [
            makeConfigDir({ path: '/home/.claude', is_default: true }),
            makeConfigDir({
              path: '/lens/.claude-work',
              is_default: false,
              project_slug: 'work-acct',
            }),
          ],
        }),
      ]
      useWorkspace().openTab('ctx-test', 'tab-sv', { sessionId: meta.id, sessionMeta: meta })

      const wrapper = mountSessionView(ctrl, {}, pinia)
      await flushPromises()

      // The first row-2 segment is the project path; display name surfaces
      // as its tooltip (R-001.3), the lens chip via resolveLensLabel (R-001.4)
      const pathSegment = wrapper.find('.session-overview__segment')
      expect(pathSegment.text()).toBe('C:\\dev\\claudius')
      expect(pathSegment.attributes('title')).toBe('Claudius')
      expect(wrapper.find('.session-overview__lens').text()).toBe('work-acct')
      wrapper.unmount()
    })

    it('hides the lens chip when the session uses the default config dir', async () => {
      const meta = makeSession({
        id: 'sess-def',
        project_id: 'proj-def',
        config_dir: '/home/.claude',
      })
      const pinia = createPinia()
      setActivePinia(pinia)
      useBrowserStore().projects = [
        makeProject({
          id: 'proj-def',
          config_dirs: [makeConfigDir({ path: '/home/.claude', is_default: true })],
        }),
      ]
      useWorkspace().openTab('ctx-test', 'tab-sv', { sessionId: meta.id, sessionMeta: meta })

      const wrapper = mountSessionView(ctrl, {}, pinia)
      await flushPromises()

      expect(wrapper.find('.session-overview').exists()).toBe(true)
      expect(wrapper.find('.session-overview__lens').exists()).toBe(false)
      wrapper.unmount()
    })

    it('falls back to the raw project_id when the project is unregistered', async () => {
      const meta = makeSession({ id: 'sess-unreg', project_id: 'C:/raw/unregistered' })
      useWorkspace().openTab('ctx-test', 'tab-sv', { sessionId: meta.id, sessionMeta: meta })

      const wrapper = mountSessionView(ctrl)
      await flushPromises()

      const pathSegment = wrapper.find('.session-overview__segment')
      expect(pathSegment.text()).toBe('C:/raw/unregistered')
      expect(pathSegment.attributes('title')).toBe('C:/raw/unregistered')
      expect(wrapper.find('.session-overview__lens').exists()).toBe(false)
      wrapper.unmount()
    })

    it('relays the card resume emit as open-in-terminal with the session meta', async () => {
      const meta = makeSession({ id: 'sess-resume-card' })
      useWorkspace().openTab('ctx-test', 'tab-sv', { sessionId: meta.id, sessionMeta: meta })

      const wrapper = mountSessionView(ctrl)
      await flushPromises()

      await wrapper.find('.session-overview__resume').trigger('click')

      const emitted = wrapper.emitted('open-in-terminal')
      expect(emitted).toBeDefined()
      expect(emitted![0][0]).toMatchObject({ id: 'sess-resume-card' })
      wrapper.unmount()
    })

    it('logs the overview-card surface when the card resume is activated', async () => {
      const meta = makeSession({ id: 'sess-log-card' })
      useWorkspace().openTab('ctx-test', 'tab-sv', { sessionId: meta.id, sessionMeta: meta })

      const wrapper = mountSessionView(ctrl)
      await flushPromises()

      await wrapper.find('.session-overview__resume').trigger('click')

      expect(mockLogEmit).toHaveBeenCalledWith(
        'claudius:log:entry',
        expect.objectContaining({
          level: 'info',
          module: 'components:SessionView',
          fields: expect.objectContaining({
            surface: 'preview:overview-card',
            sessionId: 'sess-log-card',
            projectId: meta.project_id,
            configDir: meta.config_dir,
          }),
        }),
      )
      wrapper.unmount()
    })

    it('logs the session-bar surface when the SessionBar relay fires', async () => {
      const meta = makeSession({ id: 'sess-log-bar' })
      useWorkspace().openTab('ctx-test', 'tab-sv', { sessionId: meta.id, sessionMeta: meta })

      const wrapper = mountSessionView(ctrl)
      await flushPromises()

      const sessionBar = wrapper.findComponent('.session-bar-stub')
      sessionBar.vm.$emit('open-in-terminal')
      await nextTick()

      expect(mockLogEmit).toHaveBeenCalledWith(
        'claudius:log:entry',
        expect.objectContaining({
          level: 'info',
          module: 'components:SessionView',
          fields: expect.objectContaining({
            surface: 'preview:session-bar',
            sessionId: 'sess-log-bar',
          }),
        }),
      )
      wrapper.unmount()
    })

    it('hides the card, logs a warning, and keeps the transcript when the card render throws', async () => {
      // A non-string custom_title makes the card's tooltip computed throw
      // during render, exercising the onErrorCaptured guard (R-004.5).
      const meta = makeSession({
        id: 'sess-err',
        custom_title: 42 as unknown as string,
      })
      useWorkspace().openTab('ctx-test', 'tab-sv', { sessionId: meta.id, sessionMeta: meta })
      ctrl.messages.value = [
        { id: 'msg-1', role: 'user', blocks: [{ type: 'text', content: 'hi' }], timestamp: null },
      ]

      const wrapper = mountSessionView(ctrl)
      await flushPromises()

      expect(wrapper.find('.session-overview').exists()).toBe(false)
      expect(wrapper.find('.session-overview__resume').exists()).toBe(false)
      expect(wrapper.find('.chat-thread-stub').exists()).toBe(true)
      expect(mockLogEmit).toHaveBeenCalledWith(
        'claudius:log:entry',
        expect.objectContaining({
          level: 'warn',
          module: 'components:SessionView',
          fields: expect.objectContaining({ sessionId: 'sess-err' }),
        }),
      )
      wrapper.unmount()
    })
  })

  // -------------------------------------------------------------------------
  // Accessibility
  // -------------------------------------------------------------------------

  describe('accessibility', () => {
    it('root element has role="region"', () => {
      const wrapper = mountSessionView(ctrl)
      expect(wrapper.find('.session-view').attributes('role')).toBe('region')
    })

    it('has aria-label "New session" when no sessionId', () => {
      const wrapper = mountSessionView(ctrl)
      expect(wrapper.find('.session-view').attributes('aria-label')).toBe('New session')
    })

    it('has aria-label with session ID when set', async () => {
      ctrl.sessionId.value = 'sess-123'
      const wrapper = mountSessionView(ctrl)
      await nextTick()
      expect(wrapper.find('.session-view').attributes('aria-label')).toBe('Session: sess-123')
    })
  })
})
