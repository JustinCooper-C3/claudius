import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'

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

import ContextBadge from './ContextBadge.vue'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mountBadge(props: Record<string, unknown> = {}) {
  return mount(ContextBadge, {
    props: {
      icon: null,
      initials: 'AB',
      ...props,
    },
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ContextBadge', () => {
  // -- Initials rendering ---------------------------------------------------

  it('renders initials text when icon is null', () => {
    const wrapper = mountBadge({ icon: null, initials: 'WK' })
    expect(wrapper.find('.context-badge__text').exists()).toBe(true)
    expect(wrapper.find('.context-badge__text').text()).toBe('WK')
    expect(wrapper.find('.context-badge__icon').exists()).toBe(false)
  })

  it('renders initials text when icon name is not found', () => {
    const wrapper = mountBadge({ icon: 'nonexistent', initials: 'NF' })
    expect(wrapper.find('.context-badge__text').exists()).toBe(true)
    expect(wrapper.find('.context-badge__text').text()).toBe('NF')
    expect(wrapper.find('.context-badge__icon').exists()).toBe(false)
  })

  // -- SVG rendering --------------------------------------------------------

  it('renders SVG via v-html when icon is set and found', () => {
    const wrapper = mountBadge({ icon: 'algorithm', initials: 'AL' })
    const iconEl = wrapper.find('.context-badge__icon')
    expect(iconEl.exists()).toBe(true)
    expect(iconEl.html()).toContain('<svg')
    expect(wrapper.find('.context-badge__text').exists()).toBe(false)
    expect(mockGetSvg).toHaveBeenCalledWith('algorithm')
  })

  it('icon element has aria-hidden="true"', () => {
    const wrapper = mountBadge({ icon: 'algorithm', initials: 'AL' })
    const iconEl = wrapper.find('.context-badge__icon')
    expect(iconEl.attributes('aria-hidden')).toBe('true')
  })

  // -- Active state ---------------------------------------------------------

  it('applies active class when active=true', () => {
    const wrapper = mountBadge({ active: true })
    expect(wrapper.find('.context-badge--active').exists()).toBe(true)
  })

  it('does not apply active class when active=false', () => {
    const wrapper = mountBadge({ active: false })
    expect(wrapper.find('.context-badge--active').exists()).toBe(false)
  })

  // -- Size prop ------------------------------------------------------------

  it('applies default size of 36px', () => {
    const wrapper = mountBadge()
    const badge = wrapper.find('.context-badge')
    expect(badge.attributes('style')).toContain('width: 36px')
    expect(badge.attributes('style')).toContain('height: 36px')
  })

  it('applies custom size of 28px', () => {
    const wrapper = mountBadge({ size: 28 })
    const badge = wrapper.find('.context-badge')
    expect(badge.attributes('style')).toContain('width: 28px')
    expect(badge.attributes('style')).toContain('height: 28px')
  })

  it('scales icon inner size with badge size', () => {
    const wrapper = mountBadge({ icon: 'algorithm', size: 36 })
    const iconEl = wrapper.find('.context-badge__icon')
    // 36 * 0.55 = 19.8 -> rounded to 20
    expect(iconEl.attributes('style')).toContain('width: 20px')
    expect(iconEl.attributes('style')).toContain('height: 20px')
  })
})
