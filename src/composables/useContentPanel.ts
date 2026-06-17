import { ref, computed, watch, type Ref } from 'vue'

import { useBrowserStore } from '@/stores/useBrowserStore'
import { formatRelativeAge } from '@/utils/formatRelativeAge'
import { createLogger } from '@/utils/logger'
import type { SessionMeta, ProjectRecord } from '@/types/browser'
import type { SessionStatus } from './useGroupStatus'

const log = createLogger('composables:useContentPanel')

// ---------------------------------------------------------------------------
// Shared utilities, importable outside the composable
// ---------------------------------------------------------------------------

/**
 * Resolve the execution status for a session.
 *
 * Static-idle since the headless execution backend was removed: no live
 * execution feed exists, so every session reads as idle and the ACTIVE
 * sub-section never populates. A future live feed (PTY panes / JSONL
 * tailing) will re-light real statuses through this same function.
 *
 * Exported at module level so both sidebar and workspace code can import it
 * without instantiating the full useContentPanel composable.
 */
export function getSessionStatus(_sessionId: string): SessionStatus {
  return 'idle'
}

/**
 * Resolve the lens label for a session's config dir.
 *
 * Non-default config dirs resolve to their `project_slug`; the default or an
 * unknown config dir resolves to null (no lens chip).
 *
 * Exported at module level so other surfaces (e.g., the session overview
 * card) can reuse the exact sidebar lens semantics without instantiating the
 * full useContentPanel composable.
 */
