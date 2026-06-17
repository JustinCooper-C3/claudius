/**
 * Theme engine public API.
 *
 * Consumers import from this barrel — never reach into internal files.
 *
 * Initialization flow (called from main.ts):
 *   applyTheme(getInitialTheme())
 */

export type { Theme } from './types'
export { applyTheme } from './apply-theme'
export { useTheme } from './use-theme'

import { getOsPrefersDark, getPersistedTheme } from './theme-persistence'
import { getDefaultTheme, themeRegistry, validateThemeName } from './themes'
import type { Theme } from './types'

/**
 * Resolves the theme to apply on app startup.
 *
 * 1. Read persisted theme name from localStorage.
 * 2. If valid (exists in registry), return that theme.
 * 3. If invalid or missing, check OS dark preference and return the appropriate default.
 */
export function getInitialTheme(): Theme {
  const persisted = getPersistedTheme()

  if (persisted && validateThemeName(persisted)) {
    return themeRegistry.get(persisted)!
  }

  return getDefaultTheme(getOsPrefersDark())
}
