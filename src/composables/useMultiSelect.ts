import { ref, computed } from 'vue'
import type { Ref, ComputedRef } from 'vue'

/**
 * Composable for multi-select state management in lists.
 *
 * Supports three selection modes matching standard OS conventions:
 * - **Regular click:** Select a single item (clears previous selection)
 * - **Ctrl+Click:** Toggle an individual item without affecting others
 * - **Shift+Click:** Select a contiguous range from the last selected item
 *
 * @template T - Item type. Must have a string `id` property.
 */
export function useMultiSelect<T extends { id: string }>() {
  /** Set of currently selected item IDs. */
  const selected: Ref<Set<string>> = ref(new Set())

  /** The last item that was individually selected (anchor for Shift+Click range). */
  const lastSelected: Ref<string | null> = ref(null)

  /** Number of currently selected items. */
  const selectedCount: ComputedRef<number> = computed(() => selected.value.size)

  /** Whether any items are currently selected. */
  const hasSelection: ComputedRef<boolean> = computed(() => selected.value.size > 0)

  /**
   * Check whether a specific item is selected.
   */
  function isSelected(id: string): boolean {
    return selected.value.has(id)
  }

  /**
   * Toggle a single item's selection state (Ctrl+Click behavior).
   * Does not affect other selected items. Updates the range anchor.
   */
  function toggle(id: string): void {
    const next = new Set(selected.value)
    if (next.has(id)) {
      next.delete(id)
    } else {
      next.add(id)
    }
    selected.value = next
    lastSelected.value = id
  }

  /**
   * Select a contiguous range from the last-selected item to the target (Shift+Click behavior).
   * Requires the full ordered item list to determine range boundaries.
   * If no previous anchor exists, falls back to single selection.
   */
  function rangeSelect(id: string, items: T[]): void {
    if (lastSelected.value === null) {
      selectSingle(id)
      return
    }

    const anchorIdx = items.findIndex((item) => item.id === lastSelected.value)
    const targetIdx = items.findIndex((item) => item.id === id)

    if (anchorIdx === -1 || targetIdx === -1) {
      selectSingle(id)
      return
    }

    const start = Math.min(anchorIdx, targetIdx)
    const end = Math.max(anchorIdx, targetIdx)

    const next = new Set(selected.value)
    for (let i = start; i <= end; i++) {
      next.add(items[i].id)
    }
    selected.value = next
    // Do not update lastSelected — anchor stays for chained Shift+Clicks
  }

  /**
   * Select a single item, clearing all other selections (regular click behavior).
   * Sets the range anchor for subsequent Shift+Click operations.
   */
  function selectSingle(id: string): void {
    selected.value = new Set([id])
    lastSelected.value = id
  }

  /**
   * Clear all selections and reset the range anchor.
   */
  function clear(): void {
    selected.value = new Set()
    lastSelected.value = null
  }

  /**
   * Select all items in the provided list.
   */
  function selectAll(items: T[]): void {
    selected.value = new Set(items.map((item) => item.id))
  }

  return {
    // State
    selected,
    lastSelected,

    // Computed
    selectedCount,
    hasSelection,

    // Methods
    isSelected,
    toggle,
    rangeSelect,
    selectSingle,
    clear,
    selectAll,
  }
}
