//! Core module: trait definitions, domain types, and error enums.
//!
//! This is the heart of Claudius's architecture. Every subsystem is defined
//! here as a set of traits (contracts) and types. The `core` module never
//! imports from `features` — dependency flows inward only.
//!
//! # Module inventory
//!
//! | Module           | Purpose                                           |
//! |------------------|---------------------------------------------------|
//! | `agent_loop`     | TAOR cycle orchestration, message types, tool dispatch |
//! | `config`         | TOML configuration loading, schema types, layered defaults |
//! | `session`        | Session lifecycle, state persistence, crash recovery |
//! | `workflow`       | Graph-based DAG execution with gates and templates |
//! | `memory`         | Three-tier memory (working, episodic, semantic) + router |
//! | `persona`        | Composable reasoning lenses and consensus protocol |
//! | `mcp`            | MCP client, server, registry, and protocol adapter |
//! | `observability`  | Tracing, metrics, cost attribution (feature-gated) |
//! | `pty`            | Embedded terminal panes: ConPTY spawn, output streaming, lifecycle |
//! | `plugin`         | Plugin lifecycle, manifest, and extension registry |
//! | `hooks`          | Pre-think / post-act / post-observe hook system |
//! | `events`         | Typed `SystemEvent` enum with dual-channel bus |
//! | `error`          | App-boundary `ClaudiusError` wrapping all subsystem errors |
//!
//! # Async boundaries
//!
//! Methods are async when they cross an I/O boundary: model API calls,
//! tool execution, disk persistence, MCP network calls, memory queries
//! (SQLite / embedding models). Methods are sync when they perform pure
//! in-memory computation (config lookup, consensus evaluation, message
//! inspection).
//!
//! # Send + Sync policy
//!
//! Every trait object in this module requires `Send + Sync` because all
//! traits are held as `Arc<dyn Trait>` and shared across Tokio async task
//! boundaries. This is a hard requirement for the composition-root DI
//! pattern used in `app.rs`.
//!
//! # Cancellation policy
//!
//! Every async trait method documents its cancellation semantics via a
//! `# Cancellation` doc section. The general principles are:
//!
//! - **Read-only operations**: always safe to cancel.
//! - **Atomic writes**: safe to cancel — partial state is not visible.
//! - **Multi-step mutations**: document whether partial progress is
//!   preserved or rolled back.
//! - **Network calls**: cancellation is best-effort — the remote side
//!   may still process the request.

pub mod agent_loop;
pub mod browser;
pub mod config;
pub mod error;
pub mod events;
pub mod hooks;
pub mod mcp;
pub mod memory;
pub mod observability;
pub mod persona;
pub mod plugin;
pub mod pty;
pub mod session;
pub mod settings;
pub mod skill;
pub mod startup;
pub mod template;
pub mod workflow;

// ---------------------------------------------------------------------------
// Barrel re-exports: one-stop import for consumers
// ---------------------------------------------------------------------------

// Browser
pub use browser::{
    BrowserError, ConfigDir, ConfigDirRecord, GroupRecord, ImageRef, Project, ProjectBulkUpdate,
    ProjectRecord, ProjectRegistry, ProjectSource, ProjectsFile, SessionContent,
    SessionContentBlock, SessionMessage, SessionMessageType, SessionMeta,
};

// Config
pub use config::{load_config, ClaudiusConfig, ConfigError};

// Agent loop
pub use agent_loop::ToolError;
pub use agent_loop::{
    ActResult, ContextUpdate, ObserveResult, SideEffect, StopReason, ThinkResult, TokenUsage,
};
pub use agent_loop::{
    AgentLoop, AgentLoopConfig, AgentLoopError, AgentLoopOutcome, ToolDispatcher,
};
pub use agent_loop::{ContentBlock, ContentBlockKind, Message, MessageContent, MessageRole};
pub use agent_loop::{ContinueDecision, ContinueReason};
pub use agent_loop::{
    MessageMetadata, ToolDefinition, ToolResultContent, ToolSource, ToolUseRequest,
};

// Session
pub use session::{Badge, OrphanedSession, SessionError, SummaryTrigger};
pub use session::{SessionCheckpoint, SessionManager, SessionState, SessionSummary};

// Workflow
pub use workflow::{Artifact, ArtifactType, DecisionLogEntry, WorkflowError};
pub use workflow::{EdgeCondition, GateType, GateVerdict, NodeStatus, NodeType};
pub use workflow::{Workflow, WorkflowEdge, WorkflowEngine, WorkflowNode, WorkflowTemplate};

// Memory
pub use memory::{CompactionResult, ContextHealth, EpisodicExtraction, ExtractionType};
pub use memory::{Confidence, Contradiction, ContradictionSeverity};
pub use memory::{EntityType, RelationType, SemanticEntity, SemanticRelation};
pub use memory::{EpisodicEntry, EpisodicEntryType};
pub use memory::{EpisodicMemoryStore, MemoryRouter, SemanticMemoryStore, WorkingMemoryStore};
pub use memory::{MemoryError, SharingCategory, SharingConfig};
pub use memory::{MemoryHealth, MemoryQuery, MemoryResult, MemorySource, MemoryTier};

// Persona
pub use persona::PersonaError;
pub use persona::{
    ConsensusResult, ConsensusVerdict, DissentRecord, FindingSeverity, PersonaFinding,
};
pub use persona::{Persona, PersonaEngine, PersonaPass, PersonaVerdict};

// MCP
pub use mcp::{McpCapabilities, McpConnectionState, McpError, McpToolInfo};
pub use mcp::{McpClient, McpServer, McpToolHandler, ProtocolAdapter, ToolRegistry};

// Observability (feature-gated types re-exported from observability/mod.rs)
pub use observability::ObservabilityError;
#[cfg(feature = "telemetry")]
pub use observability::{CostAttribution, LogEvent, LogLevel, ThinkingTraceStep};
#[cfg(feature = "telemetry")]
pub use observability::{Metrics, SpanContext, SpanKind, Subsystem, Tracer};

// Plugin
pub use plugin::{ExtensionType, PluginError};
pub use plugin::{Plugin, PluginCapability, PluginDependency, PluginHost, PluginManifest};

// Pty
pub use pty::{ExitInfo, ExitNotifier, OutputSink, PaneId, PtyError, PtyManager, SpawnConfig};

// Hooks
pub use hooks::{HookAction, HookError, HookRegistry, PostActHook, PostObserveHook, PreThinkHook};

// Events
pub use events::{
    create_event_bus, AccountEvent, AgentLoopEvent, CriticalEventReceiver, CriticalEventSender,
    InfoEventReceiver, InfoEventSender, McpEvent, MemoryEvent, PluginEvent, ReliabilityEvent,
    SessionEvent, SystemEvent, WorkflowEvent,
};

// Startup
pub use startup::{ActivityStatus, LoadingActivity, StartupComplete, StartupError};

// Settings
pub use settings::{Settings, SettingsError};

// Template
pub use template::{
    InstantiationResult, TemplateError, TemplateInstantiator, TemplateRecord, TemplateStore,
    TemplatesFile,
};

// Skill
pub use skill::{SkillError, SlashCommand, SlashCommandSource};

// App-boundary error
pub use error::{ClaudiusError, ClaudiusResult, ErrorSeverity};
