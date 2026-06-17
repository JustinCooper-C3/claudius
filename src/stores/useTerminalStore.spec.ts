import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import { useTerminalStore } from './useTerminalStore'
import { makeLayoutTree, makePaneBinding, makeProject } from '@/test/factories'

import type { LayoutNode, SplitNode } from '@/types/terminal'

// Mock Tauri event API (used by the logger's emit; asserted for warn logs)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Boundary mocks: settings persistence and the stale-project registry
vi.mock('@/ipc/settings', () => ({
  invokeGetSetting: vi.fn().mockResolvedValue(null),
  invokeSaveSetting: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/ipc/browser', () => ({
  invokeListStaleProjects: vi.fn().mockResolvedValue([]),
}))

import { emit } from '@tauri-apps/api/event'
import { invokeListStaleProjects } from '@/ipc/browser'
import { invokeGetSetting, invokeSaveSetting } from '@/ipc/settings'

const mockEmit = vi.mocked(emit)
const mockGetSetting = vi.mocked(invokeGetSetting)
const mockSaveSetting = vi.mocked(invokeSaveSetting)
const mockListStale = vi.mocked(invokeListStaleProjects)

function asSplit(node: LayoutNode | null): SplitNode {
  if (node === null || node.type !== 'split') throw new Error('expected a split node')
  return node
}

/** Seeds the store with a factory-built tree and matching pane records. */
function seedTree(
  store: ReturnType<typeof useTerminalStore>,
  shape: Parameters<typeof makeLayoutTree>[0],
) {
  const { root, panes } = makeLayoutTree(shape)
  store.root = root
  store.panes = panes
  store.focusedLeafId = store.leafIdsInOrder[0] ?? null
}

/** Asserts a warn-level log entry was emitted for the given module. */
function expectWarnLog(module: string): void {
  expect(mockEmit).toHaveBeenCalledWith(
    'claudius:log:entry',
    expect.objectContaining({ level: 'warn', module }),
  )
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  mockGetSetting.mockResolvedValue(null)
  mockSaveSetting.mockResolvedValue(undefined)
  mockListStale.mockResolvedValue([])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useTerminalStore — addLeaf', () => {
  it('makes the first leaf the root with a focused spawning record', () => {
    const store = useTerminalStore()
    const leafId = store.addLeaf(makePaneBinding({ projectPath: 'C:/dev/claudius' }))

    expect(store.root).toEqual({ type: 'leaf', leafId })
    expect(store.focusedLeafId).toBe(leafId)
    const record = store.panes.get(leafId)
    expect(record?.status).toBe('spawning')
    expect(record?.paneId).toBeNull()
    expect(record?.projectName).toBe('claudius')
  })

  it('wraps a single-leaf root into a 50/50 row split and focuses the new leaf', () => {
    const store = useTerminalStore()
    const first = store.addLeaf(makePaneBinding())
    const second = store.addLeaf(makePaneBinding())

    const root = asSplit(store.root)
    expect(root.direction).toBe('row')
    expect(root.sizes).toEqual([50, 50])
    expect(store.leafIdsInOrder).toEqual([first, second])
    expect(store.focusedLeafId).toBe(second)
  })

  it('anchors the new leaf beside the focused leaf in an existing split', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b', 'c'])
    store.focusedLeafId = 'b'

    const added = store.addLeaf(makePaneBinding())

    expect(store.leafIdsInOrder).toEqual(['a', 'b', added, 'c'])
    expect(store.focusedLeafId).toBe(added)
  })
})

