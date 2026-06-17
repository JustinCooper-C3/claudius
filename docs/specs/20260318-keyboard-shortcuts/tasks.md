# Tasks: Keyboard Shortcuts

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Create command types
- **Status:** [x]
- **Files:** `src/types/command.ts`, `src/types/index.ts`
- **Requirements:** R-003.4, R-003.5, R-008.3
- **Effort:** S
- **Details:** Create `src/types/command.ts` with the four interfaces from design Section 1: `Command`, `KeyBinding`, `DefaultBinding`, `KeybindingOverrides`. Re-export from the types barrel (`src/types/index.ts`). `Command.id` follows `<domain>.<action>` camelCase format per R-003.5. `KeybindingOverrides` uses `{ version: 1, bindings: KeyBinding[] }` per R-008.3.
- **Done when:** Types compile, barrel re-exports them, `import type { Command, KeyBinding, DefaultBinding, KeybindingOverrides } from '@/types'` resolves.
- **Depends on:** None

### T-002: Build settings IPC backend (Rust)
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/settings/mod.rs`, `crates/claudius-core/src/core/settings/traits.rs`, `crates/claudius-core/src/core/settings/error.rs`, `crates/claudius-core/src/features/settings/mod.rs`, `crates/claudius-core/src/features/settings/sqlite.rs`, `crates/claudius-core/src/core/mod.rs`, `crates/claudius-core/src/features/mod.rs`
- **Requirements:** R-008.1, R-008.5
- **Effort:** M
- **Details:** Create the settings module following the `BrowserError` / browser trait pattern already in the codebase. `core/settings/traits.rs`: `Settings` trait with `async fn get_setting(&self, key: &str) -> Result<Option<serde_json::Value>>` and `async fn save_setting(&self, key: &str, value: &serde_json::Value) -> Result<()>`. `core/settings/error.rs`: `SettingsError` enum with thiserror. `features/settings/sqlite.rs`: `SqliteSettings` backed by `app_settings` table `(key TEXT PRIMARY KEY, value TEXT)` — `CREATE TABLE IF NOT EXISTS` on first access. Register the new modules in `core/mod.rs` and `features/mod.rs`. Reference: `docs/standards.md` for error naming, `docs/patterns/` for Rust error enums.
- **Done when:** `cargo test -p claudius-core` passes. `SqliteSettings` can get/save JSON values. Missing key returns `None`. Existing key overwrites on save.
- **Depends on:** None

### T-003: Build settings Tauri commands and frontend IPC
- **Status:** [x]
- **Files:** `src-tauri/src/commands/settings.rs`, `src-tauri/src/commands/mod.rs`, `src-tauri/src/lib.rs`, `crates/claudius-core/src/commands/error.rs`, `src/ipc/settings.ts`, `src/ipc/index.ts`
- **Requirements:** R-008.1, R-008.4, R-008.5
- **Effort:** M
- **Details:** Create two thin Tauri commands in `commands/settings.rs`: `get_setting(key, State<Arc<dyn Settings>>)` and `save_setting(key, value, State<Arc<dyn Settings>>)`. Register in `commands/mod.rs`. Add `From<SettingsError> for CommandError` impl in `crates/claudius-core/src/commands/error.rs` so settings commands can propagate errors through the Tauri command layer (follow the existing `From<BrowserError>` pattern). In `lib.rs`: create `SqliteSettings` with the `.claudius/claudius.db` path (per ADR-011), manage as `Arc<dyn Settings>`, add commands to `invoke_handler`. Frontend: create `src/ipc/settings.ts` with `invokeGetSetting<T>(key)` and `invokeSaveSetting<T>(key, value)` using the `typedInvoke` pattern from `src/ipc/invoke.ts`. Export from `src/ipc/index.ts`. Reference: `src-tauri/src/commands/browser.rs` for command pattern, `src/ipc/browser.ts` for IPC wrapper pattern.
- **Done when:** `cargo build -p claudius` succeeds. Frontend IPC wrappers compile. Settings can round-trip JSON values through the full Tauri command pipeline.
- **Depends on:** T-002

---

## Core Implementation

### T-004: Create the command registry singleton (`useCommandRegistry.ts`)
- **Status:** [x]
- **Files:** `src/composables/useCommandRegistry.ts`, `src/composables/index.ts`
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4, R-001.5, R-001.6, R-002.1, R-002.2, R-002.4, R-002.5, R-002.6, R-002.7, R-003.3, R-008.2, R-008.4, R-008.5
- **Effort:** L
- **Details:** Port from a prior project's `useCommandRegistry.ts` (at `C:\projects\prior-project\src\composables\useCommandRegistry.ts`), adapting for Claudius domain. This is the largest single task. Implement:
  - **Module-level reactive state:** `commands` (reactive Map), `contextFlags` (reactive Map), `userOverrides` (ref), `resolvedBindings` (computed), `cheatSheetOpen` (ref). Not Pinia — matches `useWorkspace` singleton pattern.
  - **`DEFAULT_BINDINGS` constant** — the 12 bindings from design Section 2, ordered by priority. Escape for modals/palette stays element-scoped per ADR-013 migration strategy — `modal.close` and `palette.close` are NOT in DEFAULT_BINDINGS. Context flags (`modalOpen`, `paletteOpen`) exist to SUPPRESS other commands via `!modalOpen`/`!paletteOpen` conditions, not to trigger close. Include `app.preventClose` with `when: ["!hasActiveTab"]` for Ctrl+W window-close prevention per design Section 7. Include BOTH `Ctrl+KeyP` and `Ctrl+KeyK` as bindings for `app.commandPalette` (both open the palette, matching current behavior in `useCommandPalette.ts` line 44). Total: 12 bindings (9 from ADR-013 excluding `modal.close`/`palette.close`, + `cheatSheet.close` + `app.preventClose` + second `Ctrl+K` palette binding).
  - **Pure functions:** `normalizeKeyCombo(event)` — canonical `Ctrl+Alt+Shift+Meta` modifier order using `event.code` (R-001.2, R-001.3). Ignores modifier-only presses (R-001.6). `evaluateWhen(conditions, flags)` — AND-combined, `!` prefix for negation (R-002.1, R-002.2). `formatKeyComboForDisplay(combo)` — strips Key/Digit prefixes, maps special keys per design Section 2 table.
  - **Resolved binding map** — computed from `DEFAULT_BINDINGS` + `userOverrides`. User overrides: `"-"` unbinds, real command replaces (R-008.2).
  - **Input guard** — `isPrintableKey()`: printable chars with no Ctrl/Alt/Meta pass through when `inputFocused` (R-002.5). Modified keys always dispatch (R-002.6).
  - **Context flag ref-counting**: `incrementContextFlag` / `decrementContextFlag` per design Section 8. `setContextFlag` remains for non-counted flags (`inputFocused`). NOTE: Ref-counting for `modalOpen` is a Claudius-specific addition not present in the prior project's reference (which uses simple `setContextFlag`). This is net-new logic, not a port, so implement and test carefully.
  - **Dispatch handler** — capture-phase `keydown` on `document`. Looks up resolved bindings, evaluates candidates, fires first match, calls `stopPropagation()` + `preventDefault()` (R-001.4). No match falls through (R-001.5).
  - **`initCommandSystem()`** — registers listeners, loads user overrides from `invokeGetSetting("keybindings")`, falls back to defaults on error (R-008.5).
  - **Focus detection** — `focusin`/`focusout` listeners on `document` matching `input, textarea, select, [contenteditable="true"]` (R-002.4).
  - **`_resetForTesting()`** — clears all state, removes listeners.
  - Export from composables barrel.
- **Done when:** All exported functions from design Section 2 API table exist. Module compiles. `_resetForTesting` clears state. Default bindings match ADR-013.
- **Depends on:** T-001, T-003

### T-005: Create consumer composables (`useCommands`, `useContextFlag`, `useShortcutLabel`)
- **Status:** [x]
- **Files:** `src/composables/useCommands.ts`, `src/composables/useContextFlag.ts`, `src/composables/useShortcutLabel.ts`, `src/composables/index.ts`
- **Requirements:** R-003.1, R-003.2, R-005.1, R-005.2, R-005.3, R-005.4
- **Effort:** S
- **Details:** Port from a prior project's three consumer composables, adapting for Claudius:
  - **`useCommands(commands: Command[])`**: registers on `onMounted`, deregisters on `onUnmounted` (R-003.1). Direct port from `C:\projects\prior-project\src\composables\useCommands.ts`.
  - **`useContextFlag(name, source: Ref<boolean>)`**: watches source with `immediate: true`, syncs via `incrementContextFlag`/`decrementContextFlag` (not `setContextFlag`) for ref-counting (R-003.2). Decrements on unmount. Port from the prior project's version but adapt for ref-counting API from T-004.
  - **`useShortcutLabel(commandId)`** — returns `ComputedRef<string>` using `getBindingForCommand` + `formatKeyComboForDisplay` (R-005.1, R-005.2). Returns empty string for unbound commands (R-005.4). Reactive via computed (R-005.3).
  - Export all three from composables barrel.
- **Done when:** All three composables compile. `useCommands` registers/deregisters on lifecycle. `useContextFlag` increments/decrements flags. `useShortcutLabel` returns display strings.
- **Depends on:** T-004

### T-006: Add test factories for command types
- **Status:** [x]
- **Files:** `src/test/factories.ts`
- **Requirements:** (testing infrastructure)
- **Effort:** S
- **Details:** Add two factories to `src/test/factories.ts`: `makeCommand(overrides?)` — returns a `Command` with sensible defaults (unique auto-incrementing id like `"test.command.1"`, label, group `"Test"`, empty `when`, noop handler). `makeDefaultBinding(overrides?)` — returns a `DefaultBinding` with defaults (key, command, empty when). These are used by all subsequent test tasks.
- **Done when:** Both factories compile and produce valid typed objects. Existing factories unchanged.
- **Depends on:** T-001

---

## Integration

### T-007: Migrate App.vue to command system
- **Status:** [x]
- **Files:** `src/App.vue`
- **Requirements:** R-004.1, R-004.2, R-004.3, R-004.5, R-004.6
- **Effort:** L
- **Details:** This is the main migration task. In `App.vue`:
  - **Remove:** `handleKeydown` function (lines ~109-179), `isOverlayActive()` function (lines ~104-106), the `document.addEventListener('keydown', handleKeydown)` in `onMounted`, and the corresponding `removeEventListener` in `onUnmounted`.
  - **Add `initCommandSystem()`** call in `onMounted` (before data loading).
  - **Register commands** via `useCommands()` — all app-level commands from design Section 7 table: `session.new`, `tab.close`, `tab.next`, `tab.previous`, `tab.reopenClosed`, `tab.goTo1`-`tab.goTo9`, `app.commandPalette`, `app.toggleSidebar`, `app.showShortcuts`, `app.preventClose`. Each with the correct `when` conditions from DEFAULT_BINDINGS. NOTE: `modal.close` and `palette.close` are intentionally NOT registered as commands — Escape for modals/palette stays element-scoped (BaseModal's `handleKeydown`, CommandPalette's `@keydown`). The `modalOpen` and `paletteOpen` context flags exist to SUPPRESS other commands, not to trigger close.
  - **Register context flags** via `useContextFlag()`: `paletteOpen` (from `useCommandPalette.isOpen`), `hasActiveTab` (computed from `currentTabs.length > 0`), `isExecuting` (computed from `providerStore.isExecuting`). Note: `modalOpen` is handled by BaseModal via `useContextFlag` (T-009), not App.vue.
  - **Mount `ShortcutCheatSheet`** component in template (conditional on `cheatSheetOpen`).
  - **Ctrl+B** uses `when: ["!modalOpen"]` per ADR-013 (overrides current App.vue behavior where Ctrl+B is ungated — ADR decisions are locked).
  - **Ctrl+W** window close prevented by `app.preventClose` command with `when: ["!hasActiveTab"]` (R-004.6).
  - Handlers reuse existing functions (`newSession.openModal`, `handleTabClose`, `workspace.reopenLastClosed`, `commandPalette.toggle`, `toggleSidebar`, etc.).
- **Done when:** `handleKeydown` and `isOverlayActive` are gone from App.vue. All default shortcuts work (9 from ADR-013 excluding `modal.close`/`palette.close` which stay element-scoped, plus `cheatSheet.close`, `app.preventClose`, and dual palette bindings). Ctrl+W never closes the WebView2 window. App builds and runs.
- **Depends on:** T-004, T-005

### T-008: Migrate `useCommandPalette` (remove global keydown listener)
- **Status:** [x]
- **Files:** `src/composables/useCommandPalette.ts`
- **Requirements:** R-004.4
- **Effort:** S
- **Details:** Remove the `handleKeydown` function, `onMounted` listener registration, and `onUnmounted` listener cleanup from `useCommandPalette.ts`. `Ctrl+P` (and `Ctrl+K`) are now handled by the `app.commandPalette` registry command registered in App.vue (T-007). Keep `isOpen`, `open`, `close`, `toggle`, and `previousActiveElement` focus restoration logic — these are still used by the command handler and palette component. NOTE: `useCommandPalette` is NOT a module-level singleton — it creates refs inside the function body (line 13: `const isOpen = ref(false)`), meaning each call creates new state. It works because App.vue is the only consumer that matters. Verify the actual pattern before assuming singleton behavior; the `commandPalette.toggle()` call in the `app.commandPalette` handler works only because App.vue holds the ref.
- **Done when:** `useCommandPalette.ts` has no `document.addEventListener` calls. Composable still exports `isOpen`, `open`, `close`, `toggle`. Ctrl+P still opens the palette (via command system).
- **Depends on:** T-007

### T-009: Integrate `useContextFlag` into BaseModal
- **Status:** [x]
- **Files:** `src/components/base/BaseModal.vue`
- **Requirements:** R-002.3
- **Effort:** S
- **Details:** Add `useContextFlag("modalOpen", toRef(props, 'open'))` to `BaseModal.vue`. This ensures any component using BaseModal (NewSessionModal, ConfigDirPicker, TemplateManager, ContextSettingsModal) automatically sets the `modalOpen` context flag when open. Import `useContextFlag` from composables and `toRef` from Vue. This uses the ref-counting mechanism so multiple modals don't clobber each other's flag state.
- **Done when:** Opening any BaseModal-backed modal sets `modalOpen = true`. Closing it decrements. No other modal-using components need manual flag wiring.
- **Depends on:** T-005

### T-010: Extend command palette with registry commands
- **Status:** [x]
- **Files:** `src/types/palette.ts`, `src/composables/usePaletteSearch.ts`, `src/components/CommandPalette.vue`
- **Requirements:** R-007.1, R-007.2, R-007.3, R-007.4, R-007.5
- **Effort:** M
- **Details:** Per design Section 5, migrate palette to be registry-backed:
  - **`src/types/palette.ts`:** Add `'commands'` to `PaletteCategory` union. Add `{ type: 'execute-command'; commandId: string }` to `PaletteAction` union. Add `commands: 'Commands'` to `PALETTE_CATEGORY_LABELS`. Update `categoryOrder` references.
  - **`src/composables/usePaletteSearch.ts`:** Remove the `ACTIONS` array and `ActionDef` interface. Replace with registry command scoring: import `getCommands`, `getBindingForCommand`, `formatKeyComboForDisplay`, `evaluateWhen`, and `contextFlags` access from `useCommandRegistry`. In `buildEmptyQueryResults`: iterate `getCommands()`, create `PaletteItem` entries with `category: 'commands'`, hint from `formatKeyComboForDisplay(getBindingForCommand(cmd.id))`. In `buildSearchResults`: score command labels with `fuzzyScore`. Commands whose `when` conditions are not met can be filtered or scored lower (R-007.5).
  - **`src/components/CommandPalette.vue`:** When a `PaletteAction` of type `execute-command` is selected, call `getCommands().get(action.commandId)?.handler(new KeyboardEvent("keydown"))` then close palette (R-007.4). Show shortcut hint per command entry (R-007.2).
- **Done when:** Palette shows registered commands with shortcut hints. Commands are searchable by label. Selecting a command executes its handler. Existing project/session search still works.
- **Depends on:** T-004, T-007

### T-011: Create ShortcutCheatSheet component
- **Status:** [x]
- **Files:** `src/components/base/ShortcutCheatSheet.vue`
- **Requirements:** R-006.1, R-006.2, R-006.3, R-006.4, R-006.5
- **Effort:** M
- **Details:** Port from a prior project's `ShortcutCheatSheet.vue` (at `C:\projects\prior-project\src\components\base\ShortcutCheatSheet.vue`), adapting for Claudius theme tokens. Place at `src/components/base/ShortcutCheatSheet.vue` (R-006.5). Key adaptations:
  - Import `cheatSheetOpen`, `getCommands`, `getBindingForCommand`, `formatKeyComboForDisplay` from `useCommandRegistry`.
  - Register `cheatSheet.close` command via `useCommands` — handler sets `cheatSheetOpen.value = false`. Escape binding is already in DEFAULT_BINDINGS (T-004).
  - Register `useContextFlag("modalOpen", cheatSheetOpen)` so the cheat sheet blocks other shortcuts while open.
  - Teleported to `<body>`, `role="dialog"`, `aria-modal="true"`, `aria-label="Keyboard Shortcuts"` (per accessibility standards).
  - Groups commands alphabetically by `group` field (R-006.2).
  - Each entry shows label + `<kbd>` with current keybinding (R-006.3), em dash for unbound.
  - Closes on backdrop click (R-006.4).
  - Styled with Claudius theme tokens (`--surface-elevated`, `--stroke`, `--text-default`, etc.). Reference `docs/patterns/vue-overlay.vue` for overlay pattern, `docs/standards/accessibility.md` for ARIA requirements.
- **Done when:** `Shift+?` opens the cheat sheet. It shows all registered commands grouped by group. Escape closes it. Backdrop click closes it. Theme tokens applied.
- **Depends on:** T-004, T-005, T-007

---

## Testing

### T-012: Test `useCommandRegistry` (core registry logic)
- **Status:** [x]
- **Files:** `src/composables/useCommandRegistry.spec.ts`
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4, R-001.5, R-001.6, R-002.1, R-002.2, R-002.5, R-002.6, R-002.7, R-008.2, R-008.4, R-008.5
- **Effort:** L
- **Details:** Comprehensive unit tests for the registry. Use `_resetForTesting()` in `beforeEach`. Mock `src/ipc/settings.ts` (`invokeGetSetting`, `invokeSaveSetting`). Test groups:
  - **`normalizeKeyCombo`:** Canonical modifier order (Ctrl+Alt+Shift+Meta). Code-based keys (`KeyN` not `n`). Modifier-only presses return empty string. Shift+letter includes Shift in combo.
  - **`evaluateWhen`:** Positive flag present/absent. Negated flag (`!modalOpen`). AND combination (all must pass). Empty conditions = always true. Missing flag defaults to false.
  - **`formatKeyComboForDisplay`:** `KeyN` -> `N`, `Digit1` -> `1`, `Escape` -> `Esc`, arrow keys -> symbols, `Slash` -> `/`, modifier passthrough.
  - **Input guard:** Printable char with no modifiers + `inputFocused` = pass through (no dispatch). Ctrl+key with `inputFocused` = dispatches. Non-printable key (Escape, arrows) with `inputFocused` = dispatches.
  - **Resolved bindings:** Defaults seeded correctly. User override replaces. Unbind (`"-"`) removes. Unknown command IDs in overrides don't crash.
  - **Dispatch:** Correct command fires for matching key + context. Multiple candidates with non-overlapping `when` — first match fires. No match = event falls through. `stopPropagation` + `preventDefault` called on match.
  - **Ref-counting context flags:** Increment twice = true. Decrement once = still true. Decrement twice = false. Can't go negative.
  - **Persistence:** `initCommandSystem` loads overrides from mocked IPC. Corrupt/missing data falls back to defaults. `updateUserOverrides` calls `invokeSaveSetting`.
  - Estimated ~25-35 test cases.
- **Done when:** All tests pass. Coverage of pure functions is comprehensive. Dispatch scenarios cover key+context matrix.
- **Depends on:** T-004, T-006

### T-013: Test consumer composables (`useCommands`, `useContextFlag`, `useShortcutLabel`)
- **Status:** [x]
- **Files:** `src/composables/useCommands.spec.ts`, `src/composables/useContextFlag.spec.ts`, `src/composables/useShortcutLabel.spec.ts`
- **Requirements:** R-003.1, R-003.2, R-005.1, R-005.4
- **Effort:** M
- **Details:** Three spec files, each using `_resetForTesting()` for isolation and `withSetup` test helper pattern (mount a dummy component to get lifecycle hooks):
  - **`useCommands.spec.ts`:** Commands registered on mount (verify via `getCommands().has(id)`). Commands deregistered on unmount. Multiple commands registered in one call. Registering duplicate ID replaces.
  - **`useContextFlag.spec.ts`:** Flag syncs with source ref immediately. Source changes to false = flag false. Unmount = flag decremented. Ref-counting: two components set same flag, one unmounts, flag still true. Both unmount = false.
  - **`useShortcutLabel.spec.ts`:** Returns display label for bound command (e.g., `"Ctrl+N"` for `session.new`). Returns empty string for unbound command. Updates reactively when user overrides change binding.
  - Estimated ~12-18 test cases total.
- **Done when:** All three spec files pass. Lifecycle (mount/unmount) scenarios covered.
- **Depends on:** T-005, T-006

### T-014: Test ShortcutCheatSheet component
- **Status:** [x]
- **Files:** `src/components/base/ShortcutCheatSheet.spec.ts`
- **Requirements:** R-006.2, R-006.3, R-006.4
- **Effort:** M
- **Details:** Component tests using Vitest + Vue Test Utils. Use `_resetForTesting()` in `beforeEach`. Register some test commands via `registerCommand(makeCommand(...))` before mounting. Test:
  - Renders grouped commands — commands with same `group` appear under one header.
  - Groups sorted alphabetically.
  - Each row shows command label and keybinding (via `<kbd>`).
  - Unbound commands show em dash.
  - Backdrop click closes (sets `cheatSheetOpen.value = false`).
  - Close button clicks close.
  - Empty state shown when no commands registered.
  - Estimated ~8-10 test cases.
- **Done when:** All tests pass. Component renders correctly with mocked registry state.
- **Depends on:** T-011, T-006

### T-015: Test command palette integration
- **Status:** [x]
- **Files:** `src/components/CommandPalette.spec.ts`, `src/composables/usePaletteSearch.spec.ts`
- **Requirements:** R-007.1, R-007.2, R-007.3, R-007.4
- **Effort:** M
- **Details:** Extend existing test files (both already exist). Use `_resetForTesting()` to isolate registry state. Register test commands before each test.
  - **`usePaletteSearch.spec.ts`:** Registry commands appear in empty-query results under `'commands'` category. Commands are scored and filtered by query. Command hint shows formatted keybinding. Existing project/session search still works (regression).
  - **`CommandPalette.spec.ts`:** `execute-command` action calls command handler. Shortcut hints displayed next to command entries. Commands whose `when` conditions fail are handled (hidden or distinguished).
  - Estimated ~8-12 test cases total.
- **Done when:** All tests pass. Existing palette tests still pass (regression). Registry commands integrate correctly with fuzzy search.
- **Depends on:** T-010, T-006

### T-016: Final verification (type-check, build, full test suite)
- **Status:** [x]
- **Files:** (all)
- **Requirements:** R-004.1, R-004.2, R-004.3
- **Effort:** S
- **Details:** Run the full verification pipeline:
  - `bun run type-check` — no TypeScript errors
  - `bun run test` — all tests pass (existing + new)
  - `cargo test -p claudius-core` — Rust tests pass
  - `cargo build -p claudius` — Tauri app builds
  - `bun run lint` (Biome) — no lint errors
  - Verify all default keybindings are present in `DEFAULT_BINDINGS` (9 from ADR-013 excluding `modal.close`/`palette.close`, + `cheatSheet.close` + `app.preventClose` + `Ctrl+KeyK` palette binding = 12 total).
  - Verify `handleKeydown` and `isOverlayActive` are absent from `App.vue` (R-004.2, R-004.3).
  - Verify `useCommandPalette` has no `document.addEventListener` calls (R-004.4).
- **Done when:** All commands pass. No regressions. Migration is complete.
- **Depends on:** T-012, T-013, T-014, T-015

---

## Summary

**Total:** 16/16 complete | **In Progress:** 0 | **Skipped:** 0

## Review

**Status:** PASS — findings addressed
**Reviewed:** 2026-03-18
**Phase:** Tasks

### Review Checklist
- [x] All file paths in Files fields match actual or to-be-created files
- [x] R-number cross-references are valid
- [x] No task creates a test that duplicates an existing test file
- [x] Dependency chain is consistent and non-circular
- [x] Effort estimates are reasonable for the actual scope
- [x] Library/tool references exist in dependency manifests
- [ ] Every R-number from requirements.md appears in at least one task
- [x] Tasks include standard enforcement steps (linting, type-checking) if project uses them
- [ ] Standard project practices are represented (ADR creation, migrations, changelog updates)

### Findings Addressed

1. **BLOCKER: Missing Rust error conversion** — Added `crates/claudius-core/src/commands/error.rs` to T-003 Files and added detail about `From<SettingsError> for CommandError` impl.

2. **CONFLICT: Ctrl+K silently dropped** — Added `Ctrl+KeyK` as a second binding for `app.commandPalette` in T-004 DEFAULT_BINDINGS. Updated binding counts throughout.

3. **CONFLICT: ADR contradiction on toggleSidebar** — Changed `app.toggleSidebar` `when` from `[]` to `["!modalOpen"]` in T-007 to match ADR-013 (ADR decisions are locked).

4. **CONFLICT: modal.close / palette.close capture-phase conflict** — REMOVED `modal.close` and `palette.close` commands from DEFAULT_BINDINGS and T-007 command registration entirely. Escape for modals/palette stays element-scoped per ADR-013 migration strategy (BaseModal's `handleKeydown`, CommandPalette's `@keydown`). The `modalOpen` and `paletteOpen` context flags exist to SUPPRESS other commands, not to trigger close. This eliminates the delegation problem and dead-code issues identified in the original review.

5. **NOTE: Ref-counting is Claudius-specific**: Added note to T-004 that ref-counting for `modalOpen` is net-new logic not present in the prior project's reference, requiring careful implementation and testing.

6. **NOTE: useCommandPalette is not a singleton** — Added note to T-008 that `useCommandPalette` creates refs inside the function body (not module-level), so it's not a true singleton. Documented the implication for the `app.commandPalette` handler.

### Remaining Minor Items (non-blocking)

- **T-007 line number references may drift.** References use `~` prefix to indicate approximation. Fragile if other changes land first, but acceptable.

- **R-002.3 `sidebarFocused` intentionally omitted.** Deferred per design (set by TheSidebar, not needed by default commands). No placeholder created — acceptable for now.

- **R-004.1 lists `modal.close` and `palette.close`** as part of the 11 ADR-013 defaults. Requirements.md should be updated in a follow-up to reflect the architectural decision to keep these element-scoped. The tasks correctly implement the ADR-013 migration strategy.
