# Tasks: Sidebar V2 Layer 1 — Content Panel

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Remove archive feature — Rust backend
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/archive.rs` (delete), `crates/claudius-core/src/features/browser/mod.rs`, `crates/claudius-core/src/core/browser/traits.rs`, `crates/claudius-core/src/core/browser/types.rs`, `crates/claudius-core/src/core/browser/mod.rs`, `src-tauri/src/commands/browser.rs`, `src-tauri/src/lib.rs`
- **Requirements:** R-007.5, R-007.6, R-007.7
- **Effort:** M
- **Details:**
  1. Delete `crates/claudius-core/src/features/browser/archive.rs` entirely
  2. In `features/browser/mod.rs`: remove `pub mod archive;` and `pub use archive::JsonArchiveStore;`
  3. In `core/browser/traits.rs`: remove the entire `ArchiveStore` trait, remove `ArchiveEntry` and `ArchivedSessionsFile` from the `use super::types::` import
  4. In `core/browser/types.rs`: remove `ArchivedSessionsFile`, `ArchiveEntry` structs, `default_archive_version()` fn, `Default for ArchivedSessionsFile` impl, and the two archive tests (`test_archived_sessions_file_default`, `test_archive_entry_roundtrip`)
  5. In `core/browser/mod.rs`: remove `ArchiveStore` from the `pub use traits::` line, remove `ArchiveEntry`, `ArchivedSessionsFile` from the `pub use types::` line
  6. In `src-tauri/src/commands/browser.rs`: remove the three archive commands (`archive_sessions`, `unarchive_sessions`, `get_archived_sessions`), remove `ArchiveEntry` and `ArchiveStore` from the import block
  7. In `src-tauri/src/lib.rs`: remove `commands::browser::archive_sessions`, `commands::browser::unarchive_sessions`, `commands::browser::get_archived_sessions` from `generate_handler![]`, remove `let archive_store: Arc<dyn ArchiveStore> = Arc::new(JsonArchiveStore::new());` and `.manage(archive_store)`, remove `JsonArchiveStore` and `ArchiveStore` from imports
- **Done when:** `cargo test -p claudius-core` passes, `cargo build -p claudius` compiles clean
- **Depends on:** None

### T-002: Remove archive feature — frontend (IPC, types, store, tests)
- **Status:** [x]
- **Files:** `src/ipc/browser.ts`, `src/types/browser.ts`, `src/stores/useBrowserStore.ts`, `src/stores/useBrowserStore.spec.ts`, `src/composables/useGroupStatus.spec.ts`
- **Requirements:** R-007.1, R-007.2, R-007.3, R-007.4, R-007.7
- **Effort:** M
- **Details:**
  1. In `src/ipc/browser.ts`: remove `invokeArchiveSessions`, `invokeUnarchiveSessions`, `invokeGetArchivedSessions` functions, remove `ArchiveEntry` from the type import
  2. In `src/types/browser.ts`: remove `ArchivedSessionsFile` and `ArchiveEntry` interfaces (lines 168–180)
  3. In `src/stores/useBrowserStore.ts`:
     - Remove state: `showArchivedPerProject`, `expandedArchives`, `archivedSessions`, `archivedSessionIds`
     - Remove the "Session archive actions" section: `loadArchivedSessions`, `archiveSessions`, `unarchiveSessions`, `isSessionArchived`, `getArchivedSessionMetas`, `getArchivedEntries`, `getArchivedCount`
     - Remove helpers: `toggleShowArchived`, `isShowingArchived`, `isArchiveExpanded`, `toggleArchiveExpanded`
     - Update `getActiveSessions`: remove the `archivedSessionIds.value.has(s.id)` filter — just return `sortSessions(allSessions, getSortPreference(projectId))`
     - Remove `ArchiveEntry` from the type import, remove archive IPC imports
     - Remove all archive entries from the return statement
  4. In `src/stores/useBrowserStore.spec.ts`: remove `invokeArchiveSessions`, `invokeUnarchiveSessions`, `invokeGetArchivedSessions` from the IPC mock
  5. In `src/composables/useGroupStatus.spec.ts`: remove same three archive mocks from the IPC mock
- **Done when:** `npx vue-tsc --noEmit` passes, `npx vitest run` passes with updated mocks
- **Depends on:** T-001

### T-003: Add status CSS variables to theme system
- **Status:** [x]
- **Files:** `src/core/theme/apply-theme.ts`, `src/core/theme/types.ts`
- **Requirements:** R-002.1, R-009.3
- **Effort:** S
- **Details:**
  1. The design requires `--status-running`, `--status-error`, `--status-done` CSS variables. These are currently undefined — status dots would be invisible without this fix.
  2. No changes to `Theme` type needed — map directly from existing semantic colors in `applyTheme()`:
     - `--status-running` -> `theme.semantics.warning.color` (amber)
     - `--status-error` -> `theme.semantics.danger.color` (red)
     - `--status-done` -> `theme.semantics.success.color` (green)
  3. Add three `s.setProperty()` calls after the existing semantics block in `applyTheme()`
- **Done when:** Status CSS vars are set when theme is applied, visible in browser DevTools `:root` styles
- **Depends on:** None

### T-004: Add `className` to ContextMenuItem and update BaseContextMenu
- **Status:** [x]
- **Files:** `src/types/ui.ts`, `src/components/base/BaseContextMenu.vue`
- **Requirements:** R-005.2, R-005.3, R-006.2
- **Effort:** S
- **Details:**
  1. In `src/types/ui.ts`: add `className?: string` field to `ContextMenuItem` interface
  2. In `src/components/base/BaseContextMenu.vue`: bind `:class="item.className"` on the menu item element alongside existing classes, so items can receive danger styling (e.g., `context-menu__item--danger`) or any custom class
  3. Add a `.context-menu__item--danger` style that applies `color: var(--danger)` and hover background `var(--danger-bg)`
- **Done when:** Context menu items with `className: 'context-menu__item--danger'` render with danger color styling
- **Depends on:** None

## Core Implementation

### T-005: Create `formatRelativeAge` utility
- **Status:** [x]
- **Files:** `src/utils/formatRelativeAge.ts`
- **Requirements:** R-002.4
- **Effort:** S
- **Details:**
  1. Create `src/utils/formatRelativeAge.ts` exporting a pure function `formatRelativeAge(isoTimestamp: string | null): string`
  2. Logic: calculate diff from `Date.now()` to the parsed timestamp. Return compact strings:
     - `null` or invalid -> `""`
     - < 60 seconds -> `"now"`
     - < 60 minutes -> `"{n}m"`
     - < 24 hours -> `"{n}h"`
     - < 7 days -> `"{n}d"`
     - < 30 days -> `"{n}w"`
     - >= 30 days -> `"{n}mo"`
  3. Reference: design Section 4
- **Done when:** Function exists, handles edge cases (null, future dates, exact boundaries)
- **Depends on:** None

### T-006: Create `useContentPanel` composable
- **Status:** [x]
- **Files:** `src/composables/useContentPanel.ts`, `src/composables/index.ts`
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.5, R-001.6, R-002.7, R-003.1, R-003.2, R-003.4, R-004.1, R-004.2, R-004.3, R-004.4, R-004.5, R-004.6, R-009.1, R-009.4
- **Effort:** L
- **Details:**
  1. Create `src/composables/useContentPanel.ts` with signature: `function useContentPanel(contextId: Ref<string>)`
  2. Define `SessionRowData` interface (design Section 3): `id`, `sessionMeta`, `status`, `title`, `codebaseName`, `codebaseId`, `codebasePath`, `lensLabel`, `age`, `isDefault`
  3. Define `SessionStatus` type reuse from `useGroupStatus` (already exported as `'idle' | 'running' | 'done' | 'error'`)
  4. Data flow (design Section 2):
     - Resolve `contextId` -> project IDs via `store.sortedProjects.filter(p => p.group_id === contextId)` (handle `__ungrouped__` as `p.group_id === null`)
     - For each project, get sessions from `store.sessions.get(project.id)`
     - Map each `SessionMeta` to `SessionRowData`: compute `title` (last_prompt or slug fallback), `age` via `formatRelativeAge(session.modified_at)`, `lensLabel` (non-default config dir label or null), `status` from `useProviderStore().runningSessions`
  5. Split sessions into ACTIVE (status = running/error/done) and RECENT (idle)
  6. ACTIVE grouping: group by codebaseId. If a codebase has 1 active session -> flat with tag. If multiple -> grouped. Sort within groups by priority: error > running > done.
  7. RECENT grouping: always group by codebase. Sort codebases by recency of most recent session. Sort sessions within codebase by recency. Collapsed by default (R-004.4).
  8. Expose: `activeSections`, `recentSections`, `activeCount`, `hasAnySessions`, `expandedCodebases: Ref<Set<string>>`, `toggleCodebase()`, `dismissSession()`, `getSessionStatus()`
  9. `dismissSession()`: for now, since done/error state is in-memory only, dismissing simply means the session naturally appears idle (future: clear from whatever tracking map)
  10. Trigger `store.loadSessions(projectId)` for each project when contextId changes (lazy loading per R-001.6)
  11. Add export to `src/composables/index.ts`
  12. Reference: design Sections 2, 3; `docs/patterns/vue-composable.ts`
- **Done when:** Composable computes correct ACTIVE/RECENT splits, groups codebases, resolves statuses
- **Depends on:** T-002, T-005

### T-007: Wire real status resolution in `useGroupStatus`
- **Status:** [x]
- **Files:** `src/composables/useGroupStatus.ts`
- **Requirements:** R-009.1, R-009.2, R-009.4
- **Effort:** S
- **Details:**
  1. Replace the placeholder `getGroupStatus()` implementation that always returns idle
  2. New logic (design Section 5):
     - Import `useProviderStore` from `@/stores/useProviderStore`
     - Resolve `groupId` -> project IDs via `store.sortedProjects.filter(p => p.group_id === groupId)` (handle `__ungrouped__` as `group_id === null`)
     - For each project, get session IDs from `store.sessions.get(project.id)`
     - For each session, check if session ID is in `providerStore.runningSessions` -> `'running'`, else `'idle'`
     - Call existing `computeAggregateStatus()` with collected states
  3. This enables rail badge status indicators to update reactively when sessions start/complete
- **Done when:** `getGroupStatus()` returns real aggregate statuses based on `runningSessions` map; rail badges reflect running sessions
- **Depends on:** T-002

### T-008: Create `ContentSectionHeader` component
- **Status:** [x]
- **Files:** `src/components/sidebar/ContentSectionHeader.vue`
- **Requirements:** R-001.1, R-001.2, R-001.5
- **Effort:** S
- **Details:**
  1. Create `src/components/sidebar/ContentSectionHeader.vue`
  2. Props: `label: string` (e.g., "ACTIVE", "RECENT"), `count?: number`
  3. Template: uppercase pixel font heading (`--font-heading`), count badge for ACTIVE section (hidden when count is undefined/0)
  4. ARIA: `role="heading"`, `aria-level="3"` per design Section 11
  5. BEM class: `.content-section`, children: `.content-section__label`, `.content-section__count`
  6. Padding: `10px 12px 4px` per design Section 9
  7. Pure presentation — no logic, no test needed
- **Done when:** Component renders section header with optional count badge
- **Depends on:** None

### T-009: Create `ContentSessionRow` component
- **Status:** [x]
- **Files:** `src/components/sidebar/ContentSessionRow.vue`
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-002.6, R-002.8, R-003.1, R-003.3
- **Effort:** M
- **Details:**
  1. Create `src/components/sidebar/ContentSessionRow.vue`
  2. Props: `session: SessionRowData`, `isSelected: boolean`, `isFlat: boolean`, `showCodebaseTag: boolean`
  3. Emits: `click`, `contextmenu`
  4. Template structure (design Section 1):
     - Status dot: colored circle using `--status-running` (with pulse `@keyframes`), `--status-error`, `--status-done`. Hidden for idle. `aria-hidden="true"`.
     - Info container: title (truncated with ellipsis), optional codebase tag prefix (when `isFlat && showCodebaseTag`, styled with `--text-secondary` + `--font-mono`)
     - Attributes row: optional lens tag (accent-colored mono tag, shown when `session.lensLabel` is not null), age text (`--text-muted`, `--font-mono`)
  5. Selected state: accent left border + `--elevated` background
  6. ARIA: `role="option"`, `aria-selected` per design Section 11
  7. BEM class: `.content-session` per design Section 9
  8. Row padding: `5px 12px 5px 30px` (nested) or `5px 12px` (flat), controlled by `isFlat` prop
  9. Explicitly excludes model name, message count, branch (R-002.5)
- **Done when:** Component renders session row with status dot, title, optional codebase tag, lens tag, age; selected state styled correctly
- **Depends on:** T-003

### T-010: Create `ContentCodebaseGroup` component
- **Status:** [x]
- **Files:** `src/components/sidebar/ContentCodebaseGroup.vue`
- **Requirements:** R-004.1, R-004.5, R-003.2
- **Effort:** M
- **Details:**
  1. Create `src/components/sidebar/ContentCodebaseGroup.vue`
  2. Props: `codebaseName: string`, `sessions: SessionRowData[]`, `expanded: boolean`, `sessionCount: number`
  3. Emits: `toggle`, `session-click(session)`, `session-contextmenu(session, event)`, `header-contextmenu(event)`
  4. Template:
     - Header row: chevron (rotates 90deg when expanded via `--transition-fast`), codebase name (`--font-body`), session count badge (`--font-mono`, `--text-muted`)
     - Body: v-show/v-if on `expanded`, iterates `sessions` rendering `ContentSessionRow` for each
  5. Right-click handler on header emits `header-contextmenu`
  6. ARIA: header has `role="button"`, `tabindex="0"`, `aria-expanded`
  7. BEM class: `.content-codebase` per design Section 9
  8. Header padding: `5px 12px`
- **Done when:** Component renders collapsible codebase group with chevron toggle, nested session rows, right-click handler on header
- **Depends on:** T-009

## Integration

### T-011: Rewrite `SidebarContentPanel` with full content panel
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarContentPanel.vue`, `src/components/sidebar/TheSidebar.vue`
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4, R-002.6, R-002.7, R-003.1, R-003.2, R-004.4, R-005.1, R-005.2, R-005.3, R-005.4, R-005.5, R-005.6, R-005.7, R-006.1, R-006.2, R-006.3, R-006.4, R-006.5, R-006.6, R-008.1, R-008.2, R-008.3, R-008.4, R-008.5
- **Effort:** L
- **Details:**
  1. Rename props on `SidebarContentPanel.vue` from `groupId`/`groupName`/`projectCount` to `contextId`/`contextName`/`codebaseCount` (R-008.2, R-008.5)
  2. Update `TheSidebar.vue` template to pass renamed props: `:context-id`, `:context-name`, `:codebase-count` (design Section 8)
  3. Rewrite `SidebarContentPanel.vue`:
     - Instantiate `useContentPanel(contextId)` and `useBrowserStore()`
     - Import and use `useProviderStore` for stop/cancel actions
     - **Content header:** context name + codebase count (R-008.3)
     - **ACTIVE section:** conditional render when `activeCount > 0` (R-001.3). Use `ContentSectionHeader` with label "ACTIVE" and count. For each active group: if single session = `ContentSessionRow` flat with codebase tag; if multiple = `ContentCodebaseGroup`.
     - **RECENT section:** always render if sessions exist. `ContentSectionHeader` with label "RECENT" (no count). For each codebase group: `ContentCodebaseGroup` with collapsed default.
     - **Empty state:** when `!hasAnySessions`, render "No sessions yet" with "Ctrl+N to start one" hint (R-001.4). `role="status"`.
     - **Session click handler:** call `store.selectSession(session.sessionMeta)`. If session status is 'done', also dismiss (R-002.7).
     - **Session context menu:** build items dynamically per session status (design Section 6). Actions: resume -> `store.selectSession(meta)`, fork -> `selectSession` then `store.setForkMode(true)`, stop -> `providerStore.cancelExecution()`, dismiss -> composable `dismissSession()`.
     - **Codebase context menu:** static items (design Section 6). Actions: new-session -> log + no-op (R-006.4), copy-path -> `navigator.clipboard.writeText()` (R-006.3), open-explorer -> `revealItemInDir()` from `@tauri-apps/plugin-opener` (R-006.5), remove-from-context -> `store.updateGroup(projectId, null)` (R-006.6).
     - **Danger styling:** "Stop session" and "Remove from context" use `className: 'context-menu__item--danger'`
  4. Use `BaseContextMenu` component for both menus (track open/x/y/items state)
  5. Aria-live region for status announcements (design Section 11)
  6. Scoped CSS with BEM `.content-panel` per design Section 9
