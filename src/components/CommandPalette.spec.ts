import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import { nextTick } from 'vue'

import CommandPalette from './CommandPalette.vue'
import { registerCommand, _resetForTesting } from '@/composables/useCommandRegistry'
import { makeCommand } from '@/test/factories'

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

// Mock IPC modules
vi.mock('@/ipc/browser', () => ({
  invokeListProjects: vi.fn().mockResolvedValue({ projects: [], groups: [] }),
  invokeListSessions: vi.fn().mockResolvedValue([]),
  invokeLoadSession: vi.fn().mockResolvedValue([]),
  invokeUpdateProjectGroup: vi.fn().mockResolvedValue(undefined),
  invokeUpdateProjectOrder: vi.fn().mockResolvedValue(undefined),
  onProjectsUpdated: vi.fn().mockResolvedValue(() => {}),
}))

/**
 * Register a set of test commands to populate the palette results.
 */
function registerTestCommands() {
  registerCommand(makeCommand({ id: 'session.new', label: 'New Session', group: 'Session' }))
  registerCommand(makeCommand({ id: 'app.toggleSidebar', label: 'Toggle Sidebar', group: 'App' }))
  registerCommand(makeCommand({ id: 'app.showShortcuts', label: 'Show Shortcuts', group: 'App' }))
}

/**
 * Helper to query the teleported DOM (rendered to document.body).
 */
function queryBody(selector: string): Element | null {
  return document.body.querySelector(selector)
}

function queryAllBody(selector: string): NodeListOf<Element> {
  return document.body.querySelectorAll(selector)
}

