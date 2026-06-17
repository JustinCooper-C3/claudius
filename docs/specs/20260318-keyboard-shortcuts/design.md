# Design: Keyboard Shortcuts

## Technical Overview

A frontend-only, command-based keyboard shortcut system built as a set of Vue composables and one overlay component. The system introduces a singleton command registry (`useCommandRegistry.ts`), three consumer composables (`useCommands`, `useContextFlag`, `useShortcutLabel`), a cheat sheet overlay, and migration of existing palette actions to registry commands. Two thin Rust commands provide settings persistence for user keybinding overrides.

The system is ported from a prior project's production implementation (`C:\projects\prior-project\src\composables\useCommandRegistry.ts`) and adapted for Claudius's domain (sessions, tabs, sidebar) rather than the prior project's (media, grid, preview). The architecture follows ADR-013 exactly.

Four integration points: `App.vue` (init + overlay mounting + migration of `handleKeydown`), `useCommandPalette.ts` (migration of Ctrl+P listener), `CommandPalette.vue` (extended to show registry commands with shortcut hints), and a new `src/ipc/settings.ts` for keybinding persistence.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| None | - | - |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| ADR-013: Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | Full architecture, dispatch algorithm, context flags, default bindings, migration strategy |
| Coding Standards Section 13 | `docs/standards.md` (Section 13) | Command ID naming, key combo format, file placement, context flags table |
| Prior project useCommandRegistry | `C:\projects\prior-project\src\composables\useCommandRegistry.ts` | Reference implementation: singleton registry, dispatcher, binding resolver |
| Prior project useCommands | `C:\projects\prior-project\src\composables\useCommands.ts` | Component registration composable pattern |
| Prior project useContextFlag | `C:\projects\prior-project\src\composables\useContextFlag.ts` | Context flag binding composable pattern |
| Prior project useShortcutLabel | `C:\projects\prior-project\src\composables\useShortcutLabel.ts` | Display label composable pattern |
| Prior project ShortcutCheatSheet | `C:\projects\prior-project\src\components\base\ShortcutCheatSheet.vue` | Cheat sheet overlay UI reference |
| Prior project CommandPalette | `C:\projects\prior-project\src\components\base\CommandPalette.vue` | Registry-backed palette reference |
| Prior project design.md | `C:\projects\prior-project\docs\specs\20260316-keyboard-shortcuts\design.md` | Full design reference for the ported system |
| App.vue | `src/App.vue` | Current `handleKeydown`, `isOverlayActive()`, all shortcut wiring to migrate |
| useCommandPalette | `src/composables/useCommandPalette.ts` | Current Ctrl+P/K handler to migrate |
| usePaletteSearch | `src/composables/usePaletteSearch.ts` | Static ACTIONS array to migrate to registry commands |
| CommandPalette.vue | `src/components/CommandPalette.vue` | Existing palette to extend with registry commands |
| BaseModal.vue | `src/components/base/BaseModal.vue` | Modal Escape/Tab handling (stays element-scoped) |
| NewSessionModal.vue | `src/components/sidebar/NewSessionModal.vue` | Modal that sets `modalOpen` flag (via BaseModal) |
| useWorkspace | `src/composables/useWorkspace.ts` | Singleton composable pattern reference, `hasActiveTab` source |
| useNewSession | `src/composables/useNewSession.ts` | Singleton composable pattern reference |
| Palette types | `src/types/palette.ts` | `PaletteAction`, `PaletteItem`, `PaletteCategory` types |
| IPC invoke wrapper | `src/ipc/invoke.ts` | `typedInvoke<T>` pattern for new settings IPC |
| IPC barrel | `src/ipc/index.ts` | Must export new settings wrappers |
| Composable barrel | `src/composables/index.ts` | Must export new composables |
| Browser commands | `src-tauri/src/commands/browser.rs` | Tauri command pattern reference |
| Command registration | `src-tauri/src/commands/mod.rs` | Module registration pattern |
| lib.rs | `src-tauri/src/lib.rs` | `invoke_handler` registration, managed state |
| Stores | `src/stores/useProviderStore.ts`, `src/stores/useBrowserStore.ts` | `isExecuting` and `hasActiveTab` state sources |
| Test factories | `src/test/factories.ts` | Shared factory pattern |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA, focus management, keyboard nav requirements |
| Vue Overlay Pattern | `docs/patterns/vue-overlay.vue` | Overlay component pattern |

## Technical Approach

### Section 1: TypeScript Types

New types in `src/types/command.ts` (new file, re-exported from barrel):

```ts
/** A registered command in the keyboard shortcut system */
export interface Command {
  id: string              // e.g., "session.new"
  label: string           // e.g., "New Session"
  group: string           // e.g., "Session" — for cheat sheet grouping
  when: string[]          // context conditions, e.g., ["!modalOpen", "!paletteOpen"]
  handler: (event: KeyboardEvent) => void
}

/** A single keybinding mapping a key combo to a command ID */
export interface KeyBinding {
  key: string             // canonical key combo, e.g., "Ctrl+KeyN"
  command: string         // command ID or "-" to unbind
}

/** A default keybinding defined in code */
export interface DefaultBinding {
  key: string             // canonical key combo
  command: string         // command ID
  when: string[]          // mirrors the command's when (for candidate ordering)
}

/** Persisted user overrides — stored as JSON in SQLite app_settings */
export interface KeybindingOverrides {
  version: number         // schema version for migrations
  bindings: KeyBinding[]  // delta from defaults
}
```

