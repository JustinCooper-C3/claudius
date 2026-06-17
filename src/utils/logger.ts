import { emit } from '@tauri-apps/api/event'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Log severity levels matching Rust tracing levels. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

/** Structured log entry emitted to the Rust backend via Tauri events. */
export interface LogEntry {
  level: LogLevel
  module: string
  message: string
  fields?: Record<string, unknown>
}

/** Logger instance returned by {@link createLogger}. */
export interface Logger {
  debug(message: string, fields?: Record<string, unknown>): void
  info(message: string, fields?: Record<string, unknown>): void
  warn(message: string, fields?: Record<string, unknown>): void
  error(message: string, fields?: Record<string, unknown>): void
}

// ---------------------------------------------------------------------------
// Event constant — must match src-tauri/src/events/mod.rs LOG_ENTRY
// ---------------------------------------------------------------------------

const LOG_ENTRY_EVENT = 'claudius:log:entry'

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Map log levels to their corresponding console methods.
 *
 * Uses `console.debug` for debug, `console.info` for info, etc.
 */
const consoleMethods: Record<LogLevel, (...args: unknown[]) => void> = {
  debug: console.debug,
  info: console.info,
  warn: console.warn,
  error: console.error,
}

/**
 * Emit a structured log entry to the Rust backend and optionally
 * to the browser console in development mode.
 */
function emitLog(entry: LogEntry): void {
  // Fire-and-forget: we intentionally do not await the emit promise.
  // Logging should never block the caller or surface transport errors.
  void emit(LOG_ENTRY_EVENT, entry)

  if (import.meta.env.DEV) {
    const consoleMethod = consoleMethods[entry.level]
    if (entry.fields !== undefined && Object.keys(entry.fields).length > 0) {
      consoleMethod(`[${entry.module}] ${entry.message}`, entry.fields)
    } else {
      consoleMethod(`[${entry.module}] ${entry.message}`)
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Create a structured logger scoped to a module.
 *
 * Module names follow the convention `<directory>:<fileName>`, e.g.
 * `'stores:useBrowserStore'` or `'ipc:browser'`.
 *
 * Each log method builds a {@link LogEntry} payload, emits it as a
 * `claudius:log:entry` Tauri event (received by the Rust tracing subscriber),
 * and in dev mode also writes to the browser console with a formatted prefix.
 *
 * @example
 * ```typescript
 * const log = createLogger('stores:useBrowserStore')
 * log.info('projects loaded', { count: projects.length })
 * log.error('failed to load projects', { reason: err.message })
 * log.debug('raw payload received', { payload })
 * ```
 *
 * @param module - Scoped module identifier (e.g. `'stores:useBrowserStore'`)
 * @returns A {@link Logger} with `debug`, `info`, `warn`, and `error` methods
 */
export function createLogger(module: string): Logger {
  function debug(message: string, fields?: Record<string, unknown>): void {
    emitLog({ level: 'debug', module, message, fields })
  }

  function info(message: string, fields?: Record<string, unknown>): void {
    emitLog({ level: 'info', module, message, fields })
  }

  function warn(message: string, fields?: Record<string, unknown>): void {
    emitLog({ level: 'warn', module, message, fields })
  }

  function error(message: string, fields?: Record<string, unknown>): void {
    emitLog({ level: 'error', module, message, fields })
  }

  return { debug, info, warn, error }
}
