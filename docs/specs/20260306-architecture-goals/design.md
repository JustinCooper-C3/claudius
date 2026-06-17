# Design: Architecture Goals & Basics

## Technical Approach

Claudius is built on a **trait-first, contracts-before-implementation** philosophy. This spec produces the Rust trait definitions, supporting types, error hierarchy, and architecture documentation that every future implementation spec builds against. No concrete implementations, no business logic -- just the compiler-enforced contracts that make Claudius a platform.

**Core principles:**

1. **Trait boundaries are system boundaries.** Each subsystem is defined by one or more traits. Dependencies between subsystems are expressed as trait bounds on constructor parameters. The compiler enforces the contracts.
2. **Async by default for I/O, sync for computation.** Model calls, tool invocations, disk I/O, MCP network calls, and memory queries are async. Pure computation (routing decisions, schema validation, persona composition) is sync. Native async traits everywhere; `#[async_trait]` only for `dyn` dispatch.
3. **Send + Sync by default.** All trait objects are `Send + Sync` unless proven unnecessary. In async Rust with Tokio, you almost always need `Send` across `.await` points. Starting strict and relaxing is backwards-compatible.
4. **Typed errors, never panics.** Every trait method returns `Result<T, E>` with typed error enums. Panics are reserved for invariant violations (bugs), never for expected error cases.
5. **Events over callbacks.** Subsystem communication uses a typed `SystemEvent` enum over dual channels: `mpsc` for critical events (guaranteed delivery) and `broadcast` for informational events (fire-and-forget). Exhaustive pattern matching catches missing handlers at compile time.
6. **Hooks for cross-cutting concerns.** Individual hook traits (`PreThinkHook`, `PostActHook`, `PostObserveHook`) composed via a `HookRegistry`. Each hook is a single-method trait -- tiny, testable, zero ceremony.

---

## System Architecture Diagram

```
                              User Input
                                  |
                                  v
                        +------------------+
                        |  SessionManager  |
                        |  (lifecycle,     |----> SystemEvent::Session(...)
                        |   persistence,   |
                        |   recovery)      |
                        +--------+---------+
                                 |
              +------------------+------------------+
              |                                     |
    +---------v----------+               +----------v---------+
    |    AgentLoop       |               | WorkflowEngine     |
    |  (TAOR cycle,      |               | (DAG execution,    |
    |   hook dispatch)   |               |  gates, artifacts, |
    |                    |               |  templates)        |
    +--+-----+-----+----+               +----+-----+---------+
       |     |     |                         |     |
       |     |     |                         |     |
  +----v-+ +-v----+ +--v-------+    +-------v-+ +-v-----------+
  |Model | |Tool  | |HookReg  |    |Persona  | |Spec Compiler|
  |Router| |Disp. | |(pre/post|    |Engine   | |(future)     |
  +------+ +--+---+ | hooks)  |    +---------+ +-------------+
               |     +---------+
          +----v---------+
          | MCP Layer    |
          | (client,     |
          |  server,     |
          |  registry)   |
          +--------------+

  Cross-cutting (injected into all subsystems):
  +----------------+    +----------------+    +----------------+
  |   Tracer       |    |   Metrics      |    |  EventBus      |
  | (spans, events)|    | (counters,     |    | (broadcast     |
  |                |    |  histograms)   |    |  channel)      |
  +----------------+    +----------------+    +----------------+

  Storage layer (behind traits, concrete impl deferred):
  +-------------------+  +-------------------+  +-------------------+
  | WorkingMemory     |  | EpisodicMemory    |  | SemanticMemory    |
  | Store             |  | Store             |  | Store             |
  +-------------------+  +-------------------+  +-------------------+
              \                   |                   /
               +------------------+-----------------+
                          MemoryRouter

  Extension layer (contracts only, runtime deferred):
  +-------------------+
  | PluginHost        |
  | (manifest,        |
  |  lifecycle,       |
  |  extension points)|
  +-------------------+
```

**Data flow (runtime):**

```
User Input -> SessionManager -> AgentLoop
                                    |
                              [PreThinkHooks: persona injection, context assembly]
                                    |
                              [Think] -> ModelRouter -> LLM API (async)
                                    |
                              [Act] -> ToolDispatcher -> McpClient / local tools (async)
                                    |
                              [PostActHooks: circuit breaker, observability]
                                    |
                              [Observe] -> process result, update working memory
                                    |
                              [PostObserveHooks: memory extraction, summarization]
                                    |
                              [should_continue?] -> loop or terminate
                                    |
                              Tracer -----> spans, events, metrics
                              EventBus ---> SystemEvent broadcast

WorkflowEngine -> next WorkflowNode -> spawn AgentLoop (above)
                      |
                [Gate Check] -> auto: proceed / review: pause / manual: assign
```

---

## Trait Definitions

### 1. Agent Loop (`src-tauri/src/core/agent_loop/traits.rs`)

The thin core. ~50 lines of orchestration logic. All intelligence lives in hooks, model selection, and tool dispatch -- not here.

```rust
use crate::core::agent_loop::error::AgentLoopError;
use crate::core::model_router::ModelConfig;
use crate::core::hooks::HookRegistry;

/// A single message in the conversation, generic over provider format.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct Message {
    pub role: MessageRole,
    pub content: MessageContent,
    pub metadata: MessageMetadata,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum MessageRole {
    System,
    User,
    Assistant,
    Tool { tool_call_id: String },
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum MessageContent {
    Text(String),
    ToolUse(Vec<ToolUseRequest>),
    ToolResult(ToolResultContent),
    Mixed(Vec<ContentBlock>),
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ContentBlock {
    pub kind: ContentBlockKind,
    pub text: Option<String>,
    pub tool_use: Option<ToolUseRequest>,
    pub tool_result: Option<ToolResultContent>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum ContentBlockKind {
    Text,
    ToolUse,
    ToolResult,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ToolUseRequest {
    pub id: String,
    pub name: String,
    pub input: serde_json::Value,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ToolResultContent {
    pub tool_call_id: String,
    pub output: serde_json::Value,
    pub is_error: bool,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MessageMetadata {
    pub timestamp: chrono::DateTime<chrono::Utc>,
    pub token_count: Option<u32>,
    pub model: Option<String>,
}

/// The result of a single think step.
#[derive(Debug, Clone)]
pub struct ThinkResult {
    pub response: Message,
    pub tool_requests: Vec<ToolUseRequest>,
    pub stop_reason: StopReason,
    pub usage: TokenUsage,
}

#[derive(Debug, Clone)]
pub enum StopReason {
    EndTurn,
    ToolUse,
    MaxTokens,
    StopSequence,
}

#[derive(Debug, Clone, Default)]
pub struct TokenUsage {
    pub input_tokens: u32,
    pub output_tokens: u32,
    pub cache_read_tokens: Option<u32>,
    pub cache_write_tokens: Option<u32>,
}

/// The result of executing tool calls.
#[derive(Debug, Clone)]
pub struct ActResult {
    pub tool_results: Vec<ToolResultContent>,
    pub side_effects: Vec<SideEffect>,
}

#[derive(Debug, Clone)]
pub enum SideEffect {
    FileModified { path: String },
    FileCreated { path: String },
    FileDeleted { path: String },
    CommandExecuted { command: String, exit_code: i32 },
    McpToolInvoked { server: String, tool: String },
}

/// The result of processing observations.
#[derive(Debug, Clone)]
pub struct ObserveResult {
    pub messages_to_append: Vec<Message>,
    pub context_updates: Vec<ContextUpdate>,
}

#[derive(Debug, Clone)]
pub enum ContextUpdate {
    FileChanged { path: String },
    ErrorOccurred { message: String },
    TaskProgress { description: String },
}

/// Whether the loop should continue.
#[derive(Debug, Clone)]
pub struct ContinueDecision {
    pub should_continue: bool,
    pub reason: ContinueReason,
}

#[derive(Debug, Clone)]
pub enum ContinueReason {
    ToolCallsPending,
    ConversationContinues,
    TaskComplete,
    ErrorTermination(String),
    CircuitBreakerTripped(String),
    UserAborted,
    MaxTurnsReached,
}

/// Configuration for an agent loop instance.
#[derive(Debug, Clone)]
pub struct AgentLoopConfig {
    pub max_turns: u32,
    pub max_consecutive_errors: u32,
    pub model_config: ModelConfig,
    pub system_prompt: String,
}

/// The core agent loop trait. Orchestrates the TAOR cycle.
///
/// The loop does NOT own model selection (that's `ModelRouter`) or tool
/// dispatch (that's `ToolDispatcher`). It coordinates the cycle and
/// delegates to hooks for cross-cutting concerns.
///
/// # Async rationale
/// - `run`: async -- orchestrates I/O-bound think/act/observe
/// - `think`: async -- makes model API calls
/// - `act`: async -- executes tools (disk, network, MCP)
/// - `observe`: async -- may query memory
/// - `should_continue`: sync -- pure decision logic
#[async_trait::async_trait]
pub trait AgentLoop: Send + Sync {
    /// Run the full TAOR cycle until completion or termination.
    async fn run(
        &self,
        messages: Vec<Message>,
        config: AgentLoopConfig,
    ) -> Result<AgentLoopOutcome, AgentLoopError>;

    /// Single think step: send messages to the model, get response.
    async fn think(
        &self,
        messages: &[Message],
        config: &ModelConfig,
    ) -> Result<ThinkResult, AgentLoopError>;

    /// Execute tool calls requested by the model.
    async fn act(
        &self,
        tool_requests: &[ToolUseRequest],
    ) -> Result<ActResult, AgentLoopError>;

    /// Process the results of tool execution, update context.
    async fn observe(
        &self,
        act_result: &ActResult,
        messages: &[Message],
    ) -> Result<ObserveResult, AgentLoopError>;

    /// Decide whether the loop should continue. Sync -- pure logic.
    fn should_continue(
        &self,
        think_result: &ThinkResult,
        turn_count: u32,
        config: &AgentLoopConfig,
    ) -> ContinueDecision;
}

/// The final outcome of an agent loop execution.
#[derive(Debug, Clone)]
pub struct AgentLoopOutcome {
    pub messages: Vec<Message>,
    pub total_turns: u32,
    pub total_usage: TokenUsage,
    pub termination_reason: ContinueReason,
    pub side_effects: Vec<SideEffect>,
}
```

