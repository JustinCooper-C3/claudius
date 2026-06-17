//! Event name constants for Tauri event emission.
//!
//! All Tauri events follow the `claudius:<domain>:<action>` naming convention.
//! These constants are the single source of truth for event names used in both
//! the Rust emit calls and the TypeScript event listeners.

/// Emitted by the frontend logger to relay structured log entries to the
/// Rust tracing subscriber. Payload: `FrontendLogEntry` (JSON).
pub const LOG_ENTRY: &str = "claudius:log:entry";

/// Emitted when the background project discovery/migration completes.
/// Payload: `{ project_count: usize }`.
pub const BROWSER_PROJECTS_UPDATED: &str = "claudius:browser:projects-updated";

/// Emitted when a startup activity changes status or detail.
/// Payload: `LoadingActivity` (full object, not a diff).
pub const STARTUP_ACTIVITY_UPDATE: &str = "claudius:startup:activity-update";

/// Emitted once when all startup activities have finished (completed or failed).
/// Payload: `StartupComplete` (summary counts).
pub const STARTUP_COMPLETE: &str = "claudius:startup:complete";

/// Emitted when a pane's `claude` process exits on its own (quit, crash, or
/// kill from outside). Fires exactly once per pane, only for self-exit:
/// never for `pty_kill` or app shutdown, and strictly after the pane's
/// final output flush. PTY output never flows through the event system;
/// this event carries only the low-frequency exit notification.
/// Payload: `ExitInfo { pane_id, exit_code }`.
pub const PTY_EXIT: &str = "claudius:pty:exit";
