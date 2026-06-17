<script setup lang="ts">
import { usePixelarticons } from '@/composables/usePixelarticons'

import type { SessionRowData } from '@/composables/useContentPanel'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  /** The session row data to render. */
  session: SessionRowData
  /** Whether this row is currently selected. */
  isSelected: boolean
  /** Whether this session has an open tab in the workspace. */
  isOpenInTab?: boolean
  /** Whether this row renders flat (no parent codebase group). */
  isFlat: boolean
  /** Whether to show the codebase name tag prefix on the title. */
  showCodebaseTag: boolean
}

withDefaults(defineProps<Props>(), {
  isSelected: false,
  isOpenInTab: false,
  isFlat: false,
  showCodebaseTag: false,
})

// ---------------------------------------------------------------------------
// Emits
// ---------------------------------------------------------------------------

defineEmits<{
  click: [event: MouseEvent]
  contextmenu: [event: MouseEvent]
  /** Resume icon activated: parent relays into the open-in-terminal chain. */
  'open-in-terminal': []
}>()

// ---------------------------------------------------------------------------
// Composables
// ---------------------------------------------------------------------------

const { getSvg } = usePixelarticons()
</script>

<template>
  <div
    class="content-session"
    :class="{
      'content-session--selected': isSelected,
      'content-session--flat': isFlat,
    }"
    role="option"
    :aria-selected="isSelected"
    @click="$emit('click', $event)"
    @contextmenu.prevent="$emit('contextmenu', $event)"
  >
    <!-- Status dot -->
    <div class="content-session__status" aria-hidden="true">
      <span
        v-if="session.status !== 'idle'"
        class="content-session__dot"
        :class="`content-session__dot--${session.status}`"
      />
    </div>

    <!-- Info container -->
    <div class="content-session__info">
      <span class="content-session__title">
        <span
          v-if="isFlat && showCodebaseTag"
          class="content-session__codebase-tag"
        >{{ session.codebaseName }}/</span>
        {{ session.title }}
      </span>

      <!-- Attributes row (age + todo progress inline) -->
      <div class="content-session__attrs">
        <span
          v-if="session.lensLabel != null"
          class="content-session__lens"
        >{{ session.lensLabel }}</span>
        <span class="content-session__age">{{ session.age }}</span>
        <template v-if="session.sessionMeta?.todo_total_count && session.sessionMeta.todo_total_count > 0">
          <span class="content-session__todo-count">☐ {{ session.sessionMeta.todo_done_count }}/{{ session.sessionMeta.todo_total_count }}</span>
          <span class="content-session__todo-bar">
            <span
              class="content-session__todo-fill"
              :class="{ 'content-session__todo-fill--done': session.sessionMeta.todo_done_count === session.sessionMeta.todo_total_count }"
              :style="{ width: Math.round((session.sessionMeta.todo_done_count! / session.sessionMeta.todo_total_count) * 100) + '%' }"
            />
          </span>
        </template>
      </div>
    </div>

    <!-- Resume in new split (R-003.1): reserved slot, revealed on hover/focus-within -->
    <button
      type="button"
      class="content-session__resume"
      :aria-label="`Resume session ${session.title} in new split`"
      :title="`Resume session ${session.title} in new split`"
      @click.stop="$emit('open-in-terminal')"
    >
      <span aria-hidden="true" v-html="getSvg('terminal')" />
    </button>

    <!-- Open-in-tab indicator (R-002.5) -->
    <span
      v-if="isOpenInTab"
      class="content-session__tab-dot"
      aria-hidden="true"
    />
  </div>
</template>

<style scoped>
/* ---------- Root ---------- */
.content-session {
  display: flex;
  align-items: flex-start;
  padding: 5px 12px 5px 30px;
  gap: 7px;
  cursor: pointer;
  transition: background var(--transition-fast);
  position: relative;
  user-select: none;
}

.content-session--flat {
  padding: 5px 12px;
}

.content-session:hover {
  background: var(--surface-hover);
}

/* ---------- Selected state ---------- */
.content-session--selected {
  background: var(--elevated);
}

.content-session--selected::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--accent);
}

/* ---------- Status dot ---------- */
.content-session__status {
  width: 6px;
  padding-top: 4px;
  flex-shrink: 0;
}

.content-session__dot {
  display: block;
  width: 6px;
  height: 6px;
}

.content-session__dot--running {
  background: var(--status-running);
  animation: content-session-pulse 2s ease-in-out infinite;
}

.content-session__dot--error {
  background: var(--status-error);
}

.content-session__dot--done {
  background: var(--status-done);
}

@keyframes content-session-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

/* ---------- Info container ---------- */
.content-session__info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.content-session__title {
  font-family: var(--font-body);
  font-size: 11px;
  color: var(--text-default);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.3;
}

.content-session__codebase-tag {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-secondary);
}

/* ---------- Attributes row ---------- */
.content-session__attrs {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.content-session__lens {
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  padding: 0 4px;
  line-height: 1.5;
}

.content-session__age {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-muted);
}

/* ---------- Todo progress (inline in attrs row) ---------- */
.content-session__todo-count {
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-muted);
  flex-shrink: 0;
}

.content-session__todo-bar {
  width: 28px;
  height: 2px;
  background: var(--stroke);
  overflow: hidden;
  flex-shrink: 0;
}

.content-session__todo-fill {
  height: 100%;
  background: var(--accent);
  transition: width 0.2s;
}

.content-session__todo-fill--done {
  background: var(--success);
}

/* ---------- Resume affordance (R-003.1, Key Decision 9) ----------
 * Permanently reserved fixed-width slot so title/attribute truncation never
 * shifts when the icon appears (R-003.5). Hidden via opacity only (never
 * display: none or visibility: hidden) so the button stays in the Tab order
 * while visually hidden (R-003.1). State is opacity plus focus ring, not
 * color-only (R-004.3).
 */
.content-session__resume {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  flex-shrink: 0;
  align-self: center;
  opacity: 0;
  transition: opacity var(--transition-fast);
}

.content-session:hover .content-session__resume,
.content-session:focus-within .content-session__resume {
  opacity: 1;
}

.content-session__resume:hover {
  color: var(--text-default);
  background: var(--surface-hover);
}

.content-session__resume:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}

.content-session__resume:focus:not(:focus-visible) {
  outline: none;
}

.content-session__resume :deep(svg) {
  width: 12px;
  height: 12px;
  display: block;
}

/* ---------- Open-in-tab indicator ---------- */
.content-session__tab-dot {
  display: block;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--primary);
  flex-shrink: 0;
  align-self: center;
}
</style>
