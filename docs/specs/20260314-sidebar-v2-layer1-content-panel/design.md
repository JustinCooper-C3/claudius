# Design: Sidebar V2 Layer 1 — Content Panel

## Technical Overview

Replace the placeholder `SidebarContentPanel.vue` with a fully populated content panel rendering sessions organized into ACTIVE and RECENT sections. This is the second layer of the sidebar V2 rebuild — Layer 0.5 delivered the two-panel shell (rail + content panel placeholder), and this spec fills the content panel with session rows, codebase grouping, context menus, status wiring, and archive removal.

The work spans four layers: (1) new Vue components for section headers, codebase groups, and session rows; (2) a new `useContentPanel` composable encapsulating section computation, codebase grouping, and status resolution; (3) store + IPC + type cleanup to kill the archive feature; (4) Rust backend archive removal. The terminology shift (group -> context, project -> codebase) applies only to files we touch — no cascading renames of backend property names.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| `20260313-sidebar-v2-layer0-groups` | Complete (10/10) | Provides the two-panel shell, `TheSidebar.vue`, `SidebarRail.vue`, `SidebarRailBadge.vue`, `useBrowserStore` group management, `useGroupStatus` composable |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Sidebar V2 Roadmap | `docs/roadmaps/sidebar-v2/roadmap.md` | Layer definitions, status indicator system, content panel architecture |
| Layer 0 Design | `docs/specs/20260313-sidebar-v2-layer0-groups/design.md` | Component hierarchy, CSS approach, store interaction patterns, accessibility baseline |
| Layer 0 Tasks | `docs/specs/20260313-sidebar-v2-layer0-groups/tasks.md` | Completion status confirming prerequisite readiness |
| Layer 1 Wireframe | `docs/playground/sidebar-v2-layer1.html` | Interactive prototype: ACTIVE/RECENT sections, flat vs grouped logic, session rows, context menus, status dots |
| Project & Session UX | `docs/ux/project-session-ux.md` | Personas, user journeys, density targets (40px session, 32px project), state indicators, context menu specs |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL session format, SessionMeta fields, config dir structure |
| ADR-010 Read-Only Data | `docs/adr/010-claude-code-data-integration.md` | Read-only contract — archive removal doesn't touch JSONL files |
| ADR-012 Persistent Process | `docs/adr/012-persistent-process-architecture.md` | Execution tracking, `runningSessions` map in provider store |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA roles (`listbox`, `option`, `aria-selected`), focus management, status announcements via `aria-live` |
| Coding Standards | `docs/standards.md` | Component naming (no prefix for feature components), script setup mandate, BEM CSS, composable conventions |
| Vue Context Menu Pattern | `docs/patterns/vue-context-menu.vue` | Reference for `BaseContextMenu` integration (props: `open`, `x`, `y`, `items`; emits: `close`, `select`) |
| Vue Composable Pattern | `docs/patterns/vue-composable.ts` | Return named object, `use{Name}` prefix, `onUnmounted` cleanup |

## Technical Approach

### Section 1: Component Hierarchy

The content panel replaces the current placeholder with a tree of focused components:

```
SidebarContentPanel (rewrite)
  +-- ContentSectionHeader    (ACTIVE / RECENT section label + count)
  +-- ContentCodebaseGroup    (collapsible codebase header + nested sessions)
  |     +-- ContentSessionRow (single session row)
  +-- ContentSessionRow       (flat session in ACTIVE, no codebase header)
```

All components live in `src/components/sidebar/`. The content panel itself is already imported by `TheSidebar.vue` — no `App.vue` changes needed.

**SidebarContentPanel.vue** (rewrite) is responsible for:
- Receiving `groupId`, `groupName`, `projectCount` props from `TheSidebar.vue` (existing contract)
- Instantiating `useContentPanel(groupId)` to get computed ACTIVE/RECENT sections
- Rendering the content header (context name + codebase count)
- Conditionally rendering the ACTIVE section (hidden when empty)
- Always rendering the RECENT section (if sessions exist)
- Rendering empty state when both sections are empty
- Hosting context menus for session rows and codebase headers

