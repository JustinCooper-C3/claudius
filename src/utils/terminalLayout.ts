/**
 * Terminal grid layout persistence schema, v1 (design Section 9).
 *
 * Pure schema module: no Vue, no IPC imports. The store owns the settings
 * IPC round trip (key `terminalLayout`) and the `terminal:layout` logging;
 * this module only serializes, validates, and materializes.
 *
 * Persisted: split directions, child ordering, sizes, and each leaf's
 * binding (`projectPath`, `configDir`, reserved `model`). NOT persisted:
 * runtime-only fields (`paneId`, `status`, node/leaf ids, which regenerate on
 * materialize) and `resumeSessionId` (resume is point-in-time; replaying it
 * after a restart would silently fork stale history).
 */

import type { LayoutNode, PaneRecord, SplitDirection } from '@/types/terminal'

// ---------------------------------------------------------------------------
// Persisted schema (v1)
// ---------------------------------------------------------------------------

/** A node in the persisted layout tree. */
export type PersistedNode =
  | {
      type: 'split'
      direction: SplitDirection
      sizes: number[]
      children: PersistedNode[]
    }
  | {
      type: 'leaf'
      binding: {
        projectPath: string
        configDir: string | null
        /** Reserved, always null this milestone (design Key Decision 4). */
        model: string | null
      }
    }

/** Versioned persisted layout. Unknown versions fall back to the empty grid. */
export interface PersistedLayoutV1 {
  version: 1
  root: PersistedNode | null
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Derives a display label from the last path segment of a project path.
 *
 * Exported so `useTerminalStore` derives `addLeaf`/`splitLeaf` display names
 * with the exact same rule `materializeLayout` applies on restore.
 */
export function projectNameFromPath(projectPath: string): string {
  const segments = projectPath.split(/[\\/]/).filter((s) => s.length > 0)
  return segments[segments.length - 1] ?? projectPath
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Validates one persisted node, returning a sanitized copy or null. */
function parseNode(raw: unknown): PersistedNode | null {
  if (!isRecord(raw)) return null

  if (raw.type === 'split') {
    if (raw.direction !== 'row' && raw.direction !== 'column') return null
    const { sizes, children } = raw
    if (!Array.isArray(sizes) || !Array.isArray(children)) return null
    if (sizes.length !== children.length || children.length === 0) return null
    if (!sizes.every((s) => typeof s === 'number' && Number.isFinite(s))) return null

    const parsedChildren: PersistedNode[] = []
    for (const child of children) {
      const parsed = parseNode(child)
      if (parsed === null) return null
      parsedChildren.push(parsed)
    }
    return {
      type: 'split',
      direction: raw.direction,
      sizes: sizes.map((s) => s as number),
      children: parsedChildren,
    }
  }

  if (raw.type === 'leaf') {
    const binding = raw.binding
    if (!isRecord(binding)) return null
    const { projectPath, configDir, model } = binding
    if (typeof projectPath !== 'string' || projectPath.length === 0) return null
    if (configDir !== null && typeof configDir !== 'string') return null
    if (model !== null && typeof model !== 'string') return null
    return { type: 'leaf', binding: { projectPath, configDir, model } }
  }

  return null
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Serializes the live layout tree into the persisted v1 schema (R-006.1).
 *
 * Throws if a leaf has no matching pane record (a store invariant violation);
 * the store catches persist failures and logs them without blocking UI.
 */
export function serializeLayout(
  root: LayoutNode | null,
  panes: Map<string, PaneRecord>,
): PersistedLayoutV1 {
  function serializeNode(node: LayoutNode): PersistedNode {
    if (node.type === 'split') {
      return {
        type: 'split',
        direction: node.direction,
        sizes: [...node.sizes],
        children: node.children.map(serializeNode),
      }
    }
    const record = panes.get(node.leafId)
    if (record === undefined) {
      throw new Error(`serializeLayout: no pane record for leaf ${node.leafId}`)
    }
    const { projectPath, configDir, model } = record.binding
    // resumeSessionId deliberately excluded: never replayed across restarts.
    return { type: 'leaf', binding: { projectPath, configDir, model } }
  }

  return { version: 1, root: root === null ? null : serializeNode(root) }
}

/**
 * Structurally validates raw persisted data (R-006.4).
 *
 * Returns a sanitized `PersistedLayoutV1` or `null` on ANY schema violation
 * (wrong version, malformed shape, non-finite or count-mismatched sizes,
 * empty project paths). `null` is the caller's signal to fall back to the
 * empty grid with a warning.
 */
export function parsePersistedLayout(raw: unknown): PersistedLayoutV1 | null {
  if (!isRecord(raw)) return null
  if (raw.version !== 1) return null
  if (!('root' in raw)) return null
  if (raw.root === null) return { version: 1, root: null }

  const root = parseNode(raw.root)
  if (root === null) return null
  return { version: 1, root }
}

/**
 * Materializes a parsed layout into live store state (R-006.2).
 *
 * Node and leaf ids regenerate; every leaf becomes a `'placeholder'` pane
 * record with a fresh-session binding (`resumeSessionId: null`). `cwdMissing`
 * marking happens later in the store against the stale-project registry.
 */
export function materializeLayout(p: PersistedLayoutV1): {
  root: LayoutNode | null
  panes: Map<string, PaneRecord>
} {
  const panes = new Map<string, PaneRecord>()

  function materializeNode(node: PersistedNode): LayoutNode {
    if (node.type === 'split') {
      return {
        type: 'split',
        nodeId: crypto.randomUUID(),
        direction: node.direction,
        sizes: [...node.sizes],
        children: node.children.map(materializeNode),
      }
    }
    const leafId = crypto.randomUUID()
    panes.set(leafId, {
      leafId,
      paneId: null,
      status: 'placeholder',
      binding: {
        projectPath: node.binding.projectPath,
        configDir: node.binding.configDir,
        resumeSessionId: null,
        model: node.binding.model,
      },
      projectName: projectNameFromPath(node.binding.projectPath),
      exitCode: null,
      errorMessage: null,
      rendererMode: 'dom',
      cwdMissing: false,
    })
    return { type: 'leaf', leafId }
  }

  return { root: p.root === null ? null : materializeNode(p.root), panes }
}
