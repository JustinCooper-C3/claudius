//! Shared memory types used across all three tiers and the memory router.
//!
//! These types form the vocabulary for the entire memory subsystem:
//! confidence scoring, contradiction detection, health monitoring,
//! cross-tier query results, and cross-project sharing configuration.

use serde::{Deserialize, Serialize};
use specta::Type;

/// Confidence score for a memory entry, clamped to the range [0.0, 1.0].
///
/// Values outside the valid range are clamped at construction time —
/// negative values become 0.0, values above 1.0 become 1.0.
/// The inner `f32` is not `pub` to enforce the clamping invariant.
#[derive(Debug, Clone, Copy, PartialOrd, PartialEq, Serialize, Deserialize, Type)]
pub struct Confidence(f32);

impl Confidence {
    /// Create a new confidence score, clamping to [0.0, 1.0].
    pub fn new(value: f32) -> Self {
        Self(value.clamp(0.0, 1.0))
    }

    /// Get the inner value.
    pub fn value(&self) -> f32 {
        self.0
    }
}

/// A contradiction detected when writing to episodic or semantic memory.
///
/// Contradictions are surfaced on write so that the caller can decide
/// whether to proceed, merge, or reject the conflicting entry.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Contradiction {
    /// ID of the existing entry that conflicts.
    pub existing_id: String,
    /// Content of the new entry being written.
    pub new_content: String,
    /// Content of the existing entry that conflicts.
    pub existing_content: String,
    /// How severe the conflict is.
    pub severity: ContradictionSeverity,
}

/// Severity classification for a detected contradiction.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum ContradictionSeverity {
    /// Factual conflict — needs resolution before proceeding.
    Hard,
    /// Potential conflict — may be context-dependent or temporal.
    Soft,
}

/// Health metrics for a single memory tier.
///
/// Used by the memory router's `health()` method to surface per-tier
/// diagnostics to the UI and observability systems.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct MemoryHealth {
    /// Which tier these metrics describe.
    pub tier: MemoryTier,
    /// Total number of entries in this tier.
    pub entry_count: u64,
    /// Total storage size in bytes.
    pub total_size_bytes: u64,
    /// Average staleness of entries in days.
    pub avg_staleness_days: f32,
    /// Number of unresolved contradictions.
    pub contradiction_count: u32,
    /// Average confidence across all entries.
    pub avg_confidence: f32,
    /// Overall health score (0.0 - 1.0), computed from the above metrics.
    pub overall_score: f32,
}

/// The three memory tiers in the Claudius memory architecture.
///
/// - **Working**: current conversation context (volatile, token-bounded)
/// - **Episodic**: session history and extracted events (persistent, time-indexed)
/// - **Semantic**: knowledge graph of entities and relations (persistent, structural)
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum MemoryTier {
    Working,
    Episodic,
    Semantic,
}

/// A ranked result from a cross-tier memory query.
///
/// Returned by `MemoryRouter::query()` — results are ranked by relevance
/// and deduplicated across tiers.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct MemoryResult {
    /// Unique ID of the memory entry.
    pub id: String,
    /// Which tier this result came from.
    pub tier: MemoryTier,
    /// The content of the memory entry.
    pub content: String,
    /// Relevance score for this query (0.0 - 1.0).
    pub relevance_score: f32,
    /// Confidence in the accuracy of this entry.
    pub confidence: Confidence,
    /// Where this entry originated.
    pub source: MemorySource,
    /// When this entry was created or last updated.
    pub timestamp: chrono::DateTime<chrono::Utc>,
}

/// Origin of a memory entry, indicating which tier and context produced it.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum MemorySource {
    /// Extracted from the current working context.
    WorkingContext,
    /// Extracted from a specific session's episodic memory.
    EpisodicSession { session_id: String },
    /// From the semantic knowledge graph.
    SemanticEntity { entity_type: String },
    /// Imported from another project via sharing.
    SharedImport { source_project: String },
}

/// Cross-project memory sharing configuration.
///
/// Sharing is opt-in: `enabled` must be `true` and the `categories` list
/// specifies which types of knowledge are eligible for sharing.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SharingConfig {
    /// Whether sharing is enabled at all.
    pub enabled: bool,
    /// Which categories of knowledge are eligible for sharing.
    pub categories: Vec<SharingCategory>,
}

/// Categories of knowledge that can be shared across projects.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum SharingCategory {
    /// Coding conventions, formatting rules, naming patterns.
    Conventions,
    /// Architectural patterns, design decisions.
    Patterns,
    /// Explicit decisions and their rationale.
    Decisions,
    /// Workflow templates and process knowledge.
    Workflows,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn confidence_clamps_to_valid_range() {
        assert_eq!(Confidence::new(0.5).value(), 0.5);
        assert_eq!(Confidence::new(-0.5).value(), 0.0);
        assert_eq!(Confidence::new(1.5).value(), 1.0);
        assert_eq!(Confidence::new(0.0).value(), 0.0);
        assert_eq!(Confidence::new(1.0).value(), 1.0);
    }

    #[test]
    fn confidence_partial_ord() {
        let low = Confidence::new(0.3);
        let high = Confidence::new(0.9);
        assert!(low < high);
        assert!(high > low);
        assert_eq!(Confidence::new(0.5), Confidence::new(0.5));
    }

    #[test]
    fn contradiction_severity_equality() {
        assert_eq!(ContradictionSeverity::Hard, ContradictionSeverity::Hard);
        assert_ne!(ContradictionSeverity::Hard, ContradictionSeverity::Soft);
    }

    #[test]
    fn memory_tier_equality() {
        assert_eq!(MemoryTier::Working, MemoryTier::Working);
        assert_ne!(MemoryTier::Working, MemoryTier::Episodic);
        assert_ne!(MemoryTier::Episodic, MemoryTier::Semantic);
    }

    #[test]
    fn sharing_config_default_disabled() {
        let config = SharingConfig {
            enabled: false,
            categories: vec![],
        };
        assert!(!config.enabled);
        assert!(config.categories.is_empty());
    }

    #[test]
    fn sharing_config_with_categories() {
        let config = SharingConfig {
            enabled: true,
            categories: vec![SharingCategory::Conventions, SharingCategory::Patterns],
        };
        assert!(config.enabled);
        assert_eq!(config.categories.len(), 2);
        assert!(config.categories.contains(&SharingCategory::Conventions));
    }

    #[test]
    fn confidence_serialization_roundtrip() {
        let confidence = Confidence::new(0.85);
        let json = serde_json::to_string(&confidence).unwrap();
        let deserialized: Confidence = serde_json::from_str(&json).unwrap();
        assert_eq!(confidence, deserialized);
    }

    #[test]
    fn memory_tier_serialization_roundtrip() {
        let tier = MemoryTier::Episodic;
        let json = serde_json::to_string(&tier).unwrap();
        let deserialized: MemoryTier = serde_json::from_str(&json).unwrap();
        assert_eq!(tier, deserialized);
    }
}