### 2. Tool Dispatcher (`src-tauri/src/core/agent_loop/traits.rs`)

Separated from the agent loop. The loop calls `dispatch`, the dispatcher resolves the tool (local or MCP) and executes.

```rust
use crate::core::agent_loop::{ToolUseRequest, ToolResultContent};
use crate::core::agent_loop::error::ToolError;

/// A registered tool definition.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ToolDefinition {
    pub name: String,
    pub description: String,
    pub input_schema: serde_json::Value, // JSON Schema
    pub source: ToolSource,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum ToolSource {
    /// Built-in tool registered via DI.
    Local,
    /// Discovered from an MCP server.
    Mcp { server_uri: String },
}

/// Dispatches tool calls to their handlers.
///
/// # Async rationale
/// - `dispatch`: async -- tool execution involves I/O (disk, network, process)
/// - `list_tools`: sync -- returns cached registry contents
#[async_trait::async_trait]
pub trait ToolDispatcher: Send + Sync {
    /// Execute a single tool call.
    async fn dispatch(
        &self,
        request: &ToolUseRequest,
    ) -> Result<ToolResultContent, ToolError>;

    /// List all available tools (local + MCP-discovered).
    fn list_tools(&self) -> Vec<ToolDefinition>;
}
```

### 3. Session Manager (`src-tauri/src/core/session/traits.rs`)

Lifecycle management for conversations. Continuous persistence, crash recovery, checkpoint rollback.

```rust
use crate::core::agent_loop::{Message, AgentLoopConfig};
use crate::core::session::error::SessionError;
use crate::shared::id::SessionId;

// SessionId is defined in crate::shared::id

/// Visual status indicator for a session.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum Badge {
    NeedsInput,
    Processing,
    Idle,
    Error,
    Complete,
}

/// The full state of a session that must survive a crash.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SessionState {
    pub session_id: SessionId,
    pub project_path: String,
    pub conversation_history: Vec<Message>,
    pub file_context: Vec<String>,       // paths of files in context
    pub tool_state: serde_json::Value,    // opaque tool state
    pub active_task: Option<String>,
    pub last_summary: Option<SessionSummary>,
    pub badge: Badge,
    pub agent_config: AgentLoopConfig,
    /// Per-session account assignment for usage tracking.
    pub account_id: Option<String>,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub last_active_at: chrono::DateTime<chrono::Utc>,
    pub version: u64,                     // state version for rollback
}

/// Checkpoint for rollback.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SessionCheckpoint {
    pub id: String,
    pub session_id: SessionId,
    pub state_snapshot: SessionState,
    pub timestamp: chrono::DateTime<chrono::Utc>,
    pub label: Option<String>,
}

/// A three-beat session summary.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SessionSummary {
    pub done: String,
    pub decided: String,
    pub next: String,
    pub timestamp: chrono::DateTime<chrono::Utc>,
    pub trigger: SummaryTrigger,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum SummaryTrigger {
    TaskComplete,
    UserPrompt,
    Error,
    IdleTimeout,
    Manual,
    Checkpoint,
}

/// An orphaned session detected on startup.
#[derive(Debug, Clone)]
pub struct OrphanedSession {
    pub session_id: SessionId,
    pub state: SessionState,
    pub last_active: chrono::DateTime<chrono::Utc>,
    pub corruption_detected: bool,
}

/// Session lifecycle management.
///
/// # Async rationale
/// - create/persist/recover: async -- disk I/O
/// - detect_orphans: async -- scans state directory
///
/// # Events emitted
/// - `SystemEvent::Session(SessionEvent::StateChanged { session_id })`
/// - `SystemEvent::Session(SessionEvent::CheckpointReached { session_id, checkpoint_id })`
#[async_trait::async_trait]
pub trait SessionManager: Send + Sync {
    /// Create a new session for a project.
    async fn create_session(
        &self,
        project_path: &str,
        config: AgentLoopConfig,
    ) -> Result<SessionState, SessionError>;

    /// Persist the current session state (debounced, continuous).
    async fn persist_state(
        &self,
        state: &SessionState,
    ) -> Result<(), SessionError>;

    /// Create an explicit checkpoint for rollback.
    async fn create_checkpoint(
        &self,
        session_id: &SessionId,
        label: Option<&str>,
    ) -> Result<SessionCheckpoint, SessionError>;

    /// Detect orphaned sessions from a previous crash.
    async fn detect_orphans(&self) -> Result<Vec<OrphanedSession>, SessionError>;

    /// Recover a session from an orphaned state.
    async fn recover_session(
        &self,
        session_id: &SessionId,
    ) -> Result<SessionState, SessionError>;

    /// Rollback to a previous checkpoint.
    async fn rollback_to_checkpoint(
        &self,
        session_id: &SessionId,
        checkpoint_id: &str,
    ) -> Result<SessionState, SessionError>;

    /// Get current session state.
    async fn get_state(
        &self,
        session_id: &SessionId,
    ) -> Result<SessionState, SessionError>;

    /// List all checkpoints for a session.
    async fn list_checkpoints(
        &self,
        session_id: &SessionId,
    ) -> Result<Vec<SessionCheckpoint>, SessionError>;

    /// List all active sessions (for workspace UI enumeration)
    async fn list_sessions(&self) -> Result<Vec<SessionState>, SessionError>;
}
```

### 4. Workflow Engine (`src-tauri/src/core/workflow/traits.rs`)

Graph-based state machine for DAG execution with typed gates, artifacts, and pause/resume/rewind.

```rust
use crate::core::workflow::error::WorkflowError;
use crate::core::model_router::ModelConfig;
use crate::shared::id::{WorkflowId, NodeId};

// WorkflowId and NodeId are defined in crate::shared::id

/// Status of a workflow node.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum NodeStatus {
    Pending,
    Running,
    Completed,
    Failed { error: String },
    Skipped,
    Paused,
}

/// Gate type controlling node progression.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum GateType {
    /// Agent proceeds automatically; decision is logged.
    Auto,
    /// Pause for human review before proceeding.
    Review,
    /// Human performs the work manually.
    Manual,
}

/// A typed artifact produced by a node.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct Artifact {
    pub id: String,
    pub node_id: NodeId,
    pub artifact_type: ArtifactType,
    pub path: Option<String>,
    pub content: serde_json::Value,
    pub metadata: serde_json::Value,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum ArtifactType {
    Spec,
    Design,
    Code,
    TestResult,
    ReviewReport,
    ResearchSynthesis,
    Custom(String),
}

/// The type of work a workflow node performs.
/// Built-in types get exhaustive matching; plugins extend via `Custom`.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq)]
pub enum NodeType {
    AgentTask,
    HumanTask,
    ReviewGate,
    ResearchNode,
    QualityGate,
    ManualTask,
    /// Plugin-defined node types. The match arm for this variant
    /// is the natural plugin dispatch point.
    Custom(String),
}

/// A node in the workflow DAG.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct WorkflowNode {
    pub id: NodeId,
    pub name: String,
    pub node_type: NodeType,
    pub status: NodeStatus,
    pub gate_type: GateType,
    pub agent_config: Option<ModelConfig>,
    pub input_artifacts: Vec<String>,   // artifact IDs
    pub output_artifacts: Vec<Artifact>,
    pub metadata: serde_json::Value,
}

/// An edge in the workflow DAG.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct WorkflowEdge {
    pub source: NodeId,
    pub target: NodeId,
    pub condition: Option<EdgeCondition>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum EdgeCondition {
    /// Proceed only if the source node's output matches a predicate.
    OutputMatches { field: String, value: serde_json::Value },
    /// Proceed only if a gate decision was a specific verdict.
    GateVerdict(GateVerdict),
    /// Always proceed (default).
    Always,
}

/// The result of a gate evaluation.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum GateVerdict {
    Proceed,
    Pause { reason: String },
    Block { reason: String },
    Reject { reason: String },
}

/// A decision log entry for audit.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct DecisionLogEntry {
    pub id: String,
    pub node_id: NodeId,
    pub gate_type: GateType,
    pub verdict: GateVerdict,
    pub reasoning: String,
    pub confidence: Option<f32>,
    pub timestamp: chrono::DateTime<chrono::Utc>,
}

/// A reusable workflow template.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct WorkflowTemplate {
    pub id: String,
    pub name: String,
    pub description: String,
    pub nodes: Vec<WorkflowNode>,
    pub edges: Vec<WorkflowEdge>,
}

/// The full workflow state.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct Workflow {
    pub id: WorkflowId,
    pub name: String,
    pub nodes: Vec<WorkflowNode>,
    pub edges: Vec<WorkflowEdge>,
    pub decision_log: Vec<DecisionLogEntry>,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

/// Workflow orchestration engine.
///
/// # Async rationale
/// - create/execute/pause/resume/rewind: async -- involves persistence and agent spawning
/// - evaluate_gate: async -- may involve model calls for auto gates
///
/// # Events emitted
/// - `SystemEvent::Workflow(WorkflowEvent::GateReached { .. })`
/// - `SystemEvent::Workflow(WorkflowEvent::NodeCompleted { .. })`
/// - `SystemEvent::Workflow(WorkflowEvent::NodeFailed { .. })`
#[async_trait::async_trait]
pub trait WorkflowEngine: Send + Sync {
    /// Create a new workflow from nodes and edges or a template.
    async fn create_workflow(
        &self,
        name: &str,
        nodes: Vec<WorkflowNode>,
        edges: Vec<WorkflowEdge>,
    ) -> Result<Workflow, WorkflowError>;

    /// Create a workflow from a template.
    async fn create_from_template(
        &self,
        template: &WorkflowTemplate,
        name: &str,
    ) -> Result<Workflow, WorkflowError>;

    /// Execute the next ready node(s) in the DAG.
    async fn execute_node(
        &self,
        workflow_id: &WorkflowId,
        node_id: &NodeId,
    ) -> Result<WorkflowNode, WorkflowError>;

    /// Evaluate a gate, returning a verdict.
    async fn evaluate_gate(
        &self,
        workflow_id: &WorkflowId,
        node_id: &NodeId,
    ) -> Result<GateVerdict, WorkflowError>;

    /// Pause the entire workflow, preserving state.
    async fn pause(
        &self,
        workflow_id: &WorkflowId,
    ) -> Result<(), WorkflowError>;

    /// Resume a paused workflow, optionally with a modified plan.
    async fn resume(
        &self,
        workflow_id: &WorkflowId,
        modified_nodes: Option<Vec<WorkflowNode>>,
    ) -> Result<(), WorkflowError>;

    /// Rewind to a specific node's pre-execution state.
    async fn rewind_to_node(
        &self,
        workflow_id: &WorkflowId,
        node_id: &NodeId,
    ) -> Result<(), WorkflowError>;

    /// Save the current workflow as a reusable template.
    async fn save_as_template(
        &self,
        workflow_id: &WorkflowId,
        name: &str,
        description: &str,
    ) -> Result<WorkflowTemplate, WorkflowError>;

    /// Get the current workflow state.
    async fn get_workflow(
        &self,
        workflow_id: &WorkflowId,
    ) -> Result<Workflow, WorkflowError>;
}
```

