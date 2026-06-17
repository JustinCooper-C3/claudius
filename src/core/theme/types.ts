/**
 * Theme type definitions for the Claudius design system.
 *
 * Ported from a prior-project theme architecture with Claudius extensions:
 * - ThemeTransitions (configurable per-theme, not hardcoded)
 * - ThemeDomainColors (app-specific accent colors for model, branch, teal, highlight)
 * - ThemeBubbles (chat bubble background tokens)
 */

/** HSL color representation. All values are numbers: h = 0-360, s = 0-100, l = 0-100. */
export interface HSLTriplet {
  h: number
  s: number
  l: number
}

/** Shadow depth levels used for elevation hierarchy. Values are full CSS shadow strings. */
export interface ThemeShadows {
  sm: string
  md: string
  lg: string
}

/** Font family stacks for the three text categories. Values are CSS font-family strings. */
export interface ThemeFonts {
  heading: string
  body: string
  mono: string
  chat: string
  input: string
}

/** Text color tokens at four opacity/emphasis levels. Values are CSS color strings. */
export interface ThemeText {
  default: string
  secondary: string
  muted: string
  inverse: string
}

/** A semantic status color with its background and border companions. */
export interface SemanticColor {
  color: string
  bg: string
  border: string
}

/** Semantic color set for status communication. Danger includes a hover state for destructive actions. */
export interface ThemeSemantics {
  success: SemanticColor
  warning: SemanticColor
  danger: SemanticColor & { hover: string }
  info: SemanticColor
}

/** Transition timing tokens. Values are CSS transition shorthand strings (e.g., "150ms ease"). */
export interface ThemeTransitions {
  fast: string
  normal: string
  slow: string
}

/**
 * Claudius-specific domain accent colors (not in the prior-project reference).
 * Each domain color includes a foreground, background, and border variant.
 */
export interface ThemeDomainColors {
  model: { color: string; bg: string; border: string }
  branch: { color: string; bg: string; border: string }
  teal: { color: string; bg: string; border: string }
  highlight: { color: string; bg: string; border: string }
}

/** Claudius-specific chat bubble background tokens. */
export interface ThemeBubbles {
  user: string
  assistant: string
}

/**
 * Root theme interface. A complete theme definition that `applyTheme()` converts
 * to ~55 CSS custom properties on `:root`.
 *
 * Surface hierarchy (depth order): sunken < base < surface < elevated
 * Brand colors: primary (main interaction), accent (secondary highlight)
 */
export interface Theme {
  /** Unique theme identifier (e.g., 'ink-pixel-dark') */
  name: string
  /** Color scheme mode */
  mode: 'dark' | 'light'

  // Brand colors (HSL triplets — derived hover/muted variants computed by applyTheme)
  primary: HSLTriplet
  accent: HSLTriplet

  // Surface hierarchy (HSL triplets — derived hover variants computed by applyTheme)
  base: HSLTriplet
  surface: HSLTriplet
  sunken: HSLTriplet
  elevated: HSLTriplet

  // Border/divider color
  stroke: HSLTriplet

  // Pre-computed composite tokens
  shadows: ThemeShadows
  fonts: ThemeFonts
  text: ThemeText
  semantics: ThemeSemantics
  transitions: ThemeTransitions

  // Overlay backdrop color (CSS color string, typically rgba)
  overlay: string

  // Base border radius in pixels. 0 = sharp corners. Variants derived by applyTheme.
  radius: number

  // Claudius extensions
  domain: ThemeDomainColors
  bubbles: ThemeBubbles

  /** Name of the light/dark counterpart theme, if one exists */
  modeCounterpart?: string
}
