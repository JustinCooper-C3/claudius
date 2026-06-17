//! Workflow engine trait and types.
//!
//! Defines the graph-based DAG execution engine with typed gates, artifacts,
//! pause/resume/rewind semantics, and reusable templates.
//!
//! # Async rationale
//!
//! All `WorkflowEngine` methods are async because they involve persistence
//! (reading/writing workflow state), agent spawning (executing nodes), and
//! potentially model calls (auto gate evaluation). Pure data types are sync.
//!
//! # Send + Sync
//!
//! `WorkflowEngine` is `Send + Sync` because it will be held as
//! `Arc<dyn WorkflowEngine>` and shared across Tauri command handlers
//! and background tasks running on the Tokio runtime.

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::core::workflow::error::WorkflowError;
use crate::shared::id::{NodeId, WorkflowId};

/// Status of a workflow node.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum NodeStatus {
    /// Node has not started yet.
    Pending,
    /// Node is currently executing.
    Running,
    /// Node completed successfully.
    Completed,
    /// Node execution failed with the given error message.
    Failed { error: String },
    /// Node was skipped (e.g., conditional branch not taken).
    Skipped,
    /// Node is paused, awaiting human input or review.
    Paused,
}

/// Gate type controlling node progression.
///
/// Gates determine the handoff semantics between workflow nodes:
/// - **Auto**: agent proceeds without stopping; decision is logged for audit.
/// - **Review**: execution pauses and a human is notified to review before proceeding.
/// - **Manual**: a human performs the work; the node blocks until manually completed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum GateType {
    /// Agent proceeds automatically; decision is logged.
    Auto,
    /// Pause for human review before proceeding.
    Review,
    /// Human performs the work manually.
    Manual,
}

/// A typed artifact produced by a node.
///
/// Artifacts are the primary data-passing mechanism between workflow nodes.
/// Small artifacts store content inline; large artifacts (generated code files)
/// use the `path` field to reference external storage.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Artifact {
    /// Unique identifier for this artifact.
    pub id: String,
    /// The node that produced this artifact.
    pub node_id: NodeId,
    /// What kind of artifact this is.
    pub artifact_type: ArtifactType,
    /// Optional file path for large artifacts stored externally.
    pub path: Option<String>,
    /// Inline content for small artifacts (specs, review reports, etc.).
    pub content: serde_json::Value,
    /// Additional metadata (provenance, timestamps, etc.).
    pub metadata: serde_json::Value,
}

/// The kind of artifact produced by a workflow node.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum ArtifactType {
    /// A specification document.
    Spec,
    /// A design document.
    Design,
    /// Source code or code changes.
    Code,
    /// Test execution results.
    TestResult,
    /// A review report from a persona or human.
    ReviewReport,
    /// Research synthesis output.
    ResearchSynthesis,
    /// Plugin-defined artifact type.
    Custom(String),
}

/// The type of work a workflow node performs.
///
/// Built-in types get exhaustive matching; plugins extend via `Custom`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum NodeType {
    /// An agent executes a task autonomously.
    AgentTask,
    /// A human performs a task (blocks until complete).
    HumanTask,
    /// A review gate where output is evaluated before proceeding.
    ReviewGate,
    /// A research node for exploration and synthesis.
    ResearchNode,
    /// A quality gate enforcing standards or metrics.
    QualityGate,
    /// A manual task assigned to a specific person.
    ManualTask,
    /// Plugin-defined node type. The match arm for this variant
    /// is the natural plugin dispatch point.
    Custom(String),
}

/// A node in the workflow DAG.
///
/// Nodes represent units of work with typed inputs, outputs, and gate semantics.
/// Each node tracks its own status.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct WorkflowNode {
    /// Unique node identifier within this workflow.
    pub id: NodeId,
    /// Human-readable name for this node.
    pub name: String,
    /// What kind of work this node performs.
    pub node_type: NodeType,
    /// Current execution status.
    pub status: NodeStatus,
    /// Gate semantics for progression after this node.
    pub gate_type: GateType,
    /// IDs of artifacts required as input (must be produced by upstream nodes).
    pub input_artifacts: Vec<String>,
    /// Artifacts produced by this node's execution.
    pub output_artifacts: Vec<Artifact>,
    /// Additional metadata (custom properties, plugin data, etc.).
    pub metadata: serde_json::Value,
}