### 5. Memory System (`src-tauri/src/core/memory/`)

Per-tier traits with a `MemoryRouter` for cross-tier queries. Each tier has different storage characteristics, query patterns, and lifecycle.

```rust
// src-tauri/src/core/memory/types.rs

use crate::core::memory::error::MemoryError;

/// Confidence score for a memory entry (0.0 - 1.0).
#[derive(Debug, Clone, Copy, PartialOrd, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Confidence(pub f32);

impl Confidence {
    pub fn new(value: f32) -> Self {
        Self(value.clamp(0.0, 1.0))
    }
}

/// A contradiction detected on write.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct Contradiction {
    pub existing_id: String,
    pub new_content: String,
    pub existing_content: String,
    pub severity: ContradictionSeverity,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum ContradictionSeverity {
    /// Factual conflict -- needs resolution.
    Hard,
    /// Potential conflict -- may be context-dependent.
    Soft,
}

/// Health metrics for a memory tier.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MemoryHealth {
    pub tier: MemoryTier,
    pub entry_count: u64,
    pub total_size_bytes: u64,
    pub avg_staleness_days: f32,
    pub contradiction_count: u32,
    pub avg_confidence: f32,
    pub overall_score: f32, // 0.0 - 1.0
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum MemoryTier {
    Working,
    Episodic,
    Semantic,
}

/// A ranked result from a cross-tier memory query.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MemoryResult {
    pub id: String,
    pub tier: MemoryTier,
    pub content: String,
    pub relevance_score: f32,
    pub confidence: Confidence,
    pub source: MemorySource,
    pub timestamp: chrono::DateTime<chrono::Utc>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum MemorySource {
    WorkingContext,
    EpisodicSession { session_id: String },
    SemanticEntity { entity_type: String },
    SemanticRelation { relation_type: String },
}

/// Cross-project sharing configuration.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SharingConfig {
    pub enabled: bool,
    pub categories: Vec<SharingCategory>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum SharingCategory {
    Conventions,
    Patterns,
    Decisions,
    Architecture,
}
```

```rust
// src-tauri/src/core/memory/working.rs

use super::types::*;
use crate::core::agent_loop::Message;
use crate::core::memory::error::MemoryError;

/// Context health information for the working memory.
#[derive(Debug, Clone)]
pub struct ContextHealth {
    pub total_tokens: u32,
    pub capacity_tokens: u32,
    pub utilization_pct: f32,
    pub estimated_quality: f32, // 0.0-1.0, degrades with size
}

/// Compaction result showing what was preserved and evicted.
#[derive(Debug, Clone)]
pub struct CompactionResult {
    pub tokens_before: u32,
    pub tokens_after: u32,
    pub messages_evicted: u32,
    pub extracted_entries: Vec<EpisodicExtraction>,
}

/// An entry extracted during compaction, to be promoted to episodic memory.
#[derive(Debug, Clone)]
pub struct EpisodicExtraction {
    pub content: String,
    pub extraction_type: ExtractionType,
    pub confidence: Confidence,
}

#[derive(Debug, Clone)]
pub enum ExtractionType {
    Decision,
    FailureLog,
    Convention,
    TaskProgress,
    ArchitectureFact,
}

/// Working memory: the active context window.
///
/// # Async rationale
/// - get_context: sync -- returns in-memory state
/// - compact: async -- may invoke model for summarization
/// - health_score: sync -- computed from cached metrics
#[async_trait::async_trait]
pub trait WorkingMemoryStore: Send + Sync {
    /// Get the current context for model consumption.
    fn get_context(&self) -> Vec<Message>;

    /// Compact the context window, extracting entries for episodic promotion.
    async fn compact(&self) -> Result<CompactionResult, MemoryError>;

    /// Get health metrics for the current context.
    fn health_score(&self) -> ContextHealth;

    /// Update the context with new messages.
    fn append(&self, messages: &[Message]);
}
```

```rust
// src-tauri/src/core/memory/episodic.rs

use super::types::*;
use crate::core::memory::error::MemoryError;

/// An episodic memory entry -- something that happened.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct EpisodicEntry {
    pub id: String,
    pub session_id: String,
    pub content: String,
    pub entry_type: EpisodicEntryType,
    pub tags: Vec<String>,
    pub confidence: Confidence,
    pub timestamp: chrono::DateTime<chrono::Utc>,
    pub embedding: Option<Vec<f32>>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub enum EpisodicEntryType {
    SessionSummary,
    Decision,
    FailureLog,
    Approach,
    DelegationRecord,
}

/// Episodic memory: session histories and decision logs.
///
/// # Async rationale
/// - All methods async -- backed by SQLite with potential embedding generation.
#[async_trait::async_trait]
pub trait EpisodicMemoryStore: Send + Sync {
    /// Store a new episodic entry.
    async fn store(&self, entry: EpisodicEntry) -> Result<String, MemoryError>;

    /// Query by time range.
    async fn query_by_time(
        &self,
        start: chrono::DateTime<chrono::Utc>,
        end: chrono::DateTime<chrono::Utc>,
        limit: u32,
    ) -> Result<Vec<EpisodicEntry>, MemoryError>;

    /// Query by semantic similarity (vector search).
    async fn query_by_similarity(
        &self,
        query: &str,
        limit: u32,
        min_confidence: Option<Confidence>,
    ) -> Result<Vec<EpisodicEntry>, MemoryError>;

    /// Query by tags.
    async fn query_by_tags(
        &self,
        tags: &[String],
        limit: u32,
    ) -> Result<Vec<EpisodicEntry>, MemoryError>;

    /// Detect contradictions with existing entries.
    async fn detect_contradictions(
        &self,
        content: &str,
    ) -> Result<Vec<Contradiction>, MemoryError>;

    /// Get health metrics for this tier.
    async fn health(&self) -> Result<MemoryHealth, MemoryError>;
}
```

```rust
// src-tauri/src/core/memory/semantic.rs

use super::types::*;
use crate::core::memory::error::MemoryError;

/// A node in the knowledge graph.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SemanticEntity {
    pub id: String,
    pub entity_type: EntityType,
    pub name: String,
    pub attributes: serde_json::Value,
    pub confidence: Confidence,
    pub last_updated: chrono::DateTime<chrono::Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum EntityType {
    File,
    Function,
    Class,
    Module,
    Api,
    Service,
    Decision,
    Convention,
    Dependency,
    Custom(String),
}

/// An edge in the knowledge graph.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SemanticRelation {
    pub id: String,
    pub source_id: String,
    pub target_id: String,
    pub relation_type: RelationType,
    pub confidence: Confidence,
    pub metadata: serde_json::Value,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum RelationType {
    Imports,
    Extends,
    Implements,
    DependsOn,
    Tests,
    Owns,
    Calls,
    Decided,
    Custom(String),
}

/// Semantic memory: the project knowledge graph.
///
/// # Async rationale
/// - All methods async -- graph DB operations involve I/O.
#[async_trait::async_trait]
pub trait SemanticMemoryStore: Send + Sync {
    /// Add an entity to the knowledge graph.
    async fn add_entity(
        &self,
        entity: SemanticEntity,
    ) -> Result<String, MemoryError>;

    /// Add a relation between entities.
    async fn add_relation(
        &self,
        relation: SemanticRelation,
    ) -> Result<String, MemoryError>;

    /// Query entities by structural graph traversal.
    async fn query_structural(
        &self,
        start_entity_id: &str,
        relation_types: &[RelationType],
        depth: u32,
    ) -> Result<Vec<(SemanticEntity, Vec<SemanticRelation>)>, MemoryError>;

    /// Query entities by type.
    async fn query_by_type(
        &self,
        entity_type: &EntityType,
        limit: u32,
    ) -> Result<Vec<SemanticEntity>, MemoryError>;

    /// Detect contradictions with existing entities/relations.
    async fn detect_contradictions(
        &self,
        entity: &SemanticEntity,
    ) -> Result<Vec<Contradiction>, MemoryError>;

    /// Get health metrics for this tier.
    async fn health(&self) -> Result<MemoryHealth, MemoryError>;
}
```

