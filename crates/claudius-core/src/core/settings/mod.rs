//! Settings domain: opaque key-value persistence for app preferences.
//!
//! Provides a generic `Settings` trait for storing and retrieving JSON values
//! by string key. Used for user preferences like keybinding overrides, theme
//! settings, and UI state. Not domain-specific — any subsystem can store
//! settings through this interface.

pub mod error;
pub mod traits;

// Barrel re-exports
pub use error::{Result, SettingsError};
pub use traits::Settings;
