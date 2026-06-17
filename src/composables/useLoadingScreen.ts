import { ref, computed, onMounted, onUnmounted } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import type { UnlistenFn } from '@tauri-apps/api/event'

import { invokeGetStartupStatus, onStartupActivityUpdate, onStartupComplete } from '@/ipc'
import type { LoadingActivity } from '@/ipc'
import { createLogger } from '@/utils/logger'

const logger = createLogger('useLoadingScreen')

/** Safety timeout (ms) — force-dismiss loading screen if startup hangs. */
const LOADING_TIMEOUT_MS = 30_000

export interface UseLoadingScreenReturn {
  /** True until startup completes (or timeout). */
  isLoading: Ref<boolean>
  /** The most recently started running activity, or null. */
  currentActivity: ComputedRef<LoadingActivity | null>
  /** All registered activities. */
  activities: Ref<LoadingActivity[]>
}

/**
 * Composable that tracks startup loading activities via Tauri events.
 *
 * On mount, queries the current startup state (handles race condition where
 * events were emitted before the webview was ready), then listens for live
 * updates. Automatically dismisses after all activities complete or after
 * a safety timeout.
 */
export function useLoadingScreen(): UseLoadingScreenReturn {
  const activities = ref<LoadingActivity[]>([])
  const isLoading = ref(true)

  const currentActivity = computed<LoadingActivity | null>(() => {
    // Find the most recently started running activity
    const running = activities.value.filter((a) => a.status === 'running')
    return running.length > 0 ? running[running.length - 1] : null
  })

  // Unlisten functions for cleanup
  let unlistenActivity: UnlistenFn | null = null
  let unlistenComplete: UnlistenFn | null = null
  let timeoutId: ReturnType<typeof setTimeout> | null = null

  /** Upsert an activity in the array by id. */
  function upsertActivity(activity: LoadingActivity) {
    const idx = activities.value.findIndex((a) => a.id === activity.id)
    if (idx >= 0) {
      activities.value[idx] = activity
    } else {
      activities.value.push(activity)
    }
  }

  /** Check if all activities are done (completed or failed). */
  function checkAllDone(): boolean {
    return (
      activities.value.length > 0 &&
      activities.value.every((a) => a.status === 'completed' || a.status === 'failed')
    )
  }

  /** Dismiss the loading screen immediately. */
  function dismiss() {
    if (!isLoading.value) return
    isLoading.value = false
  }

  onMounted(async () => {
    // 1. Query initial state (handles race with events emitted before mount)
    try {
      logger.info('querying startup status', { elapsed_ms: Math.round(performance.now()) })
      const initial = await invokeGetStartupStatus()
      logger.info('got startup status', {
        activities: initial.length,
        elapsed_ms: Math.round(performance.now()),
      })
      activities.value = initial

      // If everything already completed, dismiss immediately
      if (checkAllDone()) {
        dismiss()
        return
      }
    } catch (e) {
      logger.warn('failed to query startup status, dismissing', { error: String(e) })
      isLoading.value = false
      return
    }

    // 2. Listen for activity updates
    unlistenActivity = await onStartupActivityUpdate((activity) => {
      upsertActivity(activity)
    })

    // 3. Listen for startup complete
    unlistenComplete = await onStartupComplete((_summary) => {
      dismiss()
    })

    // 4. Safety timeout — force-dismiss if startup hangs
    timeoutId = setTimeout(() => {
      if (isLoading.value) {
        logger.warn('startup timeout reached, force-dismissing loading screen')
        isLoading.value = false
      }
    }, LOADING_TIMEOUT_MS)
  })

  onUnmounted(() => {
    if (unlistenActivity) unlistenActivity()
    if (unlistenComplete) unlistenComplete()
    if (timeoutId) clearTimeout(timeoutId)
  })

  return {
    isLoading,
    currentActivity,
    activities,
  }
}
