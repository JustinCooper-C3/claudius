# Feature: Keyboard Shortcuts

## Overview

Claudius currently handles keyboard shortcuts through ad-hoc `keydown` listeners scattered across `App.vue`, `CommandPalette.vue`, `BaseModal.vue`, and other components. A manual `isOverlayActive()` guard in `App.vue` prevents shortcuts from firing when overlays are open, but this approach scales poorly — every new overlay or shortcut requires hand-editing the guard. There is no discoverability, no user customization, and no conflict resolution beyond "hope for the best."

This feature replaces the ad-hoc approach with a centralized command-based keyboard shortcut system. Commands are the first-class concept: named actions with handlers and context conditions. Keybindings map key combinations to commands. Context flags gate activation. Users can rebind shortcuts, and three discoverability mechanisms (inline hints, command palette, cheat sheet) make shortcuts visible.

The architecture is defined in [ADR-013](../../adr/013-keyboard-shortcut-system.md) and codified in [Section 13 of the coding standards](../../standards.md). A reference implementation exists in a prior project and will be ported and adapted.

## Glossary

| Term | Definition |
|------|------------|
| **Command** | A named action (e.g., `session.new`) with a handler function, display label, group, and `when` conditions that determine when it can fire |
| **Keybinding** | A mapping from a key combination string (e.g., `Ctrl+KeyN`) to one or more command IDs |
| **Context flag** | A reactive boolean (e.g., `modalOpen`, `inputFocused`) that describes current UI state and gates command activation |
| **Default binding** | A keybinding that ships with the app in code — the baseline configuration |
| **User override** | A delta from defaults persisted in SQLite — rebinds, additions, or unbinds |
| **Key combo** | A canonical string representation of modifier keys + `KeyboardEvent.code`, e.g., `Ctrl+Shift+KeyT` |
| **Capture phase** | The DOM event propagation phase where events travel root-to-target, before element-scoped handlers fire |

## User Stories

### US-001: Centralized shortcut dispatch
**As a** Claudius user,
**I want** keyboard shortcuts to be handled by a single system instead of scattered across components,
**So that** shortcuts behave consistently regardless of which component has focus.

**Acceptance Criteria:**
- [ ] R-001.1: A global capture-phase `keydown` listener dispatches all registered keyboard shortcuts
- [ ] R-001.2: Key combinations are identified using `KeyboardEvent.code` (layout-independent), not `KeyboardEvent.key`
- [ ] R-001.3: Modifier keys are normalized to canonical order: `Ctrl+Alt+Shift+Meta`
- [ ] R-001.4: When a command fires, the event is stopped via `stopPropagation()` and `preventDefault()`
- [ ] R-001.5: When no command matches a key press, the event falls through to element-scoped handlers and browser defaults
- [ ] R-001.6: Modifier-only key presses (e.g., pressing just Ctrl) are ignored by the dispatcher

### US-002: Context-aware shortcut activation
**As a** Claudius user,
**I want** shortcuts to only fire when appropriate for the current UI state,
**So that** Escape closes a modal when one is open but does something different when no modal is open.

**Acceptance Criteria:**
- [ ] R-002.1: Commands declare `when` conditions as an array of context flag names, with `!` prefix for negation
- [ ] R-002.2: All conditions in a `when` array are AND-combined — every condition must pass
- [ ] R-002.3: Six context flags are supported: `inputFocused`, `modalOpen`, `paletteOpen`, `sidebarFocused`, `hasActiveTab`, `isExecuting`
- [ ] R-002.4: `inputFocused` is automatically detected via `focusin`/`focusout` listeners on `document` (matching `input`, `textarea`, `select`, `[contenteditable="true"]`)
- [ ] R-002.5: When `inputFocused` is true and a printable character is pressed with no modifiers, the event passes through to the input (input guard)
- [ ] R-002.6: Non-printable keys (Escape, arrows, function keys) and modified keys (Ctrl+X) always dispatch through the command system even when `inputFocused`
- [ ] R-002.7: Multiple commands can share the same key combo when they have non-overlapping `when` conditions — the dispatcher tries candidates in order and fires the first match

### US-003: Component command registration
**As a** component author,
**I want** to register commands declaratively via a composable,
**So that** commands are scoped to component lifecycle and auto-cleaned on unmount.

**Acceptance Criteria:**
- [ ] R-003.1: `useCommands(commands)` composable registers an array of commands on mount and deregisters them on unmount
- [ ] R-003.2: `useContextFlag(name, ref)` composable watches a reactive boolean and syncs it to the context flag system, cleaning up on unmount
- [ ] R-003.3: The command registry is module-level singleton state (not Pinia, not provide/inject) — consistent with existing composable patterns (`useWorkspace`, `useCommandPalette`)
- [ ] R-003.4: Each command has: `id` (string), `label` (string), `group` (string), `when` (string[]), `handler` (function)
- [ ] R-003.5: Command IDs follow `<domain>.<action>` format in camelCase (e.g., `session.new`, `tab.close`)

