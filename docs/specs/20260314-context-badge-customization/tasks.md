# Tasks: Context Badge Customization

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Update Rust GroupRecord schema and migration (v1 -> v2)
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/browser/types.rs`
- **Requirements:** R-001.5, R-002.5, R-005.3
- **Effort:** M
- **Details:**
  1. Add `#[serde(default)] pub icon: Option<String>` and `#[serde(default)] pub initials: Option<String>` to `GroupRecord` (before `extra` field).
  2. Add `migrate_v1_to_v2(file: ProjectsFile) -> ProjectsFile` function: iterate all groups, set `icon: None` and `initials: None`, set `version: 2`.
  3. Update `ProjectsFile::default()` to `version: 2`.
  4. Update `default_projects_version()` to return `2`.
  5. Update `migrate_v0_to_v1()` to set `icon: None, initials: None` on `GroupRecord` construction so the v0 path produces v2-compatible records (but keep its output as v1; the registry loader chains v1->v2).
  6. Update existing test `GroupRecord` constructions to include `icon: None, initials: None` so they compile.
  7. Add inline `#[cfg(test)]` tests: v1->v2 migration sets fields to None; v2 roundtrip with icon+initials set; deserialization of v1 JSON (missing icon/initials) succeeds via `serde(default)`.
  - Reference: `docs/reference/claude-data-schema.md` for versioning contract.
- **Done when:** `cargo test -p claudius-core` passes; `GroupRecord` has both new fields; migration function exists with tests.
- **Depends on:** None

### T-002: Update registry loader for v1 -> v2 migration chain
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/registry.rs`
- **Requirements:** R-005.3
- **Effort:** S
- **Details:**
  1. In `JsonProjectRegistry::load()`, update the version check: if `file.version == 1`, call `migrate_v1_to_v2()`, save migrated file, return.
  2. For v0 path: chain `migrate_v0_to_v1` then `migrate_v1_to_v2`, save, return.
  3. Change the `if file.version >= 1` check to `if file.version >= 2` for the "return as-is" early path.
  - Reference: existing v0->v1 pattern in `registry.rs` lines 62-80.
- **Done when:** `cargo test -p claudius-core` passes; loading a v1 file triggers migration to v2 and saves.
- **Depends on:** T-001

### T-003: Add update_group_appearance Tauri command
- **Status:** [x]
- **Files:** `src-tauri/src/commands/browser.rs`, `src-tauri/src/lib.rs`
- **Requirements:** R-005.1, R-005.2, R-001.3
- **Effort:** M
- **Details:**
  1. Add `update_group_appearance` command in `browser.rs` following the existing thin handler pattern (load -> find group -> mutate -> save). Parameters: `group_id: String`, `icon: Option<String>`, `initials: Option<String>`, `registry: State<'_, Arc<dyn ProjectRegistry>>`.
  2. If `initials` is `Some`: trim whitespace, uppercase, validate 1-3 chars (return `BrowserError::InvalidInput` on failure). If trimmed result is empty, convert to `None`.
  3. Set `group.icon = icon` and `group.initials = initials`.
  4. Update `create_group()` to include `icon: None, initials: None` in the `GroupRecord` construction (line ~204) so it compiles with the new struct fields.
  5. Register `commands::browser::update_group_appearance` in `lib.rs` `invoke_handler` array.
  - Reference: `docs/patterns/ipc-command.rs` for thin handler pattern.
- **Done when:** `cargo build -p claudius` succeeds; new command registered; `create_group` compiles with v2 fields.
- **Depends on:** T-001

## Core Implementation

### T-004: Update frontend types, IPC wrapper, and test factories
- **Status:** [x]
- **Files:** `src/types/browser.ts`, `src/ipc/browser.ts`, `src/test/factories.ts`
- **Requirements:** R-001.5, R-002.5, R-005.4, R-005.5
- **Effort:** S
- **Details:**
  1. In `src/types/browser.ts`: add `icon: string | null` and `initials: string | null` to the `GroupRecord` interface.
  2. In `src/ipc/browser.ts`: add `invokeUpdateGroupAppearance(groupId: string, icon: string | null, initials: string | null): Promise<void>` following the existing `typedInvoke` pattern.
  3. In `src/test/factories.ts`: add `icon: null` and `initials: null` to `makeGroup()` defaults.
  - Reference: `docs/patterns/ipc-wrapper.ts` for typed invoke pattern.
- **Done when:** TypeScript compiles cleanly; `makeGroup()` returns v2-shaped records; IPC wrapper exists.
- **Depends on:** T-003