### Section 2: Singleton Command Registry (`useCommandRegistry.ts`)

Module-level reactive state — not Pinia, not provide/inject. Consistent with `useWorkspace` and `useNewSession` singleton patterns in this codebase.

**State shape:**

```
commands: reactive(Map<string, Command>)
contextFlags: reactive(Map<string, boolean>)
userOverrides: ref<KeybindingOverrides>({ version: 1, bindings: [] })
resolvedBindings: computed<Map<string, string[]>>  // derived from defaults + overrides
```

**Default bindings constant** — the 11 bindings from ADR-013, ordered by priority (most constrained first for same-key candidates):

| Key | Command | When |
|-----|---------|------|
| `Escape` | `modal.close` | `["modalOpen"]` |
| `Escape` | `palette.close` | `["paletteOpen"]` |
| `Ctrl+KeyN` | `session.new` | `["!modalOpen", "!paletteOpen"]` |
| `Ctrl+KeyW` | `tab.close` | `["hasActiveTab", "!modalOpen"]` |
| `Ctrl+Tab` | `tab.next` | `["hasActiveTab", "!modalOpen"]` |
| `Ctrl+Shift+Tab` | `tab.previous` | `["hasActiveTab", "!modalOpen"]` |
| `Ctrl+Shift+KeyT` | `tab.reopenClosed` | `["!modalOpen"]` |
| `Ctrl+Digit1`–`Ctrl+Digit9` | `tab.goTo1`–`tab.goTo9` | `["hasActiveTab", "!modalOpen"]` |
| `Ctrl+KeyP` | `app.commandPalette` | `["!modalOpen"]` |
| `Ctrl+KeyB` | `app.toggleSidebar` | `[]` |
| `Shift+Slash` | `app.showShortcuts` | `["!modalOpen", "!inputFocused"]` |

Note: `app.toggleSidebar` has empty `when` — it fires regardless of modal state (matching current behavior where `Ctrl+B` is not gated by `isOverlayActive()`).

**Resolved binding map** — `Map<string, string[]>` built from defaults + user overrides:

1. Seed from `DEFAULT_BINDINGS` array (preserving array order for candidate priority).
2. For each user override with `command: "-"`, remove all default commands for that key.
3. For each user override with a real command, replace defaults for that key.

**Global dispatch listener** — initialized once via `initCommandSystem()`, called from `App.vue onMounted`:

1. `document.addEventListener("keydown", handleKeydown, true)` — capture phase.
2. `document.addEventListener("focusin", handleFocusIn, true)` — auto-detect `inputFocused`.
3. `document.addEventListener("focusout", handleFocusOut, true)` — clear `inputFocused`.
4. Load user overrides from SQLite via `invokeGetSetting("keybindings")`.

**Dispatch algorithm** (per ADR-013):

1. `normalizeKeyCombo(event)` — canonical string from `event.code` + modifier state. Canonical modifier order: `Ctrl+Alt+Shift+Meta`. Modifier-only presses (code is ControlLeft/Right, etc.) produce empty string — ignored.
2. **Input guard** — if `inputFocused` is true and key is printable with no modifiers, pass through. Printable = `event.code` starts with `Key` or `Digit`, or is one of the punctuation/space codes. Shift alone does not count as a modifier for this guard.
3. Look up `resolvedBindings.get(combo)` for candidate command IDs.
4. Iterate candidates. For each, evaluate `when` conditions against `contextFlags`. First match fires handler, then `stopPropagation()` + `preventDefault()`.
5. No match — event falls through to element-scoped handlers.

**Condition evaluator:**

```
evaluateWhen(conditions, flags): boolean
  - Empty conditions → always true
  - "flagName" → flags.get(flagName) ?? false
  - "!flagName" → !(flags.get(flagName) ?? false)
  - All AND-combined (every())
```

**Display label formatter** (`formatKeyComboForDisplay`):

| Code Pattern | Display |
|-------------|---------|
| `KeyX` | `X` (strip "Key" prefix) |
| `DigitN` | `N` (strip "Digit" prefix) |
| `NumpadN` | `NumN` (strip "Numpad", prefix "Num") |
| `Escape` | `Esc` |
| `ArrowLeft/Right/Up/Down` | arrow symbols |
| `PageUp/PageDown` | `PgUp`/`PgDn` |
| `Delete` | `Del` |
| `Backspace` | `Bksp` |
| `Slash` | `/` |
| `Comma` | `,` |
| `Space` | `Space` |
| `Tab` | `Tab` |
| Modifiers | `Ctrl`, `Alt`, `Shift`, `Meta` |

**Exported API:**

