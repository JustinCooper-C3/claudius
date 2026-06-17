import { describe, expect, it } from 'vitest'
import { hasBoxDrawing } from './hasBoxDrawing'

describe('hasBoxDrawing', () => {
  it('returns false for empty string', () => {
    expect(hasBoxDrawing('')).toBe(false)
  })

  it('returns false for plain text', () => {
    expect(hasBoxDrawing('Hello world, no special chars here.')).toBe(false)
  })

  it('returns false when 1-2 box-drawing chars are below default threshold', () => {
    // U+2500 = ─, U+2502 = │
    expect(hasBoxDrawing('one ─ char')).toBe(false)
    expect(hasBoxDrawing('two ─│ chars')).toBe(false)
  })

  it('returns true when 3+ box-drawing chars meet default threshold', () => {
    // U+2500 ─, U+2502 │, U+250C ┌
    expect(hasBoxDrawing('┌──')).toBe(true)
    expect(hasBoxDrawing('│ hello ─── world │')).toBe(true)
  })

  it('returns true for mixed content when threshold met', () => {
    const mixed = 'Some text ┌─┐ and more text'
    expect(hasBoxDrawing(mixed)).toBe(true)
  })

  it('counts block elements U+2580-U+259F', () => {
    // U+2588 = █, U+2591 = ░, U+2592 = ▒
    expect(hasBoxDrawing('███')).toBe(true)
    expect(hasBoxDrawing('░▒▓')).toBe(true)
  })

  it('supports custom threshold override', () => {
    // Single box char, default threshold (3) would reject
    expect(hasBoxDrawing('─', 3)).toBe(false)
    // But threshold of 1 accepts it
    expect(hasBoxDrawing('─', 1)).toBe(true)
  })

  it('returns true for any box-drawing char when threshold is 0', () => {
    expect(hasBoxDrawing('─', 0)).toBe(true)
    expect(hasBoxDrawing('█', 0)).toBe(true)
  })
})
