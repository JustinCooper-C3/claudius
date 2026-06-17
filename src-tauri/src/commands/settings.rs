//! Tauri commands for the settings subsystem.
//!
//! Thin handlers that bridge the frontend to the `Settings` trait.
//! Generic get/set for opaque JSON values — not domain-specific.

use std::sync::Arc;

use tauri::State;
use tracing::{info, instrument, warn};

use claudius_core::commands::CommandError;
use claudius_core::core::settings::Settings;

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// Retrieve a setting by key.
///
/// Returns `null` if the key does not exist, otherwise the stored JSON value.
#[instrument(name = "cmd::get_setting", skip(settings), fields(%key))]
#[tauri::command]
#[specta::specta]
pub async fn get_setting(
    key: String,
    settings: State<'_, Arc<dyn Settings>>,
) -> Result<Option<serde_json::Value>, CommandError> {
    let value = settings.get_setting(&key).await.map_err(|e| {
        warn!(error = %e, %key, "get_setting failed");
        CommandError::from(e)
    })?;

    info!(%key, found = value.is_some(), "loaded setting");
    Ok(value)
}

/// Save a setting by key, overwriting any existing value.
///
/// Stores the JSON value as text. Uses upsert semantics.
#[instrument(name = "cmd::save_setting", skip(settings, value), fields(%key))]
#[tauri::command]
#[specta::specta]
pub async fn save_setting(
    key: String,
    value: serde_json::Value,
    settings: State<'_, Arc<dyn Settings>>,
) -> Result<(), CommandError> {
    settings.save_setting(&key, &value).await.map_err(|e| {
        warn!(error = %e, %key, "save_setting failed");
        CommandError::from(e)
    })?;

    info!(%key, "saved setting");
    Ok(())
}
