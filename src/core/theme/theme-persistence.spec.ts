import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  getPersistedTheme,
  persistTheme,
  getOsPrefersDark,
  onOsPreferenceChange,
} from './theme-persistence'

describe('getPersistedTheme()', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('returns null when nothing is stored', () => {
    expect(getPersistedTheme()).toBeNull()
  })

  it('returns the stored theme name', () => {
    localStorage.setItem('claudius-theme', 'ink-pixel-dark')
    expect(getPersistedTheme()).toBe('ink-pixel-dark')
  })
})

describe('persistTheme()', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('writes to localStorage under the claudius-theme key', () => {
    persistTheme('solarized-light')
    expect(localStorage.getItem('claudius-theme')).toBe('solarized-light')
  })

  it('overwrites a previously stored theme', () => {
    persistTheme('dark')
    persistTheme('light')
    expect(localStorage.getItem('claudius-theme')).toBe('light')
  })
})

describe('getOsPrefersDark()', () => {
  it('returns true when OS prefers dark', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    })
    expect(getOsPrefersDark()).toBe(true)
  })

  it('returns false when OS prefers light', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({ matches: false }),
    })
    expect(getOsPrefersDark()).toBe(false)
  })
})

describe('onOsPreferenceChange()', () => {
  it('returns an unsubscribe function', () => {
    const addEventListener = vi.fn()
    const removeEventListener = vi.fn()

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({ addEventListener, removeEventListener }),
    })

    const callback = vi.fn()
    const unsub = onOsPreferenceChange(callback)

    expect(addEventListener).toHaveBeenCalledWith('change', expect.any(Function))
    expect(typeof unsub).toBe('function')

    unsub()
    expect(removeEventListener).toHaveBeenCalledWith('change', expect.any(Function))
  })

  it('passes the matches value to the callback on change', () => {
    const listeners: Array<(e: { matches: boolean }) => void> = []
    const addEventListener = vi.fn((_event: string, handler: (e: { matches: boolean }) => void) => {
      listeners.push(handler)
    })

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({
        addEventListener,
        removeEventListener: vi.fn(),
      }),
    })

    const callback = vi.fn()
    onOsPreferenceChange(callback)

    // Simulate a change event
    listeners[0]({ matches: true })
    expect(callback).toHaveBeenCalledWith(true)

    listeners[0]({ matches: false })
    expect(callback).toHaveBeenCalledWith(false)
  })
})