/// An edge in the workflow DAG.
///
/// Edges define execution order and optional conditional branching.
/// When `condition` is `None`, the edge is unconditional (always taken).
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct WorkflowEdge {
    /// The source node ID (upstream).
    pub source: NodeId,
    /// The target node ID (downstream).
    pub target: NodeId,
    /// Optional condition that must be met for this edge to be taken.
    pub condition: Option<EdgeCondition>,
}

/// A condition on a workflow edge for conditional branching.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum EdgeCondition {
    /// Proceed only if the source node's output matches a predicate.
    OutputMatches {
        field: String,
        value: serde_json::Value,
    },
    /// Proceed only if a gate decision was a specific verdict.
    GateVerdict(GateVerdict),
    /// Always proceed (default — explicit variant for serialization clarity).
    Always,
}

/// The result of a gate evaluation.
///
/// Determines whether execution continues, pauses, or is blocked.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum GateVerdict {
    /// Gate passed; execution continues to downstream nodes.
    Proceed,
    /// Gate requires human review; workflow pauses with a reason.
    Pause { reason: String },
    /// Gate blocks execution; the node cannot proceed.
    Block { reason: String },
    /// Gate rejects the node's output; requires rework.
    Reject { reason: String },
}

/// A decision log entry for audit trail.
///
/// Every gate evaluation produces a log entry, capturing the reasoning,
/// confidence, and verdict for traceability and compliance.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct DecisionLogEntry {
    /// Unique identifier for this log entry.
    pub id: String,
    /// The node whose gate was evaluated.
    pub node_id: NodeId,
    /// The type of gate that was evaluated.
    pub gate_type: GateType,
    /// The verdict rendered by the gate.
    pub verdict: GateVerdict,
    /// Human- or agent-readable reasoning for the verdict.
    pub reasoning: String,
    /// Optional confidence score (0.0-1.0) for auto-evaluated gates.
    pub confidence: Option<f32>,
    /// When the decision was made.
    pub timestamp: chrono::DateTime<chrono::Utc>,
}

/// A reusable workflow template.
///
/// Templates capture a proven workflow pattern (node layout + edges) that
/// can be instantiated as new workflows. Templates are immutable once saved;
/// modifications create new templates.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct WorkflowTemplate {
    /// Unique template identifier.
    pub id: String,
    /// Human-readable template name.
    pub name: String,
    /// Description of what this template is for.
    pub description: String,
    /// The template's node definitions (statuses reset on instantiation).
    pub nodes: Vec<WorkflowNode>,
    /// The template's edge definitions.
    pub edges: Vec<WorkflowEdge>,
}

/// The full workflow state.
///
/// Represents a running or completed workflow instance with its current
/// node states, edges, and decision audit log.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Workflow {
    /// Unique workflow identifier.
    pub id: WorkflowId,
    /// Human-readable workflow name.
    pub name: String,
    /// All nodes in the workflow DAG.
    pub nodes: Vec<WorkflowNode>,
    /// All edges defining execution order.
    pub edges: Vec<WorkflowEdge>,
    /// Chronological log of all gate decisions for audit.
    pub decision_log: Vec<DecisionLogEntry>,
    /// When this workflow was created.
    pub created_at: chrono::DateTime<chrono::Utc>,
}

