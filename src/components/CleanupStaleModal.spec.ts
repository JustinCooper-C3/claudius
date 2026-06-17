import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

import CleanupStaleModal from './CleanupStaleModal.vue'
import { makeProject } from '@/test/factories'
import { useBrowserStore } from '@/stores/useBrowserStore'
import type { ProjectRecord } from '@/types/browser'

// ---------------------------------------------------------------------------
// Mocks — Tauri + IPC + logger bridge
// ---------------------------------------------------------------------------

vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

vi.mock('@/ipc/browser', () => ({
  invokeListProjects: vi.fn().mockResolvedValue({
    version: 3,
    projects: {},
    groups: {},
  }),
  invokeListSessions: vi.fn().mockResolvedValue([]),
  invokeReorderGroups: vi.fn(),
  invokeUpdateProjectGroup: vi.fn(),
  invokeUpdateProjectOrder: vi.fn(),
  invokeCreateGroup: vi.fn(),
  invokeRenameGroup: vi.fn(),
  invokeDeleteGroup: vi.fn(),
  invokeRenameProject: vi.fn(),
  invokeHideProject: vi.fn(),
  invokeBulkUpdateProjects: vi.fn(),
  invokeUpdateSortPreference: vi.fn(),
  invokeUpdateGroupAppearance: vi.fn(),
  invokeArchiveProject: vi.fn().mockResolvedValue(undefined),
  invokeRestoreProject: vi.fn().mockResolvedValue(undefined),
  invokeDeleteProject: vi.fn().mockResolvedValue(undefined),
  invokeRelocateProject: vi.fn(),
  invokeListStaleProjects: vi.fn().mockResolvedValue([]),
  onProjectsUpdated: vi.fn().mockResolvedValue(() => {}),
}))

// Grab mocked IPC fns for assertions
import { invokeArchiveProject, invokeDeleteProject, invokeListStaleProjects } from '@/ipc/browser'

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeStaleProject(id: string, overrides = {}) {
  return makeProject({
    id,
    state: 'stale',
    last_seen_at: '2026-02-01T00:00:00Z',
    display_name: `Project ${id}`,
    display_path: `C:\\dev\\${id}`,
    ...overrides,
  })
}

// ---------------------------------------------------------------------------
// Mounting helper — teleport target must exist for BaseModal
// ---------------------------------------------------------------------------

