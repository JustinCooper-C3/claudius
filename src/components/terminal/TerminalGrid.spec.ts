import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { Splitpanes } from 'splitpanes'

// Mock Tauri event API (used by the logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Boundary mock: all PTY traffic (the lifecycle suite runs against this)
vi.mock('@/ipc/pty', () => ({
  ptySpawn: vi.fn(),
  ptyWrite: vi.fn(),
  ptyResize: vi.fn(),
  ptyKill: vi.fn(),
  ptyPause: vi.fn(),
  ptyResume: vi.fn(),
  onPtyExit: vi.fn(),
}))

// Boundary mock: xterm Terminal -> MockTerminal (jsdom has no canvas)
const xtermState = vi.hoisted(() => ({
  instances: [] as unknown[],
}))

vi.mock('@xterm/xterm', async () => {
  const { createMockTerminal } = await import('@/test/factories')
  // Plain function: `new Terminal(...)` adopts the returned mock object.
  function Terminal(options: Record<string, unknown> = {}) {
    const term = createMockTerminal()
    term.options = { ...options }
    xtermState.instances.push(term)
    return term
  }
  return { Terminal }
})

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit(): void {}
  },
}))

vi.mock('@xterm/addon-webgl', () => ({
  WebglAddon: class {
    onContextLoss() {
      return { dispose: () => {} }
    }
    dispose() {}
  },
}))

vi.mock('@/core/theme/use-theme', async () => {
  const { ref } = await import('vue')
  const { makeTheme } = await import('@/core/theme/test-helpers')
  const currentTheme = ref(makeTheme())
  return { useTheme: () => ({ currentTheme }) }
})

// Icon set: avoid loading 2200 raw SVGs per test file
vi.mock('@/composables/usePixelarticons', () => ({
  usePixelarticons: () => ({
    getSvg: (name: string) => `<svg data-icon="${name}"></svg>`,
  }),
}))

// Store persistence and browser registry boundaries
vi.mock('@/ipc/settings', () => ({
  invokeGetSetting: vi.fn().mockResolvedValue(null),
  invokeSaveSetting: vi.fn().mockResolvedValue(undefined),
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
  invokeArchiveProject: vi.fn(),
  invokeRestoreProject: vi.fn(),
  invokeDeleteProject: vi.fn(),
  invokeRelocateProject: vi.fn(),
  invokeListStaleProjects: vi.fn().mockResolvedValue([]),
  onProjectsUpdated: vi.fn().mockResolvedValue(() => {}),
}))

import TerminalGrid from './TerminalGrid.vue'
import TerminalPane from './TerminalPane.vue'
import { useTerminalControllers, useTerminalRenderer } from '@/composables'
import {
  getCommands,
  incrementContextFlag,
  initCommandSystem,
  _resetForTesting,
} from '@/composables/useCommandRegistry'
import { onPtyExit, ptyKill, ptyResize, ptySpawn, ptyWrite } from '@/ipc/pty'
import { useBrowserStore } from '@/stores/useBrowserStore'
import { useTerminalStore } from '@/stores/useTerminalStore'
import {
  makeExitInfo,
  makeLayoutTree,
  makePaneBinding,
  makeProject,
  stubResizeObserver,
} from '@/test/factories'

import type { VueWrapper } from '@vue/test-utils'
import type { ExitInfo } from '@/types/generated'
import type { MockTerminal, ResizeObserverStub } from '@/test/factories'
import type { PaneStatus, SplitNode } from '@/types/terminal'

const mockSpawn = vi.mocked(ptySpawn)
const mockWrite = vi.mocked(ptyWrite)
const mockResize = vi.mocked(ptyResize)
const mockKill = vi.mocked(ptyKill)
const mockOnPtyExit = vi.mocked(onPtyExit)

