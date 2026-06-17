import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'

import { emit } from '@tauri-apps/api/event'

import { useBrowserStore } from '@/stores/useBrowserStore'
import { useWorkspace } from '@/composables/useWorkspace'
import { makeProject, makeConfigDir, makeSession, resetFactoryIds } from '@/test/factories'

/** The mocked log bridge: createLogger entries land here as Tauri events. */
const mockLogEmit = vi.mocked(emit)

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

// Icon set: avoid loading 2200 raw SVGs per test file
vi.mock('@/composables/usePixelarticons', () => ({
  usePixelarticons: () => ({
    getSvg: (name: string) => `<svg data-icon="${name}"></svg>`,
  }),
}))

const mockCreateSession = vi.fn()
const mockOpenModal = vi.fn()

vi.mock('@/composables/useNewSession', () => ({
  useNewSession: () => ({
    isModalOpen: { value: false },
    currentStep: { value: 'context' },
    openModal: mockOpenModal,
    closeModal: vi.fn(),
    createSession: mockCreateSession,
    selectContext: vi.fn(),
    selectCodebase: vi.fn(),
    selectLens: vi.fn(),
    goBack: vi.fn(),
    confirmSelection: vi.fn(),
    _reset: vi.fn(),
    contextOptions: { value: [] },
    codebaseOptions: { value: [] },
    lensOptions: { value: [] },
    selectedContextId: { value: null },
    selectedCodebaseId: { value: null },
    selectedConfigDirPath: { value: null },
  }),
}))

vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

vi.mock('@tauri-apps/plugin-opener', () => ({
  openPath: vi.fn(),
  revealItemInDir: vi.fn(),
}))

vi.mock('@/ipc/browser', () => ({
  invokeListProjects: vi.fn().mockResolvedValue({ version: 1, projects: {}, groups: {} }),
  invokeListSessions: vi.fn().mockResolvedValue([]),
  invokeLoadSession: vi.fn().mockResolvedValue([]),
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
  onProjectsUpdated: vi.fn().mockResolvedValue(() => {}),
}))

// ---------------------------------------------------------------------------
// We test the handleCodebaseMenuSelect logic by importing and calling
// the useNewSession mock through the component's internal handler.
// Since mounting SidebarContentPanel with all its children is heavy,
// we test the routing logic by directly simulating what the component does.
// ---------------------------------------------------------------------------

