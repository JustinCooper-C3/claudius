<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{
  text: string
  lineCount: number
}>()

const expanded = ref(false)
</script>

<template>
  <div>
    <div :class="['result-truncated', { expanded }]">
      <pre>{{ props.text }}</pre>
      <div v-if="!expanded" class="result-truncated__fade" />
    </div>
    <button
      v-if="!expanded"
      class="result-truncated__toggle"
      @click.stop="expanded = true"
    >
      Show all ({{ props.lineCount }} lines)
    </button>
  </div>
</template>

<style scoped>
.result-truncated {
  position: relative;
  max-height: calc(1.5em * 8 + 1rem);
  overflow: hidden;
}

.result-truncated.expanded {
  max-height: none;
}

.result-truncated pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
  line-height: 1.5;
}

.result-truncated__fade {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 3em;
  background: linear-gradient(transparent, var(--base));
  pointer-events: none;
}

.result-truncated.expanded .result-truncated__fade {
  display: none;
}

.result-truncated__toggle {
  display: block;
  padding: 0.25rem 0.75rem;
  font-size: 11px;
  font-family: var(--font-chat);
  color: var(--info);
  background: var(--base);
  border: none;
  cursor: pointer;
  transition: color var(--transition-fast);
}

.result-truncated__toggle:hover {
  color: var(--text-default);
}

.result-truncated__toggle:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: 2px;
}
</style>