/// Workflow orchestration engine.
///
/// Manages the lifecycle of workflow DAGs: creation, node execution,
/// gate evaluation, pause/resume, rewind, and template management.
///
/// # Async rationale
///
/// All methods are async because they involve:
/// - **Persistence**: reading/writing workflow state to disk or database
/// - **Agent spawning**: `execute_node` may launch agent loops for `AgentTask` nodes
/// - **Model calls**: `evaluate_gate` may invoke models for auto gate evaluation
///
/// # Events emitted
///
/// Implementations should emit the following events via `SystemEvent`:
/// - `SystemEvent::Workflow(WorkflowEvent::GateReached { .. })` — when a gate is encountered
/// - `SystemEvent::Workflow(WorkflowEvent::NodeCompleted { .. })` — when a node finishes
/// - `SystemEvent::Workflow(WorkflowEvent::NodeFailed { .. })` — when a node fails
#[async_trait::async_trait]
pub trait WorkflowEngine: Send + Sync {
    /// Create a new workflow from explicit nodes and edges.
    ///
    /// Validates the graph structure (no cycles, all edge endpoints exist)
    /// before persisting. Returns the initialized workflow with all nodes
    /// in `Pending` status.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel — partially written state is rolled back.
    async fn create_workflow(
        &self,
        name: &str,
        nodes: Vec<WorkflowNode>,
        edges: Vec<WorkflowEdge>,
    ) -> Result<Workflow, WorkflowError>;

    /// Create a workflow from a saved template.
    ///
    /// Instantiates the template's nodes and edges as a new workflow,
    /// resetting all node statuses to `Pending`.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel — partially written state is rolled back.
    async fn create_from_template(
        &self,
        template: &WorkflowTemplate,
        name: &str,
    ) -> Result<Workflow, WorkflowError>;

    /// Execute a specific node in the workflow.
    ///
    /// For `AgentTask` nodes, this spawns an agent loop. For
    /// `HumanTask`/`ManualTask` nodes, this transitions to a waiting state.
    /// Returns the updated node with its new status and any produced
    /// artifacts.
    ///
    /// # Cancellation
    ///
    /// Cancelling mid-execution marks the node as `Failed` with a
    /// cancellation message. Partially produced artifacts are discarded.
    async fn execute_node(
        &self,
        workflow_id: &WorkflowId,
        node_id: &NodeId,
    ) -> Result<WorkflowNode, WorkflowError>;

    /// Evaluate a gate on a node, returning a verdict.
    ///
    /// - **Auto** gates: evaluate programmatically (possibly with a model call),
    ///   log the decision, and return the verdict.
    /// - **Review** gates: pause and notify a human reviewer.
    /// - **Manual** gates: assign to a human and block until completed.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel — no state mutation occurs until the verdict is persisted.
    async fn evaluate_gate(
        &self,
        workflow_id: &WorkflowId,
        node_id: &NodeId,
    ) -> Result<GateVerdict, WorkflowError>;

    /// Pause the entire workflow, preserving all current state.
    ///
    /// Running nodes are allowed to complete their current operation before
    /// the workflow transitions to paused. Emits a pause event.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel — pause is atomic (either fully paused or not).
    async fn pause(&self, workflow_id: &WorkflowId) -> Result<(), WorkflowError>;

    /// Resume a paused workflow, optionally with a modified plan.
    ///
    /// If `modified_nodes` is provided, the specified nodes replace their
    /// counterparts in the workflow (allows plan adjustment during pause).
    /// Execution resumes from the next ready node.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel — resume is atomic (either fully resumed or stays paused).
    async fn resume(
        &self,
        workflow_id: &WorkflowId,
        modified_nodes: Option<Vec<WorkflowNode>>,
    ) -> Result<(), WorkflowError>;

    /// Rewind to a specific node's pre-execution state.
    ///
    /// Resets the target node and all downstream nodes to `Pending`,
    /// discarding their artifacts and decision log entries. Useful for
    /// re-running a portion of the workflow after corrections.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel — rewind is atomic (either fully rewound or unchanged).
    async fn rewind_to_node(
        &self,
        workflow_id: &WorkflowId,
        node_id: &NodeId,
    ) -> Result<(), WorkflowError>;

    /// Save the current workflow as a reusable template.
    ///
    /// Captures the workflow's node layout and edges (without runtime state)
    /// as a named template for future instantiation.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel — template save is atomic.
    async fn save_as_template(
        &self,
        workflow_id: &WorkflowId,
        name: &str,
        description: &str,
    ) -> Result<WorkflowTemplate, WorkflowError>;

    /// Get the current workflow state.
    ///
    /// Returns the full workflow including all nodes, edges, and the
    /// decision audit log.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel — read-only operation.
    async fn get_workflow(&self, workflow_id: &WorkflowId) -> Result<Workflow, WorkflowError>;
}
