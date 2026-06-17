//! Agent loop trait and supporting types.
//!
//! The agent loop orchestrates the Think-Act-Observe-Repeat (TAOR) cycle.
//! It is deliberately thin: all intelligence lives in hooks and tool
//! dispatch (via `ToolDispatcher`). The loop coordinates the cycle and
//! delegates to those subsystems.
//!
//! # Async/sync rationale
//!
//! - `run`, `think`, `act`, `observe`: **async** -- orchestrate I/O-bound
//!   operations (model API calls, tool execution, memory queries).
//! - `should_continue`: **sync** -- pure decision logic over in-memory state.
//!
//! # Send + Sync
//!
//! Both `AgentLoop` and `ToolDispatcher` require `Send + Sync` for use as
//! `Arc<dyn Trait>` across async task boundaries in Tokio. All async methods
//! must be safe to call from any Tokio task.

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::core::agent_loop::error::{AgentLoopError, ToolError};

// ---------------------------------------------------------------------------
// Message types (provider-agnostic)
// ---------------------------------------------------------------------------

/// A single message in the conversation, generic over provider format.
///
/// Crosses IPC for frontend display of conversation history.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Message {
    /// Who produced this message.
    pub role: MessageRole,
    /// The message payload (text, tool use, tool result, or mixed).
    pub content: MessageContent,
    /// Metadata about this message (timestamp, token count, model).
    pub metadata: MessageMetadata,
}

/// The role of a message sender.
///
/// `Tool` carries the `tool_call_id` to correlate results with requests.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum MessageRole {
    /// System prompt or instructions.
    System,
    /// User input.
    User,
    /// Assistant (model) response.
    Assistant,
    /// Tool result, correlated by `tool_call_id`.
    Tool { tool_call_id: String },
}

/// Provider-agnostic message content.
///
/// Abstracts over different LLM response formats. `Mixed` handles
/// interleaved text and tool use blocks (e.g., Anthropic's content blocks).
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum MessageContent {
    /// Plain text content.
    Text(String),
    /// One or more tool use requests from the model.
    ToolUse(Vec<ToolUseRequest>),
    /// Result of a tool execution.
    ToolResult(ToolResultContent),
    /// Interleaved content blocks (text + tool use + tool results).
    Mixed(Vec<ContentBlock>),
}

/// A single content block within a `Mixed` message.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ContentBlock {
    /// What kind of content this block holds.
    pub kind: ContentBlockKind,
    /// Text content (present when `kind == Text`).
    pub text: Option<String>,
    /// Tool use request (present when `kind == ToolUse`).
    pub tool_use: Option<ToolUseRequest>,
    /// Tool result (present when `kind == ToolResult`).
    pub tool_result: Option<ToolResultContent>,
}

/// Discriminator for `ContentBlock`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum ContentBlockKind {
    Text,
    ToolUse,
    ToolResult,
}

/// A tool invocation request from the model.
///
/// Crosses IPC for frontend display of tool calls in progress.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ToolUseRequest {
    /// Unique ID for this tool call (correlates with `ToolResultContent`).
    pub id: String,
    /// The tool name to invoke.
    pub name: String,
    /// The input arguments as a JSON value.
    pub input: serde_json::Value,
}

/// The result of executing a tool call.
///
/// Crosses IPC for frontend display of tool results.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ToolResultContent {
    /// The tool call ID this result corresponds to.
    pub tool_call_id: String,
    /// The output value from the tool.
    pub output: serde_json::Value,
    /// Whether the tool execution resulted in an error.
    pub is_error: bool,
}

/// Metadata attached to every message.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct MessageMetadata {
    /// When the message was created.
    pub timestamp: chrono::DateTime<chrono::Utc>,
    /// Approximate token count (if known).
    pub token_count: Option<u32>,
    /// Which model produced this message (if applicable).
    pub model: Option<String>,
}

// ---------------------------------------------------------------------------
// TAOR result types
// ---------------------------------------------------------------------------

/// The result of a single think step.
///
/// Contains the model's response, any tool use requests, the stop reason,
/// and token usage for cost tracking.
#[derive(Debug, Clone)]
pub struct ThinkResult {
    /// The model's response message.
    pub response: Message,
    /// Tool calls requested by the model (empty if none).
    pub tool_requests: Vec<ToolUseRequest>,
    /// Why the model stopped generating.
    pub stop_reason: StopReason,
    /// Token usage for cost attribution.
    pub usage: TokenUsage,
}

/// Why the model stopped generating.
#[derive(Debug, Clone)]
pub enum StopReason {
    /// The model chose to end its turn.
    EndTurn,
    /// The model wants to invoke tools.
    ToolUse,
    /// The model hit the max token limit.
    MaxTokens,
    /// The model hit a stop sequence.
    StopSequence,
}

/// Token usage for a single model call.
///
/// Used for cost attribution in the observability subsystem.
#[derive(Debug, Clone, Default)]
pub struct TokenUsage {
    /// Number of input tokens consumed.
    pub input_tokens: u32,
    /// Number of output tokens generated.
    pub output_tokens: u32,
    /// Tokens read from cache (Anthropic prompt caching).
    pub cache_read_tokens: Option<u32>,
    /// Tokens written to cache (Anthropic prompt caching).
    pub cache_write_tokens: Option<u32>,
}

/// The result of executing tool calls.
#[derive(Debug, Clone)]
pub struct ActResult {
    /// Results from each tool invocation.
    pub tool_results: Vec<ToolResultContent>,
    /// Side effects produced during tool execution.
    pub side_effects: Vec<SideEffect>,
}

/// A side effect produced by tool execution.
///
/// Used for audit logging, undo support, and observability.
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
    /// Messages to append to the conversation history.
    pub messages_to_append: Vec<Message>,
    /// Context updates for downstream consumers (hooks, memory).
    pub context_updates: Vec<ContextUpdate>,
}

