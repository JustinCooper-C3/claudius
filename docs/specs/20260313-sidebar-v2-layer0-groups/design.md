# Design: Sidebar V2 Layer 0 — Group Management

## Technical Overview

Replace the entire old sidebar view layer with a fresh component tree rooted at `src/components/sidebar/`. Layer 0 delivers only the sidebar shell and collapsible group headers — no projects or sessions render inside them yet. The store (`useBrowserStore`) and IPC layer (`src/ipc/browser.ts`) are unchanged, with one exception: a new `reorderGroups` IPC command + backend command + store action is needed for drag-reorder persistence.

The new sidebar is three focused components (shell, group list, group header) plus a small inline composable for group drag-reorder. The old 12-component sidebar (2,848 lines) and two composables (`useSidebarActions`, `useSidebarKeyboardNav`) are deleted. `App.vue` swaps one import.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| None | - | Layer 0 is the first spec in the sidebar V2 rebuild. The store, IPC, and base components it depends on already exist. |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Sidebar V2 Roadmap | `docs/roadmaps/sidebar-v2/roadmap.md` | Layer definitions, resolved OQs (nuke old sidebar, kill provide/inject) |
| Sidebar V2 Domain Analysis | `docs/roadmaps/sidebar-v2/domain-analysis.md` | Entity relationships, operations table, new file placement |
| Sidebar V2 Platform Inventory | `docs/roadmaps/sidebar-v2/platform-inventory.md` | Full list of old components/composables to delete, keep/kill decisions |
| Project & Session UX Spec | `docs/ux/project-session-ux.md` | Visual design targets (Section 7), density (28px group header, 48px sidebar header), typography |
| Project Organization Playground | `docs/playground/project-organization.html` | CSS for group headers: uppercase, chevron, count badge, drop-target styling |
| Coding Standards | `docs/standards.md` | Component naming (`The` prefix for layout singletons), script setup mandate, composable conventions |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA roles, focus management |
| Vue Context Menu Pattern | `docs/patterns/vue-context-menu.vue` | Reference for BaseContextMenu integration |
| Vue Drag-Drop Pattern | `docs/patterns/vue-drag-drop.ts` | Reference (not reused — simpler handler for flat group list) |
| ADR-009 Web Portability | `docs/adr/009-web-portability.md` | No Tauri-only APIs in components |
| BaseInlineEdit | `src/components/base/BaseInlineEdit.vue` | Reuse for group rename (props: `value`, `active`; emits: `confirm`, `cancel`) |
| BaseContextMenu | `src/components/base/BaseContextMenu.vue` | Reuse for group right-click menu (props: `open`, `x`, `y`, `items`; emits: `close`, `select`) |
| useSidebarResize | `src/composables/useSidebarResize.ts` | Reuse for drag handle (returns `sidebarWidth`, `isDragging`, `onDragStart`) |
| useBrowserStore | `src/stores/useBrowserStore.ts` | Data source: `sortedGroups`, `sortedProjects`, `collapsedGroups`, `toggleGroupCollapsed`, `createGroup`, `renameGroup`, `deleteGroup`, `isLoadingProjects` |

## Technical Approach

### Section 1: Component Hierarchy

The new sidebar is a three-component tree:

```
TheSidebar (shell)
  +-- SidebarGroupList
       +-- SidebarGroupHeader (one per group)
       +-- SidebarGroupHeader (ungrouped pseudo-group)
```

All components live in `src/components/sidebar/` and import `useBrowserStore` directly — no provide/inject, no prop drilling for store data. The shell component (`TheSidebar.vue`) is the only `The`-prefixed component because it is a layout singleton. The child components are feature components with no prefix, per standards.

**TheSidebar.vue** (shell) is responsible for:
- Sidebar container with background, border, resize handle
- Header row: "Projects" title, "+ Group" button, loading spinner
- Hosting `SidebarGroupList` as the scrollable body
- Footer: hidden project count toggle (placeholder text for Layer 1+)
- The `isVisible` prop from `App.vue` controls show/hide (same contract as old sidebar)
- Wiring `useSidebarResize` composable for the drag handle

**SidebarGroupList.vue** renders the ordered list of groups:
- Iterates `store.sortedGroups` to render `SidebarGroupHeader` per group
- Conditionally renders the "Ungrouped" pseudo-group at the end
- Hosts the "new group" inline input at the top when active
- Owns the drag-reorder state (source index, drop target index, indicator position)

