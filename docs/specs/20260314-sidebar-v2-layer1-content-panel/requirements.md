# Feature: Sidebar V2 Layer 1 — Content Panel

## Overview

Populate the content panel (right side of the two-panel sidebar) with session rows organized into ACTIVE and RECENT sections. This is Layer 1 of the Sidebar V2 rebuild — the content panel shell already exists as a placeholder from Layer 0.5. This spec introduces the terminology shift (groups become **contexts**, projects become **codebases**, config dirs become **lenses**), implements session rows with status indicators, codebase grouping with collapsible headers, context menus for sessions and codebases, and removes the archive feature entirely. The archive system (backend, frontend, store, IPC) is killed because codebase grouping plus section collapse now handles list flooding.

## Glossary

| Term | Definition |
|------|------------|
| Context | The thing the user is working on (Claudius, example-app, web-portal). Replaces "group". Rail badges represent contexts. |
| Codebase | A repo/directory within a context. Replaces "project" in the content panel hierarchy. |
| Lens | A config directory shown as a tag on sessions. NOT a navigation level — just metadata. Replaces "config dir" in UI copy. |
| ACTIVE section | Content panel section showing sessions with state running, errored, or done. |
| RECENT section | Content panel section showing idle sessions grouped by codebase with collapsible headers. |
| Dismiss | Transition a done/errored session from ACTIVE to RECENT by setting its state to idle. |
| Session status | One of: running (amber pulse), error (red), done (green), idle (no indicator). |

## User Stories

### US-001: View sessions in ACTIVE and RECENT sections
**As a** user,
**I want** the content panel to show my sessions split into ACTIVE (running/errored/done) and RECENT (idle) sections,
**So that** I can immediately see what needs attention and browse history separately.

**Acceptance Criteria:**
- [ ] R-001.1: The content panel displays an "ACTIVE" section header with a count badge when at least one session in the selected context has state running, error, or done
- [ ] R-001.2: The content panel displays a "RECENT" section header below ACTIVE, containing idle sessions grouped by codebase
- [ ] R-001.3: When the ACTIVE section is empty, it is hidden entirely (no header, no empty state)
- [ ] R-001.4: When both sections are empty (no sessions in the context), an empty state message displays: "No sessions yet" with a hint "Ctrl+N to start one"
- [ ] R-001.5: The ACTIVE section count badge reflects the total number of active sessions (running + error + done)
- [ ] R-001.6: Sessions are loaded lazily when a context is selected in the rail — sessions for all codebases in the context are fetched

### US-002: View session rows with minimal metadata
**As a** user,
**I want** each session row to show a status dot, title, optional lens tag, and age,
**So that** I can quickly identify sessions without information overload.

**Acceptance Criteria:**
- [ ] R-002.1: Each session row displays a status dot: running = amber with pulse animation, error = red static, done = green static, idle = no dot
- [ ] R-002.2: Each session row displays the session title (last prompt or slug), truncated with ellipsis at the row boundary
- [ ] R-002.3: Each session row displays a lens tag (config dir label) only when the config dir is non-default, rendered as an accent-colored mono tag
- [ ] R-002.4: Each session row displays relative age (e.g., "20m", "3h", "1d", "2w") in muted text
- [ ] R-002.5: Session rows do NOT display model name, message count, or branch — these are excluded from the minimal row design
- [ ] R-002.6: Clicking a session row selects it, triggers session preview in the main panel via `useBrowserStore.selectSession()`
- [ ] R-002.7: Clicking a done session dismisses it (transitions state to idle, moves to RECENT, decrements rail badge counts)
- [ ] R-002.8: The selected session row has a visual indicator (accent left border + elevated background)

### US-003: ACTIVE section layout — flat vs grouped
**As a** user,
**I want** active sessions to appear flat when there is only one active session per codebase, and grouped under a codebase header when multiple active sessions share a codebase,
**So that** the ACTIVE section stays compact but organized.

**Acceptance Criteria:**
- [ ] R-003.1: When a codebase has exactly one active session, the session row renders flat (no codebase header) with a codebase name tag prefix on the title
- [ ] R-003.2: When a codebase has multiple active sessions, a collapsible codebase header renders with session rows nested underneath, expanded by default
- [ ] R-003.3: The codebase tag on flat active sessions uses `--text-secondary` color and mono font
- [ ] R-003.4: Active sessions are ordered by state priority (error first, then running, then done) within each codebase group

### US-004: RECENT section layout — grouped by codebase
**As a** user,
**I want** idle sessions grouped under collapsible codebase headers in the RECENT section,
**So that** I can browse history organized by repo.

**Acceptance Criteria:**
- [ ] R-004.1: RECENT sessions are grouped by codebase, each with a collapsible header showing codebase name, session count, and expand/collapse chevron
- [ ] R-004.2: Codebase groups in RECENT are sorted by recency of their most recent session (most recent codebase first)
- [ ] R-004.3: Sessions within each codebase group are sorted by recency (most recent first)
- [ ] R-004.4: Codebase headers are collapsed by default in the RECENT section
- [ ] R-004.5: Clicking a codebase header toggles its expanded/collapsed state
- [ ] R-004.6: The expand/collapse state persists within the session (not across app restarts)

