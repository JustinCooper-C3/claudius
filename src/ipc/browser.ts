import { listen, type UnlistenFn } from '@tauri-apps/api/event'

import { typedInvoke } from './invoke'
import type {
  GroupRecord,
  ProjectBulkUpdate,
  ProjectRecord,
  ProjectsFile,
  SessionMeta,
  SessionMessage,
  SessionPage,
} from '../types/browser'
import type { TaskFile } from '../types/todo'

// ---------------------------------------------------------------------------
// Event name constants — must match src-tauri/src/events/mod.rs
// ---------------------------------------------------------------------------

const BROWSER_PROJECTS_UPDATED = 'claudius:browser:projects-updated'

// ---------------------------------------------------------------------------
// Command wrappers — never use raw invoke()
// ---------------------------------------------------------------------------

/**
 * List all discovered projects with user customizations.
 *
 * Returns the v1 projects file including version, projects map, and groups map.
 *
 * Rust command: `list_projects`
 */
export async function invokeListProjects(): Promise<ProjectsFile> {
  return typedInvoke<ProjectsFile>('list_projects')
}

/**
 * List sessions for a specific project.
 *
 * Scans all config directories for JSONL session files and returns
 * metadata sorted by most recent first.
 *
 * Rust command: `list_sessions`
 */
export async function invokeListSessions(projectId: string): Promise<SessionMeta[]> {
  return typedInvoke<SessionMeta[]>('list_sessions', {
    projectId,
  })
}

/**
 * Load a full session for preview.
 *
 * Parses the JSONL file and returns all displayable messages.
 *
 * Rust command: `load_session`
 */
export async function invokeLoadSession(
  sessionId: string,
  filePath: string,
): Promise<SessionMessage[]> {
  return typedInvoke<SessionMessage[]>('load_session', {
    sessionId,
    filePath,
  })
}

/**
 * Load a paginated slice of a session for preview.
 *
 * Uses tail-based pagination: `offset=0` returns the newest messages.
 * When both `offset` and `limit` are omitted, returns all messages.
 *
 * Rust command: `load_session_page`
 */
export async function invokeLoadSessionPage(
  sessionId: string,
  filePath: string,
  offset?: number,
  limit?: number,
): Promise<SessionPage> {
  return typedInvoke<SessionPage>('load_session_page', {
    sessionId,
    filePath,
    offset: offset ?? null,
    limit: limit ?? null,
  })
}

/**
 * Update a project's group assignment.
 *
 * Pass `null` to remove from all groups (move to "Other").
 *
 * Rust command: `update_project_group`
 */
export async function invokeUpdateProjectGroup(
  projectId: string,
  groupId: string | null,
): Promise<void> {
  return typedInvoke<void>('update_project_group', {
    projectId,
    groupId,
  })
}

/**
 * Update a project's sort order within its group.
 *
 * Rust command: `update_project_order`
 */
export async function invokeUpdateProjectOrder(
  projectId: string,
  sortOrder: number,
): Promise<void> {
  return typedInvoke<void>('update_project_order', {
    projectId,
    sortOrder,
  })
}

// ---------------------------------------------------------------------------
// Group CRUD wrappers
// ---------------------------------------------------------------------------

/**
 * Create a new project group.
 *
 * Returns the created group record with auto-generated ID and sort order.
 *
 * Rust command: `create_group`
 */
export async function invokeCreateGroup(name: string): Promise<GroupRecord> {
  return typedInvoke<GroupRecord>('create_group', { name })
}

/**
 * Rename a project group.
 *
 * Takes the group ID (stable) and new display name.
 *
 * Rust command: `rename_group`
 */
export async function invokeRenameGroup(groupId: string, newName: string): Promise<void> {
  return typedInvoke<void>('rename_group', {
    groupId,
    newName,
  })
}

/**
 * Delete a project group.
 *
 * All projects in the group are moved to ungrouped ("Other").
 *
 * Rust command: `delete_group`
 */
export async function invokeDeleteGroup(groupId: string): Promise<void> {
  return typedInvoke<void>('delete_group', { groupId })
}

/**
 * Reorder groups by providing the complete ordered list of group IDs.
 *
 * Each group's sort_order is set to its index in the array.
 *
 * Rust command: `reorder_groups`
 */
export async function invokeReorderGroups(groupIds: string[]): Promise<void> {
  return typedInvoke<void>('reorder_groups', { groupIds })
}

// ---------------------------------------------------------------------------
// Project update wrappers
// ---------------------------------------------------------------------------

/**
 * Rename a project's display name.
 *
 * Pass empty string to revert to default (last path segment).
 *
 * Rust command: `rename_project`
 */
