# Project Management — Requirements

> **Spec:** `specs/20260308-project-management/`
> **Phase:** 1.3a (from `docs/roadmaps/project-session-ux/roadmap.md`, Spec A)
> **Estimate:** ~27 SP
> **Status:** Draft

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| UX Requirements | `docs/ux/project-session-ux.md` | Full interaction design, locked features, user journeys |
| Sub-Roadmap | `docs/roadmaps/project-session-ux/roadmap.md` | Spec A scope, dependencies, SP estimates |
| Data Schemas | `docs/reference/claudius-data-schemas.md` | `projects.json` schema with groups, tracked, timestamps |
| Persistence Layer | `docs/architecture/persistence-layer.md` | Atomic writes, traits, concurrency |
| Accessibility | `docs/standards/accessibility.md` | ARIA, focus, keyboard nav requirements |
| Coding Standards | `docs/standards.md` | Module boundaries, naming, patterns |
| Context Menu Pattern | `docs/patterns/vue-context-menu.vue` | Submenu, keyboard nav, ARIA |
| Modal Pattern | `docs/patterns/vue-modal.vue` | Focus trap, teleport, transitions |
| Drag-Drop Pattern | `docs/patterns/vue-drag-drop.ts` | HTML5 DnD composable |
| ADR-010 | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for Claude data |
| ADR-011 | `docs/adr/011-claudius-user-data-directory.md` | `.claudius/` directory, projects.json |
| ADR-009 | `docs/adr/009-web-portability.md` | Traits in core, no Tauri in claudius-core |

---

## Overview

The project browser sidebar currently shows auto-discovered projects in a flat list with basic grouping scaffolding. This spec adds the project management layer: creating/renaming/deleting groups, moving projects between groups via context menu and drag-and-drop, renaming projects, hiding projects, pinning projects, and a first-launch onboarding flow for bulk organization.

> **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.

**User pain point:** A user with 47 auto-discovered projects sees a wall of ungrouped items. There's no way to organize, rename, hide, or bulk-manage them. The context menu handler is a no-op stub.

---

## User Stories

### US-1: Project Grouping via Context Menu

**As** a multi-project developer,
**I want** to right-click a project and move it to a group (existing or new),
**so that** I can organize my sidebar into meaningful categories.

**Acceptance Criteria:**
- Right-clicking a project shows a context menu with: Rename, Move to group (submenu), Pin to top, Hide project, Copy path
  > **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.
- "Move to group" submenu lists all existing groups plus "+ New group..." option
- Selecting a group moves the project and persists to `projects.json`
- Selecting "+ New group..." prompts for a name, creates the group, and assigns the project
- The project visually moves to the target group immediately (optimistic update)

### US-2: Group Management

**As** a user organizing my workspace,
**I want** to create, rename, and delete groups,
**so that** I can maintain my organizational structure over time.

**Acceptance Criteria:**
- Right-clicking a group header shows a context menu with: Rename group, Delete group, Collapse all projects
- Deleting a group moves all its projects to "Other" (ungrouped)
- Renaming a group updates inline (no modal) — Enter to confirm, Escape to cancel
- Group CRUD persisted to `projects.json`
- Groups sort by `sort_order` field; new groups get `max(sort_order) + 1`

### US-3: Project Rename

**As** a user,
**I want** to set a custom display name for a project,
**so that** slug-based names like "C--Development-claudius" become readable.

**Acceptance Criteria:**
- "Rename" in the context menu activates inline editing on the project name
- Double-click on the project name also activates inline editing
- Enter confirms, Escape cancels, click-outside confirms
- Display name persisted to `projects.json`
- Empty name reverts to the default (last path segment)

### US-4: Project Drag-and-Drop

**As** a user,
**I want** to drag projects between groups and reorder within groups,
**so that** I can organize spatially without menus.

**Acceptance Criteria:**
- Projects are draggable (`draggable="true"`)
- Group headers and the "Other" section are drop targets
- Drop indicator: blue line shows insertion point during drag
- Dragging a project to a different group moves it (updates `group` field)
- Dragging within the same group reorders it (updates `sort_order` fields)
- Drag source is visually ghosted during drag
- All changes persisted to `projects.json`
- Invalid drops (e.g., onto sessions) show "not-allowed" cursor

### US-5: Hide / Show Projects

**As** a user with many noise projects (temp dirs, one-off CLI usage),
**I want** to hide projects I don't care about,
**so that** my sidebar stays clean.

**Acceptance Criteria:**
- "Hide project" in context menu sets `hidden: true` on the project
- Hidden projects are excluded from the sidebar unless "Show hidden" is toggled on
- "Show hidden" toggle at the bottom of the sidebar reveals hidden projects (grayed out)
- Hidden projects can be un-hidden via context menu ("Show project")
- Hidden state persisted to `projects.json`

### US-6: Pin to Top

> **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.

