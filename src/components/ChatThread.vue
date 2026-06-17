<script setup lang="ts">
import { nextTick, ref, onMounted, onBeforeUnmount, watch } from 'vue'
import type { ChatMessage } from '@/types/chat'
import { useAutoScroll } from '@/composables/useAutoScroll'
import ChatMessageUser from '@/components/ChatMessageUser.vue'
import ChatMessageAssistant from '@/components/ChatMessageAssistant.vue'
import ChatMessageSystem from '@/components/ChatMessageSystem.vue'

const props = defineProps<{
  messages: ChatMessage[]
  hasMoreMessages?: boolean
  isLoadingOlder?: boolean
  loadOlderError?: string | null
}>()

const emit = defineEmits<{
  'load-older': []
}>()

const scrollContainer = ref<HTMLElement | null>(null)
const sentinelRef = ref<HTMLElement | null>(null)
const { isAtBottom, scrollToBottom } = useAutoScroll(scrollContainer)

// No message-count watcher needed — column-reverse natively keeps
// scroll at the bottom when new content is appended.

// ---------------------------------------------------------------------------
// IntersectionObserver — fires when sentinel enters the viewport
// ---------------------------------------------------------------------------

let observer: IntersectionObserver | null = null

function setupObserver(): void {
  cleanupObserver()
  const sentinel = sentinelRef.value
  const root = scrollContainer.value
  if (!sentinel || !root) return

  // In column-reverse, the sentinel is AFTER the messages in DOM order,
  // which places it at the visual TOP. The bottom rootMargin in CSS terms
  // maps to the visual top in column-reverse, giving 100px of pre-trigger.
  observer = new IntersectionObserver(
    (entries) => {
      // Guard: don't fire while a load is in progress. Without this,
      // the observer re-triggers during the async IPC gap, causing
      // multiple handleLoadOlder() calls that corrupt scroll state.
      if (props.isLoadingOlder) return

      for (const entry of entries) {
        if (entry.isIntersecting) {
          emit('load-older')
        }
      }
    },
    {
      root,
      rootMargin: '0px 0px 100px 0px',
    },
  )
  observer.observe(sentinel)
}

function cleanupObserver(): void {
  if (observer) {
    observer.disconnect()
    observer = null
  }
}

onMounted(() => {
  setupObserver()
})

onBeforeUnmount(() => {
  cleanupObserver()
})

// Disconnect observer while loading to prevent re-triggers during
// the async gap between beforePrepend() and afterPrepend(). Reconnect
// with rAF after DOM has stabilized from the prepend mutation.
watch(
  () => props.isLoadingOlder,
  (loading) => {
    if (loading) {
      cleanupObserver()
    } else {
      // Reconnect after one paint frame — ensures DOM is stable
      // and scroll compensation has been applied before the observer
      // can evaluate sentinel visibility again.
      requestAnimationFrame(() => {
        nextTick(() => setupObserver())
      })
    }
  },
)

// Re-create observer when sentinel appears/disappears (v-if toggle)
watch(
  () => props.hasMoreMessages,
  async () => {
    await nextTick()
    setupObserver()
  },
)

// ---------------------------------------------------------------------------
// Scroll position save/restore API (exposed to parent)
// ---------------------------------------------------------------------------

function getScrollPosition(): number {
  return scrollContainer.value?.scrollTop ?? 0
}

async function setScrollPosition(pos: number): Promise<void> {
  await nextTick()
  const el = scrollContainer.value
  if (!el) return
  el.scrollTop = pos === Infinity ? el.scrollHeight : pos
}

function getScrollContainer(): HTMLElement | null {
  return scrollContainer.value
}

defineExpose({ scrollToBottom, getScrollPosition, setScrollPosition, getScrollContainer })
</script>

<template>
  <div ref="scrollContainer" class="chat-thread">
    <div class="chat-thread__content">
      <template v-for="msg in messages" :key="msg.id">
        <ChatMessageUser v-if="msg.role === 'user'" :message="msg" />
        <ChatMessageAssistant v-else-if="msg.role === 'assistant'" :message="msg" />
        <ChatMessageSystem v-else-if="msg.role === 'system'" :message="msg" />
      </template>

      <!-- Sentinel + loading: placed AFTER messages in DOM order = visual TOP in column-reverse -->
      <div v-if="hasMoreMessages" class="chat-thread__older-section">
        <!-- Loading indicator: zero-height to avoid inflating scrollHeight
             during the beforePrepend/afterPrepend bracket. Skeletons were
             removed because their DOM insertion/removal created a two-phase
             mutation that broke scroll delta compensation. -->
        <div
          v-if="isLoadingOlder"
          class="chat-thread__loading-indicator"
          role="status"
        >
          <span class="chat-thread__sr-only">Loading older messages</span>
        </div>

        <!-- Error state with retry -->
        <div
          v-else-if="loadOlderError"
          class="chat-thread__load-error"
          role="alert"
        >
          <span class="chat-thread__load-error-text">Failed to load older messages</span>
          <button
            class="chat-thread__retry-btn"
            type="button"
            @click="emit('load-older')"
          >
            Retry
          </button>
        </div>

        <!-- Invisible sentinel — observed by IntersectionObserver -->
        <div
          ref="sentinelRef"
          class="chat-thread__sentinel"
          aria-hidden="true"
        />
      </div>
    </div>

    <button
      v-show="!isAtBottom"
      class="chat-thread__scroll-btn"
      title="Scroll to bottom"
      @click="scrollToBottom"
    >
      &#8595;
    </button>
  </div>
</template>

<style scoped>
.chat-thread {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column-reverse;
  overflow-y: auto;
  overflow-x: hidden;
  overflow-anchor: auto;
}

.chat-thread__content {
  max-width: var(--content-max-width, 900px);
  margin: 0 auto;
  padding: 1rem 1.5rem;
}

/* Sentinel — invisible trigger element */
.chat-thread__sentinel {
  width: 100%;
  height: 1px;
}

/* Older messages section (sentinel + skeletons wrapper) */
.chat-thread__older-section {
  padding-top: 0.5rem;
}

/* Loading indicator — zero-height to avoid scroll delta corruption */
.chat-thread__loading-indicator {
  height: 0;
  overflow: hidden;
}

/* Error state */
.chat-thread__load-error {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 0;
}

.chat-thread__load-error-text {
  color: var(--danger, #f85149);
  font-size: 0.8125rem;
}

.chat-thread__retry-btn {
  padding: 0.25rem 0.75rem;
  border: 1px solid var(--stroke, #444);
  border-radius: 0;
  background: var(--surface, #1e1e2e);
  color: var(--text-default, #cdd6f4);
  font-size: 0.75rem;
  cursor: pointer;
  transition: background var(--transition-fast, 0.15s), border-color var(--transition-fast, 0.15s);
  flex-shrink: 0;
}

.chat-thread__retry-btn:hover {
  background: var(--surface-hover, #2a2a3e);
  border-color: var(--info, #89b4fa);
}

/* Screen-reader only */
.chat-thread__sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

/* Scroll to bottom button */
.chat-thread__scroll-btn {
  position: absolute;
  bottom: 1rem;
  right: 1.5rem;
  width: 36px;
  height: 36px;
  border: 1px solid var(--stroke);
  border-radius: 50%;
  background: var(--surface);
  color: var(--text-default);
  font-size: 1.125rem;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background var(--transition-fast), border-color var(--transition-fast);
  z-index: 10;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
}

.chat-thread__scroll-btn:hover {
  background: var(--surface-hover);
  border-color: var(--info);
}
</style>
