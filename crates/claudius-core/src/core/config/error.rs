//! Error types for the config subsystem.
//!
//! `ConfigError` covers configuration loading failures: IO errors when
//! reading config files, and TOML parse errors for malformed content.

use std::path::PathBuf;

use thiserror::Error;

use crate::core::error::ErrorSeverity;

/// Errors that can occur during configuration loading.
#[derive(Debug, Error)]
pub enum ConfigError {
    /// Failed to read a config file from disk.
    #[error("failed to read config file {path}: {source}")]
    IoError {
        path: PathBuf,
        source: std::io::Error,
    },

    /// The config file contains invalid TOML.
    ///
    /// The source is boxed because `toml::de::Error` is large and would
    /// bloat every `Result` carrying this enum (clippy::result_large_err).
    #[error("failed to parse config file {path}: {source}")]
    ParseError {
        path: PathBuf,
        source: Box<toml::de::Error>,
    },
}

impl ConfigError {
    /// Classify the error severity for cross-cutting retry/abort logic.
    pub fn severity(&self) -> ErrorSeverity {
        match self {
            // IO errors are transient — the file might appear later
            Self::IoError { .. } => ErrorSeverity::Transient,
            // Parse errors are fatal — user must fix the file
            Self::ParseError { .. } => ErrorSeverity::Fatal,
        }
    }
}

/// Module-level result alias for config operations.
pub type Result<T> = std::result::Result<T, ConfigError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn io_error_is_transient() {
        let err = ConfigError::IoError {
            path: PathBuf::from("claudius.toml"),
            source: std::io::Error::new(std::io::ErrorKind::NotFound, "not found"),
        };
        assert_eq!(err.severity(), ErrorSeverity::Transient);
    }

    #[test]
    fn parse_error_is_fatal() {
        let toml_err = toml::from_str::<toml::Value>("invalid [[[toml").unwrap_err();
        let err = ConfigError::ParseError {
            path: PathBuf::from("claudius.toml"),
            source: Box::new(toml_err),
        };
        assert_eq!(err.severity(), ErrorSeverity::Fatal);
    }

    #[test]
    fn error_display_includes_path() {
        let err = ConfigError::IoError {
            path: PathBuf::from("/project/claudius.toml"),
            source: std::io::Error::new(std::io::ErrorKind::NotFound, "not found"),
        };
        let msg = err.to_string();
        assert!(msg.contains("/project/claudius.toml"));
    }

    #[test]
    fn parse_error_display_includes_path() {
        let toml_err = toml::from_str::<toml::Value>("bad [[[toml").unwrap_err();
        let err = ConfigError::ParseError {
            path: PathBuf::from("myconfig.toml"),
            source: Box::new(toml_err),
        };
        let msg = err.to_string();
        assert!(msg.contains("myconfig.toml"));
        assert!(msg.contains("parse"));
    }

    #[test]
    fn io_error_display_includes_source() {
        let err = ConfigError::IoError {
            path: PathBuf::from("test.toml"),
            source: std::io::Error::new(std::io::ErrorKind::PermissionDenied, "access denied"),
        };
        let msg = err.to_string();
        assert!(msg.contains("access denied"));
    }
}
