import { ref, computed, onScopeDispose } from 'vue'
import { defineStore } from 'pinia'

import { createLogger } from '@/utils/logger'
import { useRelocatePrompt } from '@/composables/useRelocatePrompt'
import {
  invokeListProjects,
  invokeListSessions,
  invokeUpdateProjectGroup,
  invokeUpdateProjectOrder,
  invokeCreateGroup,
  invokeRenameGroup,
  invokeDeleteGroup,
  invokeReorderGroups,
  invokeRenameProject,
  invokeHideProject,
  invokeBulkUpdateProjects,
  invokeUpdateSortPreference,
  invokeUpdateGroupAppearance,
  invokeArchiveProject,
  invokeRestoreProject,
  invokeDeleteProject,
  invokeRelocateProject,
  invokeListStaleProjects,
  onProjectsUpdated,
} from '@/ipc/browser'
import type { ProjectRecord, ProjectBulkUpdate, GroupRecord, SessionMeta } from '@/types/browser'

/**
 * Browser store — manages project/session discovery and selection state.
 *
 * Loads projects from the backend registry, lazily loads sessions per project,
 * and manages the session preview selection lifecycle.
 */
export const useBrowserStore = defineStore('browser', () => {
  const log = createLogger('stores:useBrowserStore')

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------

  /** All registered projects (converted from HashMap to array on load). */
  const projects = ref<ProjectRecord[]>([])
  /** User-defined groups (converted from HashMap to array on load). */
  const groups = ref<GroupRecord[]>([])
  /** Sessions per project ID (lazy-loaded). */
  const sessions = ref<Map<string, SessionMeta[]>>(new Map())
  /** Set of project IDs that are expanded in the sidebar. */
  const expandedProjects = ref<Set<string>>(new Set())
  /** Loading state flags. */
  const isLoadingProjects = ref(false)
  const isLoadingSessions = ref<Map<string, boolean>>(new Map())

  /** Last error encountered. */
  const error = ref<string | null>(null)

  /** Whether to show hidden projects in the sidebar. */
  const showHidden = ref(false)

  /** Whether to include archived projects in `visibleProjects`. */
  const showArchived = ref(false)

  /** Projects currently in the `Stale` lifecycle state (populated on demand). */
  const staleProjects = ref<ProjectRecord[]>([])

  /** Count of newly discovered projects (tracked=false, group_id=null). */
  const newProjectCount = ref(0)

  /** Group collapse state (persisted in store, not component-local). */
  const collapsedGroups = ref<Set<string>>(new Set())

  // -------------------------------------------------------------------------
  // Computed
  // -------------------------------------------------------------------------

  /** Projects filtered (hidden) and sorted by group, then sort_order. */
  const sortedProjects = computed(() => {
    return [...projects.value]
      .filter((p) => showHidden.value || !p.hidden)
      .sort((a, b) => {
        // Group comparison: ungrouped (null) goes last
        if (a.group_id !== b.group_id) {
          if (a.group_id === null) return 1
          if (b.group_id === null) return -1
          return a.group_id.localeCompare(b.group_id)
        }
        return a.sort_order - b.sort_order
      })
  })

  /**
   * Projects with archived records filtered out by default.
   *
   * Drives the default sidebar view. Toggle `showArchived` to include them.
   * A record is considered archived if either `record.archived === true` or
   * its computed `state === 'archived'` (defensive — they should agree).
   */
  const visibleProjects = computed(() => {
    if (showArchived.value) return projects.value
    return projects.value.filter((p) => !p.archived && p.state !== 'archived')
  })

  /** Count of hidden projects. */
  const hiddenCount = computed(() => projects.value.filter((p) => p.hidden).length)

  /** Groups sorted by sort_order. */
  const sortedGroups = computed(() => {
    return [...groups.value].sort((a, b) => a.sort_order - b.sort_order)
  })

  // -------------------------------------------------------------------------
  // Event subscriptions
  // -------------------------------------------------------------------------

  let unlistenProjectsUpdated: (() => void) | null = null

  async function setupListeners() {
    unlistenProjectsUpdated = await onProjectsUpdated((data) => {
      log.info('background discovery complete', {
        projectCount: data.project_count,
      })
      // Refresh the project list
      void loadProjects()
    })
  }

  function teardownListeners() {
    unlistenProjectsUpdated?.()
    unlistenProjectsUpdated = null
  }

  // Start listening immediately
  setupListeners()

  onScopeDispose(() => {
    teardownListeners()
  })

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  /** Load all projects from the registry. */
  async function loadProjects() {
    isLoadingProjects.value = true
    error.value = null

    try {
      const file = await invokeListProjects()
      // Convert HashMap (Record) to arrays for reactive iteration
      projects.value = Object.values(file.projects)
      groups.value = Object.values(file.groups)
      // Calculate new project count: tracked=false AND ungrouped
      newProjectCount.value = projects.value.filter((p) => !p.tracked && !p.group_id).length
      log.info('loaded projects', { count: projects.value.length })
      // Detect possible cross-drive relocations: any existing Offline/Stale
      // record sharing at least one slug with a newly-discovered Active
      // record. Never auto-applies — user confirms via the prompt UI.
      useRelocatePrompt().detect(projects.value)
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to load projects', { error: error.value })
    } finally {
      isLoadingProjects.value = false
    }
  }

  /** Load sessions for a specific project. */
  async function loadSessions(projectId: string) {
    isLoadingSessions.value.set(projectId, true)
    error.value = null

    try {
      const result = await invokeListSessions(projectId)
      sessions.value.set(projectId, result)
      log.info('loaded sessions', { projectId, count: result.length })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to load sessions', {
        projectId,
        error: error.value,
      })
    } finally {
      isLoadingSessions.value.set(projectId, false)
    }
  }

  /** Refresh sessions for all currently expanded projects. */
  function refreshExpandedSessions() {
    for (const projectId of expandedProjects.value) {
      void loadSessions(projectId)
    }
  }

  /** Toggle a project's expanded state in the sidebar. */
  function toggleProject(projectId: string) {
    if (expandedProjects.value.has(projectId)) {
      expandedProjects.value.delete(projectId)
    } else {
      expandedProjects.value.add(projectId)
      // Always reload sessions on expand to reflect latest state on disk
      void loadSessions(projectId)
    }
  }

  /** Update a project's group assignment by group ID. */
  async function updateGroup(projectId: string, groupId: string | null) {
    try {
      await invokeUpdateProjectGroup(projectId, groupId)
      // Update local state
      const project = projects.value.find((p) => p.id === projectId)
      if (project) {
        project.group_id = groupId
      }
      log.info('updated project group', { projectId, groupId })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to update project group', {
        projectId,
        error: error.value,
      })
    }
  }

  /** Update a project's sort order within its group. */
  async function updateOrder(projectId: string, sortOrder: number) {
    try {
      await invokeUpdateProjectOrder(projectId, sortOrder)
      // Update local state
      const project = projects.value.find((p) => p.id === projectId)
      if (project) {
        project.sort_order = sortOrder
      }
      log.info('updated project sort order', { projectId, sortOrder })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to update project sort order', {
        projectId,
        error: error.value,
      })
    }
  }

  // -------------------------------------------------------------------------
  // Group management actions
  // -------------------------------------------------------------------------

  /** Create a new group. Returns the created GroupRecord with ID. */
  async function createGroup(name: string) {
    try {
      const group = await invokeCreateGroup(name)
      // Reload from backend to get consistent state (backend emits
      // projects_updated which also triggers loadProjects, but we
      // reload eagerly to avoid a visual gap).
      await loadProjects()
      log.info('created group', { name, id: group.id })
      return group
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to create group', { name, error: error.value })
      return null
    }
  }

  /** Rename a group by ID. */
  async function renameGroup(groupId: string, newName: string) {
    try {
      await invokeRenameGroup(groupId, newName)
      // Update local state
      const group = groups.value.find((g) => g.id === groupId)
      if (group) group.name = newName
      // Note: project group_id references are stable, no need to update them
      log.info('renamed group', { groupId, newName })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to rename group', { groupId, error: error.value })
    }
  }

  /** Delete a group by ID, moving all its projects to ungrouped. */
  async function deleteGroup(groupId: string) {
    try {
      await invokeDeleteGroup(groupId)
      // Update local state
      groups.value = groups.value.filter((g) => g.id !== groupId)
      for (const project of projects.value) {
        if (project.group_id === groupId) project.group_id = null
      }
      log.info('deleted group', { groupId })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to delete group', { groupId, error: error.value })
    }
  }

  /** Reorder groups by providing the new ordered list of group IDs. */
  async function reorderGroups(orderedIds: string[]) {
    // Optimistic update: reassign sort_order based on array index
    for (let i = 0; i < orderedIds.length; i++) {
      const group = groups.value.find((g) => g.id === orderedIds[i])
      if (group) group.sort_order = i
    }

    try {
      await invokeReorderGroups(orderedIds)
      log.info('reordered groups', { count: orderedIds.length })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to reorder groups, reloading from backend', {
        error: error.value,
      })
      // Rollback: reload from backend to restore consistent state
      await loadProjects()
    }
  }

  /** Update a group's badge appearance (icon and/or custom initials). */
  async function updateGroupAppearance(
    groupId: string,
    icon: string | null,
    initials: string | null,
  ) {
    // Optimistic update: apply changes to local state immediately
    const group = groups.value.find((g) => g.id === groupId)
    const previousIcon = group?.icon ?? null
    const previousInitials = group?.initials ?? null
    if (group) {
      group.icon = icon
      group.initials = initials
    }

    try {
      await invokeUpdateGroupAppearance(groupId, icon, initials)
      log.info('updated group appearance', { groupId, icon, initials })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to update group appearance, rolling back', {
        groupId,
        error: error.value,
      })
      // Rollback: reload from backend to restore consistent state
      await loadProjects()
    }
  }

  // -------------------------------------------------------------------------
  // Project management actions
  // -------------------------------------------------------------------------

  /** Rename a project's display name. */
  async function renameProject(projectId: string, displayName: string) {
    try {
      await invokeRenameProject(projectId, displayName)
      const project = projects.value.find((p) => p.id === projectId)
      if (project) {
        if (displayName.trim() === '') {
          // Revert to default: last path segment
          const segments = project.path.split(/[/\\]/).filter(Boolean)
          project.display_name = segments[segments.length - 1] || project.path
        } else {
          project.display_name = displayName
        }
      }
      log.info('renamed project', { projectId, displayName })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to rename project', {
        projectId,
        error: error.value,
      })
    }
  }

  /** Toggle a project's hidden state. */
  async function hideProject(projectId: string, hidden: boolean) {
    try {
      await invokeHideProject(projectId, hidden)
      const project = projects.value.find((p) => p.id === projectId)
      if (project) project.hidden = hidden
      log.info('updated project hidden state', { projectId, hidden })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to hide project', {
        projectId,
        error: error.value,
      })
    }
  }

  /** Move a project to a group with optional sort order. */
  async function moveProject(projectId: string, groupId: string | null, sortOrder?: number) {
    try {
      await invokeUpdateProjectGroup(projectId, groupId)
      if (sortOrder !== undefined) {
        await invokeUpdateProjectOrder(projectId, sortOrder)
      }
      const project = projects.value.find((p) => p.id === projectId)
      if (project) {
        project.group_id = groupId
        if (sortOrder !== undefined) project.sort_order = sortOrder
      }
      log.info('moved project', { projectId, groupId, sortOrder })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to move project', {
        projectId,
        error: error.value,
      })
    }
  }

  /** Bulk update projects (onboarding). */
  async function bulkUpdateProjects(updates: ProjectBulkUpdate[]) {
    try {
      await invokeBulkUpdateProjects(updates)
      // Reload from backend to get consistent state
      await loadProjects()
      log.info('bulk updated projects', { count: updates.length })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to bulk update projects', { error: error.value })
    }
  }

  /** Toggle show/hide hidden projects. */
  function toggleShowHidden() {
    showHidden.value = !showHidden.value
  }

  /** Toggle inclusion of archived projects in `visibleProjects`. */
  function toggleShowArchived() {
    showArchived.value = !showArchived.value
  }

  // -------------------------------------------------------------------------
  // Lifecycle actions (archive / restore / delete / relocate / stale)
  // -------------------------------------------------------------------------

  /**
   * Archive a project — sets `archived = true` and bumps state to `'archived'`
   * optimistically, then persists via IPC. Rolls back on failure.
   */
  async function archiveProject(projectId: string) {
    const project = projects.value.find((p) => p.id === projectId)
    if (!project) {
      log.warn('archiveProject: project not found', { projectId })
      return
    }
    const previousArchived = project.archived
    const previousState = project.state
    // Optimistic update
    project.archived = true
    project.state = 'archived'

    try {
      await invokeArchiveProject(projectId)
      log.info('archived project', { projectId })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to archive project, rolling back', {
        projectId,
        error: error.value,
      })
      project.archived = previousArchived
      project.state = previousState
    }
  }

  /**
   * Restore an archived project — sets `archived = false` optimistically,
   * then persists via IPC. Rolls back on failure. The backend recomputes
   * the lifecycle `state` on its next load; we optimistically set `'active'`.
   */
  async function restoreProject(projectId: string) {
    const project = projects.value.find((p) => p.id === projectId)
    if (!project) {
      log.warn('restoreProject: project not found', { projectId })
      return
    }
    const previousArchived = project.archived
    const previousState = project.state
    // Optimistic update
    project.archived = false
    project.state = 'active'

    try {
      await invokeRestoreProject(projectId)
      log.info('restored project', { projectId })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to restore project, rolling back', {
        projectId,
        error: error.value,
      })
      project.archived = previousArchived
      project.state = previousState
    }
  }

  /**
   * Delete a project from the Claudius registry.
   *
   * Optimistically removes the record from local state. On failure, reloads
   * from the backend to restore consistent state (simplest reliable rollback).
   */
  async function deleteProject(projectId: string) {
    const previousProjects = projects.value
    // Optimistic removal
    projects.value = projects.value.filter((p) => p.id !== projectId)

    try {
      await invokeDeleteProject(projectId)
      log.info('deleted project', { projectId })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to delete project, restoring', {
        projectId,
        error: error.value,
      })
      projects.value = previousProjects
    }
  }

  /**
   * Relocate a project — transfers metadata from an Offline/Stale record into
   * a new canonical-path record, then archives the old record. Server-side
   * metadata transfer is too complex to mirror client-side, so no optimistic
   * update — refetch on success to sync state.
   */
  async function relocateProject(oldId: string, newId: string) {
    try {
      await invokeRelocateProject(oldId, newId)
      await loadProjects()
      log.info('relocated project', { oldId, newId })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to relocate project', {
        oldId,
        newId,
        error: error.value,
      })
    }
  }

  /**
   * Fetch projects currently in the `Stale` lifecycle state from the backend
   * and populate `staleProjects`. Used by the cleanup modal.
   */
  async function fetchStaleProjects() {
    try {
      const result = await invokeListStaleProjects()
      staleProjects.value = result
      log.info('fetched stale projects', { count: result.length })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to fetch stale projects', { error: error.value })
    }
  }

  /** Get all sessions for a project, sorted by preference. */
  function getActiveSessions(projectId: string): SessionMeta[] {
    const allSessions = sessions.value.get(projectId) ?? []
    return sortSessions(allSessions, getSortPreference(projectId))
  }

  // -------------------------------------------------------------------------
  // Session sort actions
  // -------------------------------------------------------------------------

  /** Get the sort preference for a project. */
  function getSortPreference(projectId: string): string {
    const project = projects.value.find((p) => p.id === projectId)
    return project?.sort_preference ?? 'recent'
  }

  /** Update a project's session sort preference. */
  async function updateSortPreference(projectId: string, preference: string) {
    try {
      await invokeUpdateSortPreference(projectId, preference)
      const project = projects.value.find((p) => p.id === projectId)
      if (project) {
        project.sort_preference = preference
      }
      log.info('updated sort preference', { projectId, preference })
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      log.error('failed to update sort preference', {
        projectId,
        error: error.value,
      })
    }
  }

  /** Sort sessions by the given preference. */
  function sortSessions(sessionList: SessionMeta[], preference: string): SessionMeta[] {
    const sorted = [...sessionList]
    switch (preference) {
      case 'oldest':
        sorted.sort((a, b) => new Date(a.modified_at).getTime() - new Date(b.modified_at).getTime())
        break
      case 'messages':
        sorted.sort((a, b) => b.message_count - a.message_count)
        break
      case 'branch':
        sorted.sort((a, b) => {
          const branchA = a.git_branch ?? ''
          const branchB = b.git_branch ?? ''
          // No branch goes last
          if (!branchA && branchB) return 1
          if (branchA && !branchB) return -1
          const cmp = branchA.localeCompare(branchB, undefined, {
            sensitivity: 'base',
          })
          if (cmp !== 0) return cmp
          // Within same branch: most recent first
          return new Date(b.modified_at).getTime() - new Date(a.modified_at).getTime()
        })
        break
      case 'recent':
      default:
        sorted.sort((a, b) => new Date(b.modified_at).getTime() - new Date(a.modified_at).getTime())
        break
    }
    return sorted
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /** Find a group by ID. */
  function findGroupById(groupId: string): GroupRecord | undefined {
    return groups.value.find((g) => g.id === groupId)
  }

  /** Get the display name for a group ID. */
  function getGroupName(groupId: string | null): string {
    if (!groupId) return 'Ungrouped'
    const group = findGroupById(groupId)
    return group?.name ?? groupId
  }

  /** Clear the "N new" badge count. */
  function clearNewBadge() {
    newProjectCount.value = 0
  }

  /** Find a session by ID across all loaded projects. */
  function findSessionById(sessionId: string): SessionMeta | null {
    for (const [, sessionList] of sessions.value) {
      const found = sessionList.find((s) => s.id === sessionId)
      if (found) return found
    }
    return null
  }

  /** Toggle a group's collapsed state. */
  function toggleGroupCollapsed(groupId: string) {
    if (collapsedGroups.value.has(groupId)) {
      collapsedGroups.value.delete(groupId)
    } else {
      collapsedGroups.value.add(groupId)
    }
  }

  return {
    // State
    projects,
    groups,
    sessions,
    expandedProjects,
    isLoadingProjects,
    isLoadingSessions,
    error,
    showHidden,
    showArchived,
    staleProjects,
    newProjectCount,
    collapsedGroups,
    // Computed
    sortedProjects,
    visibleProjects,
    sortedGroups,
    hiddenCount,
    // Actions
    loadProjects,
    loadSessions,
    refreshExpandedSessions,
    toggleProject,
    updateGroup,
    updateOrder,
    createGroup,
    renameGroup,
    deleteGroup,
    reorderGroups,
    updateGroupAppearance,
    renameProject,
    hideProject,
    moveProject,
    bulkUpdateProjects,
    toggleShowHidden,
    toggleShowArchived,
    archiveProject,
    restoreProject,
    deleteProject,
    relocateProject,
    fetchStaleProjects,
    clearNewBadge,
    toggleGroupCollapsed,
    getActiveSessions,
    // Sort actions
    getSortPreference,
    updateSortPreference,
    sortSessions,
    // Helpers
    findGroupById,
    getGroupName,
    // Session lookup
    findSessionById,
  }
})