### T-005: Add updateGroupAppearance store action
- **Status:** [x]
- **Files:** `src/stores/useBrowserStore.ts`
- **Requirements:** R-005.4
- **Effort:** S
- **Details:**
  1. Import `invokeUpdateGroupAppearance` from `@/ipc/browser`.
  2. Add `updateGroupAppearance(groupId: string, icon: string | null, initials: string | null)` action:
     - Optimistic update: find group in `groups.value` by ID, set `icon` and `initials`.
     - Call `invokeUpdateGroupAppearance(groupId, icon, initials)`.
     - On error: rollback by calling `loadProjects()`.
  3. Export from the store's return object.
- **Done when:** Store action exists and is exported; TypeScript compiles.
- **Depends on:** T-004

### T-006: Create usePixelarticons composable
- **Status:** [x]
- **Files:** `src/composables/usePixelarticons.ts`, `src/composables/index.ts`
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4
- **Effort:** M
- **Details:**
  1. Create `src/composables/usePixelarticons.ts`.
  2. Use `import.meta.glob('/node_modules/pixelarticons/svg/*.svg', { eager: true, query: '?raw', import: 'default' })` to load all SVGs at build time.
  3. Build a module-level `Map<string, string>` from path -> SVG string, filtering out names ending with `-sharp`.
  4. Export `usePixelarticons()` returning: `iconNames` (computed, sorted alphabetically), `getSvg(name): string | null`, `search(query): string[]` (substring match on name), `count: number`.
  5. Add export to `src/composables/index.ts`.
  - Note: Verify `import.meta.glob` resolves `/node_modules/` during dev. If not, try relative path `../../node_modules/pixelarticons/svg/*.svg`.
- **Done when:** Composable loads icons at build time; `getSvg('arrow-left')` returns an SVG string; `search('arrow')` filters correctly; no `-sharp` variants in `iconNames`.
- **Depends on:** None

### T-007: Update SidebarRailBadge for icon and initials rendering
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarRailBadge.vue`
- **Requirements:** R-001.2, R-002.3, R-002.4, R-002.6
- **Effort:** M
- **Details:**
  1. Import `usePixelarticons` from `@/composables`.
  2. Update `badgeText` computed: if `props.badgeType === 'group'` and `props.group?.initials` is set, return `props.group.initials` (before the auto-derived fallback).
  3. Add `badgeIcon` computed: if `props.badgeType === 'group'` and `props.group?.icon` is set, return the icon name; else `null`.
  4. Add `iconSvg` computed: if `badgeIcon` is set, call `getSvg(badgeIcon)` to get SVG string; else `null`.
  5. Update template: when `iconSvg` is truthy, render `<span class="sidebar-rail-badge__icon" v-html="iconSvg" aria-hidden="true" />` instead of the text span.
  6. Add `.sidebar-rail-badge__icon` CSS: `display: flex; align-items: center; justify-content: center; width: 20px; height: 20px;` with `fill: currentColor` and `:deep(svg) { width: 100%; height: 100%; }`.
  - Priority: icon > initials > auto-derived (inherent from computed ordering).
- **Done when:** Badge renders SVG icon when `group.icon` is set; renders custom initials when `group.initials` is set; renders auto-derived when both null; icon inherits color states.
- **Depends on:** T-004, T-006

### T-008: Create ContextSettingsModal component
- **Status:** [x]
- **Files:** `src/components/sidebar/ContextSettingsModal.vue`, `src/components/sidebar/index.ts`
- **Requirements:** R-001.1, R-001.3, R-001.4, R-002.1, R-002.2, R-002.3, R-002.6, R-003.2, R-004.1, R-004.2, R-004.3, R-006.1, R-006.2, R-006.3, R-006.4, R-006.5
- **Effort:** L
- **Details:**
  1. Create `src/components/sidebar/ContextSettingsModal.vue` using `BaseModal`.
  2. Props: `open: boolean`, `group: GroupRecord | null`. Emits: `close`, `save: [icon: string | null, initials: string | null]`.
  3. Local state: working `icon` and `initials` refs, initialized from `props.group` when modal opens (use `watch`).
  4. **Live preview** (48x48): render icon SVG if working `icon` is set, else custom initials if set, else auto-derived text from group name. Use `aria-live="polite"`.
  5. **Initials input**: `<input maxlength="3">`, auto-uppercase via `@input` handler. Label with `for` attribute. Placeholder shows auto-derived text.
  6. **Icon picker**: search input (`aria-label="Search icons"`, auto-focused on open via `nextTick`), scrollable CSS grid of icon buttons.
     - Grid: `role="grid"`, icon buttons with `role="gridcell"`, `aria-label="{icon-name}"`, `aria-pressed="{selected}"`.
     - Keyboard nav: arrow keys navigate grid (roving tabindex), Enter/Space selects, Tab moves between sections.
     - Selected icon gets `--accent` ring. Clicking selected icon deselects (sets icon to null).
     - Filter by substring match using `usePixelarticons().search()`.
  7. **Footer**: "Clear" button (resets both to null), "Cancel" (emits close), "Save" (trims+uppercases initials, emits save).
  8. On save: if trimmed initials is empty string, emit `null`.
  9. Add BEM scoped styles per design Section 10.
  10. Export from `src/components/sidebar/index.ts`.
  - Reference: `docs/patterns/vue-modal.vue`, `docs/patterns/vue-keyboard-nav.ts`, `docs/standards/accessibility.md`.
- **Done when:** Modal renders with preview, initials input, icon picker grid, and footer actions. Keyboard navigation works. Preview updates in real-time.
- **Depends on:** T-006

## Integration

### T-009: Wire context menu "Settings" and modal into SidebarRail
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarRail.vue`
- **Requirements:** R-003.1, R-003.2, R-003.3, R-005.4
- **Effort:** M
- **Details:**
  1. Import `ContextSettingsModal` from `./ContextSettingsModal.vue`.
  2. Add state: `settingsModalOpen: ref<boolean>(false)`, `settingsModalGroup: ref<GroupRecord | null>(null)`.
  3. Update `contextMenuItems` computed: add `{ label: 'Settings', action: 'settings' }` as the FIRST item (above "Rename group").
  4. Add `'settings'` case in `handleContextMenuSelect`: set `settingsModalGroup` to the group record (via `store.findGroupById`), set `settingsModalOpen = true`, close context menu.
  5. Add `ContextSettingsModal` to template with `:open="settingsModalOpen"`, `:group="settingsModalGroup"`, `@close` handler, `@save` handler.
  6. Save handler: call `store.updateGroupAppearance(groupId, icon, initials)`, close modal.
  7. Settings modal NOT shown for `__ungrouped__` or `__add__` (already handled by `handleBadgeContextMenu` guard).
