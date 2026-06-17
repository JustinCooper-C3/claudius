<script setup lang="ts">
defineProps<{
  doneCount: number
  totalCount: number
  progressPercent: number
  currentTaskName: string | null
  allComplete: boolean
}>()

defineEmits<{
  click: []
}>()
</script>

<template>
  <button
    class="todo-chip"
    :class="{ 'todo-chip--complete': allComplete }"
    @click="$emit('click')"
  >
    <!-- Checkbox icon -->
    <span class="todo-chip__icon">{{ allComplete ? '\u2611' : '\u2610' }}</span>

    <!-- Counter -->
    <span class="todo-chip__count">{{ doneCount }}/{{ totalCount }}</span>

    <!-- Progress bar -->
    <span class="todo-chip__progress">
      <span
        class="todo-chip__progress-fill"
        :style="{ width: progressPercent + '%' }"
      />
    </span>

    <!-- Task name -->
    <span class="todo-chip__task">
      {{ allComplete ? 'All tasks complete' : (currentTaskName ?? '') }}
    </span>
  </button>
</template>

<style scoped>
.todo-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  padding: 2px 8px;
  border-radius: 4px;
  border: none;
  background: transparent;
  font-size: 10px;
  color: var(--text-secondary);
  font-family: var(--font-chat);
  transition: background 150ms ease;
  user-select: none;
}

.todo-chip:hover {
  background: var(--surface-hover);
}

.todo-chip__icon {
  font-size: 11px;
  color: var(--accent);
  flex-shrink: 0;
}

.todo-chip--complete .todo-chip__icon {
  color: var(--success);
}

.todo-chip__count {
  white-space: nowrap;
  flex-shrink: 0;
}

.todo-chip__progress {
  width: 40px;
  height: 3px;
  background: var(--stroke);
  border-radius: 2px;
  overflow: hidden;
  flex-shrink: 0;
}

.todo-chip__progress-fill {
  display: block;
  height: 100%;
  background: var(--accent);
  border-radius: 2px;
  transition: width 0.2s;
}

.todo-chip--complete .todo-chip__progress-fill {
  background: var(--success);
}

.todo-chip__task {
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.todo-chip--complete .todo-chip__task {
  color: var(--success);
}
</style>
