import { describe, it, expect, vi, beforeEach } from 'vitest'

import type { Theme } from './types'

// ---------------------------------------------------------------------------
// Mock theme-persistence — controls what getPersistedTheme / getOsPrefersDark return
// ---------------------------------------------------------------------------
const mockGetPersistedTheme = vi.fn<() => string | null>()
const mockGetOsPrefersDark = vi.fn<() => boolean>()

vi.mock('./theme-persistence', () => ({
  getPersistedTheme: (...args: unknown[]) => mockGetPersistedTheme(...(args as [])),
  getOsPrefersDark: (...args: unknown[]) => mockGetOsPrefersDark(...(args as [])),
  persistTheme: vi.fn(),
  onOsPreferenceChange: vi.fn(),
}))

// ---------------------------------------------------------------------------
// We do NOT mock ./themes — the real registry is needed so validateThemeName
// and themeRegistry.get() work against actual registered themes.
// ---------------------------------------------------------------------------

import { getInitialTheme } from './index'

describe('getInitialTheme', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns default theme when nothing is persisted', () => {
    mockGetPersistedTheme.mockReturnValue(null)
    mockGetOsPrefersDark.mockReturnValue(true)

    const theme = getInitialTheme()
    expect(theme).toBeDefined()
    expect(theme.name).toBe('ink-pixel-dark')
  })

  it('returns persisted theme when valid name is stored', () => {
    mockGetPersistedTheme.mockReturnValue('ink-pixel-dark')
    mockGetOsPrefersDark.mockReturnValue(false)

    const theme = getInitialTheme()
    expect(theme.name).toBe('ink-pixel-dark')
  })

  it('falls back to default when invalid name is stored', () => {
    mockGetPersistedTheme.mockReturnValue('totally-bogus-theme')
    mockGetOsPrefersDark.mockReturnValue(true)

    const theme = getInitialTheme()
    // Should ignore the invalid name and use OS preference default
    expect(theme).toBeDefined()
    expect(theme.name).toBe('ink-pixel-dark')
  })
})
