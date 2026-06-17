// Pattern: Drag-and-Drop Composable
// Location: src/composables/useDragDrop.ts
// Provides drag source and drop target handlers using native HTML5 drag-and-drop API.

import { ref, onUnmounted } from 'vue'
import type { Ref } from 'vue'

// Rules:
// - ALWAYS prefix with `use` (e.g., useDragDrop)
// - ALWAYS return a named object -- never a tuple or array
// - Use onUnmounted for cleanup
// - Uses dataTransfer.setData('text/plain', payload) for cross-browser compat

/**
 * Composable for HTML5 drag-and-drop interactions.
 *
 * Provides handlers for both drag sources and drop targets. Attach the
 * returned functions to element event bindings in your template.
 *
 * @param options - Configuration with a required `onDrop` callback
 * @param options.onDrop - Called when a dragged item is dropped on a target.
 *   Receives the payload string (set during dragStart) and the target identifier.
 *
 * @example
 * ```vue
 * <script setup lang="ts">
 * import { useDragDrop } from '@/composables/useDragDrop'
 *
 * const { onDragStart, isDragOver, onDragOver, onDragLeave, onDrop } = useDragDrop({
 *   onDrop(payload, target) {
 *     console.log(`Dropped "${payload}" onto "${target}"`)
 *   },
 * })
 * </script>
 *
 * <template>
 *   <!-- Drag source -->
 *   <div
 *     draggable="true"
 *     @dragstart="(e) => onDragStart(e, 'project-123')"
 *   >
 *     Drag me
 *   </div>
 *
 *   <!-- Drop target -->
 *   <div
 *     :class="{ 'drop-zone--active': isDragOver }"
 *     @dragover="onDragOver"
 *     @dragleave="onDragLeave"
 *     @drop="(e) => onDrop(e, 'group-work')"
 *   >
 *     Drop here
 *   </div>
 * </template>
 * ```
 */
export function useDragDrop(options: {
  /** Called when a payload is dropped on a target. */
  onDrop: (payload: string, target: string) => void
}) {
  // State

  /** Whether a dragged item is currently over a drop target. Use for visual feedback. */
  const isDragOver: Ref<boolean> = ref(false)

  /** Counter to handle nested drag enter/leave events correctly. */
  let dragEnterCount = 0

  // Drag source handlers

  /**
   * Attach to `@dragstart` on draggable elements.
   * Sets the drag payload and configures the drag effect.
   *
   * @param event - The native DragEvent
   * @param payload - String identifier for the dragged item
   */
  function onDragStart(event: DragEvent, payload: string): void {
    if (!event.dataTransfer) return
    event.dataTransfer.setData('text/plain', payload)
    event.dataTransfer.effectAllowed = 'move'
  }

  // Drop target handlers

  /**
   * Attach to `@dragover` on drop target elements.
   * Prevents default to allow dropping and sets the drop effect.
   *
   * @param event - The native DragEvent
   */
  function onDragOver(event: DragEvent): void {
    event.preventDefault()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move'
    }
    // Use dragenter counter pattern instead of setting isDragOver here
    // to avoid flickering with nested elements
  }

  /**
   * Attach to `@dragenter` on drop target elements.
   * Tracks nested enter events to avoid false negatives on leave.
   *
   * @param event - The native DragEvent
   */
  function onDragEnter(event: DragEvent): void {
    event.preventDefault()
    dragEnterCount++
    isDragOver.value = true
  }

  /**
   * Attach to `@dragleave` on drop target elements.
   * Only clears the drag-over state when leaving the outermost target.
   *
   * @param event - The native DragEvent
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
   * Reads the drag payload and calls the onDrop callback.
   *
   * @param event - The native DragEvent
   * @param target - String identifier for the drop target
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

  // Cleanup

  onUnmounted(() => {
    isDragOver.value = false
    dragEnterCount = 0
  })

  return {
    // State
    isDragOver,

    // Drag source
    onDragStart,

    // Drop target
    onDragOver,
    onDragEnter,
    onDragLeave,
    onDrop,
  }
}
