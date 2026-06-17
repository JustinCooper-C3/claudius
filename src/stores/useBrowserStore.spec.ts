import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useBrowserStore } from './useBrowserStore'
import type { GroupRecord, ProjectRecord, ProjectState } from '@/types/browser'

// Mock Tauri event API (used by logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Mock IPC module — must be before any store imports execute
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
  invokeUpdateGroupAppearance: vi.fn().mockResolvedValue(undefined),
  invokeArchiveProject: vi.fn().mockResolvedValue(undefined),
  invokeRestoreProject: vi.fn().mockResolvedValue(undefined),
  invokeDeleteProject: vi.fn().mockResolvedValue(undefined),
  invokeRelocateProject: vi.fn().mockResolvedValue(undefined),
  invokeListStaleProjects: vi.fn().mockResolvedValue([]),
  onProjectsUpdated: vi.fn().mockResolvedValue(() => {}),
}))

// Import mocked functions for assertions
import {
  invokeReorderGroups,
  invokeListProjects,
  invokeUpdateGroupAppearance,
  invokeArchiveProject,
  invokeRestoreProject,
  invokeDeleteProject,
  invokeRelocateProject,
  invokeListStaleProjects,
} from '@/ipc/browser'

function makeGroup(id: string, name: string, sortOrder: number): GroupRecord {
  return { id, name, sort_order: sortOrder, collapsed: false, icon: null, initials: null }
}

function makeProject(id: string, overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  const state: ProjectState = overrides.state ?? 'active'
  return {
    id,
    path: `C:/dev/${id}`,
    canonical_path: overrides.canonical_path ?? id,
    slugs: overrides.slugs ?? [id],
    display_path: overrides.display_path ?? `C:\\dev\\${id}`,
    display_name: overrides.display_name ?? id,
    group_id: overrides.group_id ?? null,
    sort_order: overrides.sort_order ?? 0,
    tracked: overrides.tracked ?? true,
    config_dirs: overrides.config_dirs ?? [],
    created_at: overrides.created_at ?? '2026-01-01T00:00:00Z',
    updated_at: overrides.updated_at ?? '2026-01-01T00:00:00Z',
    last_seen_at: overrides.last_seen_at ?? '2026-01-01T00:00:00Z',
    hidden: overrides.hidden ?? false,
    archived: overrides.archived ?? false,
    sort_preference: overrides.sort_preference ?? 'recent',
    state,
  }
}

describe('useBrowserStore — reorderGroups', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  function seedGroups(store: ReturnType<typeof useBrowserStore>) {
    store.groups = [
      makeGroup('g-alpha', 'Alpha', 0),
      makeGroup('g-beta', 'Beta', 1),
      makeGroup('g-gamma', 'Gamma', 2),
    ]
  }

  it('assigns sort_order values matching the new ID order', async () => {
    const store = useBrowserStore()
    seedGroups(store)

    // Reverse the order: gamma, beta, alpha
    await store.reorderGroups(['g-gamma', 'g-beta', 'g-alpha'])

    const alpha = store.groups.find((g) => g.id === 'g-alpha')!
    const beta = store.groups.find((g) => g.id === 'g-beta')!
    const gamma = store.groups.find((g) => g.id === 'g-gamma')!

    expect(gamma.sort_order).toBe(0)
    expect(beta.sort_order).toBe(1)
    expect(alpha.sort_order).toBe(2)
  })

  it('sortedGroups computed reflects the new order', async () => {
    const store = useBrowserStore()
    seedGroups(store)

    await store.reorderGroups(['g-gamma', 'g-alpha', 'g-beta'])

    const sorted = store.sortedGroups
    expect(sorted.map((g) => g.id)).toEqual(['g-gamma', 'g-alpha', 'g-beta'])
  })

  it('calls invokeReorderGroups with the correct ordered IDs', async () => {
    const store = useBrowserStore()
    seedGroups(store)

    const order = ['g-beta', 'g-gamma', 'g-alpha']
    await store.reorderGroups(order)

    expect(invokeReorderGroups).toHaveBeenCalledOnce()
    expect(invokeReorderGroups).toHaveBeenCalledWith(order)
  })

  it('falls back to loadProjects on IPC failure', async () => {
    vi.mocked(invokeReorderGroups).mockRejectedValueOnce(new Error('backend exploded'))

    const store = useBrowserStore()
    seedGroups(store)

    await store.reorderGroups(['g-gamma', 'g-beta', 'g-alpha'])

    // loadProjects calls invokeListProjects under the hood as rollback
    expect(invokeListProjects).toHaveBeenCalled()
    // error is cleared by the successful loadProjects call, so it ends up null
    // The key assertion is that loadProjects was called as fallback
    expect(store.error).toBeNull()
  })
})

