<script setup lang="ts">
import { ref, watch, nextTick, computed, onErrorCaptured } from 'vue'

import type { SessionController } from '@/composables/SessionController'
import { useWorkspace } from '@/composables/useWorkspace'
import { useTodoTracker } from '@/composables/useTodoTracker'
import { usePrependScroll } from '@/composables/usePrependScroll'
import { resolveLensLabel } from '@/composables/useContentPanel'

import { useBrowserStore } from '@/stores/useBrowserStore'

import type ChatThread from '@/components/ChatThread.vue'
import SessionBar from '@/components/SessionBar.vue'
import SessionOverviewCard from '@/components/SessionOverviewCard.vue'

import { createLogger } from '@/utils/logger'

import type { SessionMeta } from '@/types/browser'

const log = createLogger('components:SessionView')

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

const props = defineProps<{
  controller: SessionController
  /** Active context ID, needed to check if this controller's tab is the active tab. */
  contextId: string
}>()

// ---------------------------------------------------------------------------
// Emits
// ---------------------------------------------------------------------------

const emit = defineEmits<{
  /** Relays SessionBar's "Open in terminal" action with the session meta (T-014). */
  'open-in-terminal': [sessionMeta: SessionMeta]
}>()

// ---------------------------------------------------------------------------
// Template refs
// ---------------------------------------------------------------------------

const chatThreadRef = ref<InstanceType<typeof ChatThread> | null>(null)

// ---------------------------------------------------------------------------
// Workspace — used for tab activation detection
// ---------------------------------------------------------------------------

const workspace = useWorkspace()

// ---------------------------------------------------------------------------
// Todo tracker — per-controller instance, restored from task files
// ---------------------------------------------------------------------------

const todoTracker = useTodoTracker()

// Restore todo state from task files when the controller has a session ID.
// Task files are the canonical (and only) feed for the tracker.
watch(
  () => props.controller.sessionId.value,
  async (sessionId) => {
    todoTracker.reset()
    if (sessionId) {
      await todoTracker.restoreFromFiles(sessionId, props.controller.configDir)
    }
  },
  { immediate: true },
)

// ---------------------------------------------------------------------------
// Scroll preservation for older message loading
// ---------------------------------------------------------------------------

/** Reactive ref to the ChatThread scroll container, obtained after mount. */
const scrollContainerRef = ref<HTMLElement | null>(null)
const { beforePrepend, afterPrepend } = usePrependScroll(scrollContainerRef)

// Keep scrollContainerRef in sync with the ChatThread's inner scroll element.
// ChatThread exposes getScrollContainer() — we grab it after mount and after
// the ChatThread conditionally renders (v-if on messages length).
watch(
  () => chatThreadRef.value,
  () => {
    scrollContainerRef.value =
      typeof chatThreadRef.value?.getScrollContainer === 'function'
        ? chatThreadRef.value.getScrollContainer()
        : null
  },
)

/**
 * Handle the load-older event from ChatThread.
 *
 * Coordinates scroll preservation: capture scroll state before the
 * controller mutates messages, then compensate after the DOM settles.
 */
async function handleLoadOlder(): Promise<void> {
  beforePrepend()
  await props.controller.loadOlderMessages()
  await afterPrepend()
}

// ---------------------------------------------------------------------------
// Scroll position save/restore on tab activation/deactivation
// ---------------------------------------------------------------------------

/** Whether this controller's tab is the currently active tab. */
const isActive = computed(() => {
  const activeTab = workspace.getActiveTab(props.contextId)
  return activeTab?.tabId === props.controller.tabId
})

watch(isActive, async (active, wasActive) => {
  if (!active && wasActive) {
    // Deactivating — save scroll position
    const pos = chatThreadRef.value?.getScrollPosition()
    if (pos !== undefined) {
      props.controller.scrollPosition.value = pos
    }
  } else if (active && !wasActive) {
    // Activating — restore scroll position
    await nextTick()
    chatThreadRef.value?.setScrollPosition(props.controller.scrollPosition.value)
  }
})

// ---------------------------------------------------------------------------
// Open in terminal (T-014): relay the SessionBar action with the session meta
// ---------------------------------------------------------------------------

