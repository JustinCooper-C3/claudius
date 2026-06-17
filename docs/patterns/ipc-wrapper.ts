// Pattern: Frontend IPC Wrapper
// Location: src/ipc/ (errors.ts, invoke.ts, events.ts, <domain>.ts, index.ts)
// Replace "Session" with your domain concept.

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { UnlistenFn } from '@tauri-apps/api/event'

import type { Session, LogEntry, WorkflowNode } from '@/types/generated'

// LAYER 1: Error Types (src/ipc/errors.ts)

/**
 * Typed IPC error that wraps the Rust CommandError struct.
 *
 * Frontend code catches this instead of raw objects.
 * Match on `code` for programmatic handling, display `message` for users.
 */
export class ClaudiusIpcError extends Error {
  constructor(
    /** Machine-readable error code (e.g., "SESSION_NOT_FOUND"). Stable contract. */
    public readonly code: string,
    /** Human-readable message. May change between releases. */
    message: string,
    /** Optional structured details. Present only for errors like validation. */
    public readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ClaudiusIpcError'
  }
}

/**
 * Map a raw Tauri error response into a typed ClaudiusIpcError.
 */
export function mapCommandError(raw: unknown): ClaudiusIpcError {
  if (typeof raw === 'object' && raw !== null && 'code' in raw) {
    const err = raw as { code: string; message: string; details?: unknown }
    return new ClaudiusIpcError(err.code, err.message, err.details)
  }
  return new ClaudiusIpcError('UNKNOWN', String(raw))
}

// LAYER 2: typedInvoke Base Helper (src/ipc/invoke.ts) -- the ONLY place that calls Tauri's invoke()

/**
 * Typed invoke wrapper. All IPC calls go through this function.
 *
 * @param command - The Rust command name (snake_case, e.g., 'get_session')
 * @param args - Optional arguments object matching the Rust command parameters
 * @returns The typed response from the Rust backend
 * @throws ClaudiusIpcError on any failure
 */
export async function typedInvoke<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    return await invoke<T>(command, args)
  } catch (error: unknown) {
    throw mapCommandError(error)
  }
}

// LAYER 3a: Domain-Specific Wrappers (src/ipc/session.ts) -- naming: invoke{Action}{Domain}

/**
 * Fetch a session by ID.
 *
 * Rust command: `get_session` (auto-converts to `getSession` via specta)
 */
export async function invokeGetSession(id: string): Promise<Session> {
  return typedInvoke<Session>('get_session', { id })
}

/**
 * Create a new session with the given name.
 *
 * Rust command: `start_session`
 */
export async function invokeStartSession(name: string): Promise<Session> {
  return typedInvoke<Session>('start_session', { name })
}

/**
 * List all sessions.
 *
 * Rust command: `list_sessions`
 */
export async function invokeListSessions(): Promise<Session[]> {
  return typedInvoke<Session[]>('list_sessions')
}

/**
 * Delete a session by ID.
 *
 * Rust command: `delete_session`
 */
export async function invokeDeleteSession(id: string): Promise<void> {
  return typedInvoke<void>('delete_session', { id })
}

// LAYER 3b: Typed Event Listeners (src/ipc/events.ts) -- naming: on{Domain}{Action}
// Event naming convention: claudius:<domain>:<action>
// Never call listen() directly -- always use typed wrappers.

/**
 * Listen for session state updates pushed from the backend.
 *
 * Event: `claudius:session:updated`
 *
 * @param callback - Called with the updated Session payload
 * @returns UnlistenFn -- call this in onUnmounted to clean up
 */
export function onSessionUpdated(
  callback: (session: Session) => void,
): Promise<UnlistenFn> {
  return listen<Session>('claudius:session:updated', (event) => {
    callback(event.payload)
  })
}

/**
 * Listen for session errors pushed from the backend.
 *
 * Event: `claudius:session:error`
 */
export function onSessionError(
  callback: (error: { sessionId: string; code: string; message: string }) => void,
): Promise<UnlistenFn> {
  return listen<{ sessionId: string; code: string; message: string }>(
    'claudius:session:error',
    (event) => {
      callback(event.payload)
    },
  )
}

/**
 * Listen for workflow node status changes.
 *
 * Event: `claudius:workflow:node-changed`
 */
export function onWorkflowNodeChanged(
  callback: (node: WorkflowNode) => void,
): Promise<UnlistenFn> {
  return listen<WorkflowNode>('claudius:workflow:node-changed', (event) => {
    callback(event.payload)
  })
}

/**
 * Listen for log entries forwarded from the frontend logger.
 *
 * Event: `claudius:log:entry`
 */
export function onLogEntry(
  callback: (entry: LogEntry) => void,
): Promise<UnlistenFn> {
  return listen<LogEntry>('claudius:log:entry', (event) => {
    callback(event.payload)
  })
}

// Usage examples (in consuming code):
//
//   import { invokeGetSession } from '@/ipc/session'
//   import { onSessionUpdated } from '@/ipc/events'
//   import { ClaudiusIpcError } from '@/ipc/errors'
//
//   const session = await invokeGetSession('abc-123')
//
//   // Error handling with programmatic matching
//   try {
//     const s = await invokeGetSession(id)
//   } catch (e) {
//     if (e instanceof ClaudiusIpcError) {
//       switch (e.code) {
//         case 'SESSION_NOT_FOUND':
//           break
//         default:
//           break
//       }
//     }
//   }
//
//   // Event subscription with cleanup
//   const unlisten = await onSessionUpdated((s) => { session.value = s })
//   onUnmounted(() => { unlisten() })

// Barrel export (src/ipc/index.ts):
//
//   export { typedInvoke } from './invoke'
//   export { ClaudiusIpcError, mapCommandError } from './errors'
//   export { onSessionUpdated, onSessionError, onLogEntry } from './events'
//   export {
//     invokeGetSession,
//     invokeStartSession,
//     invokeListSessions,
//     invokeDeleteSession,
//   } from './session'
