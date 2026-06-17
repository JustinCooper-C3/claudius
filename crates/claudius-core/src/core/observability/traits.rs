//! Observability traits: tracing, metrics, and structured logging contracts.
//!
//! These types follow OpenTelemetry conventions for span-based tracing,
//! counter/gauge/histogram metrics, and structured log events. All traits
//! are behind `#[cfg(feature = "telemetry")]` for zero-cost opt-out in
//! minimal builds.
//!
//! # Async/sync rationale
//!
//! `Tracer`:
//! - `start_span`, `end_span`, `add_event`, `set_attribute` are **sync** —
//!   in-memory span management, no I/O.
//! - `record_cost`, `record_thinking_trace` are **async** — may write to
//!   a usage database or external telemetry backend.
//!
//! `Metrics`:
//! - All methods are **sync** — in-memory metric accumulation only.
//!
//! # Send + Sync
//!
//! Both traits require `Send + Sync` for use as `Arc<dyn Tracer>` and
//! `Arc<dyn Metrics>` across async task boundaries in Tokio. Observability
//! is injected into every subsystem, so thread safety is mandatory.

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::core::observability::error::ObservabilityError;
use crate::shared::id::{SessionId, SpanId};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/// Span context for correlation across subsystem boundaries.
///
/// Passed into every traced operation so child spans can link back to their
/// parent, forming a full trace tree.
#[cfg(feature = "telemetry")]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpanContext {
    /// Unique identifier for this span.
    pub span_id: SpanId,

    /// Parent span, if this is a child operation.
    pub parent_span_id: Option<SpanId>,

    /// Trace-level identifier grouping all spans in a single request/workflow.
    pub trace_id: String,

    /// Which subsystem originated this span.
    pub subsystem: Subsystem,

    /// Human-readable operation name.
    ///
    /// **Naming convention:** `cmd::<function>` for Tauri commands,
    /// `<domain>::<method>` for core trait implementations.
    ///
    /// Examples: `cmd::create_session`, `agent_loop::think`, `mcp::invoke_tool`.
    pub operation: String,
}

/// The subsystem originating an observation.
#[cfg(feature = "telemetry")]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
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
///
/// Each variant carries metadata specific to the operation kind, enabling
/// structured queries over traces (e.g., "all model calls over 5s").
#[cfg(feature = "telemetry")]
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum SpanKind {
    /// A single think-act-observe iteration in the agent loop.
    AgentLoopTurn { turn_number: u32 },

    /// Invocation of a tool (local or MCP-sourced).
    ToolInvocation { tool_name: String },

    /// A call to an LLM provider.
    ModelCall { model: String, task_type: String },

    /// Execution of a workflow DAG node.
    WorkflowNodeExecution { node_id: String },

    /// Evaluation of a gate (auto, review, or manual).
    GateEvaluation { gate_type: String },

    /// A cross-tier memory query.
    MemoryQuery { tiers: Vec<String> },

    /// A call to an MCP server.
    McpCall { server: String, method: String },
}

/// Cost metadata for a model call.
///
/// Attributed to a session and project path so usage can be aggregated
/// at multiple levels (per-session, per-project, global).
#[cfg(feature = "telemetry")]
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CostAttribution {
    /// Number of tokens in the prompt.
    pub input_tokens: u32,

    /// Number of tokens in the completion.
    pub output_tokens: u32,

    /// Estimated cost in USD based on the model's pricing.
    pub estimated_cost_usd: f64,

    /// Session this cost belongs to.
    pub session_id: SessionId,

    /// Project path for per-project cost tracking.
    pub project_path: String,

    /// Model identifier (e.g., "claude-opus-4-20250514").
    pub model: String,
}

/// A structured log event.
///
/// Combines traditional log levels with span context and structured fields
/// for queryable, correlated logging.
#[cfg(feature = "telemetry")]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LogEvent {
    /// Severity level.
    pub level: LogLevel,

    /// When this event occurred.
    pub timestamp: chrono::DateTime<chrono::Utc>,

    /// Associated span, if this event occurred within a traced operation.
    pub span_context: Option<SpanContext>,

    /// Which subsystem emitted this event.
    pub subsystem: Subsystem,

    /// Human-readable log message.
    pub message: String,

    /// Arbitrary structured fields for machine-parseable context.
    pub fields: serde_json::Value,
}

/// Log severity levels, matching standard tracing conventions.
#[cfg(feature = "telemetry")]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum LogLevel {
    Error,
    Warn,
    Info,
    Debug,
    Trace,
}

/// A thinking trace step — captures agent reasoning for debugging and review.
///
/// These steps form a timeline of the agent's internal decision-making,
/// including why it chose specific tools and how confident it was.
#[cfg(feature = "telemetry")]
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ThinkingTraceStep {
    /// Sequential step number within the current span.
    pub step_number: u32,

    /// The agent's reasoning at this step.
    pub reasoning: String,

    /// Why a particular tool was selected (if applicable).
    pub tool_selection_rationale: Option<String>,

    /// Agent's self-assessed confidence (0.0–1.0) at this step.
    pub confidence: Option<f32>,

    /// When this reasoning step occurred.
    pub timestamp: chrono::DateTime<chrono::Utc>,
}

// ---------------------------------------------------------------------------
// Traits
// ---------------------------------------------------------------------------

/// Tracer following OpenTelemetry conventions.
///
/// Behind `#[cfg(feature = "telemetry")]` for zero-cost opt-out.
///
/// # Cancellation
///
/// - `record_cost`: safe to cancel — partial writes are acceptable since
///   cost data is append-only and can be reconciled.
/// - `record_thinking_trace`: safe to cancel — trace steps are best-effort
///   and missing steps degrade debugging, not correctness.
#[cfg(feature = "telemetry")]
#[async_trait::async_trait]
pub trait Tracer: Send + Sync {
    /// Start a new span, returning a context for child operations.
    ///
    /// The returned `SpanContext` must be passed to `end_span` when the
    /// operation completes.
    fn start_span(&self, kind: SpanKind, parent: Option<&SpanContext>) -> SpanContext;

    /// End a span, recording its duration.
    fn end_span(&self, span: &SpanContext);

    /// Add a named event to the current span (e.g., "retry attempt").
    fn add_event(&self, span: &SpanContext, name: &str, attributes: serde_json::Value);

    /// Set a key-value attribute on a span.
    fn set_attribute(&self, span: &SpanContext, key: &str, value: serde_json::Value);

    /// Record cost attribution for a model call.
    ///
    /// # Cancellation
    /// Safe to cancel — cost records are append-only.
    async fn record_cost(&self, cost: CostAttribution) -> Result<(), ObservabilityError>;

    /// Record a thinking trace step within a span.
    ///
    /// # Cancellation
    /// Safe to cancel — trace steps are best-effort.
    async fn record_thinking_trace(
        &self,
        span: &SpanContext,
        step: ThinkingTraceStep,
    ) -> Result<(), ObservabilityError>;
}

/// Metrics collector for counters, gauges, and histograms.
///
/// All methods are sync — metric accumulation is in-memory. Flushing to
/// a backend (if any) happens on a separate async task, not in these calls.
#[cfg(feature = "telemetry")]
pub trait Metrics: Send + Sync {
    /// Increment a counter by `value`.
    fn counter(&self, name: &str, value: u64, labels: &[(&str, &str)]);

    /// Set a gauge to `value` (point-in-time measurement).
    fn gauge(&self, name: &str, value: f64, labels: &[(&str, &str)]);

    /// Record a histogram observation (e.g., latency, size).
    fn histogram(&self, name: &str, value: f64, labels: &[(&str, &str)]);
}
