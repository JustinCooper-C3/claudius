// ---------------------------------------------------------------------------
// Command types — used by useCommandRegistry, useCommands, useShortcutLabel
// ---------------------------------------------------------------------------

/** A registered command in the keyboard shortcut system. */
export interface Command {
  /** Unique identifier in `<domain>.<action>` camelCase format (e.g., "session.new"). */
  id: string
  /** Human-readable label (e.g., "New Session"). */
  label: string
  /** Grouping key for cheat sheet display (e.g., "Session"). */
  group: string
  /**
   * Optional descriptive text for the command's group, rendered under the
   * group header in the shortcut cheat sheet. When several commands in a
   * group provide one, the first non-empty description wins. Used by the
   * "Terminal" group to document known default-binding caveats (T-015).
   */
  groupDescription?: string
  /** Context conditions, AND-combined. Prefix with `!` for negation (e.g., ["!modalOpen", "!paletteOpen"]). */
  when: string[]
  /** Handler invoked when the command fires via keyboard shortcut or palette selection. */
  handler: (event: KeyboardEvent) => void
}

/** A single keybinding mapping a key combo to a command ID. */
export interface KeyBinding {
  /** Canonical key combo string (e.g., "Ctrl+KeyN"). */
  key: string
  /** Command ID to invoke, or "-" to unbind the key. */
  command: string
}

/** A default keybinding defined in code. */
export interface DefaultBinding {
  /** Canonical key combo string (e.g., "Ctrl+KeyN"). */
  key: string
  /** Command ID to invoke. */
  command: string
  /** Context conditions — mirrors the command's `when` for candidate ordering. */
  when: string[]
}

/** Persisted user keybinding overrides — stored as JSON in SQLite app_settings. */
export interface KeybindingOverrides {
  /** Schema version for future migrations. */
  version: number
  /** Delta from defaults — rebinds, additions, and removals. */
  bindings: KeyBinding[]
}
