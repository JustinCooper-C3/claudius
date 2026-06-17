import { defineComponent, h, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach } from 'vitest'

import { resetFactoryIds } from '@/test/factories'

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

import { _resetForTesting, getContextFlag } from './useCommandRegistry'
import { useContextFlag } from './useContextFlag'

beforeEach(() => {
  _resetForTesting()
  resetFactoryIds()
})

/**
 * Mount a dummy component that binds a context flag to a source ref.
 * Returns the wrapper and the source ref for test manipulation.
 */
function mountWithFlag(name: string, initial: boolean) {
  const source = ref(initial)
  const Comp = defineComponent({
    setup() {
      useContextFlag(name, source)
      return () => h('div')
    },
  })
  const wrapper = mount(Comp)
  return { wrapper, source }
}

describe('useContextFlag', () => {
  it('syncs flag immediately when source starts true', () => {
    mountWithFlag('testFlag', true)
    expect(getContextFlag('testFlag')).toBe(true)
  })

  it('does not set flag when source starts false', () => {
    mountWithFlag('testFlag', false)
    expect(getContextFlag('testFlag')).toBe(false)
  })

  it('updates flag when source changes to true', async () => {
    const { source } = mountWithFlag('testFlag', false)

    source.value = true
    await vi.dynamicImportSettled()

    expect(getContextFlag('testFlag')).toBe(true)
  })

  it('updates flag when source changes to false', async () => {
    const { source } = mountWithFlag('testFlag', true)

    source.value = false
    await vi.dynamicImportSettled()

    expect(getContextFlag('testFlag')).toBe(false)
  })

  it('decrements flag on unmount when active', () => {
    const { wrapper } = mountWithFlag('testFlag', true)
    expect(getContextFlag('testFlag')).toBe(true)

    wrapper.unmount()
    expect(getContextFlag('testFlag')).toBe(false)
  })

  it('does not decrement flag on unmount when inactive', () => {
    const { wrapper } = mountWithFlag('testFlag', false)
    wrapper.unmount()
    // Should still be false, no negative counting
    expect(getContextFlag('testFlag')).toBe(false)
  })

  it('ref-counting: two components set same flag, one unmounts, flag stays true', () => {
    const { wrapper: w1 } = mountWithFlag('modalOpen', true)
    const { wrapper: w2 } = mountWithFlag('modalOpen', true)

    expect(getContextFlag('modalOpen')).toBe(true)

    w1.unmount()
    // Still true because w2 is still active
    expect(getContextFlag('modalOpen')).toBe(true)

    w2.unmount()
    // Now both are gone
    expect(getContextFlag('modalOpen')).toBe(false)
  })
})