- **Done when:** Right-click group badge shows "Settings" as first menu item; selecting opens modal pre-populated; save persists via store.
- **Depends on:** T-005, T-008

## Testing

### T-010: Update test factories and add usePixelarticons tests
- **Status:** [x]
- **Files:** `src/composables/usePixelarticons.spec.ts`
- **Requirements:** R-002.1, R-002.2
- **Effort:** M
- **Details:**
  1. Create `src/composables/usePixelarticons.spec.ts`.
  2. Test cases (~6-8 tests):
     - `iconNames` is a non-empty sorted array.
     - `getSvg` returns a string containing `<svg` for a valid icon name.
     - `getSvg` returns `null` for an unknown name.
     - `search('arrow')` returns only names containing "arrow".
     - `search('')` returns all icon names.
     - No name in `iconNames` ends with `-sharp`.
     - `count` equals `iconNames.value.length`.
  3. Note: `import.meta.glob` may need a Vitest mock or may work natively depending on Vitest config. If glob doesn't resolve in test, mock the module-level icon map.
- **Done when:** All tests pass via `bun run test`.
- **Depends on:** T-006

### T-011: Add SidebarRailBadge rendering tests
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarRailBadge.spec.ts`
- **Requirements:** R-001.2, R-002.3, R-002.6
- **Effort:** M
- **Details:**
  1. Update existing test file (or create if absent).
  2. Test cases (~5-7 tests):
     - Group badge renders auto-derived text when `icon` and `initials` are null.
     - Group badge renders custom initials when `initials` is set.
     - Group badge renders SVG (via `v-html`) when `icon` is set.
     - Icon takes priority over initials when both are set.
     - Ungrouped badge still renders `..`; add badge still renders `+`.
     - Icon container has `aria-hidden="true"`.
  3. Mock `usePixelarticons` to return a known SVG string for `getSvg`.
- **Done when:** All tests pass via `bun run test`.
- **Depends on:** T-007

### T-012: Add ContextSettingsModal tests
- **Status:** [x]
- **Files:** `src/components/sidebar/ContextSettingsModal.spec.ts`
- **Requirements:** R-001.1, R-001.3, R-001.4, R-002.2, R-004.1, R-004.2, R-004.3
- **Effort:** M
- **Details:**
  1. Create `src/components/sidebar/ContextSettingsModal.spec.ts`.
  2. Test cases (~8-10 tests):
     - Preview shows auto-derived text when both fields null.
     - Typing initials updates preview in real-time.
     - Selecting an icon updates preview to show SVG.
     - Icon takes priority over initials in preview.
     - Clicking selected icon deselects it (icon -> null).
     - "Clear" button resets both fields to null.
     - Save emits trimmed, uppercased initials.
     - Save emits `null` for empty/whitespace-only initials.
     - Search input filters icon grid (fewer icons visible).
     - Modal opens with pre-populated values from group prop.
  3. Mock `usePixelarticons` to return a small set of test icons.
- **Done when:** All tests pass via `bun run test`.
- **Depends on:** T-008

### T-013: Add useBrowserStore updateGroupAppearance tests
- **Status:** [x]
- **Files:** `src/stores/useBrowserStore.spec.ts`
- **Requirements:** R-005.4
- **Effort:** S
- **Details:**
  1. Add test cases to the existing `useBrowserStore.spec.ts`:
     - `updateGroupAppearance` calls `invokeUpdateGroupAppearance` with correct params.
     - Local group state is updated optimistically (icon + initials set before IPC resolves).
     - On IPC error, group state is rolled back via `loadProjects()`.
  2. Mock `invokeUpdateGroupAppearance` from `@/ipc/browser`.
- **Done when:** All tests pass via `bun run test`.
- **Depends on:** T-005

### T-014: Add SidebarRail context menu integration tests
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarRail.spec.ts`
- **Requirements:** R-003.1, R-003.2, R-003.3
- **Effort:** S
- **Details:**
  1. Update existing test file (or create if absent).
  2. Test cases (~3-4 tests):
     - Context menu items for a group badge include "Settings" as the first item.
     - Selecting "Settings" opens the settings modal with the correct group.
     - Context menu does NOT include "Settings" for ungrouped or add badges (verify by checking the guard in `handleBadgeContextMenu`).
