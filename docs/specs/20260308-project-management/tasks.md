# Project Management — Tasks

> **Spec:** `specs/20260308-project-management/`
> **Phase:** 1.3a
> **Status:** 12/12 complete

---

## Task Summary

| ID | Title | SP | Status |
|----|-------|------|--------|
| T-01 | Extend core types with hidden/pinned fields _(pinned: deprecated)_ | 1 | [x] |
| T-02 | Add group CRUD Tauri commands | 3 | [x] |
| T-03 | Add project update Tauri commands (rename, hide, pin, bulk) | 3 | [x] |
| T-04 | Register new commands and update IPC wrappers | 2 | [x] |
| T-05 | Create BaseContextMenu component | 2 | [x] |
| T-06 | Create BaseInlineEdit component | 2 | [x] |
| T-07 | Create BaseModal component | 2 | [x] |
| T-08 | Wire project context menu in sidebar | 3 | [x] |
| T-09 | Wire group context menu and inline rename | 2 | [x] |
| T-10 | Add drag-and-drop for projects | 3 | [x] |
| T-11 | Add hidden projects toggle and pin sorting _(pin sorting: deprecated)_ | 2 | [x] |
| T-12 | Create onboarding modal | 3 | [x] |

**Total: 28 SP**

---

## Tasks

### T-01: Extend core types with hidden/pinned fields [1 SP]

> **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.

**Files:**
- `crates/claudius-core/src/core/browser/types.rs` — add `hidden: bool` and `pinned: bool` to `ProjectEntry`, add `ProjectBulkUpdate` struct
- `src/types/browser.ts` — add `hidden: boolean` and `pinned: boolean` to `ProjectEntry`, add `ProjectBulkUpdate` interface

**Details:**
- Add `#[serde(default)]` on both new fields so existing `projects.json` files remain compatible
- Add `ProjectBulkUpdate` struct to `types.rs` with derives: `Debug, Clone, Serialize, Deserialize, Type`
- Update TypeScript `ProjectEntry` to match
- Add TypeScript `ProjectBulkUpdate` interface
- Update barrel export in `core/browser/mod.rs` to include `ProjectBulkUpdate`

**Tests:**
- Existing `merge_discoveries` tests should still pass (new fields have defaults)
- Add test: `ProjectEntry` with `hidden=true` serializes/deserializes correctly
- Add test: `ProjectBulkUpdate` serializes/deserializes correctly

---

### T-02: Add group CRUD Tauri commands [3 SP]

**Files:**
- `src-tauri/src/commands/browser.rs` — add `create_group`, `rename_group`, `delete_group`
- `crates/claudius-core/src/core/browser/error.rs` — add `GroupAlreadyExists`, `GroupNotFound`, `InvalidInput` variants
- `crates/claudius-core/src/commands/error.rs` — add `From<BrowserError>` match arms for new variants

**Details:**
- `create_group(name)`: validate non-empty, check no duplicate, assign `sort_order = max + 1`, save
- `rename_group(old_name, new_name)`: validate non-empty, check no duplicate with new name, update all projects referencing old name, save
- `delete_group(name)`: find group, ungroup all projects (`group = None`), remove group, save
- All commands: load -> mutate -> save pattern with `Arc<dyn ProjectRegistry>`
- Use `instrument` and `tracing` on all commands

**Tests:**
- `create_group` creates and persists (JsonProjectRegistry roundtrip)
- `create_group` with duplicate name returns `GroupAlreadyExists`
- `create_group` with empty name returns `InvalidInput`
- `rename_group` renames group and updates project references
- `rename_group` with non-existent group returns `GroupNotFound`
- `delete_group` removes group and ungroups all its projects
- `delete_group` with non-existent group returns `GroupNotFound`
- New `BrowserError` variants convert to `CommandError` correctly

---

### T-03: Add project update Tauri commands [3 SP]

**Files:**
- `src-tauri/src/commands/browser.rs` — add `rename_project`, `hide_project`, `pin_project`, `bulk_update_projects`

**Details:**
- `rename_project(project_id, display_name)`: find project, update name (empty = revert to path default), save
- `hide_project(project_id, hidden)`: find project, set hidden, save
- `pin_project(project_id, pinned)`: find project, set pinned, if pinned set sort_order to -1, save _(deprecated)_
  > **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.
- `bulk_update_projects(updates: Vec<ProjectBulkUpdate>)`: load, apply each update (skip missing projects with warning), save once
- All commands: load -> mutate -> save pattern

**Tests:**
- `rename_project` updates display_name
- `rename_project` with empty name reverts to default (last path segment from `path`)
- `hide_project` toggles hidden state
- `pin_project` toggles pinned and adjusts sort_order _(deprecated)_
- `bulk_update_projects` applies multiple updates in one save
- `bulk_update_projects` skips missing projects without error
- Missing project returns `PROJECT_NOT_FOUND`