**SidebarGroupHeader.vue** renders one group header row:
- Props: `group: GroupRecord | null` (null = ungrouped), `projectCount: number`
- Displays: chevron, uppercase name, project count badge
- Click: toggles collapsed via `store.toggleGroupCollapsed(group.id)`
- Double-click on name: activates inline rename via `BaseInlineEdit`
- Right-click: opens context menu via `BaseContextMenu`
- Draggable: HTML5 drag attributes (disabled for ungrouped)
- Slot: default slot for future Layer 1 content (project list renders here)

### Section 2: Store Interaction

Components call the store directly. No intermediate composable, no provide/inject.

| Component | Reads | Writes |
|-----------|-------|--------|
| TheSidebar | `store.isLoadingProjects`, `store.hiddenCount`, `store.showHidden` | `store.toggleShowHidden()` |
| SidebarGroupList | `store.sortedGroups`, `store.sortedProjects` (for project counts + ungrouped visibility) | `store.createGroup(name)`, `store.reorderGroups(orderedIds)` |
| SidebarGroupHeader | `store.collapsedGroups` | `store.toggleGroupCollapsed(id)`, `store.renameGroup(id, name)`, `store.deleteGroup(id)` |

**Project count per group** is computed in `SidebarGroupList` as a `Map<string | null, number>` derived from `store.sortedProjects`. Each `SidebarGroupHeader` receives its count as a prop.

**Ungrouped visibility logic** (R-001.6, R-001.7): The ungrouped section renders only when `store.sortedGroups.length > 0` (at least one named group exists). When zero named groups exist, the entire grouping concept is irrelevant and ungrouped is hidden.

### Section 3: New Group Creation (US-003)

The "+ Group" button in the sidebar header toggles a boolean `isCreatingGroup` in the shell. This shows a standalone inline text input at the top of `SidebarGroupList`.

The input is a simple `<input>` element (not `BaseInlineEdit`, which is designed for edit-in-place on existing text). Behavior:

- Auto-focuses on mount (`nextTick` + `focus()`)
- Enter with non-empty value: calls `store.createGroup(name)`, hides input, auto-expands the new group (mark it not-collapsed in `store.collapsedGroups`)
- Escape or blur with empty value: hides input, no action
- If "+ Group" is clicked while input is already visible: focus the existing input (OQ-2 resolution)

### Section 4: Inline Rename (US-004)

`SidebarGroupHeader` manages a local `isRenaming` ref. Double-clicking the group name sets `isRenaming = true`, which swaps the static `<span>` for `BaseInlineEdit` with `active=true`.

- `BaseInlineEdit` props: `value="group.name"`, `active="isRenaming"`
- On `@confirm`: if new value is non-empty and differs from current name, calls `store.renameGroup(group.id, newValue)`. Sets `isRenaming = false`.
- On `@cancel`: sets `isRenaming = false`.
- Ungrouped pseudo-group: no double-click handler, `isRenaming` always false (R-004.5).

`BaseInlineEdit` already handles focus, select-all, Enter/Escape/blur — no additional wiring needed.

### Section 5: Context Menu & Delete (US-005)

`SidebarGroupHeader` manages context menu state: `contextMenu: { open: boolean, x: number, y: number }`.

Right-click on the group header sets `contextMenu.open = true` with event coordinates. The menu items for a named group:

```ts
const menuItems: ContextMenuItem[] = [
  { label: 'Delete group', action: 'delete-group' },
]
```

For the ungrouped pseudo-group: no context menu (R-005.3). The `@contextmenu` handler is omitted entirely.

On `@select` with action `'delete-group'`: calls `store.deleteGroup(group.id)`. The store handles moving child projects to ungrouped and removing the group from the list. Reactivity handles the UI update (R-005.4).

`BaseContextMenu` is rendered once per `SidebarGroupHeader` instance using `<Teleport to="body">` (already built into the base component).

### Section 6: Drag-Reorder Groups (US-006)

A simple inline drag handler in `SidebarGroupList` — approximately 30 lines, no composable extraction needed (OQ-3 resolution). Groups are a flat list, making this straightforward HTML5 drag-and-drop.

**State in SidebarGroupList:**
```
dragSourceId: string | null    // group being dragged
dropTargetId: string | null    // group being hovered (drop indicator target)
dropPosition: 'before' | 'after' | null
```