| Export | Type | Purpose |
|--------|------|---------|
| `initCommandSystem()` | `async () => void` | Initialize global listener + load overrides. Called once from App.vue. |
| `registerCommand(cmd)` | `(Command) => void` | Add command to registry |
| `unregisterCommand(id)` | `(string) => void` | Remove command from registry |
| `setContextFlag(name, value)` | `(string, boolean) => void` | Set context flag |
| `getContextFlag(name)` | `(string) => boolean` | Read context flag |
| `getCommands()` | `() => Map<string, Command>` | Reactive map of all registered commands |
| `getResolvedBindings()` | `() => ComputedRef<Map<string, string[]>>` | Reactive resolved binding map |
| `getBindingForCommand(id)` | `(string) => string \| null` | Find key combo for a command |
| `getUserOverrides()` | `() => Ref<KeybindingOverrides>` | Reactive user overrides |
| `updateUserOverrides(overrides)` | `(KeybindingOverrides) => Promise<void>` | Persist overrides via IPC |
| `getDefaultBindings()` | `() => DefaultBinding[]` | Default binding list |
| `DEFAULT_BINDINGS` | `DefaultBinding[]` | Const array (exported for tests + cheat sheet) |
| `normalizeKeyCombo(event)` | `(KeyboardEvent) => string` | Pure function (exported for testing) |
| `evaluateWhen(conditions, flags)` | `(string[], Map<string, boolean>) => boolean` | Pure function (exported for testing) |
| `formatKeyComboForDisplay(combo)` | `(string) => string` | Pure function (exported for testing) |
| `cheatSheetOpen` | `Ref<boolean>` | Module-level visibility state for cheat sheet |
| `_resetForTesting()` | `() => void` | Clear all state + remove listeners (test isolation) |

### Section 3: Consumer Composables

**`useCommands(commands: Command[])`** — `src/composables/useCommands.ts`

Registers command array on `onMounted`, deregisters on `onUnmounted`. Direct port from a prior project. Commands are static for the component lifetime, no reactive input.

**`useContextFlag(name: string, source: Ref<boolean>)`** — `src/composables/useContextFlag.ts`

Watches a reactive boolean and syncs to `setContextFlag`. Cleans up on `onUnmounted` by setting the flag to `false`. Direct port.

**`useShortcutLabel(commandId: string)`** — `src/composables/useShortcutLabel.ts`

Returns `ComputedRef<string>` — the display label for a command's current binding. Returns empty string if unbound. Reactive — updates on rebind.

### Section 4: Settings IPC (Rust + Frontend)

Settings IPC does not exist yet. Must build a minimal opaque JSON get/set for `app_settings`.

**Rust side** — `crates/claudius-core/src/core/settings/` (new module):

A `Settings` trait in `core/settings/traits.rs`:

```rust
#[async_trait]
pub trait Settings: Send + Sync {
    async fn get_setting(&self, key: &str) -> Result<Option<serde_json::Value>, SettingsError>;
    async fn save_setting(&self, key: &str, value: &serde_json::Value) -> Result<(), SettingsError>;
}
```

Error type `SettingsError` in `core/settings/error.rs` (following `BrowserError` pattern).

**Feature implementation** — `crates/claudius-core/src/features/settings/sqlite.rs`:

`SqliteSettings` struct backed by a SQLite `app_settings` table with `(key TEXT PRIMARY KEY, value TEXT)`. Uses `rusqlite` directly — same pattern as existing SQLite usage. Creates the table on first use if it doesn't exist.

**Tauri commands** — `src-tauri/src/commands/settings.rs`:

Two thin commands:

```rust
#[tauri::command]
pub async fn get_setting(
    key: String,
    settings: State<'_, Arc<dyn Settings>>,
) -> Result<Option<serde_json::Value>, CommandError>

#[tauri::command]
pub async fn save_setting(
    key: String,
    value: serde_json::Value,
    settings: State<'_, Arc<dyn Settings>>,
) -> Result<(), CommandError>
```

Generic get/set — not keybinding-specific. Reusable for any future settings (theme preferences, UI state, etc.).

**Frontend IPC** — `src/ipc/settings.ts` (new file):

```ts
export async function invokeGetSetting<T>(key: string): Promise<T | null> {
  return typedInvoke<T | null>('get_setting', { key })
}

export async function invokeSaveSetting<T>(key: string, value: T): Promise<void> {
  return typedInvoke<void>('save_setting', { key, value })
}
```

**Managed state setup** — `src-tauri/src/lib.rs`:

Create `SqliteSettings` with the `.claudius/` database path. Register as `Arc<dyn Settings>`. The SQLite database path follows ADR-011 (`~/.claudius/claudius.db` or similar).

### Section 5: Command Palette Migration (OQ-2 Resolution)

Per user decision, existing palette actions **migrate** to registry commands. The palette becomes registry-backed.

**Migration plan:**

1. The `ACTIONS` array in `usePaletteSearch.ts` contains 4 static actions: `new-session`, `fork-session`, `organize-projects`, `manage-templates`. These become registered commands in the registry.

2. `CommandPalette.vue` is modified to show two result categories:
   - **Registry commands** — from `getCommands()`, displayed with shortcut hints from `getBindingForCommand()`. These include all registered commands (session, tab, app commands).
   - **Search results** — projects and sessions from `usePaletteSearch`, exactly as today.

3. The palette's data source becomes a **union** of registry commands and store-backed search results. When query is empty, show recent sessions + projects + all registry commands. When query is non-empty, score registry commands by label match alongside existing fuzzy search.

4. `PaletteCategory` type gains a new variant: `'commands'`. `PaletteCategoryGroup` and `PALETTE_CATEGORY_LABELS` are updated.

