import { computed, reactive, ref } from 'vue'

import { invokeGetSetting, invokeSaveSetting } from '@/ipc/settings'
import { createLogger } from '@/utils/logger'

import type { Command, DefaultBinding, KeybindingOverrides } from '@/types'

const log = createLogger('composables:useCommandRegistry')

// ---------------------------------------------------------------------------
// Default bindings — ordered by priority (first match wins for same key)
//
// 12 bindings total:
//   9 from ADR-013 (excluding modal.close and palette.close which stay
//     element-scoped per migration strategy)
//   + cheatSheet.close (Escape when modalOpen, registered by ShortcutCheatSheet)
//   + app.preventClose (Ctrl+W when no active tab — prevents WebView2 close)
//   + Ctrl+K as second binding for app.commandPalette
// ---------------------------------------------------------------------------

export const DEFAULT_BINDINGS: DefaultBinding[] = [
  // Escape candidates: most specific first
  { key: 'Escape', command: 'cheatSheet.close', when: ['modalOpen'] },

  // Session & tab commands
  //
  // `!terminalFocus` (T-015, R-005.2): these default combos are meaningful to
  // the Claude Code TUI / readline (Ctrl+W delete-word, Ctrl+P/N history,
  // Ctrl+B cursor-back, Ctrl+Tab, Ctrl+1-9), so they yield while a terminal
  // pane owns keyboard focus and the keystrokes fall through to the PTY.
  {
    key: 'Ctrl+KeyN',
    command: 'session.new',
    when: ['!modalOpen', '!paletteOpen', '!terminalFocus'],
  },
  {
    key: 'Ctrl+KeyW',
    command: 'tab.close',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
  },
  { key: 'Ctrl+KeyW', command: 'app.preventClose', when: ['!hasActiveTab', '!terminalFocus'] },
  { key: 'Ctrl+Tab', command: 'tab.next', when: ['hasActiveTab', '!modalOpen', '!terminalFocus'] },
  {
    key: 'Ctrl+Shift+Tab',
    command: 'tab.previous',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
  },
  { key: 'Ctrl+Shift+KeyT', command: 'tab.reopenClosed', when: ['!modalOpen', '!terminalFocus'] },
  {
    key: 'Ctrl+Digit1',
    command: 'tab.goTo1',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
  },
  {
    key: 'Ctrl+Digit2',
    command: 'tab.goTo2',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
  },
  {
    key: 'Ctrl+Digit3',
    command: 'tab.goTo3',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
  },
  {
    key: 'Ctrl+Digit4',
    command: 'tab.goTo4',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
  },
  {
    key: 'Ctrl+Digit5',
    command: 'tab.goTo5',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
  },
  {
    key: 'Ctrl+Digit6',
    command: 'tab.goTo6',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
  },
  {
    key: 'Ctrl+Digit7',
    command: 'tab.goTo7',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
  },
  {
    key: 'Ctrl+Digit8',
    command: 'tab.goTo8',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
  },
  {
    key: 'Ctrl+Digit9',
    command: 'tab.goTo9',
    when: ['hasActiveTab', '!modalOpen', '!terminalFocus'],
  },

  // App commands
  { key: 'Ctrl+KeyP', command: 'app.commandPalette', when: ['!modalOpen', '!terminalFocus'] },
  { key: 'Ctrl+KeyK', command: 'app.commandPalette', when: ['!modalOpen', '!terminalFocus'] },
  { key: 'Ctrl+KeyB', command: 'app.toggleSidebar', when: ['!modalOpen', '!terminalFocus'] },
  { key: 'Shift+Slash', command: 'app.showShortcuts', when: ['!modalOpen', '!inputFocused'] },

  // Terminal pane commands (T-015, R-005.3), registered by TerminalGrid.vue.
  // Intentionally NO `!terminalFocus`: they must fire while typing in a pane.
  // Conflict audit in design Section 6 / Key Decision 10; no unmodified keys
  // (R-005.6). Note: Ctrl+Alt+Arrow can collide with Intel graphics driver
  // hotkeys (legacy screen rotation) on some Windows machines; the defaults
  // are kept because every binding is user-rebindable, and the caveat is
  // documented in the "Terminal" group description in the cheat sheet.
  { key: 'Ctrl+Shift+KeyN', command: 'terminal.newPane', when: ['!modalOpen', '!paletteOpen'] },
  { key: 'Alt+Shift+Equal', command: 'terminal.splitRight', when: ['!modalOpen', '!paletteOpen'] },
  { key: 'Alt+Shift+Minus', command: 'terminal.splitDown', when: ['!modalOpen', '!paletteOpen'] },
  { key: 'Ctrl+Shift+KeyW', command: 'terminal.closePane', when: ['!modalOpen', '!paletteOpen'] },
  {
    key: 'Ctrl+Alt+ArrowRight',
    command: 'terminal.focusNext',
    when: ['!modalOpen', '!paletteOpen'],
  },
  {
    key: 'Ctrl+Alt+ArrowLeft',
    command: 'terminal.focusPrevious',
    when: ['!modalOpen', '!paletteOpen'],
  },

  // Lightbox commands — all gated by `lightbox-open` context flag set by
  // ImageLightbox.vue via useContextFlag. Handlers live in the component.
  // Registered ahead of any overlapping global shortcut so that when the
  // lightbox is open these take precedence (first-match-wins after `when`).
  { key: 'Escape', command: 'lightbox.close', when: ['lightbox-open'] },
  { key: 'ArrowRight', command: 'lightbox.next', when: ['lightbox-open'] },
  { key: 'ArrowLeft', command: 'lightbox.prev', when: ['lightbox-open'] },
  { key: 'Equal', command: 'lightbox.zoomIn', when: ['lightbox-open'] },
  { key: 'Shift+Equal', command: 'lightbox.zoomIn', when: ['lightbox-open'] },
  { key: 'Minus', command: 'lightbox.zoomOut', when: ['lightbox-open'] },
  { key: 'Digit0', command: 'lightbox.zoomReset', when: ['lightbox-open'] },
  { key: 'KeyC', command: 'lightbox.copyImage', when: ['lightbox-open'] },
]

