import { describe, it, expect } from 'vitest'
import { ref } from 'vue'

import { useSidebarSearch, highlightMatch, abbreviatePath } from './useSidebarSearch'
import type { ProjectRecord, GroupRecord } from '@/types/browser'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeProject(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  const path = overrides.path ?? '/home/user/my-project'
  return {
    id: overrides.id ?? 'p1',
    path,
    canonical_path: overrides.canonical_path ?? path,
    slugs: overrides.slugs ?? [overrides.id ?? 'p1'],
    display_path: overrides.display_path ?? path,
    display_name: overrides.display_name ?? 'my-project',
    group_id: overrides.group_id ?? null,
    hidden: overrides.hidden ?? false,
    archived: overrides.archived ?? false,
    sort_order: overrides.sort_order ?? 0,
    tracked: overrides.tracked ?? true,
    config_dirs: overrides.config_dirs ?? [],
    sort_preference: overrides.sort_preference ?? 'recent',
    created_at: overrides.created_at ?? '2026-01-01T00:00:00Z',
    updated_at: overrides.updated_at ?? '2026-01-01T00:00:00Z',
    last_seen_at: overrides.last_seen_at ?? '2026-01-01T00:00:00Z',
    state: overrides.state ?? 'active',
  }
}

function makeGroup(overrides: Partial<GroupRecord> = {}): GroupRecord {
  return {
    id: overrides.id ?? 'g1',
    name: overrides.name ?? 'Work',
    sort_order: overrides.sort_order ?? 0,
    collapsed: overrides.collapsed ?? false,
    icon: overrides.icon ?? null,
    initials: overrides.initials ?? null,
  }
}

// ---------------------------------------------------------------------------
// useSidebarSearch
// ---------------------------------------------------------------------------

describe('useSidebarSearch', () => {
  it('returns all projects when query is empty', () => {
    const projects = ref([makeProject(), makeProject({ id: 'p2' })])
    const groups = ref<GroupRecord[]>([])
    const { filteredProjects, isSearchActive, resultCount } = useSidebarSearch(projects, groups)

    expect(filteredProjects.value).toHaveLength(2)
    expect(isSearchActive.value).toBe(false)
    expect(resultCount.value).toBe(2)
  })

  it('filters projects by display_name (case-insensitive)', () => {
    const projects = ref([
      makeProject({ id: 'p1', display_name: 'Claudius' }),
      makeProject({ id: 'p2', display_name: 'SiblingProject' }),
    ])
    const groups = ref<GroupRecord[]>([])
    const { searchQuery, filteredProjects } = useSidebarSearch(projects, groups)

    searchQuery.value = 'claud'
    expect(filteredProjects.value).toHaveLength(1)
    expect(filteredProjects.value[0].id).toBe('p1')
  })

  it('filters projects by path', () => {
    const projects = ref([
      makeProject({ id: 'p1', path: 'C:/Dev/claudius' }),
      makeProject({ id: 'p2', path: 'D:/projects/sibling-project' }),
    ])
    const groups = ref<GroupRecord[]>([])
    const { searchQuery, filteredProjects } = useSidebarSearch(projects, groups)

    searchQuery.value = 'sibling'
    expect(filteredProjects.value).toHaveLength(1)
    expect(filteredProjects.value[0].id).toBe('p2')
  })

  it('reveals all projects in a matching group', () => {
    const group = makeGroup({ id: 'g1', name: 'Work' })
    const projects = ref([
      makeProject({ id: 'p1', display_name: 'alpha', group_id: 'g1' }),
      makeProject({ id: 'p2', display_name: 'beta', group_id: 'g1' }),
      makeProject({ id: 'p3', display_name: 'gamma', group_id: null }),
    ])
    const groups = ref([group])
    const { searchQuery, filteredProjects } = useSidebarSearch(projects, groups)

    searchQuery.value = 'work'
    expect(filteredProjects.value).toHaveLength(2)
    expect(filteredProjects.value.map((p) => p.id)).toEqual(['p1', 'p2'])
  })

  it('matches "ungrouped" to reveal ungrouped projects', () => {
    const projects = ref([
      makeProject({ id: 'p1', group_id: 'g1' }),
      makeProject({ id: 'p2', group_id: null }),
    ])
    const groups = ref([makeGroup({ id: 'g1' })])
    const { searchQuery, filteredProjects } = useSidebarSearch(projects, groups)

    searchQuery.value = 'ungrouped'
    expect(filteredProjects.value).toHaveLength(1)
    expect(filteredProjects.value[0].id).toBe('p2')
  })

  it('clearSearch resets the query', () => {
    const projects = ref([makeProject()])
    const groups = ref<GroupRecord[]>([])
    const { searchQuery, clearSearch, isSearchActive } = useSidebarSearch(projects, groups)

    searchQuery.value = 'foo'
    expect(isSearchActive.value).toBe(true)

    clearSearch()
    expect(searchQuery.value).toBe('')
    expect(isSearchActive.value).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// highlightMatch
// ---------------------------------------------------------------------------

describe('highlightMatch', () => {
  it('returns escaped text when query is empty', () => {
    expect(highlightMatch('hello <world>', '')).toBe('hello &lt;world&gt;')
  })

  it('wraps first match in <mark> tags', () => {
    expect(highlightMatch('Hello World', 'world')).toBe('Hello <mark>World</mark>')
  })

  it('is case-insensitive', () => {
    expect(highlightMatch('FooBar', 'foo')).toBe('<mark>Foo</mark>Bar')
  })

  it('returns escaped text when no match', () => {
    expect(highlightMatch('abc', 'xyz')).toBe('abc')
  })

  it('escapes HTML in all segments', () => {
    expect(highlightMatch('<b>bold</b>', 'bold')).toBe('&lt;b&gt;<mark>bold</mark>&lt;/b&gt;')
  })
})

// ---------------------------------------------------------------------------
// abbreviatePath
// ---------------------------------------------------------------------------

describe('abbreviatePath', () => {
  it('returns short paths unchanged', () => {
    expect(abbreviatePath('/home/user/proj')).toBe('/home/user/proj')
  })

  it('returns paths at exactly 40 chars unchanged', () => {
    const path = 'A'.repeat(40)
    expect(abbreviatePath(path)).toBe(path)
  })

  it('truncates paths longer than 40 chars with ... prefix', () => {
    const path = 'C:/Users/example/Development/some-very-long-path-name/project'
    const result = abbreviatePath(path)
    expect(result.startsWith('...')).toBe(true)
    expect(result.length).toBe(40)
    expect(result).toBe('...' + path.slice(-37))
  })
})
