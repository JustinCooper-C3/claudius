import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'

import { makeCommand, resetFactoryIds } from '@/test/factories'

// Mock Tauri event API (used by logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Mock settings IPC
vi.mock('@/ipc/settings', () => ({
  invokeGetSetting: vi.fn().mockResolvedValue(null),
  invokeSaveSetting: vi.fn().mockResolvedValue(undefined),
}))

// Mock usePixelarticons
vi.mock('@/composables/usePixelarticons', () => ({
  usePixelarticons: () => ({
    getSvg: (name: string) => `<svg data-icon="${name}"></svg>`,
  }),
}))

import ShortcutCheatSheet from './ShortcutCheatSheet.vue'
import {
  _resetForTesting,
  registerCommand,
  cheatSheetOpen,
  getBindingForCommand,
} from '@/composables/useCommandRegistry'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function queryBody(selector: string): Element | null {
  return document.body.querySelector(selector)
}

function queryAllBody(selector: string): NodeListOf<Element> {
  return document.body.querySelectorAll(selector)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ShortcutCheatSheet', () => {
  let wrapper: VueWrapper

  beforeEach(() => {
    _resetForTesting()
    resetFactoryIds()
    cheatSheetOpen.value = true
  })

  afterEach(() => {
    wrapper?.unmount()
    document.body.innerHTML = ''
  })

  function mountSheet() {
    wrapper = mount(ShortcutCheatSheet, {
      attachTo: document.body,
    })
    return wrapper
  }

  // 1. Renders the dialog with correct ARIA attributes
  it('renders a dialog with correct ARIA attributes', () => {
    mountSheet()
    const dialog = queryBody('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(dialog?.getAttribute('aria-label')).toBe('Keyboard Shortcuts')
  })

  // 2. Groups commands by their group field
  it('groups commands by their group field', async () => {
    registerCommand(makeCommand({ id: 'nav.open', label: 'Open', group: 'Navigation' }))
    registerCommand(makeCommand({ id: 'edit.cut', label: 'Cut', group: 'Editing' }))
    registerCommand(makeCommand({ id: 'edit.paste', label: 'Paste', group: 'Editing' }))

    mountSheet()
    await nextTick()

    const groupHeaders = queryAllBody('.cheat-sheet__group-header')
    expect(groupHeaders.length).toBe(2)
  })

  // 3. Groups are sorted alphabetically
  it('sorts groups alphabetically', async () => {
    registerCommand(makeCommand({ id: 'z.cmd', label: 'Z Command', group: 'Zebra' }))
    registerCommand(makeCommand({ id: 'a.cmd', label: 'A Command', group: 'Alpha' }))
    registerCommand(makeCommand({ id: 'm.cmd', label: 'M Command', group: 'Middle' }))

    mountSheet()
    await nextTick()

    const headers = queryAllBody('.cheat-sheet__group-header')
    const names = Array.from(headers).map((el) => el.textContent)
    expect(names).toEqual(['Alpha', 'Middle', 'Zebra'])
  })

  // 4. Displays command labels
  it('displays command labels in rows', async () => {
    registerCommand(makeCommand({ id: 'test.hello', label: 'Say Hello', group: 'Test' }))

    mountSheet()
    await nextTick()

    const labels = queryAllBody('.cheat-sheet__label')
    const texts = Array.from(labels).map((el) => el.textContent)
    expect(texts).toContain('Say Hello')
  })

  // 5. Displays kbd element for bound commands
  it('shows kbd element with shortcut for bound commands', async () => {
    // session.new is in DEFAULT_BINDINGS with Ctrl+KeyN
    registerCommand(makeCommand({ id: 'session.new', label: 'New Session', group: 'Session' }))

    mountSheet()
    await nextTick()

    // Verify the binding exists
    const binding = getBindingForCommand('session.new')
    expect(binding).toBe('Ctrl+KeyN')

    const kbds = queryAllBody('.cheat-sheet__kbd')
    const kbdTexts = Array.from(kbds).map((el) => el.textContent)
    expect(kbdTexts).toContain('Ctrl+N')
  })

  // 6. Shows em dash for unbound commands
  it('shows em dash for commands without a binding', async () => {
    registerCommand(makeCommand({ id: 'custom.unbound', label: 'Unbound Action', group: 'Custom' }))

    mountSheet()
    await nextTick()

    const unboundEls = queryAllBody('.cheat-sheet__unbound')
    expect(unboundEls.length).toBeGreaterThan(0)
    // The em dash character is U+2014
    const hasEmDash = Array.from(unboundEls).some((el) => el.textContent === '\u2014')
    expect(hasEmDash).toBe(true)
  })

  // 7. Closes on backdrop click
  it('closes when backdrop is clicked', async () => {
    mountSheet()
    await nextTick()

    expect(cheatSheetOpen.value).toBe(true)

    const overlay = queryBody('.cheat-sheet__overlay') as HTMLElement
    // Click the overlay itself (not a child)
    overlay.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    expect(cheatSheetOpen.value).toBe(false)
  })

  // 8. Closes via the close button
  it('closes when close button is clicked', async () => {
    mountSheet()
    await nextTick()

    expect(cheatSheetOpen.value).toBe(true)

    const closeBtn = queryBody('.cheat-sheet__close') as HTMLElement
    closeBtn.click()
    await nextTick()

    expect(cheatSheetOpen.value).toBe(false)
  })

  // 9. Shows empty state when no commands are registered
  it('shows empty state when no commands are registered', async () => {
    mountSheet()
    await nextTick()

    // The only registered command is cheatSheet.close (from the component itself),
    // which is filtered out from display. So the list should be empty.
    const emptyEl = queryBody('.cheat-sheet__empty')
    expect(emptyEl).not.toBeNull()
    expect(emptyEl?.textContent).toContain('No commands registered')
  })

  // 10. Excludes the cheatSheet.close command from display
  it('does not display the cheatSheet.close command in the list', async () => {
    registerCommand(makeCommand({ id: 'app.test', label: 'Test', group: 'App' }))

    mountSheet()
    await nextTick()

    const labels = queryAllBody('.cheat-sheet__label')
    const texts = Array.from(labels).map((el) => el.textContent)
    expect(texts).not.toContain('Close Cheat Sheet')
    expect(texts).toContain('Test')
  })
})