// ---------------------------------------------------------------------------
// Module-level singleton state
// ---------------------------------------------------------------------------

const commands = reactive(new Map<string, Command>())
const contextFlags = reactive(new Map<string, boolean>())
const contextFlagCounts = new Map<string, number>()
const userOverrides = ref<KeybindingOverrides>({ version: 1, bindings: [] })

/** Cheat sheet visibility — toggled by the app.showShortcuts command */
export const cheatSheetOpen = ref(false)

// ---------------------------------------------------------------------------
// Printable character codes for input guard
// ---------------------------------------------------------------------------

const PRINTABLE_CODES = new Set([
  'Backquote',
  'Minus',
  'Equal',
  'BracketLeft',
  'BracketRight',
  'Backslash',
  'Semicolon',
  'Quote',
  'Comma',
  'Period',
  'Slash',
  'Space',
  'IntlBackslash',
])

// ---------------------------------------------------------------------------
// Modifier key codes to ignore in normalization
// ---------------------------------------------------------------------------

const MODIFIER_CODES = new Set([
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'ShiftLeft',
  'ShiftRight',
  'MetaLeft',
  'MetaRight',
])

// ---------------------------------------------------------------------------
// Pure functions (exported for testing)
// ---------------------------------------------------------------------------

/**
 * Normalize a keyboard event into a canonical key combo string.
 *
 * Modifier order is always Ctrl+Alt+Shift+Meta. Modifier-only presses
 * (e.g., pressing just Ctrl) return an empty string.
 *
 * Uses `event.code` for layout-independent key identification.
 */
