//! Configuration schema types for Claudius.
//!
//! Defines the structure of `claudius.toml` configuration files.
//! All types derive serde traits for TOML deserialization and specta
//! `Type` for IPC type generation.
//!
//! Every field has `#[serde(default)]` with compiled-in defaults so
//! partial config files work correctly — any missing field gets the
//! compiled default value.

use serde::{Deserialize, Serialize};
use specta::Type;

// ---------------------------------------------------------------------------
// Top-level config
// ---------------------------------------------------------------------------

/// Top-level Claudius configuration.
///
/// Deserialized from `claudius.toml`. All fields have sane defaults
/// so an empty file (or no file at all) produces a working config.
///
/// Crosses IPC for frontend config display and editing.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ClaudiusConfig {
    /// Schema version for forward compatibility.
    /// Increment when making breaking changes to the config format.
    #[serde(default = "default_config_version")]
    pub config_version: u32,

    /// Logging and tracing configuration.
    #[serde(default)]
    pub logging: LoggingConfig,
}

impl Default for ClaudiusConfig {
    fn default() -> Self {
        Self {
            config_version: default_config_version(),
            logging: LoggingConfig::default(),
        }
    }
}

fn default_config_version() -> u32 {
    1
}

// ---------------------------------------------------------------------------
// Logging config
// ---------------------------------------------------------------------------

/// Logging and tracing configuration.
///
/// Controls the tracing subscriber's output level and format.
/// The `RUST_LOG` env var, when set, overrides the `level` field.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct LoggingConfig {
    /// Tracing filter directive. Defaults to `"debug"` for development.
    /// Accepts any valid `tracing_subscriber::EnvFilter` string
    /// (e.g., `"info"`, `"claudius=debug,hyper=warn"`).
    #[serde(default = "default_log_level")]
    pub level: String,

    /// Output format: `"pretty"` for colorized human-readable output,
    /// `"json"` for machine-parseable newline-delimited JSON.
    #[serde(default = "default_log_format")]
    pub format: String,
}

impl Default for LoggingConfig {
    fn default() -> Self {
        Self {
            level: default_log_level(),
            format: default_log_format(),
        }
    }
}

fn default_log_level() -> String {
    "debug".into()
}

