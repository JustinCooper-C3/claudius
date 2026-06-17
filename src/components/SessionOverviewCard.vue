<script setup lang="ts">
import { computed } from 'vue'

import { formatActiveSpan, formatRelativeAgeLong } from '@/utils/formatRelativeAge'
import { formatTokens } from '@/utils/formatTokens'

import type { SessionMeta } from '@/types/browser'

// ---------------------------------------------------------------------------
// Props & Emits
// ---------------------------------------------------------------------------

interface Props {
  /** The previewed session's metadata. Sole data source for all card fields. */
  sessionMeta: SessionMeta
  /** Resolved project display name; raw project_id when unregistered (R-001.3). */
  projectName: string
  /** OS-native display path; raw project_id when unregistered. */
  projectPath: string
  /** Non-default lens slug (resolveLensLabel result); null hides the chip. */
  lensLabel: string | null
}

const props = defineProps<Props>()

const emit = defineEmits<{
  /** Primary action activated: relay upward to the open-in-terminal chain. */
  resume: []
}>()

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Cap on the title tooltip so multi-KB prompts never bloat the attribute. */
const TITLE_TOOLTIP_CAP = 300

// ---------------------------------------------------------------------------
// Computed
// ---------------------------------------------------------------------------

/**
 * A single dot-separated segment in rows 2 and 3. Segments are only pushed
 * when their source field is present, so absent fields collapse with no
 * dangling separators by construction (R-001.13).
 */
interface Segment {
  text: string
  /** Optional hover tooltip (e.g., full todo task text, project name). */
  title?: string
  /** Allows the segment to shrink with single-line ellipsis. */
  shrink?: boolean
}

/** Title fallback chain: custom_title, then last_prompt, then id (R-001.2). */
const title = computed(
  () => props.sessionMeta.custom_title || props.sessionMeta.last_prompt || props.sessionMeta.id,
)

/** Full title text for the tooltip, capped to keep the attribute bounded. */
const titleTooltip = computed(() => title.value.slice(0, TITLE_TOOLTIP_CAP))

/** Row 2: identity and freshness (path, model, last activity, active span). */
const identitySegments = computed<Segment[]>(() => {
  const meta = props.sessionMeta
  const segments: Segment[] = [{ text: props.projectPath, title: props.projectName, shrink: true }]

  if (meta.model) {
    segments.push({ text: meta.model })
  }

  const age = formatRelativeAgeLong(meta.last_timestamp)
  if (age !== '') {
    segments.push({ text: age })
  }

  const span = formatActiveSpan(meta.first_timestamp, meta.last_timestamp)
  if (span !== '') {
    segments.push({ text: `active ${span}` })
  }

  return segments
})

/** Row 3: progress (message counts, token totals, todo progress). */
const progressSegments = computed<Segment[]>(() => {
  const meta = props.sessionMeta
  const segments: Segment[] = [
    {
      text: `${meta.message_count} msgs (${meta.user_message_count} you / ${meta.assistant_message_count} claude)`,
    },
  ]

  if (meta.total_input_tokens > 0 || meta.total_output_tokens > 0) {
    segments.push({
      text: `${formatTokens(meta.total_input_tokens)} in / ${formatTokens(meta.total_output_tokens)} out`,
    })
  }

  if (meta.todo_total_count !== null && meta.todo_total_count > 0) {
    const counts = `${meta.todo_done_count ?? 0}/${meta.todo_total_count} todos`
    if (meta.todo_current_task) {
      segments.push({
        text: `${counts}: ${meta.todo_current_task}`,
        title: meta.todo_current_task,
        shrink: true,
      })
    } else {
      segments.push({ text: counts })
    }
  }

  return segments
})

// ---------------------------------------------------------------------------
// Methods
// ---------------------------------------------------------------------------

function handleResume() {
  emit('resume')
}
</script>

<template>
  <section class="session-overview" aria-label="Session overview">
    <!-- Row 1: title + chips -->
    <div class="session-overview__header">
      <h2 class="session-overview__title" :title="titleTooltip">{{ title }}</h2>
      <div
        v-if="lensLabel || sessionMeta.git_branch"
        class="session-overview__chips"
      >
        <span v-if="lensLabel" class="session-overview__lens">{{ lensLabel }}</span>
        <span v-if="sessionMeta.git_branch" class="session-overview__branch">{{ sessionMeta.git_branch }}</span>
      </div>
    </div>

    <!-- Row 2: identity / freshness -->
    <p class="session-overview__row">
      <template v-for="(segment, index) in identitySegments" :key="index">
        <span v-if="index > 0" class="session-overview__dot" aria-hidden="true">·</span>
        <span
          class="session-overview__segment"
          :class="{ 'session-overview__segment--shrink': segment.shrink }"
          :title="segment.title"
        >{{ segment.text }}</span>
      </template>
    </p>

    <!-- Row 3: progress -->
    <p class="session-overview__row">
      <template v-for="(segment, index) in progressSegments" :key="index">
        <span v-if="index > 0" class="session-overview__dot" aria-hidden="true">·</span>
        <span
          class="session-overview__segment"
          :class="{ 'session-overview__segment--shrink': segment.shrink }"
          :title="segment.title"
        >{{ segment.text }}</span>
      </template>
    </p>

    <!-- Row 4: primary action -->
    <div class="session-overview__actions">
      <button
        type="button"
        class="session-overview__resume"
        title="Resume this session in a new terminal split (claude --resume)"
        @click="handleResume"
      >
        Resume in new split
      </button>
    </div>
  </section>
</template>

<style scoped>
/* ---------- Card ---------- */
.session-overview {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 16px;
  background: var(--surface);
  border-bottom: 1px solid var(--stroke);
}

/* ---------- Row 1: title + chips ---------- */
.session-overview__header {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.session-overview__title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-family: var(--font-heading);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--text-default);
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.session-overview__chips {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

/* Matches the sidebar lens chip visual (content-session__lens). */
.session-overview__lens {
  font-family: var(--font-mono);
  font-size: 9px;
  line-height: 1.5;
  padding: 0 4px;
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}

.session-overview__branch {
  font-family: var(--font-mono);
  font-size: 9px;
  line-height: 1.5;
  padding: 0 4px;
  color: var(--text-secondary);
  border: 1px solid var(--stroke);
}

/* ---------- Rows 2 and 3: dot-separated segments ---------- */
.session-overview__row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  min-width: 0;
  overflow: hidden;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-secondary);
}

.session-overview__segment {
  white-space: nowrap;
  flex-shrink: 0;
}

.session-overview__segment--shrink {
  flex-shrink: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.session-overview__dot {
  flex-shrink: 0;
}

/* ---------- Row 4: primary action ---------- */
.session-overview__actions {
  display: flex;
  justify-content: flex-end;
}

.session-overview__resume {
  padding: 4px 12px;
  font-family: var(--font-body);
  font-size: 11px;
  color: var(--text-inverse);
  background: var(--primary);
  border: none;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: filter var(--transition-fast);
}

.session-overview__resume:hover {
  filter: brightness(1.15);
}

.session-overview__resume:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}

.session-overview__resume:focus:not(:focus-visible) {
  outline: none;
}
</style>
