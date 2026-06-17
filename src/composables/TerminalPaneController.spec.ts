import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'

import { TerminalPaneController } from './TerminalPaneController'
import { useTerminalRenderer } from './useTerminalRenderer'
import { makeTheme } from '@/core/theme/test-helpers'
import { ClaudiusIpcError } from '@/ipc/errors'
import { useTerminalStore } from '@/stores/useTerminalStore'
import { makePaneBinding, makePaneRecord } from '@/test/factories'
import { buildXtermTheme } from '@/utils/terminalTheme'
import { FLOW_HIGH_WATERMARK } from '@/utils/watermarkFlowControl'

import type { Ref } from 'vue'
import type { Theme } from '@/core/theme/types'
import type { PtyOutputHandler } from '@/ipc/pty'
import type { MockTerminal } from '@/test/factories'

// Mock Tauri event API (used by the logger's emit; asserted for warn logs)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Boundary mock: all PTY traffic (R-001.8 means this is the only IPC seam)
vi.mock('@/ipc/pty', () => ({
  ptySpawn: vi.fn(),
  ptyWrite: vi.fn(),
  ptyResize: vi.fn(),
  ptyKill: vi.fn(),
  ptyPause: vi.fn(),
  ptyResume: vi.fn(),
  onPtyExit: vi.fn(),
}))

// Boundary mock: xterm Terminal -> hand-written MockTerminal from factories
const xtermState = vi.hoisted(() => ({
  instances: [] as unknown[],
  ctorOptions: [] as Record<string, unknown>[],
}))

vi.mock('@xterm/xterm', async () => {
  const { createMockTerminal } = await import('@/test/factories')
  // Plain function: `new Terminal(...)` adopts the returned mock object.
  function Terminal(options: Record<string, unknown> = {}) {
    const term = createMockTerminal()
    term.options = { ...options }
    xtermState.ctorOptions.push(options)
    xtermState.instances.push(term)
    return term
  }
  return { Terminal }
})

// Boundary mock: fit addon (fitNow reads the mock terminal's cols/rows)
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit(): void {}
  },
}))

// Boundary mock: WebglAddon double (the real renderer singleton stays in play)
const webglState = vi.hoisted(() => ({
  instances: [] as {
    disposed: boolean
    lossHandler: (() => void) | null
    dispose: () => void
  }[],
}))

vi.mock('@xterm/addon-webgl', () => {
  class MockWebglAddon {
    disposed = false
    lossHandler: (() => void) | null = null

    constructor() {
      webglState.instances.push(this)
    }

    onContextLoss(handler: () => void) {
      this.lossHandler = handler
      return {
        dispose: () => {
          this.lossHandler = null
        },
      }
    }

    dispose() {
      this.disposed = true
    }
  }
  return { WebglAddon: MockWebglAddon }
})

// Controllable theme ref behind the useTheme singleton
const themeState = vi.hoisted(() => ({
  currentTheme: null as unknown,
}))

vi.mock('@/core/theme/use-theme', async () => {
  const { ref } = await import('vue')
  const { makeTheme: make } = await import('@/core/theme/test-helpers')
  const currentTheme = ref(make())
  themeState.currentTheme = currentTheme
  return { useTheme: () => ({ currentTheme }) }
})

import { emit } from '@tauri-apps/api/event'
import { ptyKill, ptyPause, ptyResume, ptySpawn, ptyWrite } from '@/ipc/pty'

const mockEmit = vi.mocked(emit)
const mockSpawn = vi.mocked(ptySpawn)
const mockWrite = vi.mocked(ptyWrite)
const mockKill = vi.mocked(ptyKill)
const mockPause = vi.mocked(ptyPause)
const mockResume = vi.mocked(ptyResume)

function currentThemeRef(): Ref<Theme> {
  return themeState.currentTheme as Ref<Theme>
}

/** One 64 KB channel chunk (the backend's max raw message size). */
const CHUNK_BYTES = 64 * 1024

function chunk(bytes = CHUNK_BYTES): Uint8Array {
  return new Uint8Array(bytes)
}

/** Chunks needed to cross the high watermark (8 x 64 KB = 512 KB > 500 KB). */
const CHUNKS_TO_PAUSE = Math.floor(FLOW_HIGH_WATERMARK / CHUNK_BYTES) + 1

function lastTerm(): MockTerminal {
  const term = xtermState.instances[xtermState.instances.length - 1]
  if (term === undefined) throw new Error('no mock terminal constructed')
  return term as MockTerminal
}

