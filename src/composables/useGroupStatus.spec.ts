import { describe, it, expect } from 'vitest'
import { computeAggregateStatus, useGroupStatus } from './useGroupStatus'

// ---------------------------------------------------------------------------
// computeAggregateStatus — pure function tests
// ---------------------------------------------------------------------------

describe('computeAggregateStatus', () => {
  it('returns idle with all counts 0 for an empty session list', () => {
    const result = computeAggregateStatus([])
    expect(result).toEqual({
      priority: 'idle',
      errorCount: 0,
      runningCount: 0,
      doneCount: 0,
    })
  })

  it('returns idle when all sessions are idle', () => {
    const result = computeAggregateStatus(['idle', 'idle', 'idle'])
    expect(result).toEqual({
      priority: 'idle',
      errorCount: 0,
      runningCount: 0,
      doneCount: 0,
    })
  })

  it('returns done with correct count when only done sessions exist', () => {
    const result = computeAggregateStatus(['done', 'done', 'done'])
    expect(result).toEqual({
      priority: 'done',
      errorCount: 0,
      runningCount: 0,
      doneCount: 3,
    })
  })

  it('returns done for a single done session', () => {
    const result = computeAggregateStatus(['done'])
    expect(result).toEqual({
      priority: 'done',
      errorCount: 0,
      runningCount: 0,
      doneCount: 1,
    })
  })

  it('returns running when all sessions are running', () => {
    const result = computeAggregateStatus(['running', 'running'])
    expect(result).toEqual({
      priority: 'running',
      errorCount: 0,
      runningCount: 2,
      doneCount: 0,
    })
  })

  it('returns running priority for mix of running and done', () => {
    const result = computeAggregateStatus(['running', 'done', 'done'])
    expect(result).toEqual({
      priority: 'running',
      errorCount: 0,
      runningCount: 1,
      doneCount: 2,
    })
  })

  it('returns error priority for a single error session', () => {
    const result = computeAggregateStatus(['error'])
    expect(result).toEqual({
      priority: 'error',
      errorCount: 1,
      runningCount: 0,
      doneCount: 0,
    })
  })

  it('returns error priority for mix of error, running, and done', () => {
    const result = computeAggregateStatus(['error', 'running', 'done', 'idle'])
    expect(result).toEqual({
      priority: 'error',
      errorCount: 1,
      runningCount: 1,
      doneCount: 1,
    })
  })

  it('counts multiple errors correctly', () => {
    const result = computeAggregateStatus(['error', 'error', 'running'])
    expect(result).toEqual({
      priority: 'error',
      errorCount: 2,
      runningCount: 1,
      doneCount: 0,
    })
  })

  it('returns a fresh object (not a shared reference)', () => {
    const a = computeAggregateStatus([])
    const b = computeAggregateStatus([])
    expect(a).toEqual(b)
    expect(a).not.toBe(b)
  })
})

// ---------------------------------------------------------------------------
// useGroupStatus composable — static idle (no live execution feed)
// ---------------------------------------------------------------------------

describe('useGroupStatus — getGroupStatus', () => {
  it('returns the idle aggregate for any group ID', () => {
    const { getGroupStatus } = useGroupStatus()

    const result = getGroupStatus('some-group-id')
    expect(result).toEqual({
      priority: 'idle',
      errorCount: 0,
      runningCount: 0,
      doneCount: 0,
    })
  })

  it('returns idle for the "all" group', () => {
    const { getGroupStatus } = useGroupStatus()

    expect(getGroupStatus('all')).toEqual({
      priority: 'idle',
      errorCount: 0,
      runningCount: 0,
      doneCount: 0,
    })
  })

  it('returns idle for the "__ungrouped__" group', () => {
    const { getGroupStatus } = useGroupStatus()

    expect(getGroupStatus('__ungrouped__')).toEqual({
      priority: 'idle',
      errorCount: 0,
      runningCount: 0,
      doneCount: 0,
    })
  })
})
