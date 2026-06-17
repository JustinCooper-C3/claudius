<script setup lang="ts">
import { ref, computed } from 'vue'

import type { ChatMessage } from '@/types/chat'
import type { TodoItem } from '@/types/todo'
import type TodoChip from '@/components/TodoChip.vue'
import TodoPopover from '@/components/TodoPopover.vue'
import { formatTokens } from '@/utils/formatTokens'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

const props = defineProps<{
  messages: ChatMessage[]
  todoItems?: TodoItem[]
  todoDoneCount?: number
  todoTotalCount?: number
  todoProgressPercent?: number
  todoCurrentTaskName?: string | null
  todoAllComplete?: boolean
  /** Shows the "Open in terminal" action while previewing a session (T-014). */
  canOpenInTerminal?: boolean
}>()

// ---------------------------------------------------------------------------
// Emits
// ---------------------------------------------------------------------------

const emit = defineEmits<{
  /** "Open in terminal" clicked: spawn a resume-bound pane for this session. */
  'open-in-terminal': []
}>()

// ---------------------------------------------------------------------------
// Todo popover state
// ---------------------------------------------------------------------------

const showPopover = ref(false)
const chipRef = ref<InstanceType<typeof TodoChip> | null>(null)

const chipEl = computed<HTMLElement | null>(() => {
  if (!chipRef.value) return null
  return (chipRef.value as any).$el ?? null
})

// ---------------------------------------------------------------------------
// Computed: aggregate data from messages (survives store event clears)
// ---------------------------------------------------------------------------

/** Most recent SessionBlock across all messages — provides model name. */
const model = computed<string | null>(() => {
  for (let i = props.messages.length - 1; i >= 0; i--) {
    const msg = props.messages[i]
    for (let j = msg.blocks.length - 1; j >= 0; j--) {
      const block = msg.blocks[j]
      if (block.type === 'session' && block.model) {
        return block.model
      }
    }
  }
  return null
})

/** Cumulative token/duration sums from all CompletedBlocks. */
const totals = computed(() => {
  let inputTokens = 0
  let outputTokens = 0
  let lastDurationMs: number | null = null

  for (const msg of props.messages) {
    for (const block of msg.blocks) {
      if (block.type !== 'completed') continue
      if (block.usage) {
        inputTokens += block.usage.inputTokens
        outputTokens += block.usage.outputTokens
      }
      if (block.durationMs != null) {
        lastDurationMs = block.durationMs
      }
    }
  }

  return { inputTokens, outputTokens, lastDurationMs }
})

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function formatDuration(ms: number): string {
  if (ms < 1_000) return `${ms}ms`
  const s = ms / 1_000
  if (s < 60) return `${s.toFixed(1)}s`
  const m = Math.floor(s / 60)
  const rem = Math.round(s % 60)
  return `${m}m ${rem}s`
}
</script>

<template>
  <div class="session-bar">
    <div class="session-bar__content">
      <!-- Model name -->
      <span v-if="model" class="session-bar__item" title="Model">
        {{ model }}
      </span>

      <!-- Todo chip -->
      <TodoChip
        v-if="todoTotalCount && todoTotalCount > 0"
        ref="chipRef"
        :done-count="todoDoneCount ?? 0"
        :total-count="todoTotalCount ?? 0"
        :progress-percent="todoProgressPercent ?? 0"
        :current-task-name="todoCurrentTaskName ?? null"
        :all-complete="todoAllComplete ?? false"
        @click="showPopover = !showPopover"
      />

      <!-- Tokens -->
      <span
        v-if="totals.inputTokens > 0 || totals.outputTokens > 0"
        class="session-bar__item"
        :title="`Input: ${totals.inputTokens.toLocaleString()} / Output: ${totals.outputTokens.toLocaleString()}`"
      >
        {{ formatTokens(totals.inputTokens) }} / {{ formatTokens(totals.outputTokens) }} tokens
      </span>

      <!-- Duration -->
      <span
        v-if="totals.lastDurationMs != null"
        class="session-bar__item"
        :title="`Last execution: ${totals.lastDurationMs.toLocaleString()}ms`"
      >
        {{ formatDuration(totals.lastDurationMs) }}
      </span>

      <!-- Extra slot for config dir picker, etc. -->
      <slot name="extra" />

      <!-- Open in terminal (T-014, R-003.4): resume this session in a pane -->
      <button
        v-if="canOpenInTerminal"
        type="button"
        class="session-bar__open-terminal"
        aria-label="Open in terminal"
        title="Open this session in a terminal pane (resumes with claude --resume)"
        @click="emit('open-in-terminal')"
      >
        Open in terminal
      </button>
    </div>

    <!-- Todo popover (teleports to body) -->
    <TodoPopover
      :open="showPopover"
      :items="todoItems ?? []"
      :done-count="todoDoneCount ?? 0"
      :total-count="todoTotalCount ?? 0"
      :progress-percent="todoProgressPercent ?? 0"
      :anchor-el="chipEl"
      @close="showPopover = false"
    />
  </div>
</template>

<style scoped>
.session-bar {
  height: var(--session-bar-height, 32px);
  min-height: var(--session-bar-height, 32px);
  background-color: var(--surface);
  border-top: 1px solid var(--stroke);
  display: flex;
  align-items: center;
  padding: 0 12px;
  font-size: 10px;
  color: var(--text-secondary);
  user-select: none;
}

.session-bar__content {
  display: flex;
  align-items: center;
  gap: 16px;
  width: 100%;
  overflow: hidden;
}

/* Items */
.session-bar__item {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Open in terminal action */
.session-bar__open-terminal {
  margin-left: auto;
  flex-shrink: 0;
  padding: 2px 8px;
  font: inherit;
  color: var(--text-secondary);
  background: transparent;
  border: 1px solid var(--stroke);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background var(--transition-fast);
}

.session-bar__open-terminal:hover {
  color: var(--text-default);
  background: var(--surface-hover);
}

.session-bar__open-terminal:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 1px;
}
</style>
