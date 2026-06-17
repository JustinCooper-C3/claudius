import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import { makeProject, resetFactoryIds } from '@/test/factories'
import type { ProjectRecord } from '@/types/browser'

// Mock Tauri event API (used by logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Mock IPC so the store can instantiate without hitting Tauri.
vi.mock('@/ipc/browser', () => ({
  invokeListProjects: vi.fn().mockResolvedValue({
    version: 3,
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

import { invokeRelocateProject } from '@/ipc/browser'
import {
  useRelocatePrompt,
  detectRelocateCandidates,
  type RelocateCandidate,
} from './useRelocatePrompt'

function offline(id: string, overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return makeProject({ id, canonical_path: id, state: 'offline', ...overrides })
}

function stale(id: string, overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return makeProject({ id, canonical_path: id, state: 'stale', ...overrides })
}

function active(id: string, overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return makeProject({ id, canonical_path: id, state: 'active', ...overrides })
}

describe('useRelocatePrompt', () => {
  beforeEach(() => {
    resetFactoryIds()
    setActivePinia(createPinia())
    // Clear singleton state between tests.
    useRelocatePrompt()._resetMutes()
    vi.clearAllMocks()
  })

  describe('detect', () => {
    it('returns a pair when slugs intersect and old is offline and new is active', () => {
      const old = offline('D:/work/foo', { slugs: ['D--work-foo'] })
      const neu = active('E:/work/foo', { slugs: ['D--work-foo', 'E--work-foo'] })

      const result = detectRelocateCandidates([old, neu])

      expect(result).toHaveLength(1)
      expect(result[0].oldProject.id).toBe('D:/work/foo')
      expect(result[0].newProject.id).toBe('E:/work/foo')
      expect(result[0].sharedSlugs).toEqual(['D--work-foo'])
    })

    it('returns a pair when old is stale (not only offline)', () => {
      const old = stale('D:/work/foo', { slugs: ['D--work-foo'] })
      const neu = active('E:/work/foo', { slugs: ['D--work-foo'] })

      expect(detectRelocateCandidates([old, neu])).toHaveLength(1)
    })

    it('returns empty when no slugs overlap', () => {
      const old = offline('D:/work/foo', { slugs: ['D--work-foo'] })
      const neu = active('E:/work/bar', { slugs: ['E--work-bar'] })

      expect(detectRelocateCandidates([old, neu])).toEqual([])
    })

    it('ignores pairs when existing record is active (not moved)', () => {
      const existing = active('D:/work/foo', { slugs: ['D--work-foo'] })
      const neu = active('E:/work/foo', { slugs: ['D--work-foo'] })

      expect(detectRelocateCandidates([existing, neu])).toEqual([])
    })

    it('ignores pairs when existing record is archived', () => {
      const archived = makeProject({
        id: 'D:/work/foo',
        canonical_path: 'D:/work/foo',
        state: 'archived',
        slugs: ['D--work-foo'],
      })
      const neu = active('E:/work/foo', { slugs: ['D--work-foo'] })

      expect(detectRelocateCandidates([archived, neu])).toEqual([])
    })

    it('ignores pairs when paths are identical (no move)', () => {
      const old = offline('D:/work/foo', { slugs: ['D--work-foo'] })
      // Same canonical path but different state — not a relocation candidate.
      const neu = active('D:/work/foo', { slugs: ['D--work-foo'] })

      expect(detectRelocateCandidates([old, neu])).toEqual([])
    })

    it('ignores records with no slugs', () => {
      const old = offline('D:/work/foo', { slugs: [] })
      const neu = active('E:/work/foo', { slugs: [] })

      expect(detectRelocateCandidates([old, neu])).toEqual([])
    })

    it('populates reactive candidates via the composable entrypoint', () => {
      const { candidates, detect } = useRelocatePrompt()
      const old = offline('D:/work/foo', { slugs: ['D--work-foo'] })
      const neu = active('E:/work/foo', { slugs: ['D--work-foo'] })

      detect([old, neu])

      expect(candidates.value).toHaveLength(1)
      expect(candidates.value[0].sharedSlugs).toEqual(['D--work-foo'])
    })
  })

  describe('accept', () => {
    it('calls store.relocateProject with the correct ids and clears the candidate', async () => {
      const { candidates, detect, accept } = useRelocatePrompt()
      const old = offline('D:/work/foo', { slugs: ['D--work-foo'] })
      const neu = active('E:/work/foo', { slugs: ['D--work-foo'] })
      detect([old, neu])
      expect(candidates.value).toHaveLength(1)

      const candidate = candidates.value[0] as RelocateCandidate
      await accept(candidate)

      expect(invokeRelocateProject).toHaveBeenCalledWith('D:/work/foo', 'E:/work/foo')
      expect(candidates.value).toHaveLength(0)
    })
  })

  describe('dismiss', () => {
    it('adds the pair to the session mute so re-detect ignores it', () => {
      const { candidates, detect, dismiss } = useRelocatePrompt()
      const old = offline('D:/work/foo', { slugs: ['D--work-foo'] })
      const neu = active('E:/work/foo', { slugs: ['D--work-foo'] })
      detect([old, neu])

      dismiss(candidates.value[0] as RelocateCandidate)
      expect(candidates.value).toHaveLength(0)

      // Re-detection with the same inputs should NOT resurface the pair.
      const redetected = detect([old, neu])
      expect(redetected).toEqual([])
      expect(candidates.value).toEqual([])
    })

    it('only mutes the specific (old, new) pair — other pairs still surface', () => {
      const { detect, dismiss } = useRelocatePrompt()
      const old = offline('D:/work/foo', { slugs: ['D--work-foo'] })
      const newA = active('E:/work/foo', { slugs: ['D--work-foo'] })
      const newB = active('F:/work/foo', { slugs: ['D--work-foo'] })
      const first = detect([old, newA, newB])
      expect(first).toHaveLength(2)

      const dismissed = first.find((c) => c.newProject.id === 'E:/work/foo')!
      dismiss(dismissed)

      const second = detect([old, newA, newB])
      expect(second).toHaveLength(1)
      expect(second[0].newProject.id).toBe('F:/work/foo')
    })
  })

  describe('later', () => {
    it('is a no-op — candidate re-surfaces on the next detect call', () => {
      const { candidates, detect, later } = useRelocatePrompt()
      const old = offline('D:/work/foo', { slugs: ['D--work-foo'] })
      const neu = active('E:/work/foo', { slugs: ['D--work-foo'] })
      detect([old, neu])
      const candidate = candidates.value[0] as RelocateCandidate

      later(candidate)

      // Re-detection with the same inputs resurfaces the pair unchanged.
      const redetected = detect([old, neu])
      expect(redetected).toHaveLength(1)
      expect(redetected[0].oldProject.id).toBe('D:/work/foo')
    })
  })
})
