<script setup lang="ts">
import { computed, useId } from 'vue'
import type { ThinkingBlock } from '@/types/chat'

const props = defineProps<{
  block: ThinkingBlock
  expanded: boolean
}>()

const emit = defineEmits<{
  'update:expanded': [value: boolean]
}>()

const contentId = `thinking-content-${useId()}`

const formattedChars = computed(() => props.block.content.length.toLocaleString())
</script>

<template>
  <div class="thinking-pill-wrapper">
    <button
      class="thinking-pill"
      :aria-expanded="expanded"
      :aria-controls="contentId"
      @click="emit('update:expanded', !expanded)"
    >
      <span class="thinking-pill__icon" :class="{ 'thinking-pill__icon--expanded': expanded }">&#x25B6;</span>
      Thinking
      <span class="thinking-pill__chars">({{ formattedChars }} chars)</span>
    </button>
    <div
      v-if="expanded"
      :id="contentId"
      role="region"
      class="thinking-pill__content"
    >
      <pre>{{ block.content }}</pre>
    </div>
  </div>
</template>

<style scoped>
.thinking-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0.35rem 0;
  padding: 0.25rem 0.6rem;
  background: var(--surface);
  border: 1px solid var(--stroke);
  font-family: var(--font-chat);
  font-size: 11px;
  color: var(--accent);
  cursor: pointer;
  transition: all var(--transition-fast);
}

.thinking-pill:hover {
  background: var(--surface-hover);
  color: var(--text-default);
}

.thinking-pill:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: 2px;
}

.thinking-pill__icon {
  font-size: 10px;
  display: inline-block;
  transition: transform var(--transition-fast);
}

.thinking-pill__icon--expanded {
  transform: rotate(90deg);
}

.thinking-pill__chars {
  color: var(--text-muted);
  font-size: 10px;
}

.thinking-pill__content {
  margin: 0 0 0.35rem 0;
  padding: 0.75rem;
  background: var(--surface);
  border: 1px solid var(--stroke);
  border-top: none;
  color: var(--text-secondary);
  font-family: var(--font-mono);
  font-size: 13px;
  font-style: italic;
  line-height: 1.5;
}

.thinking-pill__content pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  font-size: inherit;
  color: inherit;
}

@media (prefers-reduced-motion: reduce) {
  .thinking-pill__icon {
    transition: none;
  }

  .thinking-pill {
    transition: none;
  }
}
</style>
