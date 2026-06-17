import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

// ---------------------------------------------------------------------------
// Mocks — must be defined before imports
// ---------------------------------------------------------------------------

const mockOpenModal = vi.fn()
const mockIsModalOpen = { value: false }
// Must be a real Vue ref so App.vue's watcher can detect changes
const mockPendingSession = ref<import('@/composables/useNewSession').PendingSession | null>(null)
const mockConsumePending = vi.fn(() => {
  mockPendingSession.value = null
})

vi.mock('@/composables/useNewSession', () => ({
  useNewSession: () => ({
    isModalOpen: mockIsModalOpen,
    currentStep: { value: 'context' },
    openModal: mockOpenModal,
    closeModal: vi.fn(),
    createSession: vi.fn(),
    pendingSession: mockPendingSession,
    consumePending: mockConsumePending,
    _reset: vi.fn(),
  }),
}))

// Mock all heavy dependencies to isolate the integration test
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onFocusChanged: vi.fn().mockResolvedValue(() => {}),
  }),
}))

vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

vi.mock('@/ipc/browser', () => ({
  invokeListProjects: vi.fn().mockResolvedValue({ version: 1, projects: {}, groups: {} }),
  invokeListSessions: vi.fn().mockResolvedValue([]),
  invokeLoadSession: vi.fn().mockResolvedValue([]),
  invokeLoadSessionPage: vi
    .fn()
    .mockResolvedValue({ messages: [], total_count: 0, offset: 0, has_more: false }),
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
  invokeUpdateGroupAppearance: vi.fn(),
  invokeListStaleProjects: vi.fn().mockResolvedValue([]),
  onProjectsUpdated: vi.fn().mockResolvedValue(() => {}),
}))

vi.mock('@/ipc/settings', () => ({
  invokeGetSetting: vi.fn().mockResolvedValue(null),
  invokeSaveSetting: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/composables/useLoadingScreen', () => ({
  useLoadingScreen: () => ({
    isLoading: { value: false },
    currentActivity: { value: '' },
  }),
}))

vi.mock('@/composables/useCommandPalette', () => {
  const isOpen = { value: false }
  return {
    useCommandPalette: () => ({
      isOpen,
      open: vi.fn(() => {
        isOpen.value = true
      }),
      close: vi.fn(() => {
        isOpen.value = false
      }),
      toggle: vi.fn(),
    }),
  }
})

