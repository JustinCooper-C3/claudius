import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Mocks — must be declared before any import that touches the modules
// ---------------------------------------------------------------------------

vi.mock('./theme-persistence', () => ({
  getOsPrefersDark: vi.fn().mockReturnValue(true),
  onOsPreferenceChange: vi.fn().mockReturnValue(() => {}),
  persistTheme: vi.fn(),
  getPersistedTheme: vi.fn().mockReturnValue(null),
}))

vi.mock('./apply-theme', () => ({
  applyTheme: vi.fn(),
}))

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}))

import { useTheme } from './use-theme'
import { applyTheme } from './apply-theme'
import { persistTheme } from './theme-persistence'

describe('useTheme', () => {
  it('returns currentTheme, availableThemes, setTheme, and osPrefersDark', () => {
    const result = useTheme()
    expect(result).toHaveProperty('currentTheme')
    expect(result).toHaveProperty('availableThemes')
    expect(result).toHaveProperty('setTheme')
    expect(result).toHaveProperty('osPrefersDark')
  })

  it('availableThemes contains ink-pixel-dark', () => {
    const { availableThemes } = useTheme()
    expect(availableThemes.value).toContain('ink-pixel-dark')
  })

  it('setTheme with valid name updates currentTheme', () => {
    const { currentTheme, setTheme } = useTheme()

    setTheme('ink-pixel-dark')

    expect(currentTheme.value.name).toBe('ink-pixel-dark')
    expect(applyTheme).toHaveBeenCalled()
    expect(persistTheme).toHaveBeenCalledWith('ink-pixel-dark')
  })

  it('setTheme with invalid name does not change theme', () => {
    const { currentTheme, setTheme } = useTheme()
    const before = currentTheme.value

    setTheme('nonexistent-theme')

    expect(currentTheme.value).toBe(before)
  })

  it('singleton pattern — multiple calls return same refs', () => {
    const first = useTheme()
    const second = useTheme()

    // Same reactive refs (readonly wrappers around the same underlying ref)
    expect(first.currentTheme.value).toBe(second.currentTheme.value)
    expect(first.availableThemes.value).toBe(second.availableThemes.value)
    expect(first.osPrefersDark.value).toBe(second.osPrefersDark.value)
  })
})
