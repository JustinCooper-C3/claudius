import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { formatRelativeAge, formatRelativeAgeLong, formatActiveSpan } from './formatRelativeAge'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

describe('formatRelativeAge', () => {
  const NOW = new Date('2026-03-14T12:00:00.000Z').getTime()

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns "" for null input', () => {
    expect(formatRelativeAge(null)).toBe('')
  })

  it('returns "" for invalid string', () => {
    expect(formatRelativeAge('not-a-date')).toBe('')
    expect(formatRelativeAge('')).toBe('')
  })

  it('returns "now" for timestamp < 60s ago', () => {
    const ts = new Date(NOW - 30 * SECOND).toISOString()
    expect(formatRelativeAge(ts)).toBe('now')
  })

  it('returns "now" for timestamp 0s ago', () => {
    const ts = new Date(NOW).toISOString()
    expect(formatRelativeAge(ts)).toBe('now')
  })

  it('returns "now" for future dates', () => {
    const ts = new Date(NOW + 5 * MINUTE).toISOString()
    expect(formatRelativeAge(ts)).toBe('now')
  })

  it('returns "5m" for timestamp 5 minutes ago', () => {
    const ts = new Date(NOW - 5 * MINUTE).toISOString()
    expect(formatRelativeAge(ts)).toBe('5m')
  })

  it('returns "3h" for timestamp 3 hours ago', () => {
    const ts = new Date(NOW - 3 * HOUR).toISOString()
    expect(formatRelativeAge(ts)).toBe('3h')
  })

  it('returns "2d" for timestamp 2 days ago', () => {
    const ts = new Date(NOW - 2 * DAY).toISOString()
    expect(formatRelativeAge(ts)).toBe('2d')
  })

  it('returns "1w" for timestamp 10 days ago', () => {
    const ts = new Date(NOW - 10 * DAY).toISOString()
    expect(formatRelativeAge(ts)).toBe('1w')
  })

  it('returns "1mo" for timestamp 45 days ago', () => {
    const ts = new Date(NOW - 45 * DAY).toISOString()
    expect(formatRelativeAge(ts)).toBe('1mo')
  })

  // Exact boundary transitions
  it('returns "now" at 59s and "1m" at 60s', () => {
    const at59s = new Date(NOW - 59 * SECOND).toISOString()
    const at60s = new Date(NOW - 60 * SECOND).toISOString()
    expect(formatRelativeAge(at59s)).toBe('now')
    expect(formatRelativeAge(at60s)).toBe('1m')
  })

  it('returns "59m" at 59m and "1h" at 60m', () => {
    const at59m = new Date(NOW - 59 * MINUTE).toISOString()
    const at60m = new Date(NOW - 60 * MINUTE).toISOString()
    expect(formatRelativeAge(at59m)).toBe('59m')
    expect(formatRelativeAge(at60m)).toBe('1h')
  })

  it('returns "23h" at 23h and "1d" at 24h', () => {
    const at23h = new Date(NOW - 23 * HOUR).toISOString()
    const at24h = new Date(NOW - 24 * HOUR).toISOString()
    expect(formatRelativeAge(at23h)).toBe('23h')
    expect(formatRelativeAge(at24h)).toBe('1d')
  })

  it('returns "6d" at 6d and "1w" at 7d', () => {
    const at6d = new Date(NOW - 6 * DAY).toISOString()
    const at7d = new Date(NOW - 7 * DAY).toISOString()
    expect(formatRelativeAge(at6d)).toBe('6d')
    expect(formatRelativeAge(at7d)).toBe('1w')
  })

  it('returns "4w" at 29d and "1mo" at 30d', () => {
    const at29d = new Date(NOW - 29 * DAY).toISOString()
    const at30d = new Date(NOW - 30 * DAY).toISOString()
    expect(formatRelativeAge(at29d)).toBe('4w')
    expect(formatRelativeAge(at30d)).toBe('1mo')
  })
})

describe('formatRelativeAgeLong', () => {
  const NOW = new Date('2026-03-14T12:00:00.000Z').getTime()

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns "" for null input', () => {
    expect(formatRelativeAgeLong(null)).toBe('')
  })

  it('returns "" for invalid string', () => {
    expect(formatRelativeAgeLong('not-a-date')).toBe('')
    expect(formatRelativeAgeLong('')).toBe('')
  })

  it('returns "now" without suffix for timestamp < 60s ago', () => {
    const ts = new Date(NOW - 30 * SECOND).toISOString()
    expect(formatRelativeAgeLong(ts)).toBe('now')
  })

  it('returns "now" without suffix for future dates', () => {
    const ts = new Date(NOW + 5 * MINUTE).toISOString()
    expect(formatRelativeAgeLong(ts)).toBe('now')
  })

  it('suffixes bucketed ages with " ago"', () => {
    expect(formatRelativeAgeLong(new Date(NOW - 5 * MINUTE).toISOString())).toBe('5m ago')
    expect(formatRelativeAgeLong(new Date(NOW - 2 * HOUR).toISOString())).toBe('2h ago')
    expect(formatRelativeAgeLong(new Date(NOW - 3 * DAY).toISOString())).toBe('3d ago')
  })

  it('matches formatRelativeAge buckets across week and month thresholds', () => {
    expect(formatRelativeAgeLong(new Date(NOW - 10 * DAY).toISOString())).toBe('1w ago')
    expect(formatRelativeAgeLong(new Date(NOW - 45 * DAY).toISOString())).toBe('1mo ago')
  })
})

describe('formatActiveSpan', () => {
  const START = new Date('2026-03-14T12:00:00.000Z').getTime()
  const startIso = new Date(START).toISOString()

  it('returns "" when either endpoint is null', () => {
    expect(formatActiveSpan(null, startIso)).toBe('')
    expect(formatActiveSpan(startIso, null)).toBe('')
    expect(formatActiveSpan(null, null)).toBe('')
  })

  it('returns "" for invalid input', () => {
    expect(formatActiveSpan('not-a-date', startIso)).toBe('')
    expect(formatActiveSpan(startIso, 'not-a-date')).toBe('')
    expect(formatActiveSpan('', startIso)).toBe('')
  })

  it('returns "" when the end precedes the start', () => {
    const earlier = new Date(START - 5 * MINUTE).toISOString()
    expect(formatActiveSpan(startIso, earlier)).toBe('')
  })

  it('returns "<1m" for sub-minute spans', () => {
    expect(formatActiveSpan(startIso, new Date(START + 30 * SECOND).toISOString())).toBe('<1m')
    expect(formatActiveSpan(startIso, startIso)).toBe('<1m')
  })

  it('returns minute and hour buckets', () => {
    expect(formatActiveSpan(startIso, new Date(START + 5 * MINUTE).toISOString())).toBe('5m')
    expect(formatActiveSpan(startIso, new Date(START + 3 * HOUR).toISOString())).toBe('3h')
  })

  it('returns day, week, and month buckets', () => {
    expect(formatActiveSpan(startIso, new Date(START + 3 * DAY).toISOString())).toBe('3d')
    expect(formatActiveSpan(startIso, new Date(START + 14 * DAY).toISOString())).toBe('2w')
    expect(formatActiveSpan(startIso, new Date(START + 4 * 30 * DAY).toISOString())).toBe('4mo')
  })
})
