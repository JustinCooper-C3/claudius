<!--
  ImageLightbox.vue

  Fullscreen image viewer for attachment galleries. See
  `docs/specs/20260415-image-paste/design.md` §9 and requirements R-008.1–R-008.6,
  R-009.1–R-009.9, R-012.3, R-017.4, R-017.6.

  Responsibilities:
    - Teleport to body; backdrop dims the app (rgba(0,0,0,0.85)).
    - Arrow nav across the attachment set, wrapping at both ends (R-009.2).
    - Wheel zoom anchored to the cursor position, clamped [0.25x, 8x].
    - `+` / `-` stepped zoom; `0` resets to fit.
    - Click-drag pan when zoomed beyond the fit-scale (R-009.7).
    - Any click on backdrop / viewport background / image closes;
      clicks inside header, nav chrome, or hint strip do not (R-008.3).
    - Animated GIF/WebP play in-view via plain `<img>` (R-008.4).
    - Broken state surfaces "File not found" + the attempted path (R-012.3).
    - `prefers-reduced-motion` disables fade/scale transitions.
    - Keyboard via ADR-013: registers `lightbox-open` context flag on mount;
      consumes `lightbox.close|next|prev|zoomIn|zoomOut|zoomReset|copyImage`
      commands. Default bindings live in `useCommandRegistry.ts` (T-018).
    - Focus trap + focus restoration via the shared `useFocusTrap` composable
      (extracted during this task — TODO to migrate `docs/patterns/vue-modal.vue`
      to the same composable).

  Image src uses `convertFileSrc(path)` from `@tauri-apps/api/core`; raw
  `file:///` URLs are blocked by modern Tauri.
-->

<script lang="ts">
/**
 * Minimal image descriptor consumed by the lightbox.
 *
 * Hosts map their own richer records (e.g. historical `ImageRef`s plus
 * per-thumbnail broken state) into this shape; the lightbox only reads
 * these three fields.
 */
export interface LightboxImage {
  /** Absolute path to the image file on disk. */
  path: string
  /** Display name for the title bar; null falls back to a positional label. */
  displayName: string | null
  /** True when the file is known missing; renders the not-found state. */
  broken: boolean
}
</script>

<script setup lang="ts">
// 1. Vue core
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'

// 2. External
import { convertFileSrc } from '@tauri-apps/api/core'
import { Image } from '@tauri-apps/api/image'
import { writeImage } from '@tauri-apps/plugin-clipboard-manager'

// 3. Internal
import { useCommands } from '@/composables/useCommands'
import { useContextFlag } from '@/composables/useContextFlag'
import { useFocusTrap } from '@/composables/useFocusTrap'
import type { Command } from '@/types'
import { createLogger } from '@/utils/logger'

const log = createLogger('lightbox:main')

// ---------------------------------------------------------------------------
// Props & Emits
// ---------------------------------------------------------------------------

interface Props {
  /** Images in the current set (drives nav + wrap). */
  attachments: LightboxImage[]
  /** Zero-based index to open at. */
  startIndex: number
  /** Whether the lightbox is currently visible. */
  open: boolean
  /**
   * Optional sink for user-facing error messages (e.g. copy failures).
   * Host wires to a toast surface.
   */
  onError?: (message: string) => void
}

const props = defineProps<Props>()

const emit = defineEmits<{
  /** Lightbox requests close (Esc, backdrop click, programmatic). */
  close: []
  /** Active index changed (so parents can keep their own state in sync). */
  navigate: [index: number]
}>()

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const MIN_ZOOM = 0.25
const MAX_ZOOM = 8
const ZOOM_STEP = 1.25 // stepped zoom (+/-) multiplicative factor
const FIT_EPSILON = 0.001

const currentIndex = ref(0)
/** Absolute zoom factor relative to the naturally-sized image (1 = 1:1). */
const zoom = ref(1)
/** Fit-to-viewport zoom for the current image + viewport. Derived post-load. */
const fitZoom = ref(1)
const panX = ref(0)
const panY = ref(0)

const imgFailed = ref(false)
const imgLoaded = ref(false)
const naturalWidth = ref(0)
const naturalHeight = ref(0)

