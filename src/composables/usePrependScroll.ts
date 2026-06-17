import { nextTick, type Ref } from 'vue'

/**
 * Scroll preservation composable for prepending content to a column-reverse container.
 *
 * In a `flex-direction: column-reverse` layout:
 * - `scrollTop = 0` is the bottom (newest messages).
 * - Scrolling up increases `scrollTop`.
 * - Prepending content (inserting at DOM start / visual top) shifts the viewport,
 *   causing a visible jump.
 *
 * This composable brackets the prepend operation:
 * 1. Call `beforePrepend()` to capture scroll state.
 * 2. Mutate the reactive array (prepend older messages).
 * 3. Call `afterPrepend()` to apply delta compensation after Vue's DOM update.
 *
 * The delta formula: `scrollTop += (newScrollHeight - oldScrollHeight)` compensates
 * for the added content height, keeping the user's viewport stable.
 *
 * @param containerRef - Ref to the scroll container element.
 */
export function usePrependScroll(containerRef: Ref<HTMLElement | null>) {
  let savedScrollTop = 0
  let savedScrollHeight = 0

  /**
   * Capture the current scroll state before a prepend mutation.
   *
   * Call this synchronously before modifying the messages array.
   */
  function beforePrepend(): void {
    const el = containerRef.value
    if (!el) return
    savedScrollTop = el.scrollTop
    savedScrollHeight = el.scrollHeight
  }

  /**
   * Apply scroll compensation after a prepend mutation.
   *
   * Awaits `nextTick()` so Vue has applied DOM changes, then adjusts
   * `scrollTop` by the delta in `scrollHeight` to counteract the shift
   * from prepended content.
   */
  async function afterPrepend(): Promise<void> {
    // Wait for Vue to flush DOM updates, then wait one animation frame
    // for the browser to complete layout. Density components (ToolGroup,
    // ThinkingPill, etc.) create nested component trees that may not
    // be fully measured after a single nextTick.
    await nextTick()
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    await nextTick()

    const el = containerRef.value
    if (!el) return

    const newScrollHeight = el.scrollHeight
    const delta = newScrollHeight - savedScrollHeight
    el.scrollTop = savedScrollTop + delta
  }

  return {
    beforePrepend,
    afterPrepend,
  }
}