**ContentSectionHeader.vue** renders a section label:
- Props: `label: string` (e.g., "ACTIVE", "RECENT"), `count?: number`
- Uppercase pixel font heading, count badge for ACTIVE
- Pure presentation, no logic

**ContentCodebaseGroup.vue** renders a collapsible codebase group:
- Props: `codebaseName: string`, `sessions: SessionRowData[]`, `expanded: boolean`, `sessionCount: number`
- Emits: `toggle`, `session-click`, `session-contextmenu`, `header-contextmenu`
- Chevron + codebase name + session count
- Default slot or iteration of `ContentSessionRow` for child sessions
- Right-click handler on header for codebase context menu

**ContentSessionRow.vue** renders a single session row:
- Props: `session: SessionRowData`, `isSelected: boolean`, `isFlat: boolean`, `showCodebaseTag: boolean`
- Emits: `click`, `contextmenu`
- Status dot (running/error/done/idle), title, optional codebase tag prefix (flat active), lens tag (non-default config), age
- Selected state: accent left border + elevated background
- Click handler: select + dismiss (if done)

### Section 2: useContentPanel Composable

A new composable `src/composables/useContentPanel.ts` encapsulates all content panel computation:

```ts
function useContentPanel(groupId: Ref<string>) {
  // Returns:
  // - activeSections: ComputedRef<ActiveSection[]>  (grouped or flat)
  // - recentSections: ComputedRef<RecentSection[]>  (always grouped)
  // - activeCount: ComputedRef<number>
  // - hasAnySessions: ComputedRef<boolean>
  // - expandedCodebases: Ref<Set<string>>
  // - toggleCodebase(codebaseId: string): void
  // - dismissSession(session: SessionMeta): void
  // - getSessionStatus(sessionId: string): SessionStatus
}
```

**Data flow:**
1. From `groupId`, resolve project IDs via `store.sortedProjects.filter(p => p.group_id === groupId)`
2. For each project, get sessions from `store.sessions.get(project.id)`
3. For each session, resolve status from `useProviderStore().runningSessions` (running), or use `idle` as default
4. Split sessions into ACTIVE (running/error/done) and RECENT (idle)
5. Group ACTIVE sessions by codebase (project): single = flat with tag, multiple = grouped
6. Group RECENT sessions by codebase, sorted by recency of most recent session per codebase
7. Sort active sessions within groups by priority: error > running > done

**Status resolution** — the composable reads `useProviderStore().runningSessions` (a `Map<sessionUUID, executionId>`). If a session's UUID is in that map, its status is `running`. Done/error state is currently not persisted (OQ-2 decision: idle-on-restart is fine), so all non-running sessions are `idle` for now. The composable exposes `getSessionStatus()` which the `useGroupStatus` composable can also call for badge aggregation.

**Session lazy loading** — when a context is selected in the rail, `SidebarContentPanel` triggers `store.loadSessions(projectId)` for each project in the context. Sessions are already cached in the store's `sessions` map; re-selection of the same context doesn't re-fetch.

**Dismiss action** — clicking a done session calls `dismissSession()` which transitions it from ACTIVE to RECENT by clearing its done state. Since done state is in-memory only, this is simply removing the session from whatever tracking makes it "done". For now, this means the session naturally appears idle.

### Section 3: Session Row Data Model

A lightweight view model avoids passing raw `SessionMeta` + status + config info through every component:

```ts
interface SessionRowData {
  id: string
  sessionMeta: SessionMeta
  status: SessionStatus
  title: string           // last_prompt or slug fallback
  codebaseName: string    // project display_name
  codebaseId: string      // project id
  codebasePath: string    // project path (for context menu copy/open)
  lensLabel: string | null // config dir label, null if default
  age: string             // relative time string ("20m", "3h", "1d")
  isDefault: boolean      // whether config dir is default
}
```

The composable maps `SessionMeta` -> `SessionRowData` for each session, computing `age` via a `formatRelativeAge()` utility and resolving `lensLabel` from the session's `config_dir` path against the project's `config_dirs` array.

### Section 4: Relative Age Formatting