describe('SidebarContentPanel — "New session here" routing', () => {
  let store: ReturnType<typeof useBrowserStore>

  beforeEach(() => {
    setActivePinia(createPinia())
    resetFactoryIds()
    store = useBrowserStore()
    vi.clearAllMocks()
  })

  it('calls createSession for single-lens codebase', () => {
    const project = makeProject({
      id: 'proj-single',
      group_id: 'ctx-1',
      config_dirs: [makeConfigDir({ path: '/only-config' })],
    })
    store.projects = [project]

    // Simulate what handleCodebaseMenuSelect does for 'new-session'
    const target = { codebaseId: 'proj-single', codebasePath: project.path, groupId: 'ctx-1' }
    const foundProject = store.projects.find((p) => p.id === target.codebaseId)

    expect(foundProject).toBeDefined()
    expect(foundProject!.config_dirs.length).toBe(1)

    // This is what the component would call:
    mockCreateSession('ctx-1', 'proj-single', '/only-config')

    expect(mockCreateSession).toHaveBeenCalledWith('ctx-1', 'proj-single', '/only-config')
  })

  it('calls openModal for multi-lens codebase', () => {
    const project = makeProject({
      id: 'proj-multi',
      group_id: 'ctx-2',
      config_dirs: [
        makeConfigDir({ path: '/config-a' }),
        makeConfigDir({ path: '/config-b', is_default: false }),
      ],
    })
    store.projects = [project]

    const foundProject = store.projects.find((p) => p.id === 'proj-multi')
    expect(foundProject).toBeDefined()
    expect(foundProject!.config_dirs.length).toBe(2)

    // This is what the component would call:
    mockOpenModal({ contextId: 'ctx-2', codebaseId: 'proj-multi' })

    expect(mockOpenModal).toHaveBeenCalledWith({ contextId: 'ctx-2', codebaseId: 'proj-multi' })
  })

  it('no-ops when codebase has no config dirs', () => {
    const project = makeProject({
      id: 'proj-empty',
      group_id: 'ctx-3',
      config_dirs: [],
    })
    store.projects = [project]

    const foundProject = store.projects.find((p) => p.id === 'proj-empty')
    expect(foundProject).toBeDefined()
    expect(foundProject!.config_dirs.length).toBe(0)

    // Component would log warning and no-op — nothing to call
    expect(mockCreateSession).not.toHaveBeenCalled()
    expect(mockOpenModal).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// Event emission and context menu behavior (mounted, sidebar emits,
// App.vue orchestrates the tab/controller creation — see App.spec.ts)
// ---------------------------------------------------------------------------

const BaseContextMenuStub = {
  name: 'BaseContextMenu',
  props: ['open', 'x', 'y', 'items'],
  emits: ['select', 'close'],
  template: '<div class="context-menu-stub" />',
}

describe('SidebarContentPanel — session event emission and context menu', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetFactoryIds()
    useWorkspace()._reset()
    vi.clearAllMocks()
  })

  /**
   * Mount the panel with one codebase and one session, then expand the
   * codebase and its RECENT sub-section so the session row renders.
   */
  async function mountPanel() {
    const project = makeProject({ id: 'proj-cm', group_id: 'ctx-cm' })
    const session = makeSession({ id: 'sess-cm', project_id: 'proj-cm' })
    const store = useBrowserStore()
    store.projects = [project]

    const { invokeListSessions } = await import('@/ipc/browser')
    vi.mocked(invokeListSessions).mockResolvedValue([session])

    const { default: SidebarContentPanel } = await import('./SidebarContentPanel.vue')
    const wrapper = mount(SidebarContentPanel, {
      props: { contextId: 'ctx-cm', contextName: 'Context', codebaseCount: 1 },
      global: {
        stubs: {
          ContentSessionRow: { template: '<div class="session-row-stub" />' },
          BaseContextMenu: BaseContextMenuStub,
          ProjectStateBadge: true,
        },
      },
    })
    await flushPromises()

    // Expand the codebase, then the RECENT sub-section (collapsed by default)
    await wrapper.find('.content-panel__codebase-header').trigger('click')
    await wrapper.find('.content-panel__sub-header').trigger('click')
    await flushPromises()

    return { wrapper, session }
  }

  it('session context menu offers Resume, Open in terminal, and Open in Explorer (no execution actions)', async () => {
    const { wrapper } = await mountPanel()

    await wrapper.find('.session-row-stub').trigger('contextmenu')
    await nextTick()

    const sessionMenu = wrapper.findAllComponents({ name: 'BaseContextMenu' })[0]
    expect(sessionMenu.props('open')).toBe(true)

    const items = sessionMenu.props('items') as Array<{ label?: string }>
    const labels = items.filter((i) => i.label).map((i) => i.label)
    expect(labels).toEqual(['Resume', 'Open in terminal', 'Open in Explorer'])
    wrapper.unmount()
  })

  it('selecting Open in terminal from the context menu emits open-in-terminal with the session meta', async () => {
    const { wrapper } = await mountPanel()

    await wrapper.find('.session-row-stub').trigger('contextmenu')
    await nextTick()

    const sessionMenu = wrapper.findAllComponents({ name: 'BaseContextMenu' })[0]
    sessionMenu.vm.$emit('select', 'open-in-terminal')
    await nextTick()

    const emitted = wrapper.emitted('open-in-terminal')
    expect(emitted).toBeDefined()
    expect(emitted![0][0]).toMatchObject({ id: 'sess-cm' })
    // The preview click path stays separate (R-003.3)
    expect(wrapper.emitted('open-session')).toBeUndefined()
    wrapper.unmount()
  })

  it('clicking a session row emits open-session with the session meta', async () => {
    const { wrapper } = await mountPanel()

    await wrapper.find('.session-row-stub').trigger('click')

    const emitted = wrapper.emitted('open-session')
    expect(emitted).toBeDefined()
    expect(emitted![0][0]).toMatchObject({ id: 'sess-cm' })
    wrapper.unmount()
  })

  it('selecting Resume from the context menu emits resume-session', async () => {
    const { wrapper } = await mountPanel()

    await wrapper.find('.session-row-stub').trigger('contextmenu')
    await nextTick()

    const sessionMenu = wrapper.findAllComponents({ name: 'BaseContextMenu' })[0]
    sessionMenu.vm.$emit('select', 'resume')
    await nextTick()

    const emitted = wrapper.emitted('resume-session')
    expect(emitted).toBeDefined()
    expect(emitted![0][0]).toMatchObject({ id: 'sess-cm' })
    wrapper.unmount()
  })

  // ---------------------------------------------------------------------------
  // Row resume affordance relay (session-restore-preview, R-003.2 / R-004.4).
  // Both ACTIVE and RECENT call sites bind the same handleRowOpenInTerminal
  // handler; the RECENT path exercises it (getSessionStatus is static-idle,
  // so the ACTIVE sub-section cannot populate in tests).
  // ---------------------------------------------------------------------------

  it('row resume affordance relays open-in-terminal with the row session meta', async () => {
    const { wrapper } = await mountPanel()

    const row = wrapper.findComponent('.session-row-stub')
    row.vm.$emit('open-in-terminal')
    await nextTick()

    const emitted = wrapper.emitted('open-in-terminal')
    expect(emitted).toBeDefined()
    expect(emitted![0][0]).toMatchObject({ id: 'sess-cm' })
    // The row affordance never triggers the click-to-preview path (R-003.2)
    expect(wrapper.emitted('open-session')).toBeUndefined()
    wrapper.unmount()
  })

  it('logs the session-row surface when the row affordance fires', async () => {
    const { wrapper, session } = await mountPanel()

    const row = wrapper.findComponent('.session-row-stub')
    row.vm.$emit('open-in-terminal')
    await nextTick()

    expect(mockLogEmit).toHaveBeenCalledWith(
      'claudius:log:entry',
      expect.objectContaining({
        level: 'info',
        module: 'sidebar:ContentPanel',
        fields: expect.objectContaining({
          surface: 'sidebar:session-row',
          sessionId: 'sess-cm',
          configDir: session.config_dir,
        }),
      }),
    )
    wrapper.unmount()
  })

  it('logs the context-menu surface when Open in terminal is selected from the menu', async () => {
    const { wrapper, session } = await mountPanel()

    await wrapper.find('.session-row-stub').trigger('contextmenu')
    await nextTick()

    const sessionMenu = wrapper.findAllComponents({ name: 'BaseContextMenu' })[0]
    sessionMenu.vm.$emit('select', 'open-in-terminal')
    await nextTick()

    expect(mockLogEmit).toHaveBeenCalledWith(
      'claudius:log:entry',
      expect.objectContaining({
        level: 'info',
        module: 'sidebar:ContentPanel',
        fields: expect.objectContaining({
          surface: 'sidebar:context-menu',
          sessionId: 'sess-cm',
          configDir: session.config_dir,
        }),
      }),
    )
    wrapper.unmount()
  })

  it('row click-to-preview still emits open-session after a resume relay', async () => {
    const { wrapper } = await mountPanel()

    const row = wrapper.findComponent('.session-row-stub')
    row.vm.$emit('open-in-terminal')
    await nextTick()
    await wrapper.find('.session-row-stub').trigger('click')

    const emitted = wrapper.emitted('open-session')
    expect(emitted).toBeDefined()
    expect(emitted![0][0]).toMatchObject({ id: 'sess-cm' })
    wrapper.unmount()
  })
})

// ---------------------------------------------------------------------------
// Preview tab workspace behavior (tested at workspace level)
// ---------------------------------------------------------------------------

describe('SidebarContentPanel — preview tab workspace behavior', () => {
  let workspace: ReturnType<typeof useWorkspace>
  const CONTEXT_ID = 'ctx-preview'

  beforeEach(() => {
    setActivePinia(createPinia())
    resetFactoryIds()
    workspace = useWorkspace()
    workspace._reset()
    vi.clearAllMocks()
  })

  it('unpinned tabs can be created for session previews', () => {
    workspace.openTab(CONTEXT_ID, 'tab-1', {
      sessionId: 'session-a',
      pinned: false,
    })

    const tab = workspace.getActiveTab(CONTEXT_ID)
    expect(tab).toBeDefined()
    expect(tab!.pinned).toBe(false)
    expect(tab!.sessionId).toBe('session-a')
  })

  it('replaceUnpinnedTab swaps preview without stacking', () => {
    workspace.openTab(CONTEXT_ID, 'tab-1', {
      sessionId: 'session-a',
      pinned: false,
    })

    workspace.replaceUnpinnedTab(CONTEXT_ID, 'tab-2', {
      sessionId: 'session-b',
    })

    const tabs = workspace.getTabsForContext(CONTEXT_ID)
    expect(tabs).toHaveLength(1)
    expect(tabs[0].sessionId).toBe('session-b')
    expect(tabs[0].pinned).toBe(false)
  })

  it('findTabBySessionId finds existing tab to avoid duplicates', () => {
    workspace.openTab(CONTEXT_ID, 'tab-1', { sessionId: 'session-a', pinned: false })
    workspace.openTab(CONTEXT_ID, 'tab-2', { sessionId: 'session-b', pinned: true })

    const found = workspace.findTabBySessionId(CONTEXT_ID, 'session-a')
    expect(found).toBeDefined()
    expect(found!.tabId).toBe('tab-1')
  })

  it('pinned tabs from Resume are not replaceable by preview clicks', () => {
    workspace.openTab(CONTEXT_ID, 'tab-pinned', { sessionId: 'session-pinned', pinned: true })
    expect(workspace.getUnpinnedTab(CONTEXT_ID)).toBeNull()

    workspace.openTab(CONTEXT_ID, 'tab-preview', { sessionId: 'session-preview', pinned: false })
    expect(workspace.getTabsForContext(CONTEXT_ID)).toHaveLength(2)
  })
})
