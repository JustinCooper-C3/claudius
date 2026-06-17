//! Session manager trait and supporting types.
//!
//! The session manager owns the lifecycle of agent sessions: creation,
//! state persistence, checkpointing, crash recovery, and orphan detection.
//! It is the crash-recovery backbone — every piece of state that must
//! survive a process termination lives in `SessionState`.
//!
//! # Async/sync rationale
//!
//! All `SessionManager` methods are **async** because they involve disk I/O
//! (reading/writing session state files, scanning for orphaned sessions).
//!
//! # Send + Sync
//!
//! `SessionManager` requires `Send + Sync` for use as `Arc<dyn SessionManager>`
//! across async task boundaries in Tokio. Session state may be accessed from
//! multiple concurrent agent loops (e.g., parallel workflow nodes).
//!
//! # Persistence contract
//!
//! - `persist_state()` is designed for continuous/debounced persistence.
//!   Implementations should debounce writes (e.g., at most once per 500ms)
//!   to avoid excessive disk I/O while ensuring durability.
//! - State is serialized atomically (write-to-temp + rename) to prevent
//!   corruption from partial writes during crashes.
//! - `version` field enables optimistic concurrency: every mutation
//!   increments the version, and stale writes are rejected.
//!
//! # Crash recovery contract
//!
//! - On startup, `detect_orphans()` scans the state directory for sessions
//!   that were not cleanly shut down (missing shutdown marker or stale lock).
//! - `OrphanedSession.corruption_detected` indicates whether the state file
//!   failed integrity checks (checksum mismatch, parse error).
//! - `recover_session()` attempts to restore from the latest valid state.
//!   If the primary state file is corrupt, it falls back to the most recent
//!   checkpoint. If no valid checkpoint exists, recovery fails with
//!   `SessionError::CorruptionDetected`.

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::core::agent_loop::AgentLoopConfig;
use crate::core::agent_loop::Message;
use crate::core::session::error::SessionError;
use crate::shared::id::SessionId;

// ---------------------------------------------------------------------------
// Session types
// ---------------------------------------------------------------------------

/// Visual status indicator for a session.
///
/// Displayed in the workspace UI to give the user a quick read on what
/// each session is doing. Crosses IPC for frontend rendering.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum Badge {
    /// The session is waiting for user input.
    NeedsInput,
    /// The agent loop is actively running.
    Processing,
    /// The session exists but the agent loop is not running.
    Idle,
    /// The session encountered an unrecoverable error.
    Error,
    /// The session's task has been completed.
    Complete,
}

/// The full state of a session that must survive a crash.
///
/// Every field in this struct is persisted to disk. If a field is not
/// crash-critical, it does not belong here — put it in a transient
/// in-memory struct instead.
///
/// Crosses IPC for frontend session display and state inspection.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SessionState {
    /// Unique identifier for this session.
    pub session_id: SessionId,
    /// The project root this session is operating on.
    pub project_path: String,
    /// Full conversation history (provider-agnostic messages).
    pub conversation_history: Vec<Message>,
    /// Paths of files currently in the session's context window.
    pub file_context: Vec<String>,
    /// Opaque tool state preserved across turns (e.g., tool-specific caches).
    pub tool_state: serde_json::Value,
    /// Description of the currently active task, if any.
    pub active_task: Option<String>,
    /// The most recent three-beat summary.
    pub last_summary: Option<SessionSummary>,
    /// Visual status indicator.
    pub badge: Badge,
    /// Agent loop configuration for this session.
    pub agent_config: AgentLoopConfig,
    /// Per-session account assignment for usage tracking.
    pub account_id: Option<String>,
    /// When the session was created.
    pub created_at: chrono::DateTime<chrono::Utc>,
    /// When the session was last active (last state mutation).
    pub last_active_at: chrono::DateTime<chrono::Utc>,
    /// State version for optimistic concurrency and rollback ordering.
    ///
    /// Incremented on every state mutation. Used by `persist_state()` to
    /// detect concurrent writes and by `rollback_to_checkpoint()` to
    /// validate checkpoint ordering.
    pub version: u64,
}

/// Checkpoint for rollback.
///
/// A snapshot of session state at a specific point in time, optionally
/// labeled for human identification (e.g., "before refactor", "pre-deploy").
///
/// Crosses IPC for frontend checkpoint listing and rollback UI.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SessionCheckpoint {
    /// Unique identifier for this checkpoint.
    pub id: String,
    /// The session this checkpoint belongs to.
    pub session_id: SessionId,
    /// Full state snapshot at checkpoint time.
    pub state_snapshot: SessionState,
    /// When the checkpoint was created.
    pub timestamp: chrono::DateTime<chrono::Utc>,
    /// Optional human-readable label.
    pub label: Option<String>,
}

/// A three-beat session summary: what was done, what was decided, what's next.
///
/// Generated at natural breakpoints (task completion, errors, idle timeouts)
/// to provide continuity across session resumptions.
///
/// Crosses IPC for frontend summary display.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SessionSummary {
    /// What was accomplished.
    pub done: String,
    /// What decisions were made.
    pub decided: String,
    /// What should happen next.
    pub next: String,
    /// When the summary was generated.
    pub timestamp: chrono::DateTime<chrono::Utc>,
    /// What triggered summary generation.
    pub trigger: SummaryTrigger,
}

/// What triggered a session summary.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum SummaryTrigger {
    /// A task completed successfully.
    TaskComplete,
    /// The user explicitly requested a summary.
    UserPrompt,
    /// An error occurred and the session paused.
    Error,
    /// The session was idle for too long.
    IdleTimeout,
    /// Manual summary (e.g., from a hook or plugin).
    Manual,
    /// A checkpoint was created.
    Checkpoint,
}