### US-004: Default keybindings and App.vue migration
**As a** Claudius user,
**I want** all existing keyboard shortcuts to continue working after the migration,
**So that** the transition to the command system is seamless.

**Acceptance Criteria:**
- [ ] R-004.1: All 11 default keybindings from ADR-013 are registered: `session.new`, `tab.close`, `tab.next`, `tab.previous`, `tab.reopenClosed`, `tab.goTo1`–`tab.goTo9`, `app.commandPalette`, `app.toggleSidebar`, `modal.close`, `palette.close`, `app.showShortcuts`
- [ ] R-004.2: `App.vue` `handleKeydown` function is removed — all shortcuts move to registered commands
- [ ] R-004.3: `isOverlayActive()` guard in `App.vue` is eliminated — replaced entirely by `when` conditions on commands
- [ ] R-004.4: `useCommandPalette` no longer registers its own global `keydown` listener — `Ctrl+P` is handled by the command system
- [ ] R-004.5: `Ctrl+B` toggles sidebar regardless of modal state (matching current behavior where it is not gated by `isOverlayActive()`)
- [ ] R-004.6: `Ctrl+W` prevents WebView2 window close (matching current `preventDefault()` behavior)

### US-005: Shortcut discoverability via inline hints
**As a** Claudius user,
**I want** to see keyboard shortcuts next to their associated actions in the UI,
**So that** I can learn shortcuts organically while using the app.

**Acceptance Criteria:**
- [ ] R-005.1: `useShortcutLabel(commandId)` composable returns a computed display string for a command's current keybinding (e.g., `Ctrl+N`)
- [ ] R-005.2: Display labels translate `KeyboardEvent.code` values to human-readable labels: `KeyN` -> `N`, `Digit1` -> `1`, `Escape` -> `Esc`, arrow keys -> symbols
- [ ] R-005.3: Labels update reactively when a user rebinds a shortcut
- [ ] R-005.4: Unbound commands return an empty string from `useShortcutLabel`

### US-006: Shortcut cheat sheet overlay
**As a** Claudius user,
**I want** to see all available shortcuts in one place,
**So that** I can quickly look up any shortcut without memorizing them.

**Acceptance Criteria:**
- [ ] R-006.1: `Shift+?` (`Shift+Slash`) opens a read-only cheat sheet overlay when no modal is open and no input is focused
- [ ] R-006.2: The cheat sheet displays all registered commands grouped by their `group` field
- [ ] R-006.3: Each entry shows the command label and its current keybinding (reflecting user overrides)
- [ ] R-006.4: The cheat sheet closes on Escape or clicking outside
- [ ] R-006.5: The cheat sheet component is placed at `src/components/base/ShortcutCheatSheet.vue` per standards

### US-007: Command palette integration
**As a** Claudius user,
**I want** the command palette to show all registered commands with their shortcuts,
**So that** I can discover and execute any command from one place.

**Acceptance Criteria:**
- [ ] R-007.1: The existing `CommandPalette.vue` is extended to include registered commands from the command registry
- [ ] R-007.2: Each command entry in the palette displays its label and current keybinding hint
- [ ] R-007.3: Commands are searchable by label text in the palette's fuzzy search
- [ ] R-007.4: Selecting a command from the palette executes its handler
- [ ] R-007.5: Commands whose `when` conditions are not currently met are either hidden or visually distinguished (not executable)

### US-008: Keybinding persistence
**As a** Claudius user,
**I want** my custom keybinding overrides to persist across app restarts,
**So that** I don't have to reconfigure shortcuts every time I launch the app.

