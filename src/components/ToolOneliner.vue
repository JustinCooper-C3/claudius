<script setup lang="ts">
import { ref, watch } from 'vue'
import ResultTruncated from '@/components/ResultTruncated.vue'
import type { AnalyzedTool } from '@/utils/chatDensity'

const props = withDefaults(
  defineProps<{
    tool: AnalyzedTool
    forceExpanded?: boolean
    standalone?: boolean
  }>(),
  {
    forceExpanded: false,
    standalone: false,
  },
)

const detailExpanded = ref(props.forceExpanded)

watch(
  () => props.forceExpanded,
  (val) => {
    if (val) detailExpanded.value = true
  },
)

function toggle() {
  // Incomplete tools (interrupted, no result recorded) have nothing to expand.
  if (props.tool.incomplete) return
  detailExpanded.value = !detailExpanded.value
}
</script>

<template>
  <div
    :class="[
      'tool-oneliner',
      {
        'tool-oneliner--failed': tool.failed,
        'tool-oneliner--standalone': standalone,
      },
    ]"
  >
    <!-- One-liner row. Incomplete tools (interrupted, no result recorded)
         render a neutral status marker and have no expandable result. -->
    <button
      class="tool-oneliner__row"
      :aria-expanded="tool.incomplete ? undefined : detailExpanded"
      :disabled="tool.incomplete"
      @click="toggle"
    >
      <span class="tool-oneliner__verb">{{ tool.verb }}</span>
      <span class="tool-oneliner__target">{{ tool.target }}</span>
      <span
        v-if="tool.result.isSingleLine && tool.result.displayText"
        class="tool-oneliner__inline-result"
      >
        {{ tool.result.displayText }}
      </span>
      <span
        :class="[
          'tool-oneliner__status',
          tool.incomplete
            ? 'tool-oneliner__status--incomplete'
            : tool.failed
              ? 'tool-oneliner__status--fail'
              : 'tool-oneliner__status--ok',
        ]"
      >
        {{ tool.incomplete ? '...' : tool.failed ? 'FAIL' : '\u2713' }}
      </span>
    </button>

    <!-- Detail panel -->
    <div v-if="detailExpanded && !tool.incomplete" class="tool-oneliner__detail">
      <div v-if="tool.narration" class="tool-oneliner__narration">
        {{ tool.narration }}
      </div>
      <ResultTruncated
        v-if="tool.result.needsTruncation && !tool.failed"
        :text="tool.result.displayText"
        :line-count="tool.result.lineCount"
      />
      <pre v-else>{{ tool.result.displayText }}</pre>
    </div>
  </div>
</template>

<style scoped>
.tool-oneliner {
  padding-left: 1.5rem;
}

.tool-oneliner--standalone {
  padding-left: 0.75rem;
}

.tool-oneliner__row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.35rem 0.75rem;
  border: none;
  border-bottom: 1px solid var(--stroke);
  background: transparent;
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-default);
  cursor: pointer;
  text-align: left;
  transition: background var(--transition-fast);
}

.tool-oneliner:last-child .tool-oneliner__row {
  border-bottom: none;
}

.tool-oneliner__row:hover {
  background: var(--surface-hover);
}

.tool-oneliner__row:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: 2px;
}

.tool-oneliner__verb {
  color: var(--warning);
  font-weight: 600;
  min-width: 3.5rem;
  flex-shrink: 0;
}

.tool-oneliner__target {
  color: var(--text-default);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tool-oneliner__inline-result {
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex-shrink: 1;
  min-width: 0;
}

.tool-oneliner__status {
  margin-left: auto;
  font-size: 10px;
  flex-shrink: 0;
}

.tool-oneliner__status--ok {
  color: var(--success);
}

.tool-oneliner__status--fail {
  color: var(--danger);
}

.tool-oneliner__status--incomplete {
  color: var(--text-muted);
}

/* Incomplete rows have no detail to expand */
.tool-oneliner__row:disabled {
  cursor: default;
}

.tool-oneliner__row:disabled:hover {
  background: transparent;
}

.tool-oneliner__detail {
  padding: 0.5rem 0.75rem 0.5rem 1.5rem;
  border-bottom: 1px solid var(--stroke);
  background: var(--base);
}

.tool-oneliner__detail pre {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.5;
}

/* Narration text (assistant's transition text before this tool) */
.tool-oneliner__narration {
  padding-bottom: 0.5rem;
  font-family: var(--font-chat);
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-muted);
  font-style: italic;
}

/* Failed tool styling */
.tool-oneliner--failed {
  background: var(--danger-bg);
  border-left: 3px solid var(--danger);
}

.tool-oneliner--failed .tool-oneliner__verb {
  color: var(--danger);
}

.tool-oneliner--failed .tool-oneliner__detail {
  background: var(--danger-bg);
  border-left: 3px solid var(--danger);
}

.tool-oneliner--failed .tool-oneliner__detail pre {
  color: var(--danger);
}
</style>