// Drag-pan tracking.
const isPanning = ref(false)
let panStartX = 0
let panStartY = 0
let panStartOffsetX = 0
let panStartOffsetY = 0
let activePointerId: number | null = null
/**
 * True when the most recent pointer gesture involved movement beyond
 * `PAN_THRESHOLD` pixels. Used by the click handler to distinguish a
 * real click (zoom) from the tail end of a drag-pan.
 */
let didPan = false
const PAN_THRESHOLD = 3

// Refs for focus trap + viewport measurement.
const backdropRef = ref<HTMLElement | null>(null)
const viewportRef = ref<HTMLElement | null>(null)
const imgRef = shallowRef<HTMLImageElement | null>(null)

// Focus-trap / context-flag reactivity source.
const isOpenRef = computed(() => props.open)
useContextFlag('lightbox-open', isOpenRef)
useFocusTrap(backdropRef, { active: isOpenRef })

// Reduced-motion preference (static snapshot; OK for a single session).
const reducedMotion = ref(false)
onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    reducedMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }
})

// Hint-strip visibility: show on open, hide after idle, re-show on mousemove.
const hintsVisible = ref(true)
const HINTS_IDLE_MS = 2500
let hintsTimer: ReturnType<typeof setTimeout> | null = null

function scheduleHintsHide(): void {
  if (hintsTimer !== null) clearTimeout(hintsTimer)
  hintsTimer = setTimeout(() => {
    hintsVisible.value = false
  }, HINTS_IDLE_MS)
}

function onBackdropMouseMove(): void {
  hintsVisible.value = true
  scheduleHintsHide()
}

// ---------------------------------------------------------------------------
// Derived
// ---------------------------------------------------------------------------

const current = computed<LightboxImage | null>(() => {
  const list = props.attachments
  if (!list.length) return null
  const idx = Math.min(Math.max(currentIndex.value, 0), list.length - 1)
  return list[idx] ?? null
})

const currentPath = computed(() => current.value?.path ?? '')

const imageSrc = computed(() => (currentPath.value ? convertFileSrc(currentPath.value) : ''))

const isBroken = computed(() => {
  const img = current.value
  if (!img) return false
  if (img.broken) return true
  if (!img.path) return true
  return imgFailed.value
})

const titleText = computed(() => {
  const img = current.value
  if (!img) return 'Image'
  if (img.displayName) return img.displayName
  const total = props.attachments.length
  return `Pasted image ${currentIndex.value + 1} of ${total}`
})

const ariaLabel = computed(() => titleText.value)

const isZoomedBeyondFit = computed(() => zoom.value > fitZoom.value + FIT_EPSILON)

const imageStyle = computed(() => {
  // We scale relative to the natural dimensions so the cursor-anchored zoom
  // math is linear and stable.
  const scale = zoom.value
  return {
    transform: `translate(${panX.value}px, ${panY.value}px) scale(${scale})`,
    transformOrigin: '0 0',
    // Let the browser animate the playing GIF/WebP naturally; never wrap in canvas.
  }
})

// ---------------------------------------------------------------------------
// Fit / reset helpers
// ---------------------------------------------------------------------------

function computeFitZoom(): number {
  const vp = viewportRef.value
  if (!vp || !naturalWidth.value || !naturalHeight.value) return 1
  const vw = vp.clientWidth
  const vh = vp.clientHeight
  if (!vw || !vh) return 1
  // Fit so the entire image is visible, but don't upscale past 1:1 when the
  // image is smaller than the viewport — tighter than the typical "cover" fit.
  const fit = Math.min(vw / naturalWidth.value, vh / naturalHeight.value, 1)
  // Keep inside the zoom clamp so callers don't have to re-clamp.
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, fit || 1))
}

function centerImage(atZoom: number): void {
  const vp = viewportRef.value
  if (!vp) {
    panX.value = 0
    panY.value = 0
    return
  }
  const displayW = naturalWidth.value * atZoom
  const displayH = naturalHeight.value * atZoom
  panX.value = (vp.clientWidth - displayW) / 2
  panY.value = (vp.clientHeight - displayH) / 2
}

function resetToFit(): void {
  const fit = computeFitZoom()
  fitZoom.value = fit
  zoom.value = fit
  centerImage(fit)
}

