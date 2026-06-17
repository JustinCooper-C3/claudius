//! Error types for the browser domain.
//!
//! `BrowserError` covers project discovery, session parsing, and registry I/O.

use thiserror::Error;

/// Errors originating from the browser domain (project/session discovery and reading).
#[derive(Debug, Error)]
pub enum BrowserError {
    /// The requested project does not exist in the registry.
    #[error("project not found: {id}")]
    ProjectNotFound { id: String },

    /// The requested session does not exist.
    #[error("session not found: {id}")]
    SessionNotFound { id: String },

    /// Failed to read a directory during project/session scanning.
    #[error("failed to read directory: {path}")]
    DirectoryRead {
        path: String,
        #[source]
        source: std::io::Error,
    },

    /// Failed to read a file (JSONL, registry, etc.).
    #[error("failed to read file: {path}")]
    FileRead {
        path: String,
        #[source]
        source: std::io::Error,
    },

    /// JSON parse error at a specific line in a JSONL file.
    /// Individual line failures are logged and skipped; this variant is
    /// used only when the entire file is unreadable.
    #[error("JSON parse error in {file} at line {line}")]
    JsonParse { file: String, line: usize },

    /// Failed to write the project registry file.
    #[error("failed to write registry: {path}")]
    RegistryWrite {
        path: String,
        #[source]
        source: std::io::Error,
    },

    /// The requested group does not exist.
    #[error("group not found: {name}")]
    GroupNotFound { name: String },

    /// A group with this name already exists.
    #[error("group already exists: {name}")]
    GroupAlreadyExists { name: String },

    /// Invalid input provided to an operation.
    #[error("invalid input: {message}")]
    InvalidInput { message: String },

    /// Generic I/O error (catch-all for operations not covered above).
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
}

/// Convenience alias for browser domain results.
pub type Result<T> = std::result::Result<T, BrowserError>;