describe('useTerminalStore — splitLeaf', () => {
  it('inserts a same-direction sibling after the source at half its size', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b'])

    const newLeaf = store.splitLeaf('a', 'row', makePaneBinding())

    const root = asSplit(store.root)
    expect(store.leafIdsInOrder).toEqual(['a', newLeaf, 'b'])
    expect(root.sizes).toEqual([25, 25, 50])
  })

  it('wraps the leaf in a new 50/50 split on a direction change, keeping sibling nodes intact (R-002.2)', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b'])
    const rootBefore = asSplit(store.root)
    const leafA = rootBefore.children[0]
    const leafB = rootBefore.children[1]

    const newLeaf = store.splitLeaf('a', 'column', makePaneBinding())

    const root = asSplit(store.root)
    expect(root).toBe(rootBefore) // root mutated in place, not replaced
    expect(root.children[1]).toBe(leafB) // untouched sibling keeps its node
    const wrapped = asSplit(root.children[0])
    expect(wrapped.direction).toBe('column')
    expect(wrapped.sizes).toEqual([50, 50])
    expect(wrapped.children[0]).toBe(leafA) // source leaf node survives the wrap
    expect(wrapped.children[1]).toEqual({ type: 'leaf', leafId: newLeaf })
  })

  it('wraps a single-leaf root when splitting it', () => {
    const store = useTerminalStore()
    const first = store.addLeaf(makePaneBinding())

    const second = store.splitLeaf(first, 'column', makePaneBinding())

    const root = asSplit(store.root)
    expect(root.direction).toBe('column')
    expect(store.leafIdsInOrder).toEqual([first, second])
  })

  it('creates a spawning record and moves focus to the new leaf', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b'])
    store.focusedLeafId = 'a'

    const newLeaf = store.splitLeaf('a', 'row', makePaneBinding({ projectPath: 'D:/projects/sibling-project' }))

    expect(newLeaf).not.toBeNull()
    if (newLeaf === null) return
    expect(store.panes.get(newLeaf)?.status).toBe('spawning')
    expect(store.panes.get(newLeaf)?.projectName).toBe('sibling-project')
    expect(store.focusedLeafId).toBe(newLeaf)
  })

  it('returns null for an unknown source leaf without mutating or persisting', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b'])
    mockSaveSetting.mockClear()

    expect(store.splitLeaf('ghost', 'row', makePaneBinding())).toBeNull()
    expect(store.leafIdsInOrder).toEqual(['a', 'b'])
    expect(mockSaveSetting).not.toHaveBeenCalled()
  })
})

describe('useTerminalStore — removeLeaf', () => {
  it('redistributes freed space proportionally among siblings', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b', 'c'])
    asSplit(store.root).sizes = [25, 25, 50]

    store.removeLeaf('c')

    expect(asSplit(store.root).sizes).toEqual([50, 50])
    expect(store.leafIdsInOrder).toEqual(['a', 'b'])
    expect(store.panes.has('c')).toBe(false)
  })

  it('collapses single-child splits into their child, preserving the child node', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', ['column', 'b', 'c']])
    const inner = asSplit(asSplit(store.root).children[1])
    const leafC = inner.children[1]

    store.removeLeaf('b')

    const root = asSplit(store.root)
    expect(root.children[1]).toBe(leafC) // collapsed split replaced by its child
    expect(store.leafIdsInOrder).toEqual(['a', 'c'])
  })

  it('transfers focus deterministically: same index, else previous (R-002.6)', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b', 'c'])

    store.focusedLeafId = 'b'
    store.removeLeaf('b')
    expect(store.focusedLeafId).toBe('c') // leaf now at the closed leaf's index

    store.removeLeaf('c')
    expect(store.focusedLeafId).toBe('a') // no same-index leaf, fall back to previous
  })

  it('keeps focus when a non-focused leaf is removed', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b'])
    store.focusedLeafId = 'a'

    store.removeLeaf('b')
    expect(store.focusedLeafId).toBe('a')
  })

  it('reaches the empty state when the last leaf closes', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b'])
    store.removeLeaf('a')
    store.removeLeaf('b')

    expect(store.root).toBeNull()
    expect(store.focusedLeafId).toBeNull()
    expect(store.paneCount).toBe(0)
  })

  it('ignores unknown leaf ids without persisting', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b'])
    mockSaveSetting.mockClear()

    store.removeLeaf('ghost')
    expect(store.leafIdsInOrder).toEqual(['a', 'b'])
    expect(mockSaveSetting).not.toHaveBeenCalled()
  })
})

describe('useTerminalStore — setSizes and focusLeaf', () => {
  it('applies splitter sizes to the matching split node', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b'])
    const nodeId = asSplit(store.root).nodeId

    store.setSizes(nodeId, [70, 30])
    expect(asSplit(store.root).sizes).toEqual([70, 30])
  })

  it('ignores unknown nodes and mismatched size counts', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b'])
    const nodeId = asSplit(store.root).nodeId
    const before = [...asSplit(store.root).sizes]

    store.setSizes('ghost-node', [70, 30])
    store.setSizes(nodeId, [100])
    expect(asSplit(store.root).sizes).toEqual(before)
  })

  it('moves focus with focusLeaf and ignores unknown leaves', () => {
    const store = useTerminalStore()
    seedTree(store, ['row', 'a', 'b'])
    store.focusLeaf('b')
    expect(store.focusedLeafId).toBe('b')
    expect(store.focusedPane?.leafId).toBe('b')

    store.focusLeaf('ghost')
    expect(store.focusedLeafId).toBe('b')
  })
})

