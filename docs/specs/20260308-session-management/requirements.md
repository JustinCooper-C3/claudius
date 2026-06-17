# Session Management — Requirements

> Phase 1.3b: Session archive/unarchive, multi-select, sort, drag-to-archive, floating action bar, and collapsible archive section.

**Date:** 2026-03-08
**Status:** Draft
**Estimate:** ~23 SP
**Depends on:** Phase 1.3 (Project & Session Browser), Phase 1.3a (Project Management) — both complete

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| UX Requirements | `docs/ux/project-session-ux.md` | Locked feature list, interaction patterns, visual specs |
| UX Sub-Roadmap | `docs/roadmaps/project-session-ux/roadmap.md` | Spec B scope, dependency graph |
| Data Schemas | `docs/reference/claudius-data-schemas.md` | `archived_sessions.json` schema (Section 5) |
| Persistence Layer | `docs/architecture/persistence-layer.md` | `ArchiveStore` trait, atomic writes, concurrency |
| Session Sorting | `docs/reference/session-sorting.md` | Sort options, persistence, branch sort detail |
| Accessibility | `docs/standards/accessibility.md` | ARIA, focus, keyboard nav requirements |
| Multi-Select Pattern | `docs/patterns/vue-multi-select.ts` | Shift+Click, Ctrl+Click composable |
| Drag-Drop Pattern | `docs/patterns/vue-drag-drop.ts` | HTML5 drag-and-drop composable |
| ADR-010 | `docs/adr/010-claude-code-data-integration.md` | Read-only contract — archive is metadata overlay |
| ADR-011 | `docs/adr/011-claudius-user-data-directory.md` | `~/.claudius/` directory structure |
| Coding Standards | `docs/standards.md` | Module boundaries, error handling, naming |

---

## 1. User Stories

### US-1: Archive Sessions
**As** a developer with dozens of sessions per project,
**I want to** archive sessions I no longer need,
**so that** my session list stays focused on active work.

**Acceptance Criteria:**
- Right-click a session to see "Archive" in the context menu
- Archived sessions disappear from the main session list
- Archive state is stored in `~/.claudius/archived_sessions.json` (NOT in JSONL files per ADR-010)
- Archive metadata includes session_id, project_id, archived_at timestamp

### US-2: Unarchive Sessions
**As** a developer who archived a session by mistake,
**I want to** restore it to the active session list,
**so that** archiving is non-destructive and reversible.

**Acceptance Criteria:**
- Archived sessions are visible in a collapsible "Archive" section per project
- Right-click an archived session to see "Unarchive" in the context menu
- Unarchiving moves the session back to the active list immediately
- The archive section updates its count badge

### US-3: Multi-Select Sessions
**As** a developer cleaning up old sessions,
**I want to** select multiple sessions at once,
**so that** I can archive them in bulk.

**Acceptance Criteria:**
- Click selects a single session (for preview, as existing behavior)
- Ctrl+Click toggles individual sessions into a multi-selection
- Shift+Click selects a range from the last-selected session to the clicked one
- Selected sessions have a distinct visual highlight (background color)
- Selection count is visible
- Clicking outside or pressing Escape clears the selection

### US-4: Floating Action Bar
**As** a developer with multiple sessions selected,
**I want to** see available bulk actions,
**so that** I can archive or manage them without navigating context menus.

**Acceptance Criteria:**
- When 1+ sessions are selected, a sticky bar appears at the bottom of the sidebar
- Bar shows: selection count, "Archive" button, "Clear Selection" button
- When viewing the archive section and sessions are selected, bar shows "Unarchive" instead
- Clicking "Archive" archives all selected sessions in a single operation
- Clicking "Clear Selection" deselects all
- Bar disappears when selection is cleared

### US-5: Drag-to-Archive
**As** a developer who prefers drag-and-drop,
**I want to** drag sessions to an archive zone,
**so that** archiving feels natural and fast.

**Acceptance Criteria:**
- When dragging a session, an orange-dashed "Drop to archive" zone appears at the sidebar bottom
- Dropping onto the zone archives the dragged session
- If multiple sessions are selected and one is dragged, all selected sessions are archived on drop
- Visual feedback: orange dashed border during drag-over, zone label "Drop to archive"

### US-6: Session Sort
**As** a developer looking for a specific session,
**I want to** sort sessions by different criteria,
**so that** I can find what I need quickly.

**Acceptance Criteria:**
- A sort dropdown appears in each project's session list header
- Options: Recent (default), Oldest, Most messages, Branch
- "Recent" sorts by `modified_at` descending
- "Oldest" sorts by `modified_at` ascending
- "Most messages" sorts by `message_count` descending
- "Branch" groups by `git_branch` alphabetically, then by recent within each branch
- Sort preference persists per project in `projects.json` via `sort_preference` field
- Changing sort is instant (client-side, no backend call for re-sorting)
- Sort preference persistence requires a backend save (to projects.json)

### US-7: Collapsible Archive Section
**As** a developer who wants to occasionally review archived sessions,
**I want to** see an archive section per project that can be expanded/collapsed,
**so that** archived sessions are accessible but not cluttering the main view.

**Acceptance Criteria:**
- Each project with archived sessions shows an "Archive" section below the active sessions
- Section header shows "Archive" label and count badge (e.g., "Archive (5)")
- Section is collapsed by default
- Clicking the header toggles expand/collapse
- Archived sessions render with reduced opacity (grayed out)
- Archive section only appears when the project has at least one archived session

---

## 2. Scope

### In Scope
- Archive/unarchive single and bulk sessions
- `ArchiveStore` trait + `JsonArchiveStore` implementation
- Tauri commands for archive operations
- Frontend IPC wrappers for archive commands
- Multi-select composable (`useMultiSelect`)
- Floating action bar component
- Drag-to-archive drop zone
- Session sort dropdown with 4 sort options
- `sort_preference` field on `ProjectEntry`
- Collapsible archive section per project in sidebar
- Session context menu with Archive/Unarchive actions
- Keyboard support: Escape clears selection

### Out of Scope
- Command palette integration (Spec C)
- Session annotations/tagging (Phase 3+)
- Project-level archive
- Session deletion (we never delete JSONL files)
- Archive across projects (archive is per-project)
- Search/filter (Spec C/D territory)

---

## 3. Non-Functional Requirements

- **Performance:** Sort is client-side on loaded session metadata. No extra backend calls.
- **Data safety:** Archive is metadata-only in `~/.claudius/archived_sessions.json`. JSONL files are never modified.
- **Concurrency:** Archive file writes use atomic write (temp file + rename). Multiple archive operations serialize correctly.
- **Accessibility:** Multi-select announces count via `aria-live` region. Floating action bar is keyboard-accessible. Sort dropdown is keyboard-navigable.
- **Responsiveness:** Archive/unarchive operations complete < 100ms for local file I/O.

---

## 4. Constraints

- **ADR-010:** Read-only contract with Claude Code data. Archive state lives in `~/.claudius/`, not in JSONL files.
- **ADR-011:** All Claudius user data in `~/.claudius/`.
- **ADR-009:** No Tauri dependency in `claudius-core`. Traits in core/, impls in features/.
- **Existing patterns:** Use `BrowserError` for persistence errors until the formal `PersistenceError` migration happens. This keeps the blast radius small.
