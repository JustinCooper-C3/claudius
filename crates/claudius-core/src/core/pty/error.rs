//! Error types for the PTY domain.

use thiserror::Error;

use crate::core::pty::types::PaneId;

/// Errors originating from the PTY domain.
///
/// Each variant uses structured fields so callers can match on details.
/// The `#[error("...")]` message is for humans; the variant maps to a
/// stable IPC error code in `commands/error.rs`:
///
/// | Variant             | Code                     |
/// |---------------------|--------------------------|
/// | `SpawnFailed`       | `PTY_SPAWN_FAILED`       |
/// | `PaneNotFound`      | `PTY_PANE_NOT_FOUND`     |
/// | `InvalidDimensions` | `PTY_INVALID_DIMENSIONS` |
/// | `WriteFailed`       | `PTY_WRITE_FAILED`       |
/// | `ResizeFailed`      | `PTY_RESIZE_FAILED`      |
/// | `KillFailed`        | `PTY_KILL_FAILED`        |
/// | `Internal`          | `INTERNAL_ERROR`         |
///
/// portable-pty surfaces `anyhow::Error`; those are converted with
/// `.map_err()` into `SpawnFailed`/`ResizeFailed`/`Internal` with context
/// strings, never `#[from]` (no clean 1:1 mapping, and anyhow must not leak
/// into domain enums).
#[derive(Debug, Error)]
pub enum PtyError {
    /// Spawning the child process or opening the ConPTY failed.
    #[error("failed to spawn claude in {cwd}: {reason}")]
    SpawnFailed { cwd: String, reason: String },

    /// No pane with the given ID exists in the registry.
    #[error("pane not found: {pane_id}")]
    PaneNotFound { pane_id: PaneId },

    /// Requested terminal dimensions are invalid (zero cols or rows).
    #[error("invalid terminal dimensions: {cols}x{rows}")]
    InvalidDimensions { cols: u16, rows: u16 },

    /// Writing input bytes to the PTY master failed.
    #[error("write to pane {pane_id} failed: {source}")]
    WriteFailed {
        pane_id: PaneId,
        source: std::io::Error,
    },

    /// Resizing the pseudo-console failed.
    #[error("resize of pane {pane_id} failed: {reason}")]
    ResizeFailed { pane_id: PaneId, reason: String },

    /// Tearing down the pane's process tree failed.
    #[error("kill of pane {pane_id} failed: {reason}")]
    KillFailed { pane_id: PaneId, reason: String },

    /// Internal failure wrapping external errors (windows crate, etc.).
    /// Fully redacted at the IPC boundary.
    #[error("internal pty error: {context}")]
    Internal { context: String },
}

/// Convenience alias: functions in the pty domain return `Result<T, PtyError>`.
pub type Result<T> = std::result::Result<T, PtyError>;