---

### T-04: Register new commands and update IPC wrappers [2 SP]

**Files:**
- `src-tauri/src/commands/mod.rs` — add new commands to specta `collect_commands!`
- `src-tauri/src/lib.rs` — add new commands to `generate_handler!`
- `src/ipc/browser.ts` — add 7 new IPC wrapper functions
- `src/types/browser.ts` — ensure `ProjectBulkUpdate` interface exists (from T-01)

**Details:**
- Register all 7 new commands: `create_group`, `rename_group`, `delete_group`, `rename_project`, `hide_project`, `pin_project`, `bulk_update_projects`
- IPC wrappers follow existing pattern: `typedInvoke<T>('command_name', { params })`
- snake_case command names match Rust function names

**Tests:**
- Verify compilation (type alignment between Rust and TypeScript)

---

### T-05: Create BaseContextMenu component [2 SP]

**Files:**
- `src/components/base/BaseContextMenu.vue` — new file, based on `docs/patterns/vue-context-menu.vue`
- `src/types/index.ts` — add `ContextMenuItem` type export

**Details:**
- Copy from `docs/patterns/vue-context-menu.vue` pattern
- Props: `open`, `x`, `y`, `items: ContextMenuItem[]`
- Emits: `close`, `select(action: string)`
- Features: keyboard nav (arrow keys, Enter, Escape), submenu on hover/ArrowRight, viewport clamping, click-outside-to-close
- ARIA: `role="menu"`, `role="menuitem"`, `aria-disabled`
- Teleport to body
- BEM class names: `context-menu__*`

**Tests:**
- Menu renders when `open=true`
- Click on item emits `select` with action
- Escape emits `close`
- Disabled items are not selectable

---

### T-06: Create BaseInlineEdit component [2 SP]

**Files:**
- `src/components/base/BaseInlineEdit.vue` — new file

**Details:**
- Props: `value: string`, `active: boolean`, `placeholder?: string`
- Emits: `confirm(newValue: string)`, `cancel`
- When `active=true`: render `<input>` with the value, auto-focus, auto-select-all
- Enter → emit `confirm`, Escape → emit `cancel`, blur → emit `confirm`
- When `active=false`: render `<span>` with the value (slot for custom display)
- BEM class names: `inline-edit__*`
- Style: no border, transparent background, matches surrounding text styling

**Tests:**
- Renders span when not active
- Renders input when active
- Enter emits confirm with new value
- Escape emits cancel
- Input auto-focuses on activation

---

### T-07: Create BaseModal component [2 SP]

**Files:**
- `src/components/base/BaseModal.vue` — new file, based on `docs/patterns/vue-modal.vue`

**Details:**
- Copy from `docs/patterns/vue-modal.vue` pattern
- Props: `open`, `title`, `closable?`
- Emits: `close`
- Features: focus trap, Escape to close, backdrop click to close, scroll lock
- Slots: default (body), footer
- Teleport to body
- ARIA: `role="dialog"`, `aria-modal="true"`, `aria-labelledby`
- BEM class names: `modal__*`

**Tests:**
- Renders when `open=true`, hidden when `false`
- Escape emits `close`
- Backdrop click emits `close`
- Focus trapped within dialog

---

### T-08: Wire project context menu in sidebar [3 SP]

**Files:**
- `src/components/ProjectItem.vue` — add context menu trigger, wire actions
- `src/components/layout/TheSidebar.vue` — manage shared context menu state, handle actions
- `src/stores/useBrowserStore.ts` — add `renameProject`, `hideProject`, `pinProject`, `moveProject`, `createGroup` actions

**Details:**
- TheSidebar owns a single BaseContextMenu instance (positioned via `x`, `y` from the right-click event)
- Right-clicking a ProjectItem: populate menu items dynamically (include groups in submenu), set position, open
- Handle `select` events:
  - `rename` → activate inline edit on the project name
  - `move:<group_name>` → call `browserStore.moveProject(projectId, groupName)`
  - `move:__new__` → prompt for group name (window.prompt or inline input), then `browserStore.createGroup(name)` + move
  - `move:__none__` → call `browserStore.moveProject(projectId, null)`
  - `toggle-pin` → call `browserStore.pinProject(projectId, !currentPinState)`
  - `toggle-hidden` → call `browserStore.hideProject(projectId, !currentHiddenState)`
  - `copy-path` → `navigator.clipboard.writeText(project.path)`
- Add store actions that call IPC wrappers and update local state optimistically

**Tests:**
- Context menu opens on right-click with correct items
- "Move to group" submenu contains all groups
- Store actions update local state and call IPC

---

### T-09: Wire group context menu and inline rename [2 SP]

**Files:**
- `src/components/ProjectGroup.vue` — add context menu trigger, inline rename
- `src/components/layout/TheSidebar.vue` — handle group context menu actions
- `src/stores/useBrowserStore.ts` — add `renameGroup`, `deleteGroup` actions

