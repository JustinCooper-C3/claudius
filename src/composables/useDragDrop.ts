import { ref, onUnmounted } from 'vue'

import type { Ref } from 'vue'

/**
 * Composable for HTML5 drag-and-drop interactions.
 *
 * Provides handlers for both drag sources and drop targets. Attach the
 * returned functions to element event bindings in your template.
 *
 * @param options - Configuration with a required `onDrop` callback
 */
export function useDragDrop(options: {
  /** Called when a payload is dropped on a target. */
  onDrop: (payload: string, target: string) => void
}) {
  /** Whether a dragged item is currently over a drop target. */
  const isDragOver: Ref<boolean> = ref(false)

  /** Counter to handle nested drag enter/leave events correctly. */
  let dragEnterCount = 0

  /**
   * Attach to `@dragstart` on draggable elements.
   * Sets the drag payload and configures the drag effect.
   */
  function onDragStart(event: DragEvent, payload: string): void {
    if (!event.dataTransfer) return
    event.dataTransfer.setData('text/plain', payload)
    event.dataTransfer.effectAllowed = 'move'
  }

  /**
   * Attach to `@dragover` on drop target elements.
   * Prevents default to allow dropping and sets the drop effect.
   */
  function onDragOver(event: DragEvent): void {
    event.preventDefault()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move'
    }
  }

  /**
   * Attach to `@dragenter` on drop target elements.
   */
  function onDragEnter(event: DragEvent): void {
    event.preventDefault()
    dragEnterCount++
    isDragOver.value = true
  }

  /**
   * Attach to `@dragleave` on drop target elements.
   */
  function onDragLeave(_event: DragEvent): void {
    dragEnterCount--
    if (dragEnterCount <= 0) {
      isDragOver.value = false
      dragEnterCount = 0
    }
  }

  /**
   * Attach to `@drop` on drop target elements.
   */
  function onDrop(event: DragEvent, target: string): void {
    event.preventDefault()
    isDragOver.value = false
    dragEnterCount = 0

    const payload = event.dataTransfer?.getData('text/plain')
    if (payload) {
      options.onDrop(payload, target)
    }
  }

  onUnmounted(() => {
    isDragOver.value = false
    dragEnterCount = 0
  })

  return {
    isDragOver,
    onDragStart,
    onDragOver,
    onDragEnter,
    onDragLeave,
    onDrop,
  }
}
