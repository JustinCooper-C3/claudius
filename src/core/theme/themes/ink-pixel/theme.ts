import type { Theme } from '../../types'

const inkPixelDark: Theme = {
  name: 'ink-pixel-dark',
  mode: 'dark',

  // Brand
  primary: { h: 30, s: 26, l: 44 },
  accent: { h: 28, s: 53, l: 54 },

  // Surface hierarchy: sunken < base < surface < elevated
  base: { h: 25, s: 20, l: 4 },
  surface: { h: 24, s: 16, l: 8 },
  sunken: { h: 25, s: 20, l: 2 },
  elevated: { h: 22, s: 14, l: 11 },

  // Border/divider
  stroke: { h: 30, s: 10, l: 20 },

  shadows: {
    sm: '0 1px 2px rgba(0, 0, 0, 0.3)',
    md: '0 4px 12px rgba(0, 0, 0, 0.4)',
    lg: '0 8px 32px rgba(0, 0, 0, 0.5)',
  },

  fonts: {
    heading: "'Press Start 2P', cursive",
    body: "'Silkscreen', sans-serif",
    mono: "'JetBrains Mono', 'Cascadia Mono', 'Consolas', monospace, monospace",
    chat: "'JetBrains Mono', 'Cascadia Mono', 'Consolas', monospace, monospace",
    input: "'Pixelify Sans', sans-serif",
  },

  text: {
    default: 'rgba(255, 248, 240, 0.87)',
    secondary: 'rgba(255, 248, 240, 0.62)',
    muted: 'rgba(255, 248, 240, 0.42)',
    inverse: '#0C0A08',
  },

  semantics: {
    success: {
      color: 'hsl(145, 55%, 42%)',
      bg: 'hsl(145, 55%, 12%)',
      border: 'hsl(145, 40%, 25%)',
    },
    warning: {
      color: 'hsl(38, 85%, 55%)',
      bg: 'hsl(38, 50%, 12%)',
      border: 'hsl(38, 40%, 25%)',
    },
    danger: {
      color: 'hsl(0, 65%, 50%)',
      hover: 'hsl(0, 65%, 58%)',
      bg: 'hsl(0, 50%, 12%)',
      border: 'hsl(0, 40%, 25%)',
    },
    info: {
      color: 'hsl(210, 65%, 50%)',
      bg: 'hsl(210, 50%, 12%)',
      border: 'hsl(210, 40%, 25%)',
    },
  },

  transitions: {
    fast: '150ms ease',
    normal: '250ms ease',
    slow: '400ms ease',
  },

  overlay: 'rgba(0, 0, 0, 0.6)',

  radius: 0,

  domain: {
    model: {
      color: 'hsl(270, 45%, 62%)',
      bg: 'hsl(270, 45%, 12%)',
      border: 'hsl(270, 35%, 25%)',
    },
    branch: {
      color: 'hsl(185, 50%, 52%)',
      bg: 'hsl(185, 50%, 12%)',
      border: 'hsl(185, 40%, 25%)',
    },
    teal: {
      color: 'hsl(165, 45%, 48%)',
      bg: 'hsl(165, 45%, 12%)',
      border: 'hsl(165, 35%, 25%)',
    },
    highlight: {
      color: 'hsl(48, 55%, 55%)',
      bg: 'hsl(48, 55%, 12%)',
      border: 'hsl(48, 40%, 25%)',
    },
  },

  bubbles: {
    user: 'hsl(30, 26%, 12%)',
    assistant: 'transparent',
  },

  modeCounterpart: 'ink-pixel-light',
}

export default inkPixelDark
