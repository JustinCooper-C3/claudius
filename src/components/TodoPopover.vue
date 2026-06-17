<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { TodoItem } from '@/types/todo'

interface Props {
  open: boolean
  items: TodoItem[]
  doneCount: number
  totalCount: number
  progressPercent: number
  anchorEl: HTMLElement | null
}

const props = defineProps<Props>()

const emit = defineEmits<{
  close: []
}>()

const panelRef = ref<HTMLElement | null>(null)
const itemRefs = new Map<string, HTMLElement>()

const PANEL_WIDTH = 460

/** Active/pending tasks first, completed tasks at the bottom. */
const sortedItems = computed<TodoItem[]>(() => {
  const active = props.items.filter((i) => i.status !== 'completed')
  const done = props.items.filter((i) => i.status === 'completed')
  return [...active, ...done]
})

function setItemRef(item: TodoItem, el: HTMLElement | null) {
  if (el) {
    itemRefs.set(item.id, el)
  } else {
    itemRefs.delete(item.id)
  }
}

function calculatePosition() {
  if (!props.anchorEl) {
    return { position: 'fixed' as const, left: '0px', bottom: '0px' }
  }

  const anchorRect = props.anchorEl.getBoundingClientRect()
  const bottom = window.innerHeight - anchorRect.top + 8

  // Find the workspace left edge (right side of sidebar)
  const workspace = props.anchorEl.closest('.app__workspace')
  const workspaceRect = workspace?.getBoundingClientRect()
  const workspaceLeft = workspaceRect?.left ?? 0
  const workspaceRight = workspaceRect?.right ?? window.innerWidth

  // Clamp popover within the workspace area
  let left = anchorRect.left + anchorRect.width / 2 - PANEL_WIDTH / 2
  left = Math.max(workspaceLeft + 8, Math.min(left, workspaceRight - PANEL_WIDTH - 8))

  return {
    position: 'fixed' as const,
    left: `${left}px`,
    bottom: `${bottom}px`,
  }
}

const popoverStyle = ref(calculatePosition())

function itemClass(item: TodoItem): Record<string, boolean> {
  return {
    'todo-popover__item--done': item.status === 'completed',
    'todo-popover__item--current': item.status === 'in_progress',
    'todo-popover__item--blocked': (item.blockedBy?.length ?? 0) > 0 && item.status !== 'completed',
  }
}

function checkClass(item: TodoItem): string {
  if (item.status === 'completed') return 'todo-popover__check--done'
  if (item.status === 'in_progress') return 'todo-popover__check--in-progress'
  return 'todo-popover__check--open'
}

function scrollToCurrentTask() {
  const currentItem = props.items.find((i) => i.status === 'in_progress')
  if (currentItem) {
    const el = itemRefs.get(currentItem.id)
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }
}

function recalculate() {
  if (props.anchorEl) {
    popoverStyle.value = calculatePosition()
  }
}

function handleResize() {
  recalculate()
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    emit('close')
  }
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      await nextTick()
      recalculate()
      scrollToCurrentTask()
      document.addEventListener('keydown', handleKeydown)
    } else {
      document.removeEventListener('keydown', handleKeydown)
    }
  },
)

