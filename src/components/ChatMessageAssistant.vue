<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ChatMessage, TextBlock } from '@/types/chat'
import { useMarkdown } from '@/composables'
import { groupBlocks, generateTurnSummary, type RenderBlock } from '@/utils/chatDensity'
import ThinkingPill from '@/components/ThinkingPill.vue'
import ToolGroup from '@/components/ToolGroup.vue'
import ToolOneliner from '@/components/ToolOneliner.vue'
import TurnSummary from '@/components/TurnSummary.vue'
import TodoBadge from '@/components/TodoBadge.vue'

const props = defineProps<{
  message: ChatMessage
}>()

const { renderMarkdown } = useMarkdown()

// ---------------------------------------------------------------------------
// Computed render model
// ---------------------------------------------------------------------------

const renderBlocks = computed(() => groupBlocks(props.message.blocks))

const turnSummary = computed(() => generateTurnSummary(props.message.blocks))

const failureCount = computed(() => {
  let count = 0
  for (const rb of renderBlocks.value) {
    if (rb.kind === 'tool-group') {
      count += rb.tools.filter((t) => t.failed).length
    } else if (rb.kind === 'tool-single' && rb.tool.failed) {
      count++
    }
  }
  return count
})

// ---------------------------------------------------------------------------
// Per-turn expand/collapse state
// ---------------------------------------------------------------------------

const allExpanded = ref(false)
const expansionMap = ref<Map<number, boolean>>(new Map())
const resetCounter = ref(0)

function isExpanded(index: number): boolean {
  return expansionMap.value.get(index) ?? allExpanded.value
}

function setExpanded(index: number, value: boolean): void {
  expansionMap.value.set(index, value)
}

function toggleAll(): void {
  allExpanded.value = !allExpanded.value
  expansionMap.value = new Map()
  if (!allExpanded.value) {
    resetCounter.value++
  }
}

// ---------------------------------------------------------------------------
// Helpers (kept from original)
// ---------------------------------------------------------------------------

/** Render a TextBlock's content as markdown HTML. */
function renderTextBlock(block: TextBlock): string {
  return renderMarkdown(block.content)
}

/** Format token count for display (e.g., 1234 -> "1,234"). */
function formatTokens(n: number): string {
  return n.toLocaleString()
}

/** Format duration from milliseconds (e.g., 12345 -> "12.3s"). */
function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${ms}ms`
  }
  return `${(ms / 1000).toFixed(1)}s`
}
</script>

<template>
  <div class="chat-message-assistant">
    <!-- Turn summary (only for multi-tool messages) -->
    <TurnSummary
      v-if="turnSummary"
      :summary="turnSummary"
      :has-failures="failureCount > 0"
      :failure-count="failureCount"
      :all-expanded="allExpanded"
      @toggle-all="toggleAll"
    />

    <!-- Render blocks -->
    <template v-for="(rb, index) in renderBlocks" :key="`${index}-${resetCounter}`">
      <!-- TextBlock: render as markdown -->
      <div
        v-if="rb.kind === 'text'"
        class="markdown-body"
        v-html="renderTextBlock(rb.block)"
      />

      <!-- ThinkingBlock: compact pill -->
      <ThinkingPill
        v-else-if="rb.kind === 'thinking'"
        :block="rb.block"
        :expanded="isExpanded(index)"
        @update:expanded="setExpanded(index, $event)"
      />

      <!-- ToolGroup: 2+ consecutive tools -->
      <ToolGroup
        v-else-if="rb.kind === 'tool-group'"
        :tools="rb.tools"
        :expanded="isExpanded(index)"
        @update:expanded="setExpanded(index, $event)"
      />

      <!-- ToolSingle: standalone one-liner -->
      <ToolOneliner
        v-else-if="rb.kind === 'tool-single'"
        :tool="rb.tool"
        :force-expanded="rb.tool.failed"
        standalone
      />

      <!-- ErrorBlock: red-styled, selectable/copyable -->
      <div
        v-else-if="rb.kind === 'error'"
        class="chat-message-assistant__error"
      >
        <span class="chat-message-assistant__error-label">
          {{ rb.block.severity === 'stream' ? 'Stream Error' : 'Error' }}
        </span>
        <pre class="chat-message-assistant__error-text">{{ rb.block.message }}</pre>
      </div>

      <!-- CompletedBlock: subtle summary -->
      <div
        v-else-if="rb.kind === 'completed'"
        class="chat-message-assistant__completed"
      >
        <span v-if="rb.block.usage" class="chat-message-assistant__completed-item">
          {{ formatTokens(rb.block.usage.inputTokens) }} in / {{ formatTokens(rb.block.usage.outputTokens) }} out
        </span>
        <span v-if="rb.block.durationMs != null" class="chat-message-assistant__completed-item">
          {{ formatDuration(rb.block.durationMs) }}
        </span>
        <span v-if="rb.block.numTurns != null" class="chat-message-assistant__completed-item">
          {{ rb.block.numTurns }} turn{{ rb.block.numTurns === 1 ? '' : 's' }}
        </span>
      </div>

      <!-- TodoBlock: task tool badge -->
      <TodoBadge
        v-else-if="rb.kind === 'todo'"
        :block="rb.block"
      />
    </template>
  </div>
</template>

<style scoped>
.chat-message-assistant {
  padding: 0.5rem 0;
}

/* Error block styling */
.chat-message-assistant__error {
  background: rgba(248, 81, 73, 0.1);
  border-left: 3px solid var(--danger);
  border-radius: 0;
  padding: 0.75rem 1rem;
  margin: 0.5rem 0;
}

.chat-message-assistant__error-label {
  display: block;
  font-family: var(--font-chat);
  font-size: 12px;
  font-weight: 600;
  color: var(--danger);
  margin-bottom: 0.25rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.chat-message-assistant__error-text {
  margin: 0;
  padding: 0;
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.5;
  color: var(--danger);
  white-space: pre-wrap;
  word-wrap: break-word;
  background: none;
  border: none;
  user-select: text;
  cursor: text;
}

/* Completed block styling */
.chat-message-assistant__completed {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  padding: 0.5rem 0;
  margin-top: 0.25rem;
  border-top: 1px solid var(--stroke);
  font-family: var(--font-chat);
  font-size: 10px;
  color: var(--text-secondary);
}

.chat-message-assistant__completed-item {
  display: inline-flex;
  align-items: center;
}

.chat-message-assistant__completed-item::before {
  content: '';
  display: inline-block;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--text-muted);
  margin-right: 0.375rem;
}

.chat-message-assistant__completed-item:first-child::before {
  display: none;
}
</style>
