//! SQLite-backed settings implementation.
//!
//! Stores settings in an `app_settings` table with `(key TEXT PRIMARY KEY, value TEXT)`.
//! The table is created on first access via `CREATE TABLE IF NOT EXISTS`.

use async_trait::async_trait;
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;
use tracing::debug;

use crate::core::settings::error::{Result, SettingsError};
use crate::core::settings::traits::Settings;

/// SQLite-backed implementation of the `Settings` trait.
///
/// Uses a single SQLite connection protected by a `std::sync::Mutex`
/// (sync-only sections, no `.await` while holding the lock).
///
/// The `app_settings` table is created lazily on first access. If table
/// creation fails, operations return errors gracefully — the app continues
/// with defaults (no settings persistence).
pub struct SqliteSettings {
    conn: Mutex<Connection>,
    initialized: Mutex<bool>,
}

impl SqliteSettings {
    /// Create a new `SqliteSettings` backed by a SQLite database at the given path.
    ///
    /// The parent directory must already exist. The database file is created
    /// if it does not exist. The `app_settings` table is created lazily on
    /// first get/save call.
    ///
    /// # Errors
    ///
    /// Returns `SettingsError::InitFailed` if the database cannot be opened.
    pub fn new(db_path: PathBuf) -> Result<Self> {
        debug!(?db_path, "opening settings database");
        let conn = Connection::open(&db_path).map_err(|e| SettingsError::InitFailed {
            message: format!("failed to open database at {}", db_path.display()),
            source: e,
        })?;
        Ok(Self {
            conn: Mutex::new(conn),
            initialized: Mutex::new(false),
        })
    }

    /// Create a new `SqliteSettings` backed by an in-memory database.
    ///
    /// Useful for testing. The database is ephemeral and discarded on drop.
    #[cfg(test)]
    pub fn in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory().map_err(|e| SettingsError::InitFailed {
            message: "failed to open in-memory database".into(),
            source: e,
        })?;
        Ok(Self {
            conn: Mutex::new(conn),
            initialized: Mutex::new(false),
        })
    }

    /// Ensure the `app_settings` table exists, creating it on first call.
    fn ensure_table(&self) -> Result<()> {
        let mut initialized = self.initialized.lock().expect("initialized lock poisoned");
        if *initialized {
            return Ok(());
        }

        let conn = self.conn.lock().expect("connection lock poisoned");
        conn.execute(
            "CREATE TABLE IF NOT EXISTS app_settings (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )",
            [],
        )?;

        *initialized = true;
        debug!("app_settings table ensured");
        Ok(())
    }
}

#[async_trait]
impl Settings for SqliteSettings {
    async fn get_setting(&self, key: &str) -> Result<Option<serde_json::Value>> {
        self.ensure_table()?;

        let conn = self.conn.lock().expect("connection lock poisoned");
        let mut stmt = conn.prepare("SELECT value FROM app_settings WHERE key = ?1")?;

        let result: std::result::Result<String, rusqlite::Error> =
            stmt.query_row([key], |row| row.get(0));

        match result {
            Ok(text) => {
                let value: serde_json::Value =
                    serde_json::from_str(&text).map_err(|e| SettingsError::Serialization {
                        key: key.to_string(),
                        source: e,
                    })?;
                debug!(key, "loaded setting");
                Ok(Some(value))
            }
            Err(rusqlite::Error::QueryReturnedNoRows) => {
                debug!(key, "setting not found");
                Ok(None)
            }
            Err(e) => Err(SettingsError::Storage(e)),
        }
    }

    async fn save_setting(&self, key: &str, value: &serde_json::Value) -> Result<()> {
        self.ensure_table()?;

        let text = serde_json::to_string(value).map_err(|e| SettingsError::Serialization {
            key: key.to_string(),
            source: e,
        })?;

        let conn = self.conn.lock().expect("connection lock poisoned");
        conn.execute(
            "INSERT OR REPLACE INTO app_settings (key, value) VALUES (?1, ?2)",
            [key, &text],
        )?;

        debug!(key, "saved setting");
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn get_returns_none_for_missing_key() {
        let settings = SqliteSettings::in_memory().unwrap();
        let result = settings.get_setting("nonexistent").await.unwrap();
        assert!(result.is_none());
    }

    #[tokio::test]
    async fn save_and_retrieve_json_value() {
        let settings = SqliteSettings::in_memory().unwrap();
        let value = json!({ "version": 1, "bindings": [] });

        settings.save_setting("keybindings", &value).await.unwrap();
        let result = settings.get_setting("keybindings").await.unwrap();

        assert_eq!(result, Some(value));
    }

    #[tokio::test]
    async fn save_overwrites_existing_key() {
        let settings = SqliteSettings::in_memory().unwrap();

        let v1 = json!({ "version": 1 });
        let v2 = json!({ "version": 2, "extra": "data" });

        settings.save_setting("key", &v1).await.unwrap();
        settings.save_setting("key", &v2).await.unwrap();

        let result = settings.get_setting("key").await.unwrap();
        assert_eq!(result, Some(v2));
    }

    #[tokio::test]
    async fn handles_different_json_types() {
        let settings = SqliteSettings::in_memory().unwrap();

        // String value
        settings
            .save_setting("string", &json!("hello"))
            .await
            .unwrap();
        assert_eq!(
            settings.get_setting("string").await.unwrap(),
            Some(json!("hello"))
        );

        // Number value
        settings.save_setting("number", &json!(42)).await.unwrap();
        assert_eq!(
            settings.get_setting("number").await.unwrap(),
            Some(json!(42))
        );

        // Boolean value
        settings.save_setting("bool", &json!(true)).await.unwrap();
        assert_eq!(
            settings.get_setting("bool").await.unwrap(),
            Some(json!(true))
        );

        // Null value
        settings.save_setting("null", &json!(null)).await.unwrap();
        assert_eq!(
            settings.get_setting("null").await.unwrap(),
            Some(json!(null))
        );

        // Array value
        settings
            .save_setting("array", &json!([1, 2, 3]))
            .await
            .unwrap();
        assert_eq!(
            settings.get_setting("array").await.unwrap(),
            Some(json!([1, 2, 3]))
        );
    }

    #[tokio::test]
    async fn multiple_keys_are_independent() {
        let settings = SqliteSettings::in_memory().unwrap();

        settings.save_setting("a", &json!("alpha")).await.unwrap();
        settings.save_setting("b", &json!("beta")).await.unwrap();

        assert_eq!(
            settings.get_setting("a").await.unwrap(),
            Some(json!("alpha"))
        );
        assert_eq!(
            settings.get_setting("b").await.unwrap(),
            Some(json!("beta"))
        );
    }

    #[tokio::test]
    async fn table_creation_is_idempotent() {
        let settings = SqliteSettings::in_memory().unwrap();

        // First call creates table implicitly
        settings.save_setting("key1", &json!("val1")).await.unwrap();

        // Subsequent calls should still work (table already exists)
        settings.save_setting("key2", &json!("val2")).await.unwrap();

        assert_eq!(
            settings.get_setting("key1").await.unwrap(),
            Some(json!("val1"))
        );
        assert_eq!(
            settings.get_setting("key2").await.unwrap(),
            Some(json!("val2"))
        );
    }
}