- **Done when:** Content panel renders ACTIVE/RECENT sections with session rows, codebase groups, context menus, empty state, and proper status indicators. All context menu actions wired.
- **Depends on:** T-004, T-006, T-007, T-008, T-009, T-010

### T-012: Update sidebar barrel export
- **Status:** [x]
- **Files:** `src/components/sidebar/index.ts`
- **Requirements:** R-008.5
- **Effort:** S
- **Details:**
  1. Add new component exports to `src/components/sidebar/index.ts`: `ContentSectionHeader`, `ContentCodebaseGroup`, `ContentSessionRow`
  2. These are internal barrel exports (same pattern as Layer 0) — not public API, just for sidebar-internal imports
- **Done when:** New components importable from sidebar barrel
- **Depends on:** T-008, T-009, T-010

## Testing

### T-013: Add `makeSessionRowData` factory and update test helpers
- **Status:** [x]
- **Files:** `src/test/factories.ts`
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4
- **Effort:** S
- **Details:**
  1. Add `SessionRowData` type import (from `useContentPanel` or a shared types location)
  2. Create `makeSessionRowData(overrides?)` factory with sensible defaults: idle status, default config (no lens tag), recent timestamp, generic title
  3. Ensure `makeSession` factory still works after archive removal (it should — no archive dependency)
