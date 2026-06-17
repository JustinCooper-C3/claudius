<script setup lang="ts">
import type { ChatMessage } from '@/types/chat'

defineProps<{
  message: ChatMessage
}>()

/** Format token count for display (e.g., 1234 -> "1,234"). */
function formatTokens(n: number): string {
  return n.toLocaleString()
}

/** Format duration from milliseconds. */
function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${ms}ms`
  }
  return `${(ms / 1000).toFixed(1)}s`
}

/** Truncate session ID to first 8 characters. */
function truncateId(id: string): string {
  return id.slice(0, 8)
}
</script>

<template>
  <div class="chat-message-system">
    <template v-for="(block, index) in message.blocks" :key="index">
      <!-- SessionBlock: session info -->
      <div v-if="block.type === 'session'" class="chat-message-system__session">
        <span class="chat-message-system__session-icon">&#9679;</span>
        <span class="chat-message-system__session-text">
          Session started
          <span
            class="chat-message-system__session-id"
            :title="block.sessionId"
          >{{ truncateId(block.sessionId) }}</span>
          <span v-if="block.model" class="chat-message-system__session-model">
            &middot; {{ block.model }}
          </span>
          <span v-if="block.tools.length > 0" class="chat-message-system__session-tools">
            &middot; {{ block.tools.length }} tool{{ block.tools.length === 1 ? '' : 's' }}
          </span>
        </span>
      </div>

      <!-- ErrorBlock: standalone error -->
      <div v-else-if="block.type === 'error'" class="chat-message-system__error">
        <span class="chat-message-system__error-label">
          {{ block.severity === 'stream' ? 'Stream Error' : 'Error' }}
        </span>
        <pre class="chat-message-system__error-text">{{ block.message }}</pre>
      </div>

      <!-- CompletedBlock: summary -->
      <div v-else-if="block.type === 'completed'" class="chat-message-system__completed">
        <span class="chat-message-system__completed-icon">&#10003;</span>
        <span class="chat-message-system__completed-text">
          Completed
          <template v-if="block.usage">
            &middot; {{ formatTokens(block.usage.inputTokens) }} in / {{ formatTokens(block.usage.outputTokens) }} out
          </template>
          <template v-if="block.durationMs != null">
            &middot; {{ formatDuration(block.durationMs) }}
          </template>
        </span>
      </div>
    </template>
  </div>
</template>

<style scoped>
.chat-message-system {
  padding: 0.25rem 0;
}

/* Session block */
.chat-message-system__session {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0;
  font-family: var(--font-chat);
  font-size: 10px;
  color: var(--text-secondary);
}

.chat-message-system__session-icon {
  color: var(--info);
  font-size: 0.5rem;
  line-height: 1;
}

.chat-message-system__session-text {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem;
}

.chat-message-system__session-id {
  font-family: var(--font-mono);
  color: var(--text-muted);
  cursor: help;
}

.chat-message-system__session-model {
  color: var(--info);
}

.chat-message-system__session-tools {
  color: var(--text-muted);
}

/* Error block */
.chat-message-system__error {
  background: rgba(248, 81, 73, 0.08);
  border-left: 3px solid var(--danger);
  border-radius: 6px;
  padding: 0.5rem 0.75rem;
  margin: 0.25rem 0;
}

.chat-message-system__error-label {
  display: block;
  font-family: var(--font-chat);
  font-size: 10px;
  font-weight: 600;
  color: var(--danger);
  margin-bottom: 0.25rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.chat-message-system__error-text {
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

/* Completed block */
.chat-message-system__completed {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0;
  font-family: var(--font-chat);
  font-size: 10px;
  color: var(--text-secondary);
}

.chat-message-system__completed-icon {
  color: var(--domain-teal);
  font-size: 10px;
  line-height: 1;
}

.chat-message-system__completed-text {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem;
}
</style>
