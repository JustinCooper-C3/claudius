/**
 * App theme to xterm `ITheme` mapping (design Section 4).
 *
 * Pure function over the `Theme` shape in `src/core/theme/types.ts`: no Vue,
 * no reactivity (the pane controller owns the `watch` that re-applies the
 * result via `term.options.theme`). Supplies a complete `ITheme`, including a
 * hand-tuned 16-color ANSI palette per mode, so xterm never falls back to its
 * built-in palette.
 */

import type { ITheme } from '@xterm/xterm'
import type { HSLTriplet, Theme } from '@/core/theme/types'

// ---------------------------------------------------------------------------
// Color helpers (local: the core/theme barrel does not export its hsl util)
// ---------------------------------------------------------------------------

/** Converts an HSLTriplet to a CSS `hsl(h, s%, l%)` string. */
function hsl(triplet: HSLTriplet): string {
  return `hsl(${triplet.h}, ${triplet.s}%, ${triplet.l}%)`
}

/** Converts an HSLTriplet to a CSS `hsla(h, s%, l%, a)` string. */
function hsla(triplet: HSLTriplet, alpha: number): string {
  return `hsla(${triplet.h}, ${triplet.s}%, ${triplet.l}%, ${alpha})`
}

// ---------------------------------------------------------------------------
// Hand-tuned ANSI palette constants per mode
// ---------------------------------------------------------------------------

/**
 * Per-mode ANSI entries that have no matching semantic token. The semantic
 * slots (red/green/yellow/blue) are filled from the theme at build time.
 */
const ANSI_BY_MODE = {
  dark: {
    black: '#1f2329',
    magenta: '#c678dd',
    cyan: '#56b6c2',
    white: '#dcdfe4',
    brightBlack: '#5c6370',
    brightRed: '#ff8089',
    brightGreen: '#8ae0a4',
    brightYellow: '#ffd68a',
    brightBlue: '#82baff',
    brightMagenta: '#d8a1e6',
    brightCyan: '#7bd4e0',
    brightWhite: '#f2f4f8',
  },
  light: {
    black: '#383a42',
    magenta: '#a626a4',
    cyan: '#0184bc',
    white: '#fafafa',
    brightBlack: '#696c77',
    brightRed: '#d12f44',
    brightGreen: '#34803c',
    brightYellow: '#9a6b00',
    brightBlue: '#2b5fd9',
    brightMagenta: '#8a1f9e',
    brightCyan: '#0b7796',
    brightWhite: '#ffffff',
  },
} as const satisfies Record<Theme['mode'], Partial<ITheme>>

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Builds a complete xterm `ITheme` from the app theme (R-001.5).
 *
 * Mapping: background from `base`, foreground from `text.default`, cursor and
 * selection from `accent`. The ANSI red/green/yellow/blue slots reuse the
 * semantic danger/success/warning/info tokens; the remaining twelve entries
 * are hand-tuned per mode. `selectionForeground` is deliberately left unset
 * so selected TUI output keeps its own ANSI colors (a semi-transparent accent
 * selection background carries the highlight instead).
 */
export function buildXtermTheme(theme: Theme): ITheme {
  const ansi = ANSI_BY_MODE[theme.mode]

  return {
    background: hsl(theme.base),
    foreground: theme.text.default,
    cursor: hsl(theme.accent),
    cursorAccent: hsl(theme.base),
    selectionBackground: hsla(theme.accent, 0.35),
    selectionInactiveBackground: hsla(theme.accent, 0.2),
    black: ansi.black,
    red: theme.semantics.danger.color,
    green: theme.semantics.success.color,
    yellow: theme.semantics.warning.color,
    blue: theme.semantics.info.color,
    magenta: ansi.magenta,
    cyan: ansi.cyan,
    white: ansi.white,
    brightBlack: ansi.brightBlack,
    brightRed: ansi.brightRed,
    brightGreen: ansi.brightGreen,
    brightYellow: ansi.brightYellow,
    brightBlue: ansi.brightBlue,
    brightMagenta: ansi.brightMagenta,
    brightCyan: ansi.brightCyan,
    brightWhite: ansi.brightWhite,
  }
}
