const STORAGE_KEY = 'claudius-theme'

/**
 * Read the persisted theme name from localStorage.
 * Returns null if no theme has been stored.
 */
export function getPersistedTheme(): string | null {
  return localStorage.getItem(STORAGE_KEY)
}

/**
 * Persist the selected theme name to localStorage.
 */
export function persistTheme(name: string): void {
  localStorage.setItem(STORAGE_KEY, name)
}

/**
 * Check whether the OS prefers dark color scheme.
 */
export function getOsPrefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

/**
 * Subscribe to OS color-scheme preference changes.
 * Returns an unsubscribe function to remove the listener.
 */
export function onOsPreferenceChange(callback: (prefersDark: boolean) => void): () => void {
  const mq = window.matchMedia('(prefers-color-scheme: dark)')
  const handler = (e: MediaQueryListEvent) => callback(e.matches)
  mq.addEventListener('change', handler)
  return () => mq.removeEventListener('change', handler)
}