A new utility `src/utils/formatRelativeAge.ts` formats ISO timestamps into compact relative strings:

```
< 60s: "now"
< 60m: "{n}m"
< 24h: "{n}h"
< 7d:  "{n}d"
< 30d: "{n}w"
>= 30d: "{n}mo"
```

Pure function, no dependencies. Easy to unit test.

### Section 5: useGroupStatus Update (Status Wiring)

The existing `useGroupStatus` composable currently returns idle for everything (graceful degradation). This spec wires it to resolve real statuses:

1. Resolve `groupId` -> project IDs via `store.sortedProjects`
2. For each project, get session IDs from `store.sessions`
3. For each session, check `providerStore.runningSessions` for running state
4. Call `computeAggregateStatus()` (already tested) with the collected states
5. Return the aggregated `GroupStatus`

This enables rail badge status indicators to reflect real execution state (R-009.2).

### Section 6: Context Menus

Two context menus, both using the existing `BaseContextMenu` component:

**Session context menu** (R-005.1–R-005.7):
```ts
const sessionMenuItems = computed<ContextMenuItem[]>(() => {
  const items: ContextMenuItem[] = [
    { label: 'Resume', action: 'resume' },
    { label: 'Fork', action: 'fork' },
  ]
  if (session.status === 'running') {
    items.push({ separator: true })
    items.push({ label: 'Stop session', action: 'stop' })
  }
  if (session.status === 'done' || session.status === 'error') {
    items.push({ separator: true })
    items.push({ label: 'Dismiss', action: 'dismiss' })
  }
  return items
})
```

**Codebase header context menu** (R-006.1–R-006.6):
```ts
const codebaseMenuItems: ContextMenuItem[] = [
  { label: 'New session here', action: 'new-session' },
  { separator: true },
  { label: 'Copy path', action: 'copy-path' },
  { label: 'Open in explorer', action: 'open-explorer' },
  { separator: true },
  { label: 'Remove from context', action: 'remove-from-context' },
]
```

**Danger styling note:** The existing `ContextMenuItem` type doesn't have a `danger` field. Rather than modifying the base component in this spec, danger items ("Stop session", "Remove from context") will use a CSS class override on the menu container or we add an optional `className` property to `ContextMenuItem`. Decision: add `className?: string` to `ContextMenuItem` in `src/types/ui.ts` — minimal, non-breaking, enables `.context-menu__item--danger` styling.

**Action handlers in SidebarContentPanel:**
- `resume`: calls `store.selectSession(meta)` to show preview
- `fork`: calls `store.selectSession(meta)` then `store.setForkMode(true)`
- `stop`: calls `providerStore.cancelExecution()` for the session's execution ID
- `dismiss`: calls composable's `dismissSession()`
- `new-session`: logs intent, no-op placeholder (Layer 2)
- `copy-path`: `navigator.clipboard.writeText(codebasePath)`
- `open-explorer`: calls `revealItemInDir(codebasePath)` from `@tauri-apps/plugin-opener` (already installed)
- `remove-from-context`: calls `store.updateGroup(projectId, null)` to ungroup the codebase

### Section 7: Archive Removal

The archive feature is removed across all layers:

**Frontend IPC (`src/ipc/browser.ts`):**
- Remove: `invokeArchiveSessions`, `invokeUnarchiveSessions`, `invokeGetArchivedSessions`
- Remove: `ArchiveEntry` from the import list

**Frontend types (`src/types/browser.ts`):**
- Remove: `ArchivedSessionsFile`, `ArchiveEntry`

**Browser store (`src/stores/useBrowserStore.ts`):**
- Remove state: `showArchivedPerProject`, `expandedArchives`, `archivedSessions`, `archivedSessionIds`
- Remove actions: `loadArchivedSessions`, `archiveSessions`, `unarchiveSessions`, `isSessionArchived`, `getArchivedSessionMetas`, `getArchivedEntries`, `getArchivedCount`, `toggleShowArchived`, `isShowingArchived`, `isArchiveExpanded`, `toggleArchiveExpanded`
- Update `getActiveSessions`: remove the `archivedSessionIds` filter — just return all sessions sorted by preference
- Remove archive imports from the import block
- Remove archive entries from the return statement