function applyZoomAnchored(
  nextZoom: number,
  anchorClientX: number,
  anchorClientY: number,
): void {
  const vp = viewportRef.value
  if (!vp) {
    zoom.value = nextZoom
    return
  }
  const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom))
  if (clamped === zoom.value) return
  const rect = vp.getBoundingClientRect()
  // Anchor point in viewport-local coordinates.
  const ax = anchorClientX - rect.left
  const ay = anchorClientY - rect.top
  // The image-space point under the anchor, pre-scale.
  const imgX = (ax - panX.value) / zoom.value
  const imgY = (ay - panY.value) / zoom.value
  zoom.value = clamped
  panX.value = ax - imgX * clamped
  panY.value = ay - imgY * clamped
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

function goToIndex(next: number): void {
  const total = props.attachments.length
  if (total === 0) return
  // Wrap at both ends (R-009.2).
  const wrapped = ((next % total) + total) % total
  if (wrapped === currentIndex.value) return
  currentIndex.value = wrapped
  imgLoaded.value = false
  imgFailed.value = false
  naturalWidth.value = 0
  naturalHeight.value = 0
  emit('navigate', wrapped)
  log.debug('navigate', { index: wrapped, total })
}

function goNext(): void {
  goToIndex(currentIndex.value + 1)
}

function goPrev(): void {
  goToIndex(currentIndex.value - 1)
}

// ---------------------------------------------------------------------------
// Zoom controls
// ---------------------------------------------------------------------------

function centerAnchor(): { x: number; y: number } {
  const vp = viewportRef.value
  if (!vp) return { x: 0, y: 0 }
  const r = vp.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

function zoomIn(): void {
  const c = centerAnchor()
  applyZoomAnchored(zoom.value * ZOOM_STEP, c.x, c.y)
  log.debug('zoom in', { zoom: zoom.value })
}

function zoomOut(): void {
  const c = centerAnchor()
  applyZoomAnchored(zoom.value / ZOOM_STEP, c.x, c.y)
  log.debug('zoom out', { zoom: zoom.value })
}

function zoomReset(): void {
  resetToFit()
  log.debug('zoom reset to fit', { zoom: zoom.value })
}

function onWheel(event: WheelEvent): void {
  event.preventDefault()
  // deltaY < 0 → zoom in; > 0 → zoom out. Normalise per-notch to the stepped factor.
  const factor = event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP
  applyZoomAnchored(zoom.value * factor, event.clientX, event.clientY)
}

/**
 * Stop the synthetic click that fires at the end of a drag-pan from bubbling
 * to the backdrop and closing the lightbox. Non-pan clicks bubble through
 * and close via the backdrop handler — that's the intended path.
 */
function onImageClickAfterPan(event: MouseEvent): void {
  if (didPan) {
    event.stopPropagation()
    didPan = false
  }
}

// ---------------------------------------------------------------------------
// Pan (drag when zoomed beyond fit)
// ---------------------------------------------------------------------------

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return
  // Capture pointer so we track movement across the whole gesture, even
  // when not yet zoomed. We only pan when zoomed beyond fit, but tracking
  // lets us set didPan so a subsequent click suppresses zoom.
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture?.(event.pointerId)
  activePointerId = event.pointerId
  panStartX = event.clientX
  panStartY = event.clientY
  panStartOffsetX = panX.value
  panStartOffsetY = panY.value
  didPan = false
  if (isZoomedBeyondFit.value) {
    isPanning.value = true
    event.preventDefault()
  }
}

function onPointerMove(event: PointerEvent): void {
  if (event.pointerId !== activePointerId) return
  const dx = event.clientX - panStartX
  const dy = event.clientY - panStartY
  if (!didPan && Math.abs(dx) + Math.abs(dy) > PAN_THRESHOLD) {
    didPan = true
  }
  if (isPanning.value) {
    panX.value = panStartOffsetX + dx
    panY.value = panStartOffsetY + dy
  }
}

function endPan(event: PointerEvent): void {
  if (event.pointerId !== activePointerId) return
  const target = event.currentTarget as HTMLElement
  target.releasePointerCapture?.(event.pointerId)
  activePointerId = null
  isPanning.value = false
}

// ---------------------------------------------------------------------------
// Copy image
// ---------------------------------------------------------------------------