describe('useBrowserStore — updateGroupAppearance', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  function seedGroups(store: ReturnType<typeof useBrowserStore>) {
    store.groups = [makeGroup('g-alpha', 'Alpha', 0), makeGroup('g-beta', 'Beta', 1)]
  }

  it('calls invokeUpdateGroupAppearance with correct params', async () => {
    const store = useBrowserStore()
    seedGroups(store)

    await store.updateGroupAppearance('g-alpha', 'algorithm', 'AL')

    expect(invokeUpdateGroupAppearance).toHaveBeenCalledOnce()
    expect(invokeUpdateGroupAppearance).toHaveBeenCalledWith('g-alpha', 'algorithm', 'AL')
  })

  it('updates local group state optimistically before IPC resolves', async () => {
    // Make the IPC call hang so we can inspect state mid-flight
    let resolveIpc!: () => void
    vi.mocked(invokeUpdateGroupAppearance).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveIpc = resolve
        }),
    )

    const store = useBrowserStore()
    seedGroups(store)

    const promise = store.updateGroupAppearance('g-alpha', 'arrow-left', 'AR')

    // Before IPC resolves, local state should already be updated
    const group = store.groups.find((g) => g.id === 'g-alpha')!
    expect(group.icon).toBe('arrow-left')
    expect(group.initials).toBe('AR')

    // Let IPC finish
    resolveIpc()
    await promise
  })

  it('rolls back via loadProjects on IPC error', async () => {
    vi.mocked(invokeUpdateGroupAppearance).mockRejectedValueOnce(new Error('save failed'))

    const store = useBrowserStore()
    seedGroups(store)

    await store.updateGroupAppearance('g-alpha', 'bug', 'BG')

    // loadProjects should have been called as rollback
    expect(invokeListProjects).toHaveBeenCalled()
    // error is cleared by the successful loadProjects fallback
    expect(store.error).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Lifecycle state: archived filter
// ---------------------------------------------------------------------------

describe('useBrowserStore — visibleProjects / showArchived', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('initializes with showArchived = false', () => {
    const store = useBrowserStore()
    expect(store.showArchived).toBe(false)
  })

  it('visibleProjects excludes archived records by default', () => {
    const store = useBrowserStore()
    store.projects = [
      makeProject('C:/dev/alpha', { state: 'active' }),
      makeProject('C:/dev/bravo', { state: 'archived', archived: true }),
      makeProject('C:/dev/charlie', { state: 'active' }),
    ]

    const visible = store.visibleProjects
    expect(visible.map((p) => p.id)).toEqual(['C:/dev/alpha', 'C:/dev/charlie'])
  })

  it('visibleProjects includes archived when showArchived toggled on', () => {
    const store = useBrowserStore()
    store.projects = [
      makeProject('C:/dev/alpha', { state: 'active' }),
      makeProject('C:/dev/bravo', { state: 'archived', archived: true }),
    ]

    store.toggleShowArchived()
    expect(store.showArchived).toBe(true)

    const visible = store.visibleProjects
    expect(visible).toHaveLength(2)
    expect(visible.map((p) => p.id)).toEqual(['C:/dev/alpha', 'C:/dev/bravo'])
  })
})

// ---------------------------------------------------------------------------
// Lifecycle actions: archive / restore / delete / relocate / stale
// ---------------------------------------------------------------------------

describe('useBrowserStore — archiveProject', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('optimistically updates local state and calls IPC', async () => {
    const store = useBrowserStore()
    store.projects = [makeProject('C:/dev/alpha', { state: 'active', archived: false })]

    await store.archiveProject('C:/dev/alpha')

    const project = store.projects.find((p) => p.id === 'C:/dev/alpha')!
    expect(project.archived).toBe(true)
    expect(project.state).toBe('archived')
    expect(invokeArchiveProject).toHaveBeenCalledOnce()
    expect(invokeArchiveProject).toHaveBeenCalledWith('C:/dev/alpha')
  })

  it('rolls back on IPC error', async () => {
    vi.mocked(invokeArchiveProject).mockRejectedValueOnce(new Error('save failed'))

    const store = useBrowserStore()
    store.projects = [makeProject('C:/dev/alpha', { state: 'active', archived: false })]

    await store.archiveProject('C:/dev/alpha')

    const project = store.projects.find((p) => p.id === 'C:/dev/alpha')!
    expect(project.archived).toBe(false)
    expect(project.state).toBe('active')
    expect(store.error).toBe('save failed')
  })
})