**Rust commands (`src-tauri/src/commands/browser.rs`):**
- Remove: `archive_sessions`, `unarchive_sessions`, `get_archived_sessions`

**Rust lib (`src-tauri/src/lib.rs`):**
- Remove: the three archive commands from `tauri::generate_handler!`
- Remove: `archive_store` managed state creation (`Arc<dyn ArchiveStore>`)
- Remove: `JsonArchiveStore` and `ArchiveStore` imports

**Rust core traits (`crates/claudius-core/src/core/browser/traits.rs`):**
- Remove: `ArchiveStore` trait definition
- Remove: re-export from `core/browser/mod.rs`

**Rust core types (`crates/claudius-core/src/core/browser/types.rs`):**
- Remove: `ArchivedSessionsFile`, `ArchiveEntry` structs
- Remove: `default_archive_version()` function
- Remove: related tests

**Rust features (`crates/claudius-core/src/features/browser/`):**
- Delete: `archive.rs` (entire file)
- Remove: `pub use archive::JsonArchiveStore;` from `mod.rs`
- Remove: `mod archive;` from `mod.rs`

**No migration:** The `~/.claudius/archived_sessions.json` file is left as an orphan (OQ-4 resolution). No code reads or writes it after removal.

### Section 8: Naming Cleanup (group -> context)

Gradual rename in files we touch only — no cascading changes:

| Where | Old Term | New Term | Scope |
|-------|----------|----------|-------|
| New components | - | `context`, `codebase`, `lens` | All new file names and CSS classes |
| `SidebarContentPanel.vue` | `groupId`, `groupName` | `contextId`, `contextName` | Props (internal rename, `TheSidebar.vue` passes same values) |
| `useContentPanel.ts` | `project` (internal) | `codebase` (variable names) | Local variables and comments |
| `useGroupStatus.ts` | `GroupStatus` (export) | Keep `GroupStatus` | NOT renamed — too many consumers. Comment updated. |
| UI strings | "group" | "context" | "Remove from context", section headers, empty states |
| Backend property names | `group_id`, `GroupRecord` | Keep as-is | NOT renamed — avoids cascading Rust/IPC changes |

`TheSidebar.vue` passes `groupId` and `groupName` as props. Inside `SidebarContentPanel`, these are aliased to `contextId` and `contextName` in the composable call. The prop names on `SidebarContentPanel` are renamed to `contextId`/`contextName` and `TheSidebar.vue`'s template is updated to match.

### Section 9: CSS Approach

All styles are `<style scoped>` per component. BEM naming scoped to each component's root class.

**Design tokens used (all pre-existing):**

| Token | Usage |
|-------|-------|
| `--surface` | Content panel background |
| `--surface-hover` | Hover states on session rows, codebase headers |
| `--elevated` | Selected session row background |
| `--stroke` | Borders, separators |
| `--text-default` | Session title, codebase name |
| `--text-secondary` | Codebase tag on flat active sessions, section headers |
| `--text-muted` | Age text, section count, empty state, chevron |
| `--accent` | Selected row left border, lens tag color, lens tag background tint |
| `--status-running` | Running status dot (amber with pulse animation). **NOTE:** Must be added to `applyTheme()` in `src/core/theme/apply-theme.ts` and to the `Theme` type — currently undefined, dots would be invisible. Map to `semantics.warning` (running), `semantics.danger` (error), `semantics.success` (done). |
| `--status-error` | Error status dot (red, static). See note above. |
| `--status-done` | Done status dot (green, static). See note above. |
| `--font-heading` | Section headers (ACTIVE, RECENT) |
| `--font-body` | Session title, codebase name |
| `--font-mono` | Lens tag, codebase tag, session count, age |
| `--danger` | Danger-styled context menu items |
| `--danger-bg` | Danger hover background |
| `--transition-fast` | Chevron rotation, hover transitions |

**Component class naming:**

