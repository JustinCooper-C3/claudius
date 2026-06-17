import type { Theme } from './types'

/** Create a Theme with sensible defaults. Override any top-level property via the partial. */
export function makeTheme(overrides: Partial<Theme> = {}): Theme {
  return {
    name: 'test-theme',
    mode: 'dark',
    primary: { h: 220, s: 80, l: 50 },
    accent: { h: 160, s: 70, l: 45 },
    base: { h: 220, s: 15, l: 10 },
    surface: { h: 220, s: 15, l: 13 },
    sunken: { h: 220, s: 15, l: 7 },
    elevated: { h: 220, s: 15, l: 18 },
    stroke: { h: 220, s: 10, l: 25 },
    text: {
      default: 'hsl(0, 0%, 93%)',
      secondary: 'hsl(0, 0%, 70%)',
      muted: 'hsl(0, 0%, 50%)',
      inverse: 'hsl(0, 0%, 10%)',
    },
    semantics: {
      success: {
        color: 'hsl(142, 70%, 45%)',
        bg: 'hsl(142, 70%, 10%)',
        border: 'hsl(142, 70%, 25%)',
      },
      warning: {
        color: 'hsl(38, 90%, 50%)',
        bg: 'hsl(38, 90%, 10%)',
        border: 'hsl(38, 90%, 25%)',
      },
      danger: {
        color: 'hsl(0, 70%, 50%)',
        hover: 'hsl(0, 70%, 58%)',
        bg: 'hsl(0, 70%, 10%)',
        border: 'hsl(0, 70%, 25%)',
      },
      info: {
        color: 'hsl(210, 70%, 50%)',
        bg: 'hsl(210, 70%, 10%)',
        border: 'hsl(210, 70%, 25%)',
      },
    },
    shadows: {
      sm: '0 1px 2px rgba(0,0,0,0.2)',
      md: '0 4px 8px rgba(0,0,0,0.3)',
      lg: '0 8px 16px rgba(0,0,0,0.4)',
    },
    fonts: {
      heading: 'Inter, sans-serif',
      body: 'Inter, sans-serif',
      mono: 'Source Code Pro, monospace',
      chat: 'Source Code Pro, monospace',
      input: 'Inter, sans-serif',
    },
    transitions: {
      fast: '100ms ease',
      normal: '200ms ease',
      slow: '400ms ease',
    },
    overlay: 'rgba(0, 0, 0, 0.6)',
    radius: 6,
    domain: {
      model: {
        color: 'hsl(270, 60%, 60%)',
        bg: 'hsl(270, 60%, 12%)',
        border: 'hsl(270, 60%, 30%)',
      },
      branch: {
        color: 'hsl(30, 80%, 55%)',
        bg: 'hsl(30, 80%, 12%)',
        border: 'hsl(30, 80%, 30%)',
      },
      teal: {
        color: 'hsl(180, 60%, 45%)',
        bg: 'hsl(180, 60%, 12%)',
        border: 'hsl(180, 60%, 30%)',
      },
      highlight: {
        color: 'hsl(50, 90%, 55%)',
        bg: 'hsl(50, 90%, 12%)',
        border: 'hsl(50, 90%, 30%)',
      },
    },
    bubbles: {
      user: 'hsl(220, 15%, 18%)',
      assistant: 'hsl(220, 15%, 13%)',
    },
    ...overrides,
  }
}