function keydown(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent('keydown', { cancelable: true, ...init })
}

/** Asserts a warn-level log entry was emitted for the given module. */
function expectWarnLog(module: string): void {
  expect(mockEmit).toHaveBeenCalledWith(
    'claudius:log:entry',
    expect.objectContaining({ level: 'warn', module }),
  )
}

describe('TerminalPaneController', () => {
  let store: ReturnType<typeof useTerminalStore>
  let leafSeq = 0

  /** Seeds a spawning store record and builds a controller for it. */
  function createController(leafId = `leaf-${++leafSeq}`): {
    controller: TerminalPaneController
    term: MockTerminal
    leafId: string
  } {
    store.panes.set(leafId, makePaneRecord({ leafId, status: 'spawning', paneId: null }))
    const controller = new TerminalPaneController(leafId)
    return { controller, term: lastTerm(), leafId }
  }

  /** Controller attached to a container and spawned to running state. */
  async function createSpawnedController(opts?: {
    leafId?: string
    binding?: Parameters<typeof makePaneBinding>[0]
  }): Promise<{
    controller: TerminalPaneController
    term: MockTerminal
    leafId: string
    paneId: string
    onOutput: PtyOutputHandler
    container: HTMLElement
  }> {
    const created = createController(opts?.leafId)
    const container = document.createElement('div')
    created.controller.attach(container)

    const paneId = `pane-${created.leafId}`
    mockSpawn.mockResolvedValueOnce(paneId)
    await created.controller.spawn(makePaneBinding(opts?.binding))

    const call = mockSpawn.mock.calls[mockSpawn.mock.calls.length - 1]
    if (call === undefined) throw new Error('ptySpawn was not called')
    return { ...created, paneId, onOutput: call[1], container }
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    store = useTerminalStore()
    useTerminalRenderer()._resetForTesting()
    xtermState.instances.length = 0
    xtermState.ctorOptions.length = 0
    webglState.instances.length = 0
    vi.clearAllMocks()
    currentThemeRef().value = makeTheme()
    mockSpawn.mockResolvedValue('pane-default')
    mockWrite.mockResolvedValue(undefined)
    mockKill.mockResolvedValue(undefined)
    mockPause.mockResolvedValue(undefined)
    mockResume.mockResolvedValue(undefined)
  })

  // -------------------------------------------------------------------------
  // Construction
  // -------------------------------------------------------------------------

  it('constructs the Terminal once with scrollback 1500, mono font, theme, and the fit addon (R-001.6)', () => {
    const { term } = createController()

    expect(xtermState.instances).toHaveLength(1)
    expect(xtermState.ctorOptions[0]).toMatchObject({
      scrollback: 1500,
      fontFamily: currentThemeRef().value.fonts.mono,
      cursorBlink: true,
      minimumContrastRatio: 1,
    })
    expect(xtermState.ctorOptions[0].theme).toEqual(buildXtermTheme(currentThemeRef().value))
    // Only the fit addon is loaded pre-attach (webgl is the renderer's job).
    expect(term.loadedAddons).toHaveLength(1)
  })

  // -------------------------------------------------------------------------
  // Spawn
  // -------------------------------------------------------------------------

  it('spawn builds SpawnConfig from the binding plus fitted dims and binds the PaneId (R-001.2)', async () => {
    const { controller, leafId, paneId } = await createSpawnedController({
      binding: {
        projectPath: 'C:/dev/proj',
        configDir: 'C:/lenses/dev',
        resumeSessionId: 'sess-9',
      },
    })

    expect(mockSpawn).toHaveBeenCalledTimes(1)
    expect(mockSpawn).toHaveBeenCalledWith(
      {
        cwd: 'C:/dev/proj',
        config_dir: 'C:/lenses/dev',
        resume_session_id: 'sess-9',
        cols: 80, // mock terminal dims after fit
        rows: 24,
      },
      expect.any(Function),
    )
    expect(controller.paneId).toBe(paneId)
    const record = store.panes.get(leafId)
    expect(record?.status).toBe('running')
    expect(record?.paneId).toBe(paneId)
  })

  it('spawn clamps dimensions to the 2x2 minimum when the terminal is not measurable yet', async () => {
    const { controller } = createController()
    // Never attached: fitNow() returns null and the clamp floor applies.
    await controller.spawn(makePaneBinding())

    expect(mockSpawn).toHaveBeenCalledWith(
      expect.objectContaining({ cols: 2, rows: 2 }),
      expect.any(Function),
    )
  })

  it('spawn failure routes the typed message to store.markError and keeps paneId null (R-003.5)', async () => {
    const { controller, leafId } = createController()
    controller.attach(document.createElement('div'))
    mockSpawn.mockRejectedValueOnce(new ClaudiusIpcError('PTY_SPAWN_FAILED', 'cwd does not exist'))

    await controller.spawn(makePaneBinding())

    expect(controller.paneId).toBeNull()
    const record = store.panes.get(leafId)
    expect(record?.status).toBe('error')
    expect(record?.errorMessage).toBe('cwd does not exist')
    expectWarnLog('terminal:pane')
  })

  it('spawn no-ops while already running (re-entrancy guard)', async () => {
    const { controller } = await createSpawnedController()

    await controller.spawn(makePaneBinding())

    expect(mockSpawn).toHaveBeenCalledTimes(1)
  })

  // -------------------------------------------------------------------------
  // Output channel and flow control
  // -------------------------------------------------------------------------

  it('writes channel chunks to this pane terminal only, draining via write callbacks (R-001.3)', async () => {
    const a = await createSpawnedController()
    const b = await createSpawnedController()

    a.onOutput(chunk(16))

    expect(a.term.writes).toHaveLength(1)
    expect(a.term.writes[0]).toBeInstanceOf(Uint8Array)
    expect(b.term.writes).toHaveLength(0)
    // Flow accounting hangs off the write completion callback.
    expect(a.term.pendingWriteCallbacks).toBe(1)
    a.term.flushNextWrite()
    expect(a.term.pendingWriteCallbacks).toBe(0)
  })

  it('pauses the PTY exactly once when pending bytes cross the high watermark (R-004.4)', async () => {
    const { paneId, onOutput } = await createSpawnedController()

    // Deferred write callbacks: every chunk stays pending.
    for (let i = 0; i < CHUNKS_TO_PAUSE; i++) onOutput(chunk())
    expect(mockPause).toHaveBeenCalledTimes(1)
    expect(mockPause).toHaveBeenCalledWith(paneId)

    // Further pending growth while paused must not re-fire the edge.
    onOutput(chunk())
    expect(mockPause).toHaveBeenCalledTimes(1)
    expect(mockResume).not.toHaveBeenCalled()
  })

  it('resumes the PTY exactly once after draining below the low watermark (R-004.4)', async () => {
    const { term, paneId, onOutput } = await createSpawnedController()
    for (let i = 0; i < CHUNKS_TO_PAUSE; i++) onOutput(chunk())
    expect(mockPause).toHaveBeenCalledTimes(1)

    term.flushWrites()

    expect(mockResume).toHaveBeenCalledTimes(1)
    expect(mockResume).toHaveBeenCalledWith(paneId)
  })

  // -------------------------------------------------------------------------
  // Input forwarding
  // -------------------------------------------------------------------------

  it('forwards onData verbatim and synchronously to ptyWrite (R-001.4)', async () => {
    const { term, paneId } = await createSpawnedController()

    term.emitData('echo hi\r')

    // Synchronous dispatch: asserted before any microtask flush.
    expect(mockWrite).toHaveBeenCalledTimes(1)
    expect(mockWrite).toHaveBeenCalledWith(paneId, 'echo hi\r')
  })

  it('forwards onBinary through the same write path (no byte-fidelity assertion above 0x7F)', async () => {
    const { term, paneId } = await createSpawnedController()

    // ASCII-only legacy mouse report: byte fidelity above 0x7F is NOT
    // asserted; ptyWrite(data: string) re-encodes as UTF-8 (documented
    // limitation, review ruling 8).
    term.emitBinary('\x1b[M !!')

    expect(mockWrite).toHaveBeenCalledWith(paneId, '\x1b[M !!')
  })

  it('drops input while no pane is bound (before spawn)', () => {
    const { term } = createController()

    term.emitData('too early')

    expect(mockWrite).not.toHaveBeenCalled()
  })

  // -------------------------------------------------------------------------
  // Custom key handling (R-005.6, Key Decision 12)
  // -------------------------------------------------------------------------

  it('Ctrl+V forwards the literal \\x16 and suppresses default; Ctrl+Shift+V falls through', async () => {
    const { term, paneId } = await createSpawnedController()

    const ctrlV = keydown({ ctrlKey: true, code: 'KeyV' })
    expect(term.dispatchKeyEvent(ctrlV)).toBe(false)
    expect(ctrlV.defaultPrevented).toBe(true)
    expect(mockWrite).toHaveBeenCalledWith(paneId, '\x16')

    // Ctrl+Shift+V stays with the browser's native paste path.
    const ctrlShiftV = keydown({ ctrlKey: true, shiftKey: true, code: 'KeyV' })
    expect(term.dispatchKeyEvent(ctrlShiftV)).toBe(true)
    expect(ctrlShiftV.defaultPrevented).toBe(false)
    expect(mockWrite).toHaveBeenCalledTimes(1)
  })

  it('Ctrl+Shift+C copies the selection when one exists, falls through otherwise', async () => {
    const { term } = await createSpawnedController()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    try {
      // No selection: fall through so plain Ctrl+C interrupt semantics hold.
      expect(term.dispatchKeyEvent(keydown({ ctrlKey: true, shiftKey: true, code: 'KeyC' }))).toBe(
        true,
      )
      expect(writeText).not.toHaveBeenCalled()

      term.selection = 'copied text'
      const event = keydown({ ctrlKey: true, shiftKey: true, code: 'KeyC' })
      expect(term.dispatchKeyEvent(event)).toBe(false)
      expect(event.defaultPrevented).toBe(true)
      expect(writeText).toHaveBeenCalledWith('copied text')
    } finally {
      Reflect.deleteProperty(globalThis.navigator, 'clipboard')
    }
  })

  it('never intercepts Escape, arrows, Enter, Tab, unmodified printables, or non-keydown events (R-005.6)', async () => {
    const { term } = await createSpawnedController()
    const codes = [
      'Escape',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Enter',
      'Tab',
      'KeyA',
      'Digit1',
    ]

    for (const code of codes) {
      expect(term.dispatchKeyEvent(keydown({ code })), code).toBe(true)
    }
    // Key handler ignores everything but keydown (e.g. the keyup half of Ctrl+V).
    const keyup = new KeyboardEvent('keyup', { ctrlKey: true, code: 'KeyV', cancelable: true })
    expect(term.dispatchKeyEvent(keyup)).toBe(true)
    expect(mockWrite).not.toHaveBeenCalled()
  })

  // -------------------------------------------------------------------------
  // Respawn and exit
  // -------------------------------------------------------------------------

  it('respawn resets the terminal and reuses cwd/configDir with the resume id dropped (R-007.2)', async () => {
    const { controller, term, leafId } = await createSpawnedController({
      binding: {
        projectPath: 'C:/dev/proj',
        configDir: 'C:/lenses/dev',
        resumeSessionId: 'sess-9',
      },
    })
    store.markExited(`pane-${leafId}`, 1)
    controller.handleExit(1)

    mockSpawn.mockResolvedValueOnce('pane-respawned')
    await controller.respawn()

    expect(term.resetCount).toBe(1)
    expect(mockSpawn).toHaveBeenCalledTimes(2)
    expect(mockSpawn).toHaveBeenLastCalledWith(
      expect.objectContaining({
        cwd: 'C:/dev/proj',
        config_dir: 'C:/lenses/dev',
        resume_session_id: null,
      }),
      expect.any(Function),
    )
    const record = store.panes.get(leafId)
    expect(record?.status).toBe('running')
    expect(record?.paneId).toBe('pane-respawned')
  })

  it('respawn without a prior spawn warns and does not spawn', async () => {
    const { controller } = createController()

    await controller.respawn()

    expect(mockSpawn).not.toHaveBeenCalled()
    expectWarnLog('terminal:pane')
  })

  it('respawn re-registers with the renderer, clearing a context-loss demotion', async () => {
    const { controller, leafId } = await createSpawnedController()
    expect(store.panes.get(leafId)?.rendererMode).toBe('webgl')

    webglState.instances[0].lossHandler?.()
    expect(store.panes.get(leafId)?.rendererMode).toBe('dom')

    controller.handleExit(0)
    mockSpawn.mockResolvedValueOnce('pane-respawned')
    await controller.respawn()

    // unregister + register cleared the permanent exclusion (Key Decision 8).
    expect(store.panes.get(leafId)?.rendererMode).toBe('webgl')
  })

  it('handleExit nulls the paneId and resets flow control without firing resume', async () => {
    const { controller, term, onOutput } = await createSpawnedController()
    for (let i = 0; i < CHUNKS_TO_PAUSE; i++) onOutput(chunk())
    expect(mockPause).toHaveBeenCalledTimes(1)

    controller.handleExit(0)

    expect(controller.paneId).toBeNull()
    // Reset cleared the paused state without a resume call (the PTY is gone)
    // and post-exit keystrokes are dropped instead of spamming failed writes.
    term.flushWrites()
    expect(mockResume).not.toHaveBeenCalled()
    term.emitData('zombie input')
    expect(mockWrite).not.toHaveBeenCalled()
  })

  // -------------------------------------------------------------------------
  // Attach / detach reparenting (Key Decision 3)
  // -------------------------------------------------------------------------

  it('attach opens once into the controller-owned host; re-attach reparents with a demote/restore cycle', async () => {
    const { controller, term } = await createSpawnedController()
    expect(term.openedInto).toBe(controller.hostEl)
    expect(webglState.instances).toHaveLength(1)

    const newContainer = document.createElement('div')
    controller.attach(newContainer)

    expect(controller.hostEl.parentElement).toBe(newContainer)
    expect(term.openedInto).toBe(controller.hostEl) // still the single open()
    // Demote-before-move disposed addon #1; restore-after-move built addon #2.
    expect(webglState.instances).toHaveLength(2)
    expect(webglState.instances[0].disposed).toBe(true)
    expect(webglState.instances[1].disposed).toBe(false)
  })

  it('skips stale detaches and removes the host on a plain detach', async () => {
    const { controller, container } = await createSpawnedController()
    const newContainer = document.createElement('div')
    controller.attach(newContainer)

    // Stale: the host already moved on; the old container's unmount is a no-op.
    controller.detach(container)
    expect(controller.hostEl.parentElement).toBe(newContainer)

    controller.detach()
    expect(controller.hostEl.parentElement).toBeNull()
  })

  // -------------------------------------------------------------------------
  // Dispose (R-007.3, R-004.6)
  // -------------------------------------------------------------------------

  it('disposes in design order: pty kill, webgl release, terminal dispose; host removed', async () => {
    const { controller, term } = await createSpawnedController()
    const order: string[] = []
    mockKill.mockImplementation(async () => {
      order.push('kill')
    })
    const addon = webglState.instances[0]
    const addonDispose = addon.dispose.bind(addon)
    addon.dispose = () => {
      order.push('webgl')
      addonDispose()
    }
    const termDispose = term.dispose.bind(term)
    term.dispose = () => {
      order.push('term')
      termDispose()
    }

    await controller.dispose({ kill: true })

    expect(order).toEqual(['kill', 'webgl', 'term'])
    expect(controller.paneId).toBeNull()
    expect(controller.hostEl.parentElement).toBeNull()
    expect(term.disposeCount).toBe(1)
  })

  it('ignores PTY_PANE_NOT_FOUND on kill and skips the kill entirely with kill: false (R-007.3)', async () => {
    const dead = await createSpawnedController()
    mockKill.mockRejectedValueOnce(new ClaudiusIpcError('PTY_PANE_NOT_FOUND', 'gone'))
    await expect(dead.controller.dispose({ kill: true })).resolves.toBeUndefined()
    expect(dead.term.disposeCount).toBe(1)
    expect(mockEmit).not.toHaveBeenCalledWith(
      'claudius:log:entry',
      expect.objectContaining({ level: 'warn', module: 'terminal:pane' }),
    )

    const kept = await createSpawnedController()
    mockKill.mockClear()
    await kept.controller.dispose({ kill: false })
    expect(mockKill).not.toHaveBeenCalled()
    expect(kept.term.disposeCount).toBe(1)
  })

  // -------------------------------------------------------------------------
  // Theme sync (R-001.5)
  // -------------------------------------------------------------------------

  it('updates term.options theme and font in place on theme change, without a new spawn (R-001.5)', async () => {
    const { term } = await createSpawnedController()
    const nextTheme = makeTheme({
      mode: 'light',
      base: { h: 0, s: 0, l: 98 },
      fonts: {
        heading: 'Inter, sans-serif',
        body: 'Inter, sans-serif',
        mono: 'Consolas, monospace',
        chat: 'Consolas, monospace',
        input: 'Inter, sans-serif',
      },
    })

    currentThemeRef().value = nextTheme
    await nextTick()

    expect(term.options.theme).toEqual(buildXtermTheme(nextTheme))
    expect(term.options.fontFamily).toBe('Consolas, monospace')
    expect(mockSpawn).toHaveBeenCalledTimes(1) // no PTY restart
  })
})
