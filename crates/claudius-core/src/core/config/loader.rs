//! Configuration file loading.
//!
//! Loads `ClaudiusConfig` from a TOML file with layered defaults:
//!
//! 1. **Compiled defaults** — all fields have sane defaults via `Default`
//! 2. **Project config** — `{project_dir}/claudius.toml` if present
//!
//! Layers 3 (user config) and 4 (env vars) are deferred to later specs.

use std::path::Path;

use tracing::instrument;

use super::error::{ConfigError, Result};
use super::schema::ClaudiusConfig;

/// Load configuration with layered defaults.
///
/// If `project_dir` is provided and contains a `claudius.toml` file,
/// that file is parsed and merged with compiled defaults (serde handles
/// the merge via `#[serde(default)]` on all fields).
///
/// If `project_dir` is `None` or the file doesn't exist, returns
/// compiled defaults.
///
/// # Errors
///
/// - `ConfigError::IoError` — the file exists but cannot be read
/// - `ConfigError::ParseError` — the file contains invalid TOML
#[instrument(name = "config::load", fields(project_dir = ?project_dir))]
pub fn load_config(project_dir: Option<&Path>) -> Result<ClaudiusConfig> {
    let Some(dir) = project_dir else {
        return Ok(ClaudiusConfig::default());
    };

    let config_path = dir.join("claudius.toml");

    if !config_path.exists() {
        return Ok(ClaudiusConfig::default());
    }

    let content = std::fs::read_to_string(&config_path).map_err(|e| ConfigError::IoError {
        path: config_path.clone(),
        source: e,
    })?;

    let config: ClaudiusConfig = toml::from_str(&content).map_err(|e| ConfigError::ParseError {
        path: config_path,
        source: Box::new(e),
    })?;

    Ok(config)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn load_config_returns_defaults_when_no_dir() {
        let config = load_config(None).unwrap();
        assert_eq!(config.config_version, 1);
        assert_eq!(config.logging.level, "debug");
        assert_eq!(config.logging.format, "pretty");
    }

    #[test]
    fn load_config_returns_defaults_when_file_missing() {
        let dir = tempdir();
        let config = load_config(Some(dir.path())).unwrap();
        assert_eq!(config.config_version, 1);
        assert_eq!(config.logging.level, "debug");
    }

    #[test]
    fn load_config_reads_toml_file() {
        let dir = tempdir();
        let config_path = dir.path().join("claudius.toml");
        fs::write(
            &config_path,
            r#"
config_version = 2

[logging]
level = "info"
format = "json"
"#,
        )
        .unwrap();

        let config = load_config(Some(dir.path())).unwrap();
        assert_eq!(config.config_version, 2);
        assert_eq!(config.logging.level, "info");
        assert_eq!(config.logging.format, "json");
    }

    #[test]
    fn load_config_partial_toml_merges_defaults() {
        let dir = tempdir();
        let config_path = dir.path().join("claudius.toml");
        fs::write(
            &config_path,
            r#"
[logging]
level = "warn"
"#,
        )
        .unwrap();

        let config = load_config(Some(dir.path())).unwrap();
        assert_eq!(config.config_version, 1);
        assert_eq!(config.logging.level, "warn");
        // Unspecified fields keep defaults
        assert_eq!(config.logging.format, "pretty");
    }

    #[test]
    fn load_config_invalid_toml_returns_parse_error() {
        let dir = tempdir();
        let config_path = dir.path().join("claudius.toml");
        fs::write(&config_path, "this is not [[[valid toml!!!").unwrap();

        let result = load_config(Some(dir.path()));
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(matches!(err, ConfigError::ParseError { .. }));
        assert!(err.to_string().contains("claudius.toml"));
    }

    #[test]
    fn load_config_empty_file_returns_defaults() {
        let dir = tempdir();
        let config_path = dir.path().join("claudius.toml");
        fs::write(&config_path, "").unwrap();

        let config = load_config(Some(dir.path())).unwrap();
        assert_eq!(config.config_version, 1);
        assert_eq!(config.logging.level, "debug");
    }

    /// Helper to create a temporary directory that cleans up on drop.
    fn tempdir() -> TempDir {
        TempDir::new()
    }

    struct TempDir(std::path::PathBuf);

    impl TempDir {
        fn new() -> Self {
            let mut path = std::env::temp_dir();
            path.push(format!("claudius-test-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
}
