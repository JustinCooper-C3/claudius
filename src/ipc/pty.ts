import { Channel } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'

import { ClaudiusIpcError } from './errors'
import { typedInvoke } from './invoke'
import type { ExitInfo, PaneId, SpawnConfig } from '../types/generated'
import { createLogger } from '../utils/logger'

const log = createLogger('ipc:pty')

// ---------------------------------------------------------------------------
// Event name constants -- must match src-tauri/src/events/mod.rs
// ---------------------------------------------------------------------------

/** Mirror of src-tauri/src/events/mod.rs PTY_EXIT. */
const PTY_EXIT = 'claudius:pty:exit'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Receives coalesced binary PTY output chunks (max 64 KB each). */
export type PtyOutputHandler = (chunk: Uint8Array) => void

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Frontend-side dimension guard mirroring the backend's
 * `PTY_INVALID_DIMENSIONS` validation (which remains the backstop).
 */
function assertValidDimensions(cols: number, rows: number): void {
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1) {
    throw new ClaudiusIpcError(
      'PTY_INVALID_DIMENSIONS',
      `invalid terminal dimensions: ${cols}x${rows}`,
    )
  }
}

/**
 * Converts a Channel message to `Uint8Array` exactly once. Defensive against
 * payload-shape drift across Tauri patch versions: raw frames are expected as
 * `ArrayBuffer`, but typed arrays and number arrays are tolerated.
 */
function toUint8Array(data: ArrayBuffer | Uint8Array | number[]): Uint8Array {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  return new Uint8Array(data)
}

/** Logs an IPC failure at warn with its stable error code, then rethrows. */
function warnAndRethrow(command: string, error: unknown, fields: Record<string, unknown>): never {
  const code = error instanceof ClaudiusIpcError ? error.code : 'UNKNOWN'
  log.warn(`${command} failed`, { ...fields, code })
  throw error
}

// ---------------------------------------------------------------------------
// Command wrappers -- all PTY traffic flows through this module (R-001.8)
// ---------------------------------------------------------------------------

/**
 * Creates the per-pane binary output channel and spawns an interactive
 * `claude` process in a new PTY pane.
 *
 * The backend assembles the command line and environment from `config`
 * (appending `--resume <id>` when `resume_session_id` is set); the frontend
 * never passes argv. Output arrives on `onOutput` as `Uint8Array` chunks.
 *
 * Rust command: `pty_spawn`
 */
export async function ptySpawn(config: SpawnConfig, onOutput: PtyOutputHandler): Promise<PaneId> {
  assertValidDimensions(config.cols, config.rows)

  log.info('spawning pane', {
    cwd: config.cwd,
    has_config_dir: config.config_dir !== null,
    resume: config.resume_session_id !== null,
    cols: config.cols,
    rows: config.rows,
  })

  const channel = new Channel<ArrayBuffer>()
  channel.onmessage = (data) => onOutput(toUint8Array(data))

  try {
    return await typedInvoke<PaneId>('pty_spawn', { config, onOutput: channel })
  } catch (error: unknown) {
    warnAndRethrow('pty_spawn', error, { cwd: config.cwd })
  }
}

/**
 * Writes input to a pane's PTY verbatim (keystrokes, paste data).
 *
 * Not byte-faithful above 0x7F: `data` re-encodes as UTF-8 on the wire, so
 * xterm `onBinary` output (legacy mouse-protocol reports) may be mangled.
 * Acceptable this milestone; a base64 write path is the documented future
 * fix if needed. PTY input bytes are never logged.
 *
 * Rust command: `pty_write`
 */
export async function ptyWrite(paneId: PaneId, data: string): Promise<void> {
  log.debug('pty_write', { paneId })
  try {
    return await typedInvoke<void>('pty_write', { paneId, data })
  } catch (error: unknown) {
    warnAndRethrow('pty_write', error, { paneId })
  }
}

/**
 * Resizes a pane's PTY to the given cell grid.
 *
 * Rust command: `pty_resize`
 */
export async function ptyResize(paneId: PaneId, cols: number, rows: number): Promise<void> {
  assertValidDimensions(cols, rows)
  log.debug('pty_resize', { paneId, cols, rows })
  try {
    return await typedInvoke<void>('pty_resize', { paneId, cols, rows })
  } catch (error: unknown) {
    warnAndRethrow('pty_resize', error, { paneId })
  }
}

/**
 * Kills a pane's process tree and tears the pane down. No
 * `claudius:pty:exit` event fires for panes killed this way (by contract).
 *
 * Rust command: `pty_kill`
 */
export async function ptyKill(paneId: PaneId): Promise<void> {
  log.debug('pty_kill', { paneId })
  try {
    return await typedInvoke<void>('pty_kill', { paneId })
  } catch (error: unknown) {
    warnAndRethrow('pty_kill', error, { paneId })
  }
}

/**
 * Pauses PTY output reading for a pane (flow-control high watermark).
 *
 * Rust command: `pty_pause`
 */
export async function ptyPause(paneId: PaneId): Promise<void> {
  log.debug('pty_pause', { paneId })
  try {
    return await typedInvoke<void>('pty_pause', { paneId })
  } catch (error: unknown) {
    warnAndRethrow('pty_pause', error, { paneId })
  }
}

/**
 * Resumes PTY output reading for a pane (flow-control low watermark).
 *
 * Rust command: `pty_resume`
 */
export async function ptyResume(paneId: PaneId): Promise<void> {
  log.debug('pty_resume', { paneId })
  try {
    return await typedInvoke<void>('pty_resume', { paneId })
  } catch (error: unknown) {
    warnAndRethrow('pty_resume', error, { paneId })
  }
}

// ---------------------------------------------------------------------------
// Event listeners
// ---------------------------------------------------------------------------

/**
 * Subscribes to pane self-exit notifications (never fired for `ptyKill`).
 *
 * Event: `claudius:pty:exit`
 *
 * @param handler - Called with the `ExitInfo` payload (`pane_id`, `exit_code`)
 * @returns UnlistenFn -- call to clean up the subscription
 */
export async function onPtyExit(handler: (info: ExitInfo) => void): Promise<UnlistenFn> {
  return listen<ExitInfo>(PTY_EXIT, (e) => handler(e.payload))
}
