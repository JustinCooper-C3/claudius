import { describe, it, expect } from 'vitest'

import { buildXtermTheme } from './terminalTheme'
import { makeTheme } from '@/core/theme/test-helpers'

import type { ITheme } from '@xterm/xterm'

const ANSI_KEYS: (keyof ITheme)[] = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
]

describe('buildXtermTheme', () => {
  it('maps background, foreground, and cursor tokens from the app theme', () => {
    const theme = buildXtermTheme(makeTheme())

    expect(theme.background).toBe('hsl(220, 15%, 10%)') // base
    expect(theme.foreground).toBe('hsl(0, 0%, 93%)') // text.default
    expect(theme.cursor).toBe('hsl(160, 70%, 45%)') // accent
    expect(theme.cursorAccent).toBe('hsl(220, 15%, 10%)') // base
  })

  it('maps selection from accent with alpha and leaves selectionForeground unset', () => {
    const theme = buildXtermTheme(makeTheme())

    expect(theme.selectionBackground).toBe('hsla(160, 70%, 45%, 0.35)')
    expect(theme.selectionInactiveBackground).toBe('hsla(160, 70%, 45%, 0.2)')
    // Selected TUI output keeps its own ANSI colors.
    expect(theme.selectionForeground).toBeUndefined()
  })

  it('fills the semantic ANSI slots from danger/success/warning/info tokens', () => {
    const appTheme = makeTheme()
    const theme = buildXtermTheme(appTheme)

    expect(theme.red).toBe(appTheme.semantics.danger.color)
    expect(theme.green).toBe(appTheme.semantics.success.color)
    expect(theme.yellow).toBe(appTheme.semantics.warning.color)
    expect(theme.blue).toBe(appTheme.semantics.info.color)
  })

  it('supplies all 16 ANSI palette entries in dark mode', () => {
    const theme = buildXtermTheme(makeTheme({ mode: 'dark' }))
    for (const key of ANSI_KEYS) {
      expect(theme[key], `ANSI entry ${String(key)}`).toEqual(expect.any(String))
      expect((theme[key] as string).length).toBeGreaterThan(0)
    }
  })

  it('supplies all 16 ANSI palette entries in light mode with a distinct palette', () => {
    const dark = buildXtermTheme(makeTheme({ mode: 'dark' }))
    const light = buildXtermTheme(makeTheme({ mode: 'light' }))

    for (const key of ANSI_KEYS) {
      expect(light[key], `ANSI entry ${String(key)}`).toEqual(expect.any(String))
    }
    // Hand-tuned per-mode entries differ between the two palettes.
    expect(light.black).not.toBe(dark.black)
    expect(light.magenta).not.toBe(dark.magenta)
    expect(light.brightWhite).not.toBe(dark.brightWhite)
  })

  it('reacts to a different Theme input (R-001.5 mapping correctness)', () => {
    const before = buildXtermTheme(makeTheme())
    const after = buildXtermTheme(
      makeTheme({
        base: { h: 30, s: 40, l: 96 },
        accent: { h: 350, s: 80, l: 60 },
        text: {
          default: 'hsl(0, 0%, 12%)',
          secondary: 'hsl(0, 0%, 35%)',
          muted: 'hsl(0, 0%, 55%)',
          inverse: 'hsl(0, 0%, 98%)',
        },
      }),
    )

    expect(after.background).toBe('hsl(30, 40%, 96%)')
    expect(after.background).not.toBe(before.background)
    expect(after.foreground).not.toBe(before.foreground)
    expect(after.cursor).not.toBe(before.cursor)
    expect(after.selectionBackground).not.toBe(before.selectionBackground)
  })

  it('returns a complete ITheme with no undefined surface or ANSI fields', () => {
    for (const mode of ['dark', 'light'] as const) {
      const theme = buildXtermTheme(makeTheme({ mode }))
      const required: (keyof ITheme)[] = [
        'background',
        'foreground',
        'cursor',
        'cursorAccent',
        'selectionBackground',
        'selectionInactiveBackground',
        ...ANSI_KEYS,
      ]
      for (const key of required) {
        expect(theme[key], `${mode} ${String(key)}`).toBeDefined()
      }
    }
  })
})
