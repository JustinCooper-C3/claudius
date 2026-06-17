import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref } from 'vue'
import { setActivePinia, createPinia } from 'pinia'

// Mock Tauri event API (used by logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Mock settings IPC (used by useCommandRegistry)
vi.mock('@/ipc/settings', () => ({
  invokeGetSetting: vi.fn().mockResolvedValue(null),
  invokeSaveSetting: vi.fn().mockResolvedValue(undefined),
}))

// Mock IPC modules to prevent Tauri invoke calls
vi.mock('@/ipc/browser', () => ({
  invokeListProjects: vi.fn().mockResolvedValue({ projects: [], groups: [] }),
  invokeListSessions: vi.fn().mockResolvedValue([]),
  invokeLoadSession: vi.fn().mockResolvedValue([]),
  invokeUpdateProjectGroup: vi.fn().mockResolvedValue(undefined),
  invokeUpdateProjectOrder: vi.fn().mockResolvedValue(undefined),
  onProjectsUpdated: vi.fn().mockResolvedValue(() => {}),
}))

import { usePaletteSearch } from './usePaletteSearch'
import { useBrowserStore } from '@/stores/useBrowserStore'
import { registerCommand, _resetForTesting } from '@/composables/useCommandRegistry'
import { makeCommand } from '@/test/factories'
import type { ProjectRecord, SessionMeta } from '@/types/browser'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeProject(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id: 'proj-1',
    path: '/path/to/project',
    canonical_path: '/path/to/project',
    slugs: ['proj-1'],
    display_path: '/path/to/project',
    display_name: 'claudius',
    group_id: 'sibling-project',
    sort_order: 0,
    tracked: true,
    config_dirs: [
      {
        path: '/home/.claude',
        project_slug: 'proj-1',
        is_default: true,
        account_uuid: null,
        template_id: null,
      },
    ],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    last_seen_at: '2026-01-01T00:00:00Z',
    hidden: false,
    archived: false,
    sort_preference: 'recent',
    state: 'active',
    ...overrides,
  }
}

function makeSession(overrides: Partial<SessionMeta> = {}): SessionMeta {
  return {
    id: 'sess-1',
    project_id: 'proj-1',
    config_dir: '/home/.claude',
    file_path: '/path/to/session.jsonl',
    file_size: 1000,
    modified_at: new Date().toISOString(),
    first_timestamp: null,
    last_timestamp: null,
    last_prompt: 'add project grouping to sidebar',
    model: 'claude-sonnet-4',
    git_branch: 'master',
    message_count: 10,
    user_message_count: 5,
    assistant_message_count: 5,
    total_input_tokens: 1000,
    total_output_tokens: 500,
    total_cost_usd: null,
    slug: null,
    custom_title: null,
    todo_done_count: null,
    todo_total_count: null,
    todo_current_task: null,
    ...overrides,
  }
}

/**
 * Register a set of test commands in the registry to simulate
 * the app-level commands that would exist at runtime.
 */