| Component | Root class | Key children |
|-----------|-----------|-------------|
| SidebarContentPanel | `.content-panel` | `.content-panel__header`, `.content-panel__title`, `.content-panel__count`, `.content-panel__body`, `.content-panel__empty` |
| ContentSectionHeader | `.content-section` | `.content-section__label`, `.content-section__count` |
| ContentCodebaseGroup | `.content-codebase` | `.content-codebase__header`, `.content-codebase__chevron`, `.content-codebase__name`, `.content-codebase__count`, `.content-codebase__sessions` |
| ContentSessionRow | `.content-session` | `.content-session__status`, `.content-session__info`, `.content-session__title`, `.content-session__codebase-tag`, `.content-session__attrs`, `.content-session__lens`, `.content-session__age` |

**Key dimensions (from wireframe):**

| Element | Height | Padding |
|---------|--------|---------|
| Content header | 40px | `10px 12px` |
| Section header | auto | `10px 12px 4px` |
| Codebase header | auto | `5px 12px` |
| Session row (nested) | auto | `5px 12px 5px 30px` |
| Session row (flat) | auto | `5px 12px` |

### Section 10: Open in Explorer

The "Open in explorer" codebase context menu action needs to open a filesystem path in the native file manager.

**Approach:** Use the already-installed `tauri-plugin-opener` (v2.5.3, already in `src-tauri/Cargo.toml` and registered in `lib.rs`). The frontend can call its JS API `@tauri-apps/plugin-opener` directly — no custom Rust command needed. No `invokeOpenPath` IPC wrapper required.

```ts
import { revealItemInDir } from '@tauri-apps/plugin-opener'
// or: import { openPath } from '@tauri-apps/plugin-opener'
await revealItemInDir(codebasePath)
```

**Fallback:** If the call fails, log the error silently — it's a convenience feature, not critical path.

### Section 11: Accessibility

Building on the Layer 0 accessibility baseline:

- Content panel body: `role="listbox"` for the session list area
- Session rows: `role="option"`, `aria-selected` reflecting selection state
- Codebase headers: `role="button"`, `tabindex="0"`, `aria-expanded` for collapse state
- Section headers: `role="heading"`, `aria-level="3"`
- Status dots: `aria-hidden="true"` (decorative — status conveyed via `aria-live` region)
- Status changes: `aria-live="polite"` region in the content panel announces session state transitions (e.g., "Session completed: fix sidebar layout")
- Empty state: `role="status"` for "No sessions yet" message
- Context menus: handled by `BaseContextMenu` which already implements `role="menu"`, keyboard nav, and focus management

