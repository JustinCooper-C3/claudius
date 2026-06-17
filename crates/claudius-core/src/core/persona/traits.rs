//! Persona engine trait and supporting types.
//!
//! The persona engine provides composable reasoning lenses for artifact
//! review. Each persona represents a domain expert viewpoint (security
//! reviewer, performance engineer, UX advocate, etc.) that can evaluate
//! artifacts independently. Multiple persona passes feed into a consensus
//! protocol that gates workflow progression.
//!
//! # Async/sync rationale
//!
//! - `execute_pass`: **async** -- makes model API calls to run the persona
//!   prompt against an artifact.
//! - `evaluate_consensus`: **sync** -- pure aggregation over collected passes;
//!   no I/O, no model calls.
//! - `compose`: **sync** -- pure data merging of persona definitions with
//!   priority conflict resolution.
//! - `log_dissent`: **async** -- persists dissent records to storage for audit.
//!
//! # Send + Sync
//!
//! The trait requires `Send + Sync` for use as `Arc<dyn PersonaEngine>`
//! across async task boundaries in Tokio.

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::core::persona::error::PersonaError;
use crate::core::workflow::Artifact;

/// A composable reasoning lens definition.
///
/// Each persona encodes a domain expert's perspective: what they focus on,
/// what they prioritize, what they tend to miss, and how they frame their
/// review. The `prompt_template` is injected into model calls during
/// `execute_pass()`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Persona {
    /// Unique identifier for this persona.
    pub id: String,
    /// Human-readable name (e.g., "Security Reviewer").
    pub name: String,
    /// The domain this persona specializes in (e.g., "security", "performance").
    pub expertise_domain: String,
    /// Ordered priority hierarchy for review focus areas.
    /// First entry is highest priority. Used by `compose()` for conflict
    /// resolution: when two personas conflict, the one whose priority
    /// appears first wins.
    pub priority_hierarchy: Vec<String>,
    /// Specific criteria this persona evaluates against.
    pub review_criteria: Vec<String>,
    /// Known blind spots this persona has. Documented so that persona
    /// composition can compensate by stacking complementary lenses.
    pub blind_spots: Vec<String>,
    /// The prompt template injected into model calls. Supports variable
    /// interpolation for artifact content and context.
    pub prompt_template: String,
}

/// The result of a single persona pass over an artifact.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct PersonaPass {
    /// Unique identifier for this pass.
    pub id: String,
    /// Which persona produced this pass.
    pub persona_id: String,
    /// Which artifact was reviewed.
    pub artifact_id: String,
    /// The persona's overall verdict.
    pub verdict: PersonaVerdict,
    /// Specific findings from the review.
    pub findings: Vec<PersonaFinding>,
    /// Free-form reasoning explaining the verdict.
    pub reasoning: String,
    /// Which model was used for this pass (for audit and cost tracking).
    pub model_used: String,
    /// When this pass was executed.
    pub timestamp: chrono::DateTime<chrono::Utc>,
}

/// A persona's overall verdict on an artifact.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum PersonaVerdict {
    /// The artifact meets this persona's criteria.
    Approve,
    /// The artifact has issues that must be resolved.
    Object,
    /// The persona cannot make a determination (outside expertise, insufficient info).
    Abstain,
}

/// A specific finding from a persona review.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct PersonaFinding {
    /// How severe this finding is.
    pub severity: FindingSeverity,
    /// Description of the finding.
    pub message: String,
    /// Optional location in the artifact (file path, line number, section).
    pub location: Option<String>,
    /// Optional recommendation for addressing the finding.
    pub recommendation: Option<String>,
}

/// Severity level for a persona finding.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum FindingSeverity {
    /// Must be resolved before approval. Blocks consensus.
    Blocker,
    /// Should be addressed but doesn't block approval.
    Warning,
    /// Nice-to-have improvement, purely advisory.
    Suggestion,
}

/// The result of evaluating consensus across multiple persona passes.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ConsensusResult {
    /// All passes that contributed to this consensus.
    pub passes: Vec<PersonaPass>,
    /// How many approvals were required (the N in N-of-M).
    pub required_approvals: u32,
    /// How many approvals were actually received.
    pub actual_approvals: u32,
    /// Passes that objected. Objections block by default.
    pub objections: Vec<PersonaPass>,
    /// The overall consensus verdict.
    pub verdict: ConsensusVerdict,
}

/// The outcome of a consensus evaluation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum ConsensusVerdict {
    /// Sufficient approvals received, no blocking objections.
    Approved,
    /// One or more objections block approval.
    Blocked { reason: String },
    /// Not enough passes to meet the N-of-M threshold.
    InsufficientVotes,
}

/// A record of an overruled persona dissent, preserved for audit.
///
/// When a human or system overrides an objection, the original reasoning
/// is preserved along with the justification for the override. This
/// creates an audit trail for post-hoc review.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct DissentRecord {
    /// The persona pass that was overruled.
    pub persona_pass_id: String,
    /// Why the objection was overridden.
    pub override_reason: String,
    /// Who or what overrode the objection (user ID, system process, etc.).
    pub overridden_by: String,
    /// When the override occurred.
    pub timestamp: chrono::DateTime<chrono::Utc>,
}

/// Persona engine for composable reasoning lenses.
///
/// Manages persona-based artifact review: executing individual passes,
/// evaluating consensus across passes, composing personas, and logging
/// dissent overrides for audit.
///
/// # Cancellation
///
/// - `execute_pass`: If the future is dropped, the in-flight model call
///   is abandoned. No partial state is persisted. Safe to retry.
/// - `log_dissent`: If the future is dropped, the dissent record may not
///   be persisted. Callers should retry on cancellation.
#[async_trait::async_trait]
pub trait PersonaEngine: Send + Sync {
    /// Execute a single persona pass over an artifact.
    ///
    /// The persona's prompt template is combined with the artifact content
    /// and sent to the model. The persona is model-independent: any persona
    /// can run on any model.
    ///
    /// # Async rationale
    /// Makes model API calls over the network.
    ///
    /// # Cancellation
    /// Safe to cancel. No partial state is persisted.
    async fn execute_pass(
        &self,
        persona: &Persona,
        artifact: &Artifact,
    ) -> Result<PersonaPass, PersonaError>;

    /// Evaluate consensus across multiple persona passes.
    ///
    /// Collects N passes and checks whether the configurable N-of-M
    /// approval threshold is met. Objections block by default — any
    /// `Object` verdict prevents `Approved` consensus.
    ///
    /// # Sync rationale
    /// Pure aggregation logic over in-memory data. No I/O.
    fn evaluate_consensus(
        &self,
        passes: &[PersonaPass],
        required_approvals: u32,
    ) -> ConsensusResult;

    /// Compose multiple personas into a single stacked persona.
    ///
    /// Priority conflicts are resolved by order: the first persona in the
    /// slice wins when priority hierarchies conflict. Review criteria and
    /// blind spots are merged (union).
    ///
    /// # Sync rationale
    /// Pure data merging with no I/O.
    fn compose(&self, personas: &[Persona]) -> Result<Persona, PersonaError>;

    /// Log a dissent override for audit purposes.
    ///
    /// Persists a record that an objection was overruled, preserving the
    /// original reasoning and the override justification.
    ///
    /// # Async rationale
    /// Persists to storage (disk I/O).
    ///
    /// # Cancellation
    /// Record may not be persisted if cancelled. Callers should retry.
    async fn log_dissent(&self, dissent: DissentRecord) -> Result<(), PersonaError>;
}
