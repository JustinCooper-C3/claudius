import { ref } from 'vue'

import { createLogger } from '@/utils/logger'
import { useBrowserStore } from '@/stores/useBrowserStore'
import type { ProjectRecord } from '@/types/browser'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * A candidate project relocation — an offline/stale existing record whose
 * slug set overlaps with a newly-discovered active record at a different
 * canonical path. Always user-confirmed; never auto-applied (R-003.3).
 */
export interface RelocateCandidate {
  /** The existing Offline or Stale record. */
  oldProject: ProjectRecord
  /** The newly discovered Active record at a new canonical path. */
  newProject: ProjectRecord
  /** Slugs shared between the two records (non-empty by construction). */
  sharedSlugs: string[]
}

// ---------------------------------------------------------------------------
// Module-level singleton state — shared across callers so the sidebar / root
// component can render the prompt while the store drives detection. Mirrors
// the `useCleanupStaleModal` pattern.
// ---------------------------------------------------------------------------

const log = createLogger('composables:useRelocatePrompt')

const candidates = ref<RelocateCandidate[]>([])
/**
 * Session-scoped mute set. Key: `${oldProject.id}::${newProject.id}`.
 * Populated on Dismiss; cleared only on app restart (i.e. module reload).
 */
const mutedPairs = new Set<string>()

// ---------------------------------------------------------------------------
// Key helpers
// ---------------------------------------------------------------------------

function pairKey(oldId: string, newId: string): string {
  return `${oldId}::${newId}`
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

/**
 * Given the current project list, compute relocation candidates.
 *
 * A pair (old, new) qualifies when:
 *  - old.state is `offline` or `stale`
 *  - new.state is `active`
 *  - old.canonical_path !== new.canonical_path (paths differ — otherwise no move)
 *  - old.slugs ∩ new.slugs is non-empty
 *  - the pair has not been muted this session
 *
 * Pure function — no side effects beyond reading the muted set.
 */
export function detectRelocateCandidates(projects: ProjectRecord[]): RelocateCandidate[] {
  const offlineOrStale = projects.filter((p) => p.state === 'offline' || p.state === 'stale')
  const active = projects.filter((p) => p.state === 'active')

  const results: RelocateCandidate[] = []

  for (const oldProject of offlineOrStale) {
    const oldSlugs = new Set(oldProject.slugs)
    if (oldSlugs.size === 0) continue

    for (const newProject of active) {
      if (oldProject.canonical_path === newProject.canonical_path) continue
      if (mutedPairs.has(pairKey(oldProject.id, newProject.id))) continue

      const sharedSlugs = newProject.slugs.filter((s) => oldSlugs.has(s))
      if (sharedSlugs.length === 0) continue

      results.push({ oldProject, newProject, sharedSlugs })
    }
  }

  return results
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

/**
 * Relocate prompt composable.
 *
 * - `detect(projects)` recomputes candidates and exposes them reactively.
 * - `accept(candidate)` calls `store.relocateProject(oldId, newId)` and clears
 *   the candidate from the active list.
 * - `dismiss(candidate)` records a session-scoped mute so the pair does not
 *   re-fire until the app is restarted.
 * - `later(candidate)` is a no-op — the candidate will re-surface on the next
 *   refresh.
 *
 * UI wiring (rendering a non-modal toast/banner that calls these methods) is
 * handled by a downstream task; this composable owns only the state + logic.
 *
 * Singleton state — repeated calls return the same reactive refs so the
 * detection site (store) and rendering site (App.vue / sidebar) agree.
 */
export function useRelocatePrompt() {
  function detect(projects: ProjectRecord[]): RelocateCandidate[] {
    const next = detectRelocateCandidates(projects)
    candidates.value = next
    if (next.length > 0) {
      log.info('relocate candidates detected', { count: next.length })
    }
    return next
  }

  async function accept(candidate: RelocateCandidate): Promise<void> {
    const store = useBrowserStore()
    const oldId = candidate.oldProject.id
    const newId = candidate.newProject.id
    log.info('relocate accepted', { oldId, newId, sharedSlugs: candidate.sharedSlugs })
    await store.relocateProject(oldId, newId)
    // Remove this candidate from the active list; store.loadProjects() (called
    // by relocateProject on success) will repopulate via the next detect pass.
    candidates.value = candidates.value.filter(
      (c) => !(c.oldProject.id === oldId && c.newProject.id === newId),
    )
  }

  function dismiss(candidate: RelocateCandidate): void {
    const key = pairKey(candidate.oldProject.id, candidate.newProject.id)
    mutedPairs.add(key)
    candidates.value = candidates.value.filter(
      (c) => pairKey(c.oldProject.id, c.newProject.id) !== key,
    )
    log.info('relocate dismissed (session-muted)', {
      oldId: candidate.oldProject.id,
      newId: candidate.newProject.id,
    })
  }

  function later(_candidate: RelocateCandidate): void {
    // Intentional no-op — the candidate re-surfaces on the next detect call.
  }

  /**
   * Test-only helper — clears the session-scoped mute set. Not exported in
   * the public return type to avoid production misuse; callers reach in via
   * the module export below.
   */
  function _resetMutes(): void {
    mutedPairs.clear()
    candidates.value = []
  }

  return {
    candidates,
    detect,
    accept,
    dismiss,
    later,
    _resetMutes,
  }
}