**Acceptance Criteria:**
- [ ] R-008.1: User overrides are stored as JSON in SQLite `app_settings` via the existing settings IPC infrastructure
- [ ] R-008.2: Only deltas from defaults are persisted — additions, rebinds, and removals
- [ ] R-008.3: The persistence format uses `{ version: 1, bindings: [{ key, command }] }` where `"-"` as command means "unbind"
- [ ] R-008.4: User overrides are loaded at system initialization and merged with defaults (user overrides win)
- [ ] R-008.5: The system gracefully falls back to defaults if persistence is unavailable or corrupt

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| `useCommandRegistry.ts` | Unit | Key combo normalization (modifier order, code-based, modifier-only rejection) |
| `useCommandRegistry.ts` | Unit | `evaluateWhen` condition evaluation (positive flags, negated flags, AND combination, missing flags) |
| `useCommandRegistry.ts` | Unit | Input guard (printable chars pass through when `inputFocused`, modified keys dispatch) |
| `useCommandRegistry.ts` | Unit | Resolved binding map computation (defaults, user overrides, unbinds) |
| `useCommandRegistry.ts` | Unit | Dispatch: correct command fires based on key combo + context; no match falls through |
| `useCommandRegistry.ts` | Unit | `formatKeyComboForDisplay` (Key/Digit prefix stripping, special key mapping) |
| `useCommands.ts` | Unit | Commands registered on mount, deregistered on unmount |
| `useContextFlag.ts` | Unit | Flag syncs with source ref, resets on unmount |
| `useShortcutLabel.ts` | Unit | Returns display label for bound command, empty string for unbound |
| `ShortcutCheatSheet.vue` | Unit | Renders grouped commands with labels and bindings |
| `CommandPalette.vue` | Unit | Registry-backed commands appear in search results with shortcut hints |
| App.vue migration | Integration | All 11 default keybindings fire correctly with proper context gating |
| Persistence | Unit | Load/save user overrides, merge with defaults, handle corrupt data |
| `_resetForTesting` | — | Registry exposes a test-only reset function for test isolation between specs |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- **Settings UI for keybinding customization** — deferred to a future spec. Users can rebind via the persistence layer but there is no visual rebinding UI in this spec.
- **Incremental migration of element-scoped handlers** — `BaseModal` (Escape/Tab), `NewSessionModal` (arrows/Enter), `ChatInput` (Enter/Shift+Enter), `BaseInlineEdit` (Enter/Escape), `BaseContextMenu` (Escape) all remain element-scoped per ADR-013. No overlap risk with registered commands.
- **macOS modifier mapping** — Claudius is Windows-primary (Tauri + WebView2). macOS Cmd key mapping is deferred.
- **Chord/sequence shortcuts** — only single key combinations are supported (e.g., `Ctrl+K Ctrl+S` style chords are not in scope).
- **New shortcut additions beyond the 11 defaults** — future features register their own commands. This spec builds the system and migrates existing shortcuts.

## Dependencies

- **ADR-013** — architectural decisions are locked. This spec implements, not re-decides.
- **Existing settings IPC** — keybinding persistence uses the existing `app_settings` SQLite infrastructure. If this infrastructure does not yet exist, a minimal implementation is needed (opaque JSON get/set).
- **Prior project reference implementation**: `C:\projects\prior-project\src\composables\useCommandRegistry.ts` and companion files are the porting source. Adapt for Claudius domain, don't copy verbatim.
- **Existing `CommandPalette.vue`** and `useCommandPalette.ts` — must be refactored to work with the registry rather than replaced wholesale.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| ADR-013: Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | Defines the full architecture, dispatch algorithm, context flags, default bindings, and migration strategy |
| Coding Standards Section 13 | `docs/standards.md` (Section 13) | Command ID naming, key combo format, file placement, context flags table, checklist for adding shortcuts |
| Prior project useCommandRegistry | `C:\projects\prior-project\src\composables\useCommandRegistry.ts` | Reference implementation to port: singleton registry, dispatcher, binding resolver, test helpers |
| Prior project useCommands | `C:\projects\prior-project\src\composables\useCommands.ts` | Reference for component command registration composable |
| Prior project useContextFlag | `C:\projects\prior-project\src\composables\useContextFlag.ts` | Reference for context flag composable |
| Prior project useShortcutLabel | `C:\projects\prior-project\src\composables\useShortcutLabel.ts` | Reference for shortcut display label composable |
| App.vue | `src/App.vue` | Current ad-hoc keyboard handling to migrate (lines 104-179) |
| useCommandPalette | `src/composables/useCommandPalette.ts` | Current Ctrl+P/K handler to migrate into the command system |
| Vue Overlay Pattern | `docs/patterns/vue-overlay.vue` | Pattern template for the cheat sheet overlay |
| Vue Composable Pattern | `docs/patterns/vue-composable.ts` | Pattern template for new composables |
| Accessibility Standards | `docs/standards/accessibility.md` | Keyboard navigation and focus management standards |
| Product Vision | `docs/vision.md` | Power-user desktop tool positioning that motivates configurable shortcuts |

## Open Questions

- [ ] **OQ-1: Settings IPC readiness.** Does the `app_settings` SQLite infrastructure already exist, or does this spec need to include a minimal get/set implementation for opaque JSON settings? (Check `src-tauri/src/commands/` and `src/ipc/` for existing settings commands.)
- [ ] **OQ-2: Command palette action types.** The current `CommandPalette.vue` uses a `PaletteAction` type with variants like `select-project`, `new-session`, etc. Should registry commands be a new category alongside existing palette actions, or should existing actions be migrated to commands? The former is simpler for this spec; the latter is cleaner long-term.
- [ ] **OQ-3: Escape priority with cheat sheet.** The cheat sheet opens on `Shift+?` and closes on Escape. Should `palette.close` or `modal.close` take priority over a hypothetical `cheatSheet.close` when the cheat sheet is open? Need to define whether the cheat sheet sets `modalOpen` or gets its own context flag.

## Review

_Not yet reviewed. Run `/spec-review keyboard-shortcuts` to analyze this document against the codebase._
