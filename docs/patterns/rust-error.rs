// Pattern: Rust Error Handling
// Location: src-tauri/src/core/<module>/error.rs (per-module), src-tauri/src/core/error.rs (top-level)
// Replace "Session" with your domain module name.

use std::fmt;

use serde::Serialize;
use specta::Type;
use thiserror::Error;

use crate::shared::id::SessionId;

// Naming rule: module `foo` -> `FooError`, module `foo_bar` -> `FooBarError`.
// Code formula: {MODULE}_{VARIANT} in SCREAMING_SNAKE. External #[from] variants -> INTERNAL_ERROR.

/// Errors originating from the session domain.
///
/// Each variant uses structured fields (not raw strings) so callers can
/// programmatically match on error details. The `#[error("...")]` message
/// is for humans; the variant name maps to an IPC error code.
#[derive(Debug, Error)]
pub enum SessionError {
    /// The requested session does not exist.
    #[error("session not found: {id}")]
    NotFound { id: SessionId },

    /// A session with this identifier already exists.
    #[error("session already exists: {id}")]
    AlreadyExists { id: SessionId },

    /// An invalid state transition was attempted.
    #[error("invalid session state transition from {from:?} to {to:?}")]
    InvalidStateTransition {
        from: SessionState,
        to: SessionState,
    },

    /// Storage layer failed. Uses #[from] for clean 1:1 conversion --
    /// the ? operator converts rusqlite::Error automatically.
    #[error("storage error: {0}")]
    Storage(#[from] rusqlite::Error),

    /// Serialization failed. Uses .map_err() because we want to attach
    /// context about *what* we were serializing. See usage example below.
    #[error("serialization failed for {context}: {source}")]
    Serialization {
        context: String,
        source: serde_json::Error,
    },
}

/// Convenience alias -- functions in this module return `Result<T, SessionError>`.
pub type Result<T> = std::result::Result<T, SessionError>;

/// Example: look up a session by ID.
///
/// - Uses `?` with #[from] for storage errors (automatic conversion).
/// - Uses `.map_err()` for serialization errors (adds context).
pub async fn get_session(id: &str) -> Result<Session> {
    // #[from] conversion: rusqlite::Error -> SessionError::Storage via `?`
    let row = db.query_row("SELECT * FROM sessions WHERE id = ?", [id], |r| {
        Ok(r)
    })?;

    // .map_err() conversion: adds context about what failed
    let metadata = serde_json::from_str(&row.metadata_json)
        .map_err(|e| SessionError::Serialization {
            context: format!("session metadata for {}", id),
            source: e,
        })?;

    Ok(Session { id: id.into(), metadata })
}

// Location: src-tauri/src/commands/error.rs

/// Serialized error for the IPC boundary.
/// The frontend matches on `code` (stable contract), displays `message`.
#[derive(Debug, Serialize, Type)]
pub struct CommandError {
    /// Machine-readable error code (e.g., "SESSION_NOT_FOUND").
    /// This is the stable contract the frontend matches on.
    pub code: String,

    /// Human-readable message safe for display. May change between releases.
    pub message: String,

    /// Optional structured details. Omitted for sensitive errors.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<serde_json::Value>,
}

/// Convert domain errors into IPC-safe CommandError.
impl From<SessionError> for CommandError {
    fn from(err: SessionError) -> Self {
        match &err {
            SessionError::NotFound { id } => CommandError {
                code: "SESSION_NOT_FOUND".into(),
                message: format!("Session '{}' not found", id),
                details: None,
            },
            SessionError::AlreadyExists { id } => CommandError {
                code: "SESSION_ALREADY_EXISTS".into(),
                message: format!("Session '{}' already exists", id),
                details: None,
            },
            SessionError::InvalidStateTransition { from, to } => CommandError {
                code: "SESSION_INVALID_STATE_TRANSITION".into(),
                message: format!("Cannot transition from {:?} to {:?}", from, to),
                details: None,
            },
            // Redact internal details -- never leak storage/serialization internals
            SessionError::Storage(_) | SessionError::Serialization { .. } => CommandError {
                code: "INTERNAL_ERROR".into(),
                message: "An unexpected error occurred".into(),
                details: None,
            },
        }
    }
}

// Commands convert directly: SessionError -> CommandError. ClaudiusError exists only in core/error.rs for app startup/shutdown boundaries.