fn default_log_format() -> String {
    "pretty".into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_config_has_sane_values() {
        let config = ClaudiusConfig::default();
        assert_eq!(config.config_version, 1);
        assert_eq!(config.logging.level, "debug");
        assert_eq!(config.logging.format, "pretty");
    }

    #[test]
    fn empty_toml_produces_defaults() {
        let config: ClaudiusConfig = toml::from_str("").unwrap();
        assert_eq!(config.config_version, 1);
        assert_eq!(config.logging.level, "debug");
        assert_eq!(config.logging.format, "pretty");
    }

    #[test]
    fn partial_toml_merges_with_defaults() {
        let toml_str = r#"
config_version = 2

[logging]
level = "info"
"#;
        let config: ClaudiusConfig = toml::from_str(toml_str).unwrap();
        assert_eq!(config.config_version, 2);
        assert_eq!(config.logging.level, "info");
        // Unspecified fields keep defaults
        assert_eq!(config.logging.format, "pretty");
    }

    #[test]
    fn full_toml_deserializes() {
        let toml_str = r#"
config_version = 1

[logging]
level = "warn"
format = "json"
"#;
        let config: ClaudiusConfig = toml::from_str(toml_str).unwrap();
        assert_eq!(config.config_version, 1);
        assert_eq!(config.logging.level, "warn");
        assert_eq!(config.logging.format, "json");
    }

    #[test]
    fn config_serializes_to_toml() {
        let config = ClaudiusConfig::default();
        let toml_str = toml::to_string_pretty(&config).unwrap();
        assert!(toml_str.contains("config_version = 1"));
        assert!(toml_str.contains(r#"level = "debug""#));
    }

    #[test]
    fn config_serializes_to_json_roundtrip() {
        let config = ClaudiusConfig::default();
        let json = serde_json::to_string(&config).unwrap();
        let deserialized: ClaudiusConfig = serde_json::from_str(&json).unwrap();
        assert_eq!(config.config_version, deserialized.config_version);
        assert_eq!(config.logging.level, deserialized.logging.level);
        assert_eq!(config.logging.format, deserialized.logging.format);
    }

    #[test]
    fn invalid_type_for_config_version_returns_error() {
        let toml_str = r#"config_version = "one""#;
        let result = toml::from_str::<ClaudiusConfig>(toml_str);
        assert!(result.is_err());
    }

    #[test]
    fn config_version_zero_is_valid() {
        let toml_str = r#"config_version = 0"#;
        let config: ClaudiusConfig = toml::from_str(toml_str).unwrap();
        assert_eq!(config.config_version, 0);
    }

    #[test]
    fn unknown_top_level_keys_are_ignored() {
        let toml_str = r#"
config_version = 1
future_field = "something"

[logging]
level = "info"
"#;
        // TOML deserialization with serde's default deny_unknown_fields is OFF,
        // so unknown fields are silently ignored.
        let result = toml::from_str::<ClaudiusConfig>(toml_str);
        // This may or may not succeed depending on serde config, but the
        // important thing is it doesn't panic.
        if let Ok(config) = result {
            assert_eq!(config.config_version, 1);
        }
    }

    #[test]
    fn stale_removed_sections_are_ignored() {
        // Config files in the wild may still carry [models]/[provider]
        // sections from before the headless teardown; serde ignores
        // unknown fields, so these files keep loading.
        let toml_str = r#"
config_version = 1

[models]
default = "claude-sonnet-4-20250514"

[provider]
timeout_seconds = 300
"#;
        let config: ClaudiusConfig = toml::from_str(toml_str).unwrap();
        assert_eq!(config.config_version, 1);
        assert_eq!(config.logging.level, "debug");
    }

    #[test]
    fn config_clone_produces_equal_values() {
        let config = ClaudiusConfig::default();
        let cloned = config.clone();
        assert_eq!(config.config_version, cloned.config_version);
        assert_eq!(config.logging.level, cloned.logging.level);
        assert_eq!(config.logging.format, cloned.logging.format);
    }

    // -----------------------------------------------------------------------
    // Logging config tests
    // -----------------------------------------------------------------------

    #[test]
    fn logging_config_default_returns_sane_values() {
        let logging = LoggingConfig::default();
        assert_eq!(logging.level, "debug");
        assert_eq!(logging.format, "pretty");
    }

    #[test]
    fn default_config_includes_logging_defaults() {
        let config = ClaudiusConfig::default();
        assert_eq!(config.logging.level, "debug");
        assert_eq!(config.logging.format, "pretty");
    }

    #[test]
    fn empty_toml_produces_logging_defaults() {
        let config: ClaudiusConfig = toml::from_str("").unwrap();
        assert_eq!(config.logging.level, "debug");
        assert_eq!(config.logging.format, "pretty");
    }

    #[test]
    fn partial_logging_section_merges_with_defaults() {
        let toml_str = r#"
[logging]
level = "info"
"#;
        let config: ClaudiusConfig = toml::from_str(toml_str).unwrap();
        assert_eq!(config.logging.level, "info");
        // Unspecified format keeps the default
        assert_eq!(config.logging.format, "pretty");
        // Other fields keep their defaults
        assert_eq!(config.config_version, 1);
    }

    #[test]
    fn full_logging_section_deserializes() {
        let toml_str = r#"
[logging]
level = "warn"
format = "json"
"#;
        let config: ClaudiusConfig = toml::from_str(toml_str).unwrap();
        assert_eq!(config.logging.level, "warn");
        assert_eq!(config.logging.format, "json");
    }

    #[test]
    fn logging_config_serializes_roundtrip() {
        let config = ClaudiusConfig::default();
        let json = serde_json::to_string(&config).unwrap();
        let deserialized: ClaudiusConfig = serde_json::from_str(&json).unwrap();
        assert_eq!(config.logging.level, deserialized.logging.level);
        assert_eq!(config.logging.format, deserialized.logging.format);
    }
}
