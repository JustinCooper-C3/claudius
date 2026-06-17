<script setup lang="ts">
import { computed } from 'vue'
import MessageImageGallery from '@/components/MessageImageGallery.vue'
import type { ChatMessage } from '@/types/chat'

const props = defineProps<{
  message: ChatMessage
}>()

/** Extract the first TextBlock's content, or fallback to empty string. */
function getUserText(): string {
  const textBlock = props.message.blocks.find((b) => b.type === 'text')
  if (textBlock && textBlock.type === 'text') {
    return textBlock.content
  }
  return ''
}

/**
 * Attachments parsed upstream (either from `[Image: ...]` JSONL token
 * extraction for historical messages, or from the first-send path that
 * carries ImageRef[] alongside the text). Text body has already been
 * token-stripped upstream (T-008) so no additional scrubbing here.
 */
const attachments = computed(() => props.message.attachments ?? [])
const hasAttachments = computed(() => attachments.value.length > 0)
const userText = computed(() => getUserText())
</script>

<template>
  <div class="chat-message-user">
    <div class="chat-message-user__bubble">
      <MessageImageGallery
        v-if="hasAttachments"
        :attachments="attachments"
        class="chat-message-user__gallery"
      />
      <pre v-if="userText" class="chat-message-user__text">{{ userText }}</pre>
    </div>
  </div>
</template>

<style scoped>
.chat-message-user {
  display: flex;
  justify-content: flex-start;
  padding: 0.5rem 0;
}

.chat-message-user__bubble {
  background: var(--user-bubble);
  border-left: 3px solid var(--info);
  border-radius: 0;
  padding: 0.75rem 1rem;
  max-width: 100%;
  min-width: 0;
}

.chat-message-user__gallery {
  margin-bottom: 0.5rem;
}

.chat-message-user__gallery + .chat-message-user__text {
  margin-top: 0;
}

.chat-message-user__text {
  margin: 0;
  padding: 0;
  font-family: var(--font-chat);
  font-size: 14px;
  line-height: 1.6;
  color: var(--text-default);
  white-space: pre-wrap;
  word-wrap: break-word;
  background: none;
  border: none;
}
</style>
