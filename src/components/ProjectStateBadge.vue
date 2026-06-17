<script setup lang="ts">
import { computed } from 'vue'

import type { ProjectState } from '@/types/browser'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

const props = defineProps<{
  /** The lifecycle state of the project. */
  state: ProjectState
}>()

// ---------------------------------------------------------------------------
// Visual config per state — Active renders nothing. For the rest we pick a
// short visible label, a small unicode glyph (stays self-contained — no icon
// dependency), a tooltip string, and an ARIA label matching the visible text.
// ---------------------------------------------------------------------------

interface BadgeConfig {
  label: string
  icon: string
  tooltip: string
  ariaLabel: string
  variant: 'offline' | 'stale' | 'archived'
}

const config = computed<BadgeConfig | null>(() => {
  switch (props.state) {
    case 'offline':
      return {
        label: 'Offline',
        icon: '\u2298', // circled division slash — "unavailable"
        tooltip: 'Path unreachable — drive may be disconnected',
        ariaLabel: 'Offline: path unreachable',
        variant: 'offline',
      }
    case 'stale':
      return {
        label: 'Stale',
        icon: '\u29D6', // hourglass-like glyph
        tooltip: 'Not seen in 30+ days',
        ariaLabel: 'Stale: not seen in 30 or more days',
        variant: 'stale',
      }
    case 'archived':
      return {
        label: 'Archived',
        icon: '\u2691', // flag — "tagged / set aside"
        tooltip: 'Dismissed from default view',
        ariaLabel: 'Archived: dismissed from default view',
        variant: 'archived',
      }
    case 'active':
    default:
      return null
  }
})
</script>

<template>
  <span
    v-if="config"
    class="project-state-badge"
    :class="`project-state-badge--${config.variant}`"
    role="status"
    tabindex="0"
    :aria-label="config.ariaLabel"
    :title="config.tooltip"
    :data-state="config.variant"
  >
    <span class="project-state-badge__icon" aria-hidden="true">{{ config.icon }}</span>
    <span class="project-state-badge__label">{{ config.label }}</span>
  </span>
</template>

<style scoped>
.project-state-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px;
  border-radius: 3px;
  font-family: var(--font-heading);
  font-size: 9px;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  line-height: 1;
  flex-shrink: 0;
  user-select: none;
  cursor: help;
  border: 1px solid transparent;
  background: var(--surface-hover);
  color: var(--text-muted);
  transition:
    color var(--transition-fast),
    border-color var(--transition-fast);
}

.project-state-badge:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: 2px;
}

/* --- Offline: drive unmounted, muted info tone --- */
.project-state-badge--offline {
  color: var(--info);
  border-color: var(--info-border, var(--info));
  background: var(--info-bg, var(--surface-hover));
}

/* --- Stale: long-missing, warning tone --- */
.project-state-badge--stale {
  color: var(--warning);
  border-color: var(--warning-border, var(--warning));
  background: var(--warning-bg, var(--surface-hover));
}

/* --- Archived: dismissed, low-emphasis muted tone --- */
.project-state-badge--archived {
  color: var(--text-muted);
  border-color: var(--stroke);
  background: var(--surface-hover);
}

.project-state-badge__icon {
  font-size: 10px;
  line-height: 1;
}

.project-state-badge__label {
  line-height: 1;
}
</style>
