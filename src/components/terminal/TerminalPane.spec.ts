import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'

// Mock Tauri event API (used by the logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Boundary mock: all PTY traffic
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

// Store persistence boundaries
vi.mock('@/ipc/settings', () => ({
  invokeGetSetting: vi.fn().mockResolvedValue(null),
  invokeSaveSetting: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/ipc/browser', () => ({
  invokeListStaleProjects: vi.fn().mockResolvedValue([]),
}))

import TerminalPane from './TerminalPane.vue'
import { useTerminalControllers, useTerminalRenderer } from '@/composables'
import { getContextFlag, _resetForTesting } from '@/composables/useCommandRegistry'
import { ptySpawn, ptyWrite } from '@/ipc/pty'
import { useTerminalStore } from '@/stores/useTerminalStore'
import { makePaneBinding, makePaneRecord, stubResizeObserver } from '@/test/factories'

import type { VueWrapper } from '@vue/test-utils'
import type { MockTerminal, ResizeObserverStub } from '@/test/factories'
import type { PaneRecord } from '@/types/terminal'

const mockSpawn = vi.mocked(ptySpawn)
const mockWrite = vi.mocked(ptyWrite)

function lastTerm(): MockTerminal {
  const term = xtermState.instances[xtermState.instances.length - 1]
  if (term === undefined) throw new Error('no mock terminal constructed')
  return term as MockTerminal
}

