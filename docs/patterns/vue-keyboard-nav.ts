// Pattern: Keyboard Navigation Composable
// Location: src/composables/useKeyboardNav.ts
// Provides arrow-key navigation, selection, expand/collapse for lists and trees.

import { ref } from 'vue'
import type { Ref } from 'vue'

// Rules:
// - ALWAYS prefix with `use` (e.g., useKeyboardNav)
// - ALWAYS return a named object -- never a tuple or array
// - Consumer attaches handleKeydown to a parent container's @keydown

/**
 * Composable for keyboard navigation in ordered lists or tree views.
 *
 * Manages a `focusedId` ref that tracks which item has virtual focus.
 * The consumer is responsible for applying visual focus styles based on
 * this ref and scrolling the focused item into view.
 *
 * Supported keys:
 * - **ArrowDown:** Move focus to the next item
 * - **ArrowUp:** Move focus to the previous item
 * - **Enter / Space:** Select the focused item
 * - **ArrowRight:** Expand the focused item (tree views)
 * - **ArrowLeft:** Collapse the focused item (tree views)
 * - **Home:** Move focus to the first item
 * - **End:** Move focus to the last item
 * - **Escape:** Clear focus
 *
 * @param options - Configuration for the navigation behavior
 *
 * @example
 * ```vue
 * <script setup lang="ts">
 * import { ref, computed } from 'vue'
 * import { useKeyboardNav } from '@/composables/useKeyboardNav'
 *
 * const projects = ref([
 *   { id: 'proj-1', name: 'claudius' },
 *   { id: 'proj-2', name: 'web-portal' },
 * ])
 *
 * const itemIds = computed(() => projects.value.map(p => p.id))
 *
 * const { focusedId, handleKeydown } = useKeyboardNav({
 *   items: itemIds,
 *   onSelect(id) { console.log('selected', id) },
 *   onExpand(id) { console.log('expand', id) },
 *   onCollapse(id) { console.log('collapse', id) },
 * })
 * </script>
 *
 * <template>
 *   <div role="listbox" tabindex="0" @keydown="handleKeydown">
 *     <div
 *       v-for="project in projects"
 *       :key="project.id"
 *       role="option"
 *       :aria-selected="focusedId === project.id"
 *       :class="{ 'item--focused': focusedId === project.id }"
 *     >
 *       {{ project.name }}
 *     </div>
 *   </div>
 * </template>
 * ```
 */
export function useKeyboardNav(options: {
  /** Reactive list of navigable item IDs, in display order. */
  items: Ref<string[]>
  /** Called when the user presses Enter or Space on a focused item. */
  onSelect: (id: string) => void
  /** Called when the user presses ArrowRight on a focused item (tree expand). */
  onExpand?: (id: string) => void
  /** Called when the user presses ArrowLeft on a focused item (tree collapse). */
  onCollapse?: (id: string) => void
  /** Whether navigation wraps around at list boundaries. Defaults to true. */
  wrap?: boolean
}) {
  const wrap = options.wrap ?? true

  /** The ID of the currently focused item, or null if no item has focus. */
  const focusedId: Ref<string | null> = ref(null)

  /**
   * Move focus by a relative offset (+1 for next, -1 for previous).
   * Respects the wrap option at list boundaries.
   */
  function moveFocus(offset: number): void {
    const items = options.items.value
    if (items.length === 0) return

    if (focusedId.value === null) {
      // No current focus -- start at the beginning (ArrowDown) or end (ArrowUp)
      focusedId.value = offset > 0 ? items[0] : items[items.length - 1]
      return
    }

    const currentIdx = items.indexOf(focusedId.value)
    if (currentIdx === -1) {
      focusedId.value = items[0]
      return
    }

    let nextIdx = currentIdx + offset
    if (wrap) {
      nextIdx = ((nextIdx % items.length) + items.length) % items.length
    } else {
      nextIdx = Math.max(0, Math.min(nextIdx, items.length - 1))
    }

    focusedId.value = items[nextIdx]
  }

  /**
   * Keydown handler. Attach to the container element's `@keydown` event.
   * Prevents default on handled keys to avoid scrolling.
   *
   * @param event - The native KeyboardEvent
   */
  function handleKeydown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        moveFocus(1)
        break

      case 'ArrowUp':
        event.preventDefault()
        moveFocus(-1)
        break

      case 'Enter':
      case ' ':
        if (focusedId.value !== null) {
          event.preventDefault()
          options.onSelect(focusedId.value)
        }
        break

      case 'ArrowRight':
        if (focusedId.value !== null && options.onExpand) {
          event.preventDefault()
          options.onExpand(focusedId.value)
        }
        break

      case 'ArrowLeft':
        if (focusedId.value !== null && options.onCollapse) {
          event.preventDefault()
          options.onCollapse(focusedId.value)
        }
        break

      case 'Home':
        event.preventDefault()
        if (options.items.value.length > 0) {
          focusedId.value = options.items.value[0]
        }
        break

      case 'End':
        event.preventDefault()
        if (options.items.value.length > 0) {
          focusedId.value = options.items.value[options.items.value.length - 1]
        }
        break

      case 'Escape':
        focusedId.value = null
        break
    }
  }

  return {
    focusedId,
    handleKeydown,
  }
}
