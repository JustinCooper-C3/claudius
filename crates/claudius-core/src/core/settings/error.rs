//! Error types for the settings domain.
//!
//! `SettingsError` covers key-value setting retrieval and persistence.

use thiserror::Error;

/// Errors originating from the settings domain (key-value storage).
#[derive(Debug, Error)]
pub enum SettingsError {
    /// Failed to initialize the settings storage (e.g., table creation).
    #[error("failed to initialize settings storage: {message}")]
    InitFailed {
        message: String,
        #[source]
        source: rusqlite::Error,
    },

    /// Storage layer failed during a get or save operation.
    #[error("storage error: {0}")]
    Storage(#[from] rusqlite::Error),

    /// JSON serialization/deserialization failed.
    #[error("serialization failed for key '{key}': {source}")]
    Serialization {
        key: String,
        #[source]
        source: serde_json::Error,
    },
}

/// Convenience alias for settings domain results.
pub type Result<T> = std::result::Result<T, SettingsError>;
