import { ref } from 'vue'

/**
 * Composable for global command palette state and focus restoration.
 *
 * Keyboard shortcuts (Ctrl+P, Ctrl+K) are registered via the command
 * system in App.vue — this composable only manages open/close state
 * and focus restoration.
 */
export function useCommandPalette() {
  const isOpen = ref(false)

  /** Element that had focus before the palette opened. */
  let previousActiveElement: HTMLElement | null = null

  function open() {
    if (isOpen.value) return
    previousActiveElement = document.activeElement as HTMLElement | null
    isOpen.value = true
  }

  function close() {
    if (!isOpen.value) return
    isOpen.value = false
    // Restore focus to the element that was focused before opening
    if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
      previousActiveElement.focus()
    }
    previousActiveElement = null
  }

  function toggle() {
    if (isOpen.value) {
      close()
    } else {
      open()
    }
  }

  return {
    isOpen,
    open,
    close,
    toggle,
  }
}
