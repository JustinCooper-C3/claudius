import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref, nextTick } from 'vue'
import { useAutoScroll } from './useAutoScroll'

/**
 * Mock element simulating a column-reverse scroll container.
 *
 * In column-reverse layout:
 * - scrollTop = 0 → at the bottom (newest messages visible)
 * - scrollTop > 0 → scrolled up (older messages visible)
 */
function createMockElement(scrollTop = 0) {
  const listeners: Record<string, Function> = {}
  const el = {
    scrollTop,
    scrollHeight: 5000,
    clientHeight: 600,
    scrollTo: vi.fn(),
    addEventListener: vi.fn((event: string, handler: Function) => {
      listeners[event] = handler
    }),
    removeEventListener: vi.fn(),
    _triggerScroll() {
      if (listeners.scroll) listeners.scroll()
    },
  }
  return el as unknown as HTMLElement & { _triggerScroll: () => void; scrollTop: number }
}

// Suppress Vue lifecycle warnings in unit tests (no app context)
vi.mock('vue', async () => {
  const actual = await vi.importActual('vue')
  return {
    ...(actual as any),
    onMounted: (fn: Function) => fn(),
    onBeforeUnmount: vi.fn(),
  }
})

describe('useAutoScroll (column-reverse)', () => {
  it('starts with isAtBottom = true', () => {
    const el = createMockElement(0)
    const containerRef = ref(el)
    const { isAtBottom } = useAutoScroll(containerRef as any)
    expect(isAtBottom.value).toBe(true)
  })

  it('detects at-bottom when scrollTop is 0', () => {
    const el = createMockElement(0) as any
    const containerRef = ref(el)
    const { isAtBottom } = useAutoScroll(containerRef as any)

    el._triggerScroll()
    expect(isAtBottom.value).toBe(true)
  })

  it('detects at-bottom within threshold', () => {
    const el = createMockElement(30) as any
    const containerRef = ref(el)
    const { isAtBottom } = useAutoScroll(containerRef as any, 50)

    el._triggerScroll()
    expect(isAtBottom.value).toBe(true)
  })

  it('detects NOT at-bottom when scrolled up past threshold', () => {
    const el = createMockElement(100) as any
    const containerRef = ref(el)
    const { isAtBottom } = useAutoScroll(containerRef as any, 50)

    el._triggerScroll()
    expect(isAtBottom.value).toBe(false)
  })

  it('scrollToBottom scrolls to top:0 (column-reverse bottom)', () => {
    const el = createMockElement(500) as any
    const containerRef = ref(el)
    const { scrollToBottom } = useAutoScroll(containerRef as any)

    scrollToBottom()
    expect(el.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
  })

  it('scrollToBottom sets isAtBottom to true', () => {
    const el = createMockElement(500) as any
    const containerRef = ref(el)
    const { isAtBottom, scrollToBottom } = useAutoScroll(containerRef as any)

    // Simulate scrolled up
    el.scrollTop = 500
    el._triggerScroll()
    expect(isAtBottom.value).toBe(false)

    scrollToBottom()
    expect(isAtBottom.value).toBe(true)
  })

  it('registers scroll listener on mount', () => {
    const el = createMockElement(0)
    const containerRef = ref(el)
    useAutoScroll(containerRef as any)

    expect(el.addEventListener).toHaveBeenCalledWith('scroll', expect.any(Function), {
      passive: true,
    })
  })

  it('handles null container gracefully', () => {
    const containerRef = ref<HTMLElement | null>(null)
    const { isAtBottom, scrollToBottom } = useAutoScroll(containerRef)

    // Should not throw
    expect(isAtBottom.value).toBe(true)
    scrollToBottom()
  })

  it('uses custom threshold', () => {
    const el = createMockElement(15) as any
    const containerRef = ref(el)

    // With threshold of 10, scrollTop=15 is NOT at bottom
    const { isAtBottom } = useAutoScroll(containerRef as any, 10)
    el._triggerScroll()
    expect(isAtBottom.value).toBe(false)
  })
})