### US-005: Context menus for sessions
**As a** user,
**I want** right-click context menus on session rows,
**So that** I can resume, fork, stop, or dismiss sessions.

**Acceptance Criteria:**
- [ ] R-005.1: Right-clicking a session row opens a context menu with: "Resume", "Fork"
- [ ] R-005.2: If the session is running, the context menu additionally shows "Stop session" (danger styled) separated by a divider
- [ ] R-005.3: If the session is done or errored, the context menu additionally shows "Dismiss" separated by a divider
- [ ] R-005.4: "Resume" triggers session preview then sets up for resume on next send
- [ ] R-005.5: "Fork" triggers session preview then activates fork mode via `useBrowserStore.setForkMode(true)`
- [ ] R-005.6: "Stop session" calls `useProviderStore.cancel()` to terminate the running process
- [ ] R-005.7: "Dismiss" transitions the session state from done/error to idle (moves it to RECENT)

### US-006: Context menus for codebase headers
**As a** user,
**I want** right-click context menus on codebase headers,
**So that** I can perform codebase-level actions.

**Acceptance Criteria:**
- [ ] R-006.1: Right-clicking a codebase header opens a context menu with: "New session here", "Copy path", "Open in explorer"
- [ ] R-006.2: A divider separates utility actions from the destructive action "Remove from context" (danger styled)
- [ ] R-006.3: "Copy path" copies the codebase filesystem path to the clipboard
- [ ] R-006.4: "New session here" is a placeholder action for Layer 2 (logs intent, no-op for now)
- [ ] R-006.5: "Open in explorer" opens the codebase directory in the system file manager
- [ ] R-006.6: "Remove from context" disassociates the codebase from the current context (moves it to ungrouped)

### US-007: Kill the archive feature
**As a** developer,
**I want** the entire archive system removed (backend commands, IPC wrappers, store actions, types, and any remaining UI references),
**So that** we eliminate dead code — codebase grouping plus section collapse now handles list flooding.

**Acceptance Criteria:**
- [ ] R-007.1: All archive-related IPC wrappers are removed from `src/ipc/browser.ts`: `invokeArchiveSessions`, `invokeUnarchiveSessions`, `invokeGetArchivedSessions`
- [ ] R-007.2: All archive-related state and actions are removed from `useBrowserStore`: `archivedSessions`, `archivedSessionIds`, `showArchivedPerProject`, `expandedArchives`, `loadArchivedSessions`, `archiveSessions`, `unarchiveSessions`, `isSessionArchived`, `getArchivedSessionMetas`, `getArchivedEntries`, `getArchivedCount`, `isArchiveExpanded`, `toggleArchiveExpanded`, `toggleShowArchived`, `isShowingArchived`
- [ ] R-007.3: The `getActiveSessions` store method is updated to no longer filter out archived sessions (just returns all sessions for a project)
- [ ] R-007.4: Archive-related types are removed from `src/types/browser.ts`: `ArchivedSessionsFile`, `ArchiveEntry`
- [ ] R-007.5: Backend archive commands are removed from `src-tauri/src/commands/browser.rs`: `archive_sessions`, `unarchive_sessions`, `get_archived_sessions`
- [ ] R-007.6: Backend archive implementation files are removed from `crates/claudius-core/src/features/browser/` (archive-related modules)
- [ ] R-007.7: No TypeScript, Rust, or Vue compilation errors after archive removal

### US-008: Naming cleanup — group to context
**As a** developer,
**I want** the naming in files we touch to shift from "group" to "context" terminology,
**So that** the codebase gradually aligns with the new mental model.

**Acceptance Criteria:**
- [ ] R-008.1: In new files created by this spec, use "context" terminology: `ContextRecord` concept, `context_id` references, context-related variable names
- [ ] R-008.2: In existing files we modify, rename local variables and comments from "group" to "context" where the change is localized (no cascading renames of store properties or IPC commands)
- [ ] R-008.3: The content panel header displays the context name (from the rail selection), not "group name"
- [ ] R-008.4: UI-facing strings use "context" (e.g., "Remove from context" not "Remove from group") — backend property names (`group_id`, `GroupRecord`) are NOT renamed in this spec to avoid cascading changes
- [ ] R-008.5: New component file names and CSS class names use "context" and "codebase" terminology where appropriate

### US-009: Wire session status from provider store
**As a** user,
**I want** session status dots in the sidebar to reflect real execution state,
**So that** I can see which sessions are actually running, errored, or done.

