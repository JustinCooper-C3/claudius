//! Error types for the skill domain.

use thiserror::Error;

/// Errors originating from the skill domain (slash command discovery).
#[derive(Debug, Error)]
pub enum SkillError {
    /// The user's home directory could not be resolved.
    #[error("home directory not found")]
    HomeDirNotFound,

    /// Generic I/O error during skill discovery.
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
}

/// Convenience alias for skill domain results.
pub type Result<T> = std::result::Result<T, SkillError>;