**Per SidebarGroupHeader (via props/emits):**
- `draggable="true"` (false for ungrouped)
- `@dragstart`: sets `dragSourceId`, sets `dataTransfer.effectAllowed = 'move'`
- `@dragend`: clears drag state
- `@dragover.prevent`: computes drop position (before/after) based on mouse Y relative to element midpoint, sets `dropTargetId` and `dropPosition`
- `@dragleave`: clears drop target if leaving
- `@drop`: executes reorder

**Drop indicator:** A 2px blue line (`--color-accent-blue`) rendered via a CSS class on the target `SidebarGroupHeader`:
- `.sidebar-group-header--drop-before`: `border-top: 2px solid var(--color-accent-blue)`
- `.sidebar-group-header--drop-after`: `border-bottom: 2px solid var(--color-accent-blue)`

**Reorder logic on drop:**
1. Remove the dragged group from the sorted array
2. Insert it at the target position
3. Assign new `sort_order` values (index-based: 0, 1, 2, ...)
4. Call `store.reorderGroups(orderedIds)` which updates local state and persists via IPC

**New store action needed:** `reorderGroups(orderedIds: string[])` — accepts the new group ID order, assigns `sort_order` = index for each, persists via a new IPC command `reorder_groups`.

**New backend infrastructure needed:**
- IPC function: `invokeReorderGroups(orderedIds: string[])` in `src/ipc/browser.ts`
- Rust command: `reorder_groups` in `src-tauri/src/commands/browser.rs` — accepts `Vec<String>`, updates `sort_order` on each `GroupRecord` in the registry, saves to disk
- Store action: `reorderGroups` in `useBrowserStore` — optimistic local update + IPC call

### Section 7: CSS Approach

All styles are `<style scoped>` per component. Class names use BEM-style naming scoped to each component's root class.

**Design tokens used (all pre-existing in `main.css`):**

| Token | Usage |
|-------|-------|
| `--color-bg-secondary` | Sidebar background |
| `--color-bg-tertiary` | Hover states, count badge background |
| `--color-border` | Sidebar right border, separator lines |
| `--color-text-secondary` | Group header name text |
| `--color-text-muted` | Project count badge, footer text |
| `--font-size-xs` (0.75rem) | Group header text, count badge |
| `--color-accent-blue` | Drop indicator, focus ring |
| `--transition-fast` (150ms) | Chevron rotation, hover transitions |

**Component class naming:**

| Component | Root class | Example child classes |
|-----------|-----------|---------------------|
| TheSidebar | `.sidebar` | `.sidebar__header`, `.sidebar__body`, `.sidebar__footer`, `.sidebar__resize-handle` |
| SidebarGroupList | `.sidebar-group-list` | `.sidebar-group-list__new-input` |
| SidebarGroupHeader | `.sidebar-group-header` | `.sidebar-group-header__chevron`, `.sidebar-group-header__name`, `.sidebar-group-header__count` |

**Key style specifications (from UX spec Section 7):**

- Sidebar header: 48px height, `padding: 0.75rem`
- Group header row: 28px height, `padding: 0.5rem 0.75rem`
- Group name: `font-size: var(--font-size-xs)`, `font-weight: 600`, `text-transform: uppercase`, `letter-spacing: 0.04em`, `color: var(--color-text-secondary)`
- Count badge: `font-size: var(--font-size-xs)`, `color: var(--color-text-muted)`, `background: var(--color-bg-tertiary)`, `padding: 0 6px`, `border-radius: 10px`
- Chevron: 10px font-size, `transition: transform var(--transition-fast)`, rotates 90deg when collapsed (points right when collapsed, down when expanded)
- Hover on group header: `background: var(--color-bg-tertiary)`
- "+ Group" button: subtle border button matching sidebar header style from playground

### Section 8: App.vue Wiring

Minimal change. The import and component reference swap from old to new:

**Before:**
```
import TheSidebar from '@/components/layout/TheSidebar.vue'
```

**After:**
```
import TheSidebar from '@/components/sidebar/TheSidebar.vue'
```

The template usage stays identical: `<TheSidebar :is-visible="isSidebarVisible" />`. The new `TheSidebar` accepts the same `isVisible` prop.

