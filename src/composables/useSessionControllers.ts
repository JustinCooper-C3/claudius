import { shallowReactive } from 'vue'

import { createLogger } from '@/utils/logger'
import { SessionController } from './SessionController'

import type { ControllerOptions } from '@/types/session'

const log = createLogger('composables:useSessionControllers')

// ---------------------------------------------------------------------------
// Module-level singleton state
// ---------------------------------------------------------------------------

/** Primary registry: tabId -> SessionController */
const controllers = shallowReactive(new Map<string, SessionController>())

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Find a controller by its sessionId ref value.
 *
 * Iterates over all controllers to find one whose `sessionId.value` matches.
 */
function getControllerBySessionId(sessionId: string): SessionController | undefined {
  for (const controller of controllers.values()) {
    if (controller.sessionId.value === sessionId) {
      return controller
    }
  }
  return undefined
}

// ---------------------------------------------------------------------------
// Public composable
// ---------------------------------------------------------------------------

/**
 * Singleton registry composable managing `Map<tabId, SessionController>`.
 *
 * Uses module-level reactive state so all consumers share the same
 * singleton (same pattern as `useWorkspace`).
 */
export function useSessionControllers() {
  /**
   * Create a new SessionController for a tab and register it in the map.
   */
  function createController(tabId: string, options: ControllerOptions): SessionController {
    const existing = controllers.get(tabId)
    if (existing) {
      log.warn('controller already exists for tab, returning existing', { tabId })
      return existing
    }

    const controller = new SessionController(tabId, options)
    controllers.set(tabId, controller)

    log.info('controller registered', {
      tabId,
      projectId: options.projectId,
      sessionId: options.sessionId ?? null,
    })

    return controller
  }

  /**
   * Get a controller by its tab ID.
   */
  function getController(tabId: string): SessionController | undefined {
    return controllers.get(tabId)
  }

  /**
   * Dispose a single controller and remove it from the registry.
   *
   * Calls `controller.dispose()` and removes it from the map.
   */
  function disposeController(tabId: string): void {
    const controller = controllers.get(tabId)
    if (!controller) {
      log.debug('disposeController no-op, not found', { tabId })
      return
    }

    controller.dispose()
    controllers.delete(tabId)

    log.info('controller disposed', { tabId })
  }

  /**
   * Dispose all controllers and clear the registry.
   *
   * Called on app shutdown.
   */
  function disposeAll(): void {
    const count = controllers.size
    for (const [tabId, controller] of controllers.entries()) {
      controller.dispose()
      log.debug('disposed controller', { tabId })
    }
    controllers.clear()

    log.info('all controllers disposed', { count })
  }

  /**
   * Reset all state for testing purposes.
   *
   * Disposes every controller and clears the registry map.
   */
  function _resetForTesting(): void {
    for (const controller of controllers.values()) {
      controller.dispose()
    }
    controllers.clear()

    log.debug('registry reset for testing')
  }

  return {
    controllers,
    createController,
    getController,
    getControllerBySessionId,
    disposeController,
    disposeAll,
    _resetForTesting,
  }
}