describe('useTerminalStore — soft warning (R-002.7)', () => {
  function addPanes(store: ReturnType<typeof useTerminalStore>, count: number): void {
    for (let i = 0; i < count; i++) store.addLeaf(makePaneBinding())
  }

  it('shows once the pane count exceeds 12', () => {
    const store = useTerminalStore()
    addPanes(store, 12)
    expect(store.showSoftWarning).toBe(false)

    store.addLeaf(makePaneBinding())
    expect(store.paneCount).toBe(13)
    expect(store.showSoftWarning).toBe(true)
  })

  it('hides on dismissal without capping pane creation', () => {
    const store = useTerminalStore()
    addPanes(store, 13)
    store.dismissWarning()
    expect(store.showSoftWarning).toBe(false)

    store.addLeaf(makePaneBinding()) // 14: still no hard cap, still dismissed
    expect(store.paneCount).toBe(14)
    expect(store.showSoftWarning).toBe(false)
  })

  it('re-arms when the count crosses back above 12', () => {
    const store = useTerminalStore()
    addPanes(store, 13)
    store.dismissWarning()

    store.removeLeaf(store.leafIdsInOrder[0])
    expect(store.paneCount).toBe(12)
    expect(store.showSoftWarning).toBe(false)

    store.addLeaf(makePaneBinding())
    expect(store.showSoftWarning).toBe(true)
  })
})

describe('useTerminalStore — pane record actions (R-007.5)', () => {
  it('bindSpawned marks the pane running and clears stale failure state', () => {
    const store = useTerminalStore()
    const leafId = store.addLeaf(makePaneBinding())
    store.markError(leafId, 'previous failure')

    store.bindSpawned(leafId, 'pane-1')

    const record = store.panes.get(leafId)
    expect(record?.status).toBe('running')
    expect(record?.paneId).toBe('pane-1')
    expect(record?.errorMessage).toBeNull()
    expect(record?.exitCode).toBeNull()
    expect(record?.cwdMissing).toBe(false)
  })

  it('markExited resolves the pane by paneId and tolerates unknown ids', () => {
    const store = useTerminalStore()
    const leafId = store.addLeaf(makePaneBinding())
    store.bindSpawned(leafId, 'pane-1')

    store.markExited('pane-1', 137)
    const record = store.panes.get(leafId)
    expect(record?.status).toBe('exited')
    expect(record?.exitCode).toBe(137)
    expect(record?.paneId).toBeNull()

    expect(() => store.markExited('pane-unknown', 0)).not.toThrow()
    expectWarnLog('terminal:grid')
  })

  it('markError puts the leaf into the typed error state', () => {
    const store = useTerminalStore()
    const leafId = store.addLeaf(makePaneBinding())
    store.bindSpawned(leafId, 'pane-1')

    store.markError(leafId, 'spawn failed: cwd not found')

    const record = store.panes.get(leafId)
    expect(record?.status).toBe('error')
    expect(record?.errorMessage).toBe('spawn failed: cwd not found')
    expect(record?.paneId).toBeNull()
  })

  it('setRendererMode records the active renderer', () => {
    const store = useTerminalStore()
    const leafId = store.addLeaf(makePaneBinding())

    store.setRendererMode(leafId, 'webgl')
    expect(store.panes.get(leafId)?.rendererMode).toBe('webgl')

    store.setRendererMode(leafId, 'dom')
    expect(store.panes.get(leafId)?.rendererMode).toBe('dom')
  })

  it('resetForRespawn returns the pane to spawning with cleared exit/error state', () => {
    const store = useTerminalStore()
    const leafId = store.addLeaf(makePaneBinding())
    store.bindSpawned(leafId, 'pane-1')
    store.markExited('pane-1', 1)

    store.resetForRespawn(leafId)

    const record = store.panes.get(leafId)
    expect(record?.status).toBe('spawning')
    expect(record?.paneId).toBeNull()
    expect(record?.exitCode).toBeNull()
    expect(record?.errorMessage).toBeNull()
  })
})