```rust
// src-tauri/src/core/memory/router.rs

use super::types::*;
use crate::core::memory::error::MemoryError;

/// A cross-tier memory query.
#[derive(Debug, Clone)]
pub struct MemoryQuery {
    pub query: String,
    pub tiers: Vec<MemoryTier>,  // which tiers to search
    pub limit: u32,
    pub min_confidence: Option<Confidence>,
    pub tags: Option<Vec<String>>,
    pub entity_types: Option<Vec<super::semantic::EntityType>>,
}

/// Routes queries across all memory tiers, returning ranked, deduplicated results.
///
/// # Async rationale
/// - query: async -- fans out to multiple tier stores
/// - health: async -- aggregates from all tiers
#[async_trait::async_trait]
pub trait MemoryRouter: Send + Sync {
    /// Search all specified tiers and return ranked, deduplicated results.
    async fn query(
        &self,
        query: MemoryQuery,
    ) -> Result<Vec<MemoryResult>, MemoryError>;

    /// Get aggregated health metrics across all tiers.
    async fn health(&self) -> Result<Vec<MemoryHealth>, MemoryError>;
}
```

### 6. Persona Engine (`src-tauri/src/core/persona/traits.rs`)

Composable reasoning lenses with consensus protocol.

```rust
use crate::core::persona::error::PersonaError;
use crate::core::model_router::ModelConfig;
use crate::core::workflow::Artifact;

/// A composable reasoning lens definition.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct Persona {
    pub id: String,
    pub name: String,
    pub expertise_domain: String,
    pub priority_hierarchy: Vec<String>,
    pub review_criteria: Vec<String>,
    pub blind_spots: Vec<String>,
    pub prompt_template: String,
}

/// The result of a single persona pass over an artifact.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PersonaPass {
    pub id: String,
    pub persona_id: String,
    pub artifact_id: String,
    pub verdict: PersonaVerdict,
    pub findings: Vec<PersonaFinding>,
    pub reasoning: String,
    pub model_used: String,
    pub timestamp: chrono::DateTime<chrono::Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum PersonaVerdict {
    Approve,
    Object,
    Abstain,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PersonaFinding {
    pub severity: FindingSeverity,
    pub message: String,
    pub location: Option<String>,
    pub recommendation: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum FindingSeverity {
    Blocker,
    Warning,
    Suggestion,
}

/// Consensus gate collecting multiple persona passes.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ConsensusResult {
    pub passes: Vec<PersonaPass>,
    pub required_approvals: u32,
    pub actual_approvals: u32,
    pub objections: Vec<PersonaPass>,
    pub verdict: ConsensusVerdict,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum ConsensusVerdict {
    Approved,
    Blocked { reason: String },
    InsufficientVotes,
}

/// A record of an overruled persona dissent.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct DissentRecord {
    pub persona_pass_id: String,
    pub override_reason: String,
    pub overridden_by: String,
    pub timestamp: chrono::DateTime<chrono::Utc>,
}

/// Persona engine for composable reasoning lenses.
///
/// # Async rationale
/// - execute_pass: async -- makes model API calls
/// - evaluate_consensus: sync -- pure aggregation logic
/// - compose: sync -- pure data merging
#[async_trait::async_trait]
pub trait PersonaEngine: Send + Sync {
    /// Execute a single persona pass over an artifact.
    async fn execute_pass(
        &self,
        persona: &Persona,
        artifact: &Artifact,
        model_config: &ModelConfig,
    ) -> Result<PersonaPass, PersonaError>;

    /// Evaluate consensus across multiple persona passes.
    fn evaluate_consensus(
        &self,
        passes: &[PersonaPass],
        required_approvals: u32,
    ) -> ConsensusResult;

    /// Compose multiple personas into a stacked persona.
    /// Priority conflicts resolved by order (first persona wins).
    fn compose(&self, personas: &[Persona]) -> Result<Persona, PersonaError>;

    /// Log a dissent override for audit.
    async fn log_dissent(
        &self,
        dissent: DissentRecord,
    ) -> Result<(), PersonaError>;
}
```

### 7. MCP Integration Layer (`src-tauri/src/core/mcp/`)

Client, server, tool registry, and protocol abstraction.

```rust
// src-tauri/src/core/mcp/types.rs

/// MCP tool metadata.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct McpToolInfo {
    pub name: String,
    pub description: String,
    pub input_schema: serde_json::Value,
    pub server_uri: String,
}

/// MCP connection state.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum McpConnectionState {
    Disconnected,
    Connecting,
    Connected,
    Error(String),
}

/// MCP server capabilities advertised by a remote server.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct McpCapabilities {
    pub tools: bool,
    pub resources: bool,
    pub prompts: bool,
}
```

```rust
// src-tauri/src/core/mcp/client.rs

use super::types::*;
use crate::core::mcp::error::McpError;

/// MCP client for consuming external tool servers.
///
/// # Async rationale
/// - All methods async -- network I/O to MCP servers.
#[async_trait::async_trait]
pub trait McpClient: Send + Sync {
    /// Connect to an MCP server.
    async fn connect(&self, server_uri: &str) -> Result<McpCapabilities, McpError>;

    /// Discover tools available on a connected server.
    async fn discover_tools(
        &self,
        server_uri: &str,
    ) -> Result<Vec<McpToolInfo>, McpError>;

    /// Invoke a tool on an MCP server.
    async fn invoke_tool(
        &self,
        server_uri: &str,
        tool_name: &str,
        input: serde_json::Value,
    ) -> Result<serde_json::Value, McpError>;

    /// Disconnect from an MCP server.
    async fn disconnect(&self, server_uri: &str) -> Result<(), McpError>;
}
```

```rust
// src-tauri/src/core/mcp/server.rs

use super::types::*;
use crate::core::mcp::error::McpError;

/// Handler for an exposed MCP tool.
#[async_trait::async_trait]
pub trait McpToolHandler: Send + Sync {
    async fn handle(
        &self,
        input: serde_json::Value,
    ) -> Result<serde_json::Value, McpError>;
}

/// MCP server for exposing Claudius capabilities to other agents.
///
/// # Async rationale
/// - start/stop: async -- binds network port
/// - register_handler: sync -- in-memory registration
#[async_trait::async_trait]
pub trait McpServer: Send + Sync {
    /// Start the MCP server, listening for connections.
    async fn start(&self, port: u16) -> Result<(), McpError>;

    /// Register a tool handler.
    fn register_handler(
        &self,
        name: &str,
        description: &str,
        input_schema: serde_json::Value,
        handler: Box<dyn McpToolHandler>,
    );

    /// List tools currently exposed.
    fn expose_tools(&self) -> Vec<McpToolInfo>;

    /// Stop the MCP server.
    async fn stop(&self) -> Result<(), McpError>;
}
```

```rust
// src-tauri/src/core/mcp/registry.rs

use super::types::*;
use crate::core::agent_loop::ToolDefinition;
use crate::core::mcp::error::McpError;

/// Aggregates tools from local registration and MCP client discovery.
///
/// # Async rationale
/// - refresh: async -- may discover tools from MCP servers
/// - get_tool/list: sync -- cached registry
#[async_trait::async_trait]
pub trait ToolRegistry: Send + Sync {
    /// Register a local tool.
    fn register_local(
        &self,
        definition: ToolDefinition,
        handler: Box<dyn super::server::McpToolHandler>,
    );

    /// Refresh tools from all connected MCP servers.
    async fn refresh(&self) -> Result<(), McpError>;

    /// Get a tool by name (local or MCP).
    fn get_tool(&self, name: &str) -> Option<ToolDefinition>;

    /// List all tools (unified namespace).
    fn list_all(&self) -> Vec<ToolDefinition>;
}
```

```rust
// src-tauri/src/core/mcp/protocol.rs

use crate::core::mcp::error::McpError;

/// Protocol abstraction layer. Shields Claudius internals from MCP version
/// changes and future A2A support.
///
/// # Async rationale
/// - All methods async -- protocol negotiation and message exchange.
#[async_trait::async_trait]
pub trait ProtocolAdapter: Send + Sync {
    /// Negotiate protocol version with a server.
    async fn negotiate(
        &self,
        server_uri: &str,
    ) -> Result<String, McpError>; // returns negotiated version

    /// Send a JSON-RPC request and receive a response.
    async fn send_request(
        &self,
        server_uri: &str,
        method: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value, McpError>;

    /// Get the protocol name (e.g., "mcp", "a2a").
    fn protocol_name(&self) -> &str;

    /// Get the supported protocol versions.
    fn supported_versions(&self) -> Vec<String>;
}
```

### 8. Model Router (`src-tauri/src/core/model_router/traits.rs`)

Static config-driven model selection with fallback chains.

```rust
use crate::core::model_router::error::ModelError;

/// Configuration for a specific model.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ModelConfig {
    pub provider: ModelProvider,
    pub model_name: String,
    pub temperature: Option<f32>,
    pub max_tokens: Option<u32>,
    pub system_prompt: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum ModelProvider {
    Anthropic,
    OpenAI,
    Google,
    Custom(String),
}

/// The type of task being routed.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum TaskType {
    /// Deep reasoning, architecture decisions (route to high-capability).
    Think,
    /// Code editing, file modifications (route to cost-effective).
    Edit,
    /// Summarization, compression (route to cheapest viable).
    Summarize,
    /// Code review, security analysis (route to high-capability).
    Review,
    /// Custom task type.
    Custom(String),
}

/// Context for making a routing decision.
#[derive(Debug, Clone)]
pub struct RoutingContext {
    pub task_type: TaskType,
    pub complexity_estimate: ComplexityEstimate,
    pub cost_ceiling: Option<f64>,
    pub model_preference: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum ComplexityEstimate {
    Low,
    Medium,
    High,
}

/// The result of a routing decision, including cost metadata.
#[derive(Debug, Clone)]
pub struct RoutingDecision {
    pub config: ModelConfig,
    pub fallback_chain: Vec<ModelConfig>,
    pub estimated_cost_per_1k_tokens: f64,
    pub reasoning: String,
}

/// Model router: selects models per task type.
///
/// Static config initially (TOML-driven). Dynamic routing deferred to Phase 3+.
///
/// # Async/sync rationale
/// - route: sync -- pure config lookup, no I/O
/// - All methods sync -- routing is a pure function of config + context
pub trait ModelRouter: Send + Sync {
    /// Select a model for a given task context.
    fn route(&self, context: &RoutingContext) -> Result<RoutingDecision, ModelError>;

    /// Get the default model config.
    fn default_config(&self) -> ModelConfig;

    /// List all configured models.
    fn available_models(&self) -> Vec<ModelConfig>;
}
```

