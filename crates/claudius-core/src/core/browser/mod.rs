//! Browser domain: project and session discovery, reading, and registry.
//!
//! This module provides read-only access to Claude Code's on-disk data
//! (session JSONL files, project directories) and manages Claudius's own
//! project registry (grouping, ordering, preferences).
//!
//! The `browser` domain is separate from `session` (active lifecycle management)
//! because it deals with *discovering and reading* existing data, not managing
//! active sessions.

pub mod error;
pub mod path;
pub mod traits;
pub mod types;

// Barrel re-exports
pub use error::{BrowserError, Result};
pub use path::{display_path, drive_root_of, normalize_canonical};
pub use traits::{ProjectRegistry, ProjectSource};
pub use types::{
    compute_project_state, migrate_v2_to_v3, ConfigDir, ConfigDirRecord, GroupRecord, ImageRef,
    Project, ProjectBulkUpdate, ProjectRecord, ProjectState, ProjectsFile, SessionContent,
    SessionContentBlock, SessionMessage, SessionMessageType, SessionMeta, SessionPage, TaskFile,
    DEFAULT_STALE_THRESHOLD_DAYS,
};
