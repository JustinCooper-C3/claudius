import type { HSLTriplet, Theme } from './types'

/** Converts an HSLTriplet to a CSS `hsl(h, s%, l%)` string. */
export function hsl(triplet: HSLTriplet): string {
  return `hsl(${triplet.h}, ${triplet.s}%, ${triplet.l}%)`
}

/**
 * Derives a hover variant from an HSL triplet.
 * Standard colors: lightness + 8.
 * Surfaces below 15% base lightness: lightness + 4.
 */
export function deriveHover(triplet: HSLTriplet, isSurface = false): string {
  const bump = isSurface && triplet.l < 15 ? 4 : 8
  return `hsl(${triplet.h}, ${triplet.s}%, ${Math.min(triplet.l + bump, 100)}%)`
}

/**
 * Derives a muted variant from an HSL triplet.
 * Saturation - 20 (clamped to 0), lightness + 20 (clamped to 100).
 */
export function deriveMuted(triplet: HSLTriplet): string {
  return `hsl(${triplet.h}, ${Math.max(triplet.s - 20, 0)}%, ${Math.min(triplet.l + 20, 100)}%)`
}

/**
 * Applies a theme by setting ~55 CSS custom properties on `document.documentElement.style`.
 * Must be called synchronously before Vue mounts to prevent FOUC.
 */
export function applyTheme(theme: Theme): void {
  const s = document.documentElement.style

  // Brand
  s.setProperty('--primary', hsl(theme.primary))
  s.setProperty('--primary-hover', deriveHover(theme.primary))
  s.setProperty('--primary-muted', deriveMuted(theme.primary))
  s.setProperty('--accent', hsl(theme.accent))
  s.setProperty('--accent-hover', deriveHover(theme.accent))

  // Surfaces
  s.setProperty('--base', hsl(theme.base))
  s.setProperty('--surface', hsl(theme.surface))
  s.setProperty('--surface-hover', deriveHover(theme.surface, true))
  s.setProperty('--sunken', hsl(theme.sunken))
  s.setProperty('--elevated', hsl(theme.elevated))
  s.setProperty('--stroke', hsl(theme.stroke))

  // Text
  s.setProperty('--text-default', theme.text.default)
  s.setProperty('--text-secondary', theme.text.secondary)
  s.setProperty('--text-muted', theme.text.muted)
  s.setProperty('--text-inverse', theme.text.inverse)

  // Semantics — success
  s.setProperty('--success', theme.semantics.success.color)
  s.setProperty('--success-bg', theme.semantics.success.bg)
  s.setProperty('--success-border', theme.semantics.success.border)

  // Semantics — warning
  s.setProperty('--warning', theme.semantics.warning.color)
  s.setProperty('--warning-bg', theme.semantics.warning.bg)
  s.setProperty('--warning-border', theme.semantics.warning.border)

  // Semantics — danger (includes hover)
  s.setProperty('--danger', theme.semantics.danger.color)
  s.setProperty('--danger-hover', theme.semantics.danger.hover)
  s.setProperty('--danger-bg', theme.semantics.danger.bg)
  s.setProperty('--danger-border', theme.semantics.danger.border)

  // Semantics — info
  s.setProperty('--info', theme.semantics.info.color)
  s.setProperty('--info-bg', theme.semantics.info.bg)
  s.setProperty('--info-border', theme.semantics.info.border)

  // Status indicators (mapped from semantic colors)
  s.setProperty('--status-running', theme.semantics.warning.color)
  s.setProperty('--status-error', theme.semantics.danger.color)
  s.setProperty('--status-done', theme.semantics.success.color)

  // Domain colors
  s.setProperty('--domain-model', theme.domain.model.color)
  s.setProperty('--domain-model-bg', theme.domain.model.bg)
  s.setProperty('--domain-model-border', theme.domain.model.border)
  s.setProperty('--domain-branch', theme.domain.branch.color)
  s.setProperty('--domain-branch-bg', theme.domain.branch.bg)
  s.setProperty('--domain-branch-border', theme.domain.branch.border)
  s.setProperty('--domain-teal', theme.domain.teal.color)
  s.setProperty('--domain-teal-bg', theme.domain.teal.bg)
  s.setProperty('--domain-teal-border', theme.domain.teal.border)
  s.setProperty('--domain-highlight', theme.domain.highlight.color)
  s.setProperty('--domain-highlight-bg', theme.domain.highlight.bg)
  s.setProperty('--domain-highlight-border', theme.domain.highlight.border)

  // Bubbles
  s.setProperty('--user-bubble', theme.bubbles.user)
  s.setProperty('--assistant-bubble', theme.bubbles.assistant)

  // Shadows
  s.setProperty('--shadow-sm', theme.shadows.sm)
  s.setProperty('--shadow-md', theme.shadows.md)
  s.setProperty('--shadow-lg', theme.shadows.lg)

  // Overlay
  s.setProperty('--overlay', theme.overlay)

  // Fonts
  s.setProperty('--font-heading', theme.fonts.heading)
  s.setProperty('--font-body', theme.fonts.body)
  s.setProperty('--font-mono', theme.fonts.mono)
  s.setProperty('--font-chat', theme.fonts.chat)
  s.setProperty('--font-input', theme.fonts.input)

  // Radius — base + derived variants
  s.setProperty('--radius', `${theme.radius}px`)
  s.setProperty('--radius-sm', `${theme.radius * 0.5}px`)
  s.setProperty('--radius-lg', `${theme.radius * 1.5}px`)
  s.setProperty('--radius-xl', `${theme.radius * 2}px`)
  s.setProperty('--radius-full', theme.radius === 0 ? '0px' : '999px')

  // Transitions
  s.setProperty('--transition-fast', theme.transitions.fast)
  s.setProperty('--transition-normal', theme.transitions.normal)
  s.setProperty('--transition-slow', theme.transitions.slow)
}
