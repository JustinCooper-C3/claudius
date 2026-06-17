# Tasks: Sidebar V2 Layer 0 — Group Management

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Create sidebar directory and TheSidebar shell component
- **Status:** [x]
- **Files:** `src/components/sidebar/TheSidebar.vue`
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-007.7
- **Effort:** M
- **Details:** Create `src/components/sidebar/` directory. Implement `TheSidebar.vue` as the new sidebar shell with:
  - Props: `isVisible: boolean` (same contract as old sidebar)
  - Sidebar container with `--color-bg-secondary` background and `--color-border` right border
  - Header row (48px height): "Projects" title, "+ Group" button, loading spinner (`aria-live="polite"`) bound to `store.isLoadingProjects`
  - Scrollable body area hosting a `<slot>` (will become `SidebarGroupList` in T-003)
  - Footer: hidden project count toggle placeholder using `store.hiddenCount` and `store.toggleShowHidden()`
  - Resize handle wired to `useSidebarResize` composable (min 200px, max 500px, default 280px)
  - `isCreatingGroup` ref toggled by "+ Group" button, emitted down to group list (or provided via prop)
  - CSS: scoped styles using BEM `.sidebar`, `.sidebar__header`, `.sidebar__body`, `.sidebar__footer`, `.sidebar__resize-handle` per design Section 7
  - Ref: `docs/ux/project-session-ux.md` Section 7 for density targets, `src/composables/useSidebarResize.ts` for resize API
- **Done when:** Component renders the sidebar frame with header, scrollable body placeholder, footer, and working resize handle. Loading spinner toggles with store state. No child content yet.
- **Depends on:** None

### T-002: Create SidebarGroupHeader component
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarGroupHeader.vue`
- **Requirements:** R-001.2, R-001.3, R-001.4, R-001.5, R-004.1, R-004.2, R-004.3, R-004.4, R-004.5, R-005.1, R-005.2, R-005.3, R-005.4
- **Effort:** L
- **Details:** Create the leaf component that renders a single group header row. This is the most feature-dense component in the spec.
  - Props: `group: GroupRecord | null` (null = ungrouped pseudo-group), `projectCount: number`, `isDropTarget: boolean`, `dropPosition: 'before' | 'after' | null`
  - Default slot for future Layer 1 project list content
  - **Display (R-001.2, R-001.3, R-001.4):** 28px row height. Chevron (10px, `aria-hidden="true"`, rotates 90deg via `--transition-fast`), uppercase name (`--font-size-xs`, `--color-text-secondary`, weight 600, letter-spacing 0.04em), count badge (`--font-size-xs`, `--color-text-muted`, `--color-bg-tertiary` background, 0 6px padding, 10px border-radius)
  - **Click (R-001.5):** Toggle collapsed via `store.toggleGroupCollapsed(group.id)`. ARIA: `role="treeitem"`, `tabindex="0"`, `aria-expanded`
  - **Double-click rename (R-004.1–R-004.5):** Local `isRenaming` ref. Double-click on name span sets `isRenaming = true`, swaps to `BaseInlineEdit` with `value=group.name`, `active=isRenaming`. On `@confirm`: call `store.renameGroup(group.id, newValue)` if non-empty and changed. On `@cancel`: revert. Ungrouped (null group): no double-click handler.
  - **Context menu delete (R-005.1–R-005.4):** `@contextmenu.prevent` handler sets `contextMenu.open = true` with event coords. Renders `BaseContextMenu` with `[{ label: 'Delete group', action: 'delete-group' }]`. On `@select('delete-group')`: call `store.deleteGroup(group.id)`. Ungrouped: no context menu handler.
  - **Drag source:** `draggable="true"` attribute (false for ungrouped). Emits `dragstart`, `dragend` events for parent to handle. Drop indicator CSS classes: `.sidebar-group-header--drop-before` (border-top 2px `--color-accent-blue`), `.sidebar-group-header--drop-after` (border-bottom)
  - **Hover:** `background: var(--color-bg-tertiary)`
  - Ref: `src/components/base/BaseInlineEdit.vue` for inline edit API, `src/components/base/BaseContextMenu.vue` for context menu API, `docs/patterns/vue-context-menu.vue` for pattern
- **Done when:** Component renders group header with chevron, name, count. Click toggles collapsed. Double-click activates inline rename. Right-click opens context menu with delete. Draggable attribute set. Drop indicator CSS classes applied when props indicate drop target. Ungrouped variant disables rename, delete, drag.
- **Depends on:** None

## Core Implementation

### T-003: Create SidebarGroupList component
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarGroupList.vue`
- **Requirements:** R-001.1, R-001.6, R-001.7, R-003.1, R-003.2, R-003.3, R-003.4, R-003.5
- **Effort:** M
- **Details:** Create the list component that renders sorted groups and manages new-group creation.
  - Reads `store.sortedGroups` and `store.sortedProjects` directly
  - Container: `role="tree"`
  - Computes `projectCountMap: Map<string | null, number>` from `store.sortedProjects` (count per `group_id`, null key for ungrouped)
  - Iterates `store.sortedGroups` to render `SidebarGroupHeader` for each group, passing `projectCount` from the map
  - **Ungrouped (R-001.6, R-001.7):** Renders an "Ungrouped" `SidebarGroupHeader` with `group=null` after all named groups. Only visible when `store.sortedGroups.length > 0`. Hidden when zero named groups exist.
  - **New group input (R-003.1–R-003.5):** Accepts `isCreatingGroup` prop (boolean) from parent. When true, renders a plain `<input>` at the top of the list with `aria-label="New group name"`. Auto-focuses on mount via `nextTick` + `focus()`. Enter with non-empty value: calls `store.createGroup(name)`, emits `@created` to parent (parent hides input), auto-expands the new group. Escape or blur-with-empty: emits `@cancel-create` (parent hides input).
  - Drag state refs: `dragSourceId`, `dropTargetId`, `dropPosition` — used in T-006 (initially null/unused)
