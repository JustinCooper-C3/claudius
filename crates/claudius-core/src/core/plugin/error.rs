//! Plugin error types.
//!
//! Plugin errors are self-contained — they never propagate into
//! `ClaudiusError`. A misbehaving plugin must not crash the host.

use thiserror::Error;

/// Errors originating from the plugin subsystem.
///
/// These are intentionally isolated from the host error hierarchy.
/// `PluginHost` implementations must catch and contain all plugin
/// failures, emitting `SystemEvent::Plugin(PluginEvent::Error { .. })`
/// rather than propagating up.
#[derive(Debug, Error)]
pub enum PluginError {
    #[error("plugin not found: {name}")]
    NotFound { name: String },

    #[error("activation failed: {name}: {message}")]
    ActivationFailed { name: String, message: String },

    #[error("plugin error (isolated): {name}: {message}")]
    PluginRuntimeError { name: String, message: String },

    #[error("manifest invalid: {message}")]
    InvalidManifest { message: String },

    #[error("dependency not met: {name} requires {dependency}")]
    DependencyNotMet { name: String, dependency: String },
}

/// Module-level result alias for plugin operations.
pub type Result<T> = std::result::Result<T, PluginError>;
