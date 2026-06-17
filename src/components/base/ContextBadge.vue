<script setup lang="ts">
import { computed } from 'vue'

import { usePixelarticons } from '@/composables'

const { getSvg } = usePixelarticons()

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  /** Pixelarticon name — if set and resolvable, renders SVG. */
  icon: string | null
  /** Fallback text when no icon (initials or abbreviation). */
  initials: string
  /** Badge size in px (default 36 for sidebar, 28 for modal). */
  size?: number
  /** Whether to show active/selected visual state. */
  active?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  size: 36,
  active: false,
})

// ---------------------------------------------------------------------------
// Computed
// ---------------------------------------------------------------------------

/** Resolved SVG string for the icon, or null. */
const iconSvg = computed(() => {
  if (!props.icon) return null
  return getSvg(props.icon)
})

/** Icon inner size scales with badge size (~55%). */
const iconSize = computed(() => Math.round(props.size * 0.55))

/** Font size scales with badge size. */
const fontSize = computed(() => {
  if (props.size <= 28) return '7px'
  return '8px'
})
</script>

<template>
  <span
    class="context-badge"
    :class="{ 'context-badge--active': active }"
    :style="{ width: `${size}px`, height: `${size}px` }"
  >
    <span
      v-if="iconSvg"
      class="context-badge__icon"
      :style="{ width: `${iconSize}px`, height: `${iconSize}px` }"
      v-html="iconSvg"
      aria-hidden="true"
    />
    <span
      v-else
      class="context-badge__text"
      :style="{ fontSize }"
    >{{ initials }}</span>
  </span>
</template>

<style scoped>
.context-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-heading);
  color: var(--text-secondary);
  background: var(--surface);
  overflow: hidden;
  transition: background var(--transition-fast), color var(--transition-fast);
  letter-spacing: -0.5px;
  flex-shrink: 0;
}

.context-badge:hover {
  background: var(--surface-hover);
  color: var(--text-default);
}

/* ── Active state ── */

.context-badge--active {
  background: var(--primary);
  color: var(--text-inverse);
}

.context-badge--active:hover {
  background: var(--primary);
  color: var(--text-inverse);
}

/* ── Icon ── */

.context-badge__icon {
  display: flex;
  align-items: center;
  justify-content: center;
}

.context-badge__icon :deep(svg) {
  width: 100%;
  height: 100%;
  fill: currentColor;
}

/* ── Text ── */

.context-badge__text {
  font-family: var(--font-heading);
  font-weight: 400;
  line-height: 1;
}
</style>