### 9. Observability (`src-tauri/src/core/observability/traits.rs`)

Tracing, metrics, and structured logging contracts. Behind feature flags for zero-cost opt-out.

```rust
use crate::core::observability::error::ObservabilityError;
use crate::shared::id::SpanId;

// SpanId is defined in crate::shared::id

/// Span context for correlation.
#[derive(Debug, Clone, serde::Serialize)]
pub struct SpanContext {
    pub span_id: SpanId,
    pub parent_span_id: Option<SpanId>,
    pub trace_id: String,
    pub subsystem: Subsystem,
    /// Naming convention: `cmd::<function>` for commands, `<domain>::<method>` for core impls.
    pub operation: String,
}

/// The subsystem originating an observation.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum Subsystem {
    AgentLoop,
    Session,
    Workflow,
    Memory,
    Mcp,
    ModelRouter,
    Persona,
    Plugin,
}

/// Required span types that every subsystem must emit.
#[derive(Debug, Clone)]
pub enum SpanKind {
    AgentLoopTurn { turn_number: u32 },
    ToolInvocation { tool_name: String },
    ModelCall { model: String, task_type: String },
    WorkflowNodeExecution { node_id: String },
    GateEvaluation { gate_type: String },
    MemoryQuery { tiers: Vec<String> },
    McpCall { server: String, method: String },
}

/// Cost metadata for a model call.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct CostAttribution {
    pub input_tokens: u32,
    pub output_tokens: u32,
    pub estimated_cost_usd: f64,
    pub session_id: String,
    pub project_path: String,
    pub model: String,
}

/// A structured log event.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct LogEvent {
    pub level: LogLevel,
    pub timestamp: chrono::DateTime<chrono::Utc>,
    pub span_context: Option<SpanContext>,
    pub subsystem: Subsystem,
    pub message: String,
    pub fields: serde_json::Value,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum LogLevel {
    Error,
    Warn,
    Info,
    Debug,
    Trace,
}

/// A thinking trace step -- agent reasoning capture.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ThinkingTraceStep {
    pub step_number: u32,
    pub reasoning: String,
    pub tool_selection_rationale: Option<String>,
    pub confidence: Option<f32>,
    pub timestamp: chrono::DateTime<chrono::Utc>,
}

/// Tracer following OpenTelemetry conventions.
///
/// Behind `#[cfg(feature = "telemetry")]` for zero-cost opt-out.
///
/// # Async rationale
/// - start/end_span: sync -- in-memory span management
/// - add_event: sync -- append to span
/// - record_cost: async -- may write to usage DB
/// - record_thinking_trace: async -- may persist
#[cfg_attr(not(feature = "telemetry"), allow(unused))]
#[async_trait::async_trait]
pub trait Tracer: Send + Sync {
    /// Start a new span.
    fn start_span(&self, kind: SpanKind, parent: Option<&SpanContext>) -> SpanContext;

    /// End a span, recording its duration.
    fn end_span(&self, span: &SpanContext);

    /// Add an event to the current span.
    fn add_event(&self, span: &SpanContext, name: &str, attributes: serde_json::Value);

    /// Set an attribute on a span.
    fn set_attribute(&self, span: &SpanContext, key: &str, value: serde_json::Value);

    /// Record cost attribution for a model call.
    async fn record_cost(&self, cost: CostAttribution) -> Result<(), ObservabilityError>;

    /// Record a thinking trace step.
    async fn record_thinking_trace(
        &self,
        span: &SpanContext,
        step: ThinkingTraceStep,
    ) -> Result<(), ObservabilityError>;
}

/// Metrics collector for counters, gauges, and histograms.
///
/// # Async rationale
/// - All methods sync -- in-memory metric operations
#[cfg_attr(not(feature = "telemetry"), allow(unused))]
pub trait Metrics: Send + Sync {
    /// Increment a counter.
    fn counter(&self, name: &str, value: u64, labels: &[(&str, &str)]);

    /// Set a gauge value.
    fn gauge(&self, name: &str, value: f64, labels: &[(&str, &str)]);

    /// Record a histogram observation.
    fn histogram(&self, name: &str, value: f64, labels: &[(&str, &str)]);
}
```

### 10. Plugin System (`src-tauri/src/core/plugin/traits.rs`)

Contracts for plugin lifecycle and extension points. Isolation mechanism deferred to Phase 4.

```rust
use crate::core::plugin::error::PluginError;

