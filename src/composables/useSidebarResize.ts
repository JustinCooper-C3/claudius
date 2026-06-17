import { ref, onUnmounted } from 'vue'

/**
 * Composable for drag-to-resize sidebar behavior.
 *
 * Returns a reactive width value and a `onDragStart` handler to attach
 * to the drag handle element's `mousedown` event.
 */
export function useSidebarResize(options?: {
  minWidth?: number
  maxWidth?: number
  defaultWidth?: number
}) {
  const minWidth = options?.minWidth ?? 200
  const maxWidth = options?.maxWidth ?? 500
  const defaultWidth = options?.defaultWidth ?? 280

  const sidebarWidth = ref(defaultWidth)
  const isDragging = ref(false)

  function onMouseMove(e: MouseEvent) {
    const newWidth = Math.min(maxWidth, Math.max(minWidth, e.clientX))
    sidebarWidth.value = newWidth
  }

  function onMouseUp() {
    isDragging.value = false
    document.removeEventListener('mousemove', onMouseMove)
    document.removeEventListener('mouseup', onMouseUp)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }

  function onDragStart(e: MouseEvent) {
    e.preventDefault()
    isDragging.value = true
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  onUnmounted(() => {
    document.removeEventListener('mousemove', onMouseMove)
    document.removeEventListener('mouseup', onMouseUp)
  })

  return {
    sidebarWidth,
    isDragging,
    onDragStart,
  }
}
