//! Episodic memory tier: session histories, decision logs, and extracted events.
//!
//! Episodic memory stores time-indexed entries about what happened during agent
//! sessions — decisions made, approaches tried, failures encountered, and
//! session summaries. Entries are promoted from working memory during compaction
//! or explicitly stored by hooks.
//!
//! Supports three query modes: time-range, semantic similarity (vector search),
//! and tag-based filtering. Contradiction detection is required on write to
//! surface conflicts with existing entries before they are persisted.
//!
//! # Async rationale
//!
//! All methods are async — backed by SQLite for persistence and potentially
//! an embedding model for vector similarity search. Every operation involves
//! disk I/O or network calls.
//!
//! # Send + Sync
//!
//! `EpisodicMemoryStore` requires `Send + Sync` for use as
//! `Arc<dyn EpisodicMemoryStore>` across async task boundaries in Tokio.
//! The memory router fans out queries to all tier stores concurrently.
//!
//! # Confidence
//!
//! Every entry carries a `Confidence` score representing how reliable the
//! information is. Entries extracted during compaction inherit confidence
//! from the extraction process; manually stored entries default to high
//! confidence.

use serde::{Deserialize, Serialize};
use specta::Type;

use super::types::{Confidence, Contradiction, MemoryHealth};
use crate::core::memory::error::MemoryError;

/// An episodic memory entry — something that happened during an agent session.
///
/// Each entry is time-stamped, tagged, typed, and carries a confidence score.
/// Entries may optionally include a pre-computed embedding vector for
/// similarity search; if `None`, the implementation generates one on `store()`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct EpisodicEntry {
    /// Unique identifier for this entry.
    pub id: String,
    /// The session that produced this entry.
    pub session_id: String,
    /// The content of the entry (summary text, decision description, etc.).
    pub content: String,
    /// What kind of episodic event this represents.
    pub entry_type: EpisodicEntryType,
    /// Tags for categorical filtering (e.g., "refactor", "auth", "performance").
    pub tags: Vec<String>,
    /// Confidence in the accuracy of this entry.
    pub confidence: Confidence,
    /// When this event occurred.
    pub timestamp: chrono::DateTime<chrono::Utc>,
    /// Pre-computed embedding vector for similarity search.
    /// If `None`, the store implementation generates one during `store()`.
    #[specta(skip)]
    pub embedding: Option<Vec<f32>>,
}

/// Classification of an episodic memory entry.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum EpisodicEntryType {
    /// A summary of an entire session or significant session segment.
    SessionSummary,
    /// A specific decision that was made (what, why, alternatives considered).
    Decision,
    /// A failure or error that occurred, including resolution steps.
    FailureLog,
    /// An approach or strategy that was tried (successful or not).
    Approach,
    /// A record of task delegation between agents or to the user.
    DelegationRecord,
}

/// Episodic memory: session histories and decision logs.
///
/// Stores time-indexed entries about what happened during agent sessions.
/// Supports multiple query modes for retrieval and performs contradiction
/// detection on every write to surface conflicts early.
///
/// # Cancellation
///
/// - `store`: if cancelled, the entry is not persisted (write is atomic)
/// - `query_by_time`: safe to cancel, returns partial results or nothing
/// - `query_by_similarity`: safe to cancel; embedding generation may be wasted
///   but no state is corrupted
/// - `query_by_tags`: safe to cancel, no side effects
/// - `detect_contradictions`: safe to cancel, read-only operation
/// - `health`: safe to cancel, read-only aggregation
#[async_trait::async_trait]
pub trait EpisodicMemoryStore: Send + Sync {
    /// Store a new episodic entry, returning its assigned ID.
    ///
    /// Contradiction detection runs automatically before persisting.
    /// If contradictions are found, they are returned via the error channel
    /// (`MemoryError::ContradictionDetected`) or surfaced to the caller
    /// depending on severity. The implementation decides the policy.
    async fn store(&self, entry: EpisodicEntry) -> Result<String, MemoryError>;

    /// Query entries by time range, ordered by timestamp descending.
    async fn query_by_time(
        &self,
        start: chrono::DateTime<chrono::Utc>,
        end: chrono::DateTime<chrono::Utc>,
        limit: u32,
    ) -> Result<Vec<EpisodicEntry>, MemoryError>;

    /// Query entries by semantic similarity using vector search.
    ///
    /// The `query` string is embedded and compared against stored entry
    /// embeddings. Results are ranked by cosine similarity. An optional
    /// `min_confidence` filter excludes low-confidence entries.
    async fn query_by_similarity(
        &self,
        query: &str,
        limit: u32,
        min_confidence: Option<Confidence>,
    ) -> Result<Vec<EpisodicEntry>, MemoryError>;

    /// Query entries by tags, returning entries matching any of the given tags.
    async fn query_by_tags(
        &self,
        tags: &[String],
        limit: u32,
    ) -> Result<Vec<EpisodicEntry>, MemoryError>;

    /// Detect contradictions between new content and existing entries.
    ///
    /// This is a read-only check — it does not persist anything. Use this
    /// for pre-flight validation before `store()`, or rely on `store()`'s
    /// built-in contradiction detection.
    async fn detect_contradictions(&self, content: &str)
        -> Result<Vec<Contradiction>, MemoryError>;

    /// Get health metrics for the episodic memory tier.
    async fn health(&self) -> Result<MemoryHealth, MemoryError>;
}