async function copyCurrentImage(): Promise<void> {
  const path = currentPath.value
  if (!path || isBroken.value) {
    props.onError?.('Image file is not available to copy')
    return
  }
  try {
    const image = await Image.fromPath(path)
    await writeImage(image)
    log.info('copy-image succeeded', { path })
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    log.error('copy-image failed', { path, reason })
    props.onError?.('Failed to copy image to clipboard')
  }
}

// ---------------------------------------------------------------------------
// Close / backdrop
// ---------------------------------------------------------------------------

function requestClose(): void {
  log.debug('close requested')
  emit('close')
}

/**
 * Single close path for pointer input. Fires on any click that bubbles up
 * to the backdrop. Clicks originating inside header/footer chrome or the
 * broken-state alert are ignored so those surfaces don't dismiss the
 * lightbox out from under the user.
 */
function onBackdropClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  if (!target) return
  if (target.closest('.lightbox__header, .lightbox__broken, .lightbox__hints')) {
    return
  }
  requestClose()
}

/**
 * Fallback keydown handler on the backdrop element itself.
 * The command registry's capture-phase listener should handle Escape via
 * the `lightbox.close` binding, but if the lightbox doesn't have focus or
 * the registry lookup misses for any reason, this catches it directly.
 */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.stopPropagation()
    event.preventDefault()
    requestClose()
  }
}

// ---------------------------------------------------------------------------
// Image load / error
// ---------------------------------------------------------------------------

function onImgLoad(event: Event): void {
  const img = event.target as HTMLImageElement
  naturalWidth.value = img.naturalWidth || img.width || 0
  naturalHeight.value = img.naturalHeight || img.height || 0
  imgLoaded.value = true
  imgFailed.value = false
  resetToFit()
  log.debug('image loaded', {
    path: currentPath.value,
    width: naturalWidth.value,
    height: naturalHeight.value,
  })
}

function onImgError(): void {
  imgFailed.value = true
  imgLoaded.value = false
  log.warn('image failed to load', { path: currentPath.value })
}

// ---------------------------------------------------------------------------
// Viewport resize — keep fit-zoom honest.
// ---------------------------------------------------------------------------

let resizeObserver: ResizeObserver | null = null

function observeViewport(): void {
  if (typeof ResizeObserver === 'undefined') return
  const vp = viewportRef.value
  if (!vp) return
  resizeObserver?.disconnect()
  resizeObserver = new ResizeObserver(() => {
    // If the user was at fit, stay at fit; otherwise preserve user zoom.
    const wasAtFit = Math.abs(zoom.value - fitZoom.value) < FIT_EPSILON
    fitZoom.value = computeFitZoom()
    if (wasAtFit) {
      zoom.value = fitZoom.value
      centerImage(fitZoom.value)
    }
  })
  resizeObserver.observe(vp)
}

// ---------------------------------------------------------------------------
// Command registrations (ADR-013)
//
// T-018 wires default bindings in `useCommandRegistry.ts` under the
// `lightbox-open` context. The handlers live here where they own the state.
// ---------------------------------------------------------------------------

const commands: Command[] = [
  {
    id: 'lightbox.close',
    label: 'Close lightbox',
    group: 'Lightbox',
    when: ['lightbox-open'],
    handler: () => requestClose(),
  },
  {
    id: 'lightbox.next',
    label: 'Next image',
    group: 'Lightbox',
    when: ['lightbox-open'],
    handler: () => goNext(),
  },
  {
    id: 'lightbox.prev',
    label: 'Previous image',
    group: 'Lightbox',
    when: ['lightbox-open'],
    handler: () => goPrev(),
  },
  {
    id: 'lightbox.zoomIn',
    label: 'Zoom in',
    group: 'Lightbox',
    when: ['lightbox-open'],
    handler: () => zoomIn(),
  },
  {
    id: 'lightbox.zoomOut',
    label: 'Zoom out',
    group: 'Lightbox',
    when: ['lightbox-open'],
    handler: () => zoomOut(),
  },
  {
    id: 'lightbox.zoomReset',
    label: 'Reset zoom',
    group: 'Lightbox',
    when: ['lightbox-open'],
    handler: () => zoomReset(),
  },
  {
    id: 'lightbox.copyImage',
    label: 'Copy image',
    group: 'Lightbox',
    when: ['lightbox-open'],
    handler: () => {
      void copyCurrentImage()
    },
  },
]

