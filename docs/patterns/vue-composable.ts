// Pattern: Vue Composable (use{Name})
// Location: src/composables/use{Name}.ts (shared), or co-locate with feature
// Replace "Session" with your domain concept.

import { ref, computed, onUnmounted, watch, toRef } from 'vue'
import type { Ref } from 'vue'

import { invokeGetSession, invokeStartSession } from '@/ipc/session'
import { onSessionUpdated } from '@/ipc/events'
import { createLogger } from '@/utils/logger'

import type { Session, SessionState } from '@/types'

const log = createLogger('composables:useSession')

// Rules:
// - ALWAYS prefix with `use` (e.g., useSession, useWorkflow, useTheme)
// - ALWAYS return a named object -- never a tuple or array
// - Use onUnmounted for cleanup (cancel subscriptions, clear timers)
// - NEVER use `any` -- use `unknown` and narrow, or define a proper type
// - Call IPC wrappers from src/ipc/ -- never call invoke() directly

/**
 * Composable for managing a single session's lifecycle.
 *
 * Provides reactive session state, loading/error tracking, and
 * operations (load, start, refresh). Automatically subscribes to
 * backend session update events and cleans up on unmount.
 *
 * @param sessionId - The session ID to manage (reactive or static string)
 * @returns Reactive session state and operations (always a named object)
 */
export function useSession(sessionId: string | Ref<string>) {
  // Normalize to a ref so the composable works with both static strings and reactive refs
  const idRef = typeof sessionId === 'string' ? ref(sessionId) : toRef(sessionId)

  // Reactive State
  const session = ref<Session | null>(null)
  const isLoading = ref(false)
  const error = ref<Error | null>(null)

  // Computed
  const isActive = computed(() => session.value?.state === 'Active')
  const displayName = computed(() => session.value?.name ?? 'Untitled')

  // Operations

  /** Load the session from the backend via IPC wrapper. */
  async function load() {
    isLoading.value = true
    error.value = null
    try {
      session.value = await invokeGetSession(idRef.value)
      log.info('session loaded', { sessionId: idRef.value })
    } catch (e: unknown) {
      error.value = e instanceof Error ? e : new Error(String(e))
      log.warn('session load failed', {
        sessionId: idRef.value,
        error: error.value.message,
      })
    } finally {
      isLoading.value = false
    }
  }

  /** Start a new session with the given name. */
  async function start(name: string) {
    isLoading.value = true
    error.value = null
    try {
      session.value = await invokeStartSession(name)
      log.info('session started', { sessionId: session.value.id })
    } catch (e: unknown) {
      error.value = e instanceof Error ? e : new Error(String(e))
      log.warn('session start failed', { error: error.value.message })
    } finally {
      isLoading.value = false
    }
  }

  /** Refresh the current session data from the backend. */
  async function refresh() {
    if (idRef.value) {
      await load()
    }
  }

  // Event subscription & cleanup
  let unlistenSession: (() => void) | null = null

  onSessionUpdated((updatedSession: Session) => {
    if (updatedSession.id === idRef.value) {
      session.value = updatedSession
      log.debug('session updated via event', { sessionId: updatedSession.id })
    }
  }).then((unlisten) => {
    unlistenSession = unlisten
  })

  // Reload when the ID prop changes
  watch(idRef, async (newId) => {
    if (newId) {
      await load()
    }
  })

  // ALWAYS clean up subscriptions and timers on unmount
  onUnmounted(() => {
    if (unlistenSession) {
      unlistenSession()
      unlistenSession = null
    }
    log.debug('useSession cleanup', { sessionId: idRef.value })
  })

  return {
    // State
    session,
    isLoading,
    error,

    // Computed
    isActive,
    displayName,

    // Operations
    load,
    start,
    refresh,
  }
}