import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import App from './App.vue'
import {
  _resetForTesting,
  decrementContextFlag,
  getCommands,
  incrementContextFlag,
  useWorkspace,
  useSessionControllers,
} from '@/composables'
import { invokeLoadSessionPage } from '@/ipc/browser'
import { useBrowserStore } from '@/stores/useBrowserStore'
import { useTerminalStore } from '@/stores/useTerminalStore'
import type { SessionMeta } from '@/types/browser'

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('App.vue — integration', () => {
  const stubs = {
    Teleport: true,
    TheSidebar: true,
    TheHeader: true,
    SessionView: true,
    LoadingScreen: true,
    CommandPalette: true,
    WorkspaceTabBar: true,
    TerminalGrid: true,
    NewSessionModal: true,
    ShortcutCheatSheet: true,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockIsModalOpen.value = false
    mockPendingSession.value = null
    _resetForTesting()
    useWorkspace()._reset()
    useSessionControllers()._resetForTesting()
  })

  afterEach(() => {
    _resetForTesting()
    useWorkspace()._reset()
    useSessionControllers()._resetForTesting()
  })

  describe('Ctrl+N', () => {
    it('calls openModal when Ctrl+N is pressed', async () => {
      const wrapper = mount(App, {
        attachTo: document.body,
        global: {
          plugins: [createPinia()],
          stubs,
        },
      })

      await flushPromises()

      const event = new KeyboardEvent('keydown', {
        key: 'n',
        code: 'KeyN',
        ctrlKey: true,
        bubbles: true,
      })
      document.dispatchEvent(event)

      expect(mockOpenModal).toHaveBeenCalled()
      wrapper.unmount()
    })

    it('suppresses Ctrl+N when modal is already open', async () => {
      const wrapper = mount(App, {
        attachTo: document.body,
        global: {
          plugins: [createPinia()],
          stubs,
        },
      })

      await flushPromises()

      // Simulate a modal being open by setting the context flag directly
      // (BaseModal is stubbed so its useContextFlag('modalOpen', ...) never runs)
      incrementContextFlag('modalOpen')

      const event = new KeyboardEvent('keydown', {
        key: 'n',
        code: 'KeyN',
        ctrlKey: true,
        bubbles: true,
      })
      document.dispatchEvent(event)

      expect(mockOpenModal).not.toHaveBeenCalled()
      wrapper.unmount()
    })
  })

  describe('terminal focus suppression (T-023, R-005.2)', () => {
    /** App commands whose registrations must yield to a focused terminal. */
    const SUPPRESSED_IDS = [
      'session.new',
      'tab.close',
      'app.preventClose',
      'tab.next',
      'tab.previous',
      'tab.reopenClosed',
      ...Array.from({ length: 9 }, (_, i) => `tab.goTo${i + 1}`),
      'app.commandPalette',
      'app.toggleSidebar',
    ]

    it('registers every conflicting command with a !terminalFocus when-condition', async () => {
      const wrapper = mount(App, {
        attachTo: document.body,
        global: { plugins: [createPinia()], stubs },
      })
      await flushPromises()

      const commands = getCommands()
      for (const id of SUPPRESSED_IDS) {
        const command = commands.get(id)
        expect(command, id).toBeDefined()
        expect(command?.when, id).toContain('!terminalFocus')
      }
      // Printable-key and modal-only commands are not gated on terminal focus.
      expect(commands.get('app.showShortcuts')?.when).not.toContain('!terminalFocus')
      expect(commands.get('project.cleanupStale')?.when).not.toContain('!terminalFocus')

      wrapper.unmount()
    })

    it('Ctrl+N falls through to the terminal while a pane is focused and resumes on blur', async () => {
      const wrapper = mount(App, {
        attachTo: document.body,
        global: { plugins: [createPinia()], stubs },
      })
      await flushPromises()

      incrementContextFlag('terminalFocus')
      const suppressed = new KeyboardEvent('keydown', {
        key: 'n',
        code: 'KeyN',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
      document.dispatchEvent(suppressed)

      // No dispatch and no preventDefault: the combo reaches xterm and the PTY.
      expect(mockOpenModal).not.toHaveBeenCalled()
      expect(suppressed.defaultPrevented).toBe(false)

      decrementContextFlag('terminalFocus')
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'n',
          code: 'KeyN',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      )
      expect(mockOpenModal).toHaveBeenCalledTimes(1)

      wrapper.unmount()
    })
  })

  describe('workspace view (T-012)', () => {
    it('renders the terminal grid (and no SessionView) when no tabs are open', async () => {
      const wrapper = mount(App, {
        attachTo: document.body,
        global: {
          plugins: [createPinia()],
          stubs,
        },
      })

      await flushPromises()

      // No tabs open: terminal view is the default workspace surface
      expect(wrapper.findComponent({ name: 'TerminalGrid' }).exists()).toBe(true)
      expect(wrapper.findComponent({ name: 'SessionView' }).exists()).toBe(false)
      // The legacy empty state is gone (the grid owns its own empty state)
      expect(wrapper.findComponent({ name: 'WorkspaceEmptyState' }).exists()).toBe(false)
      wrapper.unmount()
    })

    it('keeps the grid mounted (v-show) while toggling to the preview view and back', async () => {
      const wrapper = mount(App, {
        attachTo: document.body,
        global: {
          plugins: [createPinia()],
          stubs,
        },
      })
      await flushPromises()

      const vm = wrapper.vm as any
      expect(vm.workspaceView).toBe('terminal')

      // Open a preview tab: selecting it switches to the preview view
      const workspace = useWorkspace()
      const contextId = vm.activeContextId as string
      workspace.openTab(contextId, 'tab-view-toggle')
      vm.handleTabSelect('tab-view-toggle')
      await flushPromises()

      expect(vm.workspaceView).toBe('preview')
      // Grid stays mounted regardless of the active view (v-show, never v-if)
      expect(wrapper.findComponent({ name: 'TerminalGrid' }).exists()).toBe(true)

      // The tab bar's select-terminal emit switches back
      const tabBar = wrapper.findComponent({ name: 'WorkspaceTabBar' })
      tabBar.vm.$emit('select-terminal')
      await flushPromises()
      expect(vm.workspaceView).toBe('terminal')

      // Closing the last preview tab falls back to the terminal view
      vm.handleTabSelect('tab-view-toggle')
      await flushPromises()
      expect(vm.workspaceView).toBe('preview')
      vm.handleTabClose('tab-view-toggle')
      await flushPromises()
      expect(vm.workspaceView).toBe('terminal')

      wrapper.unmount()
    })
  })

  describe('pending session watcher (spawn picker, T-013)', () => {
    it('appends a terminal pane leaf and shows the terminal view when pendingSession is set', async () => {
      const pinia = createPinia()
      const wrapper = mount(App, {
        attachTo: document.body,
        global: {
          plugins: [pinia],
          stubs,
        },
      })
      await flushPromises()

      const vm = wrapper.vm as any

      // Start from the preview view so the switch is observable
      const workspace = useWorkspace()
      workspace.openTab(vm.activeContextId as string, 'tab-existing')
      vm.handleTabSelect('tab-existing')
      await flushPromises()
      expect(vm.workspaceView).toBe('preview')

      // Set a pending session as if the spawn picker just confirmed
      mockPendingSession.value = {
        contextId: 'group-1',
        codebaseId: 'project-1',
        configDirPath: '/home/user/.claude',
        workingDirectory: '/home/user/projects/foo',
      }

      // Flush the watcher
      await flushPromises()

      // Pending session should have been consumed
      expect(mockConsumePending).toHaveBeenCalled()
      expect(mockPendingSession.value).toBeNull()

      // A pane leaf should exist in the terminal store with the picked binding
      const terminalStore = useTerminalStore(pinia)
      expect(terminalStore.paneCount).toBe(1)
      const leafId = terminalStore.leafIdsInOrder[0]
      const record = terminalStore.panes.get(leafId)
      expect(record).toBeDefined()
      expect(record!.binding).toEqual({
        projectPath: '/home/user/projects/foo',
        configDir: '/home/user/.claude',
        resumeSessionId: null,
        model: null,
      })
      expect(record!.status).toBe('spawning')

      // The workspace switched to the terminal view
      expect(vm.workspaceView).toBe('terminal')

      // No preview tab was opened for the picker confirmation (only the
      // pre-existing one remains) and no SessionController was created
      expect(workspace.getTabsForContext(vm.activeContextId as string)).toHaveLength(1)
      expect(workspace.getTabsForContext('group-1')).toHaveLength(0)
      const registry = useSessionControllers()
      expect(registry.getController(leafId)).toBeUndefined()

      wrapper.unmount()
    })
  })

  describe('openSessionAsTab', () => {
    const sessionMeta: SessionMeta = {
      id: 'session-abc',
      project_id: 'project-1',
      config_dir: '/home/user/.claude',
      file_path: '/home/user/.claude/projects/foo/sessions/session-abc.jsonl',
      file_size: 1024,
      modified_at: '2026-03-20T10:00:00Z',
      first_timestamp: '2026-03-20T09:00:00Z',
      last_timestamp: '2026-03-20T10:00:00Z',
      last_prompt: 'fix the bug',
      model: 'claude-sonnet-4-20250514',
      git_branch: 'main',
      message_count: 10,
      user_message_count: 5,
      assistant_message_count: 5,
      total_input_tokens: 1000,
      total_output_tokens: 2000,
      total_cost_usd: 0.05,
      slug: null,
      custom_title: null,
      todo_done_count: null,
      todo_total_count: null,
      todo_current_task: null,
    }

    it('creates a tab, controller, and loads preview for a new session', async () => {
      vi.mocked(invokeLoadSessionPage).mockResolvedValue({
        messages: [],
        total_count: 0,
        offset: 0,
        has_more: false,
      })

      const pinia = createPinia()
      const wrapper = mount(App, {
        attachTo: document.body,
        global: {
          plugins: [pinia],
          stubs,
        },
      })
      await flushPromises()

      // Seed the browser store with a project so openSessionAsTab can find it
      const browserStore = useBrowserStore(pinia)
      browserStore.$patch({
        projects: [
          {
            id: 'project-1',
            path: '/home/user/projects/foo',
            display_name: 'Foo',
            group_id: null,
            sort_order: 0,
            tracked: true,
            config_dirs: [
              {
                path: '/home/user/.claude',
                project_slug: 'foo',
                is_default: true,
                account_uuid: null,
              },
            ],
            created_at: '2026-01-01',
            updated_at: '2026-01-01',
            hidden: false,
            sort_preference: 'recent',
          },
        ],
      })

      // Call openSessionAsTab via the component instance
      const vm = wrapper.vm as any
      vm.openSessionAsTab(sessionMeta)
      await flushPromises()

      // Tab should exist in the default context (__ungrouped__ since no active override)
      const workspace = useWorkspace()
      // activeContextId falls back to first sorted group or __ungrouped__
      const contextId = vm.activeContextId as string
      const tabs = workspace.getTabsForContext(contextId)
      expect(tabs).toHaveLength(1)
      expect(tabs[0].sessionId).toBe('session-abc')
      expect(tabs[0].sessionMeta).toEqual(sessionMeta)
      expect(tabs[0].pinned).toBe(false)

      // Controller should exist for this tab
      const registry = useSessionControllers()
      const controller = registry.getController(tabs[0].tabId)
      expect(controller).toBeDefined()
      expect(controller!.projectId).toBe('project-1')
      expect(controller!.sessionId.value).toBe('session-abc')

      // loadPreview should have been called (invokeLoadSessionPage is the IPC it delegates to)
      expect(invokeLoadSessionPage).toHaveBeenCalledWith(
        'session-abc',
        sessionMeta.file_path,
        0,
        200,
      )

      wrapper.unmount()
    })

    it('focuses existing tab if session is already open', async () => {
      vi.mocked(invokeLoadSessionPage).mockResolvedValue({
        messages: [],
        total_count: 0,
        offset: 0,
        has_more: false,
      })

      const pinia = createPinia()
      const wrapper = mount(App, {
        attachTo: document.body,
        global: {
          plugins: [pinia],
          stubs,
        },
      })
      await flushPromises()

      const browserStore = useBrowserStore(pinia)
      browserStore.$patch({
        projects: [
          {
            id: 'project-1',
            path: '/home/user/projects/foo',
            display_name: 'Foo',
            group_id: null,
            sort_order: 0,
            tracked: true,
            config_dirs: [
              {
                path: '/home/user/.claude',
                project_slug: 'foo',
                is_default: true,
                account_uuid: null,
              },
            ],
            created_at: '2026-01-01',
            updated_at: '2026-01-01',
            hidden: false,
            sort_preference: 'recent',
          },
        ],
      })

      const vm = wrapper.vm as any

      // Open the session once
      vm.openSessionAsTab(sessionMeta)
      await flushPromises()

      const contextId = vm.activeContextId as string
      const workspace = useWorkspace()
      const tabsBefore = workspace.getTabsForContext(contextId)
      expect(tabsBefore).toHaveLength(1)
      const firstTabId = tabsBefore[0].tabId

      // Open the same session again — should NOT create a new tab
      vm.openSessionAsTab(sessionMeta)
      await flushPromises()

      const tabsAfter = workspace.getTabsForContext(contextId)
      expect(tabsAfter).toHaveLength(1)
      expect(tabsAfter[0].tabId).toBe(firstTabId)

      // invokeLoadSessionPage should only be called once (first open, not the focus)
      expect(invokeLoadSessionPage).toHaveBeenCalledTimes(1)

      wrapper.unmount()
    })
  })

  describe('handleOpenInTerminal (T-014)', () => {
    const sessionMeta: SessionMeta = {
      id: 'session-resume',
      project_id: 'project-1',
      config_dir: '/home/user/.claude-lens',
      file_path: '/home/user/.claude/projects/foo/sessions/session-resume.jsonl',
      file_size: 256,
      modified_at: '2026-06-10T10:00:00Z',
      first_timestamp: '2026-06-10T09:00:00Z',
      last_timestamp: '2026-06-10T10:00:00Z',
      last_prompt: 'resume me',
      model: 'claude-sonnet-4-20250514',
      git_branch: null,
      message_count: 4,
      user_message_count: 2,
      assistant_message_count: 2,
      total_input_tokens: 10,
      total_output_tokens: 20,
      total_cost_usd: null,
      slug: null,
      custom_title: null,
      todo_done_count: null,
      todo_total_count: null,
      todo_current_task: null,
    }

    it('spawns a resume-bound pane with the session project path and config dir', async () => {
      const pinia = createPinia()
      const wrapper = mount(App, {
        attachTo: document.body,
        global: {
          plugins: [pinia],
          stubs,
        },
      })
      await flushPromises()

      const browserStore = useBrowserStore(pinia)
      browserStore.$patch({
        projects: [
          {
            id: 'project-1',
            path: '/home/user/projects/foo',
            display_name: 'Foo',
            group_id: null,
            sort_order: 0,
            tracked: true,
            config_dirs: [
              {
                path: '/home/user/.claude',
                project_slug: 'foo',
                is_default: true,
                account_uuid: null,
              },
            ],
            created_at: '2026-01-01',
            updated_at: '2026-01-01',
            hidden: false,
            sort_preference: 'recent',
          },
        ],
      })

      const vm = wrapper.vm as any
      vm.handleOpenInTerminal(sessionMeta)
      await flushPromises()

      // Resume binding: session project path as cwd, session config dir,
      // session id as resume target, reserved model null (R-003.4)
      const terminalStore = useTerminalStore(pinia)
      expect(terminalStore.paneCount).toBe(1)
      const record = terminalStore.panes.get(terminalStore.leafIdsInOrder[0])
      expect(record!.binding).toEqual({
        projectPath: '/home/user/projects/foo',
        configDir: '/home/user/.claude-lens',
        resumeSessionId: 'session-resume',
        model: null,
      })

      // The workspace routes to the terminal view
      expect(vm.workspaceView).toBe('terminal')

      // No preview tab was created (the preview path is untouched, R-003.3)
      const workspace = useWorkspace()
      expect(workspace.getTabsForContext(vm.activeContextId as string)).toHaveLength(0)

      wrapper.unmount()
    })
  })

  describe('handleTabClose', () => {
    it('disposes controller, removes from registry, and removes tab from workspace', async () => {
      vi.mocked(invokeLoadSessionPage).mockResolvedValue({
        messages: [],
        total_count: 0,
        offset: 0,
        has_more: false,
      })

      const pinia = createPinia()
      const wrapper = mount(App, {
        attachTo: document.body,
        global: {
          plugins: [pinia],
          stubs,
        },
      })
      await flushPromises()

      const browserStore = useBrowserStore(pinia)
      browserStore.$patch({
        projects: [
          {
            id: 'project-1',
            path: '/home/user/projects/foo',
            display_name: 'Foo',
            group_id: null,
            sort_order: 0,
            tracked: true,
            config_dirs: [
              {
                path: '/home/user/.claude',
                project_slug: 'foo',
                is_default: true,
                account_uuid: null,
              },
            ],
            created_at: '2026-01-01',
            updated_at: '2026-01-01',
            hidden: false,
            sort_preference: 'recent',
          },
        ],
      })

      const vm = wrapper.vm as any

      // First, open a session to create a tab + controller
      const sessionMeta: SessionMeta = {
        id: 'session-xyz',
        project_id: 'project-1',
        config_dir: '/home/user/.claude',
        file_path: '/home/user/.claude/projects/foo/sessions/session-xyz.jsonl',
        file_size: 512,
        modified_at: '2026-03-20T10:00:00Z',
        first_timestamp: '2026-03-20T09:00:00Z',
        last_timestamp: '2026-03-20T10:00:00Z',
        last_prompt: 'hello',
        model: 'claude-sonnet-4-20250514',
        git_branch: null,
        message_count: 2,
        user_message_count: 1,
        assistant_message_count: 1,
        total_input_tokens: 100,
        total_output_tokens: 200,
        total_cost_usd: null,
        slug: null,
        custom_title: null,
        todo_done_count: null,
        todo_total_count: null,
        todo_current_task: null,
      }

      vm.openSessionAsTab(sessionMeta)
      await flushPromises()

      const contextId = vm.activeContextId as string
      const workspace = useWorkspace()
      const registry = useSessionControllers()

      // Verify setup: tab and controller exist
      const tabs = workspace.getTabsForContext(contextId)
      expect(tabs).toHaveLength(1)
      const tabId = tabs[0].tabId
      const controller = registry.getController(tabId)
      expect(controller).toBeDefined()

      // Spy on dispose before closing
      const disposeSpy = vi.spyOn(controller!, 'dispose')

      // Close the tab
      vm.handleTabClose(tabId)
      await flushPromises()

      // Controller should have been disposed
      expect(disposeSpy).toHaveBeenCalled()

      // Controller should be removed from registry
      expect(registry.getController(tabId)).toBeUndefined()

      // Tab should be removed from workspace
      const tabsAfterClose = workspace.getTabsForContext(contextId)
      expect(tabsAfterClose).toHaveLength(0)

      wrapper.unmount()
    })
  })
})
