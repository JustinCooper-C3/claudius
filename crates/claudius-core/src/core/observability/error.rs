//! Observability error types.
//!
//! `ObservabilityError` does NOT get added to `ClaudiusError` — observability
//! failures are non-fatal and must never surface at app startup/shutdown
//! boundaries. Subsystems should log and degrade gracefully.

use thiserror::Error;

/// Errors from the observability subsystem.
#[derive(Debug, Error)]
pub enum ObservabilityError {
    /// Trace export (e.g., to a backend or file) failed.
    #[error("trace export failed: {message}")]
    ExportFailed { message: String },

    /// Recording cost attribution to the usage database failed.
    #[error("cost recording failed: {message}")]
    CostRecordingFailed { message: String },
}

/// Module-level result alias for observability operations.
pub type Result<T> = std::result::Result<T, ObservabilityError>;
