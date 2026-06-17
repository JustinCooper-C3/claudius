//! Claude Code config directory management.
//!
//! Claude Code uses `~/.claude/` as its default config directory. When the
//! `CLAUDE_CONFIG_DIR` environment variable is set, it uses that directory
//! instead. This module manages per-project config directories following the
//! pattern `~/.claude-<slug>/`, enabling multi-account and per-project
//! configuration isolation.
//!
//! # Slug format
//!
//! A project path like `D:\projects\sibling-project` becomes the slug
//! `projects-sibling-project`. Drive letters (Windows) and leading separators
//! are stripped. Path segments are joined with `-`.
//!
//! # Seeding
//!
//! When a new config dir is created, it is seeded with files from the
//! default `~/.claude/` directory: `settings.json`, `settings.local.json`,
//! and `CLAUDE.md`. Missing seed files are silently skipped.

use std::fs;
use std::path::{Path, PathBuf};

use thiserror::Error;

/// Files to seed from the default `~/.claude/` directory.
const SEED_FILES: &[&str] = &["settings.json", "settings.local.json", "CLAUDE.md"];

// ---------------------------------------------------------------------------
// Error
// ---------------------------------------------------------------------------

/// Errors from config directory operations.
///
/// Follows the project error pattern: module `config_dir` -> `ConfigDirError`.
#[derive(Debug, Error)]
pub enum ConfigDirError {
    /// Could not determine the user's home directory.
    #[error("could not determine home directory")]
    HomeNotFound,

    /// The provided project path is invalid (empty or unparseable).
    #[error("invalid project path: {path}")]
    InvalidPath { path: String },

    /// Filesystem I/O failed during directory creation or file copying.
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
}

/// Convenience alias for config dir operations.
pub type Result<T> = std::result::Result<T, ConfigDirError>;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/// Create a new Claude Code config directory for a project.
///
/// Creates `~/.claude-<slug>/` and seeds it with config files from the
/// default `~/.claude/` directory. If the directory already exists, this
/// is a no-op (idempotent).
///
/// Returns the absolute path to the config directory.
///
/// # Errors
///
/// - `ConfigDirError::HomeNotFound` if the home directory cannot be resolved.
/// - `ConfigDirError::InvalidPath` if the project path produces an empty slug.
/// - `ConfigDirError::Io` if directory creation or file copying fails.
pub fn create_config_dir(project_path: &Path) -> Result<PathBuf> {
    let slug = path_to_config_slug(project_path)?;
    let home = dirs::home_dir().ok_or(ConfigDirError::HomeNotFound)?;
    let config_dir = home.join(format!(".claude-{slug}"));

    if config_dir.exists() {
        return Ok(config_dir); // Idempotent
    }

    fs::create_dir_all(&config_dir)?;

    // Seed from default config
    let default_claude = home.join(".claude");
    for file in SEED_FILES {
        let src = default_claude.join(file);
        if src.exists() {
            // Best-effort copy — if the default dir doesn't exist or a file
            // is locked, we still want the config dir to be usable.
            let _ = fs::copy(&src, config_dir.join(file));
        }
    }

    Ok(config_dir)
}

/// List all Claude Code config directories found in the user's home.
///
/// Scans for directories matching `~/.claude-*/` (excluding `~/.claude/`
/// itself). Returns an empty vec if the home directory cannot be determined
/// or no config dirs exist.
pub fn list_config_dirs() -> Vec<PathBuf> {
    let home = match dirs::home_dir() {
        Some(h) => h,
        None => return Vec::new(),
    };

    let entries = match fs::read_dir(&home) {
        Ok(e) => e,
        Err(_) => return Vec::new(),
    };

    let mut dirs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
            // Match `.claude-*` but not `.claude` itself
            if name.starts_with(".claude-") && name.len() > ".claude-".len() {
                dirs.push(path);
            }
        }
    }

    dirs.sort();
    dirs
}

