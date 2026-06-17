//! Settings feature implementations.
//!
//! Concrete implementation of the `Settings` trait from `core::settings`.
//! Currently provides SQLite-backed key-value storage.

pub mod sqlite;

pub use sqlite::SqliteSettings;
