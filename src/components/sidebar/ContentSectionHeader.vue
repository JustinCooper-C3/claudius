<script setup lang="ts">
// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  /** Section label text (e.g., "ACTIVE", "RECENT"). */
  label: string
  /** Optional count badge (shown when > 0, e.g., active session count). */
  count?: number
}

withDefaults(defineProps<Props>(), {
  count: undefined,
})
</script>

<template>
  <div
    class="content-section"
    role="heading"
    aria-level="3"
  >
    <span class="content-section__label">{{ label }}</span>
    <span
      v-if="count != null && count > 0"
      class="content-section__count"
    >{{ count }}</span>
  </div>
</template>

<style scoped>
.content-section {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 12px 4px;
  user-select: none;
}

.content-section__label {
  font-family: var(--font-heading);
  font-size: 10px;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--text-secondary);
  line-height: 1;
}

.content-section__count {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-muted);
  line-height: 1;
}
</style>