describe('useTerminalStore — persistence triggers (R-006.1)', () => {
  it('persists immediately on add, split, and close', () => {
    const store = useTerminalStore()
    const first = store.addLeaf(makePaneBinding())
    expect(mockSaveSetting).toHaveBeenCalledTimes(1)
    expect(mockSaveSetting).toHaveBeenLastCalledWith(
      'terminalLayout',
      expect.objectContaining({ version: 1 }),
    )

    store.splitLeaf(first, 'row', makePaneBinding())
    expect(mockSaveSetting).toHaveBeenCalledTimes(2)

    store.removeLeaf(first)
    expect(mockSaveSetting).toHaveBeenCalledTimes(3)
  })

  it('debounces splitter-resize persists by 500 ms with one save per window', () => {
    vi.useFakeTimers()
    const store = useTerminalStore()
    store.addLeaf(makePaneBinding())
    store.addLeaf(makePaneBinding())
    const nodeId = asSplit(store.root).nodeId
    mockSaveSetting.mockClear()

    store.setSizes(nodeId, [60, 40])
    store.setSizes(nodeId, [70, 30])
    store.setSizes(nodeId, [80, 20])

    vi.advanceTimersByTime(499)
    expect(mockSaveSetting).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(mockSaveSetting).toHaveBeenCalledTimes(1)
  })

  it('lets an immediate persist supersede a pending debounced one', () => {
    vi.useFakeTimers()
    const store = useTerminalStore()
    store.addLeaf(makePaneBinding())
    store.addLeaf(makePaneBinding())
    const nodeId = asSplit(store.root).nodeId
    mockSaveSetting.mockClear()

    store.setSizes(nodeId, [60, 40])
    store.addLeaf(makePaneBinding()) // immediate persist cancels the timer

    expect(mockSaveSetting).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(600)
    expect(mockSaveSetting).toHaveBeenCalledTimes(1)
  })

  it('logs persist failures as warnings without blocking the mutation', async () => {
    const store = useTerminalStore()
    mockSaveSetting.mockRejectedValueOnce(new Error('db locked'))

    const leafId = store.addLeaf(makePaneBinding())
    await Promise.resolve()
    await Promise.resolve()

    expect(store.panes.get(leafId)).toBeDefined()
    expectWarnLog('terminal:layout')
  })
})

describe('useTerminalStore — restoreLayout (R-006.2/R-006.3/R-006.4)', () => {
  const persisted = {
    version: 1,
    root: {
      type: 'split',
      direction: 'row',
      sizes: [30, 70],
      children: [
        { type: 'leaf', binding: { projectPath: 'C:/dev/claudius', configDir: null, model: null } },
        {
          type: 'leaf',
          binding: { projectPath: 'D:/projects/sibling-project', configDir: 'C:/lens', model: null },
        },
      ],
    },
  }

  it('restores split structure and sizes as placeholder panes, focusing the first leaf', async () => {
    mockGetSetting.mockResolvedValueOnce(persisted)
    const store = useTerminalStore()

    await store.restoreLayout()

    expect(mockGetSetting).toHaveBeenCalledWith('terminalLayout')
    const root = asSplit(store.root)
    expect(root.direction).toBe('row')
    expect(root.sizes).toEqual([30, 70])
    expect(store.paneCount).toBe(2)
    for (const record of store.panes.values()) {
      expect(record.status).toBe('placeholder')
    }
    expect(store.focusedLeafId).toBe(store.leafIdsInOrder[0])
  })

  it('falls back to the empty grid when no layout is persisted', async () => {
    mockGetSetting.mockResolvedValueOnce(null)
    const store = useTerminalStore()

    await store.restoreLayout()
    expect(store.root).toBeNull()
    expect(store.paneCount).toBe(0)
  })

  it('falls back with a warning on schema-invalid data', async () => {
    mockGetSetting.mockResolvedValueOnce({ version: 99, root: { type: 'tab' } })
    const store = useTerminalStore()

    await store.restoreLayout()
    expect(store.root).toBeNull()
    expectWarnLog('terminal:layout')
  })

  it('falls back with a warning when the settings read fails', async () => {
    mockGetSetting.mockRejectedValueOnce(new Error('db unreadable'))
    const store = useTerminalStore()

    await expect(store.restoreLayout()).resolves.toBeUndefined()
    expect(store.root).toBeNull()
    expectWarnLog('terminal:layout')
  })

  it('only attempts the restore once', async () => {
    mockGetSetting.mockResolvedValue(persisted)
    const store = useTerminalStore()

    await store.restoreLayout()
    await store.restoreLayout()
    expect(mockGetSetting).toHaveBeenCalledTimes(1)
  })

  it('marks cwdMissing on leaves matching stale projects, case-insensitively (R-006.3)', async () => {
    mockGetSetting.mockResolvedValueOnce({
      version: 1,
      root: {
        type: 'split',
        direction: 'row',
        sizes: [50, 50],
        children: [
          {
            type: 'leaf',
            binding: { projectPath: 'c:\\Dev\\Claudius', configDir: null, model: null },
          },
          { type: 'leaf', binding: { projectPath: 'D:/projects/sibling-project', configDir: null, model: null } },
        ],
      },
    })
    mockListStale.mockResolvedValueOnce([makeProject({ canonical_path: 'C:/dev/claudius' })])
    const store = useTerminalStore()

    await store.restoreLayout()

    const records = [...store.panes.values()]
    const stale = records.find((r) => r.binding.projectPath === 'c:\\Dev\\Claudius')
    const fresh = records.find((r) => r.binding.projectPath === 'D:/projects/sibling-project')
    expect(stale?.cwdMissing).toBe(true)
    expect(fresh?.cwdMissing).toBe(false)
  })
})
