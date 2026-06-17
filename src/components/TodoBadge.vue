<script setup lang="ts">
import { computed } from 'vue'
import type { ToolUseBlock } from '@/types/chat'
import type { TaskCreateInput, TaskUpdateInput } from '@/types/todo'

const props = defineProps<{
  block: ToolUseBlock
}>()

const badgeSummary = computed(() => {
  const { toolName, input } = props.block

  try {
    if (toolName === 'TaskCreate') {
      const createInput = input as TaskCreateInput
      const subject = createInput?.subject
      if (subject) {
        return `TaskCreate \u2014 ${subject}`
      }
      return 'TaskCreate'
    }

    if (toolName === 'TaskUpdate') {
      const updateInput = input as TaskUpdateInput
      const parts: string[] = []
      if (updateInput?.subject) {
        parts.push(updateInput.subject)
      }
      if (updateInput?.status) {
        parts.push(updateInput.status)
      }
      const detail = parts.join(' \u2192 ')
      return detail ? `TaskUpdate \u2014 ${detail}` : 'TaskUpdate'
    }

    // Other task tools: generic label
    return toolName
  } catch {
    // Malformed input fallback
    return toolName
  }
})
</script>

<template>
  <div class="todo-badge">
    <span class="todo-badge__icon">&#9744;</span>
    <span class="todo-badge__text">{{ badgeSummary }}</span>
  </div>
</template>

<style scoped>
.todo-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 6px;
  background: var(--surface-hover);
  font-size: 11px;
  color: var(--text-secondary);
  font-family: var(--font-chat);
  cursor: default;
}

.todo-badge__icon {
  font-size: 11px;
}
</style>