**As** a user with a frequently-used project,
**I want** to pin it to the top of its group,
**so that** it's always visible without scrolling.

**Acceptance Criteria:**
- "Pin to top" in context menu sets `pinned: true` and gives `sort_order = -1`
- Pinned projects appear above non-pinned projects in their group
- Pinned projects have a subtle visual indicator (dimmed pin icon or different text weight)
- "Unpin" available in context menu for pinned projects
- Pin state persisted to `projects.json`

### US-7: First-Launch Onboarding

**As** a new user with 10+ ungrouped projects,
**I want** a bulk organize panel on first launch,
**so that** I can quickly categorize my projects without right-clicking each one.

**Acceptance Criteria:**
- On first launch, if 10+ ungrouped (no group assigned) projects exist, show an onboarding modal
- Modal contains: project list with checkboxes, editable display names, group dropdown per project, "tracked" toggle
- "Organize & Import" button commits all assignments in one batch
- "Skip" button closes the modal (all projects remain ungrouped, tracked)
- Modal only shows once (persisted flag in `projects.json` or `preferences.json`)
- Projects not checked are marked as hidden (not tracked)

### US-8: Backend CRUD for Groups

**As** the system,
**I want** Tauri commands for group CRUD operations,
**so that** the frontend can manage groups through the IPC layer.

**Acceptance Criteria:**
- `create_group(name)` — creates a new group, returns the created GroupEntry
- `rename_group(group_name, new_name)` — renames a group
- `delete_group(group_name)` — deletes a group, ungroups all its projects
- `reorder_groups(group_names_in_order)` — bulk reorder groups
- All commands use atomic write to `projects.json`
- All commands return appropriate errors for invalid state (duplicate names, etc.)

### US-9: Backend Project Updates

**As** the system,
**I want** Tauri commands for project metadata updates,
**so that** rename, hide, pin, and bulk import work through the IPC layer.
> **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.

**Acceptance Criteria:**
- `rename_project(project_id, display_name)` — updates display name
- `hide_project(project_id, hidden)` — toggles hidden state
- `pin_project(project_id, pinned)` — toggles pin state _(deprecated — see note on US-6)_
- `move_project(project_id, group, sort_order)` — moves and reorders in one call
- `bulk_update_projects(updates[])` — batch update for onboarding (group, display_name, hidden per project)
- Existing `update_project_group` and `update_project_order` commands still work

---

## Scope

### In Scope

- Project context menu with full submenu (Rename, Move to group, Pin, Hide, Copy path)
- Group context menu (Rename, Delete, Collapse all)
- Inline rename for projects and groups
- Drag-and-drop: project between groups, reorder within groups
- Hidden projects toggle
- Pin to top within group _(deprecated)_
  > **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.
- First-launch onboarding modal for bulk organization
- Backend Tauri commands for all CRUD operations
- IPC wrappers for all new commands
- Browser store extensions for new state (hidden toggle, pin, inline edit)
- Persistence: all state in `projects.json` via `ProjectRegistry` trait

### Out of Scope

- Session management (archive, multi-select, sort) — Spec B
- Command palette (Ctrl+P) — Spec C
- Sidebar search/filter — Spec C
- Group reordering via drag-and-drop (handle via context menu reorder)
- Keyboard navigation in sidebar (arrow keys) — Spec D
- Tabbed sessions — Phase 2
- Theme customization — Phase 3+

---

## Data Model Changes

The current `ProjectEntry` and `GroupEntry` types need extensions:

**`ProjectEntry` additions:**
- `hidden: bool` — whether the project is hidden from the sidebar
- `pinned: bool` — whether the project is pinned to the top of its group
  > **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.

**`GroupEntry` additions:**
- None — existing fields (name, sort_order, collapsed) are sufficient

**Note:** The `claudius-data-schemas.md` reference doc defines a more complete schema with `tracked`, `created_at`, `updated_at`, HashMap-based storage, and `version` field. The current Rust types use Vec-based storage without timestamps. This spec adds `hidden` and `pinned` to the existing types. _(Note: `pinned` is now deprecated — see US-6.)_ The full schema migration (Vec -> HashMap, adding version/timestamps) is deferred — that's a cross-cutting refactor, not a feature concern.

---

## Non-Functional Requirements

- **Performance:** Context menu opens in < 50ms. Drag-and-drop reorder persists in < 100ms.
- **Persistence:** All changes use atomic write (temp file + rename) per existing pattern.
- **Accessibility:** Context menus follow `vue-context-menu.vue` pattern (ARIA roles, keyboard nav). Modal follows `vue-modal.vue` pattern (focus trap, Escape to close).
- **Error handling:** Failed saves show a toast/banner error, don't crash. Optimistic UI reverts on failure.
- **Web portability:** No Tauri imports in `claudius-core` (ADR-009). All traits in `core/`, all impls in `features/`.
