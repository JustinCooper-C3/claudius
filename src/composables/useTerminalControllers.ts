import { shallowReactive } from 'vue'

import { onPtyExit } from '@/ipc/pty'
import { useTerminalStore } from '@/stores/useTerminalStore'
import { createLogger } from '@/utils/logger'
import { TerminalPaneController } from './TerminalPaneController'

import type { UnlistenFn } from '@tauri-apps/api/event'
import type { ExitInfo } from '@/types/generated'

const log = createLogger('terminal:controllers')

// ---------------------------------------------------------------------------
// Module-level singleton state
// ---------------------------------------------------------------------------

/** Primary registry: leafId -> TerminalPaneController */
const controllers = shallowReactive(new Map<string, TerminalPaneController>())

/** Single `claudius:pty:exit` subscription (Key Decision 9). */
let exitListener: Promise<UnlistenFn> | null = null

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function getControllerByPaneId(paneId: string): TerminalPaneController | undefined {
  for (const controller of controllers.values()) {
    if (controller.paneId === paneId) return controller
  }
  return undefined
}

/**
 * Routes a pane self-exit to the matching controller and the store.
 * Unmatched pane ids are logged at warn and dropped (Key Decision 9);
 * `pty_kill` paths never produce this event, by contract.
 */
function handleExitEvent(info: ExitInfo): void {
  const controller = getControllerByPaneId(info.pane_id)
  if (controller === undefined) {
    log.warn('exit event for unknown pane, dropped', {
      paneId: info.pane_id,
      exitCode: info.exit_code,
    })
    return
  }
  log.info('exit event routed', {
    leafId: controller.leafId,
    paneId: info.pane_id,
    exitCode: info.exit_code,
  })
  useTerminalStore().markExited(info.pane_id, info.exit_code)
  controller.handleExit(info.exit_code)
}

// ---------------------------------------------------------------------------
// Public composable
// ---------------------------------------------------------------------------

/**
 * Singleton registry composable managing `Map<leafId, TerminalPaneController>`
 * (the `useSessionControllers` pattern). Also owns the single `onPtyExit`
 * subscription that routes exit notifications to controllers and the store.
 */
export function useTerminalControllers() {
  /** Creates and registers a controller for a leaf (idempotent). */
  function createController(leafId: string): TerminalPaneController {
    const existing = controllers.get(leafId)
    if (existing !== undefined) {
      log.warn('controller already exists for leaf, returning existing', { leafId })
      return existing
    }

    const controller = new TerminalPaneController(leafId)
    controllers.set(leafId, controller)
    log.info('controller registered', { leafId })
    return controller
  }

  /** Gets a controller by its leaf id. */
  function getController(leafId: string): TerminalPaneController | undefined {
    return controllers.get(leafId)
  }

  /**
   * Disposes a single controller and removes it from the registry.
   * `kill` (default true) also tears down the backend PTY; the controller
   * ignores `PTY_PANE_NOT_FOUND` for already-dead panes (R-007.3).
   */
  function disposeController(leafId: string, opts?: { kill?: boolean }): void {
    const controller = controllers.get(leafId)
    if (controller === undefined) {
      log.debug('disposeController no-op, not found', { leafId })
      return
    }

    void controller.dispose({ kill: opts?.kill ?? true })
    controllers.delete(leafId)
    log.info('controller disposed', { leafId })
  }

  /** Disposes all controllers and clears the registry (app shutdown). */
  function disposeAll(): void {
    const count = controllers.size
    for (const [leafId, controller] of controllers.entries()) {
      void controller.dispose({ kill: true })
      log.debug('disposed controller', { leafId })
    }
    controllers.clear()
    log.info('all controllers disposed', { count })
  }

  /**
   * Starts the single exit-event subscription (idempotent). Called once by
   * `TerminalGrid` on mount.
   */
  async function startExitListener(): Promise<void> {
    if (exitListener !== null) return
    exitListener = onPtyExit(handleExitEvent)
    try {
      await exitListener
      log.debug('exit listener started')
    } catch (error: unknown) {
      exitListener = null
      log.warn('exit listener failed to start', { error: String(error) })
    }
  }

  /** Stops the exit-event subscription. */
  function stopExitListener(): void {
    const pending = exitListener
    exitListener = null
    if (pending !== null) {
      void pending.then((unlisten) => unlisten()).catch(() => {})
      log.debug('exit listener stopped')
    }
  }

  /** Resets all state for testing: no PTY kills, no IPC traffic. */
  function _resetForTesting(): void {
    for (const controller of controllers.values()) {
      void controller.dispose({ kill: false })
    }
    controllers.clear()
    stopExitListener()
    log.debug('registry reset for testing')
  }

  return {
    controllers,
    createController,
    getController,
    getControllerByPaneId,
    disposeController,
    disposeAll,
    startExitListener,
    stopExitListener,
    _resetForTesting,
  }
}