- **Done when:** Component renders sorted group headers with correct project counts. Ungrouped section appears/hides per rules. New group input shows, focuses, creates group on Enter, cancels on Escape/blur.
- **Depends on:** T-001, T-002

### T-004: Wire App.vue to new sidebar
- **Status:** [x]
- **Files:** `src/App.vue`
- **Requirements:** R-007.5
- **Effort:** S
- **Details:** Swap the import in `App.vue` from old to new sidebar:
  - Change `import TheSidebar from '@/components/layout/TheSidebar.vue'` to `import TheSidebar from '@/components/sidebar/TheSidebar.vue'`
  - Template usage stays identical: `<TheSidebar :is-visible="isSidebarVisible" />`
  - Verify no other imports reference the old `TheSidebar` path
  - The app should now render the new sidebar shell with group headers
- **Done when:** App compiles and renders with the new sidebar. Group headers display from store data. Old sidebar is no longer imported.
- **Depends on:** T-001, T-003

### T-005: Delete old sidebar components and composables
- **Status:** [x]
- **Files:** `src/components/layout/TheSidebar.vue`, `src/components/ProjectGroup.vue`, `src/components/ProjectItem.vue`, `src/components/SessionItem.vue`, `src/components/SidebarSearch.vue`, `src/components/SidebarFooter.vue`, `src/components/ArchiveSection.vue`, `src/components/ArchiveDropZone.vue`, `src/components/FloatingActionBar.vue`, `src/components/NewGroupInput.vue`, `src/components/SessionSortDropdown.vue`, `src/components/ConfigPicker.vue`, `src/composables/useSidebarActions.ts`, `src/composables/useSidebarKeyboardNav.ts`
- **Requirements:** R-002.6, R-007.1, R-007.2, R-007.3, R-007.4, R-007.6, R-007.7
- **Effort:** M
- **Details:** Delete all old sidebar files now that nothing imports them:
  - Delete 12 component files listed in design Section 9
  - Delete 2 composables: `useSidebarActions.ts`, `useSidebarKeyboardNav.ts`
  - **Do NOT delete:** `useSidebarResize.ts`, `useMultiSelect.ts`, `useSidebarSearch.ts`, `useDragDrop.ts` (kept per design)
  - Grep the codebase for any remaining imports of deleted files — fix or remove
  - Verify: `npx vue-tsc --noEmit` passes with no errors (R-007.6)
  - Verify: `useSidebarResize` is still imported by the new `TheSidebar.vue` (R-007.7)
  - Ref: `docs/roadmaps/sidebar-v2/platform-inventory.md` for full keep/kill list