5. `PaletteAction` type gains a new variant: `{ type: 'execute-command'; commandId: string }`. When the palette selects this action, it calls `getCommands().get(commandId)?.handler(new KeyboardEvent("keydown"))`.

6. Existing action handlers in `App.vue handlePaletteSelect` remain for `select-project`, `select-session`. The `new-session` and `manage-templates` palette actions are replaced by their registry command counterparts (`session.new`, `app.manageTemplates`). `fork-session` and `organize-projects` remain as palette-only actions (no keybinding) until they have registered commands.

**`useCommandPalette.ts` migration:**

- Remove the `handleKeydown` function and `onMounted`/`onUnmounted` listener registration.
- `Ctrl+P` is now handled by the `app.commandPalette` registry command.
- `open()`, `close()`, `toggle()`, `isOpen` remain — used by the command handler and palette component.
- Focus restoration logic (`previousActiveElement`) remains in the composable.

### Section 6: Cheat Sheet Component

**`ShortcutCheatSheet.vue`** — `src/components/base/ShortcutCheatSheet.vue`

Ported from a prior project's `ShortcutCheatSheet.vue`, adapted for Claudius theme tokens. Teleported to body. Visibility controlled by `cheatSheetOpen` ref from `useCommandRegistry.ts`.

Per OQ-3 resolution: the cheat sheet sets `modalOpen` context flag (standard modal behavior). This means when it's open, `modal.close` (Escape) fires — but the cheat sheet doesn't use `modal.close`. Instead, the cheat sheet has element-scoped `@keydown` that catches Escape and closes itself. Since the command system's capture phase fires first and `modal.close` is bound to Escape with `when: ["modalOpen"]`, the `app.showShortcuts` command handler registers `modal.close` to close the cheat sheet, OR — simpler — the cheat sheet handles its own Escape at the element level and the `modalOpen` flag simply prevents other shortcuts from firing while it's open.

Resolution: the `app.showShortcuts` command toggles `cheatSheetOpen`. The cheat sheet component calls `useContextFlag("modalOpen", cheatSheetOpen)` to set the modal flag. Escape handling: the cheat sheet uses element-scoped `@keydown.escape` to close itself (sets `cheatSheetOpen.value = false`). The capture-phase dispatcher would try `modal.close` first (since `modalOpen` is true), but `modal.close`'s handler calls `emit('close')` on BaseModal — which the cheat sheet doesn't use. So either:

(a) Register a `cheatSheet.close` command bound to Escape with `when: ["modalOpen"]` that fires before `modal.close`, or
(b) Have the cheat sheet's element-scoped handler catch Escape before the command system.

Option (a) is cleaner. Add a `cheatSheet.close` entry to `DEFAULT_BINDINGS` bound to Escape with `when: ["modalOpen"]`, placed BEFORE `modal.close` in the array. The cheat sheet component registers this command via `useCommands`. When cheat sheet is not mounted, the command is not registered, so `modal.close` takes over as fallback.

Wait — the cheat sheet component registers `cheatSheet.close` via `useCommands` on mount. When the command system encounters Escape with `modalOpen: true`, it finds candidates `[cheatSheet.close, modal.close]`. `cheatSheet.close`'s `when` is `["modalOpen"]` and it's registered, so it fires. When the cheat sheet is unmounted, `cheatSheet.close` is deregistered, so only `modal.close` is in the candidate list.

But `cheatSheet.close` should NOT be in `DEFAULT_BINDINGS` — default bindings are static, but the command is only registered when the component mounts. This is fine: the binding maps key-to-commandId, and the dispatcher skips commands not found in the registry. So we add `{ key: "Escape", command: "cheatSheet.close", when: ["modalOpen"] }` to DEFAULT_BINDINGS before `modal.close`, and the cheat sheet component registers the command handler via `useCommands`.

Actually, simpler: don't add `cheatSheet.close` to DEFAULT_BINDINGS at all. Just have the cheat sheet's Escape handled at the element level. The capture phase dispatcher looks up Escape candidates: `modal.close` with `when: ["modalOpen"]`. If `modal.close` is registered (it is, by App.vue or BaseModal), it fires. Its handler would need to know about the cheat sheet... That's circular.

Final approach: The cheat sheet component registers `cheatSheet.close` as a command via `useCommands`, bound to Escape. We add `{ key: "Escape", command: "cheatSheet.close", when: ["modalOpen"] }` to DEFAULT_BINDINGS before `modal.close`. When the cheat sheet is mounted, its command is registered and fires first. When unmounted, the command is absent from the registry and the dispatcher skips it, falling through to `modal.close`.

Updated DEFAULT_BINDINGS order for Escape:

```
{ key: "Escape", command: "palette.close", when: ["paletteOpen"] },
{ key: "Escape", command: "cheatSheet.close", when: ["modalOpen"] },
{ key: "Escape", command: "modal.close", when: ["modalOpen"] },
```

This makes the total default binding count 12 (11 from ADR-013 + `cheatSheet.close`). `palette.close` fires when palette is open (highest priority since `paletteOpen` is more specific than `modalOpen`). `cheatSheet.close` fires when cheat sheet is mounted and `modalOpen` is true. `modal.close` fires as fallback for any other modal.

