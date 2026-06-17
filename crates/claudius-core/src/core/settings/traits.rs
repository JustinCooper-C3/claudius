//! Traits for the settings domain.
//!
//! `Settings` provides opaque JSON get/set for app-level key-value settings.
//! Used for persisting user preferences like keybinding overrides, theme
//! preferences, and UI state.

use async_trait::async_trait;

use super::error::Result;

/// Opaque key-value settings store backed by persistent storage.
///
/// Values are stored as `serde_json::Value` — the settings layer does not
/// interpret or validate the JSON structure. Consumers are responsible for
/// their own schema versioning (e.g., `KeybindingOverrides.version`).
///
/// # Implementations
///
/// - `SqliteSettings`: SQLite `app_settings` table in `~/.claudius/claudius.db`
/// - Future: API-backed implementation for web deployments (ADR-009)
///
/// # Thread safety
///
/// Requires `Send + Sync` for use as `Arc<dyn Settings>`.
///
/// # Cancellation
///
/// - `get_setting()`: read-only, safe to cancel.
/// - `save_setting()`: single SQL statement, effectively atomic.
#[async_trait]
pub trait Settings: Send + Sync {
    /// Retrieve a setting by key.
    ///
    /// Returns `None` if the key does not exist. Returns the JSON value
    /// parsed from the stored text if the key is present.
    ///
    /// # Errors
    ///
    /// Returns `SettingsError::Storage` if the database query fails.
    /// Returns `SettingsError::Serialization` if the stored text is not valid JSON.
    async fn get_setting(&self, key: &str) -> Result<Option<serde_json::Value>>;

    /// Save a setting by key, overwriting any existing value.
    ///
    /// The JSON value is serialized to text for storage. Uses `INSERT OR REPLACE`
    /// semantics — creates the key if absent, overwrites if present.
    ///
    /// # Errors
    ///
    /// Returns `SettingsError::Storage` if the database write fails.
    /// Returns `SettingsError::Serialization` if the value cannot be serialized.
    async fn save_setting(&self, key: &str, value: &serde_json::Value) -> Result<()>;
}
