//! Session management subsystem.
//!
//! Provides session lifecycle management: creation, state persistence,
//! checkpointing, crash recovery, and orphan detection.
//!
//! # Public API
//!
//! - [`SessionManager`] — trait for session lifecycle operations
//! - [`SessionState`] — crash-survivable session state
//! - [`SessionCheckpoint`] — rollback snapshot with optional label
//! - [`SessionSummary`] — three-beat summary (done/decided/next)
//! - [`Badge`] — visual status indicator
//! - [`OrphanedSession`] — orphaned session detected on startup
//! - [`SummaryTrigger`] — what triggered a summary
//! - [`SessionError`] — domain error enum

pub mod error;
pub mod traits;

pub use error::SessionError;
pub use traits::{
    Badge, OrphanedSession, SessionCheckpoint, SessionManager, SessionState, SessionSummary,
    SummaryTrigger,
};
