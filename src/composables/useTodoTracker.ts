import { computed, ref } from 'vue'

import type { TodoItem, TodoState } from '@/types/todo'
import type { TaskFile } from '@/types/todo'
import { createLogger } from '@/utils/logger'

const log = createLogger('composables:useTodoTracker')

/**
 * Core state manager for the todo tracker feature.
 *
 * Canonical (and only) data source: Claude Code's `tasks/<session-id>/`
 * directory, read via the `read_tasks` Tauri command. Each task is an
 * individual JSON file with id, subject, description, status, blocks,
 * and blockedBy. Call `restoreFromFiles` whenever the session changes.
 */
export function useTodoTracker() {
  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  const todoState = ref<TodoState>({ items: new Map(), sessionId: null })

  // ---------------------------------------------------------------------------
  // Derived computations
  // ---------------------------------------------------------------------------

  /** All non-deleted todo items as an array. */
  const itemsArray = computed<TodoItem[]>(() =>
    Array.from(todoState.value.items.values()).filter((item) => item.status !== 'deleted'),
  )

  const doneCount = computed<number>(
    () => itemsArray.value.filter((item) => item.status === 'completed').length,
  )

  const totalCount = computed<number>(() => itemsArray.value.length)

  const currentTask = computed<TodoItem | null>(
    () => itemsArray.value.find((item) => item.status === 'in_progress') ?? null,
  )

  const progressPercent = computed<number>(() =>
    totalCount.value > 0 ? Math.round((doneCount.value / totalCount.value) * 100) : 0,
  )

  const allComplete = computed<boolean>(
    () => totalCount.value > 0 && doneCount.value === totalCount.value,
  )

  const blockers = computed<Array<{ item: TodoItem; blockedByIds: string[] }>>(() =>
    itemsArray.value
      .filter((item) => item.blockedBy && item.blockedBy.length > 0)
      .map((item) => ({ item, blockedByIds: item.blockedBy! })),
  )

  // ---------------------------------------------------------------------------
  // Restore from task files
  // ---------------------------------------------------------------------------

  /**
   * Restore todo state from Claude Code's tasks/ directory.
   * This is the canonical source of truth — individual JSON files per task,
   * with proper IDs, statuses, subjects, and blockers.
   */
  async function restoreFromFiles(sessionId: string, configDir: string): Promise<boolean> {
    todoState.value.items = new Map()
    todoState.value.sessionId = sessionId

    try {
      const { invokeReadTasks } = await import('@/ipc/browser')
      const files: TaskFile[] = await invokeReadTasks(sessionId, configDir)

      if (files.length === 0) {
        log.debug('no task files found', { sessionId })
        return false
      }

      for (const file of files) {
        const item: TodoItem = {
          id: file.id,
          subject: file.subject,
          description: file.description,
          status: ['pending', 'in_progress', 'completed', 'deleted'].includes(file.status)
            ? (file.status as TodoItem['status'])
            : 'pending',
          blockedBy: file.blockedBy.length > 0 ? file.blockedBy : undefined,
          blocks: file.blocks.length > 0 ? file.blocks : undefined,
        }
        todoState.value.items.set(item.id, item)
      }

      log.info('restored todo state from files', {
        sessionId,
        totalCount: todoState.value.items.size,
      })
      return true
    } catch (err) {
      log.warn('task file restore failed', {
        sessionId,
        error: err instanceof Error ? err.message : String(err),
      })
      return false
    }
  }

  // ---------------------------------------------------------------------------
  // Reset
  // ---------------------------------------------------------------------------

  function reset(): void {
    todoState.value.items = new Map()
    todoState.value.sessionId = null
    log.debug('todo state reset')
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  return {
    todoState,
    itemsArray,
    doneCount,
    totalCount,
    currentTask,
    progressPercent,
    allComplete,
    blockers,
    restoreFromFiles,
    reset,
  }
}