const TERMINAL_COMMAND_IDS = [
  'terminal.newPane',
  'terminal.splitRight',
  'terminal.splitDown',
  'terminal.closePane',
  'terminal.focusNext',
  'terminal.focusPrevious',
]

describe('TerminalGrid', () => {
  let store: ReturnType<typeof useTerminalStore>
  let registry: ReturnType<typeof useTerminalControllers>
  let observerStub: ResizeObserverStub
  let wrappers: VueWrapper[]
  let exitHandler: ((info: ExitInfo) => void) | null

  function mountGrid(): VueWrapper {
    const wrapper = mount(TerminalGrid)
    wrappers.push(wrapper)
    return wrapper
  }

  /** Seeds the store with a factory tree, applying a status to every record. */
  function seedTree(shape: Parameters<typeof makeLayoutTree>[0], status: PaneStatus = 'running') {
    const { root, panes } = makeLayoutTree(shape)
    for (const record of panes.values()) {
      record.status = status
      if (status !== 'running') record.paneId = null
    }
    store.root = root
    store.panes = panes
    store.focusedLeafId = store.leafIdsInOrder[0] ?? null
  }

  function paneFor(wrapper: VueWrapper, leafId: string) {
    const pane = wrapper.findAllComponents(TerminalPane).find((p) => p.props('leafId') === leafId)
    if (pane === undefined) throw new Error(`no TerminalPane rendered for ${leafId}`)
    return pane
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    store = useTerminalStore()
    registry = useTerminalControllers()
    registry._resetForTesting()
    useTerminalRenderer()._resetForTesting()
    _resetForTesting()
    observerStub = stubResizeObserver()
    xtermState.instances.length = 0
    wrappers = []
    vi.clearAllMocks()
    mockSpawn.mockResolvedValue('pane-default')
    mockWrite.mockResolvedValue(undefined)
    mockResize.mockResolvedValue(undefined)
    mockKill.mockResolvedValue(undefined)
    exitHandler = null
    mockOnPtyExit.mockImplementation(async (handler) => {
      exitHandler = handler
      return () => {}
    })
  })

  afterEach(() => {
    for (const wrapper of wrappers) wrapper.unmount()
    registry._resetForTesting()
    observerStub.restore()
  })

  // -- Split tree rendering (R-002.1, R-002.8) ---------------------------------

  it('renders nested split trees from store state through TerminalSplitNode (R-002.1)', () => {
    seedTree(['row', 'a', ['column', 'b', 'c']])
    const wrapper = mountGrid()

    const panes = wrapper.findAllComponents(TerminalPane)
    expect(panes.map((p) => p.props('leafId'))).toEqual(['a', 'b', 'c'])

    // Outer row split renders side-by-side; the nested column split is
    // horizontal (Splitpanes' horizontal prop maps direction 'column').
    const splitpanes = wrapper.findAllComponents(Splitpanes)
    expect(splitpanes).toHaveLength(2)
    expect(splitpanes[0].props('horizontal')).toBe(false)
    expect(splitpanes[1].props('horizontal')).toBe(true)
  })

  it('feeds splitter resized events into store.setSizes (R-002.8)', async () => {
    seedTree(['row', 'a', 'b'])
    const wrapper = mountGrid()

    const splitpanes = wrapper.findAllComponents(Splitpanes)[0]
    splitpanes.vm.$emit('resized', { panes: [{ size: 30 }, { size: 70 }] })
    await nextTick()

    expect((store.root as SplitNode).sizes).toEqual([30, 70])
  })

  // -- Empty state (R-002.6) ----------------------------------------------------

  it('shows the empty state with a shortcut-labelled new-pane affordance at zero leaves (R-002.6)', async () => {
    const wrapper = mountGrid()

    const empty = wrapper.find('.terminal-grid__empty')
    expect(empty.exists()).toBe(true)
    expect(empty.text()).toContain('No terminals')
    expect(empty.find('kbd').text()).not.toBe('')

    await empty.find('button').trigger('click')
    expect(wrapper.emitted('new-pane')).toEqual([[]])
  })

  it('terminal.newPane pre-selects the focused pane project via the browser store', async () => {
    seedTree(['row', 'a'])
    const record = store.panes.get('a')
    if (record !== undefined) record.binding.projectPath = 'C:\\Dev\\Proj'
    const browserStore = useBrowserStore()
    browserStore.projects = [makeProject({ id: 'proj-1', path: 'c:/dev/proj/', group_id: 'grp-9' })]
    const wrapper = mountGrid()

    getCommands().get('terminal.newPane')?.handler(new KeyboardEvent('keydown'))
    expect(wrapper.emitted('new-pane')).toEqual([[{ contextId: 'grp-9', codebaseId: 'proj-1' }]])

    // No focused pane: plain picker, no preselect payload.
    store.focusedLeafId = null
    getCommands().get('terminal.newPane')?.handler(new KeyboardEvent('keydown'))
    expect(wrapper.emitted('new-pane')?.[1]).toEqual([])
  })

  // -- Soft warning (R-002.7) -----------------------------------------------------

  it('shows the dismissible soft warning banner above 12 panes (R-002.7)', async () => {
    seedTree(['row', ...Array.from({ length: 13 }, (_, i) => `leaf-${i + 1}`)] as Parameters<
      typeof makeLayoutTree
    >[0])
    const wrapper = mountGrid()

    const banner = wrapper.find('.terminal-grid__warning')
    expect(banner.exists()).toBe(true)
    expect(banner.text()).toContain('13 panes open, rendering may degrade beyond 12')
    expect(banner.attributes('aria-live')).toBe('polite')
    expect(banner.attributes('role')).toBe('status')

    await banner.find('button').trigger('click')
    expect(wrapper.find('.terminal-grid__warning').exists()).toBe(false)
  })

  // -- Start-all bar (R-006.2) -----------------------------------------------------

  it('start-all bar spawns restored placeholders in canonical order then disappears (R-006.2)', async () => {
    seedTree(['row', 'a', 'b'], 'placeholder')
    const recordA = store.panes.get('a')
    const recordB = store.panes.get('b')
    if (recordA !== undefined) recordA.binding.projectPath = 'C:/dev/alpha'
    if (recordB !== undefined) recordB.binding.projectPath = 'C:/dev/beta'
    const wrapper = mountGrid()

    const bar = wrapper.find('.terminal-grid__start-all')
    expect(bar.exists()).toBe(true)

    await bar.find('button').trigger('click')
    await flushPromises()

    expect(mockSpawn).toHaveBeenCalledTimes(2)
    expect(mockSpawn.mock.calls.map((c) => c[0].cwd)).toEqual(['C:/dev/alpha', 'C:/dev/beta'])
    expect(store.panes.get('a')?.status).toBe('running')
    expect(store.panes.get('b')?.status).toBe('running')
    expect(wrapper.find('.terminal-grid__start-all').exists()).toBe(false)
  })

  // -- Command and listener lifecycle (R-005.3) -------------------------------------

  it('registers the six Terminal commands on mount and unregisters on unmount (R-005.3)', () => {
    const wrapper = mountGrid()

    for (const id of TERMINAL_COMMAND_IDS) {
      const command = getCommands().get(id)
      expect(command, id).toBeDefined()
      expect(command?.group).toBe('Terminal')
      expect(command?.when).toEqual(['!modalOpen', '!paletteOpen'])
    }

    wrapper.unmount()
    for (const id of TERMINAL_COMMAND_IDS) {
      expect(getCommands().has(id), id).toBe(false)
    }
  })

  it('calls restoreLayout once and starts the exit listener on mount', async () => {
    const restoreSpy = vi.spyOn(store, 'restoreLayout')
    mountGrid()
    await flushPromises()

    expect(restoreSpy).toHaveBeenCalledTimes(1)
    expect(mockOnPtyExit).toHaveBeenCalledTimes(1)
    expect(exitHandler).not.toBeNull()
  })

  // -- Header action routing (R-002.3, R-002.4) ---------------------------------------

  it('header split inherits the source pane binding as a fresh session (R-002.3)', async () => {
    seedTree(['row', 'a', 'b'])
    const source = store.panes.get('a')
    if (source !== undefined) {
      source.binding.projectPath = 'C:/dev/alpha'
      source.binding.configDir = 'C:/lenses/dev'
      source.binding.resumeSessionId = 'sess-1'
    }
    const wrapper = mountGrid()

    await paneFor(wrapper, 'a').find('[aria-label="Split pane right"]').trigger('click')
    await flushPromises()

    expect(store.leafIdsInOrder).toHaveLength(3)
    const newLeafId = store.leafIdsInOrder[1] // sibling inserted after the source
    const created = store.panes.get(newLeafId)
    expect(created?.binding).toEqual({
      projectPath: 'C:/dev/alpha',
      configDir: 'C:/lenses/dev',
      resumeSessionId: null, // fresh session, never inherited
      model: null,
    })
  })

  it('quick-split keyboard dispatch inherits the focused pane binding under terminalFocus (R-002.3, T-023)', async () => {
    seedTree(['row', 'a', 'b'])
    const source = store.panes.get('a')
    if (source !== undefined) {
      source.binding.projectPath = 'C:/dev/alpha'
      source.binding.configDir = 'C:/lenses/dev'
      source.binding.resumeSessionId = 'sess-1'
    }
    store.focusedLeafId = 'a'
    const wrapper = mountGrid()
    await initCommandSystem()
    incrementContextFlag('terminalFocus')

    // The full chain: Alt+Shift+Equal -> registry dispatch -> the grid's
    // real splitRight handler -> silent binding inheritance, no picker.
    const event = new KeyboardEvent('keydown', {
      code: 'Equal',
      altKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    })
    document.dispatchEvent(event)
    await flushPromises()

    expect(event.defaultPrevented).toBe(true) // consumed: never reaches onData
    expect(store.leafIdsInOrder).toHaveLength(3)
    const created = store.panes.get(store.leafIdsInOrder[1])
    expect(created?.binding).toEqual({
      projectPath: 'C:/dev/alpha',
      configDir: 'C:/lenses/dev',
      resumeSessionId: null,
      model: null,
    })
    expect(wrapper.emitted('show-terminal')).toHaveLength(1)
    expect(wrapper.emitted('new-pane')).toBeUndefined() // no picker opened
  })

  it('close removes the leaf, reflows siblings, and ends at the empty state (R-002.4, R-002.6)', async () => {
    seedTree(['row', 'a', 'b'])
    const wrapper = mountGrid()

    await paneFor(wrapper, 'b').find('[aria-label="Close pane"]').trigger('click')
    await nextTick()
    expect(store.leafIdsInOrder).toEqual(['a'])
    expect(wrapper.findAllComponents(TerminalPane)).toHaveLength(1)

    await paneFor(wrapper, 'a').find('[aria-label="Close pane"]').trigger('click')
    await nextTick()
    expect(store.root).toBeNull()
    expect(wrapper.find('.terminal-grid__empty').exists()).toBe(true)
  })

  // -- Buffer survival across mutations (R-002.2) ---------------------------------------

  it('keeps controllers and terminals alive across tree mutations (R-002.2 regression guard)', async () => {
    seedTree(['row', 'a', 'b'], 'spawning')
    mountGrid()
    await flushPromises()
    expect(mockSpawn).toHaveBeenCalledTimes(2)
    const termA = xtermState.instances[0] as MockTerminal
    const termB = xtermState.instances[1] as MockTerminal

    // Cross-direction split wraps leaf 'a' in a new SplitNode: its component
    // remounts, but the controller and buffer must survive the move.
    store.splitLeaf('a', 'column', makePaneBinding())
    await flushPromises()

    expect(registry.getController('a')).toBeDefined()
    expect(registry.getController('b')).toBeDefined()
    expect(termA.disposeCount).toBe(0)
    expect(termB.disposeCount).toBe(0)
    expect(registry.getController('a')?.hostEl.parentElement).not.toBeNull()
    expect(mockKill).not.toHaveBeenCalled()
  })

  // -- End-to-end lifecycle suite (design Test Strategy) ---------------------------------

  it('drives spawn, output, input, resize, exit, respawn, and close in sequence', async () => {
    const wrapper = mountGrid()
    await flushPromises()

    // Spawn: a new leaf goes through the picker path's store mutation.
    mockSpawn.mockResolvedValueOnce('pane-1')
    const leafId = store.addLeaf(makePaneBinding({ projectPath: 'C:/dev/proj' }))
    await flushPromises()

    expect(mockSpawn).toHaveBeenCalledTimes(1)
    expect(mockSpawn).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: 'C:/dev/proj', cols: 80, rows: 24 }),
      expect.any(Function),
    )
    expect(store.panes.get(leafId)?.status).toBe('running')
    expect(store.panes.get(leafId)?.paneId).toBe('pane-1')
    const term = xtermState.instances[0] as MockTerminal
    const controller = registry.getController(leafId)
    expect(controller?.paneId).toBe('pane-1')

    // Output: channel chunks land in this pane's terminal.
    const onOutput = mockSpawn.mock.calls[0][1]
    const chunk = new Uint8Array([104, 105]) // "hi"
    onOutput(chunk)
    expect(term.writes).toEqual([chunk])

    // Input: keystrokes forward verbatim to the PTY.
    term.emitData('ls\r')
    expect(mockWrite).toHaveBeenCalledWith('pane-1', 'ls\r')

    // Resize: a container observation debounces into one pty_resize.
    observerStub.fire({ width: 400, height: 300 })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(mockResize).toHaveBeenCalledTimes(1)
    expect(mockResize).toHaveBeenCalledWith('pane-1', 80, 24)

    // Exit: the backend event flips the pane to the exited overlay and the
    // shared live region announces the transition (R-007.1, R-007.4).
    exitHandler?.(makeExitInfo({ pane_id: 'pane-1', exit_code: 0 }))
    await nextTick()
    expect(store.panes.get(leafId)?.status).toBe('exited')
    expect(controller?.paneId).toBeNull()
    expect(wrapper.find('.pane-overlay--strip').text()).toContain('exited (code 0)')
    expect(wrapper.find('.terminal-grid__live-region').text()).toContain('pane exited, code 0')

    // Respawn: fresh process, same binding, resume dropped, buffer reset.
    mockSpawn.mockResolvedValueOnce('pane-2')
    const respawn = wrapper.findAll('button').find((b) => b.text() === 'Respawn')
    await respawn?.trigger('click')
    await flushPromises()

    expect(term.resetCount).toBe(1)
    expect(mockSpawn).toHaveBeenCalledTimes(2)
    expect(mockSpawn).toHaveBeenLastCalledWith(
      expect.objectContaining({ cwd: 'C:/dev/proj', resume_session_id: null }),
      expect.any(Function),
    )
    expect(store.panes.get(leafId)?.status).toBe('running')
    expect(store.panes.get(leafId)?.paneId).toBe('pane-2')

    // Close: PTY killed, controller disposed, grid back to the empty state.
    await wrapper.find('[aria-label="Close pane"]').trigger('click')
    await flushPromises()

    expect(mockKill).toHaveBeenCalledWith('pane-2')
    expect(registry.getController(leafId)).toBeUndefined()
    expect(term.disposeCount).toBe(1)
    expect(store.root).toBeNull()
    expect(wrapper.find('.terminal-grid__empty').exists()).toBe(true)
  })
})
