//! Cross-tier memory query router.
//!
//! The `MemoryRouter` fans out queries across working, episodic, and semantic
//! tiers, then ranks and deduplicates the results into a unified `Vec<MemoryResult>`.
//! Callers specify which tiers to search, confidence thresholds, tag filters, and
//! entity type filters via `MemoryQuery`.
//!
//! # Async rationale
//!
//! - `query`: async — fans out to multiple tier stores concurrently, each of
//!   which performs I/O (working memory read, SQLite queries, graph traversal)
//! - `health`: async — aggregates health metrics from all three tiers, each
//!   requiring its own I/O call
//!
//! # Send + Sync
//!
//! This trait is used as `Arc<dyn MemoryRouter>` in the composition root and
//! shared across async tasks, so `Send + Sync` bounds are required.

use serde::{Deserialize, Serialize};
use specta::Type;

use super::semantic::EntityType;
use super::types::{Confidence, MemoryHealth, MemoryResult, MemoryTier};
use crate::core::memory::error::MemoryError;

/// A cross-tier memory query specifying what to search and how to filter results.
///
/// The router uses this to decide which tier stores to fan out to, how many
/// results to return, and what quality/relevance thresholds to apply.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct MemoryQuery {
    /// The natural-language query string used for similarity/relevance ranking.
    pub query: String,

    /// Which memory tiers to include in the search.
    ///
    /// An empty vec means "search all tiers." Specifying tiers allows callers
    /// to narrow the search (e.g., only episodic for session history lookups).
    pub tiers: Vec<MemoryTier>,

    /// Maximum number of results to return across all tiers.
    pub limit: u32,

    /// Minimum confidence threshold — results below this are excluded.
    pub min_confidence: Option<Confidence>,

    /// Optional tag filter — only return entries matching any of these tags.
    ///
    /// Applies primarily to the episodic tier; other tiers ignore this field
    /// if tags are not part of their data model.
    pub tags: Option<Vec<String>>,

    /// Optional entity type filter — only return entries matching these types.
    ///
    /// Applies primarily to the semantic tier; other tiers ignore this field
    /// if entity types are not part of their data model.
    #[specta(skip)]
    pub entity_types: Option<Vec<EntityType>>,
}

/// Routes queries across all memory tiers, returning ranked, deduplicated results.
///
/// The router is the primary entry point for memory retrieval in the agent loop.
/// Rather than querying individual tier stores directly, components ask the router
/// for relevant memories and receive a unified, ranked result set.
///
/// # Cancellation
///
/// - `query`: if cancelled mid-flight, any in-progress tier queries are dropped.
///   No state is mutated — all tier queries are read-only. Partial results from
///   completed tier queries are discarded (no partial return on cancellation).
/// - `health`: safe to cancel, read-only aggregation across tiers.
#[async_trait::async_trait]
pub trait MemoryRouter: Send + Sync {
    /// Search the specified tiers and return ranked, deduplicated results.
    ///
    /// Results are ordered by relevance score (descending) and deduplicated
    /// so that the same underlying memory entry does not appear twice even if
    /// it is reachable from multiple tiers.
    async fn query(&self, query: MemoryQuery) -> Result<Vec<MemoryResult>, MemoryError>;

    /// Get aggregated health metrics for every memory tier.
    ///
    /// Returns one `MemoryHealth` entry per tier, regardless of which tiers
    /// are active. Unavailable tiers report zero counts and a 0.0 overall score.
    async fn health(&self) -> Result<Vec<MemoryHealth>, MemoryError>;
}
