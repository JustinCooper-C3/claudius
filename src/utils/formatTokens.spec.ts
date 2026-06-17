import { describe, it, expect } from 'vitest'
import { formatTokens } from './formatTokens'

describe('formatTokens', () => {
  it('returns plain digits below 1,000', () => {
    expect(formatTokens(0)).toBe('0')
    expect(formatTokens(1)).toBe('1')
    expect(formatTokens(42)).toBe('42')
  })

  it('returns "999" at the upper plain-digit boundary', () => {
    expect(formatTokens(999)).toBe('999')
  })

  it('returns one-decimal lowercase k at 1,000', () => {
    expect(formatTokens(1000)).toBe('1.0k')
  })

  it('formats thousands with one decimal and lowercase k', () => {
    expect(formatTokens(1200)).toBe('1.2k')
    expect(formatTokens(310_000)).toBe('310.0k')
  })

  it('preserves the 999,999 edge as "1000.0k"', () => {
    expect(formatTokens(999_999)).toBe('1000.0k')
  })

  it('returns one-decimal uppercase M at 1,000,000', () => {
    expect(formatTokens(1_000_000)).toBe('1.0M')
  })

  it('formats millions with one decimal and uppercase M', () => {
    expect(formatTokens(1_500_000)).toBe('1.5M')
  })
})
