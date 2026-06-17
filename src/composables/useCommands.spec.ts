import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach } from 'vitest'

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

import { _resetForTesting, getCommands } from './useCommandRegistry'
import { useCommands } from './useCommands'

beforeEach(() => {
  _resetForTesting()
  resetFactoryIds()
})

/**
 * Mount a dummy component that calls useCommands with the given commands.
 * Returns the wrapper so we can unmount it to test cleanup.
 */
function mountWithCommands(commands: Parameters<typeof useCommands>[0]) {
  const Comp = defineComponent({
    setup() {
      useCommands(commands)
      return () => h('div')
    },
  })
  return mount(Comp)
}

describe('useCommands', () => {
  it('registers commands on mount', () => {
    const cmd = makeCommand({ id: 'test.mount' })
    mountWithCommands([cmd])

    expect(getCommands().has('test.mount')).toBe(true)
  })

  it('deregisters commands on unmount', () => {
    const cmd = makeCommand({ id: 'test.unmount' })
    const wrapper = mountWithCommands([cmd])

    expect(getCommands().has('test.unmount')).toBe(true)
    wrapper.unmount()
    expect(getCommands().has('test.unmount')).toBe(false)
  })

  it('registers multiple commands in one call', () => {
    const cmd1 = makeCommand({ id: 'test.multi1' })
    const cmd2 = makeCommand({ id: 'test.multi2' })
    mountWithCommands([cmd1, cmd2])

    expect(getCommands().has('test.multi1')).toBe(true)
    expect(getCommands().has('test.multi2')).toBe(true)
  })

  it('replaces duplicate command ID on re-register', () => {
    const handler1 = vi.fn()
    const handler2 = vi.fn()
    const cmd1 = makeCommand({ id: 'test.dup', handler: handler1 })
    mountWithCommands([cmd1])

    const cmd2 = makeCommand({ id: 'test.dup', handler: handler2 })
    mountWithCommands([cmd2])

    expect(getCommands().get('test.dup')?.handler).toBe(handler2)
  })

  it('deregisters all commands when component with multiple commands unmounts', () => {
    const cmd1 = makeCommand({ id: 'test.batch1' })
    const cmd2 = makeCommand({ id: 'test.batch2' })
    const wrapper = mountWithCommands([cmd1, cmd2])

    wrapper.unmount()
    expect(getCommands().has('test.batch1')).toBe(false)
    expect(getCommands().has('test.batch2')).toBe(false)
  })
})