export function resolveLensLabel(session: SessionMeta, codebase: ProjectRecord): string | null {
  const configDir = codebase.config_dirs.find((cd) => cd.path === session.config_dir)
  if (!configDir || configDir.is_default) return null
  // Use the project_slug as a label for non-default config dirs
  return configDir.project_slug
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** View model for a single session row in the content panel. */
export interface SessionRowData {
  id: string
  sessionMeta: SessionMeta
  status: SessionStatus
  title: string
  codebaseName: string
  codebaseId: string
  codebasePath: string
  lensLabel: string | null
  age: string
  isDefault: boolean
}

/** A codebase section with nested ACTIVE/RECENT sub-sections. */
export interface CodebaseSection {
  codebaseId: string
  codebaseName: string
  codebasePath: string
  activeSessions: SessionRowData[]
  recentSessions: SessionRowData[]
  totalCount: number
  status: SessionStatus
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Priority map for sorting active sessions: lower = higher priority. */
const STATUS_PRIORITY: Record<SessionStatus, number> = {
  error: 0,
  running: 1,
  done: 2,
  idle: 3,
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

/**
 * Content panel logic: codebase-first section computation with nested
 * ACTIVE/RECENT sub-sections, status resolution, and lazy session loading.
 *
 * @param contextId - The selected context (group) ID from the rail.
 *                     `'__ungrouped__'` maps to projects with `group_id === null`.
 */
export function useContentPanel(contextId: Ref<string>) {
  const store = useBrowserStore()

  // -------------------------------------------------------------------------
  // Expand/collapse state for codebase groups (in-memory only, per R-004.6)
  // -------------------------------------------------------------------------

  const expandedCodebases = ref<Set<string>>(new Set())

  function toggleCodebase(codebaseId: string) {
    const next = new Set(expandedCodebases.value)
    if (next.has(codebaseId)) {
      next.delete(codebaseId)
    } else {
      next.add(codebaseId)
    }
    expandedCodebases.value = next
  }

  // -------------------------------------------------------------------------
  // Sub-section collapse state (ACTIVE open by default, RECENT collapsed)
  // -------------------------------------------------------------------------

  const collapsedActiveSections = ref<Set<string>>(new Set())
  const collapsedRecentSections = ref<Set<string>>(new Set())

  function toggleActiveSection(codebaseId: string) {
    const next = new Set(collapsedActiveSections.value)
    if (next.has(codebaseId)) {
      next.delete(codebaseId)
    } else {
      next.add(codebaseId)
    }
    collapsedActiveSections.value = next
  }

  function toggleRecentSection(codebaseId: string) {
    const next = new Set(collapsedRecentSections.value)
    if (next.has(codebaseId)) {
      next.delete(codebaseId)
    } else {
      next.add(codebaseId)
    }
    collapsedRecentSections.value = next
  }

  // -------------------------------------------------------------------------
  // Codebase (project) resolution for context
  // -------------------------------------------------------------------------

  /** Resolve contextId to the list of projects (codebases) in this context. */
  const contextCodebases = computed<ProjectRecord[]>(() => {
    if (contextId.value === '__ungrouped__') {
      return store.sortedProjects.filter((p) => p.group_id === null)
    }
    return store.sortedProjects.filter((p) => p.group_id === contextId.value)
  })

  // -------------------------------------------------------------------------
  // Map SessionMeta -> SessionRowData
  // -------------------------------------------------------------------------

  /** Check if a session's config dir is the default one. */
  function isDefaultConfigDir(session: SessionMeta, codebase: ProjectRecord): boolean {
    const configDir = codebase.config_dirs.find((cd) => cd.path === session.config_dir)
    return configDir?.is_default ?? true
  }

  /** Map a SessionMeta + codebase context to a SessionRowData view model. */
  function toSessionRowData(session: SessionMeta, codebase: ProjectRecord): SessionRowData {
    return {
      id: session.id,
      sessionMeta: session,
      status: getSessionStatus(session.id),
      title: session.custom_title || session.last_prompt || session.id,
      codebaseName: codebase.display_name,
      codebaseId: codebase.id,
      codebasePath: codebase.display_path,
      lensLabel: resolveLensLabel(session, codebase),
      age: formatRelativeAge(session.modified_at),
      isDefault: isDefaultConfigDir(session, codebase),
    }
  }

  // After v3, `project.id === project.canonical_path` — identity stays canonical
  // forward-slash form. Use `display_path` for any surface shown to the user
  // (tooltips, copy-to-clipboard, open-in-explorer) so Windows users see `\`.

  // -------------------------------------------------------------------------
  // All sessions as SessionRowData
  // -------------------------------------------------------------------------

  const allSessionRows = computed<SessionRowData[]>(() => {
    const rows: SessionRowData[] = []
    for (const codebase of contextCodebases.value) {
      const sessionList = store.sessions.get(codebase.id) ?? []
      for (const session of sessionList) {
        rows.push(toSessionRowData(session, codebase))
      }
    }
    return rows
  })

  // -------------------------------------------------------------------------
  // Codebase-first sections with nested ACTIVE/RECENT
  // -------------------------------------------------------------------------

  const codebaseSections = computed<CodebaseSection[]>(() => {
    // Group ALL sessions by codebaseId
    const byCodebase = new Map<string, SessionRowData[]>()
    for (const row of allSessionRows.value) {
      const existing = byCodebase.get(row.codebaseId) ?? []
      existing.push(row)
      byCodebase.set(row.codebaseId, existing)
    }

    const sections: CodebaseSection[] = []
    for (const [codebaseId, sessions] of byCodebase) {
      const active = sessions.filter((s) => s.status !== 'idle')
      const recent = sessions.filter((s) => s.status === 'idle')

      // Sort active by priority: error > running > done
      active.sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status])

      // Sort recent by recency (most recent first)
      recent.sort((a, b) => {
        const aTime = new Date(a.sessionMeta.modified_at).getTime()
        const bTime = new Date(b.sessionMeta.modified_at).getTime()
        return bTime - aTime
      })

      // Aggregate status: highest priority status across all sessions
      const allStatuses = sessions.map((s) => s.status)
      const aggregateStatus = allStatuses.reduce((best, cur) =>
        STATUS_PRIORITY[cur] < STATUS_PRIORITY[best] ? cur : best,
      )

      const first = sessions[0]
      sections.push({
        codebaseId,
        codebaseName: first.codebaseName,
        codebasePath: first.codebasePath,
        activeSessions: active,
        recentSessions: recent,
        totalCount: sessions.length,
        status: aggregateStatus,
      })
    }

    // Sort codebases: ones with active sessions first, then by recency
    sections.sort((a, b) => {
      const aHasActive = a.activeSessions.length > 0 ? 0 : 1
      const bHasActive = b.activeSessions.length > 0 ? 0 : 1
      if (aHasActive !== bHasActive) return aHasActive - bHasActive

      // Within same tier, sort by most recent session
      const aTime = Math.max(
        ...a.activeSessions
          .concat(a.recentSessions)
          .map((s) => new Date(s.sessionMeta.modified_at).getTime()),
      )
      const bTime = Math.max(
        ...b.activeSessions
          .concat(b.recentSessions)
          .map((s) => new Date(s.sessionMeta.modified_at).getTime()),
      )
      return bTime - aTime
    })

    return sections
  })

  // -------------------------------------------------------------------------
  // Derived counts
  // -------------------------------------------------------------------------

  const activeCount = computed(() => allSessionRows.value.filter((s) => s.status !== 'idle').length)

  const hasAnySessions = computed(() => allSessionRows.value.length > 0)

  // -------------------------------------------------------------------------
  // Lazy session loading on context change
  // -------------------------------------------------------------------------

  // Tracks which codebase IDs have had their sessions requested for the
  // current context. Prevents redundant loads and — critically — allows us
  // to pick up codebases that arrive AFTER the initial context watcher
  // fired (e.g., background project discovery lands post-boot on a fresh
  // `~/.claudius/projects.json`).
  const sessionsRequestedFor = new Set<string>()
  let lastContextId: string | null = null

  watch(
    [contextId, contextCodebases],
    ([newContextId, codebases]) => {
      if (!newContextId) return

      // On context switch, reset expansion state and the requested-set.
      if (newContextId !== lastContextId) {
        expandedCodebases.value = new Set()
        collapsedActiveSections.value = new Set()
        sessionsRequestedFor.clear()
        collapsedRecentSections.value = new Set(codebases.map((cb) => cb.id))
        lastContextId = newContextId
      } else {
        // Same context; only extend the collapsed-recent set with newly
        // arrived codebases so existing user-expanded ones stay expanded.
        for (const cb of codebases) {
          if (!collapsedRecentSections.value.has(cb.id)) {
            collapsedRecentSections.value.add(cb.id)
          }
        }
      }

      const pending = codebases.filter((cb) => !sessionsRequestedFor.has(cb.id))
      for (const codebase of pending) {
        sessionsRequestedFor.add(codebase.id)
        void store.loadSessions(codebase.id)
      }

      if (pending.length > 0) {
        log.info('loading sessions for context', {
          contextId: newContextId,
          codebaseCount: codebases.length,
          newlyLoaded: pending.length,
        })
      }
    },
    { immediate: true },
  )

  // -------------------------------------------------------------------------
  // Return
  // -------------------------------------------------------------------------

  return {
    codebaseSections,
    activeCount,
    hasAnySessions,
    expandedCodebases,
    toggleCodebase,
    collapsedActiveSections,
    collapsedRecentSections,
    toggleActiveSection,
    toggleRecentSection,
    getSessionStatus,
  }
}