- **Done when:** All 14 files deleted. No TypeScript or Vue compilation errors. `useSidebarResize` still works in new sidebar.
- **Depends on:** T-004

## Integration

### T-006: Add reorder_groups backend command
- **Status:** [x]
- **Files:** `src-tauri/src/commands/browser.rs`, `src-tauri/src/lib.rs`
- **Requirements:** R-006.3
- **Effort:** M
- **Details:** Add the `reorder_groups` Rust command following the existing pattern in `browser.rs`:
  - Function signature: `pub async fn reorder_groups(group_ids: Vec<String>, registry: State<'_, Arc<dyn ProjectRegistry>>) -> Result<(), CommandError>`
  - Decorate with `#[instrument]`, `#[tauri::command]`, `#[specta::specta]`
  - Load registry, iterate `group_ids` with enumerate, set `sort_order = i as i32` for each group ID found in `state.groups`
  - Error if any group ID is not found (use `BrowserError::GroupNotFound`)
  - Save registry
  - Register the command in `src-tauri/src/lib.rs` invoke_handler list (add `commands::browser::reorder_groups` to the `tauri::generate_handler!` macro)
  - Ref: existing `update_project_order` command in `src-tauri/src/commands/browser.rs` for pattern
- **Done when:** `reorder_groups` command compiles, is registered in Tauri handler list. Follows same error handling and tracing patterns as sibling commands.
- **Depends on:** None

### T-007: Add invokeReorderGroups IPC wrapper and store action
- **Status:** [x]
- **Files:** `src/ipc/browser.ts`, `src/stores/useBrowserStore.ts`
- **Requirements:** R-006.3
- **Effort:** S
- **Details:** Wire the frontend to the new backend command:
  - **IPC:** Add `invokeReorderGroups(groupIds: string[]): Promise<void>` to `src/ipc/browser.ts` following the `typedInvoke` pattern. Command name: `'reorder_groups'`, arg: `{ groupIds }`.
  - **Store:** Add `reorderGroups(orderedIds: string[])` action to `useBrowserStore`. Optimistic update: reassign `sort_order = index` on each group in the local `groups` array matching the ordered IDs, then call `invokeReorderGroups`. On failure, log error and reload from backend via `loadProjects()`.
  - Add `invokeReorderGroups` to the store's import list from `@/ipc/browser`
- **Done when:** IPC wrapper exists. Store action optimistically reorders groups and persists via IPC. Error path reloads from backend.
- **Depends on:** T-006

