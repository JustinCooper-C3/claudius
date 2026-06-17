# Session Management — Tasks

> Task breakdown for Phase 1.3b session management features.

**Date:** 2026-03-08
**Status:** In Progress
**Total:** 12 tasks, ~23 SP

---

## Summary

| Status | Count |
|--------|-------|
| [ ] Pending | 0 |
| [~] In Progress | 0 |
| [x] Complete | 12 |
| [-] Skipped | 0 |

---

## Tasks

### T1: Add archive types and sort_preference to data model (2 SP)
`[x]`

**Files:**
- `crates/claudius-core/src/core/browser/types.rs` — Add `ArchivedSessionsFile`, `ArchiveEntry`, `sort_preference` field on `ProjectEntry`
- `src/types/browser.ts` — Mirror TypeScript types

**Details:**
- Add `ArchivedSessionsFile` struct with `version: u32` and `archived: HashMap<String, ArchiveEntry>`
- Add `ArchiveEntry` struct with `session_id`, `project_id`, `archived_at`, `reason: Option<String>`
- Add `#[serde(default = "default_sort_preference")] pub sort_preference: String` to `ProjectEntry`
- Default sort_preference = `"recent"`
- Implement `Default` for `ArchivedSessionsFile`
- Add matching TypeScript interfaces

**Tests:** Serialization roundtrip for new types, default values on deserialize for sort_preference.

---

### T2: Add ArchiveStore trait (1 SP)
`[x]`

**Files:**
- `crates/claudius-core/src/core/browser/traits.rs` — Add `ArchiveStore` trait
- `crates/claudius-core/src/core/browser/mod.rs` — Re-export

**Details:**
- Define `ArchiveStore` trait with `async_trait` (dyn-dispatched)
- Methods: `archive_session`, `unarchive_session`, `is_archived`, `list_archived`, `archive_batch`, `load_all`
- All return `Result<T>` using existing `BrowserError`
- Re-export from `mod.rs` barrel

**Tests:** None (trait definition only).

---

### T3: Implement JsonArchiveStore (3 SP)
`[x]`

**Files:**
- `crates/claudius-core/src/features/browser/archive.rs` — New file
- `crates/claudius-core/src/features/browser/mod.rs` — Add module, re-export

**Details:**
- `JsonArchiveStore` struct with `claudius_dir: PathBuf`
- `new()` resolves `~/.claudius/`, `with_dir(path)` for testing
- Private `load_file()` / `save_file()` with atomic write (temp + rename)
- `archive_session`: load, insert entry with ISO 8601 timestamp, save
- `unarchive_session`: load, remove entry, save
- `is_archived`: load, check HashMap contains key
- `list_archived`: load, filter entries by project_id
- `archive_batch`: load, insert all, single save
- `load_all`: return full file contents
- Handle missing file as empty default
- Handle corrupt file: log warning, return empty default

**Tests:**
- Bootstrap creates file
- Archive/unarchive roundtrip
- Batch archive
- list_archived filters by project
- Missing file returns empty
- is_archived returns correct value

---

### T4: Handle sort_preference in merge_discoveries (1 SP)
`[x]`

**Files:**
- `crates/claudius-core/src/features/browser/registry.rs` — Update merge logic

**Details:**
- When merging existing projects: preserve `sort_preference`
- When creating new projects: default to `"recent"`
- Update `ProjectEntry` construction in `merge_discoveries`

**Tests:** Merge preserves sort_preference, new projects get default.

---

### T5: Add Tauri commands for archive and sort (2 SP)
`[x]`

**Files:**
- `src-tauri/src/commands/browser.rs` — Add 4 new commands
- `src-tauri/src/lib.rs` — Register commands, manage ArchiveStore state

**Details:**
- `archive_sessions(session_ids, project_id, archive_store)` — calls `archive_batch`
- `unarchive_sessions(session_ids, archive_store)` — loops `unarchive_session` for each
- `get_archived_sessions(project_id, archive_store)` — calls `list_archived`
- `update_sort_preference(project_id, sort_preference, registry)` — load/update/save
- Register `Arc<dyn ArchiveStore>` in Tauri managed state
- Register all 4 commands in `invoke_handler`
- Bootstrap archive store in setup alongside registry

**Tests:** None in this crate (Tauri test limitation). Covered by core tests.

---

### T6: Add IPC wrappers and TypeScript types (1 SP)
`[x]`

**Files:**
- `src/ipc/browser.ts` — Add 4 IPC wrappers
- `src/types/browser.ts` — Add `ArchiveEntry` interface (if not done in T1)

**Details:**
- `invokeArchiveSessions(sessionIds: string[], projectId: string): Promise<void>`
- `invokeUnarchiveSessions(sessionIds: string[]): Promise<void>`
- `invokeGetArchivedSessions(projectId: string): Promise<ArchiveEntry[]>`
- `invokeUpdateSortPreference(projectId: string, sortPreference: string): Promise<void>`

**Tests:** None (thin wrappers).

---

### T7: Implement useMultiSelect composable (2 SP)
`[x]`

**Files:**
- `src/composables/useMultiSelect.ts` — New file
- `src/composables/index.ts` — Re-export

**Details:**
- Follow `docs/patterns/vue-multi-select.ts` exactly
- Generic: `useMultiSelect<T extends { id: string }>()`
- Returns: `selected`, `lastSelected`, `selectedCount`, `hasSelection`, `isSelected`, `toggle`, `rangeSelect`, `selectSingle`, `clear`, `selectAll`
- Ctrl+Click = toggle, Shift+Click = range, plain click = single

