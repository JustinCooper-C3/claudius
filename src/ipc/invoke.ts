import { invoke } from '@tauri-apps/api/core'

import { mapCommandError } from './errors'

/**
 * Typed invoke wrapper. All IPC calls go through this function.
 *
 * @param command - The Rust command name (snake_case, e.g., 'get_session')
 * @param args - Optional arguments object matching the Rust command parameters
 * @returns The typed response from the Rust backend
 * @throws ClaudiusIpcError on any failure
 */
export async function typedInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args)
  } catch (error: unknown) {
    throw mapCommandError(error)
  }
}
