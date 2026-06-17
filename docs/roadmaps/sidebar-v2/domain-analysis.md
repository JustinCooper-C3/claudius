# Sidebar V2 — Domain Analysis

> Technical deep-dive for spec writers. Maps the architectural boundaries, entity relationships, data flows, and file placement for the sidebar rebuild.

---

## Domain Map

```
+---------------------+       +---------------------+
|   Sidebar Shell     |       |   useBrowserStore   |
|   (new TheSidebar)  |------>|   (unchanged)       |
|                     |       |                     |
|  GroupList          |       |  projects, groups   |
|  ProjectList        |       |  sessions, archive  |
|  SessionList        |       |  selection state    |
|  SearchBar          |       |  sort prefs         |
|  ActionBar          |       +---------------------+
+---------------------+              |
        |                            | IPC calls
        | events                     v
        v                   +---------------------+
+---------------------+    |   src/ipc/browser.ts |
|   App.vue           |    |   (unchanged)        |
|   (selection flow)  |    +---------------------+
+---------------------+
```

The sidebar rebuild touches only the **view layer** (components + composables). The store and IPC layers are stable and stay as-is.

---

## Per-Domain Analysis

### Domain: Group Management (Layer 0)

**Entities:**

| Entity | Key Fields | Source |
|--------|-----------|--------|
| `GroupRecord` | `id`, `name`, `sort_order`, `collapsed` | `useBrowserStore.groups` |
| Ungrouped pseudo-group | Fixed ID `__ungrouped__`, always last | Computed in sidebar |

**Relationships:**
- A group contains 0..N projects (via `ProjectRecord.group_id`)
- Deleting a group sets all child projects' `group_id` to `null` (handled by store)

**Operations:**

| Operation | Store Action | IPC Command |
|-----------|-------------|-------------|
| List groups (sorted) | `sortedGroups` (computed) | — |
| Create group | `createGroup(name)` | `create_group` |
| Rename group | `renameGroup(groupId, name)` | `rename_group` |
| Delete group | `deleteGroup(groupId)` | `delete_group` |
| Toggle collapse | `toggleGroupCollapsed(groupId)` | — (local state) |

**New Files:**

| File | Purpose |
|------|---------|
| `src/components/sidebar/SidebarShell.vue` | Outermost sidebar container, replaces `layout/TheSidebar.vue` |
| `src/components/sidebar/GroupHeader.vue` | Single group header row (collapse, name, count, context menu) |
| `src/components/sidebar/GroupList.vue` | Renders sorted groups + ungrouped section |

### Domain: Projects (Layer 1)

**Entities:**

| Entity | Key Fields | Source |
|--------|-----------|--------|
| `ProjectRecord` | `id`, `path`, `display_name`, `group_id`, `sort_order`, `hidden`, `tracked`, `config_dirs` | `useBrowserStore.projects` |

**Relationships:**
- A project belongs to 0..1 groups (via `group_id`, null = ungrouped)
- A project has 0..N sessions (lazy-loaded via `loadSessions`)
- A project has 1..N config dirs (embedded in `ProjectRecord.config_dirs`)

**Operations:**

| Operation | Store Action | IPC Command |
|-----------|-------------|-------------|
| List projects (filtered, sorted) | `sortedProjects` (computed) | — |
| Toggle expand | `toggleProject(projectId)` | — (triggers `loadSessions`) |
| Rename | `renameProject(projectId, name)` | `rename_project` |
| Move to group | `moveProject(projectId, groupId)` | `update_project_group` + `update_project_order` |
| Hide/show | `hideProject(projectId, hidden)` | `hide_project` |
| Toggle show hidden | `toggleShowHidden()` | — (local state) |

**New Files:**

| File | Purpose |
|------|---------|
| `src/components/sidebar/ProjectRow.vue` | Single project row (name, badge, expand, running indicator) |
| `src/components/sidebar/ProjectList.vue` | Renders projects within a group (handles empty state) |

### Domain: Config Awareness (Layer 2)

**Entities:**

| Entity | Key Fields | Source |
|--------|-----------|--------|
| `ConfigDirRecord` | `path`, `project_slug`, `is_default`, `account_uuid`, `template_id` | Embedded in `ProjectRecord.config_dirs` |

**Relationships:**
- A project has 1..N config dirs
- Each session belongs to exactly 1 config dir (via `SessionMeta.config_dir`)
- Single-config projects skip config rendering entirely

**Operations:**

| Operation | Store/Component Logic | IPC Command |
|-----------|----------------------|-------------|
| Detect multi-config | `project.config_dirs.length > 1` | — |
| Group sessions by config | Filter `sessions` by `config_dir` | — |
| Select config for new session | Set `providerStore.activeConfigDir` | — |

**New Files:**