export async function invokeRenameProject(projectId: string, displayName: string): Promise<void> {
  return typedInvoke<void>('rename_project', {
    projectId,
    displayName,
  })
}

/**
 * Toggle a project's hidden state.
 *
 * Rust command: `hide_project`
 */
export async function invokeHideProject(projectId: string, hidden: boolean): Promise<void> {
  return typedInvoke<void>('hide_project', {
    projectId,
    hidden,
  })
}

/**
 * Bulk update multiple projects at once.
 *
 * Used by the onboarding modal for batch changes.
 *
 * Rust command: `bulk_update_projects`
 */
export async function invokeBulkUpdateProjects(updates: ProjectBulkUpdate[]): Promise<void> {
  return typedInvoke<void>('bulk_update_projects', { updates })
}

/**
 * Archive a project — sets `archived = true`.
 *
 * Archived projects are hidden from the default sidebar view but remain in
 * the registry. Restore via `invokeRestoreProject`.
 *
 * Rust command: `archive_project`
 */
export async function invokeArchiveProject(projectId: string): Promise<void> {
  return typedInvoke<void>('archive_project', { projectId })
}

/**
 * Restore an archived project — sets `archived = false`.
 *
 * Rust command: `restore_project`
 */
export async function invokeRestoreProject(projectId: string): Promise<void> {
  return typedInvoke<void>('restore_project', { projectId })
}

/**
 * Delete a project from the Claudius registry.
 *
 * Only removes the registry entry — never touches `~/.claude/` data (ADR-010).
 * The project may reappear on the next discovery pass if the on-disk JSONL
 * sessions still exist.
 *
 * Rust command: `delete_project`
 */
export async function invokeDeleteProject(projectId: string): Promise<void> {
  return typedInvoke<void>('delete_project', { projectId })
}

/**
 * Relocate a project — transfer metadata (group, display name, hidden, sort,
 * created_at) and pointers (slugs, config_dirs) from an Offline/Stale record
 * into a new canonical-path record, then archive the old record.
 *
 * Must only be called after explicit user confirmation (per R-003.3).
 *
 * Rust command: `relocate_project`
 */
export async function invokeRelocateProject(
  oldProjectId: string,
  newProjectId: string,
): Promise<void> {
  return typedInvoke<void>('relocate_project', {
    oldProjectId,
    newProjectId,
  })
}

/**
 * List projects currently in the `Stale` lifecycle state, ordered oldest
 * (by `last_seen_at`) first. Active, Offline, and Archived records are
 * excluded. Used by the cleanup modal.
 *
 * Rust command: `list_stale_projects`
 */
export async function invokeListStaleProjects(): Promise<ProjectRecord[]> {
  return typedInvoke<ProjectRecord[]>('list_stale_projects')
}

/**
 * Update a project's session sort preference.
 *
 * Valid values: "recent", "oldest", "messages", "branch".
 *
 * Rust command: `update_sort_preference`
 */
export async function invokeUpdateSortPreference(
  projectId: string,
  sortPreference: string,
): Promise<void> {
  return typedInvoke<void>('update_sort_preference', {
    projectId,
    sortPreference,
  })
}

/**
 * Update a group's badge appearance (icon and/or custom initials).
 *
 * Pass `null` for either field to clear it (reverts to auto-derived).
 *
 * Rust command: `update_group_appearance`
 */
export async function invokeUpdateGroupAppearance(
  groupId: string,
  icon: string | null,
  initials: string | null,
): Promise<void> {
  return typedInvoke<void>('update_group_appearance', {
    groupId,
    icon,
    initials,
  })
}

// ---------------------------------------------------------------------------
// Event listeners
// ---------------------------------------------------------------------------

/** Payload for the browser projects updated event. */
export interface BrowserProjectsUpdatedPayload {
  project_count: number
}

/**
 * Read task files from Claude Code's tasks/<session-id>/ directory.
 * Returns the full task data including subjects, descriptions, and blockers.
 */
export async function invokeReadTasks(sessionId: string, configDir: string): Promise<TaskFile[]> {
  return typedInvoke<TaskFile[]>('read_tasks', { sessionId, configDir })
}

/**
 * Listen for background project discovery completion.
 *
 * Emitted once when the background migration/discovery finishes on startup.
 * Returns an unlisten function to stop listening.
 */
export async function onProjectsUpdated(
  callback: (data: BrowserProjectsUpdatedPayload) => void,
): Promise<UnlistenFn> {
  return listen<BrowserProjectsUpdatedPayload>(BROWSER_PROJECTS_UPDATED, (e) => {
    callback(e.payload)
  })
}
