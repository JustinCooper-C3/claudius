import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import { useTerminalControllers } from './useTerminalControllers'
import { useTerminalRenderer } from './useTerminalRenderer'
import { useTerminalStore } from '@/stores/useTerminalStore'
import { makeExitInfo, makePaneRecord } from '@/test/factories'

import type { ExitInfo } from '@/types/generated'

// Mock Tauri event API (used by the logger's emit; asserted for warn logs)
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

// Boundary mock: xterm Terminal (controllers construct one each)
vi.mock('@xterm/xterm', async () => {
  const { createMockTerminal } = await import('@/test/factories')
  // Plain function: `new Terminal()` adopts the returned mock object.
  function Terminal() {
    return createMockTerminal()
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

import { emit } from '@tauri-apps/api/event'
import { onPtyExit, ptyKill } from '@/ipc/pty'

const mockEmit = vi.mocked(emit)
const mockKill = vi.mocked(ptyKill)
const mockOnPtyExit = vi.mocked(onPtyExit)

/** Asserts a warn-level log entry was emitted for the given module. */
function expectWarnLog(module: string): void {
  expect(mockEmit).toHaveBeenCalledWith(
    'claudius:log:entry',
    expect.objectContaining({ level: 'warn', module }),
  )
}

describe('useTerminalControllers', () => {
  let registry: ReturnType<typeof useTerminalControllers>
  let store: ReturnType<typeof useTerminalStore>
  let exitHandler: ((info: ExitInfo) => void) | null
  let unlisten: ReturnType<typeof vi.fn>

  /** Registers a controller with a bound pane id and matching store record. */
  function createBoundController(leafId: string, paneId: string) {
    store.panes.set(leafId, makePaneRecord({ leafId, paneId, status: 'running' }))
    const controller = registry.createController(leafId)
    controller.paneId = paneId
    return controller
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    store = useTerminalStore()
    registry = useTerminalControllers()
    registry._resetForTesting()
    useTerminalRenderer()._resetForTesting()
    vi.clearAllMocks()
    mockKill.mockResolvedValue(undefined)
    exitHandler = null
    unlisten = vi.fn()
    mockOnPtyExit.mockImplementation(async (handler) => {
      exitHandler = handler
      return unlisten
    })
  })

  it('createController registers a controller per leaf and returns the existing one on re-create', () => {
    const controller = registry.createController('leaf-1')

    expect(controller.leafId).toBe('leaf-1')
    expect(registry.getController('leaf-1')).toBe(controller)
    expect(registry.getController('leaf-unknown')).toBeUndefined()

    // Idempotent create: same instance back, warn logged.
    expect(registry.createController('leaf-1')).toBe(controller)
    expectWarnLog('terminal:controllers')
    expect(registry.controllers.size).toBe(1)
  })

  it('getControllerByPaneId resolves the controller owning a spawned pane', () => {
    const a = createBoundController('leaf-a', 'pane-a')
    createBoundController('leaf-b', 'pane-b')

    expect(registry.getControllerByPaneId('pane-a')).toBe(a)
    expect(registry.getControllerByPaneId('pane-ghost')).toBeUndefined()
  })

  it('disposeController kills the PTY by default, skips it with kill: false, and tolerates unknown leaves', () => {
    createBoundController('leaf-a', 'pane-a')
    registry.disposeController('leaf-a')
    expect(mockKill).toHaveBeenCalledWith('pane-a')
    expect(registry.getController('leaf-a')).toBeUndefined()

    createBoundController('leaf-b', 'pane-b')
    mockKill.mockClear()
    registry.disposeController('leaf-b', { kill: false })
    expect(mockKill).not.toHaveBeenCalled()
    expect(registry.getController('leaf-b')).toBeUndefined()

    expect(() => registry.disposeController('leaf-ghost')).not.toThrow()
  })

  it('disposeAll disposes every controller with kill and clears the registry', () => {
    createBoundController('leaf-a', 'pane-a')
    createBoundController('leaf-b', 'pane-b')

    registry.disposeAll()

    expect(mockKill).toHaveBeenCalledWith('pane-a')
    expect(mockKill).toHaveBeenCalledWith('pane-b')
    expect(registry.controllers.size).toBe(0)
  })

  it('startExitListener subscribes exactly once across repeated calls', async () => {
    await registry.startExitListener()
    await registry.startExitListener()

    expect(mockOnPtyExit).toHaveBeenCalledTimes(1)
  })

  it('routes exit events by pane_id to the controller and store.markExited, including null codes', async () => {
    const controller = createBoundController('leaf-a', 'pane-a')
    const other = createBoundController('leaf-b', 'pane-b')
    await registry.startExitListener()

    exitHandler?.(makeExitInfo({ pane_id: 'pane-a', exit_code: 3 }))

    expect(controller.paneId).toBeNull()
    const record = store.panes.get('leaf-a')
    expect(record?.status).toBe('exited')
    expect(record?.exitCode).toBe(3)
    // The sibling pane is untouched.
    expect(other.paneId).toBe('pane-b')
    expect(store.panes.get('leaf-b')?.status).toBe('running')

    // Null exit code (signal/unknown) routes the same way.
    exitHandler?.(makeExitInfo({ pane_id: 'pane-b', exit_code: null }))
    expect(other.paneId).toBeNull()
    expect(store.panes.get('leaf-b')?.status).toBe('exited')
    expect(store.panes.get('leaf-b')?.exitCode).toBeNull()
  })

  it('logs unmatched exit pane ids at warn and drops them (Key Decision 9)', async () => {
    const controller = createBoundController('leaf-a', 'pane-a')
    await registry.startExitListener()

    exitHandler?.(makeExitInfo({ pane_id: 'pane-ghost', exit_code: 0 }))

    expectWarnLog('terminal:controllers')
    expect(controller.paneId).toBe('pane-a')
    expect(store.panes.get('leaf-a')?.status).toBe('running')
  })

  it('stopExitListener unlistens and _resetForTesting clears everything without PTY kills', async () => {
    await registry.startExitListener()
    registry.stopExitListener()
    await Promise.resolve()
    await Promise.resolve()
    expect(unlisten).toHaveBeenCalledTimes(1)

    createBoundController('leaf-a', 'pane-a')
    registry._resetForTesting()
    expect(mockKill).not.toHaveBeenCalled()
    expect(registry.controllers.size).toBe(0)

    // A fresh subscription is possible after reset.
    await registry.startExitListener()
    expect(mockOnPtyExit).toHaveBeenCalledTimes(2)
  })
})
