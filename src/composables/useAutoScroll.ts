import { ref, onMounted, onBeforeUnmount, type Ref } from 'vue'

/**
 * Smart auto-scroll composable for column-reverse scrollable containers.
 *
 * Designed for chat UIs using `flex-direction: column-reverse`, where
 * scrollTop = 0 means "at the bottom" (newest messages visible) and
 * scrolling up increases scrollTop.
 *
 * With column-reverse, new content appended to the end of the messages
 * array automatically stays visible without explicit scroll calls —
 * the browser handles it natively. This composable only needs to:
 * 1. Track whether the user has scrolled away from the bottom
 * 2. Provide a manual scrollToBottom for the "jump to bottom" button
 */
export function useAutoScroll(containerRef: Ref<HTMLElement | null>, threshold = 50) {
  const isAtBottom = ref(true)

  function checkIfAtBottom(): void {
    const el = containerRef.value
    if (!el) {
      isAtBottom.value = true
      return
    }
    // In a column-reverse container, scrollTop = 0 is the bottom.
    // Scrolling up increases scrollTop.
    isAtBottom.value = el.scrollTop <= threshold
  }

  function scrollToBottom(): void {
    const el = containerRef.value
    if (!el) return
    el.scrollTo({ top: 0, behavior: 'smooth' })
    isAtBottom.value = true
  }

  function onScroll(): void {
    checkIfAtBottom()
  }

  onMounted(() => {
    const el = containerRef.value
    if (el) {
      el.addEventListener('scroll', onScroll, { passive: true })
    }
  })

  onBeforeUnmount(() => {
    const el = containerRef.value
    if (el) {
      el.removeEventListener('scroll', onScroll)
    }
  })

  return {
    isAtBottom,
    scrollToBottom,
  }
}