/// A context update produced during the observe phase.
#[derive(Debug, Clone)]
pub enum ContextUpdate {
    FileChanged { path: String },
    ErrorOccurred { message: String },
    TaskProgress { description: String },
}

// ---------------------------------------------------------------------------
// Loop control
// ---------------------------------------------------------------------------

/// Whether the loop should continue after a think step.
#[derive(Debug, Clone)]
pub struct ContinueDecision {
    /// `true` if the loop should continue with another TAOR cycle.
    pub should_continue: bool,
    /// Why the decision was made.
    pub reason: ContinueReason,
}

/// The reason for a continue/stop decision.
#[derive(Debug, Clone)]
pub enum ContinueReason {
    /// The model requested tool calls that need execution.
    ToolCallsPending,
    /// The conversation is ongoing (no tool calls, no completion signal).
    ConversationContinues,
    /// The model signaled task completion.
    TaskComplete,
    /// An error terminated the loop.
    ErrorTermination(String),
    /// Too many errors or unsafe operations.
    CircuitBreakerTripped(String),
    /// The user cancelled.
    UserAborted,
    /// The configured turn limit was hit.
    MaxTurnsReached,
}

// ---------------------------------------------------------------------------
// Agent loop configuration and outcome
// ---------------------------------------------------------------------------

/// Configuration for an agent loop instance.
///
/// Crosses IPC as part of `SessionState` for frontend session inspection.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct AgentLoopConfig {
    /// Maximum number of TAOR turns before forced termination.
    pub max_turns: u32,
    /// Maximum consecutive errors before circuit breaker trips.
    pub max_consecutive_errors: u32,
    /// The system prompt for this agent loop.
    pub system_prompt: String,
}

/// The final outcome of an agent loop execution.
///
/// Returned by `AgentLoop::run()` on completion or termination.
#[derive(Debug, Clone)]
pub struct AgentLoopOutcome {
    /// The full conversation history including all TAOR turns.
    pub messages: Vec<Message>,
    /// How many TAOR turns were executed.
    pub total_turns: u32,
    /// Aggregate token usage across all turns.
    pub total_usage: TokenUsage,
    /// Why the loop terminated.
    pub termination_reason: ContinueReason,
    /// All side effects produced during tool execution.
    pub side_effects: Vec<SideEffect>,
}

// ---------------------------------------------------------------------------
// AgentLoop trait
// ---------------------------------------------------------------------------

/// The core agent loop trait. Orchestrates the TAOR cycle.
///
/// The loop does NOT own tool dispatch (that's `ToolDispatcher`). It
/// coordinates the cycle and delegates to hooks for cross-cutting concerns.
///
/// # Async rationale
///
/// - `run`: async -- orchestrates I/O-bound think/act/observe
/// - `think`: async -- makes model API calls
/// - `act`: async -- executes tools (disk, network, MCP)
/// - `observe`: async -- may query memory stores
/// - `should_continue`: sync -- pure decision logic, no I/O
///
/// # Cancellation
///
/// - `run`: dropping the future cancels the current TAOR turn. Partial
///   results are lost; the session manager should persist state before
///   each turn for crash recovery.
/// - `think`: dropping cancels the in-flight model API call. No side effects.
/// - `act`: dropping may leave partially-executed tool calls. Side effects
///   from completed tools are preserved; in-progress tools are cancelled.
/// - `observe`: dropping is safe -- observation is read-only.
#[async_trait::async_trait]
pub trait AgentLoop: Send + Sync {
    /// Run the full TAOR cycle until completion or termination.
    async fn run(
        &self,
        messages: Vec<Message>,
        config: AgentLoopConfig,
    ) -> Result<AgentLoopOutcome, AgentLoopError>;

    /// Single think step: send messages to the model, get response.
    async fn think(&self, messages: &[Message]) -> Result<ThinkResult, AgentLoopError>;

    /// Execute tool calls requested by the model.
    async fn act(&self, tool_requests: &[ToolUseRequest]) -> Result<ActResult, AgentLoopError>;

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

// ---------------------------------------------------------------------------
// Tool dispatcher
// ---------------------------------------------------------------------------

/// A registered tool definition.
///
/// Crosses IPC for frontend display of available tools.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ToolDefinition {
    /// The tool's unique name.
    pub name: String,
    /// Human-readable description of what the tool does.
    pub description: String,
    /// JSON Schema describing the tool's input parameters.
    pub input_schema: serde_json::Value,
    /// Where this tool comes from (local or MCP server).
    pub source: ToolSource,
}

/// Where a tool is registered from.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum ToolSource {
    /// Built-in tool registered via DI.
    Local,
    /// Discovered from an MCP server.
    Mcp { server_uri: String },
}

/// Dispatches tool calls to their handlers.
///
/// Separated from the agent loop. The loop calls `dispatch()`, the dispatcher
/// resolves the tool (local registry or MCP server) and executes it.
///
/// # Async rationale
///
/// - `dispatch`: async -- tool execution involves I/O (disk, network, process)
/// - `list_tools`: sync -- returns cached registry contents
///
/// # Cancellation
///
/// - `dispatch`: dropping cancels the in-flight tool execution. For MCP tools,
///   the connection may be left in an indeterminate state; the MCP client
///   should handle reconnection. For local tools, cancellation is cooperative.
#[async_trait::async_trait]
pub trait ToolDispatcher: Send + Sync {
    /// Execute a single tool call.
    async fn dispatch(&self, request: &ToolUseRequest) -> Result<ToolResultContent, ToolError>;

    /// List all available tools (local + MCP-discovered).
    fn list_tools(&self) -> Vec<ToolDefinition>;
}
