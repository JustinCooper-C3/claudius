import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'

import type { GroupStatus } from '@/composables/useGroupStatus'
import type { GroupRecord } from '@/types'

// ---------------------------------------------------------------------------
// Mock usePixelarticons — must be before importing the component
// ---------------------------------------------------------------------------

const MOCK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24"/></svg>'

const mockGetSvg = vi.fn((name: string) => {
  if (name === 'algorithm') return MOCK_SVG
  return null
})

vi.mock('@/composables', () => ({
  usePixelarticons: () => ({
    iconNames: { value: ['algorithm'] },
    getSvg: mockGetSvg,
    search: () => ['algorithm'],
    count: 1,
  }),
}))

import SidebarRailBadge from './SidebarRailBadge.vue'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const IDLE_STATUS: GroupStatus = {
  priority: 'idle',
  errorCount: 0,
  runningCount: 0,
  doneCount: 0,
}

function makeGroup(overrides: Partial<GroupRecord> = {}): GroupRecord {
  return {
    id: 'g-1',
    name: 'Work',
    sort_order: 0,
    collapsed: false,
    icon: null,
    initials: null,
    ...overrides,
  }
}

function mountBadge(props: Record<string, unknown> = {}) {
  return mount(SidebarRailBadge, {
    props: {
      group: null,
      badgeType: 'ungrouped',
      isActive: false,
      status: IDLE_STATUS,
      ...props,
    },
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('SidebarRailBadge', () => {
  // -- Badge text -----------------------------------------------------------

  it('renders 2-letter abbreviation from group name', () => {
    const wrapper = mountBadge({
      group: makeGroup({ name: 'Work' }),
      badgeType: 'group',
    })
    expect(wrapper.text()).toContain('WO')
  })

  it('uppercases the 2-letter abbreviation', () => {
    const wrapper = mountBadge({
      group: makeGroup({ name: 'personal' }),
      badgeType: 'group',
    })
    expect(wrapper.text()).toContain('PE')
  })

  it('renders .. for ungrouped badge type', () => {
    const wrapper = mountBadge({ badgeType: 'ungrouped' })
    expect(wrapper.text()).toContain('..')
  })

  it('renders + for add badge type', () => {
    const wrapper = mountBadge({ badgeType: 'add' })
    expect(wrapper.text()).toContain('+')
  })

  it('renders ?? when group type has null group', () => {
    const wrapper = mountBadge({ group: null, badgeType: 'group' })
    expect(wrapper.text()).toContain('??')
  })

  // -- Active state ---------------------------------------------------------

  it('applies active class when isActive=true', () => {
    const wrapper = mountBadge({ badgeType: 'ungrouped', isActive: true })
    expect(wrapper.find('.sidebar-rail-badge--active').exists()).toBe(true)
  })

  it('does not apply active class when isActive=false', () => {
    const wrapper = mountBadge({ badgeType: 'ungrouped', isActive: false })
    expect(wrapper.find('.sidebar-rail-badge--active').exists()).toBe(false)
  })

  // -- Status dot -----------------------------------------------------------

  it('renders status dot with error class when priority is error', () => {
    const status: GroupStatus = {
      priority: 'error',
      errorCount: 2,
      runningCount: 0,
      doneCount: 0,
    }
    const wrapper = mountBadge({ badgeType: 'ungrouped', status })
    expect(wrapper.find('.sidebar-rail-badge__status-dot--error').exists()).toBe(true)
  })

  it('renders status dot with running class when priority is running', () => {
    const status: GroupStatus = {
      priority: 'running',
      errorCount: 0,
      runningCount: 1,
      doneCount: 0,
    }
    const wrapper = mountBadge({ badgeType: 'ungrouped', status })
    expect(wrapper.find('.sidebar-rail-badge__status-dot--running').exists()).toBe(true)
  })

  it('renders status dot with done class when priority is done', () => {
    const status: GroupStatus = {
      priority: 'done',
      errorCount: 0,
      runningCount: 0,
      doneCount: 3,
    }
    const wrapper = mountBadge({ badgeType: 'ungrouped', status })
    expect(wrapper.find('.sidebar-rail-badge__status-dot--done').exists()).toBe(true)
  })

  it('renders done count when priority=done and doneCount > 0', () => {
    const status: GroupStatus = {
      priority: 'done',
      errorCount: 0,
      runningCount: 0,
      doneCount: 5,
    }
    const wrapper = mountBadge({ badgeType: 'ungrouped', status })
    expect(wrapper.find('.sidebar-rail-badge__status-count').text()).toBe('5')
  })

  it('does not render status dot when priority is idle', () => {
    const wrapper = mountBadge({ badgeType: 'ungrouped', status: IDLE_STATUS })
    expect(wrapper.find('.sidebar-rail-badge__status').exists()).toBe(false)
  })

  // -- ARIA -----------------------------------------------------------------

  it('has role="tab" on the button', () => {
    const wrapper = mountBadge({ badgeType: 'ungrouped' })
    expect(wrapper.find('button').attributes('role')).toBe('tab')
  })

  it('sets aria-selected=true when active', () => {
    const wrapper = mountBadge({ badgeType: 'ungrouped', isActive: true })
    expect(wrapper.find('button').attributes('aria-selected')).toBe('true')
  })

  it('sets aria-selected=false when not active', () => {
    const wrapper = mountBadge({ badgeType: 'ungrouped', isActive: false })
    expect(wrapper.find('button').attributes('aria-selected')).toBe('false')
  })

  it('has aria-label with group name for group type', () => {
    const wrapper = mountBadge({
      group: makeGroup({ name: 'Engineering' }),
      badgeType: 'group',
    })
    expect(wrapper.find('button').attributes('aria-label')).toBe('Engineering')
  })

  it('has aria-label "Ungrouped" for ungrouped type', () => {
    const wrapper = mountBadge({ badgeType: 'ungrouped' })
    expect(wrapper.find('button').attributes('aria-label')).toBe('Ungrouped')
  })

  // -- Events ---------------------------------------------------------------

  it('emits select on click', async () => {
    const wrapper = mountBadge({ badgeType: 'ungrouped' })
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('select')).toHaveLength(1)
  })

  it('emits contextmenu on right-click for group type', async () => {
    const wrapper = mountBadge({
      group: makeGroup(),
      badgeType: 'group',
    })
    await wrapper.find('button').trigger('contextmenu')
    expect(wrapper.emitted('contextmenu')).toHaveLength(1)
  })

  // -- Add badge special behavior -------------------------------------------

  it('add badge always has aria-selected=false', () => {
    const wrapper = mountBadge({ badgeType: 'add', isActive: false })
    expect(wrapper.find('button').attributes('aria-selected')).toBe('false')
  })

  // -- Icon & initials rendering (context badge customization) --------------

  it('renders auto-derived text when icon and initials are both null', () => {
    const wrapper = mountBadge({
      group: makeGroup({ name: 'Prototyping', icon: null, initials: null }),
      badgeType: 'group',
    })
    expect(wrapper.find('.context-badge__text').exists()).toBe(true)
    expect(wrapper.text()).toContain('PR')
    expect(wrapper.find('.context-badge__icon').exists()).toBe(false)
  })

  it('renders custom initials when initials is set', () => {
    const wrapper = mountBadge({
      group: makeGroup({ name: 'Work', initials: 'WK', icon: null }),
      badgeType: 'group',
    })
    expect(wrapper.find('.context-badge__text').exists()).toBe(true)
    expect(wrapper.text()).toContain('WK')
    expect(wrapper.find('.context-badge__icon').exists()).toBe(false)
  })

  it('renders SVG via v-html when icon is set', () => {
    const wrapper = mountBadge({
      group: makeGroup({ name: 'Work', icon: 'algorithm', initials: null }),
      badgeType: 'group',
    })
    const iconEl = wrapper.find('.context-badge__icon')
    expect(iconEl.exists()).toBe(true)
    expect(iconEl.html()).toContain('<svg')
    expect(wrapper.find('.context-badge__text').exists()).toBe(false)
    expect(mockGetSvg).toHaveBeenCalledWith('algorithm')
  })

  it('icon takes priority over initials when both are set', () => {
    const wrapper = mountBadge({
      group: makeGroup({ name: 'Work', icon: 'algorithm', initials: 'WK' }),
      badgeType: 'group',
    })
    const iconEl = wrapper.find('.context-badge__icon')
    expect(iconEl.exists()).toBe(true)
    expect(iconEl.html()).toContain('<svg')
    // Text span should not render
    expect(wrapper.find('.context-badge__text').exists()).toBe(false)
  })

  it('ungrouped badge still renders .. and add badge still renders +', () => {
    const ungrouped = mountBadge({ badgeType: 'ungrouped' })
    expect(ungrouped.text()).toContain('..')

    const add = mountBadge({ badgeType: 'add' })
    expect(add.text()).toContain('+')
  })

  it('icon container has aria-hidden="true"', () => {
    const wrapper = mountBadge({
      group: makeGroup({ name: 'Work', icon: 'algorithm' }),
      badgeType: 'group',
    })
    const iconEl = wrapper.find('.context-badge__icon')
    expect(iconEl.attributes('aria-hidden')).toBe('true')
  })
})