**Tests:**
- Single select clears others
- Toggle adds/removes without clearing
- Range select from anchor to target
- Range with no anchor falls back to single
- Clear resets everything
- selectAll selects all items
- selectedCount is reactive

---

### T8: Extend browser store with archive and sort (2 SP)
`[x]`

**Files:**
- `src/stores/useBrowserStore.ts` — Add state, actions, computed

**Details:**
- **State:** `archivedSessions: Map<string, ArchiveEntry[]>`
- **Actions:**
  - `archiveSessions(sessionIds, projectId)` — call IPC, move sessions from active to archived in local state
  - `unarchiveSessions(sessionIds, projectId)` — call IPC, move sessions from archived to active
  - `loadArchivedSessions(projectId)` — fetch from backend, cache
  - `updateSortPreference(projectId, preference)` — call IPC, update local ProjectEntry
- **Computed helpers** (or utility functions):
  - `getActiveSessions(projectId)` — sessions minus archived
  - `getArchivedForProject(projectId)` — cached archived entries
  - `getSortPreference(projectId)` — from project entry
- Sort sessions client-side based on preference

**Tests:** None (store integration).

---

### T9: Add SessionItem multi-select and drag support (2 SP)
`[x]`

**Files:**
- `src/components/SessionItem.vue` — Add multi-select props and drag

**Details:**
- Add props: `isMultiSelected: boolean`, `isDraggable: boolean`
- Add `draggable="true"` attribute when `isDraggable`
- Handle `@click` with modifier detection: if `event.ctrlKey || event.metaKey` emit `ctrl-click`, if `event.shiftKey` emit `shift-click`, else emit existing `select`
- New emits: `ctrl-click`, `shift-click`, `drag-start`
- Multi-select highlight: distinct from the preview-selected highlight (e.g., lighter blue background vs left-border)
- `@dragstart` sets payload `session:<session_id>`
- When `isDraggable` and `isMultiSelected`, drag payload includes `multi` flag

**Tests:** None (component visual).

---

### T10: Add sort dropdown, archive section, and wire to ProjectItem (3 SP)
`[x]`

**Files:**
- `src/components/SessionSortDropdown.vue` — New component
- `src/components/ArchiveSection.vue` — New component
- `src/components/ProjectItem.vue` — Wire sort, archive section, multi-select

**Details:**
- **SessionSortDropdown.vue:**
  - Props: `currentSort: string`
  - Emits: `change(sortOption: string)`
  - Renders: button with current sort label, dropdown with 4 options
  - Accessible: `role="listbox"`, keyboard nav (arrow keys), `aria-selected`
  - Compact: fits in project header row

- **ArchiveSection.vue:**
  - Props: `sessions: SessionMeta[]`, `archivedEntries: ArchiveEntry[]`, `selectedSessionId: string | null`
  - Emits: `select-session`, `context-menu`
  - Renders: collapsible header "Archive (N)", collapsed by default
  - Archived sessions render with `opacity: 0.5`
  - Uses existing `SessionItem.vue` with an `isArchived` visual hint

- **ProjectItem.vue changes:**
  - Add sort dropdown in header (next to session count badge)
  - Add ArchiveSection below active sessions
  - Route session clicks through multi-select logic
  - Pass `isMultiSelected` to each SessionItem
  - Emit sort changes to parent

**Tests:** None (component visual).

---

### T11: Add floating action bar and archive drop zone to sidebar (3 SP)
`[x]`

**Files:**
- `src/components/FloatingActionBar.vue` — New component
- `src/components/ArchiveDropZone.vue` — New component
- `src/components/layout/TheSidebar.vue` — Wire everything together

**Details:**
- **FloatingActionBar.vue:**
  - Props: `selectedCount: number`, `showUnarchive: boolean`
  - Emits: `archive`, `unarchive`, `clear`
  - Sticky position at sidebar bottom, above hidden toggle
  - Shows: "N selected", Archive/Unarchive button, Clear button
  - Appears only when `selectedCount > 0`
  - Accessible: buttons have `aria-label`

- **ArchiveDropZone.vue:**
  - Props: `isActive: boolean` (whether a drag is in progress)
  - Emits: `drop`
  - Orange dashed border, "Drop to archive" label
  - Only visible during drag operations
  - Drop target handlers using existing drag-drop pattern

- **TheSidebar.vue changes:**
  - Initialize `useMultiSelect` at sidebar level
  - Track `isDraggingSession` state for showing drop zone
  - Add session context menu items (Archive/Unarchive)
  - Wire FloatingActionBar actions to store
  - Wire ArchiveDropZone to store
  - Pass multi-select state down to ProjectGroup → ProjectItem → SessionItem
  - Handle Escape key to clear selection

**Tests:** None (component integration).

---

### T12: Integration testing and polish (1 SP)
`[x]`

**Files:**
- Various — fix issues found during integration

**Details:**
- Verify archive/unarchive roundtrip end-to-end
- Verify multi-select with Ctrl+Click and Shift+Click
- Verify sort dropdown changes persist
- Verify drag-to-archive works for single and multi-selected
- Verify floating action bar appears/disappears correctly
- Verify archive section collapses/expands
- Verify Escape clears selection
- Run `cargo test -p claudius-core` to verify all tests pass
- Run `bun run lint` / `bun run type-check` if available
- Fix any type errors or lint issues

**Tests:** Run full test suite, fix regressions.
