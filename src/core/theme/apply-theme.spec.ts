import { describe, it, expect, beforeEach } from 'vitest'
import { hsl, deriveHover, deriveMuted, applyTheme } from './apply-theme'
import { makeTheme } from './test-helpers'

describe('hsl()', () => {
  it('converts an HSLTriplet to a CSS hsl() string', () => {
    expect(hsl({ h: 210, s: 50, l: 40 })).toBe('hsl(210, 50%, 40%)')
  })

  it('handles zero values', () => {
    expect(hsl({ h: 0, s: 0, l: 0 })).toBe('hsl(0, 0%, 0%)')
  })

  it('handles max values', () => {
    expect(hsl({ h: 360, s: 100, l: 100 })).toBe('hsl(360, 100%, 100%)')
  })
})

describe('deriveHover()', () => {
  it('adds 8 to lightness for standard (non-surface) colors', () => {
    expect(deriveHover({ h: 200, s: 60, l: 30 })).toBe('hsl(200, 60%, 38%)')
  })

  it('adds 8 to lightness for surfaces at or above 15% lightness', () => {
    expect(deriveHover({ h: 200, s: 60, l: 15 }, true)).toBe('hsl(200, 60%, 23%)')
  })

  it('adds only 4 for surfaces below 15% lightness', () => {
    expect(deriveHover({ h: 200, s: 60, l: 10 }, true)).toBe('hsl(200, 60%, 14%)')
  })

  it('clamps lightness to 100', () => {
    expect(deriveHover({ h: 0, s: 0, l: 97 })).toBe('hsl(0, 0%, 100%)')
  })

  it('treats isSurface=false as default when not passed', () => {
    // Below 15% lightness but isSurface not set — should still bump by 8
    expect(deriveHover({ h: 0, s: 0, l: 5 })).toBe('hsl(0, 0%, 13%)')
  })
})

describe('deriveMuted()', () => {
  it('reduces saturation by 20 and increases lightness by 20', () => {
    expect(deriveMuted({ h: 200, s: 60, l: 30 })).toBe('hsl(200, 40%, 50%)')
  })

  it('clamps saturation to 0 when below 20', () => {
    expect(deriveMuted({ h: 200, s: 10, l: 30 })).toBe('hsl(200, 0%, 50%)')
  })

  it('clamps lightness to 100', () => {
    expect(deriveMuted({ h: 200, s: 60, l: 90 })).toBe('hsl(200, 40%, 100%)')
  })

  it('clamps both saturation and lightness simultaneously', () => {
    expect(deriveMuted({ h: 0, s: 5, l: 95 })).toBe('hsl(0, 0%, 100%)')
  })
})

