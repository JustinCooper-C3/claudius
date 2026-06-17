# Project Management — Design

> **Spec:** `specs/20260308-project-management/`
> **Phase:** 1.3a
> **Status:** Draft

---

## Architecture References

Same as `requirements.md`.

---

## Technical Approach

This spec adds project management features across three layers:

1. **Core types** — extend `ProjectEntry` with `hidden` and `pinned` fields
   > **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.
2. **Backend commands** — new Tauri commands for group CRUD, project rename/hide/pin/move, bulk update
3. **Frontend components** — context menus, inline editing, drag-and-drop, onboarding modal

The existing `ProjectRegistry` trait and `JsonProjectRegistry` implementation handle persistence. We add new Tauri commands that load-mutate-save the registry. The frontend gets new IPC wrappers, store actions, and UI components.

---

## File Inventory

### Rust — Core Types (modify)

| File | Change |
|------|--------|
| `crates/claudius-core/src/core/browser/types.rs` | Add `hidden: bool` and `pinned: bool` to `ProjectEntry` _(pinned: deprecated)_ |

### Rust — Tauri Commands (modify + new)

| File | Change |
|------|--------|
| `src-tauri/src/commands/browser.rs` | Add 7 new commands: `create_group`, `rename_group`, `delete_group`, `rename_project`, `hide_project`, `pin_project`, `bulk_update_projects` |
| `src-tauri/src/commands/mod.rs` | Add new commands to specta collect and export |
| `src-tauri/src/lib.rs` | Register new commands in `invoke_handler` |

### TypeScript — Types (modify)

| File | Change |
|------|--------|
| `src/types/browser.ts` | Add `hidden: boolean` and `pinned: boolean` to `ProjectEntry` _(pinned: deprecated)_ |

### TypeScript — IPC Wrappers (modify)

| File | Change |
|------|--------|
| `src/ipc/browser.ts` | Add 7 new IPC wrapper functions |

### TypeScript — Store (modify)

| File | Change |
|------|--------|
| `src/stores/useBrowserStore.ts` | Add: `showHidden` state, `renameProject`, `hideProject`, `pinProject`, `createGroup`, `renameGroup`, `deleteGroup`, `bulkUpdateProjects`, `moveProject` actions. Update `sortedProjects` computed to filter hidden and sort pinned. _(pinProject and pin sorting: deprecated)_ |

### Vue — Components (new)

| File | Purpose |
|------|---------|
| `src/components/base/BaseContextMenu.vue` | Reusable context menu (from pattern, with submenu support) |
| `src/components/base/BaseInlineEdit.vue` | Reusable inline text editor (Enter/Escape/click-outside) |
| `src/components/base/BaseModal.vue` | Reusable modal dialog (from pattern, with focus trap) |
| `src/components/OnboardingModal.vue` | First-launch bulk organize modal |

### Vue — Components (modify)

| File | Change |
|------|--------|
| `src/components/ProjectItem.vue` | Add drag source, context menu trigger, inline rename, pin indicator |
| `src/components/ProjectGroup.vue` | Add drop target, context menu trigger, inline rename for group header |
| `src/components/layout/TheSidebar.vue` | Wire context menus, drag-drop, hidden toggle, onboarding trigger |
| `src/App.vue` | Add onboarding modal mount |

### Vue — Composables (new)

| File | Purpose |
|------|---------|
| `src/composables/useDragDrop.ts` | Drag-and-drop composable (from pattern) |

---

## Component Hierarchy

```
App.vue
  +-- OnboardingModal (teleport to body, shown once on first launch)
  +-- TheSidebar
  |     +-- ProjectGroup (per named group)
  |     |     +-- [group header with context menu + inline rename + drop target]
  |     |     +-- ProjectItem (per project in group)
  |     |           +-- [project header with context menu + inline rename + drag source]
  |     |           +-- SessionItem (per session, existing)
  |     +-- [Other section — ungrouped projects, same ProjectItem]
  |     +-- [Hidden toggle footer]
  |     +-- BaseContextMenu (teleport to body, shared instance)
  +-- BaseModal (used by OnboardingModal)
```

---

## Data Flow

### Context Menu → Group Assignment

```
User right-clicks project → handleContextMenu(event, projectId)
  → opens BaseContextMenu with items including "Move to group" submenu
  → User selects group from submenu
  → emit('select', 'move:<group_name>')
  → TheSidebar.handleMenuAction('move:<group_name>', projectId)
  → browserStore.moveProject(projectId, groupName, sortOrder)
  → invokeUpdateProjectGroup(projectId, groupName) [IPC]
  → cmd::update_project_group [Tauri]
  → registry.load() → mutate → registry.save()
  → optimistic local state update
```