**Component structure:**

- Teleported to `<body>`
- `role="dialog"`, `aria-modal="true"`, `aria-label="Keyboard Shortcuts"`
- Groups commands alphabetically by `group` field
- Each row: command label (left) + `<kbd>` with keybinding (right)
- Unbound commands show em dash
- Close button in header
- Backdrop click to close
- Styled with Claudius theme tokens (`--surface-elevated`, `--stroke`, `--text-default`, etc.)

### Section 7: App.vue Migration

**Remove:**
- `handleKeydown` function (lines 109-179)
- `isOverlayActive()` function (lines 104-106)
- `document.addEventListener('keydown', handleKeydown)` in `onMounted`
- `document.removeEventListener('keydown', handleKeydown)` in `onUnmounted`

**Add:**
- Import and call `initCommandSystem()` in `onMounted` (before data loading)
- Import `ShortcutCheatSheet` component, mount in template (alongside existing `CommandPalette`)
- Import `useCommands` and `useContextFlag`
- Register app-level commands via `useCommands`:

| Command ID | Handler | When |
|-----------|---------|------|
| `session.new` | `newSession.openModal(...)` | `["!modalOpen", "!paletteOpen"]` |
| `tab.close` | `handleTabClose(activeSessionId)` | `["hasActiveTab", "!modalOpen"]` |
| `tab.next` | cycle forward through `currentTabs` | `["hasActiveTab", "!modalOpen"]` |
| `tab.previous` | cycle backward through `currentTabs` | `["hasActiveTab", "!modalOpen"]` |
| `tab.reopenClosed` | `workspace.reopenLastClosed(ctx)` | `["!modalOpen"]` |
| `tab.goTo1`–`tab.goTo9` | `workspace.focusTab(ctx, tabs[N-1])` | `["hasActiveTab", "!modalOpen"]` |
| `app.commandPalette` | `commandPalette.toggle()` | `["!modalOpen"]` |
| `app.toggleSidebar` | `toggleSidebar()` | `[]` |
| `app.showShortcuts` | `cheatSheetOpen.value = !cheatSheetOpen.value` | `["!modalOpen", "!inputFocused"]` |
| `modal.close` | Close whatever modal is open (newSession, etc.) | `["modalOpen"]` |
| `palette.close` | `commandPalette.close()` | `["paletteOpen"]` |

- Register context flags:
  - `useContextFlag("paletteOpen", isPaletteOpen)` — from `useCommandPalette`
  - `useContextFlag("modalOpen", newSession.isModalOpen)` — from `useNewSession`
  - `useContextFlag("hasActiveTab", computed(() => currentTabs.value.length > 0))`
  - `useContextFlag("isExecuting", computed(() => providerStore.isExecuting))`

Note: `inputFocused` is auto-detected by the registry's focus/blur listeners. `sidebarFocused` is set by `TheSidebar` component (deferred — not needed by any default command).

**`Ctrl+W` browser prevention:** The `tab.close` command handler calls `event.preventDefault()` on the KeyboardEvent, which is already done by the dispatcher after any matched command fires. When there's no active tab, `tab.close`'s `when: ["hasActiveTab"]` fails, so the event falls through. To still prevent browser window close: add a separate binding `{ key: "Ctrl+KeyW", command: "app.preventClose", when: [] }` with an empty handler — or keep a minimal element-scoped handler for Ctrl+W in App.vue that only calls `preventDefault()`. The latter is simpler and more explicit.

Decision: Keep a one-line Ctrl+W `preventDefault()` handler in App.vue for the window-close prevention case. The command system handles the tab-close action; the fallback handler ensures WebView2 never closes the window. This handler is NOT a registered command — it's a deliberate safety net at the bubble phase (runs after capture phase, only if no command consumed the event, which can't happen since the command system always consumes Ctrl+W when hasActiveTab is true, but we need the fallback for when there's no active tab).

Actually, simpler: register `app.preventClose` with `when: ["!hasActiveTab"]` bound to `Ctrl+KeyW` AFTER `tab.close` in DEFAULT_BINDINGS. Handler is just `() => {}` (empty — `preventDefault` is called by the dispatcher). This covers both cases: with tabs, `tab.close` fires; without tabs, `app.preventClose` fires and prevents the browser default.

### Section 8: Context Flag Wiring

| Flag | Set by | Source |
|------|--------|--------|
| `inputFocused` | Registry auto-detection | `focusin`/`focusout` on `document` |
| `modalOpen` | `BaseModal.vue` via `useContextFlag` | `props.open` |
| `paletteOpen` | `App.vue` via `useContextFlag` | `isPaletteOpen` from `useCommandPalette` |
| `sidebarFocused` | `TheSidebar.vue` (deferred) | Not needed by any default command |
| `hasActiveTab` | `App.vue` via `useContextFlag` | `computed(() => currentTabs.value.length > 0)` |
| `isExecuting` | `App.vue` via `useContextFlag` | `computed(() => providerStore.isExecuting)` |

`BaseModal.vue` must call `useContextFlag("modalOpen", toRef(props, 'open'))` — this ensures ANY modal (BaseModal-backed or otherwise) automatically sets the flag. Since multiple modals could be open, the flag should be true if ANY modal is open. But `useContextFlag` sets to `false` on unmount of the calling component, which could prematurely clear it if two modals overlap.