export function normalizeKeyCombo(event: KeyboardEvent): string {
  const parts: string[] = []
  if (event.ctrlKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  if (event.metaKey) parts.push('Meta')
  if (!MODIFIER_CODES.has(event.code)) {
    parts.push(event.code)
  }
  return parts.join('+')
}

/**
 * Evaluate a command's `when` conditions against the current context flags.
 *
 * - Empty conditions array = always true
 * - `"flagName"` = flag must be true (defaults to false if missing)
 * - `"!flagName"` = flag must be false (defaults to false if missing)
 * - All conditions are AND-combined
 */
export function evaluateWhen(conditions: string[], flags: Map<string, boolean>): boolean {
  return conditions.every((cond) => {
    if (cond.startsWith('!')) {
      return !(flags.get(cond.slice(1)) ?? false)
    }
    return flags.get(cond) ?? false
  })
}

/**
 * Map of special key codes to human-readable display labels.
 */
const DISPLAY_MAP: Record<string, string> = {
  ArrowLeft: '\u2190',
  ArrowRight: '\u2192',
  ArrowUp: '\u2191',
  ArrowDown: '\u2193',
  Escape: 'Esc',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  Space: 'Space',
  Delete: 'Del',
  Backspace: 'Bksp',
  Slash: '/',
  Comma: ',',
  Tab: 'Tab',
}

/**
 * Format a canonical key combo string into a human-readable display label.
 *
 * `KeyN` -> `N`, `Digit1` -> `1`, `Escape` -> `Esc`, etc.
 */
export function formatKeyComboForDisplay(combo: string): string {
  return combo
    .split('+')
    .map((part) => {
      if (DISPLAY_MAP[part]) return DISPLAY_MAP[part]
      if (part.startsWith('Key')) return part.slice(3)
      if (part.startsWith('Digit')) return part.slice(5)
      if (part.startsWith('Numpad')) return `Num${part.slice(6)}`
      return part
    })
    .join('+')
}

// ---------------------------------------------------------------------------
// Resolved bindings (computed from defaults + user overrides)
// ---------------------------------------------------------------------------

const resolvedBindings = computed<Map<string, string[]>>(() => {
  const map = new Map<string, string[]>()

  // 1. Seed from defaults (preserving array order for candidate priority)
  for (const binding of DEFAULT_BINDINGS) {
    const existing = map.get(binding.key) ?? []
    existing.push(binding.command)
    map.set(binding.key, existing)
  }

  // 2. Apply user overrides
  for (const override of userOverrides.value.bindings) {
    if (override.command === '-') {
      // Unbind: remove all default commands for this key
      map.delete(override.key)
    } else {
      // Replace: clear defaults for this key, set user's command
      map.set(override.key, [override.command])
    }
  }

  return map
})

// ---------------------------------------------------------------------------
// Input guard: detect printable characters
// ---------------------------------------------------------------------------

/**
 * Determine if a keyboard event represents a printable character input.
 *
 * Modified keys (Ctrl, Alt, Meta) are NOT considered printable for guard
 * purposes — they always dispatch through the command system even when
 * inputFocused. Shift alone does not count as a modifier (Shift+A is
 * still printable).
 */
function isPrintableKey(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.altKey || event.metaKey) return false
  if (event.code.startsWith('Key')) return true
  if (event.code.startsWith('Digit')) return true
  if (PRINTABLE_CODES.has(event.code)) return true
  return false
}

// ---------------------------------------------------------------------------
// Input focus detection
// ---------------------------------------------------------------------------

const INPUT_SELECTORS = 'input, textarea, select, [contenteditable="true"]'

function checkInputFocused(): boolean {
  const el = document.activeElement
  return el !== null && el.matches(INPUT_SELECTORS)
}

// ---------------------------------------------------------------------------
// Dispatch handler
// ---------------------------------------------------------------------------

function handleKeydown(event: KeyboardEvent): void {
  const combo = normalizeKeyCombo(event)
  if (!combo) return // modifier-only press

  // Input guard: printable chars with no modifiers pass through when inputFocused
  if (contextFlags.get('inputFocused') && isPrintableKey(event)) {
    return
  }

  const candidates = resolvedBindings.value.get(combo)
  if (!candidates) return

  for (const commandId of candidates) {
    const cmd = commands.get(commandId)
    if (!cmd) continue
    if (evaluateWhen(cmd.when, contextFlags)) {
      log.debug('dispatching command', { commandId, combo })
      cmd.handler(event)
      event.stopPropagation()
      event.preventDefault()
      return
    }
  }
}

// ---------------------------------------------------------------------------
// Focus/blur tracking for inputFocused
// ---------------------------------------------------------------------------

function handleFocusIn(): void {
  contextFlags.set('inputFocused', checkInputFocused())
}

function handleFocusOut(): void {
  contextFlags.set('inputFocused', false)
}

// ---------------------------------------------------------------------------
// Context flag ref-counting
//
// Multiple components can set the same context flag (e.g., BaseModal and
// ShortcutCheatSheet both set "modalOpen"). Ref-counting ensures the flag
// stays true until ALL sources clear it.
//
// NOTE: This is Claudius-specific, NOT present in the prior-project reference.
// ---------------------------------------------------------------------------

