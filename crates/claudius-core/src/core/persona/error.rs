//! Error types for the persona engine subsystem.
//!
//! `PersonaError` covers persona execution failures: not found, execution
//! errors, composition conflicts, and model call failures.
//!
//! Note: `PersonaError` is NOT added to `ClaudiusError` because persona
//! errors don't surface at app startup/shutdown boundaries. They are
//! handled within workflow gates and review passes.

use thiserror::Error;

/// Errors that can occur during persona operations.
#[derive(Debug, Error)]
pub enum PersonaError {
    /// The requested persona was not found.
    #[error("persona not found: {id}")]
    NotFound { id: String },

    /// A persona pass execution failed (e.g., model returned invalid output).
    #[error("persona execution failed: {message}")]
    ExecutionFailed { message: String },

    /// Composing multiple personas produced irreconcilable conflicts.
    #[error("composition conflict: {message}")]
    CompositionConflict { message: String },

    /// The underlying model call failed during a persona pass.
    #[error("model call failed during persona pass: {message}")]
    ModelCallFailed { message: String },
}

/// Module-level result alias for persona operations.
pub type Result<T> = std::result::Result<T, PersonaError>;