Resolution: `modalOpen` is a **counted** flag. Instead of simple boolean, track a count. `useContextFlag` increments on true, decrements on false. Flag is true when count > 0. This requires a small extension to the registry's `setContextFlag` — instead of direct set, it uses `incrementContextFlag` / `decrementContextFlag`.

Wait — this adds complexity. In practice, Claudius never opens two modals simultaneously (modals are exclusive by design — `BaseModal` with `NewSessionModal`, config picker, etc., never stack). The cheat sheet is the only case that overlaps with `modalOpen`, and it's handled by its own registered `cheatSheet.close` command.

Decision: Keep `modalOpen` as simple boolean. The cheat sheet sets it, BaseModal sets it. If both are somehow open, the last `onUnmounted` clears it, which is acceptable since modals are exclusive. Document this as a known limitation if modal stacking is ever introduced.

Actually, better: `BaseModal` already manages `modalOpen` via its own lifecycle. The cheat sheet also sets `modalOpen`. Both use `useContextFlag("modalOpen", source)`. The `useContextFlag` composable calls `setContextFlag("modalOpen", val)` — last writer wins. If BaseModal closes while cheat sheet is open, it sets `modalOpen = false`, breaking the cheat sheet's guard.

**Final resolution:** Use a ref-counting approach in `setContextFlag`. When multiple components set the same flag to `true`, track a count. Flag is `true` when count > 0. `useContextFlag` increments on `source = true`, decrements on `source = false` or unmount.

This is a small addition to the registry:

```ts
const contextFlagCounts = new Map<string, number>()

function incrementContextFlag(name: string): void {
  const count = (contextFlagCounts.get(name) ?? 0) + 1
  contextFlagCounts.set(name, count)
  contextFlags.set(name, count > 0)
}

function decrementContextFlag(name: string): void {
  const count = Math.max(0, (contextFlagCounts.get(name) ?? 0) - 1)
  contextFlagCounts.set(name, count)
  contextFlags.set(name, count > 0)
}
```

`useContextFlag` uses `incrementContextFlag` when source becomes true and `decrementContextFlag` when source becomes false or on unmount. `setContextFlag` remains for non-counted flags like `inputFocused` (auto-detected, single source).

### Section 9: State Management & Data Flow

```
App.vue onMounted
    |
    v
initCommandSystem()
    |-- register capture-phase keydown listener on document
    |-- register focusin/focusout listeners for inputFocused
    |-- load user overrides from SQLite via invokeGetSetting("keybindings")
    |-- build initial resolvedBindings computed
    v
Components mount
    |-- App.vue: useCommands([session.new, tab.close, ...])
    |-- App.vue: useContextFlag("paletteOpen", isPaletteOpen)
    |-- App.vue: useContextFlag("hasActiveTab", hasActiveTabs)
    |-- BaseModal: useContextFlag("modalOpen", toRef(props, 'open'))
    |-- ShortcutCheatSheet: useCommands([cheatSheet.close])
    |-- ShortcutCheatSheet: useContextFlag("modalOpen", cheatSheetOpen)
    v
User presses Ctrl+N
    |-- capture-phase listener fires
    |-- normalizeKeyCombo(event) → "Ctrl+KeyN"
    |-- input guard: Ctrl modifier present → not printable → dispatch
    |-- resolvedBindings.get("Ctrl+KeyN") → ["session.new"]
    |-- evaluate session.new.when: ["!modalOpen", "!paletteOpen"]
    |-- contextFlags: modalOpen=false, paletteOpen=false → passes
    |-- call handler → newSession.openModal(...)
    |-- stopPropagation() + preventDefault()
```

### Section 10: Cleanup of Deprecated Code

After migration is complete:

