//! Error types for the startup loading activity system.

use thiserror::Error;

/// Errors that can occur during startup activity management.
///
/// These errors are handled locally by the orchestrator — they never
/// cross the command boundary or get wrapped in `ClaudiusError`.
#[derive(Debug, Error)]
pub enum StartupError {
    #[error("activity '{id}' not found in registry")]
    ActivityNotFound { id: String },

    #[error("activity '{id}' already registered")]
    DuplicateActivity { id: String },
}

/// Convenience alias for startup results.
pub type Result<T> = std::result::Result<T, StartupError>;
