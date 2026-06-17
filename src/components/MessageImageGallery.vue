<!--
  MessageImageGallery.vue

  Renders a row/grid of 120x120 image thumbnails above a historical user
  message body. See `docs/specs/20260415-image-paste/design.md` §9 and
  requirements R-007.1--R-007.4, R-012.1, R-012.3, R-017.1, R-017.3.

  Responsibilities:
    - Render one thumbnail per `ImageRef` (R-007.1).
    - Flex-wrap for multi-row layout when the set overflows (R-007.3).
    - Each thumbnail is a `<button>` that opens `ImageLightbox` at the
      matching index (R-007.4).
    - `<img onerror>` swaps to a broken-image placeholder, but the button
      remains clickable so the lightbox can surface the not-found state
      with the attempted path (R-012.1, R-012.3).
    - Accessibility: `role="list"` on the container, `role="listitem"` on
      each thumbnail button, descriptive `alt` text on every `<img>`
      (R-017.1, R-017.3).

  Thumbnails load via Tauri's `convertFileSrc` (asset:// / tauri://localhost/
  custom protocol). Raw `file:///` URLs are blocked by modern Tauri.
-->

<script setup lang="ts">
// 1. Vue core
import { computed, ref } from 'vue'

// 2. External
import { convertFileSrc } from '@tauri-apps/api/core'

// 3. Internal
import ImageLightbox, { type LightboxImage } from '@/components/ImageLightbox.vue'
import type { ImageRef } from '@/types/browser'
import { createLogger } from '@/utils/logger'

const log = createLogger('gallery:user-message')

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  /** Image references attached to the user message. */
  attachments: ImageRef[]
}

const props = defineProps<Props>()

// ---------------------------------------------------------------------------
// Lightbox state
// ---------------------------------------------------------------------------

const lightboxOpen = ref(false)
const lightboxIndex = ref(0)

/**
 * Tracks per-thumbnail broken state so the `<img>` can flip to a
 * placeholder visual without unmounting the clickable button wrapper
 * (R-012.1, R-012.3).
 */
const brokenMap = ref<Record<number, boolean>>({})

/**
 * Maps `ImageRef` entries into the `LightboxImage` shape that
 * `ImageLightbox` consumes. `broken` from the local map wins so the
 * lightbox renders the not-found state consistently with the gallery
 * placeholder.
 */
const lightboxImages = computed<LightboxImage[]>(() =>
  props.attachments.map((ref_, idx) => ({
    path: ref_.path,
    displayName: ref_.display_name,
    broken: brokenMap.value[idx] === true,
  })),
)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function thumbnailSrc(ref_: ImageRef): string {
  return ref_.path ? convertFileSrc(ref_.path) : ''
}

function altText(ref_: ImageRef, index: number): string {
  if (ref_.display_name) return ref_.display_name
  return `Pasted image ${index + 1} of ${props.attachments.length}`
}

function ariaLabel(ref_: ImageRef, index: number): string {
  const base = altText(ref_, index)
  return `Open ${base}`
}

function onImgError(index: number, path: string): void {
  if (brokenMap.value[index]) return
  brokenMap.value = { ...brokenMap.value, [index]: true }
  log.warn('thumbnail load failed', { index, path })
}

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

function openAt(index: number): void {
  if (index < 0 || index >= props.attachments.length) return
  lightboxIndex.value = index
  lightboxOpen.value = true
  log.debug('lightbox open', { index, total: props.attachments.length })
}

function onLightboxClose(): void {
  lightboxOpen.value = false
}

function onLightboxNavigate(nextIndex: number): void {
  lightboxIndex.value = nextIndex
}
</script>

<template>
  <div
    v-if="attachments.length > 0"
    class="message-image-gallery"
    role="list"
    :aria-label="`${attachments.length} attached image${attachments.length === 1 ? '' : 's'}`"
  >
    <button
      v-for="(ref_, index) in attachments"
      :key="`${index}-${ref_.path}`"
      type="button"
      role="listitem"
      class="gallery-thumb"
      :class="{ 'gallery-thumb--broken': brokenMap[index] }"
      :aria-label="ariaLabel(ref_, index)"
      @click="openAt(index)"
    >
      <img
        v-if="!brokenMap[index]"
        :src="thumbnailSrc(ref_)"
        :alt="altText(ref_, index)"
        class="gallery-thumb__img"
        loading="lazy"
        decoding="async"
        draggable="false"
        @error="onImgError(index, ref_.path)"
      />
      <span
        v-else
        class="gallery-thumb__broken"
        :title="`File not found: ${ref_.path}`"
        aria-hidden="true"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          width="32"
          height="32"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="m3 16 5-5 4 4" />
          <path d="m14 14 3-3 4 4" />
          <line x1="3" y1="3" x2="21" y2="21" />
        </svg>
        <span class="sr-only">{{ altText(ref_, index) }} (file not found)</span>
      </span>
    </button>

    <ImageLightbox
      :attachments="lightboxImages"
      :start-index="lightboxIndex"
      :open="lightboxOpen"
      @close="onLightboxClose"
      @navigate="onLightboxNavigate"
    />
  </div>
</template>

<style scoped>
.message-image-gallery {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 0 0 0.5rem 0;
  padding: 0;
}

.gallery-thumb {
  position: relative;
  width: 120px;
  height: 120px;
  padding: 0;
  margin: 0;
  border: 1px solid var(--color-border, rgba(255, 255, 255, 0.12));
  border-radius: 8px;
  background: var(--color-surface-muted, rgba(255, 255, 255, 0.04));
  cursor: pointer;
  overflow: hidden;
  transition: border-color 120ms ease, transform 120ms ease;
}

.gallery-thumb:hover {
  border-color: var(--color-border-strong, rgba(255, 255, 255, 0.28));
}

.gallery-thumb:focus-visible {
  outline: 2px solid var(--color-focus, #5aa9ff);
  outline-offset: 2px;
}

.gallery-thumb--broken {
  background: var(--color-surface-sunken, rgba(0, 0, 0, 0.25));
}

.gallery-thumb__img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  user-select: none;
  -webkit-user-drag: none;
}

.gallery-thumb__broken {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: var(--color-text-muted, rgba(255, 255, 255, 0.5));
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (prefers-reduced-motion: reduce) {
  .gallery-thumb {
    transition: none;
  }
}
</style>