describe('CommandPalette', () => {
  let wrapper: VueWrapper

  beforeEach(() => {
    _resetForTesting()
    setActivePinia(createPinia())
    vi.useFakeTimers()
  })

  afterEach(() => {
    wrapper?.unmount()
    _resetForTesting()
    vi.useRealTimers()
    // Clean up teleported content
    document.body.innerHTML = ''
  })

  function mountPalette(open = true) {
    wrapper = mount(CommandPalette, {
      props: { open },
      attachTo: document.body,
    })
    return wrapper
  }

  // -----------------------------------------------------------------------
  // Basic rendering (regression)
  // -----------------------------------------------------------------------

  it('renders backdrop when open is true', () => {
    mountPalette(true)
    expect(queryBody('.command-palette__backdrop')).not.toBeNull()
  })

  it('does not render when open is false', () => {
    mountPalette(false)
    expect(queryBody('.command-palette__backdrop')).toBeNull()
  })

  // -----------------------------------------------------------------------
  // Close behavior (regression)
  // -----------------------------------------------------------------------

  it('emits close on Escape key', async () => {
    mountPalette(true)
    const backdrop = queryBody('.command-palette__backdrop') as HTMLElement
    backdrop.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('emits close on backdrop click', async () => {
    mountPalette(true)
    const backdrop = queryBody('.command-palette__backdrop') as HTMLElement
    backdrop.click()
    await nextTick()
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('does not emit close when clicking inside the panel', async () => {
    mountPalette(true)
    const panel = queryBody('.command-palette__panel') as HTMLElement
    panel.click()
    await nextTick()
    expect(wrapper.emitted('close')).toBeFalsy()
  })

  // -----------------------------------------------------------------------
  // Focus management (regression)
  // -----------------------------------------------------------------------

  it('focuses the search input when opened', async () => {
    mountPalette(false)
    await wrapper.setProps({ open: true })
    await nextTick()
    await nextTick()

    const input = queryBody('.command-palette__input') as HTMLElement
    expect(document.activeElement).toBe(input)
  })

  // -----------------------------------------------------------------------
  // ARIA attributes (regression)
  // -----------------------------------------------------------------------

  it('has proper ARIA attributes on the panel', () => {
    mountPalette(true)
    const panel = queryBody('.command-palette__panel') as HTMLElement
    expect(panel.getAttribute('role')).toBe('combobox')
    expect(panel.getAttribute('aria-expanded')).toBe('true')
    expect(panel.getAttribute('aria-haspopup')).toBe('listbox')
  })

  it('has proper ARIA attributes on the search input', () => {
    mountPalette(true)
    const input = queryBody('.command-palette__input') as HTMLElement
    expect(input.getAttribute('aria-label')).toBe('Search command palette')
    expect(input.getAttribute('aria-controls')).toBe('palette-results')
    expect(input.getAttribute('autocomplete')).toBe('off')
  })

  it('has a screen reader status region', () => {
    mountPalette(true)
    const status = queryBody('.command-palette__status') as HTMLElement
    expect(status).not.toBeNull()
    expect(status.getAttribute('role')).toBe('status')
    expect(status.getAttribute('aria-live')).toBe('polite')
  })

  // -----------------------------------------------------------------------
  // Shortcut hint badge
  // -----------------------------------------------------------------------

  it('shows shortcut hint badge', () => {
    mountPalette(true)
    const hint = queryBody('.command-palette__shortcut-hint') as HTMLElement
    expect(hint).not.toBeNull()
    expect(hint.textContent).toBe('Ctrl+P')
  })

  // -----------------------------------------------------------------------
  // Result rendering with registry commands
  // -----------------------------------------------------------------------

  it('renders command items on empty query after debounce', async () => {
    registerTestCommands()
    mountPalette(true)
    vi.advanceTimersByTime(60)
    await nextTick()

    const items = queryAllBody('.command-palette__item')
    // Should have the 3 registered commands
    expect(items.length).toBeGreaterThanOrEqual(3)
  })

  it('renders category headers on empty query', async () => {
    registerTestCommands()
    mountPalette(true)
    vi.advanceTimersByTime(60)
    await nextTick()

    const headers = queryAllBody('.command-palette__category-header')
    expect(headers.length).toBeGreaterThanOrEqual(1)
  })

  it('renders shortcut hints as kbd elements for command items', async () => {
    // session.new has default binding Ctrl+KeyN
    registerCommand(makeCommand({ id: 'session.new', label: 'New Session', group: 'Session' }))
    mountPalette(true)
    vi.advanceTimersByTime(60)
    await nextTick()

    const kbds = queryAllBody('.command-palette__item .command-palette__shortcut-hint')
    expect(kbds.length).toBeGreaterThanOrEqual(1)
    // The hint should show the formatted key combo
    expect(kbds[0].textContent).toBe('Ctrl+N')
  })

  // -----------------------------------------------------------------------
  // Empty state
  // -----------------------------------------------------------------------

  it('shows empty state for nonexistent query', async () => {
    mountPalette(true)
    vi.advanceTimersByTime(60)
    await nextTick()

    const input = queryBody('.command-palette__input') as HTMLInputElement
    input.value = 'zzzzzzzznonexistent'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    vi.advanceTimersByTime(60)
    await nextTick()

    const empty = queryBody('.command-palette__empty')
    expect(empty).not.toBeNull()
    expect(empty!.textContent).toContain('No results match your search')
  })

  // -----------------------------------------------------------------------
  // Keyboard navigation (regression)
  // -----------------------------------------------------------------------

  it('navigates down with ArrowDown', async () => {
    registerTestCommands()
    mountPalette(true)
    vi.advanceTimersByTime(60)
    await nextTick()

    const backdrop = queryBody('.command-palette__backdrop') as HTMLElement
    backdrop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()

    const focusedItems = queryAllBody('.command-palette__item--focused')
    expect(focusedItems.length).toBe(1)
  })

  it('emits select on Enter', async () => {
    registerTestCommands()
    mountPalette(true)
    vi.advanceTimersByTime(60)
    await nextTick()

    const backdrop = queryBody('.command-palette__backdrop') as HTMLElement
    backdrop.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextTick()

    expect(wrapper.emitted('select')).toBeTruthy()
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('emits select with execute-command action for command items', async () => {
    registerCommand(makeCommand({ id: 'session.new', label: 'New Session', group: 'Session' }))
    mountPalette(true)
    vi.advanceTimersByTime(60)
    await nextTick()

    const backdrop = queryBody('.command-palette__backdrop') as HTMLElement
    backdrop.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextTick()

    const selectEvents = wrapper.emitted('select')
    expect(selectEvents).toBeTruthy()
    expect(selectEvents![0][0]).toEqual({
      type: 'execute-command',
      commandId: 'session.new',
    })
  })

  // -----------------------------------------------------------------------
  // Mouse interaction (regression)
  // -----------------------------------------------------------------------

  it('highlights item on mouse enter', async () => {
    registerTestCommands()
    mountPalette(true)
    vi.advanceTimersByTime(60)
    await nextTick()

    const items = queryAllBody('.command-palette__item')
    if (items.length >= 2) {
      items[1].dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }))
      await nextTick()
      expect(items[1].classList.contains('command-palette__item--focused')).toBe(true)
    }
  })
})
