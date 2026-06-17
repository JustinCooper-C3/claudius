<script setup lang="ts">
import { computed } from 'vue'
import ToolOneliner from '@/components/ToolOneliner.vue'
import { generateGroupSummary, type AnalyzedTool } from '@/utils/chatDensity'

const props = defineProps<{
  tools: AnalyzedTool[]
  expanded: boolean
}>()

const emit = defineEmits<{
  'update:expanded': [value: boolean]
}>()

const failedCount = computed(() => props.tools.filter((t) => t.failed).length)

const summaryText = computed(() => generateGroupSummary(props.tools))

const countText = computed(() => {
  const base = `(${props.tools.length} tools`
  if (failedCount.value > 0) {
    return `${base}, ${failedCount.value} failed)`
  }
  return `${base})`
})

function toggle() {
  emit('update:expanded', !props.expanded)
}
</script>

<template>
  <div
    role="group"
    :aria-label="`Used ${tools.length} tools`"
    :class="['tool-group', { 'tool-group--expanded': expanded }]"
  >
    <button
      class="tool-group__header"
      :aria-expanded="expanded"
      @click="toggle"
    >
      <span class="tool-group__icon" />
      <span class="tool-group__summary-text">{{ summaryText }}</span>
      <span v-if="countText" class="tool-group__count">{{ countText }}</span>
    </button>

    <div v-if="expanded" class="tool-group__items">
      <ToolOneliner
        v-for="(tool, index) in tools"
        :key="index"
        :tool="tool"
        :force-expanded="tool.failed"
      />
    </div>
  </div>
</template>

<style scoped>
.tool-group {
  margin: 0.5rem 0;
  border: 1px solid var(--stroke);
  background: var(--surface);
}

.tool-group__header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  cursor: pointer;
  border: none;
  background: none;
  color: var(--text-secondary);
  font-family: var(--font-chat);
  font-size: 12px;
  width: 100%;
  text-align: left;
  transition: color var(--transition-fast);
}

.tool-group__header:hover {
  color: var(--text-default);
}

.tool-group__header:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: -2px;
}

.tool-group__icon {
  width: 0;
  height: 0;
  border-left: 5px solid var(--text-muted);
  border-top: 4px solid transparent;
  border-bottom: 4px solid transparent;
  transition: transform var(--transition-fast);
  flex-shrink: 0;
}

.tool-group--expanded > .tool-group__header .tool-group__icon {
  transform: rotate(90deg);
}

.tool-group__summary-text {
  color: var(--warning);
  font-weight: 600;
}

.tool-group__count {
  color: var(--text-muted);
  font-size: 11px;
}

.tool-group__items {
  border-top: 1px solid var(--stroke);
}

@media (prefers-reduced-motion: reduce) {
  .tool-group__icon {
    transition: none;
  }
}
</style>
