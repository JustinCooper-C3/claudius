//! Semantic memory tier: the project knowledge graph.
//!
//! Semantic memory represents structural knowledge about the codebase and
//! project as a graph of entities (files, functions, classes, modules, APIs,
//! conventions, decisions) connected by typed relations (imports, extends,
//! depends-on, tests, owns, calls).
//!
//! This tier enables the agent to answer structural questions like "what
//! modules depend on this trait?" or "what conventions apply to this domain?"
//! without re-scanning the codebase on every turn.
//!
//! # Async rationale
//!
//! All methods are async — graph operations involve database I/O (SQLite or
//! a dedicated graph store). Entity and relation mutations trigger contradiction
//! detection against existing knowledge.
//!
//! # Send + Sync
//!
//! `SemanticMemoryStore` requires `Send + Sync` for use as
//! `Arc<dyn SemanticMemoryStore>` across async task boundaries in Tokio.
//! The memory router fans out queries to all tier stores concurrently.
//!
//! # Confidence
//!
//! Every entity and relation carries a `Confidence` score. Entities discovered
//! by static analysis get high confidence; those inferred by the model get
//! lower confidence. Stale entities (not seen in recent scans) have their
//! confidence decayed over time.

use serde::{Deserialize, Serialize};
use specta::Type;

use super::types::{Confidence, Contradiction, MemoryHealth};
use crate::core::memory::error::MemoryError;

/// A node in the knowledge graph — a thing the project knows about.
///
/// Entities represent discrete pieces of project knowledge: source files,
/// functions, classes, APIs, conventions, decisions, and dependencies.
/// Custom entity types are supported via `EntityType::Custom`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SemanticEntity {
    /// Unique identifier for this entity.
    pub id: String,
    /// What kind of thing this entity represents.
    pub entity_type: EntityType,
    /// Human-readable name (e.g., file path, function name, convention title).
    pub name: String,
    /// Arbitrary structured attributes (schema depends on entity type).
    #[specta(skip)]
    pub attributes: serde_json::Value,
    /// Confidence in this entity's accuracy and currency.
    pub confidence: Confidence,
    /// When this entity was last updated or confirmed.
    pub last_updated: chrono::DateTime<chrono::Utc>,
}

/// Classification of a semantic entity in the knowledge graph.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum EntityType {
    /// A source file.
    File,
    /// A function or method.
    Function,
    /// A class or struct definition.
    Class,
    /// A module or package.
    Module,
    /// An API endpoint or interface.
    Api,
    /// An external service or system.
    Service,
    /// An architectural or design decision.
    Decision,
    /// A coding convention or naming pattern.
    Convention,
    /// An external dependency (crate, npm package, etc.).
    Dependency,
    /// A project-specific entity type not covered by the above.
    Custom(String),
}

/// An edge in the knowledge graph — a relationship between two entities.
///
/// Relations are directed (source -> target) and typed. Each relation
/// carries a confidence score and optional metadata for context.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SemanticRelation {
    /// Unique identifier for this relation.
    pub id: String,
    /// The source entity ID (from).
    pub source_id: String,
    /// The target entity ID (to).
    pub target_id: String,
    /// What kind of relationship this represents.
    pub relation_type: RelationType,
    /// Confidence in this relation's accuracy.
    pub confidence: Confidence,
    /// Arbitrary structured metadata (e.g., version constraints for DependsOn).
    #[specta(skip)]
    pub metadata: serde_json::Value,
}

/// Classification of a semantic relation in the knowledge graph.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum RelationType {
    /// Source imports or uses target.
    Imports,
    /// Source extends or inherits from target.
    Extends,
    /// Source implements target (trait/interface).
    Implements,
    /// Source depends on target (build dependency).
    DependsOn,
    /// Source tests target.
    Tests,
    /// Source owns or contains target.
    Owns,
    /// Source calls target (runtime invocation).
    Calls,
    /// Source decided target (a decision about something).
    Decided,
    /// A project-specific relation type not covered by the above.
    Custom(String),
}

/// Semantic memory: the project knowledge graph.
///
/// Manages a graph of entities and relations representing structural knowledge
/// about the codebase. Supports graph traversal queries, type-based filtering,
/// and contradiction detection on write.
///
/// # Cancellation
///
/// - `add_entity`: if cancelled, the entity is not persisted (write is atomic)
/// - `add_relation`: if cancelled, the relation is not persisted (write is atomic)
/// - `query_structural`: safe to cancel, read-only graph traversal
/// - `query_by_type`: safe to cancel, read-only query
/// - `detect_contradictions`: safe to cancel, read-only operation
/// - `health`: safe to cancel, read-only aggregation
#[async_trait::async_trait]
pub trait SemanticMemoryStore: Send + Sync {
    /// Add an entity to the knowledge graph, returning its assigned ID.
    ///
    /// Contradiction detection runs automatically before persisting.
    /// If the entity conflicts with existing knowledge (e.g., a function
    /// that was deleted but still recorded), the implementation surfaces
    /// the contradiction.
    async fn add_entity(&self, entity: SemanticEntity) -> Result<String, MemoryError>;

    /// Add a relation between two entities, returning its assigned ID.
    ///
    /// Both source and target entities must exist. Contradiction detection
    /// checks for conflicting relations (e.g., A imports B vs. A does not
    /// use B).
    async fn add_relation(&self, relation: SemanticRelation) -> Result<String, MemoryError>;

    /// Query entities by structural graph traversal.
    ///
    /// Starting from `start_entity_id`, follows edges of the specified
    /// `relation_types` up to `depth` hops. Returns each entity along
    /// with the relations that connect it.
    async fn query_structural(
        &self,
        start_entity_id: &str,
        relation_types: &[RelationType],
        depth: u32,
    ) -> Result<Vec<(SemanticEntity, Vec<SemanticRelation>)>, MemoryError>;

    /// Query entities by type, returning up to `limit` results.
    async fn query_by_type(
        &self,
        entity_type: &EntityType,
        limit: u32,
    ) -> Result<Vec<SemanticEntity>, MemoryError>;

    /// Detect contradictions between a new entity and existing knowledge.
    ///
    /// This is a read-only check — it does not persist anything. Checks
    /// for conflicts in entity attributes, stale overlapping entities,
    /// and incompatible relations.
    async fn detect_contradictions(
        &self,
        entity: &SemanticEntity,
    ) -> Result<Vec<Contradiction>, MemoryError>;

    /// Get health metrics for the semantic memory tier.
    async fn health(&self) -> Result<MemoryHealth, MemoryError>;
}