| File | Purpose |
|------|---------|
| `src/components/sidebar/ConfigSubHeader.vue` | Subtle config dir label within expanded multi-config project |

### Domain: Sessions (Layer 3)

**Entities:**

| Entity | Key Fields | Source |
|--------|-----------|--------|
| `SessionMeta` | `id`, `project_id`, `config_dir`, `file_path`, `modified_at`, `last_prompt`, `model`, `git_branch`, `message_count` | `useBrowserStore.sessions` (per project) |
| `ArchiveEntry` | `session_id`, `project_id`, `archived_at` | `useBrowserStore.archivedSessions` |

**Relationships:**
- A session belongs to exactly 1 project
- A session may be archived (tracked in `archivedSessionIds` set)
- A session may be running (tracked in `useProviderStore.runningSessions`)

**Operations:**

| Operation | Store Action | IPC Command |
|-----------|-------------|-------------|
| List active sessions | `getActiveSessions(projectId)` | — |
| List archived sessions | `getArchivedSessionMetas(projectId)` | — |
| Select for preview | `selectSession(session)` | `load_session` |
| Archive | `archiveSessions(ids, projectId)` | `archive_sessions` |
| Unarchive | `unarchiveSessions(ids, projectId)` | `unarchive_sessions` |
| Change sort | `updateSortPreference(projectId, pref)` | `update_sort_preference` |

**New Files:**

| File | Purpose |
|------|---------|
| `src/components/sidebar/SessionRow.vue` | Single session row (title, metadata, state dot) |
| `src/components/sidebar/SessionList.vue` | Renders sessions for a project, handles sort + archive section |
| `src/components/sidebar/ArchiveToggle.vue` | Collapsible archive section within a project |

### Domain: Polish (Layer 4)

**New Files:**

| File | Purpose |
|------|---------|
| `src/components/sidebar/SidebarSearchBar.vue` | Inline search input with clear button |
| `src/components/sidebar/SidebarContextMenu.vue` | Unified context menu handler (or reuse `BaseContextMenu`) |
| `src/components/sidebar/SidebarActionBar.vue` | Floating action bar for multi-select bulk ops |
| `src/composables/useSidebarV2KeyboardNav.ts` | Arrow key navigation for the new tree structure |
| `src/composables/useSidebarV2Search.ts` | Search/filter logic adapted to new component structure |

---

## Shared Types

These types are already defined and shared across domains — no changes needed:

| Type | Location | Used By |
|------|----------|---------|
| `ProjectRecord` | `src/types/browser.ts` | Groups, Projects, Sessions |
| `GroupRecord` | `src/types/browser.ts` | Groups |
| `SessionMeta` | `src/types/browser.ts` | Sessions, Selection |
| `ConfigDirRecord` | `src/types/browser.ts` | Config Awareness |
| `ArchiveEntry` | `src/types/browser.ts` | Sessions, Archive |
| `ContextMenuItem` | `src/types/ui.ts` | Context menus |

---

## Cascade Rules

| Deletion | Cascade Behavior | Handler |
|----------|-----------------|---------|
| Delete group | Projects move to ungrouped (`group_id = null`) | `useBrowserStore.deleteGroup` |
| Hide project | Project disappears from sidebar (unless "Show hidden" active) | `useBrowserStore.hideProject` |
| Archive session | Session moves from active list to archive section | `useBrowserStore.archiveSessions` |
| Clear selection | `selectedSessionId` nulled, preview dismissed | `useBrowserStore.clearSelection` |

All cascades are already handled by the store. The new sidebar components just need to react to state changes.

---

## Event / Data Flow

### Project Discovery → Sidebar Render

```
Backend: background scan completes
  → Tauri event: claudius:browser:projects-updated
  → useBrowserStore: onProjectsUpdated listener fires
  → useBrowserStore.loadProjects() (IPC: list_projects)
  → projects ref updates
  → sortedProjects computed re-evaluates
  → sidebar components re-render
```

### Session Selection → Preview

```
User clicks session row
  → SessionRow emits click
  → Parent calls useBrowserStore.selectSession(session)
  → Store sets selectedSessionId, loads messages (IPC: load_session)
  → App.vue watches selectedSessionId, shows SessionPreview
```

### Group Drag-Drop

```
User drags project to different group header
  → GroupHeader accepts drop
  → Calls useBrowserStore.moveProject(projectId, groupId)
  → Store updates local state + persists (IPC: update_project_group)
  → sortedProjects re-evaluates
  → Project appears under new group
```

### Multi-Select → Bulk Archive

```
User Ctrl+Click multiple sessions
  → SessionRow emits ctrl-click
  → Parent updates multi-select set
  → SidebarActionBar appears (selectedCount > 0)
  → User clicks "Archive"
  → Calls useBrowserStore.archiveSessions(selectedIds, projectId)
  → Sessions move to archive, selection clears
```
