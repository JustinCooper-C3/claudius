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
