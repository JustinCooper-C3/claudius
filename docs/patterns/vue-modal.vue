<!--
  Pattern: Modal Dialog
  Location: src/components/base/BaseModal.vue (or feature-specific modals)

  Usage:
    <BaseModal :open="showModal" title="Confirm Delete" @close="showModal = false">
      <p>Are you sure you want to delete this session?</p>
      <template #footer>
        <button class="modal__button modal__button--secondary" @click="showModal = false">
          Cancel
        </button>
        <button class="modal__button modal__button--danger" @click="handleDelete">
          Delete
        </button>
      </template>
    </BaseModal>

  Features:
    - Teleport to body (escapes parent z-index/overflow)
    - Backdrop click-to-close (when closable)
    - Escape key to close
    - Focus trap (Tab cycles within modal)
    - Fade backdrop + scale content transition
    - Title, default body slot, footer slot with action buttons
-->

<script setup lang="ts">
import { ref, watch, nextTick, onBeforeUnmount } from 'vue'

// Props & Emits

interface Props {
  /** Whether the modal is currently visible. */
  open: boolean
  /** Title displayed in the modal header. */
  title: string
  /** Whether the modal can be closed by backdrop click or Escape. Defaults to true. */
  closable?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  closable: true,
})

const emit = defineEmits<{
  /** Emitted when the user requests to close the modal. */
  close: []
}>()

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
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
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

watch(() => props.open, async (isOpen) => {
  if (isOpen) {
    previousFocus.value = document.activeElement as HTMLElement | null
    lockScroll()
    await nextTick()
    // Focus first focusable element in dialog, or the dialog itself
    if (dialogRef.value) {
      const firstFocusable = dialogRef.value.querySelector<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      )
      if (firstFocusable) {
        firstFocusable.focus()
      } else {
        dialogRef.value.focus()
      }
    }
  } else {
    unlockScroll()
    // Return focus to the element that opened the modal
    previousFocus.value?.focus()
    previousFocus.value = null
  }
})

// Cleanup

onBeforeUnmount(() => {
  unlockScroll()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="open"
        class="modal__backdrop"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="title ? 'modal-title' : undefined"
        @click="handleBackdropClick"
        @keydown="handleKeydown"
      >
        <div ref="dialogRef" class="modal__content" tabindex="-1">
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
  background-color: rgba(0, 0, 0, 0.6);
}

.modal__content {
  background-color: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
  width: 100%;
  max-width: 480px;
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
  border-bottom: 1px solid var(--color-border);
}

.modal__title {
  font-size: var(--font-size-base);
  font-weight: 600;
  color: var(--color-text-primary);
  margin: 0;
}

.modal__close {
  background: none;
  border: none;
  color: var(--color-text-secondary);
  font-size: 1.25rem;
  line-height: 1;
  cursor: pointer;
  padding: 0.25rem;
  border-radius: 4px;
  transition: color var(--transition-fast), background-color var(--transition-fast);
}

.modal__close:hover {
  color: var(--color-text-primary);
  background-color: var(--color-bg-tertiary);
}

.modal__close:focus-visible {
  outline: 2px solid var(--color-accent-blue);
  outline-offset: 2px;
}

.modal__body {
  padding: 1.25rem;
  overflow-y: auto;
  color: var(--color-text-primary);
  font-size: var(--font-size-base);
  line-height: var(--line-height-base);
}

.modal__footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.5rem;
  padding: 0.75rem 1.25rem;
  border-top: 1px solid var(--color-border);
}

.modal__button {
  border: none;
  border-radius: 6px;
  padding: 0.4rem 1rem;
  font-family: var(--font-sans);
  font-size: var(--font-size-sm);
  font-weight: 600;
  cursor: pointer;
  transition: background-color var(--transition-fast), opacity var(--transition-fast);
}

.modal__button--primary {
  background-color: var(--color-accent-blue);
  color: #fff;
}

.modal__button--primary:hover {
  background-color: #4c9aed;
}

.modal__button--secondary {
  background-color: var(--color-bg-tertiary);
  color: var(--color-text-primary);
}

.modal__button--secondary:hover {
  background-color: var(--color-border);
}

.modal__button--danger {
  background-color: var(--color-accent-red);
  color: #fff;
}

.modal__button--danger:hover {
  background-color: #e04038;
}

.modal__button:focus-visible {
  outline: 2px solid var(--color-accent-blue);
  outline-offset: 2px;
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
