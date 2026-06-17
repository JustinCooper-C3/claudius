import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick, computed } from 'vue'

import ContextSettingsModal from './ContextSettingsModal.vue'
import type { GroupRecord } from '@/types'

// ---------------------------------------------------------------------------
// Mock usePixelarticons
// ---------------------------------------------------------------------------

const TEST_ICONS: Record<string, string> = {
  'arrow-left': '<svg data-icon="arrow-left">arrow-left</svg>',
  'arrow-right': '<svg data-icon="arrow-right">arrow-right</svg>',
  heart: '<svg data-icon="heart">heart</svg>',
  folder: '<svg data-icon="folder">folder</svg>',
  star: '<svg data-icon="star">star</svg>',
}

const TEST_ICON_NAMES = Object.keys(TEST_ICONS).sort()

vi.mock('@/composables', () => ({
  usePixelarticons: () => ({
    iconNames: computed(() => TEST_ICON_NAMES),
    getSvg: (name: string) => TEST_ICONS[name] ?? null,
    search: (query: string) => {
      if (!query) return TEST_ICON_NAMES
      const lower = query.toLowerCase()
      return TEST_ICON_NAMES.filter((n) => n.includes(lower))
    },
    count: TEST_ICON_NAMES.length,
  }),
  useContextFlag: () => {},
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeGroup(overrides: Partial<GroupRecord> = {}): GroupRecord {
  return {
    id: 'g-1',
    name: 'Work Projects',
    sort_order: 0,
    collapsed: false,
    icon: null,
    initials: null,
    ...overrides,
  }
}

function mountModal(props: Record<string, unknown> = {}) {
  return mount(ContextSettingsModal, {
    props: {
      open: true,
      group: makeGroup(),
      ...props,
    },
    // BaseModal teleports to body — attach to document for the teleport target
    attachTo: document.body,
    global: {
      stubs: {
        // Stub teleport so content renders inline (testable)
        Teleport: true,
      },
    },
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ContextSettingsModal', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  // -- Preview: auto-derived text -----------------------------------------

  it('preview shows auto-derived text when both icon and initials are null', () => {
    const wrapper = mountModal({
      group: makeGroup({ name: 'Work Projects', icon: null, initials: null }),
    })

    const previewText = wrapper.find('.context-settings__preview-text')
    expect(previewText.exists()).toBe(true)
    expect(previewText.text()).toBe('WO')
  })

  // -- Preview: initials update in real-time ------------------------------

  it('typing initials updates preview in real-time', async () => {
    const wrapper = mountModal({
      group: makeGroup({ icon: null, initials: null }),
    })

    const input = wrapper.find('#context-settings-initials')
    // Simulate typing 'AB'
    const inputEl = input.element as HTMLInputElement
    inputEl.value = 'ab'
    await input.trigger('input')

    const previewText = wrapper.find('.context-settings__preview-text')
    expect(previewText.exists()).toBe(true)
    // The component uppercases on input, and the preview shows trimmed+uppercased
    expect(previewText.text()).toBe('AB')
  })

  // -- Preview: icon SVG --------------------------------------------------

  it('selecting an icon updates preview to show SVG', async () => {
    const wrapper = mountModal({
      group: makeGroup({ icon: null, initials: null }),
    })

    // Click the 'heart' icon button
    const iconBtns = wrapper.findAll('.context-settings__icon-btn')
    const heartBtn = iconBtns.find((btn) => btn.attributes('aria-label') === 'heart')
    expect(heartBtn).toBeDefined()
    await heartBtn!.trigger('click')

    const previewIcon = wrapper.find('.context-settings__preview-icon')
    expect(previewIcon.exists()).toBe(true)
    expect(previewIcon.html()).toContain('<svg data-icon="heart">')
  })

  // -- Preview: icon takes priority over initials -------------------------

  it('icon takes priority over initials in preview', async () => {
    const group = makeGroup({ icon: 'heart', initials: 'AB' })
    // Mount closed, then open — the watch initializes working state on open
    const wrapper = mountModal({ open: false, group })
    await wrapper.setProps({ open: true })

    // Icon should be shown, not initials text
    const previewIcon = wrapper.find('.context-settings__preview-icon')
    expect(previewIcon.exists()).toBe(true)
    expect(previewIcon.html()).toContain('<svg data-icon="heart">')

    const previewText = wrapper.find('.context-settings__preview-text')
    expect(previewText.exists()).toBe(false)
  })

  // -- Icon deselect on second click --------------------------------------

  it('clicking selected icon deselects it (icon -> null)', async () => {
    const group = makeGroup({ icon: 'heart', initials: null })
    const wrapper = mountModal({ open: false, group })
    await wrapper.setProps({ open: true })

    // Preview should show icon initially
    expect(wrapper.find('.context-settings__preview-icon').exists()).toBe(true)

    // Click the heart icon again to deselect
    const heartBtn = wrapper
      .findAll('.context-settings__icon-btn')
      .find((btn) => btn.attributes('aria-label') === 'heart')
    await heartBtn!.trigger('click')

    // Preview should now show text (auto-derived), not icon
    expect(wrapper.find('.context-settings__preview-icon').exists()).toBe(false)
    expect(wrapper.find('.context-settings__preview-text').exists()).toBe(true)
  })

  // -- Clear button -------------------------------------------------------

  it('"Clear" button resets both fields to null', async () => {
    const group = makeGroup({ icon: 'heart', initials: 'AB' })
    const wrapper = mountModal({ open: false, group })
    await wrapper.setProps({ open: true })

    // Preview initially shows icon
    expect(wrapper.find('.context-settings__preview-icon').exists()).toBe(true)

    // Click Clear
    const clearBtn = wrapper.find('.context-settings__btn--clear')
    await clearBtn.trigger('click')

    // Preview should revert to auto-derived text
    expect(wrapper.find('.context-settings__preview-icon').exists()).toBe(false)
    const previewText = wrapper.find('.context-settings__preview-text')
    expect(previewText.exists()).toBe(true)
    // Auto-derived from "Work Projects" -> "WO"
    expect(previewText.text()).toBe('WO')

    // Initials input should be cleared
    const input = wrapper.find('#context-settings-initials').element as HTMLInputElement
    expect(input.value).toBe('')
  })

  // -- Save emits trimmed, uppercased initials ----------------------------

  it('save emits trimmed, uppercased initials', async () => {
    const wrapper = mountModal({
      group: makeGroup({ icon: null, initials: null }),
    })

    // Type initials with whitespace
    const input = wrapper.find('#context-settings-initials')
    const inputEl = input.element as HTMLInputElement
    inputEl.value = ' ab '
    await input.trigger('input')

    // Click Save
    const saveBtn = wrapper.find('.context-settings__btn--save')
    await saveBtn.trigger('click')

    const saveEvents = wrapper.emitted('save')
    expect(saveEvents).toHaveLength(1)
    // icon=null, initials='AB' (trimmed and uppercased)
    expect(saveEvents![0]).toEqual([null, 'AB'])
  })

  // -- Save emits null for empty/whitespace initials ----------------------

  it('save emits null for empty/whitespace-only initials', async () => {
    const wrapper = mountModal({
      group: makeGroup({ icon: null, initials: null }),
    })

    // Type only spaces
    const input = wrapper.find('#context-settings-initials')
    const inputEl = input.element as HTMLInputElement
    inputEl.value = '   '
    await input.trigger('input')

    const saveBtn = wrapper.find('.context-settings__btn--save')
    await saveBtn.trigger('click')

    const saveEvents = wrapper.emitted('save')
    expect(saveEvents).toHaveLength(1)
    // Both null since whitespace-only initials become null
    expect(saveEvents![0]).toEqual([null, null])
  })

  // -- Search filters icon grid -------------------------------------------

  it('search input filters icon grid', async () => {
    const wrapper = mountModal()

    // Initially all 5 test icons are visible
    let iconBtns = wrapper.findAll('.context-settings__icon-btn')
    expect(iconBtns).toHaveLength(5)

    // Type 'arrow' in search
    const searchInput = wrapper.find('.context-settings__search')
    const searchEl = searchInput.element as HTMLInputElement
    searchEl.value = 'arrow'
    await searchInput.trigger('input')

    // Only arrow-left and arrow-right should remain
    iconBtns = wrapper.findAll('.context-settings__icon-btn')
    expect(iconBtns).toHaveLength(2)
    expect(iconBtns[0].attributes('aria-label')).toBe('arrow-left')
    expect(iconBtns[1].attributes('aria-label')).toBe('arrow-right')
  })

  // -- Modal opens with pre-populated values ------------------------------

  it('modal opens with pre-populated values from group prop', async () => {
    const group = makeGroup({ icon: 'star', initials: 'WK' })
    const wrapper = mountModal({ open: false, group })
    await wrapper.setProps({ open: true })

    // Preview should show icon (icon takes priority)
    const previewIcon = wrapper.find('.context-settings__preview-icon')
    expect(previewIcon.exists()).toBe(true)
    expect(previewIcon.html()).toContain('<svg data-icon="star">')

    // Initials input should have pre-populated value
    const input = wrapper.find('#context-settings-initials').element as HTMLInputElement
    expect(input.value).toBe('WK')

    // Star icon button should be marked selected
    const starBtn = wrapper
      .findAll('.context-settings__icon-btn')
      .find((btn) => btn.attributes('aria-label') === 'star')
    expect(starBtn!.classes()).toContain('context-settings__icon-btn--selected')
    expect(starBtn!.attributes('aria-pressed')).toBe('true')
  })

  // -- Save with icon selected emits the icon name ------------------------

  it('save emits selected icon name along with initials', async () => {
    const wrapper = mountModal({
      group: makeGroup({ icon: null, initials: null }),
    })

    // Select an icon
    const folderBtn = wrapper
      .findAll('.context-settings__icon-btn')
      .find((btn) => btn.attributes('aria-label') === 'folder')
    await folderBtn!.trigger('click')

    // Type initials
    const input = wrapper.find('#context-settings-initials')
    const inputEl = input.element as HTMLInputElement
    inputEl.value = 'WK'
    await input.trigger('input')

    // Save
    const saveBtn = wrapper.find('.context-settings__btn--save')
    await saveBtn.trigger('click')

    const saveEvents = wrapper.emitted('save')
    expect(saveEvents).toHaveLength(1)
    expect(saveEvents![0]).toEqual(['folder', 'WK'])
  })
})