Full keyboard navigation of the content panel is deferred to Layer 4.

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `src/components/sidebar/SidebarContentPanel.vue` | Rewrite | Full content panel: ACTIVE/RECENT sections, session rows, context menus, empty state |
| `src/components/sidebar/ContentSectionHeader.vue` | Create | Section label component (ACTIVE/RECENT header with optional count) |
| `src/components/sidebar/ContentCodebaseGroup.vue` | Create | Collapsible codebase group header + nested session rows |
| `src/components/sidebar/ContentSessionRow.vue` | Create | Session row: status dot, title, lens tag, age, selection state |
| `src/components/sidebar/index.ts` | Modify | Add new component exports (internal — not in public barrel, same as Layer 0 pattern) |
| `src/composables/useContentPanel.ts` | Create | Content panel logic: section computation, codebase grouping, status resolution, dismiss |
| `src/composables/useContentPanel.spec.ts` | Create | Unit tests for section splitting, grouping logic, status resolution, dismiss |
| `src/composables/index.ts` | Modify | Add `useContentPanel` export |
| `src/composables/useGroupStatus.ts` | Modify | Wire real status resolution from `useProviderStore.runningSessions` instead of returning idle |
| `src/composables/useGroupStatus.spec.ts` | Modify | Add tests for real status wiring (mock provider store) |
| `src/utils/formatRelativeAge.ts` | Create | Pure utility: ISO timestamp -> compact relative string ("20m", "3h", "1d") |
| `src/utils/formatRelativeAge.spec.ts` | Create | Unit tests for age formatting edge cases |
| `src/types/ui.ts` | Modify | Add `className?: string` to `ContextMenuItem` for danger styling |
| `src/types/browser.ts` | Modify | Remove `ArchivedSessionsFile`, `ArchiveEntry` types |
| `src/stores/useBrowserStore.ts` | Modify | Remove all archive state/actions/imports, update `getActiveSessions` to drop archive filter |
| `src/ipc/browser.ts` | Modify | Remove archive IPC wrappers (no new wrapper needed — opener plugin has its own JS API) |
| `src/components/sidebar/TheSidebar.vue` | Modify | Rename props passed to `SidebarContentPanel` (`groupId` -> `contextId`, etc.) |
| `src/components/base/BaseContextMenu.vue` | Modify | Support optional `className` on items for danger styling |
| `src/test/factories.ts` | Modify | Add `makeSessionRowData()` factory |
| `src/stores/useBrowserStore.spec.ts` | Modify | Remove archive IPC mocks that will fail after archive removal |
| `src/composables/useGroupStatus.spec.ts` | Modify | Remove archive IPC mocks that will fail after archive removal |
| `src-tauri/src/commands/browser.rs` | Modify | Remove 3 archive commands (no new command — using opener plugin) |
| `src-tauri/src/lib.rs` | Modify | Remove archive command registrations + managed state |
| `crates/claudius-core/src/core/browser/traits.rs` | Modify | Remove `ArchiveStore` trait |
| `crates/claudius-core/src/core/browser/types.rs` | Modify | Remove `ArchivedSessionsFile`, `ArchiveEntry`, related tests |
| `crates/claudius-core/src/core/browser/mod.rs` | Modify | Remove `ArchiveStore` re-export |
| `crates/claudius-core/src/features/browser/archive.rs` | Delete | Entire JSON archive store implementation |
| `crates/claudius-core/src/features/browser/mod.rs` | Modify | Remove `mod archive` + `pub use archive::JsonArchiveStore` |

## Data Model Changes

None. No database schema changes. The archive removal deletes the `ArchivedSessionsFile` / `ArchiveEntry` types but these were file-based (JSON), not database. The orphaned `~/.claudius/archived_sessions.json` file is left on disk — no migration.

## API Changes

**Removed Tauri commands:**
- `archive_sessions` — no replacement
- `unarchive_sessions` — no replacement
- `get_archived_sessions` — no replacement

**No new Tauri commands.** "Open in explorer" uses the already-installed `tauri-plugin-opener` via its JS API (`@tauri-apps/plugin-opener`).

**Removed IPC wrappers:**
- `invokeArchiveSessions`
- `invokeUnarchiveSessions`
- `invokeGetArchivedSessions`

## Test Strategy

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `src/composables/useContentPanel.ts` | `src/composables/useContentPanel.spec.ts` | ACTIVE/RECENT split by session status; flat vs grouped logic (1 active per codebase = flat, multiple = grouped); codebase sort by recency in RECENT; active sort by priority (error > running > done); dismiss transitions done -> idle; status resolution from provider store |
| `src/composables/useGroupStatus.ts` | `src/composables/useGroupStatus.spec.ts` | Real status resolution: group -> projects -> sessions -> runningSessions lookup; aggregation with `computeAggregateStatus`; idle fallback when no running sessions |
| `src/utils/formatRelativeAge.ts` | `src/utils/formatRelativeAge.spec.ts` | "now" for < 60s, "{n}m" for minutes, "{n}h" for hours, "{n}d" for days, "{n}w" for weeks, "{n}mo" for months; edge cases (null input, future dates, exact boundaries) |
| `src/stores/useBrowserStore.ts` | (existing tests) | Verify `getActiveSessions` returns all sessions without archive filtering after removal; verify archive state/actions are gone (compilation check) |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `makeSessionRowData()` | `src/test/factories.ts` | Factory for `SessionRowData` view model with sensible defaults (idle status, default config, recent timestamp) |

### What NOT to Test