describe('applyTheme()', () => {
  let style: CSSStyleDeclaration

  beforeEach(() => {
    // Reset all custom properties between tests
    document.documentElement.setAttribute('style', '')
    style = document.documentElement.style
  })

  it('sets surface tokens on document.documentElement', () => {
    const theme = makeTheme()
    applyTheme(theme)

    expect(style.getPropertyValue('--base')).toBe(hsl(theme.base))
    expect(style.getPropertyValue('--surface')).toBe(hsl(theme.surface))
    expect(style.getPropertyValue('--sunken')).toBe(hsl(theme.sunken))
    expect(style.getPropertyValue('--elevated')).toBe(hsl(theme.elevated))
    expect(style.getPropertyValue('--stroke')).toBe(hsl(theme.stroke))
    expect(style.getPropertyValue('--surface-hover')).toBe(deriveHover(theme.surface, true))
  })

  it('sets font tokens', () => {
    const theme = makeTheme({
      fonts: {
        heading: 'Georgia',
        body: 'Verdana',
        mono: 'Courier',
        chat: 'Consolas',
        input: 'Tahoma',
      },
    })
    applyTheme(theme)

    expect(style.getPropertyValue('--font-heading')).toBe('Georgia')
    expect(style.getPropertyValue('--font-body')).toBe('Verdana')
    expect(style.getPropertyValue('--font-mono')).toBe('Courier')
    expect(style.getPropertyValue('--font-chat')).toBe('Consolas')
    expect(style.getPropertyValue('--font-input')).toBe('Tahoma')
  })

  it('sets radius variants with correct multipliers', () => {
    const theme = makeTheme({ radius: 8 })
    applyTheme(theme)

    expect(style.getPropertyValue('--radius')).toBe('8px')
    expect(style.getPropertyValue('--radius-sm')).toBe('4px')
    expect(style.getPropertyValue('--radius-lg')).toBe('12px')
    expect(style.getPropertyValue('--radius-xl')).toBe('16px')
    expect(style.getPropertyValue('--radius-full')).toBe('999px')
  })

  it('sets all radius variants to 0px when radius is 0', () => {
    const theme = makeTheme({ radius: 0 })
    applyTheme(theme)

    expect(style.getPropertyValue('--radius')).toBe('0px')
    expect(style.getPropertyValue('--radius-sm')).toBe('0px')
    expect(style.getPropertyValue('--radius-lg')).toBe('0px')
    expect(style.getPropertyValue('--radius-xl')).toBe('0px')
    expect(style.getPropertyValue('--radius-full')).toBe('0px')
  })

  it('sets domain color tokens', () => {
    const theme = makeTheme()
    applyTheme(theme)

    expect(style.getPropertyValue('--domain-model')).toBe(theme.domain.model.color)
    expect(style.getPropertyValue('--domain-model-bg')).toBe(theme.domain.model.bg)
    expect(style.getPropertyValue('--domain-model-border')).toBe(theme.domain.model.border)
    expect(style.getPropertyValue('--domain-branch')).toBe(theme.domain.branch.color)
    expect(style.getPropertyValue('--domain-teal')).toBe(theme.domain.teal.color)
    expect(style.getPropertyValue('--domain-highlight')).toBe(theme.domain.highlight.color)
  })

  it('derives semantic bg/border tokens from theme semantics', () => {
    const theme = makeTheme()
    applyTheme(theme)

    // Success
    expect(style.getPropertyValue('--success')).toBe(theme.semantics.success.color)
    expect(style.getPropertyValue('--success-bg')).toBe(theme.semantics.success.bg)
    expect(style.getPropertyValue('--success-border')).toBe(theme.semantics.success.border)

    // Warning
    expect(style.getPropertyValue('--warning')).toBe(theme.semantics.warning.color)
    expect(style.getPropertyValue('--warning-bg')).toBe(theme.semantics.warning.bg)

    // Danger (includes hover)
    expect(style.getPropertyValue('--danger')).toBe(theme.semantics.danger.color)
    expect(style.getPropertyValue('--danger-hover')).toBe(theme.semantics.danger.hover)
    expect(style.getPropertyValue('--danger-bg')).toBe(theme.semantics.danger.bg)
    expect(style.getPropertyValue('--danger-border')).toBe(theme.semantics.danger.border)

    // Info
    expect(style.getPropertyValue('--info')).toBe(theme.semantics.info.color)
    expect(style.getPropertyValue('--info-bg')).toBe(theme.semantics.info.bg)
    expect(style.getPropertyValue('--info-border')).toBe(theme.semantics.info.border)
  })

  it('sets brand tokens with derived hover and muted variants', () => {
    const theme = makeTheme()
    applyTheme(theme)

    expect(style.getPropertyValue('--primary')).toBe(hsl(theme.primary))
    expect(style.getPropertyValue('--primary-hover')).toBe(deriveHover(theme.primary))
    expect(style.getPropertyValue('--primary-muted')).toBe(deriveMuted(theme.primary))
    expect(style.getPropertyValue('--accent')).toBe(hsl(theme.accent))
    expect(style.getPropertyValue('--accent-hover')).toBe(deriveHover(theme.accent))
  })

  it('sets text, bubble, shadow, overlay, and transition tokens', () => {
    const theme = makeTheme()
    applyTheme(theme)

    // Text
    expect(style.getPropertyValue('--text-default')).toBe(theme.text.default)
    expect(style.getPropertyValue('--text-secondary')).toBe(theme.text.secondary)
    expect(style.getPropertyValue('--text-muted')).toBe(theme.text.muted)
    expect(style.getPropertyValue('--text-inverse')).toBe(theme.text.inverse)

    // Bubbles
    expect(style.getPropertyValue('--user-bubble')).toBe(theme.bubbles.user)
    expect(style.getPropertyValue('--assistant-bubble')).toBe(theme.bubbles.assistant)

    // Shadows
    expect(style.getPropertyValue('--shadow-sm')).toBe(theme.shadows.sm)
    expect(style.getPropertyValue('--shadow-md')).toBe(theme.shadows.md)
    expect(style.getPropertyValue('--shadow-lg')).toBe(theme.shadows.lg)

    // Overlay
    expect(style.getPropertyValue('--overlay')).toBe(theme.overlay)

    // Transitions
    expect(style.getPropertyValue('--transition-fast')).toBe(theme.transitions.fast)
    expect(style.getPropertyValue('--transition-normal')).toBe(theme.transitions.normal)
    expect(style.getPropertyValue('--transition-slow')).toBe(theme.transitions.slow)
  })
})