/// An orphaned session detected on startup.
///
/// Produced by `detect_orphans()` when scanning for sessions that were
/// not cleanly shut down. The `corruption_detected` flag indicates whether
/// the state file failed integrity checks.
#[derive(Debug, Clone)]
pub struct OrphanedSession {
    /// The session ID of the orphaned session.
    pub session_id: SessionId,
    /// The last known state (may be partially corrupt).
    pub state: SessionState,
    /// When the session was last active before the crash.
    pub last_active: chrono::DateTime<chrono::Utc>,
    /// Whether the state file failed integrity checks.
    pub corruption_detected: bool,
}

// ---------------------------------------------------------------------------
// SessionManager trait
// ---------------------------------------------------------------------------

/// Session lifecycle management.
///
/// Manages the full lifecycle of agent sessions: creation, state persistence,
/// checkpointing, crash recovery, and orphan detection. The session manager
/// is the single source of truth for session state durability.
///
/// # Events emitted
///
/// Implementations must emit the following events via the system event bus:
///
/// - `SystemEvent::Session(SessionEvent::StateChanged { session_id })` —
///   after every successful `persist_state()` call.
/// - `SystemEvent::Session(SessionEvent::CheckpointReached { session_id, checkpoint_id })` —
///   after every successful `create_checkpoint()` call.
///
/// # Cancellation
///
/// - `create_session`: dropping is safe — no partial state is written.
///   The session directory is created atomically.
/// - `persist_state`: dropping may leave a temporary file on disk.
///   Implementations should clean up temp files on next persist call.
/// - `create_checkpoint`: dropping is safe — checkpoint writes are atomic
///   (write-to-temp + rename). A partial checkpoint will not be visible.
/// - `detect_orphans`: dropping is safe — read-only directory scan.
/// - `recover_session`: dropping may leave the session in an orphaned state.
///   The session can be recovered again on next startup.
/// - `rollback_to_checkpoint`: dropping is safe if the implementation uses
///   atomic state replacement. The session remains at its current version.
/// - `get_state`: dropping is safe — read-only operation.
/// - `list_checkpoints`: dropping is safe — read-only operation.
/// - `list_sessions`: dropping is safe — read-only operation.
#[async_trait::async_trait]
pub trait SessionManager: Send + Sync {
    /// Create a new session for a project.
    ///
    /// Initializes a fresh `SessionState` with the given project path and
    /// agent configuration. The session is persisted immediately.
    ///
    /// # Events
    /// Emits `SessionEvent::StateChanged` on success.
    async fn create_session(
        &self,
        project_path: &str,
        config: AgentLoopConfig,
    ) -> Result<SessionState, SessionError>;

    /// Persist the current session state to durable storage.
    ///
    /// Designed for continuous/debounced calling — implementations should
    /// coalesce rapid successive calls. Uses atomic write (temp + rename)
    /// to prevent corruption.
    ///
    /// # Events
    /// Emits `SessionEvent::StateChanged` on success.
    ///
    /// # Errors
    /// Returns `SessionError::VersionConflict` if the state's version is
    /// stale (another writer incremented it).
    async fn persist_state(&self, state: &SessionState) -> Result<(), SessionError>;

    /// Create an explicit checkpoint for rollback.
    ///
    /// Snapshots the current session state with an optional human-readable
    /// label. Checkpoints are stored independently from the live state file.
    ///
    /// # Events
    /// Emits `SessionEvent::CheckpointReached` on success.
    async fn create_checkpoint(
        &self,
        session_id: &SessionId,
        label: Option<&str>,
    ) -> Result<SessionCheckpoint, SessionError>;

    /// Detect orphaned sessions from a previous crash.
    ///
    /// Scans the session state directory for sessions that were not cleanly
    /// shut down. Returns all orphaned sessions with corruption status.
    async fn detect_orphans(&self) -> Result<Vec<OrphanedSession>, SessionError>;

    /// Recover a session from an orphaned state.
    ///
    /// Attempts to restore the session from its last valid state. If the
    /// primary state file is corrupt, falls back to the most recent valid
    /// checkpoint. Clears the orphan marker on success.
    ///
    /// # Errors
    /// Returns `SessionError::CorruptionDetected` if no valid state or
    /// checkpoint can be found.
    async fn recover_session(&self, session_id: &SessionId) -> Result<SessionState, SessionError>;

    /// Rollback to a previous checkpoint.
    ///
    /// Replaces the current session state with the checkpoint's snapshot.
    /// The state version is incremented (not reverted) to maintain
    /// monotonicity.
    ///
    /// # Events
    /// Emits `SessionEvent::StateChanged` on success.
    ///
    /// # Errors
    /// Returns `SessionError::CheckpointNotFound` if the checkpoint ID
    /// does not exist for this session.
    async fn rollback_to_checkpoint(
        &self,
        session_id: &SessionId,
        checkpoint_id: &str,
    ) -> Result<SessionState, SessionError>;

    /// Get current session state.
    ///
    /// Reads the latest persisted state from storage.
    async fn get_state(&self, session_id: &SessionId) -> Result<SessionState, SessionError>;

    /// List all checkpoints for a session, ordered by timestamp.
    async fn list_checkpoints(
        &self,
        session_id: &SessionId,
    ) -> Result<Vec<SessionCheckpoint>, SessionError>;

    /// List all active sessions for workspace UI enumeration.
    async fn list_sessions(&self) -> Result<Vec<SessionState>, SessionError>;
}
