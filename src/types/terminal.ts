/**
 * Terminal grid type model.
 *
 * Serializable state for the embedded terminal pivot (ADR-016): the recursive
 * split-tree layout and per-leaf pane records owned by `useTerminalStore`.
 * Live, non-serializable objects (xterm `Terminal`, addons, the output
 * Channel) belong to `TerminalPaneController`, never to these types.
 */

import type { PaneId } from './generated'

// Persisted layout schema (design Section 9) re-exported through this barrel.
export type { PersistedLayoutV1, PersistedNode } from '../utils/terminalLayout'

// ---------------------------------------------------------------------------
// Split tree
// ---------------------------------------------------------------------------

/** Split orientation. `row`: children sit side by side. `column`: stacked. */
export type SplitDirection = 'row' | 'column'

/** A node in the recursive layout tree: either a split or a pane leaf. */
export type LayoutNode = SplitNode | LeafNode

/** An internal node holding two or more children along one direction. */
export interface SplitNode {
  type: 'split'
  /** Stable Vue key. Runtime-only: regenerated on restore. */
  nodeId: string
  direction: SplitDirection
  /** Percentages, parallel to `children`. */
  sizes: number[]
  children: LayoutNode[]
}

/** A leaf node referencing one pane record by its leaf id. */
export interface LeafNode {
  type: 'leaf'
  /** Stable Vue key and `PaneRecord` lookup key. Regenerated on restore. */
  leafId: string
}

// ---------------------------------------------------------------------------
// Pane state
// ---------------------------------------------------------------------------

/** Lifecycle status of a pane leaf. */
export type PaneStatus = 'placeholder' | 'spawning' | 'running' | 'exited' | 'error'

/** Active xterm renderer for a pane: WebGL addon or the DOM fallback. */
export type RendererMode = 'webgl' | 'dom'

/**
 * What a pane spawns: the inputs that flow into `SpawnConfig`.
 *
 * Persisted with the layout (minus `resumeSessionId`, which is point-in-time
 * and never replayed across restarts).
 */
export interface PaneBinding {
  /** Working directory for the spawned `claude` process (`SpawnConfig.cwd`). */
  projectPath: string
  /** Isolated config dir (`SpawnConfig.config_dir`); null for the default. */
  configDir: string | null
  /** Session to resume on the initial spawn only; never reused on respawn. */
  resumeSessionId: string | null
  /**
   * RESERVED, always `null` this milestone (design Key Decision 4): the
   * pinned pty-core `SpawnConfig` carries no model field, and model choice is
   * handled by the Claude Code TUI's own `/model` command. The field stays in
   * bindings and the persisted layout schema so a future pty-core amendment
   * is non-breaking.
   */
  model: string | null
}

/** Serializable runtime record for one pane leaf, keyed by `leafId`. */
export interface PaneRecord {
  leafId: string
  /** Backend pane handle; set once spawned, null before and after. */
  paneId: PaneId | null
  status: PaneStatus
  binding: PaneBinding
  /** Display label resolved at creation time. */
  projectName: string
  /** Exit code from the `claudius:pty:exit` event; null while running or unknown. */
  exitCode: number | null
  /** Typed IPC error message backing the `error` overlay state. */
  errorMessage: string | null
  rendererMode: RendererMode
  /** Restore-time stale-project flag (R-006.3): bound cwd no longer exists. */
  cwdMissing: boolean
}
