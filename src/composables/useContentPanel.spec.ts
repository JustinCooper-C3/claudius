import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { makeProject, makeSession, makeConfigDir, resetFactoryIds } from '@/test/factories'

// Mock Tauri event API (used by logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Mock IPC module — required by useBrowserStore
vi.mock('@/ipc/browser', () => ({
  invokeListProjects: vi.fn().mockResolvedValue({
    version: 1,
    projects: {},
    groups: {},
  }),
  invokeListSessions: vi.fn().mockResolvedValue([]),
  invokeLoadSession: vi.fn().mockResolvedValue([]),
  invokeReorderGroups: vi.fn().mockResolvedValue(undefined),
  invokeUpdateProjectGroup: vi.fn(),
  invokeUpdateProjectOrder: vi.fn(),
  invokeCreateGroup: vi.fn(),
  invokeRenameGroup: vi.fn(),
  invokeDeleteGroup: vi.fn(),
  invokeRenameProject: vi.fn(),
  invokeHideProject: vi.fn(),
  invokeBulkUpdateProjects: vi.fn(),
  invokeUpdateSortPreference: vi.fn(),
  onProjectsUpdated: vi.fn().mockResolvedValue(() => {}),
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Set up stores and composable for a test scenario.
 * Returns the composable result plus store references for manipulation.
 */
async function setup(contextId = ref('grp-1')) {
  const { useBrowserStore } = await import('@/stores/useBrowserStore')
  const { useContentPanel } = await import('./useContentPanel')

  const browserStore = useBrowserStore()
  const panel = useContentPanel(contextId)

  return { browserStore, panel, contextId }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useContentPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetFactoryIds()
  })

  // -------------------------------------------------------------------------
  // Codebase-first sections: static idle, ACTIVE never populates
  // -------------------------------------------------------------------------

  it('places all sessions in recentSessions; activeSessions stays empty (no live execution feed)', async () => {
    const { browserStore, panel } = await setup()

    const project = makeProject({ id: 'proj-1', group_id: 'grp-1' })
    const sess1 = makeSession({
      id: 'sess-1',
      project_id: 'proj-1',
      modified_at: '2026-03-14T10:00:00Z',
    })
    const sess2 = makeSession({
      id: 'sess-2',
      project_id: 'proj-1',
      modified_at: '2026-03-14T09:00:00Z',
    })

    browserStore.projects = [project]
    browserStore.sessions.set('proj-1', [sess1, sess2])

    expect(panel.codebaseSections.value).toHaveLength(1)
    const section = panel.codebaseSections.value[0]
    expect(section.activeSessions).toHaveLength(0)
    expect(section.recentSessions).toHaveLength(2)
    expect(section.recentSessions.every((s) => s.status === 'idle')).toBe(true)
  })

  // -------------------------------------------------------------------------
  // RECENT codebase sort: by recency of most recent session
  // -------------------------------------------------------------------------

  it('sorts idle-only codebases by recency of their most recent session', async () => {
    const { browserStore, panel } = await setup()

    const proj1 = makeProject({
      id: 'proj-1',
      group_id: 'grp-1',
      display_name: 'Older Codebase',
    })
    const proj2 = makeProject({
      id: 'proj-2',
      group_id: 'grp-1',
      display_name: 'Newer Codebase',
    })

    const sessOld = makeSession({
      id: 'sess-old',
      project_id: 'proj-1',
      modified_at: '2026-03-10T10:00:00Z',
    })
    const sessNew = makeSession({
      id: 'sess-new',
      project_id: 'proj-2',
      modified_at: '2026-03-14T10:00:00Z',
    })

    browserStore.projects = [proj1, proj2]
    browserStore.sessions.set('proj-1', [sessOld])
    browserStore.sessions.set('proj-2', [sessNew])

    const sections = panel.codebaseSections.value
    expect(sections).toHaveLength(2)
    // Newer codebase appears first
    expect(sections[0].codebaseName).toBe('Newer Codebase')
    expect(sections[1].codebaseName).toBe('Older Codebase')
  })

  // -------------------------------------------------------------------------
  // RECENT session sort: within codebase, most recent first
  // -------------------------------------------------------------------------

  it('sorts sessions within a codebase recentSessions by recency (most recent first)', async () => {
    const { browserStore, panel } = await setup()

    const project = makeProject({ id: 'proj-1', group_id: 'grp-1' })
    const sessOlder = makeSession({
      id: 'sess-1',
      project_id: 'proj-1',
      modified_at: '2026-03-10T10:00:00Z',
    })
    const sessNewer = makeSession({
      id: 'sess-2',
      project_id: 'proj-1',
      modified_at: '2026-03-14T10:00:00Z',
    })

    browserStore.projects = [project]
    // Insert in wrong order — older first
    browserStore.sessions.set('proj-1', [sessOlder, sessNewer])

    const sections = panel.codebaseSections.value
    expect(sections).toHaveLength(1)
    expect(sections[0].recentSessions[0].id).toBe('sess-2') // newer first
    expect(sections[0].recentSessions[1].id).toBe('sess-1') // older second
  })

  // -------------------------------------------------------------------------
  // Codebase expand/collapse
  // -------------------------------------------------------------------------

  it('starts with expandedCodebases empty (all collapsed)', async () => {
    const { panel } = await setup()
    expect(panel.expandedCodebases.value.size).toBe(0)
  })

  it('toggleCodebase adds then removes a codebase from expandedCodebases', async () => {
    const { panel } = await setup()

    panel.toggleCodebase('cb-1')
    expect(panel.expandedCodebases.value.has('cb-1')).toBe(true)

    panel.toggleCodebase('cb-1')
    expect(panel.expandedCodebases.value.has('cb-1')).toBe(false)
  })

  it('toggleCodebase handles multiple codebases independently', async () => {
    const { panel } = await setup()

    panel.toggleCodebase('cb-1')
    panel.toggleCodebase('cb-2')
    expect(panel.expandedCodebases.value.has('cb-1')).toBe(true)
    expect(panel.expandedCodebases.value.has('cb-2')).toBe(true)

    panel.toggleCodebase('cb-1')
    expect(panel.expandedCodebases.value.has('cb-1')).toBe(false)
    expect(panel.expandedCodebases.value.has('cb-2')).toBe(true)
  })

  // -------------------------------------------------------------------------
  // Sub-section collapse state
  // -------------------------------------------------------------------------

  it('collapsedRecentSections is initialized with all codebase IDs on context change', async () => {
    const { useBrowserStore } = await import('@/stores/useBrowserStore')
    const browserStore = useBrowserStore()

    // Set projects BEFORE creating the composable so the immediate watch picks them up
    const proj1 = makeProject({ id: 'proj-1', group_id: 'grp-1' })
    const proj2 = makeProject({ id: 'proj-2', group_id: 'grp-1' })
    browserStore.projects = [proj1, proj2]

    const { useContentPanel } = await import('./useContentPanel')
    const panel = useContentPanel(ref('grp-1'))

    expect(panel.collapsedRecentSections.value.has('proj-1')).toBe(true)
    expect(panel.collapsedRecentSections.value.has('proj-2')).toBe(true)
  })

  it('collapsedActiveSections starts empty (all ACTIVE sub-sections open)', async () => {
    const { panel } = await setup()
    expect(panel.collapsedActiveSections.value.size).toBe(0)
  })

  it('toggleActiveSection collapses and expands ACTIVE sub-section', async () => {
    const { panel } = await setup()

    panel.toggleActiveSection('cb-1')
    expect(panel.collapsedActiveSections.value.has('cb-1')).toBe(true)

    panel.toggleActiveSection('cb-1')
    expect(panel.collapsedActiveSections.value.has('cb-1')).toBe(false)
  })

  it('toggleRecentSection expands and collapses RECENT sub-section', async () => {
    const { useBrowserStore } = await import('@/stores/useBrowserStore')
    const browserStore = useBrowserStore()

    // Set projects BEFORE creating the composable so the immediate watch picks them up
    const proj1 = makeProject({ id: 'proj-1', group_id: 'grp-1' })
    browserStore.projects = [proj1]

    const { useContentPanel } = await import('./useContentPanel')
    const panel = useContentPanel(ref('grp-1'))

    // RECENT starts collapsed
    expect(panel.collapsedRecentSections.value.has('proj-1')).toBe(true)

    // Toggle to expand
    panel.toggleRecentSection('proj-1')
    expect(panel.collapsedRecentSections.value.has('proj-1')).toBe(false)

    // Toggle to collapse again
    panel.toggleRecentSection('proj-1')
    expect(panel.collapsedRecentSections.value.has('proj-1')).toBe(true)
  })

  // -------------------------------------------------------------------------
  // Empty state
  // -------------------------------------------------------------------------

  it('hasAnySessions is false when no sessions exist', async () => {
    const { browserStore, panel } = await setup()

    const project = makeProject({ id: 'proj-1', group_id: 'grp-1' })
    browserStore.projects = [project]
    // No sessions loaded

    expect(panel.hasAnySessions.value).toBe(false)
  })

  it('hasAnySessions is true when sessions exist', async () => {
    const { browserStore, panel } = await setup()

    const project = makeProject({ id: 'proj-1', group_id: 'grp-1' })
    const session = makeSession({ id: 'sess-1', project_id: 'proj-1' })

    browserStore.projects = [project]
    browserStore.sessions.set('proj-1', [session])

    expect(panel.hasAnySessions.value).toBe(true)
  })

  // -------------------------------------------------------------------------
  // Active count
  // -------------------------------------------------------------------------

  it('activeCount is 0 even with sessions present (no live execution feed)', async () => {
    const { browserStore, panel } = await setup()

    const project = makeProject({ id: 'proj-1', group_id: 'grp-1' })
    const sess1 = makeSession({ id: 'sess-1', project_id: 'proj-1' })
    const sess2 = makeSession({ id: 'sess-2', project_id: 'proj-1' })
    const sess3 = makeSession({ id: 'sess-3', project_id: 'proj-1' })

    browserStore.projects = [project]
    browserStore.sessions.set('proj-1', [sess1, sess2, sess3])

    expect(panel.activeCount.value).toBe(0)
  })

  // -------------------------------------------------------------------------
  // Status resolution
  // -------------------------------------------------------------------------

  it('resolves every session status as idle', async () => {
    const { panel } = await setup()
    expect(panel.getSessionStatus('sess-x')).toBe('idle')
    expect(panel.getSessionStatus('sess-unknown')).toBe('idle')
  })

  // -------------------------------------------------------------------------
  // __ungrouped__ context resolution
  // -------------------------------------------------------------------------

  it('resolves __ungrouped__ context to projects with null group_id', async () => {
    const contextId = ref('__ungrouped__')
    const { browserStore, panel } = await setup(contextId)

    const ungroupedProject = makeProject({
      id: 'proj-ug',
      group_id: null,
      display_name: 'Ungrouped',
    })
    const groupedProject = makeProject({
      id: 'proj-grp',
      group_id: 'grp-1',
      display_name: 'Grouped',
    })
    const session = makeSession({
      id: 'sess-ug',
      project_id: 'proj-ug',
      modified_at: '2026-03-14T10:00:00Z',
    })

    browserStore.projects = [ungroupedProject, groupedProject]
    browserStore.sessions.set('proj-ug', [session])

    // Only ungrouped project's sessions should appear
    expect(panel.hasAnySessions.value).toBe(true)
    expect(panel.codebaseSections.value).toHaveLength(1)
    expect(panel.codebaseSections.value[0].codebaseName).toBe('Ungrouped')
  })

  // -------------------------------------------------------------------------
  // Lens label resolution
  // -------------------------------------------------------------------------

  it('resolves lens label for non-default config dirs', async () => {
    const { browserStore, panel } = await setup()

    const project = makeProject({
      id: 'proj-1',
      group_id: 'grp-1',
      config_dirs: [
        makeConfigDir({ path: '/default', is_default: true, project_slug: 'default' }),
        makeConfigDir({ path: '/custom', is_default: false, project_slug: 'custom-lens' }),
      ],
    })
    const session = makeSession({
      id: 'sess-1',
      project_id: 'proj-1',
      config_dir: '/custom',
    })

    browserStore.projects = [project]
    browserStore.sessions.set('proj-1', [session])

    const sections = panel.codebaseSections.value
    expect(sections).toHaveLength(1)
    expect(sections[0].recentSessions[0].lensLabel).toBe('custom-lens')
  })

  it('returns null lens label for default config dirs', async () => {
    const { browserStore, panel } = await setup()

    const project = makeProject({
      id: 'proj-1',
      group_id: 'grp-1',
      config_dirs: [makeConfigDir({ path: '/default', is_default: true, project_slug: 'default' })],
    })
    const session = makeSession({
      id: 'sess-1',
      project_id: 'proj-1',
      config_dir: '/default',
    })

    browserStore.projects = [project]
    browserStore.sessions.set('proj-1', [session])

    const sections = panel.codebaseSections.value
    expect(sections[0].recentSessions[0].lensLabel).toBeNull()
  })

  // -------------------------------------------------------------------------
  // totalCount and aggregate status
  // -------------------------------------------------------------------------

  it('totalCount counts all sessions in the codebase', async () => {
    const { browserStore, panel } = await setup()

    const project = makeProject({ id: 'proj-1', group_id: 'grp-1' })
    const sess1 = makeSession({ id: 'sess-1', project_id: 'proj-1' })
    const sess2 = makeSession({ id: 'sess-2', project_id: 'proj-1' })
    const sess3 = makeSession({ id: 'sess-3', project_id: 'proj-1' })

    browserStore.projects = [project]
    browserStore.sessions.set('proj-1', [sess1, sess2, sess3])

    const section = panel.codebaseSections.value[0]
    expect(section.totalCount).toBe(3)
    expect(section.activeSessions).toHaveLength(0)
    expect(section.recentSessions).toHaveLength(3)
  })

  it('aggregate status is idle when no sessions are active', async () => {
    const { browserStore, panel } = await setup()

    const project = makeProject({ id: 'proj-1', group_id: 'grp-1' })
    const session = makeSession({ id: 'sess-1', project_id: 'proj-1' })

    browserStore.projects = [project]
    browserStore.sessions.set('proj-1', [session])

    const section = panel.codebaseSections.value[0]
    expect(section.status).toBe('idle')
  })

  // -------------------------------------------------------------------------
  // Lazy session loading watcher
  // -------------------------------------------------------------------------

  it('requests sessions for every codebase in the context on creation', async () => {
    const { invokeListSessions } = await import('@/ipc/browser')
    const listSessions = vi.mocked(invokeListSessions)
    listSessions.mockClear()

    const { useBrowserStore } = await import('@/stores/useBrowserStore')
    const browserStore = useBrowserStore()
    browserStore.projects = [
      makeProject({ id: 'proj-1', group_id: 'grp-1' }),
      makeProject({ id: 'proj-2', group_id: 'grp-1' }),
    ]

    const { useContentPanel } = await import('./useContentPanel')
    useContentPanel(ref('grp-1'))

    expect(listSessions).toHaveBeenCalledWith('proj-1')
    expect(listSessions).toHaveBeenCalledWith('proj-2')
  })

  it('loads sessions for codebases that arrive after boot without re-requesting existing ones', async () => {
    const { invokeListSessions } = await import('@/ipc/browser')
    const listSessions = vi.mocked(invokeListSessions)
    listSessions.mockClear()

    const { useBrowserStore } = await import('@/stores/useBrowserStore')
    const browserStore = useBrowserStore()
    browserStore.projects = [makeProject({ id: 'proj-1', group_id: 'grp-1' })]

    const { useContentPanel } = await import('./useContentPanel')
    useContentPanel(ref('grp-1'))

    expect(listSessions.mock.calls.filter((c) => c[0] === 'proj-1')).toHaveLength(1)

    // A new codebase arrives post-boot (background project discovery)
    browserStore.projects = [
      ...browserStore.projects,
      makeProject({ id: 'proj-2', group_id: 'grp-1' }),
    ]
    await nextTick()

    expect(listSessions.mock.calls.filter((c) => c[0] === 'proj-2')).toHaveLength(1)
    // Already-requested codebases are not re-requested
    expect(listSessions.mock.calls.filter((c) => c[0] === 'proj-1')).toHaveLength(1)
  })

  it('re-requests sessions when switching back to a context (requested-set resets)', async () => {
    const { invokeListSessions } = await import('@/ipc/browser')
    const listSessions = vi.mocked(invokeListSessions)
    listSessions.mockClear()

    const { useBrowserStore } = await import('@/stores/useBrowserStore')
    const browserStore = useBrowserStore()
    browserStore.projects = [
      makeProject({ id: 'proj-1', group_id: 'grp-1' }),
      makeProject({ id: 'proj-2', group_id: 'grp-2' }),
    ]

    const contextId = ref('grp-1')
    const { useContentPanel } = await import('./useContentPanel')
    useContentPanel(contextId)
    expect(listSessions.mock.calls.filter((c) => c[0] === 'proj-1')).toHaveLength(1)

    contextId.value = 'grp-2'
    await nextTick()
    expect(listSessions.mock.calls.filter((c) => c[0] === 'proj-2')).toHaveLength(1)

    contextId.value = 'grp-1'
    await nextTick()
    expect(listSessions.mock.calls.filter((c) => c[0] === 'proj-1')).toHaveLength(2)
  })
})
