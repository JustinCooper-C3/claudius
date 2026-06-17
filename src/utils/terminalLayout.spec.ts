import { describe, it, expect } from 'vitest'

import {
  materializeLayout,
  parsePersistedLayout,
  projectNameFromPath,
  serializeLayout,
} from './terminalLayout'
import { makeLayoutTree, makePaneBinding } from '@/test/factories'

import type { PersistedLayoutV1, PersistedNode } from './terminalLayout'
import type { LayoutNode } from '@/types/terminal'

/**
 * Builds the canonical fixture: a row split holding leaf `a` beside a column
 * split of leaves `b` and `c`, with distinct bindings per leaf.
 */
function makeFixtureTree() {
  const { root, panes } = makeLayoutTree(['row', 'a', ['column', 'b', 'c']])
  const recordA = panes.get('a')
  const recordB = panes.get('b')
  const recordC = panes.get('c')
  if (!recordA || !recordB || !recordC) throw new Error('fixture leaves missing')

  recordA.binding = makePaneBinding({ projectPath: 'C:/dev/claudius' })
  recordB.binding = makePaneBinding({
    projectPath: 'D:/projects/sibling-project',
    configDir: 'C:/users/example/.claude-sibling',
    resumeSessionId: 'sess-resume-1',
  })
  recordC.binding = makePaneBinding({ projectPath: 'C:/dev/example-app' })
  return { root, panes }
}

/** Collects leaf bindings in depth-first order from a persisted tree. */
function persistedLeafPaths(node: PersistedNode | null, out: string[] = []): string[] {
  if (node === null) return out
  if (node.type === 'leaf') {
    out.push(node.binding.projectPath)
    return out
  }
  for (const child of node.children) persistedLeafPaths(child, out)
  return out
}

describe('serializeLayout', () => {
  it('captures version, directions, sizes, ordering, and leaf bindings', () => {
    const { root, panes } = makeFixtureTree()
    const persisted = serializeLayout(root, panes)

    expect(persisted.version).toBe(1)
    const persistedRoot = persisted.root
    if (persistedRoot?.type !== 'split') throw new Error('expected split root')
    expect(persistedRoot.direction).toBe('row')
    expect(persistedRoot.sizes).toEqual([50, 50])

    const [leafA, inner] = persistedRoot.children
    if (leafA.type !== 'leaf' || inner.type !== 'split') throw new Error('bad shape')
    expect(leafA.binding).toEqual({ projectPath: 'C:/dev/claudius', configDir: null, model: null })
    expect(inner.direction).toBe('column')
    expect(persistedLeafPaths(persistedRoot)).toEqual([
      'C:/dev/claudius',
      'D:/projects/sibling-project',
      'C:/dev/example-app',
    ])
  })

  it('excludes resumeSessionId and runtime-only fields from persisted leaves', () => {
    const { root, panes } = makeFixtureTree()
    const persisted = serializeLayout(root, panes)
    const persistedRoot = persisted.root
    if (persistedRoot?.type !== 'split') throw new Error('expected split root')
    const inner = persistedRoot.children[1]
    if (inner.type !== 'split') throw new Error('expected inner split')
    const leafB = inner.children[0]
    if (leafB.type !== 'leaf') throw new Error('expected leaf')

    // The resume-bound leaf persists without its resume id (point-in-time).
    expect(leafB.binding).toEqual({
      projectPath: 'D:/projects/sibling-project',
      configDir: 'C:/users/example/.claude-sibling',
      model: null,
    })
    expect(leafB).not.toHaveProperty('binding.resumeSessionId')
    // Runtime-only fields never serialize.
    expect(leafB).not.toHaveProperty('leafId')
    expect(leafB).not.toHaveProperty('paneId')
    expect(leafB).not.toHaveProperty('status')
    expect(persistedRoot).not.toHaveProperty('nodeId')
  })

  it('serializes a null root as an empty layout', () => {
    expect(serializeLayout(null, new Map())).toEqual({ version: 1, root: null })
  })

  it('throws when a leaf has no matching pane record (store invariant)', () => {
    const orphan: LayoutNode = { type: 'leaf', leafId: 'ghost' }
    expect(() => serializeLayout(orphan, new Map())).toThrow(/ghost/)
  })
})

