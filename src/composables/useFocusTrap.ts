/**
 * Shared focus-trap composable.
 *
 * Extracted during T-017 (ImageLightbox) because `docs/patterns/vue-modal.vue`
 * inlines the trap logic and no shared implementation existed. The lightbox
 * consumes this; a follow-up task should migrate `vue-modal.vue` (and any
 * existing modal descendants of that pattern) to use the same composable so
 * there is a single trap implementation across the app.
 *
 * TODO(post-T-017): migrate `docs/patterns/vue-modal.vue` — and `BaseModal.vue`
 * if it exists — to consume this composable instead of the inline Tab-cycling
 * logic currently embedded in the modal pattern.
 *
 * Behaviour:
 *  - While `active` is true, Tab / Shift+Tab cycle focus within the descendants
 *    of `elRef`.
 *  - On activation, moves focus to the first focusable descendant (or the
 *    container itself as a fallback).
 *  - On deactivation (or unmount), restores focus to either the element
 *    captured at activation time or the override passed as `returnFocusTo`.
 *
 * The listener binds to the container element (capture phase) so outer
 * keyboard-shortcut dispatchers still see Tab only if focus escapes the trap.
 */

import { type Ref, nextTick, onBeforeUnmount, watch } from 'vue'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',')

export interface UseFocusTrapOptions {
  /** Reactive on/off switch. When it flips true the trap activates, false deactivates. */
  active: Ref<boolean>
  /**
   * Optional element to return focus to on deactivate. If omitted, the
   * composable captures `document.activeElement` at activation time and
   * restores it on deactivate / unmount.
   */
  returnFocusTo?: Ref<HTMLElement | null> | HTMLElement | null
}

function collectFocusable(root: HTMLElement): HTMLElement[] {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
  return nodes.filter((el) => {
    if (el.hasAttribute('disabled')) return false
    if (el.getAttribute('aria-hidden') === 'true') return false
    // Element must be visible-ish — zero-sized offsets rule out display:none
    // and visibility:hidden subtrees without requiring a full layout read.
    return el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0
  })
}

function resolveReturnTarget(
  override: UseFocusTrapOptions['returnFocusTo'],
  captured: HTMLElement | null,
): HTMLElement | null {
  if (override === undefined) return captured
  if (override === null) return captured
  if (override instanceof HTMLElement) return override
  return override.value ?? captured
}

/**
 * Trap Tab focus inside `elRef` while `active` is true. Restores focus to the
 * originating element (or `returnFocusTo` override) when the trap deactivates.
 */
export function useFocusTrap(elRef: Ref<HTMLElement | null>, options: UseFocusTrapOptions): void {
  let capturedFocus: HTMLElement | null = null
  let boundEl: HTMLElement | null = null

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return
    const root = elRef.value
    if (!root) return
    const focusable = collectFocusable(root)
    if (focusable.length === 0) {
      // Nothing tabbable inside — keep focus on the container itself.
      event.preventDefault()
      root.focus()
      return
    }
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const activeEl = document.activeElement as HTMLElement | null

    if (event.shiftKey) {
      if (activeEl === first || !root.contains(activeEl)) {
        event.preventDefault()
        last.focus()
      }
    } else {
      if (activeEl === last || !root.contains(activeEl)) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  function attach(el: HTMLElement): void {
    if (boundEl === el) return
    detach()
    el.addEventListener('keydown', onKeydown)
    boundEl = el
  }

  function detach(): void {
    if (boundEl) {
      boundEl.removeEventListener('keydown', onKeydown)
      boundEl = null
    }
  }

  async function activate(): Promise<void> {
    capturedFocus = (document.activeElement as HTMLElement | null) ?? null
    await nextTick()
    const el = elRef.value
    if (!el) return
    attach(el)
    const focusable = collectFocusable(el)
    const target = focusable[0] ?? el
    // Ensure the container itself is focusable as a last-resort anchor.
    if (target === el && !el.hasAttribute('tabindex')) {
      el.setAttribute('tabindex', '-1')
    }
    target.focus()
  }

  function deactivate(): void {
    detach()
    const target = resolveReturnTarget(options.returnFocusTo, capturedFocus)
    capturedFocus = null
    if (target && typeof target.focus === 'function') {
      try {
        target.focus()
      } catch {
        // Element may have been removed from the DOM; swallow.
      }
    }
  }

  watch(
    options.active,
    (isActive) => {
      if (isActive) void activate()
      else deactivate()
    },
    { immediate: true, flush: 'post' },
  )

  onBeforeUnmount(() => {
    detach()
    if (options.active.value) {
      const target = resolveReturnTarget(options.returnFocusTo, capturedFocus)
      capturedFocus = null
      if (target && typeof target.focus === 'function') {
        try {
          target.focus()
        } catch {
          // no-op
        }
      }
    }
  })
}
