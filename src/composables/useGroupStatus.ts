// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Execution status of a single session. */
export type SessionStatus = 'idle' | 'running' | 'done' | 'error'

/** Aggregate status for a group of sessions (context in UI terminology). */
export interface GroupStatus {
  priority: SessionStatus
  errorCount: number
  runningCount: number
  doneCount: number
}

// ---------------------------------------------------------------------------
// Pure function — fully testable without Vue or store dependencies
// ---------------------------------------------------------------------------

const IDLE_STATUS: GroupStatus = Object.freeze({
  priority: 'idle',
  errorCount: 0,
  runningCount: 0,
  doneCount: 0,
})

/**
 * Compute aggregate status from a list of individual session states.
 *
 * Priority cascade: error > running > done > idle.
 * Returns counts for each non-idle state and the highest priority.
 */
export function computeAggregateStatus(sessionStates: SessionStatus[]): GroupStatus {
  if (sessionStates.length === 0) {
    return { ...IDLE_STATUS }
  }

  let errorCount = 0
  let runningCount = 0
  let doneCount = 0

  for (const state of sessionStates) {
    switch (state) {
      case 'error':
        errorCount++
        break
      case 'running':
        runningCount++
        break
      case 'done':
        doneCount++
        break
      // 'idle' — no count tracked
    }
  }

  // Priority cascade: error > running > done > idle
  let priority: SessionStatus = 'idle'
  if (doneCount > 0) priority = 'done'
  if (runningCount > 0) priority = 'running'
  if (errorCount > 0) priority = 'error'

  return { priority, errorCount, runningCount, doneCount }
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

/**
 * Composable for computing per-group (context) aggregate session status.
 *
 * Static-idle since the headless execution backend was removed: there is
 * no live execution feed, so every group resolves to the idle aggregate.
 * The pure `computeAggregateStatus()` contract is unchanged; a future
 * live feed (PTY panes / JSONL tailing) will resolve real statuses
 * through this same composable.
 */
export function useGroupStatus() {
  /**
   * Get the aggregate status for a group (context).
   *
   * @param _groupId - The group ID (a UUID or '__ungrouped__')
   * @returns The idle GroupStatus aggregate (no live execution feed exists)
   */
  function getGroupStatus(_groupId: string): GroupStatus {
    return computeAggregateStatus([])
  }

  return {
    getGroupStatus,
  }
}