### Drag-and-Drop → Reorder/Move

```
User drags ProjectItem → onDragStart(event, 'project:${projectId}')
  → drag over ProjectGroup header → isDragOver = true (visual feedback)
  → drop on group → onDrop(event, 'group:${groupName}')
  → TheSidebar.handleDrop(payload, target)
  → parse payload: 'project:${id}', target: 'group:${name}'
  → browserStore.moveProject(id, name, newSortOrder)
  → invokeUpdateProjectGroup + invokeUpdateProjectOrder [IPC]
  → registry.load() → mutate → registry.save()
```

### Onboarding Flow

```
App mounts → browserStore.loadProjects()
  → check: projects loaded, 10+ ungrouped, onboarding not dismissed
  → show OnboardingModal
  → User edits display names, assigns groups, toggles hidden
  → User clicks "Organize & Import"
  → browserStore.bulkUpdateProjects(updates)
  → invokeBulkUpdateProjects(updates) [IPC]
  → cmd::bulk_update_projects [Tauri]
  → registry.load() → apply all updates → registry.save()
  → modal closes, sidebar reflects changes
```

---

## Backend Commands — Signatures

All commands follow the existing pattern: `#[tauri::command] #[specta::specta]`, thin handlers, `Result<T, CommandError>`.

```rust
// Group CRUD
pub async fn create_group(name: String, registry: State<'_, Arc<dyn ProjectRegistry>>)
    -> Result<GroupEntry, CommandError>

pub async fn rename_group(old_name: String, new_name: String, registry: State<'_, Arc<dyn ProjectRegistry>>)
    -> Result<(), CommandError>

pub async fn delete_group(name: String, registry: State<'_, Arc<dyn ProjectRegistry>>)
    -> Result<(), CommandError>

// Project updates
pub async fn rename_project(project_id: String, display_name: String, registry: State<'_, Arc<dyn ProjectRegistry>>)
    -> Result<(), CommandError>

pub async fn hide_project(project_id: String, hidden: bool, registry: State<'_, Arc<dyn ProjectRegistry>>)
    -> Result<(), CommandError>

// DEPRECATED: Pinned feature removed — projects sort by group and sort_order only.
pub async fn pin_project(project_id: String, pinned: bool, registry: State<'_, Arc<dyn ProjectRegistry>>)
    -> Result<(), CommandError>

// Bulk update (onboarding)
pub async fn bulk_update_projects(updates: Vec<ProjectBulkUpdate>, registry: State<'_, Arc<dyn ProjectRegistry>>)
    -> Result<(), CommandError>
```

**`ProjectBulkUpdate` type** (new, in `core/browser/types.rs`):

```rust
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ProjectBulkUpdate {
    pub project_id: String,
    pub display_name: Option<String>,
    pub group: Option<Option<String>>,  // Some(Some("Work")) = set, Some(None) = ungroup, None = no change
    pub hidden: Option<bool>,
    pub pinned: Option<bool>,  // DEPRECATED: Pinned feature removed
}
```

---

## Frontend IPC Wrappers — Signatures

```typescript
// Group CRUD
export async function invokeCreateGroup(name: string): Promise<GroupEntry>
export async function invokeRenameGroup(oldName: string, newName: string): Promise<void>
export async function invokeDeleteGroup(name: string): Promise<void>

// Project updates
export async function invokeRenameProject(projectId: string, displayName: string): Promise<void>
export async function invokeHideProject(projectId: string, hidden: boolean): Promise<void>
// DEPRECATED: Pinned feature removed — projects sort by group and sort_order only.
export async function invokePinProject(projectId: string, pinned: boolean): Promise<void>

// Bulk
export async function invokeBulkUpdateProjects(updates: ProjectBulkUpdate[]): Promise<void>
```

---

## Context Menu Item Structure

### Project Context Menu

```typescript
const projectMenuItems: ContextMenuItem[] = [
  { label: 'Rename', action: 'rename' },
  { label: 'Move to group', action: 'move-group', submenu: [
    ...groups.map(g => ({ label: g.name, action: `move:${g.name}` })),
    { separator: true },
    { label: '+ New group...', action: 'move:__new__' },
    { separator: true },
    { label: 'Remove from group', action: 'move:__none__' },
  ]},
  // DEPRECATED: Pinned feature removed — projects sort by group and sort_order only.
  { label: isPinned ? 'Unpin' : 'Pin to top', action: 'toggle-pin' },
  { separator: true },
  { label: isHidden ? 'Show project' : 'Hide project', action: 'toggle-hidden' },
  { separator: true },
  { label: 'Copy path', action: 'copy-path' },
]
```

### Group Context Menu