**Acceptance Criteria:**
- [ ] R-009.1: The `useGroupStatus` composable is updated to resolve real session statuses from `useProviderStore.runningSessions` (running sessions) and any error/done state tracking
- [ ] R-009.2: Rail badge status indicators update reactively when sessions start, complete, or error out
- [ ] R-009.3: Content panel session rows display correct status dots based on live execution state
- [ ] R-009.4: Status changes propagate upward: session status -> codebase group status -> rail badge status (priority cascade: error > running > done > idle)

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| Session sectioning logic | Unit | Test ACTIVE/RECENT split: sessions with running/error/done go to ACTIVE, idle goes to RECENT |
| Codebase grouping (ACTIVE) | Unit | Test flat vs grouped logic: single active per codebase = flat with tag, multiple = grouped |
| Codebase grouping (RECENT) | Unit | Test sort-by-recency for codebase ordering and within-codebase session ordering |
| Status aggregation | Unit | Existing `computeAggregateStatus` tests, extended for codebase-level aggregation |
| Archive removal | Integration | Verify no compilation errors after archive code removal, store still functions |
| Context menu actions | Unit | Test dismiss action transitions done/error -> idle, stop calls cancel |
| Session row rendering | Unit | Test status dot visibility rules, lens tag visibility (default vs non-default), age formatting |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- New Session modal (Layer 2)
- Session search/filter (Layer 4)
- Multi-select sessions (Layer 4)
- Drag-drop reorder of sessions or codebases (Layer 4)
- Keyboard navigation within the content panel (Layer 4)
- Persisted expand/collapse state across app restarts
- Virtualized scrolling for large session lists
- Config dir picker / lens selection for new sessions (Layer 2)
- Inline rename of codebases
- "Open in explorer" implementation on non-Windows platforms (best-effort, Tauri's `shell.open` handles cross-platform)

## Dependencies

- **Layer 0.5 (complete):** Two-panel shell with rail and content panel placeholder (`SidebarContentPanel.vue`, `TheSidebar.vue`, `SidebarRail.vue`, `SidebarRailBadge.vue`)
- **`useBrowserStore`** — project/session data, group management, session selection
- **`useProviderStore`** — `runningSessions` map for live execution status, `cancel()` for stopping sessions
- **`useGroupStatus`** — aggregate status computation (to be updated for real status resolution)
- **`BaseContextMenu`** — reusable right-click context menu component
- **`src/ipc/browser.ts`** — session listing, project management IPC wrappers
- **CSS custom properties** from Ink-Pixel Dark theme: `--surface`, `--surface-hover`, `--elevated`, `--stroke`, `--text-default`, `--text-secondary`, `--text-muted`, `--accent`, `--status-running`, `--status-error`, `--status-done`, `--font-heading`, `--font-body`, `--font-mono`

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Sidebar V2 Roadmap | `docs/roadmaps/sidebar-v2/roadmap.md` | Layer definitions, content panel spec, status indicator system |
| Layer 0 Requirements | `docs/specs/20260313-sidebar-v2-layer0-groups/requirements.md` | Predecessor spec, naming conventions, store interaction patterns |
| Layer 0 Design | `docs/specs/20260313-sidebar-v2-layer0-groups/design.md` | Component hierarchy, CSS approach, accessibility baseline |
| Layer 1 Wireframe | `docs/playground/sidebar-v2-layer1.html` | Interactive prototype with ACTIVE/RECENT sections, codebase grouping, context menus, session rows |
| Project & Session UX | `docs/ux/project-session-ux.md` | Personas, user journeys, density targets, state indicators, context menu specs |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL session format, SessionMeta fields, config dir structure |
| ADR-010 Read-Only Data | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for Claude Code on-disk data |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA roles, focus management, keyboard navigation, color contrast |
| Coding Standards | `docs/standards.md` | Component naming, file placement, barrel exports, BEM CSS |
| Vue Context Menu Pattern | `docs/patterns/vue-context-menu.vue` | Reference pattern for right-click menus |

## Open Questions

- [ ] OQ-1: **Dismiss UX — click vs explicit action.** The wireframe shows clicking a done session both selects it AND dismisses it. Should dismiss require an explicit action (context menu only) to avoid accidental dismissal? Recommendation: click = select + dismiss (matches Discord's "mark as read" pattern). If the user just wants to peek, they can right-click > Resume.
- [ ] OQ-2: **Session status persistence.** Done/error state currently lives only in the provider store's in-memory map. When the app restarts, all sessions appear idle. Should we persist done/error state to `~/.claudius/` so sessions that completed while the app was open stay marked as done until dismissed? Recommendation: defer — idle-on-restart is acceptable for now. Users will see "new" sessions via recency sorting.
- [ ] OQ-3: **Codebase-level status in RECENT section.** Should codebase headers in the RECENT section show an aggregate status dot? Since RECENT only contains idle sessions, the status would always be idle. Recommendation: no status dot on RECENT codebase headers — it adds visual noise with zero information.
- [ ] OQ-4: **Archive data migration.** After killing the archive feature, should we delete the `~/.claudius/archived_sessions.json` file or leave it as an orphan? Recommendation: leave it — it does no harm and avoids a migration step. If a user downgrades, it still works.

## Review

_Not yet reviewed. Run `/spec-review sidebar-v2-layer1-content-panel` to analyze this document against the codebase._