useCommands(commands)

// ---------------------------------------------------------------------------
// Open / close lifecycle
// ---------------------------------------------------------------------------

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      currentIndex.value = Math.min(
        Math.max(props.startIndex ?? 0, 0),
        Math.max(props.attachments.length - 1, 0),
      )
      imgLoaded.value = false
      imgFailed.value = false
      naturalWidth.value = 0
      naturalHeight.value = 0
      zoom.value = 1
      panX.value = 0
      panY.value = 0
      hintsVisible.value = true
      scheduleHintsHide()
      log.info('lightbox opened', {
        index: currentIndex.value,
        total: props.attachments.length,
      })
      // Defer observer attach to next tick so the Teleport mount lands first.
      queueMicrotask(() => {
        observeViewport()
        // Focus the backdrop so keydown events (Escape fallback) fire on it.
        backdropRef.value?.focus()
      })
    } else {
      resizeObserver?.disconnect()
      resizeObserver = null
      if (hintsTimer !== null) {
        clearTimeout(hintsTimer)
        hintsTimer = null
      }
      log.debug('lightbox closed')
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  if (hintsTimer !== null) {
    clearTimeout(hintsTimer)
    hintsTimer = null
  }
})
</script>

<template>
  <Teleport to="body">
    <Transition :name="reducedMotion ? 'lightbox-none' : 'lightbox-fade'">
      <div
        v-if="open"
        ref="backdropRef"
        class="lightbox__backdrop"
        role="dialog"
        aria-modal="true"
        :aria-label="ariaLabel"
        tabindex="-1"
        @click="onBackdropClick"
        @keydown="onKeydown"
        @mousemove="onBackdropMouseMove"
      >
        <!-- Header chrome: title + close button. Pointer events inside here
             must not propagate up to the backdrop-close handler. -->
        <header class="lightbox__header" @pointerdown.stop>
          <span class="lightbox__title">{{ titleText }}</span>
          <span v-if="attachments.length > 1" class="lightbox__counter">
            {{ currentIndex + 1 }} / {{ attachments.length }}
          </span>
          <div class="lightbox__spacer" />
          <button
            type="button"
            class="lightbox__btn"
            aria-label="Close lightbox"
            @click="requestClose"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        <!-- Nav buttons (mouse fallback; keyboard is ADR-013). -->
        <button
          v-if="attachments.length > 1"
          type="button"
          class="lightbox__nav lightbox__nav--prev"
          aria-label="Previous image"
          @click.stop="goPrev"
        >
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>

        <!-- Viewport: holds the image + handles wheel zoom and drag-pan.
             Clicks bubble to the backdrop's click handler, which closes. -->
        <div
          ref="viewportRef"
          class="lightbox__viewport"
          @wheel="onWheel"
        >
          <div
            v-if="isBroken"
            class="lightbox__broken"
            role="alert"
          >
            <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 3l18 18" />
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <path d="M21 15l-5-5L5 21" />
            </svg>
            <p class="lightbox__broken-title">File not found</p>
            <p v-if="currentPath" class="lightbox__broken-path">{{ currentPath }}</p>
          </div>

          <img
            v-else-if="imageSrc"
            ref="imgRef"
            :src="imageSrc"
            :alt="ariaLabel"
            class="lightbox__img"
            :class="{
              'lightbox__img--panning': isPanning,
              'lightbox__img--zoomed': isZoomedBeyondFit && !isPanning,
            }"
            :style="imageStyle"
            draggable="false"
            @load="onImgLoad"
            @error="onImgError"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="endPan"
            @pointercancel="endPan"
            @click="onImageClickAfterPan"
          />
        </div>

        <button
          v-if="attachments.length > 1"
          type="button"
          class="lightbox__nav lightbox__nav--next"
          aria-label="Next image"
          @click.stop="goNext"
        >
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M9 6l6 6-6 6" />
          </svg>
        </button>

        <div
          v-if="attachments.length > 0 && !isBroken"
          class="lightbox__hints"
          :class="{ 'lightbox__hints--hidden': !hintsVisible }"
          aria-hidden="true"
        >
          <span>&larr; &rarr; navigate</span>
          <span>scroll to zoom</span>
          <span>Esc close</span>
          <span>C copy</span>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.lightbox__backdrop {
  position: fixed;
  inset: 0;
  z-index: 1100;
  background-color: rgba(0, 0, 0, 0.85);
  display: grid;
  grid-template-columns: auto 1fr auto;
  grid-template-rows: auto 1fr;
  grid-template-areas:
    'header  header  header'
    'prev    viewport next';
  color: #fff;
  outline: none;
  user-select: none;
}

