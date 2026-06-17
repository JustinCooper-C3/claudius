//! Working memory tier: the active context window for agent conversations.
//!
//! Working memory holds the current conversation context (messages, tool results,
//! system prompts) and manages context window pressure through compaction.
//! Compaction extracts significant entries (decisions, failures, conventions) for
//! promotion to episodic memory, ensuring nothing important is lost when the
//! context window overflows.
//!
//! # Async rationale
//!
//! - `get_context`: sync — returns in-memory message list, no I/O
//! - `append`: sync — appends to in-memory buffer, no I/O
//! - `health_score`: sync — computed from cached metrics, pure computation
//! - `compact`: async — may invoke a model for intelligent summarization
//!
//! All sync methods use `&self` with interior mutability (e.g., `RwLock`)
//! assumed at the implementation level. This allows shared access from
//! multiple components without `&mut self`.
//!
//! # Send + Sync
//!
//! `WorkingMemoryStore` requires `Send + Sync` for use as
//! `Arc<dyn WorkingMemoryStore>` across async task boundaries in Tokio.
//! The agent loop and pre-think hooks both access working memory concurrently.

use super::types::Confidence;
use crate::core::agent_loop::Message;
use crate::core::memory::error::MemoryError;

/// Health metrics for the working memory context window.
///
/// Tracks token usage and estimated quality, which degrades as the context
/// window fills up and older messages become increasingly stale.
#[derive(Debug, Clone)]
pub struct ContextHealth {
    /// Current number of tokens in the context window.
    pub total_tokens: u32,
    /// Maximum token capacity before compaction is required.
    pub capacity_tokens: u32,
    /// Context window utilization as a percentage (0.0 - 100.0).
    pub utilization_pct: f32,
    /// Estimated quality of the context (0.0 - 1.0), degrades with size.
    pub estimated_quality: f32,
}

/// Result of a compaction operation on working memory.
///
/// After compaction, the context window is smaller and any significant
/// entries are extracted for promotion to the episodic tier.
#[derive(Debug, Clone)]
pub struct CompactionResult {
    /// Token count before compaction.
    pub tokens_before: u32,
    /// Token count after compaction.
    pub tokens_after: u32,
    /// Number of messages evicted during compaction.
    pub messages_evicted: u32,
    /// Entries extracted during compaction for episodic promotion.
    pub extracted_entries: Vec<EpisodicExtraction>,
}

/// An entry extracted during compaction, to be promoted to episodic memory.
///
/// The agent loop or a post-observe hook is responsible for taking these
/// extractions and calling `EpisodicMemoryStore::store()` to persist them.
#[derive(Debug, Clone)]
pub struct EpisodicExtraction {
    /// The extracted content (summary, decision text, etc.).
    pub content: String,
    /// What kind of knowledge was extracted.
    pub extraction_type: ExtractionType,
    /// Confidence in the extraction's accuracy.
    pub confidence: Confidence,
}

/// Classification of what was extracted during compaction.
///
/// These map to `EpisodicEntryType` variants for promotion.
#[derive(Debug, Clone)]
pub enum ExtractionType {
    /// A decision that was made during the conversation.
    Decision,
    /// A failure or error that occurred and how it was resolved.
    FailureLog,
    /// A coding convention or pattern that was established.
    Convention,
    /// Progress on a specific task.
    TaskProgress,
    /// An architectural fact or constraint discovered.
    ArchitectureFact,
}

/// Working memory: the active context window for a single agent session.
///
/// Manages the conversation history that gets sent to the model on each turn.
/// When the context window approaches capacity, `compact()` intelligently
/// summarizes and evicts older messages while extracting significant entries
/// for episodic promotion (the tier promotion rule).
///
/// # Sync/async method rationale
///
/// All methods are made async via `#[async_trait]` for trait object compatibility.
/// `get_context`, `health_score`, and `append` are logically sync (in-memory
/// operations with no I/O), but are async here because this trait is used as
/// `Arc<dyn WorkingMemoryStore>` and mixing sync/async in a single dyn-dispatched
/// trait adds unnecessary complexity. The overhead of async on these methods is
/// negligible.
///
/// # Cancellation
///
/// - `get_context`: instant return, no cancellation concern
/// - `compact`: if cancelled mid-compaction, the context window is unchanged
///   (compaction writes are atomic — swap the buffer only on success)
/// - `health_score`: instant return, no cancellation concern
/// - `append`: instant return, no cancellation concern
#[async_trait::async_trait]
pub trait WorkingMemoryStore: Send + Sync {
    /// Get the current context for model consumption.
    ///
    /// Returns the full ordered message list that would be sent to the model.
    /// This includes system prompts, conversation history, and any injected
    /// context from hooks.
    async fn get_context(&self) -> Vec<Message>;

    /// Compact the context window, extracting entries for episodic promotion.
    ///
    /// When the context window is near capacity, this method:
    /// 1. Identifies messages that can be summarized or evicted
    /// 2. Extracts significant entries (decisions, failures, conventions)
    /// 3. Replaces verbose history with concise summaries
    /// 4. Returns the extracted entries for episodic tier promotion
    ///
    /// May invoke a model for intelligent summarization (hence async).
    async fn compact(&self) -> Result<CompactionResult, MemoryError>;

    /// Get health metrics for the current context window.
    ///
    /// Returns token usage, capacity utilization, and estimated quality.
    /// Quality degrades as the context fills — a nearly-full context window
    /// means older messages are increasingly stale and may confuse the model.
    async fn health_score(&self) -> ContextHealth;

    /// Append new messages to the context window.
    ///
    /// Messages are added in order. If appending would exceed capacity,
    /// the caller should invoke `compact()` first.
    async fn append(&self, messages: &[Message]);
}
