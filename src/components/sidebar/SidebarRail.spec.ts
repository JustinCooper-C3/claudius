import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import { nextTick } from 'vue'

import SidebarRail from './SidebarRail.vue'
import type { GroupRecord, ProjectRecord } from '@/types'
import type { GroupStatus } from '@/composables/useGroupStatus'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const IDLE_STATUS: GroupStatus = {
  priority: 'idle',
  errorCount: 0,
  runningCount: 0,
  doneCount: 0,
}

const mockGetGroupStatus = vi.fn<(groupId: string) => GroupStatus>().mockReturnValue(IDLE_STATUS)

vi.mock('@/composables/useGroupStatus', () => ({
  useGroupStatus: () => ({
    getGroupStatus: mockGetGroupStatus,
  }),
}))

// Mock IPC modules (required by useBrowserStore)
vi.mock('@/ipc/browser', () => ({
  invokeListProjects: vi.fn().mockResolvedValue({ projects: [], groups: [] }),
  invokeListSessions: vi.fn().mockResolvedValue([]),
  invokeLoadSession: vi.fn().mockResolvedValue([]),
  invokeUpdateProjectGroup: vi.fn().mockResolvedValue(undefined),
  invokeUpdateProjectOrder: vi.fn().mockResolvedValue(undefined),
  invokeCreateGroup: vi.fn().mockResolvedValue(undefined),
  invokeRenameGroup: vi.fn().mockResolvedValue(undefined),
  invokeDeleteGroup: vi.fn().mockResolvedValue(undefined),
  invokeReorderGroups: vi.fn().mockResolvedValue(undefined),
  invokeBulkUpdateProjects: vi.fn().mockResolvedValue(undefined),
  invokeUpdateGroupAppearance: vi.fn().mockResolvedValue(undefined),
  onProjectsUpdated: vi.fn().mockReturnValue(() => {}),
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeGroup(id: string, name: string, sortOrder = 0): GroupRecord {
  return { id, name, sort_order: sortOrder, collapsed: false, icon: null, initials: null }
}

function makeProject(id: string, groupId: string | null = null): ProjectRecord {
  const path = `/test/${id}`
  const now = new Date().toISOString()
  return {
    id,
    path,
    canonical_path: path,
    slugs: [id],
    display_path: path,
    display_name: id,
    group_id: groupId,
    hidden: false,
    archived: false,
    sort_order: 0,
    tracked: true,
    config_dirs: [],
    created_at: now,
    updated_at: now,
    last_seen_at: now,
    sort_preference: 'recent',
    state: 'active',
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('SidebarRail', () => {
  let wrapper: VueWrapper

  beforeEach(() => {
    setActivePinia(createPinia())
    mockGetGroupStatus.mockReturnValue(IDLE_STATUS)
  })

  afterEach(() => {
    wrapper?.unmount()
  })

  function mountRail(props: Record<string, unknown> = {}) {
    wrapper = mount(SidebarRail, {
      props: {
        selectedGroupId: '__ungrouped__',
        ...props,
      },
      // Stub teleported/heavy child components to avoid body pollution and external deps
      global: {
        stubs: {
          BaseContextMenu: true,
          ContextSettingsModal: true,
        },
      },
    })
    return wrapper
  }

  /** Populate the browser store with test data. */
  async function seedStore(groups: GroupRecord[], projects: ProjectRecord[]) {
    const { useBrowserStore } = await import('@/stores/useBrowserStore')
    const store = useBrowserStore()
    // Directly set internal state via $patch
    store.$patch((state) => {
      ;(state as any).groups = groups
      ;(state as any).projects = projects
    })
    await nextTick()
  }

  // -- Structure ------------------------------------------------------------

  it('has role="tablist" with aria-orientation="vertical"', () => {
    mountRail()
    const rail = wrapper.find('.sidebar-rail')
    expect(rail.attributes('role')).toBe('tablist')
    expect(rail.attributes('aria-orientation')).toBe('vertical')
  })

  it('has aria-label "Project groups"', () => {
    mountRail()
    expect(wrapper.find('.sidebar-rail').attributes('aria-label')).toBe('Project groups')
  })

  // -- Group badges ---------------------------------------------------------

  it('renders group badges in store.sortedGroups order', async () => {
    mountRail()
    await seedStore(
      [makeGroup('g-2', 'Beta', 1), makeGroup('g-1', 'Alpha', 0)],
      [makeProject('p-1', 'g-1')],
    )

    const badges = wrapper.findAllComponents({ name: 'SidebarRailBadge' })
    // alpha(0), beta(1), add(last)
    const groupBadges = badges.filter((b) => b.props('badgeType') === 'group')
    expect(groupBadges).toHaveLength(2)
    expect(groupBadges[0].props('group')?.name).toBe('Alpha')
    expect(groupBadges[1].props('group')?.name).toBe('Beta')
  })

  // -- Ungrouped badge ------------------------------------------------------

  it('hides ungrouped badge when no ungrouped projects exist', async () => {
    mountRail()
    await seedStore([makeGroup('g-1', 'Work', 0)], [makeProject('p-1', 'g-1')])

    const ungrouped = wrapper
      .findAllComponents({ name: 'SidebarRailBadge' })
      .filter((b) => b.props('badgeType') === 'ungrouped')
    expect(ungrouped).toHaveLength(0)
  })

  it('shows ungrouped badge when ungrouped projects exist', async () => {
    mountRail()
    await seedStore([makeGroup('g-1', 'Work', 0)], [makeProject('p-1', null)])

    const ungrouped = wrapper
      .findAllComponents({ name: 'SidebarRailBadge' })
      .filter((b) => b.props('badgeType') === 'ungrouped')
    expect(ungrouped).toHaveLength(1)
  })

  // -- Add button -----------------------------------------------------------

  it('renders add button at bottom', () => {
    mountRail()
    const badges = wrapper.findAllComponents({ name: 'SidebarRailBadge' })
    const last = badges[badges.length - 1]
    expect(last.props('badgeType')).toBe('add')
  })

  // -- Events ---------------------------------------------------------------

  it('emits select-group with group id when group badge clicked', async () => {
    mountRail()
    await seedStore([makeGroup('g-1', 'Work', 0)], [makeProject('p-1', 'g-1')])

    const groupBadges = wrapper
      .findAllComponents({ name: 'SidebarRailBadge' })
      .filter((b) => b.props('badgeType') === 'group')
    groupBadges[0].vm.$emit('select')
    await nextTick()
    expect(wrapper.emitted('select-group')).toBeDefined()
    const events = wrapper.emitted('select-group')!
    // Find the event with 'g-1'
    const hasGroupEvent = events.some((args) => args[0] === 'g-1')
    expect(hasGroupEvent).toBe(true)
  })

  it('emits select-group with "__ungrouped__" when ungrouped badge clicked', async () => {
    mountRail()
    await seedStore([], [makeProject('p-1', null)])

    const ungrouped = wrapper
      .findAllComponents({ name: 'SidebarRailBadge' })
      .filter((b) => b.props('badgeType') === 'ungrouped')
    expect(ungrouped).toHaveLength(1)
    ungrouped[0].vm.$emit('select')
    await nextTick()

    const events = wrapper.emitted('select-group')!
    const hasUngroupedEvent = events.some((args) => args[0] === '__ungrouped__')
    expect(hasUngroupedEvent).toBe(true)
  })

  // -- Dividers -------------------------------------------------------------

  it('renders separator divider before add button', () => {
    mountRail()
    const dividers = wrapper.findAll('[role="separator"]')
    expect(dividers.length).toBeGreaterThanOrEqual(1)
  })

  // -- Context menu: Settings integration ----------------------------------

  describe('context menu settings integration', () => {
    it('includes "Settings" as the first context menu item for group badges', async () => {
      mountRail()
      await seedStore([makeGroup('g-1', 'Work', 0)], [makeProject('p-1', 'g-1')])

      // Trigger contextmenu on the group badge
      const groupBadges = wrapper
        .findAllComponents({ name: 'SidebarRailBadge' })
        .filter((b) => b.props('badgeType') === 'group')
      expect(groupBadges).toHaveLength(1)

      groupBadges[0].vm.$emit(
        'contextmenu',
        new MouseEvent('contextmenu', { clientX: 100, clientY: 200 }),
      )
      await nextTick()

      // The stubbed BaseContextMenu receives the items as props
      const contextMenu = wrapper.findComponent({ name: 'BaseContextMenu' })
      const items = contextMenu.props('items') as Array<{ label?: string; action?: string }>
      expect(items.length).toBeGreaterThanOrEqual(1)
      expect(items[0]).toEqual({ label: 'Settings', action: 'settings' })
    })

    it('opens settings modal with correct group when "Settings" is selected', async () => {
      mountRail()
      const testGroup = makeGroup('g-1', 'Work', 0)
      await seedStore([testGroup], [makeProject('p-1', 'g-1')])

      // Trigger contextmenu on the group badge to set contextMenuGroupId
      const groupBadges = wrapper
        .findAllComponents({ name: 'SidebarRailBadge' })
        .filter((b) => b.props('badgeType') === 'group')
      groupBadges[0].vm.$emit(
        'contextmenu',
        new MouseEvent('contextmenu', { clientX: 100, clientY: 200 }),
      )
      await nextTick()

      // Simulate selecting "Settings" from the context menu
      const contextMenu = wrapper.findComponent({ name: 'BaseContextMenu' })
      contextMenu.vm.$emit('select', 'settings')
      await nextTick()

      // The ContextSettingsModal should now be open with the correct group
      const settingsModal = wrapper.findComponent({ name: 'ContextSettingsModal' })
      expect(settingsModal.props('open')).toBe(true)
      expect(settingsModal.props('group')).toMatchObject({
        id: 'g-1',
        name: 'Work',
      })
    })

    it('does not open context menu for ungrouped badge', async () => {
      mountRail()
      await seedStore([makeGroup('g-1', 'Work', 0)], [makeProject('p-1', null)])

      // The ungrouped badge's contextmenu handler is a no-op `() => {}`
      // so emitting contextmenu on it should NOT set contextMenuGroupId.
      // We verify by checking that the BaseContextMenu stays closed (open=false).
      const ungroupedBadges = wrapper
        .findAllComponents({ name: 'SidebarRailBadge' })
        .filter((b) => b.props('badgeType') === 'ungrouped')
      expect(ungroupedBadges).toHaveLength(1)

      // The ungrouped badge binds @contextmenu="() => {}" — a no-op.
      // Even if we emit contextmenu on it, the rail's handleBadgeContextMenu
      // is never called, so the context menu stays closed.
      ungroupedBadges[0].vm.$emit('contextmenu', new MouseEvent('contextmenu'))
      await nextTick()

      const contextMenu = wrapper.findComponent({ name: 'BaseContextMenu' })
      expect(contextMenu.props('open')).toBe(false)
    })

    it('does not open context menu for add badge', async () => {
      mountRail()
      await seedStore([makeGroup('g-1', 'Work', 0)], [makeProject('p-1', 'g-1')])

      const addBadges = wrapper
        .findAllComponents({ name: 'SidebarRailBadge' })
        .filter((b) => b.props('badgeType') === 'add')
      expect(addBadges).toHaveLength(1)

      // The add badge binds @contextmenu="() => {}" — a no-op.
      addBadges[0].vm.$emit('contextmenu', new MouseEvent('contextmenu'))
      await nextTick()

      const contextMenu = wrapper.findComponent({ name: 'BaseContextMenu' })
      expect(contextMenu.props('open')).toBe(false)
    })
  })
})