1. `useCommandPalette.ts` — remove `handleKeydown`, `onMounted`, `onUnmounted`. Keep `isOpen`, `open`, `close`, `toggle`, `previousActiveElement` focus restoration.
2. `App.vue` — remove `handleKeydown`, `isOverlayActive()`, the keydown listener registration/cleanup.
3. `usePaletteSearch.ts` — remove the `ACTIONS` array. Registry commands replace static actions. The composable still handles project/session search.
4. `CommandPalette.vue` — update to show registry commands alongside search results. Add `'commands'` category.

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| **New frontend files** | | |
| `src/types/command.ts` | Create | `Command`, `KeyBinding`, `DefaultBinding`, `KeybindingOverrides` interfaces |
| `src/composables/useCommandRegistry.ts` | Create | Singleton registry, dispatch listener, binding resolver, key normalization, display formatter |
| `src/composables/useCommandRegistry.spec.ts` | Create | Unit tests: normalization, evaluateWhen, input guard, resolved bindings, dispatch, display formatting |
| `src/composables/useCommands.ts` | Create | Component command registration composable |
| `src/composables/useCommands.spec.ts` | Create | Mount/unmount lifecycle tests |
| `src/composables/useContextFlag.ts` | Create | Context flag binding composable with ref-counting |
| `src/composables/useContextFlag.spec.ts` | Create | Watch/cleanup lifecycle tests, ref-counting |
| `src/composables/useShortcutLabel.ts` | Create | Display label composable |
| `src/composables/useShortcutLabel.spec.ts` | Create | Label resolution, reactivity, unbound case |
| `src/components/base/ShortcutCheatSheet.vue` | Create | Cheat sheet overlay component |
| `src/components/base/ShortcutCheatSheet.spec.ts` | Create | Grouping, display, close behavior |
| `src/ipc/settings.ts` | Create | `invokeGetSetting`, `invokeSaveSetting` typed wrappers |
| **New backend files** | | |
| `crates/claudius-core/src/core/settings/mod.rs` | Create | Module declaration, re-exports |
| `crates/claudius-core/src/core/settings/traits.rs` | Create | `Settings` trait (get/save opaque JSON) |
| `crates/claudius-core/src/core/settings/error.rs` | Create | `SettingsError` enum |
| `crates/claudius-core/src/features/settings/mod.rs` | Create | Module declaration |
| `crates/claudius-core/src/features/settings/sqlite.rs` | Create | `SqliteSettings` implementation with `app_settings` table |
| `src-tauri/src/commands/settings.rs` | Create | `get_setting`, `save_setting` Tauri commands |
| **Modified frontend files** | | |
| `src/types/index.ts` | Modify | Add `export * from './command'` |
| `src/composables/index.ts` | Modify | Export new composables |
| `src/ipc/index.ts` | Modify | Export settings IPC wrappers |
| `src/App.vue` | Modify | Remove `handleKeydown`/`isOverlayActive`, add `initCommandSystem()`, register commands/flags, mount cheat sheet |
| `src/composables/useCommandPalette.ts` | Modify | Remove global keydown listener, keep state management |
| `src/composables/usePaletteSearch.ts` | Modify | Remove static ACTIONS, add registry command scoring |
| `src/components/CommandPalette.vue` | Modify | Add registry commands to results, show shortcut hints per command |
| `src/types/palette.ts` | Modify | Add `'commands'` to `PaletteCategory`, `'execute-command'` to `PaletteAction` |
| `src/components/base/BaseModal.vue` | Modify | Add `useContextFlag("modalOpen", toRef(props, 'open'))` |
| **Modified backend files** | | |
| `crates/claudius-core/src/core/mod.rs` | Modify | Add `pub mod settings;` |
| `crates/claudius-core/src/features/mod.rs` | Modify | Add `pub mod settings;` |
| `src-tauri/src/commands/mod.rs` | Modify | Add `pub mod settings;` |
| `src-tauri/src/lib.rs` | Modify | Create `SqliteSettings`, manage as `Arc<dyn Settings>`, register commands |

## Data Model Changes

New SQLite table `app_settings` (created by `SqliteSettings` on first use):

```sql
CREATE TABLE IF NOT EXISTS app_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
```

`value` column stores JSON as text. The `keybindings` key stores `KeybindingOverrides` JSON. Generic — any future settings use the same table.

Database location: `~/.claudius/claudius.db` (per ADR-011).

## API Changes

Two new Tauri commands (generic settings, not keybinding-specific):

| Command | Signature | Description |
|---------|-----------|-------------|
| `get_setting` | `(key: String) -> Result<Option<Value>, CommandError>` | Load setting JSON by key |
| `save_setting` | `(key: String, value: Value) -> Result<(), CommandError>` | Save setting JSON by key |

Two new IPC wrappers in `src/ipc/settings.ts`:

| Function | Signature |
|----------|-----------|
| `invokeGetSetting<T>` | `(key: string) => Promise<T \| null>` |
| `invokeSaveSetting<T>` | `(key: string, value: T) => Promise<void>` |

## Test Strategy

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `useCommandRegistry.ts` | `useCommandRegistry.spec.ts` | `normalizeKeyCombo`: modifier ordering, code-based, modifier-only rejection. `evaluateWhen`: positive flags, negated flags, AND combination, empty conditions, missing flags default to false. `formatKeyComboForDisplay`: Key/Digit prefix stripping, special key mapping, modifier passthrough. `isPrintableKey` (via dispatch): printable chars with no modifiers pass through when inputFocused, modified keys dispatch. Resolved bindings: defaults seeded correctly, user override replaces, unbind removes, unknown commands skipped. Dispatch: correct command fires for key + context combo, no match falls through, `stopPropagation`/`preventDefault` called on match. `initCommandSystem`: loads overrides from IPC, falls back to defaults on error. Ref-counting context flags: increment/decrement, true when count > 0. |
| `useCommands.ts` | `useCommands.spec.ts` | Commands registered on mount (verify via `getCommands()`), deregistered on unmount. Multiple commands registered in one call. |
| `useContextFlag.ts` | `useContextFlag.spec.ts` | Flag syncs with source ref (immediate), resets to false on unmount, ref-counting with multiple instances. |
| `useShortcutLabel.ts` | `useShortcutLabel.spec.ts` | Returns display label for bound command, empty string for unbound, updates reactively when binding changes. |
| `ShortcutCheatSheet.vue` | `ShortcutCheatSheet.spec.ts` | Renders grouped commands with labels and keybinding hints. Groups sorted alphabetically. Unbound commands show dash. Close on Escape. Close on backdrop click. Sets `modalOpen` context flag. |
| `CommandPalette.vue` | Extend existing `CommandPalette.spec.ts` | Registry commands appear in results. Shortcut hints displayed. Commands searchable by label. Execute-command action triggers handler. |
| `usePaletteSearch.ts` | Extend existing `usePaletteSearch.spec.ts` | Registry commands scored and included in results. Empty query shows commands category. |
| `settings.rs` (SQLite) | `sqlite.rs` unit tests | Get returns None for missing key, saves and retrieves JSON, overwrites existing key. |
| Persistence integration | `useCommandRegistry.spec.ts` | `updateUserOverrides` calls `invokeSaveSetting`. `initCommandSystem` loads from `invokeGetSetting`. Corrupt data falls back to defaults. |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `makeCommand()` | `src/test/factories.ts` | Factory for `Command` with sensible defaults (unique id, noop handler, empty when) |
| `makeDefaultBinding()` | `src/test/factories.ts` | Factory for `DefaultBinding` with sensible defaults |
| `_resetForTesting()` | `useCommandRegistry.ts` | Clear all registry state + remove listeners for test isolation |

