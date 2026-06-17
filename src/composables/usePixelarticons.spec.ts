import { describe, it, expect } from 'vitest'
import { usePixelarticons } from './usePixelarticons'

describe('usePixelarticons', () => {
  const { iconNames, getSvg, search, count } = usePixelarticons()

  it('iconNames is a non-empty sorted array', () => {
    const names = iconNames.value
    expect(names.length).toBeGreaterThan(0)

    // Verify sorted order
    const sorted = [...names].sort()
    expect(names).toEqual(sorted)
  })

  it('getSvg returns a string containing <svg for a valid icon name', () => {
    // Pick a known icon — pixelarticons ships 'heart' and 'folder'
    const svg = getSvg('heart') ?? getSvg('folder')
    expect(svg).not.toBeNull()
    expect(svg).toContain('<svg')
  })

  it('getSvg returns null for an unknown name', () => {
    expect(getSvg('totally-nonexistent-icon-xyz')).toBeNull()
  })

  it('search("arrow") returns only names containing "arrow"', () => {
    const results = search('arrow')
    expect(results.length).toBeGreaterThan(0)
    for (const name of results) {
      expect(name).toContain('arrow')
    }
  })

  it('search("") returns all icon names', () => {
    const results = search('')
    expect(results).toEqual(iconNames.value)
  })

  it('no icon name ends with -sharp or -glyph', () => {
    for (const name of iconNames.value) {
      expect(name.endsWith('-sharp')).toBe(false)
      expect(name.endsWith('-glyph')).toBe(false)
    }
  })

  it('SVGs have fill="currentColor" (not fill="black")', () => {
    const svg = getSvg('sword') ?? getSvg('heart')
    expect(svg).not.toBeNull()
    expect(svg).toContain('fill="currentColor"')
    expect(svg).not.toContain('fill="black"')
  })

  it('count equals iconNames.value.length', () => {
    expect(count).toBe(iconNames.value.length)
  })
})
