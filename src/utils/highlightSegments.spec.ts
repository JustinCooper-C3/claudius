import { describe, expect, it } from 'vitest'
import { buildHighlightSegments } from './highlightSegments'

describe('buildHighlightSegments', () => {
  it('returns single empty unhighlighted segment for empty label', () => {
    // Empty label with no indices hits the early return, producing one segment
    expect(buildHighlightSegments('', [])).toEqual([{ text: '', highlighted: false }])
  })

  it('returns single unhighlighted segment when no match indices', () => {
    expect(buildHighlightSegments('hello', [])).toEqual([{ text: 'hello', highlighted: false }])
  })

  it('returns single highlighted segment when all indices match', () => {
    expect(buildHighlightSegments('abc', [0, 1, 2])).toEqual([{ text: 'abc', highlighted: true }])
  })

  it('produces alternating segments for non-consecutive matches', () => {
    // matches at index 0 and 2 => "h" highlighted, "e" not, "l" highlighted, "lo" not
    expect(buildHighlightSegments('hello', [0, 2])).toEqual([
      { text: 'h', highlighted: true },
      { text: 'e', highlighted: false },
      { text: 'l', highlighted: true },
      { text: 'lo', highlighted: false },
    ])
  })

  it('merges consecutive matching indices into a single highlighted segment', () => {
    expect(buildHighlightSegments('abcdef', [1, 2, 3])).toEqual([
      { text: 'a', highlighted: false },
      { text: 'bcd', highlighted: true },
      { text: 'ef', highlighted: false },
    ])
  })

  it('highlights first character only', () => {
    expect(buildHighlightSegments('abc', [0])).toEqual([
      { text: 'a', highlighted: true },
      { text: 'bc', highlighted: false },
    ])
  })

  it('highlights last character only', () => {
    expect(buildHighlightSegments('abc', [2])).toEqual([
      { text: 'ab', highlighted: false },
      { text: 'c', highlighted: true },
    ])
  })

  it('highlights both first and last characters', () => {
    expect(buildHighlightSegments('abcd', [0, 3])).toEqual([
      { text: 'a', highlighted: true },
      { text: 'bc', highlighted: false },
      { text: 'd', highlighted: true },
    ])
  })

  it('handles out-of-range indices gracefully', () => {
    // Indices beyond label length are simply never encountered in the loop
    const result = buildHighlightSegments('ab', [5, 10])
    expect(result).toEqual([{ text: 'ab', highlighted: false }])
  })

  it('handles negative indices gracefully', () => {
    const result = buildHighlightSegments('ab', [-1])
    expect(result).toEqual([{ text: 'ab', highlighted: false }])
  })

  it('handles single character label with match', () => {
    expect(buildHighlightSegments('x', [0])).toEqual([{ text: 'x', highlighted: true }])
  })

  it('handles single character label without match', () => {
    expect(buildHighlightSegments('x', [])).toEqual([{ text: 'x', highlighted: false }])
  })
})
