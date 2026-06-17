import { type DeepReadonly, type Ref, readonly, ref } from 'vue'

import { createLogger } from '@/utils/logger'
import { applyTheme } from './apply-theme'
import { getOsPrefersDark, onOsPreferenceChange, persistTheme } from './theme-persistence'
import { themeRegistry } from './themes'
import type { Theme } from './types'

const log = createLogger('core:useTheme')

// ---------------------------------------------------------------------------
// Module-level singleton state — shared across all callers of useTheme()
// ---------------------------------------------------------------------------

let currentTheme: Ref<Theme> | undefined
let availableThemes: Ref<string[]> | undefined
let osPrefersDark: Ref<boolean> | undefined
let initialized = false

/**
 * Singleton composable providing reactive access to the theme engine.
 *
 * The first call initializes module-level refs and subscribes to OS
 * color-scheme changes. Subsequent calls return the same refs.
 *
 * Matches the singleton pattern used by `useCommandPalette`.
 *
 * @returns Reactive theme state and switching capability.
 */
export function useTheme(): {
  currentTheme: Readonly<Ref<Theme>>
  availableThemes: DeepReadonly<Ref<string[]>>
  setTheme: (name: string) => void
  osPrefersDark: Readonly<Ref<boolean>>
} {
  if (!initialized) {
    // Resolve initial theme — pick the first registered theme as a safe default.
    // In practice, main.ts calls applyTheme(getInitialTheme()) before any component
    // mounts, so this fallback should never be hit in normal usage.
    const firstTheme = themeRegistry.values().next().value as Theme
    currentTheme = ref<Theme>(firstTheme)
    availableThemes = ref<string[]>([...themeRegistry.keys()])
    osPrefersDark = ref<boolean>(getOsPrefersDark())

    onOsPreferenceChange((prefersDark) => {
      osPrefersDark!.value = prefersDark
    })

    initialized = true
  }

  function setTheme(name: string): void {
    const theme = themeRegistry.get(name)
    if (!theme) {
      log.warn('setTheme called with unknown theme name', {
        name,
        available: [...themeRegistry.keys()],
      })
      return
    }

    applyTheme(theme)
    persistTheme(name)
    currentTheme!.value = theme
  }

  return {
    currentTheme: readonly(currentTheme!),
    availableThemes: readonly(availableThemes!),
    setTheme,
    osPrefersDark: readonly(osPrefersDark!),
  }
}
