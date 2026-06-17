//! Configuration subsystem.
//!
//! Handles loading and parsing of `claudius.toml` configuration files
//! with layered defaults. All config types are serializable for IPC.
//!
//! # Public API
//!
//! - [`ClaudiusConfig`] — top-level config struct
//! - [`LoggingConfig`] — logging and tracing configuration
//! - [`load_config`] — load config from project directory with defaults
//! - [`ConfigError`] — config loading error enum

pub mod error;
pub mod loader;
pub mod schema;

// Re-export public API for barrel imports.
pub use error::{ConfigError, Result};
pub use loader::load_config;
pub use schema::{ClaudiusConfig, LoggingConfig};
