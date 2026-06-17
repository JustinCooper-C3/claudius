import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import WorkspaceTabBar from './WorkspaceTabBar.vue'
import { makeTabEntry, resetFactoryIds } from '@/test/factories'
import type { TabEntry } from '@/types/workspace'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mountTabBar(
  props: { tabs?: TabEntry[]; activeTabId?: string | null; terminalActive?: boolean } = {},
) {
  return mount(WorkspaceTabBar, {
    props: {
      tabs: props.tabs ?? [],
      activeTabId: props.activeTabId ?? null,
      terminalActive: props.terminalActive ?? false,
    },
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('WorkspaceTabBar', () => {
  let wrapper: VueWrapper

  beforeEach(() => {
    resetFactoryIds()
  })

  afterEach(() => {
    wrapper?.unmount()
  })

  // -- Rendering ------------------------------------------------------------

  it('renders correct number of preview tabs', () => {
    const tabs = [makeTabEntry(), makeTabEntry(), makeTabEntry()]
    wrapper = mountTabBar({ tabs })

    const tabElements = wrapper.findAll('.tab-bar__tab')
    expect(tabElements).toHaveLength(3)
  })

  it('renders only the Terminal entry when tabs array is empty', () => {
    wrapper = mountTabBar({ tabs: [] })

    expect(wrapper.findAll('.tab-bar__tab')).toHaveLength(0)
    expect(wrapper.find('.tab-bar__terminal').exists()).toBe(true)
  })

  it('displays tab title from session last_prompt', () => {
    const tab = makeTabEntry({
      sessionMeta: {
        last_prompt: 'fix the bug',
        id: 's1',
        project_id: 'p1',
        config_dir: '/c',
        file_path: '/c/s.jsonl',
        file_size: 100,
        modified_at: '2026-01-01T00:00:00Z',
        first_timestamp: null,
        last_timestamp: null,
        model: 'claude-sonnet-4',
        git_branch: 'main',
        message_count: 1,
        user_message_count: 1,
        assistant_message_count: 0,
        total_input_tokens: 100,
        total_output_tokens: 50,
        total_cost_usd: null,
        slug: null,
        custom_title: null,
        todo_done_count: null,
        todo_total_count: null,
        todo_current_task: null,
      },
    })
    wrapper = mountTabBar({ tabs: [tab] })

    const title = wrapper.find('.tab-bar__title')
    expect(title.text()).toBe('fix the bug')
  })

  it('displays "New Session" when sessionMeta is null', () => {
    const tab = makeTabEntry({ sessionMeta: null, sessionId: null })
    wrapper = mountTabBar({ tabs: [tab] })

    const title = wrapper.find('.tab-bar__title')
    expect(title.text()).toBe('New Session')
  })

  // -- Active tab styling ---------------------------------------------------

  it('applies --active modifier to the active tab', () => {
    const tabs = [makeTabEntry(), makeTabEntry()]
    wrapper = mountTabBar({ tabs, activeTabId: tabs[0].tabId })

    const tabElements = wrapper.findAll('.tab-bar__tab')
    expect(tabElements[0].classes()).toContain('tab-bar__tab--active')
    expect(tabElements[1].classes()).not.toContain('tab-bar__tab--active')
  })

  it('no tab has --active when activeTabId is null', () => {
    const tabs = [makeTabEntry(), makeTabEntry()]
    wrapper = mountTabBar({ tabs, activeTabId: null })

    const tabElements = wrapper.findAll('.tab-bar__tab')
    for (const el of tabElements) {
      expect(el.classes()).not.toContain('tab-bar__tab--active')
    }
  })

  // -- Unpinned tab styling -------------------------------------------------

  it('unpinned tab has --unpinned modifier', () => {
    const tab = makeTabEntry({ pinned: false })
    wrapper = mountTabBar({ tabs: [tab] })

    const tabEl = wrapper.find('.tab-bar__tab')
    expect(tabEl.classes()).toContain('tab-bar__tab--unpinned')
  })

  it('pinned tab does not have --unpinned modifier', () => {
    const tab = makeTabEntry({ pinned: true })
    wrapper = mountTabBar({ tabs: [tab] })

    const tabEl = wrapper.find('.tab-bar__tab')
    expect(tabEl.classes()).not.toContain('tab-bar__tab--unpinned')
  })

  // -- Close button ---------------------------------------------------------

  it('emits close with tabId when close button clicked', async () => {
    const tab = makeTabEntry()
    wrapper = mountTabBar({ tabs: [tab] })

    const closeBtn = wrapper.find('.tab-bar__close')
    await closeBtn.trigger('click')

    expect(wrapper.emitted('close')).toBeDefined()
    expect(wrapper.emitted('close')![0]).toEqual([tab.tabId])
  })

  it('close button click does not also emit select', async () => {
    const tab = makeTabEntry()
    wrapper = mountTabBar({ tabs: [tab] })

    const closeBtn = wrapper.find('.tab-bar__close')
    await closeBtn.trigger('click')

    // close emits, but select should not (stopPropagation)
    expect(wrapper.emitted('close')).toBeDefined()
    expect(wrapper.emitted('select')).toBeUndefined()
  })

  // -- Tab click ------------------------------------------------------------

  it('emits select with tabId when tab clicked', async () => {
    const tabs = [makeTabEntry(), makeTabEntry()]
    wrapper = mountTabBar({ tabs })

    const tabElements = wrapper.findAll('.tab-bar__tab')
    await tabElements[1].trigger('click')

    expect(wrapper.emitted('select')).toBeDefined()
    expect(wrapper.emitted('select')![0]).toEqual([tabs[1].tabId])
  })

  // -- No status dots (static UI, no live execution feed) --------------------

  it('renders no status dots', () => {
    const tabs = [makeTabEntry(), makeTabEntry()]
    wrapper = mountTabBar({ tabs })

    expect(wrapper.find('.tab-bar__status').exists()).toBe(false)
  })

  // -- ARIA -----------------------------------------------------------------

  it('container has role="tablist" and aria-label', () => {
    wrapper = mountTabBar({ tabs: [makeTabEntry()] })

    const container = wrapper.find('[role="tablist"]')
    expect(container.exists()).toBe(true)
    expect(container.attributes('aria-label')).toBe('Open sessions')
  })

  it('each tab has role="tab" (plus the fixed Terminal entry)', () => {
    const tabs = [makeTabEntry(), makeTabEntry()]
    wrapper = mountTabBar({ tabs })

    const tabElements = wrapper.findAll('[role="tab"]')
    // 2 preview tabs + 1 fixed Terminal entry
    expect(tabElements).toHaveLength(3)
    for (const el of wrapper.findAll('.tab-bar__tab')) {
      expect(el.attributes('role')).toBe('tab')
    }
  })

  it('active tab has aria-selected="true", others "false"', () => {
    const tabs = [makeTabEntry(), makeTabEntry()]
    wrapper = mountTabBar({ tabs, activeTabId: tabs[1].tabId })

    const tabElements = wrapper.findAll('.tab-bar__tab')
    expect(tabElements[0].attributes('aria-selected')).toBe('false')
    expect(tabElements[1].attributes('aria-selected')).toBe('true')
  })

  // -- Fixed Terminal entry (T-012) -------------------------------------------

  describe('Terminal entry', () => {
    it('renders as the leading role="tab" element', () => {
      const tabs = [makeTabEntry()]
      wrapper = mountTabBar({ tabs })

      const all = wrapper.findAll('[role="tab"]')
      expect(all[0].classes()).toContain('tab-bar__terminal')
      expect(all[0].attributes('aria-label')).toBe('Terminal')
    })

    it('has no close button (non-closable)', () => {
      wrapper = mountTabBar({ tabs: [] })

      const terminal = wrapper.find('.tab-bar__terminal')
      expect(terminal.find('.tab-bar__close').exists()).toBe(false)
    })

    it('is not draggable', () => {
      wrapper = mountTabBar({ tabs: [] })

      expect(wrapper.find('.tab-bar__terminal').attributes('draggable')).toBeUndefined()
    })

    it('emits select-terminal on click', async () => {
      wrapper = mountTabBar({ tabs: [] })

      await wrapper.find('.tab-bar__terminal').trigger('click')

      expect(wrapper.emitted('select-terminal')).toBeDefined()
      expect(wrapper.emitted('select')).toBeUndefined()
      expect(wrapper.emitted('close')).toBeUndefined()
    })

    it('shows active state and aria-selected when terminalActive', () => {
      wrapper = mountTabBar({ tabs: [], terminalActive: true })

      const terminal = wrapper.find('.tab-bar__terminal')
      expect(terminal.classes()).toContain('tab-bar__terminal--active')
      expect(terminal.attributes('aria-selected')).toBe('true')
    })

    it('suppresses preview-tab active state while terminalActive', () => {
      const tabs = [makeTabEntry()]
      wrapper = mountTabBar({ tabs, activeTabId: tabs[0].tabId, terminalActive: true })

      const tabEl = wrapper.find('.tab-bar__tab')
      expect(tabEl.classes()).not.toContain('tab-bar__tab--active')
      expect(tabEl.attributes('aria-selected')).toBe('false')
    })

    it('preview tab is active and Terminal inactive when terminalActive is false', () => {
      const tabs = [makeTabEntry()]
      wrapper = mountTabBar({ tabs, activeTabId: tabs[0].tabId, terminalActive: false })

      expect(wrapper.find('.tab-bar__tab').classes()).toContain('tab-bar__tab--active')
      const terminal = wrapper.find('.tab-bar__terminal')
      expect(terminal.classes()).not.toContain('tab-bar__terminal--active')
      expect(terminal.attributes('aria-selected')).toBe('false')
    })
  })
})
