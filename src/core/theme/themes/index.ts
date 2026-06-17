import type { Theme } from '../types'

/**
 * Theme registry with auto-discovery.
 *
 * Uses Vite's `import.meta.glob` to eagerly import all `theme.ts` files
 * from subdirectories, building a name-keyed registry at module load time.
 */

const themeModules = import.meta.glob('./*/theme.ts', { eager: true }) as Record<
  string,
  { default: Theme }
>

/** All registered themes, keyed by `theme.name`. */
export const themeRegistry = new Map<string, Theme>()

for (const mod of Object.values(themeModules)) {
  const theme = mod.default
  themeRegistry.set(theme.name, theme)
}

/**
 * Returns the default theme for the given OS color preference.
 *
 * - Dark preference: returns `ink-pixel-dark` if registered, otherwise the first available theme.
 * - Light preference: returns `ink-pixel-light` if registered, otherwise falls back to dark logic.
 *
 * Throws if the registry is empty (no themes discovered — build misconfiguration).
 */
export function getDefaultTheme(prefersDark: boolean): Theme {
  if (themeRegistry.size === 0) {
    throw new Error(
      'Theme registry is empty — no themes were discovered. Check theme file placement.',
    )
  }

  const preferredName = prefersDark ? 'ink-pixel-dark' : 'ink-pixel-light'
  const preferred = themeRegistry.get(preferredName)
  if (preferred) return preferred

  // Light theme doesn't exist yet — try dark as universal fallback
  const darkFallback = themeRegistry.get('ink-pixel-dark')
  if (darkFallback) return darkFallback

  // Last resort: first registered theme
  return themeRegistry.values().next().value as Theme
}

/** Checks whether a theme name exists in the registry. */
export function validateThemeName(name: string): boolean {
  return themeRegistry.has(name)
}
