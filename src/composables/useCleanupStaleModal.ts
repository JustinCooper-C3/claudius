import { ref } from 'vue'

// ---------------------------------------------------------------------------
// Module-level singleton — shared between the command handler that opens the
// modal and the modal instance that renders it (mounted once in App.vue).
// ---------------------------------------------------------------------------

const isOpen = ref(false)

/**
 * Composable for the Cleanup Stale Projects modal visibility.
 *
 * The modal itself is mounted at the root (App.vue) so it can be opened
 * from anywhere (command palette, sidebar affordance, etc.) without
 * coupling to a specific parent component. This composable is the single
 * source of truth for its open/closed state.
 */
export function useCleanupStaleModal() {
  function open(): void {
    isOpen.value = true
  }

  function close(): void {
    isOpen.value = false
  }

  function toggle(): void {
    isOpen.value = !isOpen.value
  }

  return {
    isOpen,
    open,
    close,
    toggle,
  }
}