.lightbox__header {
  grid-area: header;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.6rem 1rem;
  background: linear-gradient(to bottom, rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0));
}

.lightbox__title {
  font-size: var(--font-size-sm, 13px);
  font-weight: 600;
  max-width: 50vw;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lightbox__counter {
  font-size: var(--font-size-sm, 13px);
  opacity: 0.7;
}

.lightbox__spacer {
  flex: 1;
}

.lightbox__viewport {
  grid-area: viewport;
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
}

.lightbox__img {
  position: absolute;
  top: 0;
  left: 0;
  max-width: none;
  max-height: none;
  will-change: transform;
  user-select: none;
  -webkit-user-drag: none;
  cursor: default;
}

.lightbox__img--zoomed {
  cursor: grab;
}

.lightbox__img--panning {
  cursor: grabbing;
}

.lightbox__broken {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  color: var(--color-danger, #e74c3c);
  text-align: center;
  padding: 1rem;
}

.lightbox__broken-title {
  margin: 0;
  font-size: var(--font-size-base, 14px);
  font-weight: 600;
}

.lightbox__broken-path {
  margin: 0;
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  color: #ddd;
  max-width: 80vw;
  overflow-wrap: anywhere;
}

.lightbox__nav {
  align-self: center;
  width: 48px;
  height: 48px;
  margin: 0 0.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 50%;
  background-color: rgba(0, 0, 0, 0.55);
  color: #fff;
  cursor: pointer;
  transition: background-color 120ms ease, transform 120ms ease;
}

.lightbox__nav:hover {
  background-color: rgba(0, 0, 0, 0.75);
}

.lightbox__nav:focus-visible {
  outline: 2px solid var(--focus-ring, #4a9eff);
  outline-offset: 2px;
}

.lightbox__nav--prev {
  grid-area: prev;
}

.lightbox__nav--next {
  grid-area: next;
}

.lightbox__btn {
  min-width: 36px;
  height: 32px;
  padding: 0 0.5rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 6px;
  background-color: rgba(255, 255, 255, 0.12);
  color: #fff;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  transition: background-color 120ms ease;
}

.lightbox__btn:hover {
  background-color: rgba(255, 255, 255, 0.2);
}

.lightbox__btn:focus-visible {
  outline: 2px solid var(--focus-ring, #4a9eff);
  outline-offset: 2px;
}

.lightbox__hints {
  position: fixed;
  bottom: 0.75rem;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 1.25rem;
  padding: 0.35rem 0.9rem;
  border-radius: 999px;
  background-color: rgba(0, 0, 0, 0.35);
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12px;
  color: #fff;
  opacity: 0.6;
  pointer-events: none;
  transition: opacity 200ms ease;
}

.lightbox__hints--hidden {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .lightbox__hints {
    transition: none;
  }
}

/* Transitions — disabled under prefers-reduced-motion via the :name switch. */

.lightbox-fade-enter-active,
.lightbox-fade-leave-active {
  transition: opacity 160ms ease;
}

.lightbox-fade-enter-active .lightbox__viewport,
.lightbox-fade-leave-active .lightbox__viewport {
  transition: transform 160ms ease;
}

.lightbox-fade-enter-from,
.lightbox-fade-leave-to {
  opacity: 0;
}

.lightbox-fade-enter-from .lightbox__viewport,
.lightbox-fade-leave-to .lightbox__viewport {
  transform: scale(0.97);
}

/* Reduced-motion variant: no transition at all. */
.lightbox-none-enter-active,
.lightbox-none-leave-active {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .lightbox__nav,
  .lightbox__btn {
    transition: none;
  }
}
</style>