describe('TerminalPane', () => {
  let store: ReturnType<typeof useTerminalStore>
  let registry: ReturnType<typeof useTerminalControllers>
  let observerStub: ResizeObserverStub
  let wrappers: VueWrapper[]

  function mountPane(record: PaneRecord, attachTo?: HTMLElement): VueWrapper {
    store.panes.set(record.leafId, record)
    const wrapper = mount(TerminalPane, { props: { leafId: record.leafId }, attachTo })
    wrappers.push(wrapper)
    return wrapper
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
  })

  afterEach(() => {
    for (const wrapper of wrappers) wrapper.unmount()
    registry._resetForTesting()
    observerStub.restore()
  })

  // -- Mount contract (R-001.1, R-001.2) --------------------------------------

  it('creates a controller and spawns exactly one terminal for spawning records (R-001.1)', async () => {
    const record = makePaneRecord({
      leafId: 'leaf-1',
      status: 'spawning',
      paneId: null,
      binding: makePaneBinding({ projectPath: 'C:/dev/proj', configDir: 'C:/lenses/dev' }),
    })
    const wrapper = mountPane(record)
    await flushPromises()

    expect(xtermState.instances).toHaveLength(1)
    expect(mockSpawn).toHaveBeenCalledTimes(1)
    expect(mockSpawn).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: 'C:/dev/proj', config_dir: 'C:/lenses/dev' }),
      expect.any(Function),
    )

    const controller = registry.getController('leaf-1')
    expect(controller).toBeDefined()
    // The controller-owned host fills the pane body container.
    expect(controller?.hostEl.parentElement).toBe(wrapper.find('.terminal-pane__body').element)
    expect(store.panes.get('leaf-1')?.status).toBe('running')
  })

  it('re-attaches an existing controller host on remount without respawning (Key Decision 3)', async () => {
    const controller = registry.createController('leaf-1')
    const wrapper = mountPane(
      makePaneRecord({ leafId: 'leaf-1', status: 'running', paneId: 'pane-1' }),
    )
    await flushPromises()

    expect(controller.hostEl.parentElement).toBe(wrapper.find('.terminal-pane__body').element)
    expect(mockSpawn).not.toHaveBeenCalled()
    expect(xtermState.instances).toHaveLength(1) // no second terminal
  })

  it('placeholder Start resets the record to spawning and the status watch spawns', async () => {
    const wrapper = mountPane(
      makePaneRecord({ leafId: 'leaf-1', status: 'placeholder', paneId: null }),
    )
    await flushPromises()
    expect(mockSpawn).not.toHaveBeenCalled()

    const start = wrapper.findAll('button').find((b) => b.text() === 'Start')
    await start?.trigger('click')
    await flushPromises()

    expect(mockSpawn).toHaveBeenCalledTimes(1)
    expect(store.panes.get('leaf-1')?.status).toBe('running')
  })

  // -- Focus handling (R-002.5, R-005.1) ---------------------------------------

  it('click focuses the leaf and the terminal for running panes (R-002.5)', async () => {
    registry.createController('leaf-1')
    const term = lastTerm()
    store.focusedLeafId = null
    const wrapper = mountPane(
      makePaneRecord({ leafId: 'leaf-1', status: 'running', paneId: 'pane-1' }),
    )

    await wrapper.find('.terminal-pane').trigger('click')

    expect(store.focusedLeafId).toBe('leaf-1')
    expect(term.focusCount).toBe(1)
  })

  it('click focuses the overlay primary button for non-running panes', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    try {
      const wrapper = mountPane(
        makePaneRecord({ leafId: 'leaf-1', status: 'placeholder', paneId: null }),
        host,
      )
      await wrapper.find('.terminal-pane').trigger('click')

      const start = wrapper.findAll('button').find((b) => b.text() === 'Start')
      expect(document.activeElement).toBe(start?.element)
      expect(store.focusedLeafId).toBe('leaf-1')
    } finally {
      host.remove()
    }
  })

  it('terminal DOM focus drives the terminalFocus context flag up and down (R-005.1, R-005.5)', async () => {
    mountPane(makePaneRecord({ leafId: 'leaf-1', status: 'spawning', paneId: null }))
    await flushPromises()
    const term = lastTerm()
    expect(getContextFlag('terminalFocus')).toBe(false)

    term.textarea?.dispatchEvent(new Event('focus'))
    await nextTick()
    expect(getContextFlag('terminalFocus')).toBe(true)

    term.textarea?.dispatchEvent(new Event('blur'))
    await nextTick()
    expect(getContextFlag('terminalFocus')).toBe(false)
  })

  // -- Focus indicator and ARIA (R-002.5, accessibility standards) -------------

  it('shows the focus indicator (accent outline, filled dot, aria-current) only when focused', async () => {
    const wrapper = mountPane(
      makePaneRecord({ leafId: 'leaf-1', status: 'running', paneId: 'pane-1' }),
    )
    store.panes.set('leaf-2', makePaneRecord({ leafId: 'leaf-2', status: 'running' }))
    store.focusedLeafId = 'leaf-1'
    await nextTick()

    const pane = wrapper.find('.terminal-pane')
    expect(pane.attributes('role')).toBe('group')
    expect(pane.attributes('aria-label')).toBe('Terminal pane: claudius')
    expect(pane.classes()).toContain('terminal-pane--focused')
    expect(pane.attributes('aria-current')).toBe('true')
    expect(wrapper.find('.terminal-pane__dot--filled').exists()).toBe(true)

    store.focusedLeafId = 'leaf-2'
    await nextTick()
    expect(pane.classes()).not.toContain('terminal-pane--focused')
    expect(pane.attributes('aria-current')).toBeUndefined()
    expect(wrapper.find('.terminal-pane__dot--filled').exists()).toBe(false)
  })

  // -- Header actions (R-002.2, R-002.4) ----------------------------------------

  it('header buttons emit split-right, split-down, and close with the leaf id', async () => {
    const wrapper = mountPane(
      makePaneRecord({ leafId: 'leaf-1', status: 'running', paneId: 'pane-1' }),
    )

    await wrapper.find('[aria-label="Split pane right"]').trigger('click')
    await wrapper.find('[aria-label="Split pane down"]').trigger('click')
    await wrapper.find('[aria-label="Close pane"]').trigger('click')

    expect(wrapper.emitted('split-right')).toEqual([['leaf-1']])
    expect(wrapper.emitted('split-down')).toEqual([['leaf-1']])
    expect(wrapper.emitted('close')).toEqual([['leaf-1']])
  })

  // -- Overlay dispatch ----------------------------------------------------------

  it('renders the overlay for every non-running status and none while running', async () => {
    const wrapper = mountPane(
      makePaneRecord({ leafId: 'leaf-1', status: 'placeholder', paneId: null }),
    )
    expect(wrapper.find('.pane-overlay').exists()).toBe(true)
    expect(wrapper.find('.terminal-pane').attributes('aria-busy')).toBeUndefined()

    store.resetForRespawn('leaf-1')
    await nextTick()
    expect(wrapper.find('.pane-overlay').exists()).toBe(true)
    expect(wrapper.find('.terminal-pane').attributes('aria-busy')).toBe('true')

    store.bindSpawned('leaf-1', 'pane-1')
    await nextTick()
    expect(wrapper.find('.pane-overlay').exists()).toBe(false)

    store.markExited('pane-1', 0)
    await nextTick()
    expect(wrapper.find('.pane-overlay--strip').exists()).toBe(true)
    expect(wrapper.text()).toContain('exited (code 0)')
  })

  // -- Announcements (R-007.4) -----------------------------------------------------

  it('emits announcements on status transitions but stays silent on mount', async () => {
    const exited = mountPane(
      makePaneRecord({ leafId: 'leaf-0', status: 'exited', paneId: null, exitCode: 0 }),
    )
    await flushPromises()
    expect(exited.emitted('announce')).toBeUndefined()

    const wrapper = mountPane(
      makePaneRecord({
        leafId: 'leaf-1',
        status: 'spawning',
        paneId: null,
        projectName: 'claudius',
      }),
    )
    await flushPromises() // spawn resolves -> running
    expect(wrapper.emitted('announce')).toEqual([['claudius pane started']])

    store.markExited('pane-default', 3)
    await nextTick()
    expect(wrapper.emitted('announce')?.[1]).toEqual(['claudius pane exited, code 3'])

    store.markError('leaf-1', 'spawn failed')
    await nextTick()
    expect(wrapper.emitted('announce')?.[2]).toEqual(['claudius pane failed to start'])
  })
})