- **Done when:** All tests pass via `bun run test`.
- **Depends on:** T-009

### T-015: Final verification — build, type-check, and full test suite
- **Status:** [x]
- **Files:** (all)
- **Requirements:** R-001.1 through R-006.5 (all)
- **Effort:** S
- **Details:**
  1. Run `cargo test -p claudius-core` — all Rust tests pass (including new migration tests).
  2. Run `cargo build -p claudius` — Tauri app compiles with new command.
  3. Run `bun run typecheck` (or equivalent) — no TypeScript errors.
  4. Run `bun run test` — all frontend tests pass.
  5. Verify no regressions in existing badge, store, or sidebar tests.
- **Done when:** All builds pass, all tests pass, zero type errors.
- **Depends on:** T-009, T-010, T-011, T-012, T-013, T-014

---

## Summary

**Total:** 15/15 complete | **In Progress:** 0 | **Skipped:** 0

## Requirements Coverage

| Requirement | Task(s) |
|-------------|---------|
| R-001.1 | T-008, T-012 |
| R-001.2 | T-007, T-011 |
| R-001.3 | T-003, T-008, T-012 |
| R-001.4 | T-008, T-012 |
| R-001.5 | T-001, T-004 |
| R-002.1 | T-006, T-008, T-010 |
| R-002.2 | T-006, T-008, T-010, T-012 |
| R-002.3 | T-007, T-008, T-011 |
| R-002.4 | T-006, T-007 |
| R-002.5 | T-001, T-004 |
| R-002.6 | T-007, T-008, T-011 |
| R-003.1 | T-009, T-014 |
| R-003.2 | T-008, T-009, T-014 |
| R-003.3 | T-009, T-014 |
| R-004.1 | T-008, T-012 |
| R-004.2 | T-008, T-012 |
| R-004.3 | T-008, T-012 |
| R-005.1 | T-003 |
| R-005.2 | T-003 |
| R-005.3 | T-001, T-002 |
| R-005.4 | T-005, T-009, T-013 |
| R-005.5 | T-004 |
| R-006.1 | T-008 |
| R-006.2 | T-008 |
| R-006.3 | T-008 |
| R-006.4 | T-008 |
| R-006.5 | T-008 |

## Review

_Not yet reviewed. Run `/spec-review context-badge-customization` to analyze this document against the codebase._
