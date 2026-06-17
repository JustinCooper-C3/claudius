# ADR-013: Keyboard shortcut system with user-configurable keybindings

**Status:** Accepted
**Date:** 2026-03-18

## Context

Claudius has no centralized keyboard shortcut system. Keyboard handling is ad-hoc — components register their own `keydown` listeners independently:

| Component | Shortcut | Implementation |
|-----------|----------|----------------|
| App.vue | Ctrl+N, Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+1-9, Ctrl+Shift+T | `handleKeydown` function with manual `isOverlayActive()` guard |
| App.vue | Ctrl+P | Opens command palette via `useCommandPalette` |
| CommandPalette.vue | Escape, ArrowUp, ArrowDown, Enter | `@keydown` on overlay div |
| NewSessionModal.vue | ArrowUp, ArrowDown, Enter, Backspace, Home, End | `@keydown` on listbox container |
| BaseModal.vue | Escape, Tab | `handleKeydown` on backdrop div |
| BaseContextMenu.vue | Escape | Element-scoped handler |
| BaseInlineEdit.vue | Enter, Escape | `@keydown` on input |
| ChatInput.vue | Enter, Shift+Enter | `@keydown` on textarea |

This creates several problems:

1. **No discoverability.** Users cannot see what shortcuts exist or change them.
2. **No conflict resolution.** The `isOverlayActive()` guard in `App.vue` is a hand-rolled workaround for what should be a system-level concern. Every new modal or overlay requires editing this guard.
3. **Fragile overlay stacking.** `BaseModal` captures Tab/Escape on the backdrop div, while `NewSessionModal` handles ArrowUp/Down on the listbox container. The layering works by accident, not by design — one bad `stopPropagation()` breaks the chain.
4. **No extensibility.** Adding a shortcut requires choosing where to put the listener, manually guarding against input focus and overlay state, and coordinating with every other listener.
5. **Growing complexity.** Layer 3 (search, keyboard nav, multi-select) will add more shortcuts. Without a system, the ad-hoc approach will become unmaintainable.

Users expect configurable keyboard shortcuts — this is table stakes for a power-user desktop tool.

> **Prior art:** A prior project (`C:\projects\prior-project`) implemented this same system via an ADR. This ADR adapts that architecture for Claudius's domain and existing codebase.

## Decision

Implement a **command-based keyboard shortcut system** with three layers, adapted from a prior project's proven architecture.

### Layer 1: Command Registry

Commands are the first-class concept. A command is a named action with a handler function and activation conditions.

```
Command {
  id: string              // e.g., "session.new"
  label: string           // e.g., "New Session" (for settings UI + palette)
  group: string           // e.g., "Session" (for settings UI grouping)
  when: string[]          // context conditions, e.g., ["!modalOpen", "!inputFocused"]
  handler: (event: KeyboardEvent) => void
}
```

Commands are registered by components via a composable on mount and deregistered on unmount. The registry is a singleton (module-level reactive state, not provide/inject) — consistent with `useWorkspace`, `useCommandPalette`, and `useNewSession`.

### Layer 2: Keybinding Resolver

Keybindings map key combinations to command IDs. Two sources, merged at runtime:

1. **Default bindings** — defined in code, ship with the app.
2. **User overrides** — persisted in SQLite via the existing app settings infrastructure. Stores only deltas from defaults — additions, rebinds, and removals.

Merge strategy: user overrides win. A user can rebind a key to a different command, unbind a default, or bind an unbound command.

**The resolved binding map is `Map<string, string[]>`** — a key combo maps to an ordered list of candidate command IDs. Multiple commands can share the same key when they have non-overlapping `when` conditions (e.g., Escape bound to `modal.close` when `modalOpen` and `session.deselect` when `!modalOpen`). The dispatcher iterates candidates and fires the first whose `when` conditions pass.

**Key identification:** Bindings use `KeyboardEvent.code` for layout-independent key identification, not `KeyboardEvent.key`. Display labels are derived from `code` for the UI (e.g., `KeyF` displays as "F").

Key combo format: modifier-ordered string using `code` values. `Ctrl+Shift+KeyF`, `Alt+Delete`, `KeyF`, `Escape`. Modifiers always in canonical order: `Ctrl+Alt+Shift+Meta`.

### Layer 3: Context Stack

Context flags are reactive booleans that describe the current UI state. Commands declare required contexts via `when`. The `when` array supports both positive flags and `!`-prefixed negation.

Built-in context flags for Claudius:

| Flag | Set by | True when |
|------|--------|-----------|
| `inputFocused` | Global listener | Active element is input/textarea/contenteditable |
| `modalOpen` | BaseModal, NewSessionModal | Any modal/dialog is open |
| `paletteOpen` | CommandPalette | Command palette is visible |
| `sidebarFocused` | TheSidebar | Sidebar has focus |
| `hasActiveTab` | useWorkspace | One or more tabs open in current context |
| `isExecuting` | useProviderStore | A session is currently executing |

**Condition evaluation:**
- `"hasActiveTab"` → flag must be `true`
- `"!modalOpen"` → flag must be `false`
- All conditions AND-combined

### Dispatch Algorithm

Global listener on `document` in the **capture phase** (`addEventListener("keydown", handler, true)`). This ensures the command system intercepts events before element-scoped `@keydown` handlers.

When a key is pressed:

1. Normalize event → canonical key combo string (using `event.code` + modifier state).
2. **Input guard:** if `inputFocused` and key is a printable character with no modifiers → pass through. Non-printable keys (Escape, arrows, function keys) and modified keys (Ctrl+X) always dispatch.
3. Look up key combo → get candidate command ID list.
4. Iterate candidates. First whose `when` conditions all pass → call handler with `KeyboardEvent`, then `stopPropagation()` + `preventDefault()`.
5. No candidate passes → event falls through to element-scoped handlers and browser defaults.

