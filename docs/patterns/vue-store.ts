// Pattern: Pinia Store (Setup Syntax)
// Location: src/stores/use{Domain}Store.ts
// Replace "Session" with your domain concept.

import { ref, computed } from 'vue'

import { defineStore } from 'pinia'

// Stores call IPC wrappers from src/ipc/ -- never import invoke() directly.
import {
  invokeListSessions,
  invokeGetSession,
  invokeStartSession,
  invokeDeleteSession,
} from '@/ipc/session'
import { createLogger } from '@/utils/logger'

import type { Session } from '@/types'

// Logger module name formula: <directory>:<fileName>
const log = createLogger('stores:useSessionStore')

// Rules:
// - ALWAYS use setup syntax: defineStore('name', () => { ... })
// - Naming: use{Domain}Store (e.g., useSessionStore, useWorkflowStore)
// - Stores call IPC wrappers -- NEVER call invoke() directly
// - Business logic belongs in composables, not stores
// - One store per domain concept

export const useSessionStore = defineStore('session', () => {
  // State

  /** Map of session ID -> Session. Primary data store. */
  const sessions = ref<Map<string, Session>>(new Map())

  /** Currently active session ID, or null if none selected. */
  const activeSessionId = ref<string | null>(null)

  /** Whether a bulk load operation is in progress. */
  const isLoading = ref(false)

  /** Last error from a store action, or null. */
  const error = ref<Error | null>(null)

  // Getters (computed)

  /** The currently active session, or null. */
  const activeSession = computed<Session | null>(() =>
    activeSessionId.value
      ? sessions.value.get(activeSessionId.value) ?? null
      : null
  )

  /** Total number of sessions loaded. */
  const sessionCount = computed(() => sessions.value.size)

  /** All sessions as a sorted array (most recently updated first). */
  const sortedSessions = computed(() =>
    Array.from(sessions.value.values()).sort(
      (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    )
  )

  // Actions -- mutate state via IPC wrappers, no business logic

  /** Load all sessions from the backend. */
  async function loadSessions() {
    isLoading.value = true
    error.value = null
    try {
      const list = await invokeListSessions()
      sessions.value = new Map(list.map(s => [s.id, s]))
      log.info('sessions loaded', { count: list.length })
    } catch (e: unknown) {
      error.value = e instanceof Error ? e : new Error(String(e))
      log.warn('failed to load sessions', { error: error.value.message })
    } finally {
      isLoading.value = false
    }
  }

  /** Create a new session and add it to the store. */
  async function createSession(name: string) {
    error.value = null
    try {
      const session = await invokeStartSession(name)
      sessions.value.set(session.id, session)
      activeSessionId.value = session.id
      log.info('session created', { sessionId: session.id, name })
    } catch (e: unknown) {
      error.value = e instanceof Error ? e : new Error(String(e))
      log.warn('failed to create session', { error: error.value.message })
    }
  }

  /** Delete a session and remove it from the store. */
  async function deleteSession(id: string) {
    error.value = null
    try {
      await invokeDeleteSession(id)
      sessions.value.delete(id)
      if (activeSessionId.value === id) {
        activeSessionId.value = null
      }
      log.info('session deleted', { sessionId: id })
    } catch (e: unknown) {
      error.value = e instanceof Error ? e : new Error(String(e))
      log.warn('failed to delete session', { error: error.value.message })
    }
  }

  /** Set the active session. Does not fetch -- assumes it is already loaded. */
  function setActive(id: string | null) {
    activeSessionId.value = id
  }

  /**
   * Update a session in the local store (e.g., from a backend push event).
   * This does NOT call the backend -- it only updates local state.
   */
  function updateLocal(session: Session) {
    sessions.value.set(session.id, session)
  }

  return {
    // State
    sessions,
    activeSessionId,
    isLoading,
    error,

    // Getters
    activeSession,
    sessionCount,
    sortedSessions,

    // Actions
    loadSessions,
    createSession,
    deleteSession,
    setActive,
    updateLocal,
  }
})
