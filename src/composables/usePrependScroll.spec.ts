import { describe, it, expect, vi } from 'vitest'
import { ref, nextTick } from 'vue'
import { usePrependScroll } from './usePrependScroll'

// Mock nextTick to resolve immediately in tests
vi.mock('vue', async () => {
  const actual = await vi.importActual('vue')
  return {
    ...actual,
    nextTick: vi.fn().mockResolvedValue(undefined),
  }
})

/**
 * Create a mock HTMLElement with controllable scrollTop and scrollHeight.
 *
 * Uses Object.defineProperty to allow getter/setter control over
 * scroll properties that are normally read-only on real DOM elements.
 */
function makeMockContainer(initialScrollTop: number, initialScrollHeight: number) {
  const el = document.createElement('div')
  let _scrollTop = initialScrollTop
  let _scrollHeight = initialScrollHeight

  Object.defineProperty(el, 'scrollTop', {
    get: () => _scrollTop,
    set: (val: number) => {
      _scrollTop = val
    },
    configurable: true,
  })

  Object.defineProperty(el, 'scrollHeight', {
    get: () => _scrollHeight,
    set: (val: number) => {
      _scrollHeight = val
    },
    configurable: true,
  })

  return {
    el,
    /** Simulate content being prepended by increasing scrollHeight. */
    simulatePrepend(additionalHeight: number) {
      _scrollHeight += additionalHeight
    },
    getScrollTop() {
      return _scrollTop
    },
  }
}

describe('usePrependScroll', () => {
  it('applies delta compensation after prepend', async () => {
    // Container: scrollTop=100, scrollHeight=500
    const mock = makeMockContainer(100, 500)
    const containerRef = ref<HTMLElement | null>(mock.el)

    const { beforePrepend, afterPrepend } = usePrependScroll(containerRef)

    // Capture state before prepend
    beforePrepend()

    // Simulate prepend: scrollHeight increases by 200 (new content added)
    mock.simulatePrepend(200)

    // Apply compensation
    await afterPrepend()

    // scrollTop should be: oldScrollTop + (newScrollHeight - oldScrollHeight)
    // = 100 + (700 - 500) = 100 + 200 = 300
    expect(mock.getScrollTop()).toBe(300)
  })

  it('no-op when container ref is null — no errors thrown', async () => {
    const containerRef = ref<HTMLElement | null>(null)
    const { beforePrepend, afterPrepend } = usePrependScroll(containerRef)

    // Should not throw even with null container
    expect(() => beforePrepend()).not.toThrow()
    await expect(afterPrepend()).resolves.toBeUndefined()
  })

  it('handles column-reverse semantics: delta is additive', async () => {
    // In column-reverse, scrollTop=0 is the bottom.
    // Scrolling up means scrollTop increases.
    // When content is prepended at visual top (DOM start),
    // the viewport shifts — delta compensation adds to scrollTop.
    const mock = makeMockContainer(250, 1000)
    const containerRef = ref<HTMLElement | null>(mock.el)

    const { beforePrepend, afterPrepend } = usePrependScroll(containerRef)

    beforePrepend()
    mock.simulatePrepend(400) // 400px of older messages prepended

    await afterPrepend()

    // scrollTop = 250 + (1400 - 1000) = 250 + 400 = 650
    expect(mock.getScrollTop()).toBe(650)
  })

  it('handles zero delta when no content height change', async () => {
    const mock = makeMockContainer(50, 300)
    const containerRef = ref<HTMLElement | null>(mock.el)

    const { beforePrepend, afterPrepend } = usePrependScroll(containerRef)

    beforePrepend()
    // No height change (e.g., empty prepend)

    await afterPrepend()

    // scrollTop should remain unchanged: 50 + (300 - 300) = 50
    expect(mock.getScrollTop()).toBe(50)
  })

  it('handles container becoming null between before and after', async () => {
    const mock = makeMockContainer(100, 500)
    const containerRef = ref<HTMLElement | null>(mock.el)

    const { beforePrepend, afterPrepend } = usePrependScroll(containerRef)

    beforePrepend()

    // Container disappears (e.g., component unmounted)
    containerRef.value = null

    // Should not throw
    await expect(afterPrepend()).resolves.toBeUndefined()
  })
})