onMounted(() => {
  window.addEventListener('resize', handleResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize)
  document.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <Teleport to="body">
    <template v-if="open">
      <div
        class="todo-popover-backdrop"
        @click="$emit('close')"
      />
      <div
        ref="panelRef"
        class="todo-popover"
        :style="popoverStyle"
      >
        <!-- Header -->
        <div class="todo-popover__header">
          <div class="todo-popover__header-left">
            <span class="todo-popover__title">Tasks</span>
            <span class="todo-popover__summary">
              {{ doneCount }} done · {{ totalCount - doneCount }} open
            </span>
          </div>
          <button
            class="todo-popover__close"
            type="button"
            aria-label="Close task list"
            @click="$emit('close')"
          >
            &times;
          </button>
        </div>

        <!-- Body -->
        <div class="todo-popover__body">
          <div
            v-for="item in sortedItems"
            :key="item.id"
            :ref="(el) => setItemRef(item, el as HTMLElement)"
            class="todo-popover__item"
            :class="itemClass(item)"
          >
            <div
              class="todo-popover__check"
              :class="checkClass(item)"
            />
            <div class="todo-popover__item-content">
              <span class="todo-popover__item-text">{{ item.subject }}</span>
              <div
                v-if="item.blockedBy?.length && item.status !== 'completed'"
                class="todo-popover__item-meta"
              >
                <span class="todo-popover__blocker">
                  blocked by {{ item.blockedBy.length }} task(s)
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- Footer -->
        <div class="todo-popover__footer">
          <div class="todo-popover__progress-bar">
            <div
              class="todo-popover__progress-fill"
              :style="{ width: progressPercent + '%' }"
            />
          </div>
          <span class="todo-popover__progress-text">
            {{ doneCount }}/{{ totalCount }} tasks
          </span>
        </div>
      </div>
    </template>
  </Teleport>
</template>

<style scoped>
.todo-popover-backdrop {
  position: fixed;
  inset: 0;
  z-index: 999;
}

.todo-popover {
  position: fixed;
  width: 460px;
  background: var(--elevated, var(--surface));
  border: 1px solid var(--stroke);
  border-radius: var(--radius);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
  display: flex;
  flex-direction: column;
  z-index: 1000;
}

/* Header */
.todo-popover__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid var(--stroke-subtle, var(--stroke));
  flex-shrink: 0;
}

.todo-popover__header-left {
  display: flex;
  align-items: center;
  gap: 10px;
}

.todo-popover__title {
  font-size: 11px;
  font-weight: 600;
  color: var(--accent);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.todo-popover__summary {
  font-family: var(--font-mono, monospace);
  font-size: 11px;
  color: var(--text-muted);
}

.todo-popover__close {
  background: none;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
  font-size: 14px;
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  transition: background 150ms ease;
  line-height: 1;
}

.todo-popover__close:hover {
  background: var(--surface-hover);
  color: var(--text-default);
}

/* Body */
.todo-popover__body {
  max-height: 360px;
  overflow-y: auto;
  padding: 8px 0;
  flex: 1;
}

/* Items */
.todo-popover__item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 6px 14px;
  transition: background 150ms ease;
}

.todo-popover__item:hover {
  background: var(--surface-hover);
}

/* Done items */
.todo-popover__item--done .todo-popover__item-text {
  text-decoration: line-through;
  text-decoration-color: var(--stroke);
  color: var(--text-muted);
}

/* Current in-progress item */
.todo-popover__item--current {
  background: rgba(196, 132, 72, 0.06);
  border-left: 3px solid var(--accent);
  padding-left: 11px;
}

.todo-popover__item--current .todo-popover__item-text {
  color: var(--text-default);
}

/* Blocked items */
.todo-popover__item--blocked .todo-popover__item-text {
  color: var(--text-muted);
}

/* Checkbox indicators */
.todo-popover__check {
  flex-shrink: 0;
  width: 14px;
  height: 14px;
  margin-top: 2px;
  border: 1.5px solid var(--stroke);
  border-radius: var(--radius-sm);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
}

.todo-popover__check--done {
  background: var(--success);
  border-color: var(--success);
  color: var(--base, #000);
}

.todo-popover__check--done::after {
  content: "\2713";
}

.todo-popover__check--open {
  border-color: var(--text-muted);
}

.todo-popover__check--in-progress {
  border-color: var(--accent);
  background: rgba(196, 132, 72, 0.15);
}

.todo-popover__check--in-progress::after {
  content: "\203A";
  color: var(--accent);
  font-weight: bold;
}

/* Item content */
.todo-popover__item-content {
  flex: 1;
  min-width: 0;
}

.todo-popover__item-text {
  font-size: 12px;
  line-height: 1.4;
  color: var(--text-secondary);
}

.todo-popover__item-meta {
  margin-top: 2px;
}

/* Blocker tag */
.todo-popover__blocker {
  font-size: 9px;
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  background: rgba(var(--warning-rgb, 204, 136, 0), 0.15);
  color: var(--warning);
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.todo-popover__blocker::before {
  content: "\26A0";
  font-size: 9px;
}

/* Footer */
.todo-popover__footer {
  padding: 8px 14px;
  border-top: 1px solid var(--stroke-subtle, var(--stroke));
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.todo-popover__progress-bar {
  flex: 1;
  height: 4px;
  background: var(--stroke);
  border-radius: var(--radius-sm);
  overflow: hidden;
}

.todo-popover__progress-fill {
  height: 100%;
  border-radius: var(--radius-sm);
  transition: width 0.3s ease;
  background: var(--success);
}

.todo-popover__progress-text {
  font-family: var(--font-mono, monospace);
  font-size: 10px;
  color: var(--text-muted);
  flex-shrink: 0;
}
</style>