describe('useBrowserStore — restoreProject', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('calls correct IPC and updates state optimistically', async () => {
    const store = useBrowserStore()
    store.projects = [makeProject('C:/dev/alpha', { state: 'archived', archived: true })]

    await store.restoreProject('C:/dev/alpha')

    const project = store.projects.find((p) => p.id === 'C:/dev/alpha')!
    expect(project.archived).toBe(false)
    expect(project.state).toBe('active')
    expect(invokeRestoreProject).toHaveBeenCalledOnce()
    expect(invokeRestoreProject).toHaveBeenCalledWith('C:/dev/alpha')
  })

  it('rolls back on IPC error', async () => {
    vi.mocked(invokeRestoreProject).mockRejectedValueOnce(new Error('restore failed'))

    const store = useBrowserStore()
    store.projects = [makeProject('C:/dev/alpha', { state: 'archived', archived: true })]

    await store.restoreProject('C:/dev/alpha')

    const project = store.projects.find((p) => p.id === 'C:/dev/alpha')!
    expect(project.archived).toBe(true)
    expect(project.state).toBe('archived')
  })
})

describe('useBrowserStore — deleteProject', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('removes from local state optimistically and calls IPC', async () => {
    const store = useBrowserStore()
    store.projects = [makeProject('C:/dev/alpha'), makeProject('C:/dev/bravo')]

    await store.deleteProject('C:/dev/alpha')

    expect(store.projects.map((p) => p.id)).toEqual(['C:/dev/bravo'])
    expect(invokeDeleteProject).toHaveBeenCalledWith('C:/dev/alpha')
  })

  it('restores the previous project list on IPC error', async () => {
    vi.mocked(invokeDeleteProject).mockRejectedValueOnce(new Error('delete failed'))

    const store = useBrowserStore()
    store.projects = [makeProject('C:/dev/alpha'), makeProject('C:/dev/bravo')]

    await store.deleteProject('C:/dev/alpha')

    expect(store.projects.map((p) => p.id)).toEqual(['C:/dev/alpha', 'C:/dev/bravo'])
    expect(store.error).toBe('delete failed')
  })
})

describe('useBrowserStore — relocateProject', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('calls IPC then refetches projects on success', async () => {
    const store = useBrowserStore()

    await store.relocateProject('C:/old/path', 'C:/new/path')

    expect(invokeRelocateProject).toHaveBeenCalledOnce()
    expect(invokeRelocateProject).toHaveBeenCalledWith('C:/old/path', 'C:/new/path')
    // loadProjects calls invokeListProjects — refetch for sync
    expect(invokeListProjects).toHaveBeenCalled()
  })

  it('does not refetch on IPC error', async () => {
    vi.mocked(invokeRelocateProject).mockRejectedValueOnce(new Error('relocate failed'))

    const store = useBrowserStore()

    await store.relocateProject('C:/old/path', 'C:/new/path')

    expect(invokeRelocateProject).toHaveBeenCalledOnce()
    expect(invokeListProjects).not.toHaveBeenCalled()
    expect(store.error).toBe('relocate failed')
  })
})

describe('useBrowserStore — fetchStaleProjects', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('populates staleProjects from IPC', async () => {
    const stale = [
      makeProject('C:/dev/old-one', { state: 'stale' }),
      makeProject('C:/dev/old-two', { state: 'stale' }),
    ]
    vi.mocked(invokeListStaleProjects).mockResolvedValueOnce(stale)

    const store = useBrowserStore()
    expect(store.staleProjects).toEqual([])

    await store.fetchStaleProjects()

    expect(invokeListStaleProjects).toHaveBeenCalledOnce()
    expect(store.staleProjects).toHaveLength(2)
    expect(store.staleProjects.map((p) => p.id)).toEqual(['C:/dev/old-one', 'C:/dev/old-two'])
  })

  it('records error without mutating staleProjects on IPC failure', async () => {
    vi.mocked(invokeListStaleProjects).mockRejectedValueOnce(new Error('stale fetch failed'))

    const store = useBrowserStore()
    await store.fetchStaleProjects()

    expect(store.staleProjects).toEqual([])
    expect(store.error).toBe('stale fetch failed')
  })
})
