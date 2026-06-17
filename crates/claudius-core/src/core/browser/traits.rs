//! Traits for the browser domain.
//!
//! `ProjectSource` provides read-only access to Claude Code's data.
//! `ProjectRegistry` manages Claudius's own project metadata.
//!
//! Both traits use `#[async_trait]` because they are dyn-dispatched via
//! `Arc<dyn Trait>` and involve filesystem I/O.

use async_trait::async_trait;

use super::error::Result;
use super::types::{
    ConfigDirRecord, Project, ProjectsFile, SessionMessage, SessionMeta, SessionPage,
};

/// Discovers and reads Claude Code projects and sessions from the filesystem.
///
/// This is the read-only side of the browser domain. It discovers projects
/// from Claude Code's data directories, extracts session metadata from JSONL
/// files, and loads full session conversations for preview.
///
/// # Implementations
///
/// - `FsProjectSource`: reads from `~/.claude/` and `~/.claude-*/`
/// - Future: API-backed implementation for web deployments (ADR-009)
///
/// # Thread safety
///
/// Requires `Send + Sync` for use as `Arc<dyn ProjectSource>`.
///
/// # Cancellation
///
/// All methods are read-only and safe to cancel at any point.
#[async_trait]
pub trait ProjectSource: Send + Sync {
    /// Discover all projects from Claude Code's data directories.
    ///
    /// Scans `~/.claude/projects/` for project slug directories and
    /// `~/.claude-*/` for isolated config dirs. Returns a list of
    /// projects with their associated config directories.
    ///
    /// This is an expensive operation (filesystem scanning) and should
    /// be called sparingly (e.g., on app launch, on manual refresh).
    async fn discover_projects(&self) -> Result<Vec<Project>>;

    /// List sessions for a given project (metadata only, no full parse).
    ///
    /// Iterates every `(config_dir, slug)` pair, reads `.jsonl` files, filters
    /// out sessions whose JSONL `cwd` does not canonicalize to `canonical_path`
    /// (logged at `warn`), dedups by session UUID preferring entries from the
    /// default config dir (`is_default = true`), and returns sorted by
    /// `modified_at` descending.
    ///
    /// # Errors
    ///
    /// Returns `Ok(vec![])` when every config dir is unreachable (offline
    /// drives) — does NOT error. Only surfaces errors for unexpected I/O
    /// failures outside of simple path-does-not-exist conditions.
    async fn list_sessions(
        &self,
        canonical_path: &str,
        slugs: &[String],
        config_dirs: &[ConfigDirRecord],
    ) -> Result<Vec<SessionMeta>>;

    /// Load a full session conversation for preview display.
    ///
    /// Parses the JSONL file at `file_path`, filtering out non-displayable
    /// message types (progress, file-history-snapshot, queue-operation) and
    /// deduplicating streaming materialization artifacts.
    ///
    /// # Errors
    ///
    /// Returns `BrowserError::SessionNotFound` if the file does not exist.
    /// Returns `BrowserError::FileRead` if the file cannot be read.
    /// Individual corrupt lines are skipped with a warning (fault-tolerant).
    async fn load_session(&self, session_id: &str, file_path: &str) -> Result<Vec<SessionMessage>>;

    /// Load a paginated slice of a session for preview display.
    ///
    /// Uses tail-based pagination: `offset=0` returns the newest messages.
    /// When both `offset` and `limit` are `None`, returns all messages
    /// (backward-compatible with `load_session`).
    ///
    /// # Errors
    ///
    /// Returns `BrowserError::SessionNotFound` if the file does not exist.
    /// Returns `BrowserError::FileRead` if the file cannot be read.
    async fn load_session_page(
        &self,
        session_id: &str,
        file_path: &str,
        offset: Option<u32>,
        limit: Option<u32>,
    ) -> Result<SessionPage>;

    /// List session IDs for a project without building full `SessionMeta`.
    ///
    /// Lightweight variant of [`list_sessions`](Self::list_sessions) used
    /// for cleanup cascades on archive/delete.
    /// Scans JSONL filenames under each config dir's `projects/<slug>/` and
    /// returns the filename stems (session UUIDs). Does NOT filter by
    /// `cwd`-matches the project's canonical path — this is a
    /// best-effort broad sweep; callers that need precision should use
    /// `list_sessions`.
    ///
    /// Default implementation delegates to `list_sessions` and maps to IDs.
    /// Implementations SHOULD override with a cheaper scan when possible.
    ///
    /// # Errors
    ///
    /// Returns `Ok(vec![])` when every config dir is unreachable.
    async fn list_session_ids_for_project(
        &self,
        canonical_path: &str,
        slugs: &[String],
        config_dirs: &[ConfigDirRecord],
    ) -> Result<Vec<String>> {
        let sessions = self
            .list_sessions(canonical_path, slugs, config_dirs)
            .await?;
        Ok(sessions.into_iter().map(|s| s.id).collect())
    }
}

/// Manages Claudius's own project registry in `~/.claudius/`.
///
/// The registry stores project metadata that Claudius owns: display names,
/// group assignments, sort ordering, and config dir associations. It does
/// NOT store session data (that belongs to Claude Code per ADR-010).
///
/// # Implementations
///
/// - `JsonProjectRegistry`: JSON file storage in `~/.claudius/projects.json`
/// - Future: SQLite or API-backed for web deployments (ADR-009)
///
/// # Thread safety
///
/// Requires `Send + Sync` for use as `Arc<dyn ProjectRegistry>`.
///
/// # Cancellation
///
/// - `load()`: safe to cancel (read-only).
/// - `save()`: uses atomic write (temp file + rename), so partial writes
///   do not corrupt the registry. Safe to cancel but may leave a temp file.
/// - `bootstrap()`: creates directories and empty files. Idempotent.
#[async_trait]
pub trait ProjectRegistry: Send + Sync {
    /// Load the project registry from persistent storage.
    ///
    /// Returns an empty `ProjectsFile` if the registry file
    /// does not exist (first launch scenario).
    async fn load(&self) -> Result<ProjectsFile>;

    /// Save the project registry to persistent storage.
    ///
    /// Uses atomic write (write to temp file, then rename) to prevent
    /// corruption from interrupted writes.
    async fn save(&self, state: &ProjectsFile) -> Result<()>;

    /// Bootstrap the `.claudius/` directory if it does not exist.
    ///
    /// Creates the directory and initializes empty state files.
    /// Idempotent: safe to call multiple times.
    async fn bootstrap(&self) -> Result<()>;
}