/// Plugin manifest declaring capabilities and dependencies.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PluginManifest {
    pub name: String,
    pub version: String,
    pub description: String,
    pub capabilities: Vec<PluginCapability>,
    pub dependencies: Vec<PluginDependency>,
    /// MCP server config for MCP-based distribution.
    pub mcp_config: Option<serde_json::Value>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum PluginCapability {
    Tools(Vec<String>),
    Personas(Vec<String>),
    WorkflowNodeTypes(Vec<NodeType>),
    EditFormats(Vec<String>),
    ReviewAgents(Vec<String>),
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PluginDependency {
    pub name: String,
    pub version_req: String,
}

/// Plugin lifecycle trait.
///
/// # Async rationale
/// - activate/deactivate: async -- may initialize resources (MCP connections, etc.)
/// - manifest: sync -- returns static metadata
#[async_trait::async_trait]
pub trait Plugin: Send + Sync {
    /// Activate the plugin, initializing resources.
    async fn activate(&self) -> Result<(), PluginError>;

    /// Deactivate the plugin, releasing resources.
    async fn deactivate(&self) -> Result<(), PluginError>;

    /// Get the plugin manifest.
    fn manifest(&self) -> &PluginManifest;
}

/// Extension type for registration.
#[derive(Debug, Clone)]
pub enum ExtensionType {
    Tool,
    Persona,
    WorkflowNodeType,
    EditFormat,
    ReviewAgent,
}

/// Plugin host managing plugin lifecycle and extension registration.
///
/// # Async rationale
/// - register/unregister: async -- may trigger plugin activation
/// - list: sync -- returns cached state
#[async_trait::async_trait]
pub trait PluginHost: Send + Sync {
    /// Register a plugin's extensions.
    async fn register_plugin(
        &self,
        plugin: Box<dyn Plugin>,
    ) -> Result<(), PluginError>;

    /// Unregister a plugin, removing all its extensions.
    async fn unregister_plugin(
        &self,
        plugin_name: &str,
    ) -> Result<(), PluginError>;

    /// List all registered plugins.
    fn list_plugins(&self) -> Vec<PluginManifest>;

    /// Get extensions of a specific type.
    fn get_extensions(&self, ext_type: ExtensionType) -> Vec<String>;
}
```

---

## HookRegistry Design

The agent loop's cross-cutting concerns are composed via individual hook traits and a registry.

```rust
// src-tauri/src/core/hooks.rs

use crate::core::agent_loop::*;
use crate::core::model_router::ModelConfig;
use std::sync::Arc;
use thiserror::Error;

/// Typed error for hook failures.
#[derive(Debug, Error)]
pub enum HookError {
    #[error("hook '{hook_name}' failed during {phase}: {message}")]
    Failed {
        hook_name: String,
        phase: String,
        #[source]
        source: Box<dyn std::error::Error + Send + Sync>,
    },
}

/// Runs before the think step. Use cases: persona injection, context assembly,
/// memory hydration.
#[async_trait::async_trait]
pub trait PreThinkHook: Send + Sync {
    async fn pre_think(
        &self,
        messages: &mut Vec<Message>,
        config: &ModelConfig,
    ) -> Result<(), HookError>;

    /// Hook name for observability and ordering.
    fn name(&self) -> &str;
}

/// Runs after the act step. Use cases: circuit breaker checks, observability
/// recording, diff size validation.
#[async_trait::async_trait]
pub trait PostActHook: Send + Sync {
    async fn post_act(
        &self,
        act_result: &ActResult,
        turn_count: u32,
    ) -> Result<HookAction, HookError>;

    fn name(&self) -> &str;
}

/// Runs after the observe step. Use cases: memory extraction, summarization
/// triggers, event emission.
#[async_trait::async_trait]
pub trait PostObserveHook: Send + Sync {
    async fn post_observe(
        &self,
        observe_result: &ObserveResult,
        messages: &[Message],
    ) -> Result<(), HookError>;

    fn name(&self) -> &str;
}

/// Action a hook can request after execution.
#[derive(Debug, Clone)]
pub enum HookAction {
    /// Continue the loop normally.
    Continue,
    /// Terminate the loop with a reason.
    Terminate(String),
    /// Skip the current turn's remaining hooks.
    SkipRemainingHooks,
}

/// Registry that holds all hooks and runs them in order.
///
/// Composition root registers hooks at startup. The agent loop
/// calls `run_pre_think`, `run_post_act`, `run_post_observe`
/// at the appropriate points.
pub struct HookRegistry {
    pub pre_think: Vec<Arc<dyn PreThinkHook>>,
    pub post_act: Vec<Arc<dyn PostActHook>>,
    pub post_observe: Vec<Arc<dyn PostObserveHook>>,
}

impl HookRegistry {
    pub fn new() -> Self {
        Self {
            pre_think: Vec::new(),
            post_act: Vec::new(),
            post_observe: Vec::new(),
        }
    }

    pub fn register_pre_think(&mut self, hook: Arc<dyn PreThinkHook>) {
        self.pre_think.push(hook);
    }

    pub fn register_post_act(&mut self, hook: Arc<dyn PostActHook>) {
        self.post_act.push(hook);
    }

    pub fn register_post_observe(&mut self, hook: Arc<dyn PostObserveHook>) {
        self.post_observe.push(hook);
    }

    /// Run all pre-think hooks in order.
    pub async fn run_pre_think(
        &self,
        messages: &mut Vec<Message>,
        config: &ModelConfig,
    ) -> Result<(), HookError> {
        for hook in &self.pre_think {
            hook.pre_think(messages, config).await?;
        }
        Ok(())
    }

    /// Run all post-act hooks in order. Returns Terminate if any hook requests it.
    pub async fn run_post_act(
        &self,
        act_result: &ActResult,
        turn_count: u32,
    ) -> Result<HookAction, HookError> {
        for hook in &self.post_act {
            match hook.post_act(act_result, turn_count).await? {
                HookAction::Continue => continue,
                action => return Ok(action),
            }
        }
        Ok(HookAction::Continue)
    }

    /// Run all post-observe hooks in order.
    pub async fn run_post_observe(
        &self,
        observe_result: &ObserveResult,
        messages: &[Message],
    ) -> Result<(), HookError> {
        for hook in &self.post_observe {
            hook.post_observe(observe_result, messages).await?;
        }
        Ok(())
    }
}
```

**Hook-to-subsystem mapping:**

| Hook Type | Implementor | Purpose |
|-----------|-------------|---------|
| `PreThinkHook` | Persona Engine | Inject persona prompt into messages |
| `PreThinkHook` | Memory Hydrator | Inject relevant memory into context |
| `PreThinkHook` | Context Assembler | Manage context window budget |
| `PostActHook` | Circuit Breaker | Check turn count, diff size limits |
| `PostActHook` | Tracer | Record tool call spans and metrics |
| `PostActHook` | Cost Tracker | Record token usage and cost |
| `PostObserveHook` | Memory Extractor | Extract episodic/semantic entries |
| `PostObserveHook` | Summarizer | Trigger summary generation |
| `PostObserveHook` | Event Emitter | Emit `SystemEvent::Turn(...)` |

---

## SystemEvent Enum

Typed event hierarchy over a single `tokio::sync::broadcast` channel. Adding a new variant forces compile-time handling.

```rust
// src-tauri/src/core/events.rs

use crate::shared::id::{SessionId, WorkflowId, NodeId};

/// The top-level system event enum. All subsystem events are nested variants.
///
/// Dispatched over a single `tokio::sync::broadcast::Sender<SystemEvent>`.
/// Subscribers pattern-match on variants they care about and ignore the rest.
#[derive(Debug, Clone)]
pub enum SystemEvent {
    Session(SessionEvent),
    Workflow(WorkflowEvent),
    Memory(MemoryEvent),
    AgentLoop(AgentLoopEvent),
    Mcp(McpEvent),
    Plugin(PluginEvent),
    Reliability(ReliabilityEvent),
    Account(AccountEvent),
}

#[derive(Debug, Clone)]
pub enum SessionEvent {
    StateChanged { session_id: SessionId },
    CheckpointReached { session_id: SessionId, checkpoint_id: String },
    BadgeUpdated { session_id: SessionId, badge: crate::core::session::Badge },
    SessionCreated { session_id: SessionId },
    SessionRecovered { session_id: SessionId },
}

#[derive(Debug, Clone)]
pub enum WorkflowEvent {
    GateReached { workflow_id: WorkflowId, node_id: NodeId, gate_type: String },
    NodeCompleted { workflow_id: WorkflowId, node_id: NodeId },
    NodeFailed { workflow_id: WorkflowId, node_id: NodeId, error: String },
    WorkflowPaused { workflow_id: WorkflowId },
    WorkflowResumed { workflow_id: WorkflowId },
}

#[derive(Debug, Clone)]
pub enum MemoryEvent {
    EntityExtracted { entity_type: String, entity_id: String },
    ContradictionDetected { existing_id: String, new_content: String },
    CompactionOccurred { session_id: String, tokens_freed: u32 },
    TierHealthChanged { tier: String, score: f32 },
}

#[derive(Debug, Clone)]
pub enum AgentLoopEvent {
    TurnCompleted { session_id: String, turn_number: u32, usage: crate::core::agent_loop::TokenUsage },
    ToolInvoked { session_id: String, tool_name: String, duration_ms: u64 },
    LoopTerminated { session_id: String, reason: String },
}

#[derive(Debug, Clone)]
pub enum McpEvent {
    ServerConnected { server_uri: String },
    ServerDisconnected { server_uri: String },
    ToolDiscovered { server_uri: String, tool_name: String },
}

#[derive(Debug, Clone)]
pub enum PluginEvent {
    Activated { plugin_name: String },
    Deactivated { plugin_name: String },
    Error { plugin_name: String, error: String },
}

#[derive(Debug, Clone)]
pub enum ReliabilityEvent {
    CircuitBreakerTripped { breaker_type: String, session_id: String },
    RegroundingTriggered { session_id: String },
    ConfidenceDropped { session_id: String, confidence: f32 },
}

#[derive(Debug, Clone)]
pub enum AccountEvent {
    ThresholdReached { account_id: String, usage_pct: f32 },
    CostRecorded { account_id: String, session_id: String, cost_usd: f64 },
}

/// Critical events use mpsc (guaranteed delivery, backpressure).
/// Informational events use broadcast (fire-and-forget, lossy under pressure).
///
/// Critical: Session(Crashed/StateChanged), Workflow(GateReady/NodeFailed),
///           Reliability(CircuitBreakerTripped), Account(ThresholdReached)
/// Informational: AgentLoop(TurnCompleted), Memory(EntryAdded), Mcp(ToolInvoked),
///                progress ticks, metric updates

pub type CriticalEventSender = tokio::sync::mpsc::Sender<SystemEvent>;
pub type CriticalEventReceiver = tokio::sync::mpsc::Receiver<SystemEvent>;

pub type InfoEventSender = tokio::sync::broadcast::Sender<SystemEvent>;
pub type InfoEventReceiver = tokio::sync::broadcast::Receiver<SystemEvent>;

/// Create the dual event bus: mpsc for critical, broadcast for informational.
pub fn create_event_bus(critical_buffer: usize, info_capacity: usize) -> (
    (CriticalEventSender, CriticalEventReceiver),
    (InfoEventSender, InfoEventReceiver),
) {
    let (critical_tx, critical_rx) = tokio::sync::mpsc::channel(critical_buffer);
    let (info_tx, info_rx) = tokio::sync::broadcast::channel(info_capacity);
    ((critical_tx, critical_rx), (info_tx, info_rx))
}
```

---

## Error Hierarchy

Every subsystem gets a typed error enum. Cross-boundary propagation uses `#[from]` for automatic conversion where appropriate.

> **`#[source]` convention:** Error variants that wrap underlying failures (I/O errors, network errors, database errors) must carry a `#[source]` field for cause chain propagation. Leaf error variants (validation failures, not-found, invalid-state) use message strings without source chains.

The error hierarchy is split across per-module error files. Only `ClaudiusError`, `ErrorSeverity`, and the `ClaudiusResult` alias live in `core/error.rs`. Each domain module defines its own error enum in `core/<domain>/error.rs`.

```rust
// src-tauri/src/core/error.rs — app-boundary only

use thiserror::Error;

/// Error severity for cross-cutting classification.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ErrorSeverity {
    /// Can be retried or recovered from.
    Recoverable,
    /// Cannot be recovered; operation must be aborted.
    Fatal,
    /// Temporary failure; retry may succeed.
    Transient,
}

/// Top-level error for app boundaries only (main.rs, startup, shutdown).
/// Commands convert directly from domain errors via `From<XError> for CommandError`.
#[derive(Debug, Error)]
pub enum ClaudiusError {
    #[error(transparent)]
    AgentLoop(#[from] crate::core::agent_loop::error::AgentLoopError),

    #[error(transparent)]
    Session(#[from] crate::core::session::error::SessionError),

    #[error(transparent)]
    Workflow(#[from] crate::core::workflow::error::WorkflowError),

    #[error(transparent)]
    Memory(#[from] crate::core::memory::error::MemoryError),

    #[error(transparent)]
    Mcp(#[from] crate::core::mcp::error::McpError),

    #[error(transparent)]
    Model(#[from] crate::core::model_router::error::ModelError),
}

pub type ClaudiusResult<T> = std::result::Result<T, ClaudiusError>;
```

```rust
// src-tauri/src/core/agent_loop/error.rs

use thiserror::Error;
use crate::core::hooks::HookError;

#[derive(Debug, Error)]
pub enum AgentLoopError {
    #[error("model call failed: {message}")]
    ModelCallFailed { message: String, #[source] source: Option<Box<dyn std::error::Error + Send + Sync>> },

    #[error(transparent)]
    ToolDispatchFailed(#[from] ToolError),

    #[error("circuit breaker tripped: {reason}")]
    CircuitBreakerTripped { reason: String },

    #[error("max turns reached: {max_turns}")]
    MaxTurnsReached { max_turns: u32 },

    #[error("user aborted")]
    UserAborted,

    #[error(transparent)]
    HookFailed(#[from] HookError),

    #[error("serialization error: {0}")]
    Serialization(String),
}

impl AgentLoopError {
    pub fn severity(&self) -> ErrorSeverity {
        match self {
            Self::ModelCallFailed { .. } => ErrorSeverity::Transient,
            Self::ToolDispatchFailed(_) => ErrorSeverity::Recoverable,
            Self::CircuitBreakerTripped { .. } => ErrorSeverity::Fatal,
            Self::MaxTurnsReached { .. } => ErrorSeverity::Fatal,
            Self::UserAborted => ErrorSeverity::Fatal,
            Self::HookFailed { .. } => ErrorSeverity::Recoverable,
            Self::Serialization(_) => ErrorSeverity::Fatal,
        }
    }

    /// Should this error terminate the loop?
    pub fn is_terminal(&self) -> bool {
        matches!(self.severity(), ErrorSeverity::Fatal)
    }

    /// Should this error trigger a retry?
    pub fn is_retryable(&self) -> bool {
        matches!(self.severity(), ErrorSeverity::Transient)
    }
}

pub type Result<T> = std::result::Result<T, AgentLoopError>;

#[derive(Debug, Error)]
pub enum ToolError {
    #[error("tool not found: {name}")]
    NotFound { name: String },

    #[error("tool execution failed: {name}: {message}")]
    ExecutionFailed { name: String, message: String },

    #[error("tool timed out: {name} after {timeout_ms}ms")]
    Timeout { name: String, timeout_ms: u64 },

    #[error("invalid tool input: {name}: {message}")]
    InvalidInput { name: String, message: String },
}
```

```rust
// src-tauri/src/core/session/error.rs

use thiserror::Error;

#[derive(Debug, Error)]
pub enum SessionError {
    #[error("session not found: {id}")]
    NotFound { id: String },

    #[error("persistence failed: {message}")]
    PersistenceFailed { message: String, #[source] source: Option<Box<dyn std::error::Error + Send + Sync>> },

    #[error("checkpoint not found: {checkpoint_id}")]
    CheckpointNotFound { checkpoint_id: String },

    #[error("corruption detected in session {id}: {details}")]
    CorruptionDetected { id: String, details: String },

    #[error("state version conflict: expected {expected}, found {found}")]
    VersionConflict { expected: u64, found: u64 },
}

pub type Result<T> = std::result::Result<T, SessionError>;
```

```rust
// src-tauri/src/core/workflow/error.rs

use thiserror::Error;

#[derive(Debug, Error)]
pub enum WorkflowError {
    #[error("workflow not found: {id}")]
    NotFound { id: String },

    #[error("node not found: {node_id} in workflow {workflow_id}")]
    NodeNotFound { workflow_id: String, node_id: String },

    #[error("node execution failed: {node_id}: {message}")]
    NodeExecutionFailed { node_id: String, message: String },

    #[error("gate blocked: {node_id}: {reason}")]
    GateBlocked { node_id: String, reason: String },

    #[error("dependency not met: {node_id} requires {dependency_id}")]
    DependencyNotMet { node_id: String, dependency_id: String },

    #[error("invalid workflow graph: {message}")]
    InvalidGraph { message: String },

    #[error("workflow is paused")]
    WorkflowPaused,

    #[error("template not found: {template_id}")]
    TemplateNotFound { template_id: String },
}

pub type Result<T> = std::result::Result<T, WorkflowError>;
```

```rust
// src-tauri/src/core/memory/error.rs

use thiserror::Error;

#[derive(Debug, Error)]
pub enum MemoryError {
    #[error("storage error: {message}")]
    StorageError { message: String, #[source] source: Option<Box<dyn std::error::Error + Send + Sync>> },

    #[error("query failed: {message}")]
    QueryFailed { message: String },

    #[error("embedding generation failed: {message}")]
    EmbeddingFailed { message: String },

    #[error("contradiction detected: {message}")]
    ContradictionDetected { message: String },

    #[error("compaction failed: {message}")]
    CompactionFailed { message: String },

    #[error("tier unavailable: {tier}")]
    TierUnavailable { tier: String },
}

pub type Result<T> = std::result::Result<T, MemoryError>;
```

```rust
// src-tauri/src/core/mcp/error.rs

use thiserror::Error;

#[derive(Debug, Error)]
pub enum McpError {
    #[error("connection failed: {server_uri}: {message}")]
    ConnectionFailed { server_uri: String, message: String },

    #[error("protocol error: {message}")]
    ProtocolError { message: String },

    #[error("tool not found on server: {server_uri}/{tool_name}")]
    ToolNotFound { server_uri: String, tool_name: String },

    #[error("tool invocation failed: {tool_name}: {message}")]
    ToolInvocationFailed { tool_name: String, message: String },

    #[error("timeout: {server_uri} after {timeout_ms}ms")]
    Timeout { server_uri: String, timeout_ms: u64 },

    #[error("server disconnected: {server_uri}")]
    Disconnected { server_uri: String },
}

pub type Result<T> = std::result::Result<T, McpError>;
```

```rust
// src-tauri/src/core/model_router/error.rs

use thiserror::Error;

#[derive(Debug, Error)]
pub enum ModelError {
    #[error("no model available for task type {task_type:?}")]
    NoModelAvailable { task_type: String },

    #[error("all fallback models exhausted for {task_type:?}")]
    FallbackExhausted { task_type: String },

    #[error("cost ceiling exceeded: budget {budget}, estimated {estimated}")]
    CostCeilingExceeded { budget: f64, estimated: f64 },

    #[error("invalid routing config: {message}")]
    InvalidConfig { message: String },
}

pub type Result<T> = std::result::Result<T, ModelError>;
```

```rust
// src-tauri/src/core/persona/error.rs

use thiserror::Error;

#[derive(Debug, Error)]
pub enum PersonaError {
    #[error("persona not found: {id}")]
    NotFound { id: String },

    #[error("persona execution failed: {message}")]
    ExecutionFailed { message: String },

    #[error("composition conflict: {message}")]
    CompositionConflict { message: String },

    #[error("model call failed during pass: {message}")]
    ModelCallFailed { message: String },
}

pub type Result<T> = std::result::Result<T, PersonaError>;
```

```rust
// src-tauri/src/core/observability/error.rs

use thiserror::Error;

#[derive(Debug, Error)]
pub enum ObservabilityError {
    #[error("trace export failed: {message}")]
    ExportFailed { message: String },

    #[error("cost recording failed: {message}")]
    CostRecordingFailed { message: String },
}

pub type Result<T> = std::result::Result<T, ObservabilityError>;
```

```rust
// src-tauri/src/core/plugin/error.rs

use thiserror::Error;

#[derive(Debug, Error)]
pub enum PluginError {
    #[error("plugin not found: {name}")]
    NotFound { name: String },

    #[error("activation failed: {name}: {message}")]
    ActivationFailed { name: String, message: String },

    #[error("plugin error (isolated): {name}: {message}")]
    PluginRuntimeError { name: String, message: String },

    #[error("manifest invalid: {message}")]
    InvalidManifest { message: String },

    #[error("dependency not met: {name} requires {dependency}")]
    DependencyNotMet { name: String, dependency: String },
}

pub type Result<T> = std::result::Result<T, PluginError>;
```

**Cross-boundary propagation rules:**

| Error Origin | Propagates To | Behavior |
|-------------|---------------|----------|
| `ToolError` | `AgentLoopError::ToolDispatchFailed` | Auto `#[from]` conversion |
| `HookError` | `AgentLoopError::HookFailed` | Auto `#[from]` conversion |
| `AgentLoopError` (terminal) | `SessionManager` | Session marks as error, emits event |
| `AgentLoopError` (retryable) | `AgentLoop` | Retry with backoff (within loop) |
| `WorkflowError::NodeExecutionFailed` | Workflow Engine | Trigger recovery strategy (retry/fallback/escalate) |
| `McpError::Timeout` | `ToolError::Timeout` | Wrapped at tool dispatch boundary |
| `PluginError` | `PluginHost` | Contained -- never crashes the host |
| Subsystem error in command | `CommandError` | Direct `From<XError> for CommandError` conversion per command module |
| Subsystem error at app boundary | `ClaudiusError` | Only for `main.rs`, startup, shutdown paths |

---

## Trait Dependency Graph

Who gets injected where. Arrows mean "depends on" (constructor parameter).

```
AgentLoop
  |-- ToolDispatcher
  |-- ModelRouter
  |-- HookRegistry
  |     |-- [PreThinkHook impls]  (PersonaEngine, MemoryHydrator, ContextAssembler)
  |     |-- [PostActHook impls]   (CircuitBreaker, Tracer, CostTracker)
  |     |-- [PostObserveHook impls] (MemoryExtractor, Summarizer, EventEmitter)
  |-- Tracer
  |-- EventSender

SessionManager
  |-- AgentLoop (factory or Arc)
  |-- EventSender
  |-- Tracer

WorkflowEngine
  |-- SessionManager (to spawn agent loops per node)
  |-- PersonaEngine (for consensus gates)
  |-- EventSender
  |-- Tracer

ToolDispatcher
  |-- ToolRegistry
  |-- McpClient (for MCP-sourced tools)
  |-- Tracer

MemoryRouter
  |-- WorkingMemoryStore
  |-- EpisodicMemoryStore
  |-- SemanticMemoryStore

PluginHost
  |-- ToolRegistry (to register plugin tools)
  |-- EventSender
```

---

## File Inventory

Every file this spec produces. All paths relative to project root.

### Trait & Type Files

| File | Contents |
|------|----------|
| `src-tauri/src/shared/id.rs` | `SessionId`, `WorkflowId`, `NodeId`, `SpanId` — all ID newtypes with `Display` impls |
| `src-tauri/src/core/error.rs` | `ClaudiusError` (app-boundary only), `ErrorSeverity`, `ClaudiusResult<T>` alias |
| `src-tauri/src/core/agent_loop/mod.rs` | Barrel re-export for agent_loop module |
| `src-tauri/src/core/agent_loop/traits.rs` | `AgentLoop` trait, `Message`, `ThinkResult`, `ActResult`, `ObserveResult`, `ContinueDecision`, `AgentLoopConfig`, `AgentLoopOutcome`, `ToolDispatcher` trait, `ToolDefinition`, `ToolSource` |
| `src-tauri/src/core/agent_loop/error.rs` | `AgentLoopError`, `ToolError` |
| `src-tauri/src/core/session/mod.rs` | Barrel re-export for session module |
| `src-tauri/src/core/session/traits.rs` | `SessionManager` trait, `SessionState`, `SessionCheckpoint`, `SessionSummary`, `Badge`, `OrphanedSession` |
| `src-tauri/src/core/session/error.rs` | `SessionError` |
| `src-tauri/src/core/workflow/mod.rs` | Barrel re-export for workflow module |
| `src-tauri/src/core/workflow/traits.rs` | `WorkflowEngine` trait, `Workflow`, `WorkflowNode`, `WorkflowEdge`, `Artifact`, `GateType`, `GateVerdict`, `DecisionLogEntry`, `WorkflowTemplate` |
| `src-tauri/src/core/workflow/error.rs` | `WorkflowError` |
| `src-tauri/src/core/memory/mod.rs` | Barrel re-export for memory module |
| `src-tauri/src/core/memory/types.rs` | `Confidence`, `Contradiction`, `MemoryHealth`, `MemoryTier`, `MemoryResult`, `MemorySource`, `SharingConfig` |
| `src-tauri/src/core/memory/working.rs` | `WorkingMemoryStore` trait, `ContextHealth`, `CompactionResult`, `EpisodicExtraction` |
| `src-tauri/src/core/memory/episodic.rs` | `EpisodicMemoryStore` trait, `EpisodicEntry`, `EpisodicEntryType` |
| `src-tauri/src/core/memory/semantic.rs` | `SemanticMemoryStore` trait, `SemanticEntity`, `SemanticRelation`, `EntityType`, `RelationType` |
| `src-tauri/src/core/memory/router.rs` | `MemoryRouter` trait, `MemoryQuery` |
| `src-tauri/src/core/memory/error.rs` | `MemoryError` |
| `src-tauri/src/core/persona/mod.rs` | Barrel re-export for persona module |
| `src-tauri/src/core/persona/traits.rs` | `PersonaEngine` trait, `Persona`, `PersonaPass`, `PersonaVerdict`, `ConsensusResult`, `DissentRecord` |
| `src-tauri/src/core/persona/error.rs` | `PersonaError` |
| `src-tauri/src/core/mcp/mod.rs` | Barrel re-export for MCP module |
| `src-tauri/src/core/mcp/types.rs` | `McpToolInfo`, `McpConnectionState`, `McpCapabilities` |
| `src-tauri/src/core/mcp/client.rs` | `McpClient` trait |
| `src-tauri/src/core/mcp/server.rs` | `McpServer` trait, `McpToolHandler` trait |
| `src-tauri/src/core/mcp/registry.rs` | `ToolRegistry` trait |
| `src-tauri/src/core/mcp/protocol.rs` | `ProtocolAdapter` trait |
| `src-tauri/src/core/mcp/error.rs` | `McpError` |
| `src-tauri/src/core/model_router/mod.rs` | Barrel re-export for model_router module |
| `src-tauri/src/core/model_router/traits.rs` | `ModelRouter` trait, `ModelConfig`, `TaskType`, `RoutingContext`, `RoutingDecision` |
| `src-tauri/src/core/model_router/error.rs` | `ModelError` |
| `src-tauri/src/core/observability/mod.rs` | Barrel re-export for observability module |
| `src-tauri/src/core/observability/traits.rs` | `Tracer` trait, `Metrics` trait, `SpanContext`, `SpanKind`, `CostAttribution`, `LogEvent`, `ThinkingTraceStep` |
| `src-tauri/src/core/observability/error.rs` | `ObservabilityError` |
| `src-tauri/src/core/plugin/mod.rs` | Barrel re-export for plugin module |
| `src-tauri/src/core/plugin/traits.rs` | `Plugin` trait, `PluginHost` trait, `PluginManifest`, `PluginCapability`, `ExtensionType` |
| `src-tauri/src/core/plugin/error.rs` | `PluginError` |
| `src-tauri/src/core/hooks.rs` | `PreThinkHook`, `PostActHook`, `PostObserveHook` traits, `HookError`, `HookRegistry`, `HookAction` |
| `src-tauri/src/core/events.rs` | `SystemEvent` enum, all sub-event enums, `EventSender`/`EventReceiver` aliases, `create_event_bus` |
| `src-tauri/src/core/mod.rs` | Barrel re-export for all core modules |

### Documentation Files

| File | Contents |
|------|----------|
| `docs/architecture.md` | System architecture overview with diagrams, data flows, trait dependency graph |
| `docs/adr/001-framework-free.md` | ADR: Framework-free architecture with trait-based DI |
| `docs/adr/002-mcp-native.md` | ADR: MCP as the universal tool integration protocol |
| `docs/adr/003-three-tier-memory.md` | ADR: Three-tier memory architecture (working/episodic/semantic) |
| `docs/adr/004-graph-based-orchestration.md` | ADR: Graph-based DAG workflow orchestration |
| `docs/adr/005-trait-based-di.md` | ADR: Trait-based dependency injection, no container framework |
| `docs/adr/006-typed-event-system.md` | ADR: Typed `SystemEvent` enum over broadcast channel |
| `docs/adr/007-hook-composition.md` | ADR: Individual hook traits composed via `HookRegistry` |

---

## ADR Summaries

| ADR | Decision | Rationale |
|-----|----------|-----------|
| 001: Framework-Free | Build on Rust + Tokio with trait-based abstractions, no agent framework dependency | AutoGen fragmentation cautionary tale; Goose validates framework-free approach; Mastra abstractions are over-generalized for coding agents; maximum architectural control |
| 002: MCP-Native | MCP client + server as primary integration protocol; `ProtocolAdapter` for version isolation | 97M+ monthly SDK downloads; adopted by all major tools; non-negotiable for new entrant; A2A deferred but accommodated by adapter |
| 003: Three-Tier Memory | Per-tier traits (Working/Episodic/Semantic) + MemoryRouter; NOT a unified trait | Each tier has different storage characteristics (context window vs SQLite vs graph DB), query patterns, and lifecycle; no existing tool implements all three with code-awareness |
| 004: Graph-Based Orchestration | DAG-based workflow engine with typed gates and artifact flow | Validated by LangGraph (36.8M downloads), Mastra, Pydantic AI; supports pause/resume/rewind; natural fit for spec-driven workflows |
| 005: Trait-Based DI | Constructor injection via `Arc<dyn Trait>` with Send + Sync bounds; composition root in main.rs | Rust's type system makes DI containers unnecessary; compiler enforces contracts; test doubles via trait impls |
| 006: Typed Event System | `SystemEvent` enum with nested variants over `tokio::sync::broadcast` | Exhaustive match forces handling of new events at compile time; single channel simplifies subscription; enums over polymorphism is idiomatic Rust |
| 007: Hook Composition | Individual hook traits (`PreThinkHook`, `PostActHook`, `PostObserveHook`) via `HookRegistry` | Single-method traits are testable in isolation; registry provides ordering; middleware-style composability; each concern touches only its hook point |

---

## Decisions

| # | Decision | Rationale |
|---|----------|-----------|
| D-1 | Native async traits by default, `async_trait` crate only for `dyn` dispatch | Native async traits (stable since Rust 1.75) have zero overhead for concrete types. `async_trait` boxes futures, needed only where trait objects (`Box<dyn Trait>`) are required for polymorphism. |
| D-2 | `JoinHandle<Result<T,E>>` for short tasks, `mpsc` channels for long-running tasks | Standard Tokio patterns. Short tasks (single tool call) return results via join. Long tasks (workflow nodes) stream progress via channels. |
| D-3 | `Send + Sync` on all trait objects by default | Starting strict is backwards-compatible (relaxing bounds never breaks callers). Tokio requires `Send` across `.await` points. |
| D-4 | Per-module error enums with `thiserror`, `anyhow` only at app startup boundaries | Typed errors within subsystems for programmatic matching. `ClaudiusError` at app boundaries only (startup/shutdown). Commands convert directly via `From<XError> for CommandError`. |
| D-5 | Feature flags (`#[cfg(feature = "telemetry")]`) for observability traits | Zero-cost opt-out in minimal builds. Runtime sampling for production tuning. Both compile-time and runtime control. |
| D-6 | `chrono` for timestamps throughout | `chrono::DateTime<chrono::Utc>` is the standard Rust datetime type. Serializes to ISO 8601 via serde. |
| D-7 | `serde_json::Value` for schema-less fields (tool input/output, metadata, attributes) | Provides flexibility at serialization boundaries without losing type safety in the core domain types. |
| D-8 | Plugin isolation deferred to Phase 4 | `Plugin` trait and `PluginManifest` contracts are designed now. The contracts don't change regardless of isolation mechanism (MCP-native, WASM, or process-level). |
| D-9 | Static model routing config (TOML) | Dynamic/adaptive routing is a Phase 3+ optimization. No usage data exists yet to optimize against. Static config is sufficient and debuggable. |
| D-10 | `Message` type is provider-agnostic | The `MessageContent` enum abstracts over different LLM response formats. Provider-specific serialization happens at the model adapter layer, not in the core loop. |

---

## Open Questions

| # | Question | Impact | Notes |
|---|----------|--------|-------|
| OQ-1 | Should `WorkingMemoryStore` use interior mutability (`RwLock`) or take `&mut self`? | Agent loop design | `&mut self` is simpler but prevents shared access. `Arc<RwLock<...>>` allows multiple readers. Defer to implementation phase -- the trait signature uses `&self` with interior mutability assumed. |
| OQ-2 | Should the `HookRegistry` support dynamic registration (add/remove hooks at runtime)? | Plugin system | Currently hooks are registered at startup. Plugins may want to add hooks dynamically. The `Vec<Arc<dyn XxxHook>>` design supports both -- adding is append, removing requires an ID. |
| OQ-3 | Should `Artifact` content be stored inline (`serde_json::Value`) or as file references? | Workflow engine, memory | Large artifacts (generated code files) shouldn't be in-memory. Leaning toward hybrid: small artifacts inline, large artifacts as file paths. Defer to workflow engine implementation. |
| ~~OQ-4~~ | ~~What broadcast channel capacity is appropriate for `SystemEvent`?~~ | DECIDED | **Dual-channel design:** mpsc for critical events (guaranteed delivery, backpressure), broadcast for informational events (lossy, fire-and-forget). Critical = session crashes, gate notifications, circuit breakers, account thresholds. Informational = turn completions, memory writes, tool invocations. Buffer sizes tunable via config. |
| OQ-5 | Should `McpToolHandler` be a trait or a closure (`Box<dyn Fn(...) -> ...>`)? | MCP server, tool registration | Trait is more testable and documentable. Closure is more ergonomic for simple tools. Current design uses trait; may add a closure adapter for convenience. |
