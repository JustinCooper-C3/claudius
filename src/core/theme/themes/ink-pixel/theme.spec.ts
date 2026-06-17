import { describe, it, expect } from 'vitest'

import inkPixelDark from './theme'

describe('ink-pixel-dark theme', () => {
  describe('font stack', () => {
    it('fonts.mono starts with JetBrains Mono', () => {
      expect(inkPixelDark.fonts.mono).toMatch(/^'JetBrains Mono'/)
    })

    it('fonts.mono ends with monospace, monospace', () => {
      expect(inkPixelDark.fonts.mono).toMatch(/monospace, monospace$/)
    })

    it('fonts.chat matches the mono font stack', () => {
      expect(inkPixelDark.fonts.chat).toBe(inkPixelDark.fonts.mono)
    })
  })
})
