//! Error types for the memory subsystem.
//!
//! `MemoryError` covers all failure modes across the three memory tiers
//! and the cross-tier router: storage failures, query failures, embedding
//! generation, contradiction detection, compaction, and tier unavailability.
//!
//! Each error has a `severity()` method returning `ErrorSeverity` for
//! generic retry/abort/escalate logic at system boundaries.

use thiserror::Error;

use crate::core::error::ErrorSeverity;

/// Errors produced by memory subsystem operations.
///
/// Variants map to behavioral categories:
/// - **Fatal**: memory tier is corrupt or unreachable, requires intervention
/// - **Recoverable**: operation can be retried or an alternative exists
/// - **Transient**: temporary I/O or embedding service failure, retry with backoff
#[derive(Debug, Error)]
pub enum MemoryError {
    /// A storage-level failure (disk I/O, database error).
    #[error("storage error: {message}")]
    StorageError {
        message: String,
        #[source]
        source: Option<Box<dyn std::error::Error + Send + Sync>>,
    },

    /// A query could not be executed or returned an error.
    #[error("query failed: {message}")]
    QueryFailed { message: String },

    /// Embedding generation failed (vector search dependency).
    #[error("embedding failed: {message}")]
    EmbeddingFailed { message: String },

    /// A contradiction was detected during a write operation.
    #[error("contradiction detected: {message}")]
    ContradictionDetected { message: String },

    /// Context compaction failed (working memory).
    #[error("compaction failed: {message}")]
    CompactionFailed { message: String },

    /// The requested memory tier is not available (not initialized, disabled).
    #[error("tier unavailable: {tier}")]
    TierUnavailable { tier: String },
}

impl MemoryError {
    /// Classify the error severity for cross-cutting retry/abort logic.
    pub fn severity(&self) -> ErrorSeverity {
        match self {
            Self::StorageError { .. } => ErrorSeverity::Transient,
            Self::QueryFailed { .. } => ErrorSeverity::Recoverable,
            Self::EmbeddingFailed { .. } => ErrorSeverity::Transient,
            Self::ContradictionDetected { .. } => ErrorSeverity::Recoverable,
            Self::CompactionFailed { .. } => ErrorSeverity::Recoverable,
            Self::TierUnavailable { .. } => ErrorSeverity::Fatal,
        }
    }
}

/// Module-level result alias for memory operations.
pub type Result<T> = std::result::Result<T, MemoryError>;