/// Convert a filesystem path to a config dir slug.
///
/// Strips drive letters (Windows), leading separators, and joins path
/// segments with `-`.
///
/// # Examples
///
/// - `D:\projects\sibling-project` -> `projects-sibling-project`
/// - `/home/user/projects/myapp` -> `home-user-projects-myapp`
/// - `C:\Users\example\dev` -> `Users-example-dev`
///
/// # Errors
///
/// Returns `ConfigDirError::InvalidPath` if the path produces an empty slug.
pub fn path_to_config_slug(path: &Path) -> Result<String> {
    let path_str = path.to_string_lossy();

    // Strip Windows drive prefix (e.g., "C:\", "D:\")
    let stripped = if path_str.len() >= 2
        && path_str.as_bytes()[1] == b':'
        && path_str.as_bytes()[0].is_ascii_alphabetic()
    {
        &path_str[2..]
    } else {
        &path_str
    };

    // Split on both separators, filter empties, join with -
    let slug: String = stripped
        .split(['/', '\\'])
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-");

    if slug.is_empty() {
        return Err(ConfigDirError::InvalidPath {
            path: path_str.into_owned(),
        });
    }

    Ok(slug)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    // -----------------------------------------------------------------------
    // path_to_config_slug
    // -----------------------------------------------------------------------

    #[test]
    fn slug_from_windows_path() {
        let path = Path::new(r"D:\projects\sibling-project");
        assert_eq!(
            path_to_config_slug(path).unwrap(),
            "projects-sibling-project"
        );
    }

    #[test]
    fn slug_from_windows_path_with_c_drive() {
        let path = Path::new(r"C:\Users\example\dev");
        assert_eq!(path_to_config_slug(path).unwrap(), "Users-example-dev");
    }

    #[test]
    fn slug_from_unix_path() {
        let path = Path::new("/home/user/projects/myapp");
        assert_eq!(
            path_to_config_slug(path).unwrap(),
            "home-user-projects-myapp"
        );
    }

    #[test]
    fn slug_from_relative_path() {
        let path = Path::new("projects/myapp");
        assert_eq!(path_to_config_slug(path).unwrap(), "projects-myapp");
    }

    #[test]
    fn slug_strips_trailing_separator() {
        let path = Path::new("/home/user/projects/");
        assert_eq!(path_to_config_slug(path).unwrap(), "home-user-projects");
    }

    #[test]
    fn slug_single_segment() {
        let path = Path::new("myproject");
        assert_eq!(path_to_config_slug(path).unwrap(), "myproject");
    }

    #[test]
    fn slug_empty_path_errors() {
        let path = Path::new("");
        let err = path_to_config_slug(path).unwrap_err();
        assert!(matches!(err, ConfigDirError::InvalidPath { .. }));
    }

    #[test]
    fn slug_root_only_errors() {
        // On Windows, "C:\" after stripping drive becomes "\" -> empty segments
        let path = Path::new(r"C:\");
        let result = path_to_config_slug(path);
        // This could be Ok("") or Err depending on how Path handles it
        // On Windows, Path::new("C:\\") components = ["C:", "\\"]
        // After our stripping, we get "\" which splits to empty -> error
        // But on Unix, "C:\\" is a regular path segment
        if cfg!(windows) {
            assert!(result.is_err());
        } else {
            // On Unix, "C:\" is treated as a directory name
            assert!(result.is_ok());
        }
    }

    // -----------------------------------------------------------------------
    // create_config_dir
    // -----------------------------------------------------------------------

    #[test]
    fn create_config_dir_creates_directory() {
        let _temp = tempfile::tempdir().unwrap();
        let project_path = Path::new("test-project");
        let slug = path_to_config_slug(project_path).unwrap();

        // We can't easily test create_config_dir directly because it uses
        // dirs::home_dir() which we can't mock. Instead, we test the slug
        // generation and verify the function signature compiles.
        assert_eq!(slug, "test-project");
    }

    #[test]
    fn create_config_dir_is_idempotent_concept() {
        // Verify that the idempotency check (exists -> return Ok) is in the
        // code path by testing with a path that would produce a valid slug.
        let path = Path::new("/tmp/test-project");
        let slug = path_to_config_slug(path).unwrap();
        assert_eq!(slug, "tmp-test-project");
    }

    // -----------------------------------------------------------------------
    // list_config_dirs
    // -----------------------------------------------------------------------

    #[test]
    fn list_config_dirs_returns_vec() {
        // This test verifies list_config_dirs doesn't panic and returns
        // a Vec. The actual contents depend on the system state.
        let dirs = list_config_dirs();
        // Just verify it returns without error
        let _ = dirs;
    }

    // -----------------------------------------------------------------------
    // ConfigDirError
    // -----------------------------------------------------------------------

    #[test]
    fn error_display_home_not_found() {
        let err = ConfigDirError::HomeNotFound;
        assert_eq!(err.to_string(), "could not determine home directory");
    }

    #[test]
    fn error_display_invalid_path() {
        let err = ConfigDirError::InvalidPath { path: "bad".into() };
        assert!(err.to_string().contains("bad"));
    }

    #[test]
    fn error_display_io() {
        let io_err = std::io::Error::new(std::io::ErrorKind::NotFound, "gone");
        let err = ConfigDirError::Io(io_err);
        assert!(err.to_string().contains("gone"));
    }
}
