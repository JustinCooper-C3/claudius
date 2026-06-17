<script setup lang="ts">
import type { LoadingActivity } from '@/ipc'

defineProps<{
  currentActivity: LoadingActivity | null
}>()
</script>

<template>
  <div class="loading-screen">
    <div class="loading-screen__content">
      <h1 class="loading-screen__wordmark">claudius</h1>

      <div class="loading-screen__ticker">
        <span class="loading-screen__dot" />
        <Transition name="crossfade" mode="out-in">
          <span
            v-if="currentActivity"
            :key="currentActivity.id"
            class="loading-screen__label"
          >
            {{ currentActivity.label }}
            <span v-if="currentActivity.detail" class="loading-screen__detail">
              {{ currentActivity.detail }}
            </span>
          </span>
          <span v-else class="loading-screen__label">
            Starting up...
          </span>
        </Transition>
      </div>
    </div>
  </div>
</template>

<style scoped>
.loading-screen {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background-color: var(--base);
  display: flex;
  align-items: center;
  justify-content: center;
}

.loading-screen__content {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.5rem;
}

.loading-screen__wordmark {
  font-family: 'Silkscreen', var(--font-body), monospace;
  font-size: 1.5rem;
  font-weight: 400;
  color: var(--text-default);
  letter-spacing: 0.05em;
}

.loading-screen__ticker {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 1.5rem;
}

.loading-screen__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: var(--accent);
  animation: pulse 1.5s ease-in-out infinite;
  flex-shrink: 0;
}

.loading-screen__label {
  font-family: 'Silkscreen', var(--font-body), monospace;
  font-size: 12px;
  color: var(--text-muted);
}

.loading-screen__detail {
  color: var(--text-muted);
  margin-left: 0.25rem;
}

/* Crossfade transition for ticker text */
.crossfade-enter-active,
.crossfade-leave-active {
  transition: opacity 150ms ease;
}

.crossfade-enter-from,
.crossfade-leave-to {
  opacity: 0;
}

/* Pulsing dot animation */
@keyframes pulse {
  0%, 100% {
    opacity: 0.3;
    transform: scale(0.8);
  }
  50% {
    opacity: 1;
    transform: scale(1);
  }
}
</style>