```typescript
const groupMenuItems: ContextMenuItem[] = [
  { label: 'Rename group', action: 'rename' },
  { label: 'Delete group', action: 'delete' },
  { separator: true },
  { label: 'Collapse all projects', action: 'collapse-all' },
]
```

---

## Onboarding Modal Design

The modal renders when `showOnboarding` is true (10+ ungrouped projects, not previously dismissed).

**Layout:**

```
+---------------------------------------------------+
| Organize Your Projects                       [X]  |
|---------------------------------------------------|
| Claudius found 47 projects. Organize them now?    |
|                                                   |
| [x] claudius              [Work     v]  [rename]  |
| [x] sibling-project       [Personal v]  [rename]  |
| [ ] temp-test-dir         [Other    v]  [rename]  |
| [x] manage-service        [Work     v]  [rename]  |
| ...                                               |
|                                                   |
| Unchecked projects will be hidden.                |
|---------------------------------------------------|
| [Skip]                         [Organize & Import] |
+---------------------------------------------------+
```

**Behavior:**
- All projects checked (tracked) by default
- Unchecking = hidden
- Group dropdown: existing groups + "Other" + "+ New group..."
- Display name editable inline (click the name text)
- "Organize & Import" calls `bulkUpdateProjects` with all changes
- "Skip" closes modal, sets `onboarding_dismissed` flag
- Modal shows once per install (flag in `projects.json` metadata or separate key)

---

## Store Changes

New state in `useBrowserStore`:

```typescript
/** Whether to show hidden projects in the sidebar. */
const showHidden = ref(false)

/** Whether the onboarding modal should be shown. */
const shouldShowOnboarding = computed(() => {
  if (onboardingDismissed.value) return false
  const ungroupedCount = projects.value.filter(p => !p.group).length
  return ungroupedCount >= 10
})

/** Track if onboarding was dismissed. */
const onboardingDismissed = ref(false)
```

Updated `sortedProjects` computed:

```typescript
const sortedProjects = computed(() => {
  return [...projects.value]
    .filter(p => showHidden.value || !p.hidden)
    .sort((a, b) => {
      // Group comparison: ungrouped (null) goes last
      if (a.group !== b.group) {
        if (a.group === null) return 1
        if (b.group === null) return -1
        return a.group.localeCompare(b.group)
      }
      // DEPRECATED: Pinned feature removed — projects sort by group and sort_order only.
      // Within same group: pinned first, then sort_order
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      return a.sort_order - b.sort_order
    })
})
```

---

## Error Handling

| Scenario | Error Code | Frontend Behavior |
|----------|-----------|-------------------|
| Duplicate group name | `GROUP_ALREADY_EXISTS` | Show inline error in create dialog |
| Project not found | `PROJECT_NOT_FOUND` | Log warning, no UI disruption |
| Registry save fails | `INTERNAL_ERROR` | Revert optimistic update, show error toast |
| Empty group name | `INVALID_INPUT` | Prevent submit (frontend validation) |

New `BrowserError` variants needed: `GroupAlreadyExists`, `GroupNotFound`, `InvalidInput`.

---

## Testing Strategy

| Layer | Tests |
|-------|-------|
| Rust unit tests | `create_group` creates and persists, `delete_group` ungroups projects, `rename_project` updates name, `bulk_update_projects` applies batch, `hide_project` toggles, `pin_project` toggles, error cases (duplicate group, missing project) |
| Vue component tests | Context menu opens on right-click, inline edit activates/confirms/cancels, drag events fire correctly, onboarding modal shows when condition met |
| Store tests | `sortedProjects` filters hidden, sorts pinned _(pinned: deprecated)_, actions call IPC and update local state |

---

## Decisions

| Decision | Rationale |
|----------|-----------|
| Single shared `BaseContextMenu` instance in `TheSidebar` | Avoids N context menu instances. One menu, reposition on each right-click. |
| Optimistic UI with revert on error | Instant feedback for drag-drop and context menu actions. |
| `hidden` field instead of `tracked` | The data schema doc uses `tracked`, but `hidden` is more intuitive for the UI. The boolean semantics are inverted (`tracked=true` = visible, `hidden=true` = invisible). Using `hidden` here, can map to `!tracked` if schema alignment is needed later. |
| No group reorder via DnD | Roadmap says "handle via settings panel if needed." Context menu provides Collapse All and Delete. Reordering groups is rare enough. |
| Onboarding check in store computed | Reactive — if projects load asynchronously, the modal appears when the condition becomes true. |
| `BaseContextMenu` / `BaseModal` / `BaseInlineEdit` as base components | Reusable patterns per `docs/patterns/`. These will be used by Session Management (Spec B) and Command Palette (Spec C) too. |
