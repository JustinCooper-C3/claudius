<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  summary: string
  hasFailures: boolean
  failureCount: number
  allExpanded: boolean
}>()

const emit = defineEmits<{
  'toggle-all': []
}>()

const stats = computed(() => props.summary.split(', '))
</script>

<template>
  <div class="turn-summary">
    <span v-for="(stat, i) in stats" :key="i" class="turn-summary__stat">
      <span v-if="i > 0" class="turn-summary__dot" aria-hidden="true" />
      {{ stat }}
    </span>
    <span v-if="hasFailures" class="turn-summary__stat turn-summary__failures">
      &#x26A0; {{ failureCount }} failed
    </span>
    <button
      class="turn-summary__expand-btn"
      :aria-label="allExpanded ? 'Collapse all details' : 'Expand all details'"
      @click="emit('toggle-all')"
    >
      {{ allExpanded ? 'Collapse all' : 'Expand all' }}
    </button>
  </div>
</template>

<style scoped>
.turn-summary {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.35rem 0;
  margin-bottom: 0.25rem;
  font-size: 11px;
  color: var(--text-muted);
  font-family: var(--font-chat);
}

.turn-summary__stat {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}

.turn-summary__dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--text-muted);
}

.turn-summary__failures {
  color: var(--danger);
}

.turn-summary__expand-btn {
  margin-left: auto;
  padding: 0.15rem 0.5rem;
  font-size: 10px;
  font-family: var(--font-body);
  color: var(--text-muted);
  background: none;
  border: 1px solid var(--stroke);
  cursor: pointer;
  transition: all var(--transition-fast);
}

.turn-summary__expand-btn:hover {
  color: var(--text-default);
  border-color: var(--text-muted);
}

.turn-summary__expand-btn:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: 2px;
}
</style>
