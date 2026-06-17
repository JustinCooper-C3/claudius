import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import { WEBGL_BUDGET, useTerminalRenderer } from './useTerminalRenderer'
import { useTerminalStore } from '@/stores/useTerminalStore'
import { createMockTerminal, makePaneRecord } from '@/test/factories'

import type { Terminal } from '@xterm/xterm'
import type { MockTerminal } from '@/test/factories'

// Mock Tauri event API (used by the logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Constructible WebglAddon double exposing onContextLoss and dispose.
const webglState = vi.hoisted(() => ({
  instances: [] as {
    disposed: boolean
    lossHandler: (() => void) | null
  }[],
  failNextConstruct: false,
}))

vi.mock('@xterm/addon-webgl', () => {
  class MockWebglAddon {
    disposed = false
    lossHandler: (() => void) | null = null

    constructor() {
      if (webglState.failNextConstruct) {
        webglState.failNextConstruct = false
        throw new Error('webgl unavailable')
      }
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

function livingAddonCount(): number {
  return webglState.instances.filter((a) => !a.disposed).length
}

describe('useTerminalRenderer', () => {
  let renderer: ReturnType<typeof useTerminalRenderer>
  let store: ReturnType<typeof useTerminalStore>

  /** Seeds a store record and registers a mock terminal for the leaf. */
  function registerPane(leafId: string): MockTerminal {
    const term = createMockTerminal()
    store.panes.set(leafId, makePaneRecord({ leafId }))
    renderer.register(leafId, term as unknown as Terminal)
    return term
  }

  function registerPanes(count: number): MockTerminal[] {
    return Array.from({ length: count }, (_, i) => registerPane(`leaf-${i + 1}`))
  }

  function modeOf(leafId: string): string | undefined {
    return store.panes.get(leafId)?.rendererMode
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    store = useTerminalStore()
    renderer = useTerminalRenderer()
    renderer._resetForTesting()
    webglState.instances.length = 0
    webglState.failNextConstruct = false
    vi.clearAllMocks()
  })

  it('promotes a registered pane to webgl while under budget (R-004.1)', () => {
    const term = registerPane('leaf-1')

    expect(modeOf('leaf-1')).toBe('webgl')
    expect(webglState.instances).toHaveLength(1)
    expect(term.loadedAddons).toContain(webglState.instances[0])
  })

  it('steals the budget slot from the least-recently-focused pane when exhausted (R-004.2)', () => {
    registerPanes(WEBGL_BUDGET + 1)

    // The freshly registered 9th pane outranks the LRU pane-1 and evicts it.
    expect(modeOf('leaf-1')).toBe('dom')
    expect(modeOf(`leaf-${WEBGL_BUDGET + 1}`)).toBe('webgl')
    for (let i = 2; i <= WEBGL_BUDGET; i++) {
      expect(modeOf(`leaf-${i}`), `leaf-${i}`).toBe('webgl')
    }
    expect(livingAddonCount()).toBe(WEBGL_BUDGET)
  })

  it('promotes the focused pane by demoting the new least-recently-focused one', () => {
    registerPanes(WEBGL_BUDGET + 1) // leaf-1 demoted by the register steal

    renderer.notifyFocused('leaf-1')

    expect(modeOf('leaf-1')).toBe('webgl')
    expect(modeOf('leaf-2')).toBe('dom') // now the LRU promoted pane
    expect(livingAddonCount()).toBe(WEBGL_BUDGET)
  })

  it('keeps an already-promoted pane on its addon when focused again', () => {
    registerPane('leaf-1')
    expect(webglState.instances).toHaveLength(1)

    renderer.notifyFocused('leaf-1')

    expect(webglState.instances).toHaveLength(1) // no addon churn
    expect(webglState.instances[0].disposed).toBe(false)
    expect(modeOf('leaf-1')).toBe('webgl')
  })

  it('demotes permanently on context loss, freeing the slot (R-004.3)', () => {
    registerPanes(WEBGL_BUDGET)
    const lostAddon = webglState.instances[0]

    lostAddon.lossHandler?.()

    expect(lostAddon.disposed).toBe(true)
    expect(modeOf('leaf-1')).toBe('dom')
    expect(livingAddonCount()).toBe(WEBGL_BUDGET - 1)

    // Excluded from promotion until respawn/close: focus does not retry.
    renderer.notifyFocused('leaf-1')
    expect(modeOf('leaf-1')).toBe('dom')
    expect(livingAddonCount()).toBe(WEBGL_BUDGET - 1)

    // The freed context is available to a new pane without any eviction.
    registerPane('leaf-extra')
    expect(modeOf('leaf-extra')).toBe('webgl')
    for (let i = 2; i <= WEBGL_BUDGET; i++) {
      expect(modeOf(`leaf-${i}`), `leaf-${i}`).toBe('webgl')
    }
  })

  it('treats a failed addon construction like context loss (no thrash without WebGL2)', () => {
    webglState.failNextConstruct = true
    registerPane('leaf-1')

    expect(modeOf('leaf-1')).toBe('dom')
    expect(webglState.instances).toHaveLength(0)

    renderer.notifyFocused('leaf-1')
    expect(webglState.instances).toHaveLength(0) // permanently excluded, no retry
  })

  it('releases the context on unregister for reuse without reload (R-004.6)', () => {
    const terms = registerPanes(WEBGL_BUDGET)
    const releasedAddon = terms[3].loadedAddons[0] as { disposed: boolean }

    renderer.unregister('leaf-4')
    expect(releasedAddon.disposed).toBe(true)
    expect(livingAddonCount()).toBe(WEBGL_BUDGET - 1)

    registerPane('leaf-next')
    expect(modeOf('leaf-next')).toBe('webgl')
    expect(livingAddonCount()).toBe(WEBGL_BUDGET)
    expect(modeOf('leaf-1')).toBe('webgl') // nobody else was evicted
  })

  it('ignores unregister and focus for unknown panes', () => {
    expect(() => {
      renderer.unregister('ghost')
      renderer.notifyFocused('ghost')
      renderer.demoteForMove('ghost')
      renderer.restoreAfterMove('ghost')
    }).not.toThrow()
    expect(webglState.instances).toHaveLength(0)
  })

  it('pairs demoteForMove with restoreAfterMove around a host reparenting', () => {
    registerPane('leaf-1')
    const firstAddon = webglState.instances[0]

    renderer.demoteForMove('leaf-1')
    expect(firstAddon.disposed).toBe(true)
    expect(modeOf('leaf-1')).toBe('dom')

    renderer.restoreAfterMove('leaf-1')
    expect(modeOf('leaf-1')).toBe('webgl')
    expect(webglState.instances).toHaveLength(2) // fresh addon after the move

    // The pairing is one-shot: a stray restore does not stack promotions.
    renderer.restoreAfterMove('leaf-1')
    expect(webglState.instances).toHaveLength(2)
  })

  it('does not promote on restoreAfterMove when the pane was not promoted before the move', () => {
    registerPanes(WEBGL_BUDGET + 1) // leaf-1 sits on the DOM renderer
    const before = webglState.instances.length

    renderer.demoteForMove('leaf-1')
    renderer.restoreAfterMove('leaf-1')

    expect(modeOf('leaf-1')).toBe('dom')
    expect(webglState.instances).toHaveLength(before)
  })

  it('clears the context-loss exclusion through unregister + re-register (respawn path)', () => {
    registerPane('leaf-1')
    webglState.instances[0].lossHandler?.()
    expect(modeOf('leaf-1')).toBe('dom')

    renderer.unregister('leaf-1')
    registerPane('leaf-1')

    expect(modeOf('leaf-1')).toBe('webgl')
    expect(livingAddonCount()).toBe(1)
  })

  it('skips store updates for panes without a record and resets cleanly for tests', () => {
    const term = createMockTerminal()
    // No store record seeded: registration must not throw.
    expect(() => renderer.register('untracked', term as unknown as Terminal)).not.toThrow()
    expect(webglState.instances).toHaveLength(1)

    renderer._resetForTesting()
    expect(webglState.instances[0].disposed).toBe(true)

    // Fresh state after reset: the same leaf registers and promotes again.
    registerPane('untracked')
    expect(livingAddonCount()).toBe(1)
  })
})
