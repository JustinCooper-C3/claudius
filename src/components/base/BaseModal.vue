<script setup lang="ts">
import { ref, toRef, watch, onBeforeUnmount } from 'vue'
import { useContextFlag } from '@/composables'
import { createLogger } from '@/utils/logger'

const log = createLogger('base:BaseModal')

interface Props {
  /** Whether the modal is currently visible. */
  open: boolean
  /** Title displayed in the modal header. */
  title: string
  /** Whether the modal can be closed by backdrop click or Escape. Defaults to true. */
  closable?: boolean
  /** Maximum width override. Defaults to 480px. */
  maxWidth?: string
}

const props = withDefaults(defineProps<Props>(), {
  closable: true,
  maxWidth: '480px',
})

const emit = defineEmits<{
  /** Emitted when the user requests to close the modal. */
  close: []
}>()

// Context flags

useContextFlag('modalOpen', toRef(props, 'open'))

// Refs

const dialogRef = ref<HTMLElement | null>(null)
const previousFocus = ref<HTMLElement | null>(null)

// Methods

function handleClose() {
  if (!props.closable) return
  emit('close')
}

function handleBackdropClick(event: MouseEvent) {
  if (event.target === event.currentTarget) {
    handleClose()
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    handleClose()
    return
  }

  // Focus trap: cycle Tab within modal
  if (event.key === 'Tab' && dialogRef.value) {
    const focusable = dialogRef.value.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    )
    if (focusable.length === 0) return

    const first = focusable[0]
    const last = focusable[focusable.length - 1]

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }
}

function lockScroll() {
  document.body.style.overflow = 'hidden'
}

function unlockScroll() {
  document.body.style.overflow = ''
}

// Watchers

function focusFirstElement() {
  if (!dialogRef.value) return

  // Prefer explicit autofocus target from slot content (e.g., a listbox picker)
  const autofocusTarget = dialogRef.value.querySelector<HTMLElement>('[data-autofocus]')
  if (autofocusTarget) {
    autofocusTarget.focus()
    log.debug('focused autofocus target', {
      tag: autofocusTarget.tagName,
      role: autofocusTarget.getAttribute('role'),
    })
    return
  }

  // Fall back to first generic focusable element
  const firstFocusable = dialogRef.value.querySelector<HTMLElement>(
    'input, select, textarea, button, [href], [tabindex]:not([tabindex="-1"])',
  )
  if (firstFocusable) {
    firstFocusable.focus()
    log.debug('focused first focusable', {
      tag: firstFocusable.tagName,
      class: firstFocusable.className,
    })
  } else {
    dialogRef.value.focus()
    log.debug('focused dialog container (no focusable elements found)')
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      previousFocus.value = document.activeElement as HTMLElement | null
      lockScroll()
    } else {
      unlockScroll()
      previousFocus.value?.focus()
      previousFocus.value = null
    }
  },
)

// Cleanup

onBeforeUnmount(() => {
  unlockScroll()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal" @after-enter="focusFirstElement">
      <div
        v-if="open"
        class="modal__backdrop"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="title ? 'modal-title' : undefined"
        @click="handleBackdropClick"
        @keydown="handleKeydown"
      >
        <div
          ref="dialogRef"
          class="modal__content"
          :style="{ maxWidth }"
          tabindex="-1"
        >
          <header class="modal__header">
            <h2 id="modal-title" class="modal__title">{{ title }}</h2>
            <button
              v-if="closable"
              class="modal__close"
              type="button"
              aria-label="Close dialog"
              @click="handleClose"
            >
              &times;
            </button>
          </header>

          <div class="modal__body">
            <slot />
          </div>

          <footer v-if="$slots.footer" class="modal__footer">
            <slot name="footer" />
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal__backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--overlay);
}

.modal__content {
  background-color: var(--surface);
  border: 1px solid var(--stroke);
  border-radius: var(--radius);
  box-shadow: var(--shadow-lg);
  width: 100%;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  outline: none;
}

.modal__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid var(--stroke);
}

.modal__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-default);
  margin: 0;
}

.modal__close {
  background: none;
  border: none;
  color: var(--text-secondary);
  font-size: 1.25rem;
  line-height: 1;
  cursor: pointer;
  padding: 0.25rem;
  border-radius: 4px;
  transition:
    color var(--transition-fast),
    background-color var(--transition-fast);
}

.modal__close:hover {
  color: var(--text-default);
  background-color: var(--surface-hover);
}

.modal__close:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: 2px;
}

.modal__body {
  padding: 1.25rem;
  overflow-y: auto;
  color: var(--text-default);
  font-size: 14px;
  line-height: 1.6;
}

.modal__footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.5rem;
  padding: 0.75rem 1.25rem;
  border-top: 1px solid var(--stroke);
}

/* Transitions */

.modal-enter-active {
  transition: opacity var(--transition-fast);
}

.modal-enter-active .modal__content {
  transition: transform var(--transition-fast);
}

.modal-leave-active {
  transition: opacity var(--transition-fast);
}

.modal-leave-active .modal__content {
  transition: transform var(--transition-fast);
}

.modal-enter-from {
  opacity: 0;
}

.modal-enter-from .modal__content {
  transform: scale(0.95);
}

.modal-leave-to {
  opacity: 0;
}

.modal-leave-to .modal__content {
  transform: scale(0.95);
}
</style>
