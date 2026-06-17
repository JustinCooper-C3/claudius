//! Tracing subscriber initialization.
//!
//! Configures the global tracing subscriber based on `LoggingConfig`.
//! The subscriber lives in the Tauri app crate only — `claudius-core`
//! uses the `tracing` facade and is agnostic to the collector.
//!
//! Logs are written to both stdout (pretty/json) and a rolling log file
//! at `~/.claudius/logs/claudius.log`.

use std::env;
use std::path::PathBuf;

use tracing_appender::rolling;
use tracing_subscriber::fmt;
use tracing_subscriber::prelude::*;
use tracing_subscriber::EnvFilter;

use claudius_core::core::config::LoggingConfig;

/// A structured log entry emitted by the frontend via `claudius:log:entry` events.
///
/// Deserialized on the Rust side and re-emitted through the tracing subscriber
/// so that frontend and backend logs are unified in a single output stream.
#[derive(Debug, serde::Deserialize)]
pub(crate) struct FrontendLogEntry {
    pub level: String,
    pub module: String,
    pub message: String,
    pub fields: Option<serde_json::Value>,
}

/// Resolve the log directory (`~/.claudius/logs/`), creating it if needed.
fn log_dir() -> Option<PathBuf> {
    let home = dirs::home_dir()?;
    let dir = home.join(".claudius").join("logs");
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir)
}

/// Initialize the global tracing subscriber.
///
/// # Priority
///
/// 1. `RUST_LOG` env var (if set) — highest priority
/// 2. `config.level` — from `[logging]` section in `claudius.toml`
/// 3. Compiled fallback: `"debug"`
///
/// # Format
///
/// - `"pretty"` (default) — colorized human-readable output to stdout
/// - `"json"` — newline-delimited JSON to stdout
///
/// A daily rolling log file is always written to `~/.claudius/logs/claudius.YYYY-MM-DD.log`
/// in plain text format regardless of the stdout format setting.
///
/// Uses `set_global_default` instead of `.init()` to avoid panicking
/// on double-init (e.g., in tests).
pub fn init_tracing(config: &LoggingConfig) {
    let env_filter = if env::var("RUST_LOG").is_ok() {
        EnvFilter::from_default_env()
    } else {
        EnvFilter::try_new(&config.level).unwrap_or_else(|e| {
            eprintln!(
                "invalid logging level '{}': {e}, falling back to debug",
                config.level
            );
            EnvFilter::new("debug")
        })
    };

    // Capture the effective filter string for the startup log message.
    let effective_level = env::var("RUST_LOG").unwrap_or_else(|_| config.level.clone());

    // --- Stdout layer (pretty or json, only one active) ---
    let pretty_layer = fmt::layer()
        .pretty()
        .with_thread_ids(true)
        .with_target(true);

    let json_layer = fmt::layer().json().with_target(true);

    let (pretty_layer, json_layer) = match config.format.as_str() {
        "json" => (None, Some(json_layer)),
        _ => (Some(pretty_layer), None),
    };

    // --- File layer (daily rolling, always plain text) ---
    let file_layer = log_dir().map(|dir| {
        let file_appender = rolling::daily(dir, "claudius.log");
        fmt::layer()
            .with_writer(file_appender)
            .with_ansi(false)
            .with_target(true)
            .with_thread_ids(true)
    });

    let subscriber = tracing_subscriber::registry()
        .with(env_filter)
        .with(pretty_layer)
        .with(json_layer)
        .with(file_layer);

    // Use set_global_default (returns Result) instead of .init() (panics).
    if let Err(e) = tracing::subscriber::set_global_default(subscriber) {
        eprintln!("failed to set global tracing subscriber: {e}");
        return;
    }

    tracing::info!(
        level = %effective_level,
        format = %config.format,
        "tracing initialized"
    );
}