describe('parsePersistedLayout', () => {
  const validLeaf: PersistedNode = {
    type: 'leaf',
    binding: { projectPath: 'C:/dev/claudius', configDir: null, model: null },
  }
  const valid: PersistedLayoutV1 = {
    version: 1,
    root: { type: 'split', direction: 'row', sizes: [60, 40], children: [validLeaf, validLeaf] },
  }

  it('returns the sanitized layout for valid input and accepts a null root', () => {
    expect(parsePersistedLayout(valid)).toEqual(valid)
    expect(parsePersistedLayout({ version: 1, root: null })).toEqual({ version: 1, root: null })
  })

  it('returns null for non-object and wrong-version inputs', () => {
    expect(parsePersistedLayout(null)).toBeNull()
    expect(parsePersistedLayout('layout')).toBeNull()
    expect(parsePersistedLayout([])).toBeNull()
    expect(parsePersistedLayout({ version: 2, root: null })).toBeNull()
    expect(parsePersistedLayout({ version: '1', root: null })).toBeNull()
    expect(parsePersistedLayout({ version: 1 })).toBeNull() // root key missing
  })

  it('returns null on malformed split shapes', () => {
    const split = (overrides: Record<string, unknown>) =>
      parsePersistedLayout({
        version: 1,
        root: {
          type: 'split',
          direction: 'row',
          sizes: [50, 50],
          children: [validLeaf, validLeaf],
          ...overrides,
        },
      })

    expect(split({ direction: 'diagonal' })).toBeNull()
    expect(split({ sizes: [100] })).toBeNull() // size/child count mismatch
    expect(split({ sizes: [], children: [] })).toBeNull() // empty children
    expect(split({ sizes: [Number.NaN, 50] })).toBeNull()
    expect(split({ sizes: [Number.POSITIVE_INFINITY, 50] })).toBeNull()
    expect(split({ children: [validLeaf, { type: 'leaf' }] })).toBeNull() // bad nested child
  })

  it('returns null on malformed leaf bindings and unknown node types', () => {
    const leaf = (binding: unknown) =>
      parsePersistedLayout({ version: 1, root: { type: 'leaf', binding } })

    expect(leaf({ projectPath: '', configDir: null, model: null })).toBeNull()
    expect(leaf({ projectPath: 42, configDir: null, model: null })).toBeNull()
    expect(leaf({ projectPath: 'C:/dev', configDir: 7, model: null })).toBeNull()
    expect(leaf({ projectPath: 'C:/dev', configDir: null, model: 7 })).toBeNull()
    expect(leaf(null)).toBeNull()
    expect(parsePersistedLayout({ version: 1, root: { type: 'tab' } })).toBeNull()
  })
})

describe('materializeLayout', () => {
  it('produces placeholder records with regenerated ids and no resume id (R-006.2)', () => {
    const { root, panes } = makeFixtureTree()
    const materialized = materializeLayout(serializeLayout(root, panes))

    expect(materialized.panes.size).toBe(3)
    const originalIds = new Set(panes.keys())
    for (const [leafId, record] of materialized.panes) {
      expect(originalIds.has(leafId)).toBe(false) // ids regenerate
      expect(record.leafId).toBe(leafId)
      expect(record.status).toBe('placeholder')
      expect(record.paneId).toBeNull()
      expect(record.binding.resumeSessionId).toBeNull()
      expect(record.exitCode).toBeNull()
      expect(record.errorMessage).toBeNull()
      expect(record.cwdMissing).toBe(false)
      expect(record.projectName).toBe(projectNameFromPath(record.binding.projectPath))
    }
  })

  it('materializes a null root as the empty grid', () => {
    const materialized = materializeLayout({ version: 1, root: null })
    expect(materialized.root).toBeNull()
    expect(materialized.panes.size).toBe(0)
  })
})

describe('round-trip (R-006.5)', () => {
  it('serialize -> JSON -> parse -> materialize preserves structure, order, bindings, sizes', () => {
    const { root, panes } = makeFixtureTree()
    if (root === null || root.type !== 'split') throw new Error('bad fixture')
    root.sizes = [33.333, 66.667]

    const raw: unknown = JSON.parse(JSON.stringify(serializeLayout(root, panes)))
    const parsed = parsePersistedLayout(raw)
    expect(parsed).not.toBeNull()
    if (parsed === null) return
    const materialized = materializeLayout(parsed)

    function assertSameShape(live: LayoutNode, original: LayoutNode): void {
      expect(live.type).toBe(original.type)
      if (live.type === 'split' && original.type === 'split') {
        expect(live.direction).toBe(original.direction)
        expect(live.sizes).toHaveLength(original.sizes.length)
        live.sizes.forEach((size, i) => {
          expect(Math.abs(size - original.sizes[i])).toBeLessThanOrEqual(0.01)
        })
        expect(live.children).toHaveLength(original.children.length)
        live.children.forEach((child, i) => {
          assertSameShape(child, original.children[i])
        })
      }
      if (live.type === 'leaf' && original.type === 'leaf') {
        const liveBinding = materialized.panes.get(live.leafId)?.binding
        const originalBinding = panes.get(original.leafId)?.binding
        expect(liveBinding?.projectPath).toBe(originalBinding?.projectPath)
        expect(liveBinding?.configDir).toBe(originalBinding?.configDir)
        expect(liveBinding?.model).toBe(originalBinding?.model)
      }
    }

    expect(materialized.root).not.toBeNull()
    if (materialized.root !== null) assertSameShape(materialized.root, root)
  })
})

describe('projectNameFromPath', () => {
  it('derives the last path segment across separators and trailing slashes', () => {
    expect(projectNameFromPath('C:\\Development\\claudius')).toBe('claudius')
    expect(projectNameFromPath('/home/user/sibling-project')).toBe('sibling-project')
    expect(projectNameFromPath('C:/dev/example-app/')).toBe('example-app')
    expect(projectNameFromPath('claudius')).toBe('claudius')
  })
})