/**
 * Increment a context flag's ref count. Flag becomes true when count > 0.
 */
export function incrementContextFlag(name: string): void {
  const count = (contextFlagCounts.get(name) ?? 0) + 1
  contextFlagCounts.set(name, count)
  contextFlags.set(name, count > 0)
}

/**
 * Decrement a context flag's ref count. Flag becomes false when count reaches 0.
 * Count is clamped at 0 to prevent negative values.
 */
export function decrementContextFlag(name: string): void {
  const count = Math.max(0, (contextFlagCounts.get(name) ?? 0) - 1)
  contextFlagCounts.set(name, count)
  contextFlags.set(name, count > 0)
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Initialize the command system.
 *
 * Registers capture-phase keydown listener, focus/blur listeners for
 * inputFocused auto-detection, and loads user keybinding overrides
 * from persistence. Falls back to defaults if persistence is unavailable.
 *
 * Must be called once from App.vue onMounted.
 */
export async function initCommandSystem(): Promise<void> {
  log.info('initializing command system')

  // Register capture-phase keydown listener
  document.addEventListener('keydown', handleKeydown, true)

  // Register focus/blur listeners for inputFocused auto-detection
  document.addEventListener('focusin', handleFocusIn, true)
  document.addEventListener('focusout', handleFocusOut, true)

  // Load user overrides from persistence
  try {
    const saved = await invokeGetSetting<KeybindingOverrides>('keybindings')
    if (saved) {
      userOverrides.value = saved
      log.info('loaded user keybinding overrides', {
        bindingCount: saved.bindings.length,
      })
    }
  } catch {
    // Silently fall back to defaults if persistence is unavailable
    log.warn('failed to load keybinding overrides, using defaults')
  }
}

/**
 * Register a command in the registry.
 */
export function registerCommand(cmd: Command): void {
  commands.set(cmd.id, cmd)
}

/**
 * Remove a command from the registry by ID.
 */
export function unregisterCommand(id: string): void {
  commands.delete(id)
}

/**
 * Set a context flag directly (non-ref-counted).
 *
 * Use this for flags with a single source (e.g., `inputFocused` which is
 * auto-detected). For flags that may have multiple sources (e.g., `modalOpen`),
 * use `incrementContextFlag` / `decrementContextFlag` instead.
 */
export function setContextFlag(name: string, value: boolean): void {
  contextFlags.set(name, value)
}

/**
 * Read the current value of a context flag.
 */
export function getContextFlag(name: string): boolean {
  return contextFlags.get(name) ?? false
}

/**
 * Get the reactive map of all registered commands.
 */
export function getCommands(): Map<string, Command> {
  return commands
}

/**
 * Get the resolved binding map (computed from defaults + user overrides).
 */
export function getResolvedBindings() {
  return resolvedBindings
}

/**
 * Find the key combo bound to a command, or null if unbound.
 *
 * Returns the first matching binding (user overrides may change this).
 */
export function getBindingForCommand(id: string): string | null {
  for (const [key, candidates] of resolvedBindings.value) {
    if (candidates.includes(id)) return key
  }
  return null
}

/**
 * Get the reactive user overrides ref.
 */
export function getUserOverrides() {
  return userOverrides
}

/**
 * Update and persist user keybinding overrides.
 */
export async function updateUserOverrides(overrides: KeybindingOverrides): Promise<void> {
  userOverrides.value = overrides
  await invokeSaveSetting('keybindings', overrides)
}

/**
 * Get the default binding list.
 */
export function getDefaultBindings(): DefaultBinding[] {
  return DEFAULT_BINDINGS
}

// ---------------------------------------------------------------------------
// Test helpers — reset internal state for test isolation
// ---------------------------------------------------------------------------

/**
 * Clear all registry state and remove event listeners.
 *
 * For use in test `beforeEach` only — not part of the public API.
 */
export function _resetForTesting(): void {
  commands.clear()
  contextFlags.clear()
  contextFlagCounts.clear()
  userOverrides.value = { version: 1, bindings: [] }
  cheatSheetOpen.value = false
  document.removeEventListener('keydown', handleKeydown, true)
  document.removeEventListener('focusin', handleFocusIn, true)
  document.removeEventListener('focusout', handleFocusOut, true)
}