The old `TheSidebar` emitted `'new-session'` — this event is not used by App.vue (App.vue's `handleNewSession` is triggered by TheHeader, not TheSidebar). No event contract changes needed.

### Section 9: Old Sidebar Deletion Plan

**Components to delete (12 files):**

| File | Lines |
|------|-------|
| `src/components/layout/TheSidebar.vue` | 989 |
| `src/components/ProjectGroup.vue` | 196 |
| `src/components/ProjectItem.vue` | 494 |
| `src/components/SessionItem.vue` | 181 |
| `src/components/SidebarSearch.vue` | 154 |
| `src/components/SidebarFooter.vue` | 65 |
| `src/components/ArchiveSection.vue` | 115 |
| `src/components/ArchiveDropZone.vue` | 84 |
| `src/components/FloatingActionBar.vue` | 106 |
| `src/components/NewGroupInput.vue` | 79 |
| `src/components/SessionSortDropdown.vue` | 165 |
| `src/components/ConfigPicker.vue` | 220 |

**Composables to delete (2 files):**

| File | Reason |
|------|--------|
| `src/composables/useSidebarActions.ts` | Provide/inject contract killed permanently |
| `src/composables/useSidebarKeyboardNav.ts` | Will be rebuilt in Layer 4 with new tree structure |

**Composables to keep:**

| File | Reason |
|------|--------|
| `src/composables/useSidebarResize.ts` | Generic, reused by new sidebar |
| `src/composables/useMultiSelect.ts` | Generic, not sidebar-specific, used in Layer 4 |
| `src/composables/useSidebarSearch.ts` | Keep for now, will be adapted in Layer 4 |
| `src/composables/useDragDrop.ts` | Generic, used by Layer 1 for project drag-drop |

**Import updates:**

| File | Change |
|------|--------|
| `src/App.vue` | Change import path from `@/components/layout/TheSidebar.vue` to `@/components/sidebar/TheSidebar.vue` |

**Barrel export:** Create `src/components/sidebar/index.ts` exporting `TheSidebar` for clean imports. Internal components (`SidebarGroupList`, `SidebarGroupHeader`) are not exported — they are implementation details of the sidebar.

### Section 10: Accessibility

Baseline accessibility for Layer 0 (full keyboard nav deferred to Layer 4):

- Group headers: `role="button"`, `tabindex="0"`, `aria-expanded` reflecting collapsed state
- Group list container: `role="tree"`, group headers are `role="treeitem"`
- Chevron rotation: purely visual, `aria-hidden="true"`
- Context menu: handled by `BaseContextMenu` which already implements `role="menu"`, keyboard nav, and focus management
- Inline edit: `BaseInlineEdit` already manages focus on activation
- New group input: `aria-label="New group name"`, auto-focused
- Loading spinner: `aria-live="polite"` region in sidebar header

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `src/components/sidebar/TheSidebar.vue` | Create | Sidebar shell: header, scrollable body, footer, resize handle |
| `src/components/sidebar/SidebarGroupList.vue` | Create | Renders sorted group headers, ungrouped section, new-group input, drag-reorder state |
| `src/components/sidebar/SidebarGroupHeader.vue` | Create | Single group header: chevron, name, count, inline rename, context menu, drag source/target |
| `src/components/sidebar/index.ts` | Create | Barrel export for `TheSidebar` |
| `src/App.vue` | Modify | Change TheSidebar import path from `layout/TheSidebar.vue` to `sidebar/TheSidebar.vue` |
| `src/stores/useBrowserStore.ts` | Modify | Add `reorderGroups(orderedIds: string[])` action |
| `src/ipc/browser.ts` | Modify | Add `invokeReorderGroups(orderedIds: string[])` function |
| `src-tauri/src/commands/browser.rs` | Modify | Add `reorder_groups` command |
| `src-tauri/src/lib.rs` | Modify | Register `reorder_groups` in Tauri command list |
| `src/components/layout/TheSidebar.vue` | Delete | Old sidebar shell (989 lines) |
| `src/components/ProjectGroup.vue` | Delete | Old group component |
| `src/components/ProjectItem.vue` | Delete | Old project component |
| `src/components/SessionItem.vue` | Delete | Old session component |
| `src/components/SidebarSearch.vue` | Delete | Old search (rebuilt in Layer 4) |
| `src/components/SidebarFooter.vue` | Delete | Old footer (replaced by new shell footer) |
| `src/components/ArchiveSection.vue` | Delete | Old archive (rebuilt in Layer 3) |
| `src/components/ArchiveDropZone.vue` | Delete | Old archive drop zone (rebuilt in Layer 3) |
| `src/components/FloatingActionBar.vue` | Delete | Old action bar (rebuilt in Layer 4) |
| `src/components/NewGroupInput.vue` | Delete | Old new-group input (replaced by inline input in SidebarGroupList) |
| `src/components/SessionSortDropdown.vue` | Delete | Old sort dropdown (rebuilt in Layer 3) |
| `src/components/ConfigPicker.vue` | Delete | Old config picker (rebuilt in Layer 2) |
| `src/composables/useSidebarActions.ts` | Delete | Provide/inject contract killed |
| `src/composables/useSidebarKeyboardNav.ts` | Delete | Rebuilt in Layer 4 |

## Data Model Changes

None. The `GroupRecord` type already has `id`, `name`, `sort_order`, `collapsed` — all fields needed for Layer 0. The `reorder_groups` backend command updates existing `sort_order` fields; no schema change.

## API Changes

**New Tauri command: `reorder_groups`**

- Input: `group_ids: Vec<String>` — the complete ordered list of group IDs
- Behavior: For each group ID at index `i`, set `sort_order = i` in the registry, then save
- Output: `()` (void)
- Error: `CommandError` if registry lock fails or group ID not found

**New IPC wrapper: `invokeReorderGroups`**

```ts
export async function invokeReorderGroups(groupIds: string[]): Promise<void>
```

**New store action: `reorderGroups`**

```ts
async function reorderGroups(orderedIds: string[]): Promise<void>
```
Optimistic update: reassign `sort_order` on local `groups` array, then call IPC. On failure, reload from backend.

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Component directory | `src/components/sidebar/` (new directory) | `src/components/layout/` (existing) | Clean break from old sidebar. Sidebar is a feature area, not just layout. Avoids confusion during transition. |
| 2 | Store access pattern | Direct `useBrowserStore()` in each component | Provide/inject from shell, props drilling | OQ-2 resolution from roadmap. Direct store access is simpler, avoids the coupling problems of the old sidebar's `useSidebarActions`. |
| 3 | Drag-reorder implementation | Inline handler in SidebarGroupList (~30 lines) | Reuse `useDragDrop` composable | OQ-3 resolution. Groups are a flat list — the generic composable handles tree drag-drop which is overkill. Simpler code, fewer abstractions. |
| 4 | New group input | Standalone `<input>` element | Reuse `BaseInlineEdit` | `BaseInlineEdit` is designed for editing existing values (swap display for input). New group creation starts empty — a plain input is more appropriate. |
| 5 | Ungrouped implementation | Pseudo-group with `null` group prop | Separate component | Same visual treatment as named groups (header row, count badge). Behavioral differences (not draggable, not renameable, not deleteable) are handled by conditional logic in `SidebarGroupHeader`. |
| 6 | Group header slot | Default slot for future project list content | No slot, Layer 1 wraps header | Slots allow Layer 1 to inject `ProjectList` inside each group without modifying `SidebarGroupHeader`. Forward-compatible. |
| 7 | Reorder persistence | New `reorder_groups` backend command | Client-side only, persist on app close | Consistent with existing patterns (`update_project_order` exists for projects). Immediate persistence prevents data loss on crash. |
| 8 | Shell component name | `TheSidebar.vue` (same name, different path) | `SidebarShell.vue` | Keeps the `The` prefix for layout singletons per standards. `App.vue` template stays `<TheSidebar>` — only the import path changes. Domain analysis suggested `SidebarShell.vue` but the naming convention takes precedence. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Old sidebar imports referenced elsewhere (not just App.vue) | Med | Low | Grep for all old component imports before deletion. The platform inventory shows only `App.vue` imports `TheSidebar` directly; child components are imported within `TheSidebar`. |
| `reorder_groups` backend command introduces regression in registry persistence | Med | Low | The command follows the same pattern as `update_project_order`. Registry save logic is already battle-tested. Add test coverage. |
| Layer 1 integration friction if slot/prop contract is wrong | Low | Med | The default slot on `SidebarGroupHeader` and the `projectCount` prop are the only Layer 1 touch points. Keep them minimal and adjust in Layer 1 if needed. |
| New group auto-expand may conflict with collapsed state persistence (future) | Low | Low | Currently `collapsedGroups` is in-memory only (no persistence). Auto-expand simply means "don't add to collapsed set". No conflict. |

## Review

_Not yet reviewed. Run `/spec-review sidebar-v2-layer0-groups` to analyze this document against the codebase._
