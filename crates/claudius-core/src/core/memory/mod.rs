//! Memory subsystem: three-tier architecture with cross-tier routing.
//!
//! The memory system is organized into three tiers with different storage
//! characteristics, query patterns, and lifecycles:
//!
//! - **Working**: volatile conversation context (token-bounded, in-memory)
//! - **Episodic**: persistent session histories and decision logs (SQLite, time-indexed)
//! - **Semantic**: persistent knowledge graph (SQLite/graph store, structural queries)
//!
//! The `MemoryRouter` provides unified cross-tier queries, returning ranked and
//! deduplicated results.

pub mod episodic;
pub mod error;
pub mod router;
pub mod semantic;
pub mod types;
pub mod working;

// --- Barrel re-exports ---

// types
pub use types::{
    Confidence, Contradiction, ContradictionSeverity, MemoryHealth, MemoryResult, MemorySource,
    MemoryTier, SharingCategory, SharingConfig,
};

// error
pub use error::{MemoryError, Result};

// working memory
pub use working::{
    CompactionResult, ContextHealth, EpisodicExtraction, ExtractionType, WorkingMemoryStore,
};

// episodic memory
pub use episodic::{EpisodicEntry, EpisodicEntryType, EpisodicMemoryStore};

// semantic memory
pub use semantic::{
    EntityType, RelationType, SemanticEntity, SemanticMemoryStore, SemanticRelation,
};

// router
pub use router::{MemoryQuery, MemoryRouter};