- `ContentSectionHeader.vue` — pure presentation, no logic
- `ContentCodebaseGroup.vue` — template-level iteration, tested via composable unit tests
- `ContentSessionRow.vue` — template-level rendering, tested via composable logic
- Direct Tauri IPC calls (mocked at the IPC layer)
- `open_path` Rust command (manual + E2E only — platform-dependent)
- Archive removal correctness (verified by compilation — if it compiles, the dead code is gone)

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Session data flow | `useContentPanel` composable computes `SessionRowData[]` from store | Components access store directly | Composable centralizes the ACTIVE/RECENT split, grouping logic, and status resolution. Components stay dumb renderers. Testable without mounting Vue components. |
| 2 | Status resolution | Read `useProviderStore.runningSessions` for running; everything else is idle | Add done/error tracking to browser store | Done/error persistence deferred (OQ-2). Provider store already tracks running sessions. Adding more state tracking is premature when idle-on-restart is acceptable. |
| 3 | Danger styling | Add `className?: string` to `ContextMenuItem` | Add `danger?: boolean` field; use separate component | `className` is more flexible, allows any custom styling, non-breaking addition. A boolean would be more specific but less extensible. |
| 4 | Archive removal scope | Full removal: frontend + backend + types + traits | Soft-deprecate (leave code, remove UI) | Requirements say kill it. Dead code is a maintenance burden. Clean removal is straightforward since we're touching all the files anyway. |
| 5 | Flat vs grouped in ACTIVE | Single active session per codebase = flat with tag; multiple = grouped | Always grouped; always flat | Matches wireframe behavior. Flat keeps ACTIVE compact for the common case (1 active per codebase). Grouped kicks in when you're running parallel sessions in the same codebase. |
| 6 | Open in explorer | Use already-installed `tauri-plugin-opener` JS API | New custom Rust command; `window.open()` | Plugin is already in `Cargo.toml` and registered in `lib.rs`. No new Rust code needed. |
| 7 | Prop rename (group -> context) | Rename `SidebarContentPanel` props; update `TheSidebar.vue` caller | Leave prop names as-is | The content panel is being rewritten anyway. Renaming props now aligns the API with the new terminology. `TheSidebar.vue` is a 1-line template change. |
| 8 | RECENT default collapse | Codebase headers in RECENT collapsed by default | Expanded by default | R-004.4 specifies collapsed default. Reduces visual noise in the RECENT section — users expand only the codebases they care about. |
| 9 | Expand/collapse state | In-memory `Set<string>` in composable, not persisted | Persist to `~/.claudius/preferences.json` | R-004.6 specifies within-session only. Persistence is out of scope. Simple `ref<Set<string>>` resets on app restart. |
| 10 | Session loading trigger | Load sessions for all projects in context when context is selected in rail | Load sessions per-codebase on expand | R-001.6 specifies loading when context is selected. Pre-loading all sessions for the context means ACTIVE/RECENT sections are immediately accurate. Per-codebase loading would miss active sessions in collapsed codebases. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Archive removal causes compilation errors in untouched files | High | Low | Grep for all `archive`, `ArchiveStore`, `JsonArchiveStore`, `ArchiveEntry`, `ArchivedSessionsFile` references across the entire codebase before declaring removal complete. Run `cargo test -p claudius-core` and `npx vue-tsc --noEmit`. |
| `tauri-plugin-opener` JS API mismatch | Low | Low | Verify the exact import path and function name from `@tauri-apps/plugin-opener` docs. The plugin is already installed and registered. |
| `runningSessions` map is stale (provider store not refreshed) | Med | Med | `loadRunningSessions()` is already called on app startup. Add a refresh on context switch in `SidebarContentPanel` to ensure the map is current. |
| Session count mismatch between ACTIVE badge and section content | Low | Low | Both the rail badge (via `useGroupStatus`) and the ACTIVE section (via `useContentPanel`) resolve status from the same `runningSessions` source. Reactivity ensures they stay in sync. |
| Rename cascade breaks imports | Med | Low | Only rename in files we create or rewrite. Existing consumers of `GroupStatus`, `useGroupStatus`, `useBrowserStore` are untouched. The prop rename on `SidebarContentPanel` only affects `TheSidebar.vue` (one file). |

## Review

_Not yet reviewed. Run `/spec-review sidebar-v2-layer1-content-panel` to analyze this document against the codebase._