- **Done when:** Factory creates valid `SessionRowData` objects for use in tests
- **Depends on:** T-006

### T-014: Unit tests for `formatRelativeAge`
- **Status:** [x]
- **Files:** `src/utils/formatRelativeAge.spec.ts`
- **Requirements:** R-002.4
- **Effort:** S
- **Details:**
  1. Create co-located test file `src/utils/formatRelativeAge.spec.ts`
  2. Test cases (from design Section 4 + requirements):
     - `null` input returns `""`
     - Timestamp < 60s ago returns `"now"`
     - Timestamp 5m ago returns `"5m"`
     - Timestamp 3h ago returns `"3h"`
     - Timestamp 2d ago returns `"2d"`
     - Timestamp 10d ago returns `"1w"`
     - Timestamp 45d ago returns `"1mo"`
     - Exact boundary transitions (59s vs 60s, 59m vs 60m, etc.)
     - Future date handling (graceful — return "now" or "")
     - Invalid string returns `""`
  3. Use `vi.useFakeTimers()` to control `Date.now()` for deterministic tests
  4. Target: ~10-12 test cases
- **Done when:** All edge cases covered, tests pass
- **Depends on:** T-005

### T-015: Unit tests for `useContentPanel` composable
- **Status:** [x]
- **Files:** `src/composables/useContentPanel.spec.ts`
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.5, R-003.1, R-003.2, R-003.4, R-004.1, R-004.2, R-004.3, R-004.4
- **Effort:** M
- **Details:**
  1. Create co-located test file `src/composables/useContentPanel.spec.ts`
  2. Mock IPC browser (same pattern as existing specs minus archive mocks), mock provider store's `runningSessions`
  3. Test cases:
     - **ACTIVE/RECENT split:** sessions with running/error/done go to ACTIVE; idle goes to RECENT
     - **Flat vs grouped (ACTIVE):** single active per codebase = flat with tag; multiple = grouped under header
     - **Active sort priority:** within a group: error > running > done
     - **RECENT codebase sort:** codebases ordered by recency of most recent session
     - **RECENT session sort:** within codebase, most recent first
     - **RECENT default collapsed:** expandedCodebases starts empty (all collapsed)
     - **Toggle codebase:** toggleCodebase() adds/removes from expandedCodebases set
     - **Dismiss session:** done session transitions to idle (moves from ACTIVE to RECENT)
     - **Empty state:** hasAnySessions = false when no sessions exist
     - **Active count:** activeCount reflects total running + error + done sessions
     - **Status resolution:** sessions in `runningSessions` map resolve as running; others as idle
  4. Use factories from `src/test/factories.ts` (makeProject, makeSession, makeSessionRowData)
  5. Target: ~12-15 test cases