function registerTestCommands() {
  registerCommand(makeCommand({ id: 'session.new', label: 'New Session', group: 'Session' }))
  registerCommand(makeCommand({ id: 'app.toggleSidebar', label: 'Toggle Sidebar', group: 'App' }))
  registerCommand(makeCommand({ id: 'app.showShortcuts', label: 'Show Shortcuts', group: 'App' }))
  registerCommand(makeCommand({ id: 'tab.close', label: 'Close Tab', group: 'Tab' }))
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('usePaletteSearch', () => {
  beforeEach(() => {
    _resetForTesting()
    setActivePinia(createPinia())
    vi.useFakeTimers()
  })

  afterEach(() => {
    _resetForTesting()
    vi.useRealTimers()
  })

  // -----------------------------------------------------------------------
  // Registry command results
  // -----------------------------------------------------------------------

  it('returns registry commands for empty query', () => {
    registerTestCommands()
    const query = ref('')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const commands = results.value.filter((r) => r.category === 'commands')
    expect(commands.length).toBe(4)
  })

  it('returns empty results when no commands registered and no data', () => {
    const query = ref('')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    expect(results.value.length).toBe(0)
  })

  it('command results have execute-command action type', () => {
    registerCommand(makeCommand({ id: 'session.new', label: 'New Session', group: 'Session' }))
    const query = ref('')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const commands = results.value.filter((r) => r.category === 'commands')
    expect(commands.length).toBe(1)
    expect(commands[0].action).toEqual({
      type: 'execute-command',
      commandId: 'session.new',
    })
  })

  it('command results include shortcut hint from binding', () => {
    // session.new has a default binding of Ctrl+KeyN
    registerCommand(makeCommand({ id: 'session.new', label: 'New Session', group: 'Session' }))
    const query = ref('')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const cmd = results.value.find((r) => r.id === 'command-session.new')
    expect(cmd).toBeDefined()
    // Ctrl+KeyN -> Ctrl+N
    expect(cmd!.hint).toBe('Ctrl+N')
  })

  it('command without binding has empty hint', () => {
    registerCommand(makeCommand({ id: 'custom.action', label: 'Custom Action', group: 'Custom' }))
    const query = ref('')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const cmd = results.value.find((r) => r.id === 'command-custom.action')
    expect(cmd).toBeDefined()
    expect(cmd!.hint).toBe('')
  })

  it('matches commands by query', () => {
    registerTestCommands()
    const query = ref('new')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const commands = results.value.filter((r) => r.category === 'commands')
    expect(commands.length).toBeGreaterThanOrEqual(1)
    expect(commands.some((c) => c.label === 'New Session')).toBe(true)
  })

  it('groups commands under "Commands" category header', () => {
    registerTestCommands()
    const query = ref('')
    const { groupedResults } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const cmdGroup = groupedResults.value.find((g) => g.category === 'commands')
    expect(cmdGroup).toBeDefined()
    expect(cmdGroup!.label).toBe('Commands')
  })

  // -----------------------------------------------------------------------
  // Recent sessions (regression)
  // -----------------------------------------------------------------------

  it('shows recent sessions when query is empty', () => {
    const browserStore = useBrowserStore()
    browserStore.projects = [makeProject()]
    browserStore.sessions.set('proj-1', [
      makeSession({ id: 'sess-1', last_prompt: 'first session' }),
      makeSession({ id: 'sess-2', last_prompt: 'second session' }),
    ])

    const query = ref('')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const recent = results.value.filter((r) => r.category === 'recent')
    expect(recent.length).toBe(2)
  })

  // -----------------------------------------------------------------------
  // Projects (regression)
  // -----------------------------------------------------------------------

  it('shows projects when query is empty', () => {
    const browserStore = useBrowserStore()
    browserStore.projects = [
      makeProject({ id: 'proj-1', display_name: 'claudius' }),
      makeProject({ id: 'proj-2', display_name: 'sibling-project' }),
    ]

    const query = ref('')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const projects = results.value.filter((r) => r.category === 'projects')
    expect(projects.length).toBe(2)
  })

  it('filters projects by query', () => {
    const browserStore = useBrowserStore()
    browserStore.projects = [
      makeProject({ id: 'proj-1', display_name: 'claudius' }),
      makeProject({ id: 'proj-2', display_name: 'sibling-project' }),
    ]

    const query = ref('clau')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const projects = results.value.filter((r) => r.category === 'projects')
    expect(projects.length).toBe(1)
    expect(projects[0].label).toBe('claudius')
  })

  // -----------------------------------------------------------------------
  // Sessions (regression)
  // -----------------------------------------------------------------------

  it('filters sessions by last_prompt', () => {
    const browserStore = useBrowserStore()
    browserStore.projects = [makeProject()]
    browserStore.sessions.set('proj-1', [
      makeSession({ id: 'sess-1', last_prompt: 'add project grouping' }),
      makeSession({ id: 'sess-2', last_prompt: 'fix sidebar resize bug' }),
    ])

    const query = ref('grouping')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const sessions = results.value.filter((r) => r.category === 'sessions')
    expect(sessions.length).toBe(1)
    expect(sessions[0].label).toBe('add project grouping')
  })

  // -----------------------------------------------------------------------
  // Scoring (regression)
  // -----------------------------------------------------------------------

  it('ranks exact matches above prefix matches', () => {
    const browserStore = useBrowserStore()
    browserStore.projects = [
      makeProject({ id: 'proj-1', display_name: 'claudius' }),
      makeProject({ id: 'proj-2', display_name: 'claudius-core' }),
    ]

    const query = ref('claudius')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const projects = results.value.filter((r) => r.category === 'projects')
    expect(projects.length).toBe(2)
    expect(projects[0].label).toBe('claudius')
    expect(projects[0].score).toBeGreaterThan(projects[1].score)
  })

  it('boosts recent sessions over old ones with identical match quality (recency boost)', () => {
    const browserStore = useBrowserStore()
    browserStore.projects = [makeProject()]
    browserStore.sessions.set('proj-1', [
      makeSession({
        id: 'sess-recent',
        last_prompt: 'refactor logging',
        modified_at: new Date().toISOString(),
      }),
      makeSession({
        id: 'sess-old',
        last_prompt: 'refactor logging',
        modified_at: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    ])

    const query = ref('refactor')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const recent = results.value.find((r) => r.id === 'session-sess-recent')
    const stale = results.value.find((r) => r.id === 'session-sess-old')
    expect(recent).toBeDefined()
    expect(stale).toBeDefined()
    expect(recent!.score).toBeGreaterThan(stale!.score)
  })

  it('gives tracked projects higher score than untracked', () => {
    const browserStore = useBrowserStore()
    browserStore.projects = [
      makeProject({
        id: 'proj-tracked',
        display_name: 'test-tracked',
        group_id: 'work',
      }),
      makeProject({
        id: 'proj-untracked',
        display_name: 'test-untracked',
        group_id: null,
      }),
    ]

    const query = ref('test')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const tracked = results.value.find((r) => r.id === 'project-proj-tracked')
    const untracked = results.value.find((r) => r.id === 'project-proj-untracked')
    expect(tracked).toBeDefined()
    expect(untracked).toBeDefined()
    expect(tracked!.score).toBeGreaterThan(untracked!.score)
  })

  // -----------------------------------------------------------------------
  // Result limits & grouping (regression)
  // -----------------------------------------------------------------------

  it('caps results at 20', () => {
    const browserStore = useBrowserStore()
    const manyProjects = Array.from({ length: 30 }, (_, i) =>
      makeProject({ id: `proj-${i}`, display_name: `project-${i}` }),
    )
    browserStore.projects = manyProjects

    const query = ref('project')
    const { results } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    expect(results.value.length).toBeLessThanOrEqual(20)
  })

  it('groups results by category', () => {
    const browserStore = useBrowserStore()
    browserStore.projects = [makeProject()]
    browserStore.sessions.set('proj-1', [makeSession({ last_prompt: 'add sidebar' })])

    const query = ref('add')
    const { groupedResults } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    const sessionGroup = groupedResults.value.find((g) => g.category === 'sessions')
    expect(sessionGroup).toBeDefined()
    expect(sessionGroup!.label).toBe('Sessions')
  })

  // -----------------------------------------------------------------------
  // Debounce (regression)
  // -----------------------------------------------------------------------

  it('debounces search by 50ms', () => {
    const browserStore = useBrowserStore()
    browserStore.projects = [makeProject({ id: 'proj-1', display_name: 'claudius' })]

    const query = ref('')
    const { results } = usePaletteSearch(query)

    // Change query but don't advance timers enough
    query.value = 'clau'
    vi.advanceTimersByTime(30)

    // At this point, initial empty query ran. 'clau' search hasn't fired yet.

    // Now advance past debounce threshold
    vi.advanceTimersByTime(30)

    const projectsAfter = results.value.filter((r) => r.category === 'projects')
    expect(projectsAfter.length).toBe(1)
    expect(projectsAfter[0].label).toBe('claudius')
  })

  // -----------------------------------------------------------------------
  // resultCount (regression)
  // -----------------------------------------------------------------------

  it('provides resultCount computed', () => {
    registerTestCommands()
    const query = ref('')
    const { resultCount } = usePaletteSearch(query)
    vi.advanceTimersByTime(60)

    // At minimum, the 4 registered commands
    expect(resultCount.value).toBeGreaterThanOrEqual(4)
  })
})
