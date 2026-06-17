import { listen, type UnlistenFn } from '@tauri-apps/api/event'

import { typedInvoke } from './invoke'

// ---------------------------------------------------------------------------
// Types — mirror Rust types in core/startup/types.rs
// ---------------------------------------------------------------------------

/** Status of a loading activity. */
export type ActivityStatus = 'pending' | 'running' | 'completed' | 'failed'

/** A single startup loading activity. */
export interface LoadingActivity {
  id: string
  label: string
  status: ActivityStatus
  detail: string | null
}

/** Summary payload emitted when all startup activities finish. */
export interface StartupComplete {
  total_activities: number
  completed: number
  failed: number
}

// ---------------------------------------------------------------------------
// Event name constants — must match src-tauri/src/events/mod.rs
// ---------------------------------------------------------------------------

const STARTUP_ACTIVITY_UPDATE = 'claudius:startup:activity-update'
const STARTUP_COMPLETE = 'claudius:startup:complete'

// ---------------------------------------------------------------------------
// Command wrappers
// ---------------------------------------------------------------------------

/**
 * Get the current state of all registered startup activities.
 *
 * Called on frontend mount to handle the race condition where backend
 * events were emitted before the webview was ready.
 *
 * Rust command: `get_startup_status`
 */
export async function invokeGetStartupStatus(): Promise<LoadingActivity[]> {
  return typedInvoke<LoadingActivity[]>('get_startup_status')
}

// ---------------------------------------------------------------------------
// Event listeners
// ---------------------------------------------------------------------------

/**
 * Listen for individual startup activity updates.
 *
 * Each event carries the full `LoadingActivity` object (not a diff).
 * Returns an unlisten function.
 */
export async function onStartupActivityUpdate(
  callback: (activity: LoadingActivity) => void,
): Promise<UnlistenFn> {
  return listen<LoadingActivity>(STARTUP_ACTIVITY_UPDATE, (e) => {
    callback(e.payload)
  })
}

/**
 * Listen for the startup-complete summary event.
 *
 * Emitted once when all activities have finished (completed or failed).
 * Returns an unlisten function.
 */
export async function onStartupComplete(
  callback: (summary: StartupComplete) => void,
): Promise<UnlistenFn> {
  return listen<StartupComplete>(STARTUP_COMPLETE, (e) => {
    callback(e.payload)
  })
}
