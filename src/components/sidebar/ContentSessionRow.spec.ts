import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'

import { makeSessionRowData } from '@/test/factories'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

// Icon set: avoid loading 2200 raw SVGs per test file
vi.mock('@/composables/usePixelarticons', () => ({
  usePixelarticons: () => ({
    getSvg: (name: string) => `<svg data-icon="${name}"></svg>`,
  }),
}))

import ContentSessionRow from './ContentSessionRow.vue'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mountRow(props: Record<string, unknown> = {}) {
  return mount(ContentSessionRow, {
    props: {
      session: makeSessionRowData({ title: 'Fix auth flow' }),
      isSelected: false,
      isOpenInTab: false,
      isFlat: false,
      showCodebaseTag: false,
      ...props,
    },
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ContentSessionRow', () => {
  // -- Resume affordance (R-003.1) -------------------------------------------

  it('renders exactly one resume button per row', () => {
    const wrapper = mountRow()
    expect(wrapper.findAll('button.content-session__resume')).toHaveLength(1)
  })

  it('emits open-in-terminal when the resume button is clicked', async () => {
    const wrapper = mountRow()
    await wrapper.find('.content-session__resume').trigger('click')
    expect(wrapper.emitted('open-in-terminal')).toHaveLength(1)
  })

  // -- Propagation stop (R-003.2) ---------------------------------------------

  it('does not emit click on the row when the resume button is clicked', async () => {
    const wrapper = mountRow()
    await wrapper.find('.content-session__resume').trigger('click')
    expect(wrapper.emitted('open-in-terminal')).toHaveLength(1)
    expect(wrapper.emitted('click')).toBeUndefined()
  })

  // -- Accessible naming (R-003.3, R-004.1) -----------------------------------

  it('names the action and session in aria-label and title', () => {
    const wrapper = mountRow()
    const button = wrapper.find('.content-session__resume')
    expect(button.attributes('aria-label')).toBe('Resume session Fix auth flow in new split')
    expect(button.attributes('title')).toBe('Resume session Fix auth flow in new split')
  })

  it('marks the terminal icon as decorative (aria-hidden)', () => {
    const wrapper = mountRow()
    const icon = wrapper.find('.content-session__resume span')
    expect(icon.attributes('aria-hidden')).toBe('true')
    expect(icon.html()).toContain('data-icon="terminal"')
  })

  // -- Keyboard reachability while visually hidden (R-003.1, R-004.2) ---------

  it('keeps the resume button in the tab order without display:none or hidden', () => {
    const wrapper = mountRow()
    const button = wrapper.find<HTMLButtonElement>('.content-session__resume')
    expect(button.exists()).toBe(true)
    // Native button stays in the tab order: no tabindex removal, no hidden attr,
    // no inline display:none (visibility is opacity-only via CSS).
    expect(button.element.tabIndex).toBe(0)
    expect(button.attributes('tabindex')).not.toBe('-1')
    expect(button.attributes('hidden')).toBeUndefined()
    expect(button.attributes('style') ?? '').not.toContain('display: none')
  })

  it('is focusable via keyboard navigation', () => {
    const wrapper = mountRow()
    try {
      document.body.appendChild(wrapper.element)
      const button = wrapper.find<HTMLButtonElement>('.content-session__resume')
      button.element.focus()
      expect(document.activeElement).toBe(button.element)
    } finally {
      wrapper.element.remove()
    }
  })

  // -- Reserved-slot layout (R-003.5) ------------------------------------------

  it('places the reserved resume slot between the info container and the tab dot', () => {
    const wrapper = mountRow({ isOpenInTab: true })
    const children = Array.from(wrapper.element.children)
    const infoIndex = children.findIndex((el) => el.classList.contains('content-session__info'))
    const resumeIndex = children.findIndex((el) => el.classList.contains('content-session__resume'))
    const dotIndex = children.findIndex((el) => el.classList.contains('content-session__tab-dot'))
    expect(infoIndex).toBeGreaterThanOrEqual(0)
    expect(resumeIndex).toBeGreaterThan(infoIndex)
    expect(dotIndex).toBeGreaterThan(resumeIndex)
    // The truncating title structure inside the info container is intact.
    expect(wrapper.find('.content-session__info .content-session__title').exists()).toBe(true)
  })

  // -- Unchanged row behaviors (R-003.4) ---------------------------------------

  it('emits click with the mouse event when the row is clicked', async () => {
    const wrapper = mountRow()
    await wrapper.trigger('click')
    const emitted = wrapper.emitted<MouseEvent[]>('click')
    expect(emitted).toHaveLength(1)
    expect(emitted?.[0][0]).toBeInstanceOf(MouseEvent)
    expect(wrapper.emitted('open-in-terminal')).toBeUndefined()
  })

  it('emits contextmenu with the mouse event on right-click', async () => {
    const wrapper = mountRow()
    await wrapper.trigger('contextmenu')
    const emitted = wrapper.emitted<MouseEvent[]>('contextmenu')
    expect(emitted).toHaveLength(1)
    expect(emitted?.[0][0]).toBeInstanceOf(MouseEvent)
  })

  it('renders selection state via class and aria-selected', () => {
    const selected = mountRow({ isSelected: true })
    expect(selected.classes()).toContain('content-session--selected')
    expect(selected.attributes('aria-selected')).toBe('true')

    const unselected = mountRow({ isSelected: false })
    expect(unselected.classes()).not.toContain('content-session--selected')
    expect(unselected.attributes('aria-selected')).toBe('false')
  })

  it('renders the open-in-tab dot only when isOpenInTab is true', () => {
    const open = mountRow({ isOpenInTab: true })
    expect(open.find('.content-session__tab-dot').exists()).toBe(true)

    const closed = mountRow({ isOpenInTab: false })
    expect(closed.find('.content-session__tab-dot').exists()).toBe(false)
  })
})