/** The previewed session's metadata, resolved from this controller's tab. */
const sessionMeta = computed<SessionMeta | null>(() => {
  const tabs = workspace.getTabsForContext(props.contextId)
  return tabs.find((t) => t.tabId === props.controller.tabId)?.sessionMeta ?? null
})

function handleOpenInTerminal(): void {
  const meta = sessionMeta.value
  if (meta === null) return
  log.info('open session in terminal', {
    surface: 'preview:session-bar',
    sessionId: meta.id,
    projectId: meta.project_id,
    configDir: meta.config_dir,
  })
  emit('open-in-terminal', meta)
}

// ---------------------------------------------------------------------------
// Session overview card: prop resolution, resume relay, render-failure guard
// ---------------------------------------------------------------------------

const browserStore = useBrowserStore()

/** The previewed session's project record; null when not in the registry. */
const project = computed(() => {
  const meta = sessionMeta.value
  if (meta === null) return null
  return browserStore.projects.find((p) => p.id === meta.project_id) ?? null
})

/** Project display name; raw project_id when unregistered (R-001.3). */
const projectName = computed(
  () => project.value?.display_name ?? sessionMeta.value?.project_id ?? '',
)

/** OS-native display path; raw project_id when unregistered (R-001.3). */
const projectPath = computed(
  () => project.value?.display_path ?? sessionMeta.value?.project_id ?? '',
)

/** Lens chip label via the sidebar's exact semantics; null hides the chip. */
const lensLabel = computed(() => {
  const meta = sessionMeta.value
  const record = project.value
  return meta !== null && record !== null ? resolveLensLabel(meta, record) : null
})

/** Relay the card's resume action through the existing open-in-terminal chain. */
function handleCardResume(): void {
  const meta = sessionMeta.value
  if (meta === null) return
  log.info('resume session in terminal', {
    surface: 'preview:overview-card',
    sessionId: meta.id,
    projectId: meta.project_id,
    configDir: meta.config_dir,
  })
  emit('open-in-terminal', meta)
}

/** Whether the overview card threw during render; degrades to no-card layout (R-004.5). */
const overviewCardFailed = ref(false)

onErrorCaptured((err, instance) => {
  // Scoped to the SessionOverviewCard component identity; other children's
  // errors propagate as before.
  if (instance?.$.type !== SessionOverviewCard) return
  overviewCardFailed.value = true
  log.warn('session overview card render failed, degrading to no-card layout', {
    sessionId: sessionMeta.value?.id ?? null,
    error: err instanceof Error ? err.message : String(err),
  })
  return false
})

// ---------------------------------------------------------------------------
// Accessibility: aria-label derived from session metadata
// ---------------------------------------------------------------------------

const ariaLabel = computed(() => {
  const sessionId = props.controller.sessionId.value
  return sessionId ? `Session: ${sessionId}` : 'New session'
})
</script>

<template>
  <div
    class="session-view"
    role="region"
    :aria-label="ariaLabel"
  >
    <!-- Session overview header card (static, non-scrolling) -->
    <SessionOverviewCard
      v-if="sessionMeta && !overviewCardFailed"
      :session-meta="sessionMeta"
      :project-name="projectName"
      :project-path="projectPath"
      :lens-label="lensLabel"
      @resume="handleCardResume"
    />

    <!-- Chat thread: read-only historical preview -->
    <div class="session-view__content">
      <ChatThread
        v-if="controller.messages.value.length > 0"
        ref="chatThreadRef"
        :messages="controller.messages.value"
        :has-more-messages="controller.hasMoreMessages.value"
        :is-loading-older="controller.isLoadingOlder.value"
        :load-older-error="controller.loadOlderError.value"
        @load-older="handleLoadOlder"
      />
    </div>

    <!-- Session status bar with todo tracking -->
    <SessionBar
      :messages="controller.messages.value"
      :todo-items="todoTracker.itemsArray.value"
      :todo-done-count="todoTracker.doneCount.value"
      :todo-total-count="todoTracker.totalCount.value"
      :todo-progress-percent="todoTracker.progressPercent.value"
      :todo-current-task-name="todoTracker.currentTask.value?.subject ?? null"
      :todo-all-complete="todoTracker.allComplete.value"
      :can-open-in-terminal="sessionMeta !== null"
      @open-in-terminal="handleOpenInTerminal"
    />
  </div>
</template>

<style scoped>
.session-view {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.session-view__content {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
</style>