- **Done when:** All section splitting, grouping, sorting, and status resolution logic verified
- **Depends on:** T-006, T-013

### T-016: Unit tests for `useGroupStatus` real wiring
- **Status:** [x]
- **Files:** `src/composables/useGroupStatus.spec.ts`
- **Requirements:** R-009.1, R-009.2, R-009.4
- **Effort:** S
- **Details:**
  1. Extend existing `useGroupStatus.spec.ts` (existing tests for `computeAggregateStatus` remain)
  2. Add new test group for real status resolution:
     - Mock `useProviderStore` to expose `runningSessions` map
     - Seed `useBrowserStore` with projects and sessions
     - Verify `getGroupStatus(groupId)` returns running priority when a session in the group is in `runningSessions`
     - Verify returns idle when no sessions are running
     - Verify priority cascade: error > running > done (once error/done tracking exists, for now running or idle)
     - Verify `__ungrouped__` group resolves correctly (projects with `group_id === null`)
  3. Target: ~5-7 new test cases
- **Done when:** Real status wiring tested, existing aggregate tests still pass
- **Depends on:** T-007

### T-017: Final verification — build, type-check, full test suite
- **Status:** [x]
- **Files:** All
- **Requirements:** R-007.7, R-008.2
- **Effort:** S
- **Details:**
  1. Run `npx vue-tsc --noEmit` — zero type errors
  2. Run `npx vitest run` — all frontend tests pass
  3. Run `cargo test -p claudius-core` — all Rust tests pass (archive tests removed)
  4. Run `cargo build -p claudius` — Tauri app compiles clean
  5. Grep for orphaned references: `archive`, `ArchiveStore`, `JsonArchiveStore`, `ArchiveEntry`, `ArchivedSessionsFile` — should only appear in comments/docs or not at all
  6. Verify no regression in existing sidebar functionality (rail, groups, session preview)
- **Done when:** Clean build across all layers, no orphaned archive references in code, full test suite green
- **Depends on:** T-011, T-014, T-015, T-016

---

## Summary

**Total:** 17/17 complete | **In Progress:** 0 | **Skipped:** 0

## Review

_Not yet reviewed. Run `/spec-review sidebar-v2-layer1-content-panel` to analyze this document against the codebase._