### T-008: Implement drag-reorder in SidebarGroupList
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarGroupList.vue`, `src/components/sidebar/SidebarGroupHeader.vue`
- **Requirements:** R-006.1, R-006.2, R-006.3, R-006.4, R-006.5
- **Effort:** M
- **Details:** Implement HTML5 drag-and-drop for group reordering (~30 lines of inline logic per design Section 6):
  - **SidebarGroupList state:** `dragSourceId: string | null`, `dropTargetId: string | null`, `dropPosition: 'before' | 'after' | null`
  - Pass drag event handlers to each `SidebarGroupHeader` via props/emits or direct template bindings:
    - `@dragstart`: set `dragSourceId`, `dataTransfer.effectAllowed = 'move'`
    - `@dragend`: clear all drag state
    - `@dragover.prevent`: compute `dropPosition` from mouse Y vs element midpoint, set `dropTargetId`
    - `@dragleave`: clear `dropTargetId` if leaving
    - `@drop`: compute new order array, call `store.reorderGroups(orderedIds)`
  - Pass `isDropTarget` and `dropPosition` props to each `SidebarGroupHeader` for CSS indicator
  - **Ungrouped (R-006.4):** Not draggable, not a valid drop target. Always stays last.
  - **Visual (R-006.2, R-006.5):** Drop indicator is a 2px `--color-accent-blue` line (border-top or border-bottom on target header). No other animations.
  - Ref: `docs/patterns/vue-drag-drop.ts` for reference (not reused — simpler inline approach)
- **Done when:** Groups can be dragged and reordered. Drop indicator shows during drag. New order persists via store. Ungrouped stays pinned at bottom. No animations beyond the indicator line.
- **Depends on:** T-003, T-007

### T-009: Create barrel export
- **Status:** [x]
- **Files:** `src/components/sidebar/index.ts`
- **Requirements:** R-007.5
- **Effort:** S
- **Details:** Create `src/components/sidebar/index.ts` barrel export:
  - Export only `TheSidebar` (the public API of the sidebar directory)
  - `SidebarGroupList` and `SidebarGroupHeader` are internal — do NOT export
  - Optionally update `App.vue` import to use barrel: `import { TheSidebar } from '@/components/sidebar'` (nice-to-have, not required — direct path import also works)
- **Done when:** Barrel file exists with `TheSidebar` export. No compilation errors.
- **Depends on:** T-001

## Testing

### T-010: Verify full integration and accessibility
- **Status:** [x]
- **Files:** `src/components/sidebar/TheSidebar.vue`, `src/components/sidebar/SidebarGroupList.vue`, `src/components/sidebar/SidebarGroupHeader.vue`
- **Requirements:** R-001.1, R-001.6, R-001.7, R-002.1, R-002.4, R-003.2, R-004.2, R-005.2, R-006.3, R-007.6
- **Effort:** M
- **Details:** End-to-end verification of the complete sidebar rebuild:
  - `npx vue-tsc --noEmit` — zero errors (R-007.6)
  - `cargo build -p claudius` — Rust compiles with new `reorder_groups` command
  - App launches and sidebar renders with group headers from store data
  - Groups display in sort order with correct project counts
  - Clicking a group header toggles chevron and collapsed state
  - "+ Group" creates a new group that appears at correct position
  - Double-click rename works, Escape cancels
  - Right-click delete removes group
  - Drag-reorder changes group order and persists
  - Ungrouped section shows/hides per rules
  - Resize handle works (200–500px range)
  - No old sidebar files remain (grep for deleted file names in imports)
  - ARIA attributes: `role="tree"` on list, `role="treeitem"` + `aria-expanded` on headers, `aria-label` on new group input
  - Ref: `docs/standards/accessibility.md` for ARIA requirements
- **Done when:** All acceptance criteria verified. App compiles and runs cleanly. No dead imports or compilation warnings related to old sidebar.
- **Depends on:** T-005, T-008, T-009

---

## Summary

**Total:** 10/10 complete | **In Progress:** 0 | **Skipped:** 0

## Requirements Coverage

| Requirement | Task(s) |
|-------------|---------|
| R-001.1 | T-003, T-010 |
| R-001.2 | T-002 |
| R-001.3 | T-002 |
| R-001.4 | T-002 |
| R-001.5 | T-002 |
| R-001.6 | T-003, T-010 |
| R-001.7 | T-003, T-010 |
| R-002.1 | T-001, T-010 |
| R-002.2 | T-001 |
| R-002.3 | T-001 |
| R-002.4 | T-001, T-010 |
| R-002.5 | T-001 |
| R-002.6 | T-005 |
| R-003.1 | T-003 |
| R-003.2 | T-003, T-010 |
| R-003.3 | T-003 |
| R-003.4 | T-003 |
| R-003.5 | T-003 |
| R-004.1 | T-002 |
| R-004.2 | T-002, T-010 |
| R-004.3 | T-002 |
| R-004.4 | T-002 |
| R-004.5 | T-002 |
| R-005.1 | T-002 |
| R-005.2 | T-002, T-010 |
| R-005.3 | T-002 |
| R-005.4 | T-002 |
| R-006.1 | T-008 |
| R-006.2 | T-008 |
| R-006.3 | T-006, T-007, T-008, T-010 |
| R-006.4 | T-008 |
| R-006.5 | T-008 |
| R-007.1 | T-005 |
| R-007.2 | T-005 |
| R-007.3 | T-005 |
| R-007.4 | T-005 |
| R-007.5 | T-004, T-009 |
| R-007.6 | T-005, T-010 |
| R-007.7 | T-001, T-005 |

## Review

_Not yet reviewed. Run `/spec-review sidebar-v2-layer0-groups` to analyze this document against the codebase._