### Discoverability

Three mechanisms:

1. **Inline shortcut hints.** `useShortcutLabel(commandId)` resolves the current binding for a command as a display string. Components render `<kbd>` tags in tooltips and menu items. Hints update reactively on rebind.

2. **Command palette.** Claudius already has `CommandPalette.vue` — extend it to be backed by the command registry. Existing search actions migrate to registered commands.

3. **Shortcut cheat sheet.** Bound to `Shift+?`. Read-only overlay grouped by command group, showing all commands and current bindings.

### Persistence

User overrides stored in SQLite `app_settings`:

```json
{
  "version": 1,
  "bindings": [
    { "key": "Ctrl+KeyG", "command": "session.new" },
    { "key": "Ctrl+KeyN", "command": "-" }
  ]
}
```

`"-"` as command means "unbind." The `version` field enables future migrations.

No new Rust types needed — opaque JSON through existing settings IPC.

### Default Keybindings (Initial)

| Key | Command | When | Label |
|-----|---------|------|-------|
| `Ctrl+KeyN` | `session.new` | `!modalOpen`, `!paletteOpen` | New Session |
| `Ctrl+KeyW` | `tab.close` | `hasActiveTab`, `!modalOpen` | Close Tab |
| `Ctrl+Tab` | `tab.next` | `hasActiveTab`, `!modalOpen` | Next Tab |
| `Ctrl+Shift+Tab` | `tab.previous` | `hasActiveTab`, `!modalOpen` | Previous Tab |
| `Ctrl+Shift+KeyT` | `tab.reopenClosed` | `!modalOpen` | Reopen Closed Tab |
| `Ctrl+Digit1`–`Ctrl+Digit9` | `tab.goTo1`–`tab.goTo9` | `hasActiveTab`, `!modalOpen` | Go to Tab 1–9 |
| `Ctrl+KeyP` | `app.commandPalette` | `!modalOpen` | Command Palette |
| `Ctrl+KeyB` | `app.toggleSidebar` | `!modalOpen` | Toggle Sidebar |
| `Escape` | `modal.close` | `modalOpen` | Close Modal |
| `Escape` | `palette.close` | `paletteOpen` | Close Palette |
| `Shift+Slash` | `app.showShortcuts` | `!modalOpen`, `!inputFocused` | Show Shortcuts |

### Migration Strategy

The capture-phase listener intercepts before element-scoped handlers. Components whose keys overlap with registered commands must be migrated together.

**Must migrate with initial implementation:**

1. `App.vue` `handleKeydown` — Ctrl+N, Ctrl+W, Ctrl+Tab, Ctrl+1-9 (all move to commands)
2. `CommandPalette.vue` — Ctrl+P open (registered as command; internal Escape/arrows remain element-scoped)
3. `isOverlayActive()` guard — replaced entirely by `when` conditions

**Can migrate incrementally:**

- `BaseModal` Escape/Tab (modal context, element-scoped is fine)
- `NewSessionModal` ArrowUp/Down/Enter (listbox context, element-scoped is correct)
- `ChatInput` Enter/Shift+Enter (input context, protected by `inputFocused` guard)
- `BaseInlineEdit` Enter/Escape (input context)
- `BaseContextMenu` Escape (element-scoped is fine)

## Consequences

### Positive

- **User-configurable shortcuts** — power users customize the app to their workflow.
- **Triple discoverability** — inline hints, command palette, cheat sheet.
- **Conflict-free by design** — `when` conditions with negation prevent ambiguity. Same key means different things in different contexts.
- **Eliminates `isOverlayActive()`** — every overlay sets `useContextFlag("modalOpen", visible)` instead of editing App.vue.
- **Proven architecture** — adapted from a prior project's production implementation, not invented from scratch.
- **Layer 3 ready** — search, keyboard nav, multi-select will register commands declaratively.

### Negative

- **Two systems temporarily** — during migration, some shortcuts are in the command system and some are ad-hoc. Mitigated by front-loading migration of the overlapping handlers in App.vue.
- **Context flag discipline** — components must set/unset flags correctly. A forgotten flag means a shortcut fires in the wrong context. Mitigated by keeping the flag set small and testing context gating.
- **`code` vs `key` trade-off** — `KeyboardEvent.code` is layout-independent, but pressing "W" on an AZERTY keyboard registers as `KeyZ`. Acceptable: users can rebind, display labels show physical keys, Tauri is Windows-primary.

### Neutral

- **No Rust involvement beyond persistence.** The entire system is frontend-only. Keybindings are persisted as opaque JSON through existing settings IPC.
- **Command IDs are a stable contract.** Once published, renaming a command ID breaks user overrides. The version field + migration function provides an escape hatch.
- **Prior project reference implementation** at `C:\projects\prior-project\src\composables\useCommandRegistry.ts` (and companion composables) can be ported and adapted rather than built from scratch.

## Alternatives Considered

### 1. Keep ad-hoc approach with better guards

Continue with `handleKeydown` in App.vue but improve the guard system. Rejected: doesn't solve discoverability, persistence, or user customization. Complexity scales linearly with shortcut count.

### 2. Vue directive (`v-shortcut`)

Custom directive that registers a shortcut on the element. Rejected: ties shortcuts to DOM elements, doesn't handle global shortcuts or context layering.

### 3. Third-party library (VueUse `useMagicKeys`, hotkeys.js)

These handle key detection but not command registration, context layering, persistence, or settings UI. We'd build the same system on top. The key detection part is trivial — the architecture is the hard part.

### 4. Tauri global shortcuts

Tauri's global shortcut API is for OS-level hotkeys (media keys), not in-app shortcuts. Wrong abstraction level.