**Details:**
- Right-clicking a group header: open context menu with Rename, Delete, Collapse all
- Handle `select` events:
  - `rename` → activate BaseInlineEdit on the group header name
  - `delete` → call `browserStore.deleteGroup(groupName)` (no confirmation — it just ungroups projects)
  - `collapse-all` → collapse all projects in the group
- Inline rename: BaseInlineEdit on group header, confirm calls `browserStore.renameGroup(old, new)`
- ProjectItem inline rename: double-click on project name triggers BaseInlineEdit, confirm calls `browserStore.renameProject(id, newName)`

**Tests:**
- Group context menu shows correct items
- Rename activates inline edit
- Delete ungroups all projects in the group
- Store actions update local state and call IPC

---

### T-10: Add drag-and-drop for projects [3 SP]

**Files:**
- `src/composables/useDragDrop.ts` — new file, based on `docs/patterns/vue-drag-drop.ts`
- `src/components/ProjectItem.vue` — add draggable, dragstart handler
- `src/components/ProjectGroup.vue` — add drop target handlers
- `src/components/layout/TheSidebar.vue` — add drop target for "Other" section, coordinate drop handling

**Details:**
- Copy `useDragDrop` from pattern to `src/composables/useDragDrop.ts`
- Add to composables barrel export (`src/composables/index.ts`)
- ProjectItem: `draggable="true"`, `@dragstart="onDragStart($event, 'project:' + project.id)"`
- ProjectGroup header: drop target with `@dragover`, `@dragenter`, `@dragleave`, `@drop` handlers
- "Other" section in TheSidebar: drop target
- Drop handling in TheSidebar:
  - Parse payload: `project:${id}`
  - Parse target: `group:${name}` or `group:__ungrouped__`
  - Call `browserStore.moveProject(id, name === '__ungrouped__' ? null : name, newSortOrder)`
- Calculate `newSortOrder` from drop position (between existing items)
- Visual feedback: `isDragOver` class on drop targets, blue highlight
- Ghost effect: opacity reduction on drag source

**Tests:**
- Drag events set correct payload
- Drop on group moves project
- Drop on "Other" ungroups project
- Visual feedback classes applied during drag

---

### T-11: Add hidden projects toggle and pin sorting [2 SP]

**Files:**
- `src/components/layout/TheSidebar.vue` — add "Show hidden" toggle at sidebar bottom
- `src/stores/useBrowserStore.ts` — update `sortedProjects` computed for hidden/pin, add `toggleShowHidden` action

**Details:**
- Update `sortedProjects` computed:
  1. Filter out hidden projects unless `showHidden` is true
  2. Sort: group comparison (null last) → pinned first → sort_order _(pinned sorting: deprecated)_
     > **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.
- Add "Show hidden (N)" toggle at bottom of sidebar content area
  - Shows count of hidden projects
  - Toggle flips `showHidden` ref
  - When active, hidden projects render with reduced opacity
- Pinned projects show a subtle indicator (slightly different text weight or a small dot) _(deprecated)_

**Tests:**
- `sortedProjects` filters hidden when `showHidden=false`
- `sortedProjects` includes hidden when `showHidden=true`
- `sortedProjects` sorts pinned before non-pinned within same group _(deprecated)_
- Toggle updates `showHidden` state

---

### T-12: Create onboarding modal [3 SP]

**Files:**
- `src/components/OnboardingModal.vue` — new file
- `src/App.vue` — mount OnboardingModal, pass condition
- `src/stores/useBrowserStore.ts` — add `shouldShowOnboarding` computed, `onboardingDismissed` state, `dismissOnboarding` action

**Details:**
- `OnboardingModal` uses `BaseModal` as the dialog shell
- Props: `projects: ProjectEntry[]`, `groups: GroupEntry[]`
- Emits: `import(updates: ProjectBulkUpdate[])`, `skip`
- Internal state: list of projects with checkboxes, display name fields, group dropdowns
- Checkbox checked = tracked (visible), unchecked = hidden
- Group dropdown: "Other" (default), existing groups, "+ New group..."
- Display name: editable text input
- "Organize & Import" → collect all changes into `ProjectBulkUpdate[]`, emit `import`
- "Skip" → emit `skip`
- TheSidebar or App.vue shows modal when `browserStore.shouldShowOnboarding` is true
- On import: call `browserStore.bulkUpdateProjects(updates)`, then `browserStore.dismissOnboarding()`
- On skip: call `browserStore.dismissOnboarding()`
- `dismissOnboarding` sets `onboardingDismissed = true` and persists (via a metadata field in the registry or a separate store action)

**Tests:**
- Modal shows when 10+ ungrouped projects and not dismissed
- Modal hidden when dismissed
- "Organize & Import" calls bulk update with correct data
- "Skip" dismisses without changes
- Unchecked projects marked as hidden in the bulk update
