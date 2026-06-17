/**
 * Watermark flow control for xterm write-buffer depth (design Section 7).
 *
 * Pure factory: no Vue, no IPC imports. The pane controller wires `onPause`
 * and `onResume` to `ptyPause(paneId)` / `ptyResume(paneId)` and accounts
 * bytes around `term.write`:
 *
 *   flow.enqueue(chunk.byteLength)
 *   term.write(chunk, () => flow.drain(chunk.byteLength))
 *
 * Edge-triggered hysteresis per the xterm flow control guide
 * (https://xtermjs.org/docs/guides/flowcontrol/): `onPause` fires exactly once
 * when pending bytes cross the high watermark upward while not paused;
 * `onResume` fires exactly once when pending bytes cross the low watermark
 * downward while paused. Because the backend caps Channel messages at 64 KB
 * and the reader gate stops promptly, pending bytes stay bounded by
 * `high` plus one message (R-004.5).
 */

import { createLogger } from './logger'

const log = createLogger('terminal:flowControl')

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Pending-byte threshold above which PTY output is paused. */
export const FLOW_HIGH_WATERMARK = 500 * 1024

/** Pending-byte threshold below which paused PTY output is resumed. */
export const FLOW_LOW_WATERMARK = 64 * 1024

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Per-pane flow-control state machine over xterm write-buffer depth. */
export interface WatermarkController {
  /** Account bytes before handing a chunk to `term.write`. */
  enqueue(bytes: number): void
  /** Account bytes from the `term.write` completion callback. */
  drain(bytes: number): void
  /** Bytes currently queued in xterm's write buffer. */
  readonly pendingBytes: number
  /** True between an `onPause` edge and the matching `onResume` edge. */
  readonly paused: boolean
  /** Clears pending and paused state without firing callbacks. */
  reset(): void
}

export interface WatermarkControllerOptions {
  /** Pause threshold in bytes. Defaults to {@link FLOW_HIGH_WATERMARK}. */
  high?: number
  /** Resume threshold in bytes. Defaults to {@link FLOW_LOW_WATERMARK}. */
  low?: number
  /** Wired to `ptyPause(paneId)` by the pane controller. */
  onPause: () => Promise<void>
  /** Wired to `ptyResume(paneId)` by the pane controller. */
  onResume: () => Promise<void>
  /**
   * Caller-supplied structured log fields (e.g. `paneId`), merged into every
   * transition and failure log. A function so late-bound values (a pane id
   * assigned after spawn) stay current.
   */
  logContext?: () => Record<string, unknown>
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Creates an edge-triggered watermark flow controller.
 *
 * Callback rejections are caught and logged at warn; the state machine keeps
 * its transition (no revert) and resyncs on the next edge in the opposite
 * direction. Every transition is logged at debug.
 */
export function createWatermarkController(opts: WatermarkControllerOptions): WatermarkController {
  const high = opts.high ?? FLOW_HIGH_WATERMARK
  const low = opts.low ?? FLOW_LOW_WATERMARK

  let pending = 0
  let paused = false

  function fields(extra?: Record<string, unknown>): Record<string, unknown> {
    return { ...opts.logContext?.(), pendingBytes: pending, paused, ...extra }
  }

  /** Fires a transition callback, containing sync throws and async rejections. */
  function fire(name: 'pause' | 'resume', callback: () => Promise<void>): void {
    try {
      void Promise.resolve(callback()).catch((error: unknown) => {
        log.warn(`${name} callback rejected`, fields({ error: String(error) }))
      })
    } catch (error: unknown) {
      log.warn(`${name} callback threw`, fields({ error: String(error) }))
    }
  }

  function enqueue(bytes: number): void {
    pending += bytes
    if (!paused && pending > high) {
      paused = true
      log.debug('pause edge crossed', fields())
      fire('pause', opts.onPause)
    }
  }

  function drain(bytes: number): void {
    pending = Math.max(0, pending - bytes)
    if (paused && pending < low) {
      paused = false
      log.debug('resume edge crossed', fields())
      fire('resume', opts.onResume)
    }
  }

  function reset(): void {
    pending = 0
    paused = false
    log.debug('flow control reset', fields())
  }

  return {
    enqueue,
    drain,
    reset,
    get pendingBytes() {
      return pending
    },
    get paused() {
      return paused
    },
  }
}