function mountModal(props: { modelValue: boolean }, seedProjects: ProjectRecord[] = []) {
  document.body.innerHTML = ''
  const pinia = createPinia()
  setActivePinia(pinia)
  // Seed store.projects so archive/delete actions find their targets
  if (seedProjects.length > 0) {
    const store = useBrowserStore()
    store.projects = seedProjects
  }
  return mount(CleanupStaleModal, {
    props,
    global: {
      plugins: [pinia],
      stubs: {
        Teleport: true, // render teleported content inline for easier queries
      },
    },
    attachTo: document.body,
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CleanupStaleModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    ;(invokeListStaleProjects as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(invokeArchiveProject as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
    ;(invokeDeleteProject as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
  })

  it('opens and fetches stale projects on open', async () => {
    ;(invokeListStaleProjects as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      makeStaleProject('a'),
    ])

    const wrapper = mountModal({ modelValue: false })
    expect(invokeListStaleProjects).not.toHaveBeenCalled()

    await wrapper.setProps({ modelValue: true })
    await flushPromises()

    expect(invokeListStaleProjects).toHaveBeenCalledTimes(1)
    // One list row rendered
    expect(wrapper.findAll('.cleanup-stale__item')).toHaveLength(1)
    wrapper.unmount()
  })

  it('renders all stale projects with checkboxes pre-selected', async () => {
    const stale = [makeStaleProject('a'), makeStaleProject('b'), makeStaleProject('c')]
    ;(invokeListStaleProjects as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(stale)

    const wrapper = mountModal({ modelValue: true })
    await flushPromises()

    const checkboxes = wrapper.findAll<HTMLInputElement>('input[type="checkbox"]')
    expect(checkboxes).toHaveLength(3)
    for (const cb of checkboxes) {
      expect((cb.element as HTMLInputElement).checked).toBe(true)
    }
    // Names and paths surface in the UI
    expect(wrapper.text()).toContain('Project a')
    expect(wrapper.text()).toContain('C:\\dev\\a')
    wrapper.unmount()
  })

  it('archive selected calls archiveProject for each checked id', async () => {
    const stale = [makeStaleProject('a'), makeStaleProject('b')]
    ;(invokeListStaleProjects as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(stale)

    const wrapper = mountModal({ modelValue: true }, stale)
    await flushPromises()

    await wrapper.find('[data-testid="cleanup-archive-selected"]').trigger('click')
    await flushPromises()

    expect(invokeArchiveProject).toHaveBeenCalledTimes(2)
    expect(invokeArchiveProject).toHaveBeenCalledWith('a')
    expect(invokeArchiveProject).toHaveBeenCalledWith('b')
    // Modal emits close after action completes
    expect(wrapper.emitted('update:modelValue')).toBeTruthy()
    const lastEmit = wrapper.emitted('update:modelValue')!.at(-1)
    expect(lastEmit).toEqual([false])
    wrapper.unmount()
  })

  it('delete selected calls deleteProject after confirmation', async () => {
    const stale = [makeStaleProject('a'), makeStaleProject('b')]
    ;(invokeListStaleProjects as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(stale)

    const wrapper = mountModal({ modelValue: true })
    await flushPromises()

    // First click on "Delete selected" reveals inline confirmation (no IPC yet)
    await wrapper.find('[data-testid="cleanup-delete-selected"]').trigger('click')
    expect(invokeDeleteProject).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="cleanup-delete-confirm"]').exists()).toBe(true)

    // Confirm deletion
    await wrapper.find('[data-testid="cleanup-delete-confirm"]').trigger('click')
    await flushPromises()

    expect(invokeDeleteProject).toHaveBeenCalledTimes(2)
    expect(invokeDeleteProject).toHaveBeenCalledWith('a')
    expect(invokeDeleteProject).toHaveBeenCalledWith('b')
    // Closes after success
    const emitted = wrapper.emitted('update:modelValue')
    expect(emitted?.at(-1)).toEqual([false])
    wrapper.unmount()
  })

  it('delete confirmation can be cancelled without mutating', async () => {
    ;(invokeListStaleProjects as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      makeStaleProject('a'),
    ])
    const wrapper = mountModal({ modelValue: true })
    await flushPromises()

    await wrapper.find('[data-testid="cleanup-delete-selected"]').trigger('click')
    await wrapper.find('[data-testid="cleanup-delete-cancel"]').trigger('click')
    expect(invokeDeleteProject).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('active/offline/archived projects never appear (store feed only contains stale)', async () => {
    // Only what the Stale IPC returns is shown — the component does not
    // apply its own filter. Backend guarantees state === 'stale' per T-014.
    ;(invokeListStaleProjects as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      makeStaleProject('stale-1'),
      makeStaleProject('stale-2'),
    ])

    const wrapper = mountModal({ modelValue: true })
    await flushPromises()

    const items = wrapper.findAll('.cleanup-stale__item')
    expect(items).toHaveLength(2)
    // Sanity: text doesn't leak any non-stale labels from elsewhere
    expect(wrapper.text()).not.toContain('Active')
    expect(wrapper.text()).not.toContain('Offline')
    expect(wrapper.text()).not.toContain('Archived')
    wrapper.unmount()
  })

  it('close button emits update:modelValue false', async () => {
    ;(invokeListStaleProjects as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mountModal({ modelValue: true })
    await flushPromises()

    await wrapper.find('[data-testid="cleanup-close"]').trigger('click')
    const emitted = wrapper.emitted('update:modelValue')
    expect(emitted).toBeTruthy()
    expect(emitted!.at(-1)).toEqual([false])
    wrapper.unmount()
  })

  it('renders the ADR-010 reassurance line', async () => {
    ;(invokeListStaleProjects as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      makeStaleProject('a'),
    ])
    const wrapper = mountModal({ modelValue: true })
    await flushPromises()
    expect(wrapper.text()).toContain("This never modifies Claude Code's own data")
    wrapper.unmount()
  })

  it('shows empty state when no stale projects', async () => {
    ;(invokeListStaleProjects as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mountModal({ modelValue: true })
    await flushPromises()
    expect(wrapper.text()).toContain('No stale projects')
    wrapper.unmount()
  })
})
