//! Error types for the session management subsystem.
//!
//! `SessionError` covers all failure modes of session lifecycle:
//! missing sessions, persistence failures, checkpoint management,
//! corruption detection, and state version conflicts.
//!
//! Each error has a `severity()` method returning `ErrorSeverity` for
//! generic retry/abort/escalate logic at system boundaries.

use thiserror::Error;

use crate::core::error::ErrorSeverity;

/// Errors produced by session management operations.
///
/// Variants map to behavioral categories:
/// - **Fatal**: session cannot continue, requires user intervention
/// - **Recoverable**: operation can be retried or an alternative exists
/// - **Transient**: temporary I/O failure, retry with backoff
#[derive(Debug, Error)]
pub enum SessionError {
    /// The requested session does not exist.
    #[error("session not found: {id}")]
    NotFound { id: String },

    /// Persisting session state to disk failed.
    #[error("persistence failed: {message}")]
    PersistenceFailed {
        message: String,
        #[source]
        source: Option<Box<dyn std::error::Error + Send + Sync>>,
    },

    /// The requested checkpoint does not exist for this session.
    #[error("checkpoint not found: {checkpoint_id}")]
    CheckpointNotFound { checkpoint_id: String },

    /// Session state file is corrupted or unreadable.
    #[error("corruption detected in session {id}: {details}")]
    CorruptionDetected { id: String, details: String },

    /// Optimistic concurrency conflict on session state.
    ///
    /// Occurs when a persist or checkpoint operation targets a stale version.
    /// The caller should re-read the current state and retry.
    #[error("state version conflict: expected {expected}, found {found}")]
    VersionConflict { expected: u64, found: u64 },
}

impl SessionError {
    /// Classify the error severity for cross-cutting retry/abort logic.
    pub fn severity(&self) -> ErrorSeverity {
        match self {
            Self::NotFound { .. } => ErrorSeverity::Fatal,
            Self::PersistenceFailed { .. } => ErrorSeverity::Transient,
            Self::CheckpointNotFound { .. } => ErrorSeverity::Recoverable,
            Self::CorruptionDetected { .. } => ErrorSeverity::Fatal,
            Self::VersionConflict { .. } => ErrorSeverity::Recoverable,
        }
    }
}

/// Module-level result alias for session operations.
pub type Result<T> = std::result::Result<T, SessionError>;
