import { describe, it, expect } from 'vitest'

import { themeRegistry, getDefaultTheme, validateThemeName } from './index'

describe('themeRegistry', () => {
  it('contains ink-pixel-dark theme', () => {
    expect(themeRegistry.has('ink-pixel-dark')).toBe(true)
  })

  it('ink-pixel-dark theme has correct structure', () => {
    const theme = themeRegistry.get('ink-pixel-dark')!
    expect(theme.name).toBe('ink-pixel-dark')
    expect(theme.mode).toBe('dark')
  })
})

describe('getDefaultTheme', () => {
  it('returns ink-pixel-dark when prefersDark is true', () => {
    const theme = getDefaultTheme(true)
    expect(theme.name).toBe('ink-pixel-dark')
  })

  it('returns a theme when prefersDark is false', () => {
    // ink-pixel-light may not exist yet, so it should fall back
    const theme = getDefaultTheme(false)
    expect(theme).toBeDefined()
    expect(theme.name).toBeTruthy()
  })
})

describe('validateThemeName', () => {
  it('returns true for ink-pixel-dark', () => {
    expect(validateThemeName('ink-pixel-dark')).toBe(true)
  })

  it('returns false for nonexistent theme', () => {
    expect(validateThemeName('nonexistent')).toBe(false)
  })
})