### What NOT to Test

- `ShortcutCheatSheet.vue` CSS styling
- `BaseModal.vue` existing Escape/Tab handling (already tested, unchanged behavior)
- `NewSessionModal.vue` keyboard nav (element-scoped, not affected by this change)
- Direct Tauri IPC calls (mock at `src/ipc/settings.ts`)
- `ChatInput` Enter/Shift+Enter (element-scoped, protected by inputFocused guard)

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | State management | Module-level reactive singleton | Pinia store, provide/inject | Registry holds transient handler refs. Matches `useWorkspace`/`useNewSession` pattern. No devtools benefit since cheat sheet IS the debug UI. |
| 2 | Settings IPC scope | Generic get/set (`get_setting`/`save_setting`) | Keybinding-specific commands | Generic is reusable for theme prefs, UI state, etc. 2 commands instead of N. Opaque JSON — no Rust-side type validation needed. |
| 3 | Palette migration | Actions migrate to registry commands | Keep actions separate, add commands as new category | Cleaner long-term: one system for all keyboard-invokable actions. Palette becomes a view over the registry + search results. |
| 4 | Ctrl+W window prevention | Register `app.preventClose` command with `when: ["!hasActiveTab"]` | Separate bubble-phase handler | Keeps everything in the command system. When tabs exist, `tab.close` fires. When no tabs, `app.preventClose` fires (empty handler, dispatcher calls preventDefault). No dual-system complexity. |
| 5 | Cheat sheet Escape handling | Register `cheatSheet.close` command via `useCommands` | Element-scoped @keydown.escape | Command system handles dispatch consistently. Command registered only when cheat sheet is mounted; dispatcher skips absent commands. Falls through to `modal.close` when cheat sheet isn't showing. |
| 6 | Context flag ref-counting | Increment/decrement counter for shared flags like `modalOpen` | Simple boolean (last writer wins) | Multiple components set `modalOpen` (BaseModal, cheat sheet). Without ref-counting, unmounting one resets the flag while another is still open. Counter ensures flag stays true until all sources clear. |
| 7 | `modalOpen` on BaseModal | BaseModal calls `useContextFlag("modalOpen", toRef(props, 'open'))` | Each modal-using component sets the flag | BaseModal is the universal modal wrapper. Setting the flag here means every modal automatically participates in the context system. No per-modal wiring. |
| 8 | Default binding ordering | Array position (explicit priority) | Specificity scoring, condition count | Array order is predictable and debuggable. More constrained commands placed before less constrained for same key. No magic sorting. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Capture phase intercepts browser shortcuts (Ctrl+C, Ctrl+V in inputs) | High | Low | Input guard passes through all printable chars when `inputFocused`. Modified keys only intercepted if explicitly bound. Default bindings avoid Ctrl+C/V/X/Z. |
| `isOverlayActive()` removal causes shortcuts to fire in wrong context | Medium | Medium | The 6 context flags plus `when` conditions replicate every guard from the current `isOverlayActive()` check. `modalOpen` covers all modals via BaseModal. `paletteOpen` covers palette. Test each migration path. |
| Ref-counting context flag bug (count goes negative, flag stuck) | Medium | Low | `decrementContextFlag` clamps at 0. `_resetForTesting` clears counts. `onUnmounted` in `useContextFlag` ensures cleanup even if component errors. |
| Settings SQLite table creation fails | Low | Low | `SqliteSettings` uses `CREATE TABLE IF NOT EXISTS` on first access. Falls back gracefully — `get_setting` returns None, `save_setting` logs error. User overrides simply don't persist. |
| Two systems during migration (registered commands + remaining element-scoped handlers) | Low | N/A (by design) | ADR-013 explicitly blesses this. Element-scoped handlers for BaseModal Escape/Tab, NewSessionModal arrows, ChatInput Enter, etc. remain. No overlap with registered command bindings. |
| Palette migration breaks existing action handlers | Medium | Medium | `PaletteAction` type is extended (not replaced). Existing `select-project`/`select-session` handlers unchanged. New `execute-command` variant added. TypeScript exhaustiveness check catches missing cases. |

## Review

_Not yet reviewed. Run `/spec-review keyboard-shortcuts` to analyze this document against the codebase._
