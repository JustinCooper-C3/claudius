# Tasks: Architecture Goals & Basics

> **Summary:** 15 tasks | 15 complete | 0 in progress | 0 pending

## Tasks

### T-001: App-boundary error types, shared ID types, and project scaffolding
**Status:** [x] complete
**Requirement:** R-010.1, R-010.2, R-010.3, R-010.4, R-010.5
**Description:** Create the app-boundary error file (`core/error.rs`) with `ClaudiusError`, `ErrorSeverity`, and `ClaudiusResult<T>`. Create `shared/id.rs` with all branded ID newtypes (`SessionId`, `WorkflowId`, `NodeId`, `SpanId`) and their `Display` impls. This is the foundation every other module imports. Individual domain error enums are created in each subsequent domain task.
**Files:**
- `src-tauri/src/core/error.rs` — define `ErrorSeverity`, `ClaudiusError` (app-boundary only, wraps only subsystem errors that surface at startup/shutdown), `ClaudiusResult<T>` alias
- `src-tauri/src/shared/id.rs` — define `SessionId`, `WorkflowId`, `NodeId`, `SpanId` with `Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type` derives and `Display` impls
- `src-tauri/src/shared/mod.rs` — barrel re-export for shared module
**Acceptance:**
- `ErrorSeverity` enum with `Recoverable`, `Fatal`, `Transient` variants
- `ClaudiusError` wraps only app-boundary errors: `AgentLoopError`, `SessionError`, `WorkflowError`, `MemoryError`, `McpError`, `ModelError` via `#[error(transparent)]` and `#[from]`
- `ClaudiusResult<T>` type alias defined
- All ID types in `shared/id.rs` with full required derives and `Display` impls
- `Result<T, E>` pattern used (no panics for expected errors)
- Files compile with `thiserror` derive macros

---

### T-002: Model router trait and types
**Status:** [x] complete
**Requirement:** R-007.1, R-007.2, R-007.3, R-007.4, R-007.5, R-007.6
**Description:** Create the model router module with trait, types, and error. This is needed early because `ModelConfig` is imported by agent loop, session, workflow, and persona traits.
**Files:**
- `src-tauri/src/core/model_router/traits.rs` — define `ModelConfig`, `ModelProvider`, `TaskType`, `ComplexityEstimate`, `RoutingContext`, `RoutingDecision`, and `ModelRouter` trait (all sync methods)
- `src-tauri/src/core/model_router/error.rs` — define `ModelError` with severity methods
- `src-tauri/src/core/model_router/mod.rs` — barrel re-export
**Acceptance:**
- `ModelRouter` trait with `route()`, `default_config()`, `available_models()` methods
- `route()` takes `RoutingContext` (task type, complexity, cost ceiling, preference) and returns `Result<RoutingDecision, ModelError>`
- `RoutingDecision` includes fallback chain and cost metadata
- `TaskType` enum has `Think`, `Edit`, `Summarize`, `Review` (architect/editor separation)
- `ModelError` defined in `error.rs` with module-level `Result<T>` alias
- All methods are sync (pure config lookup)
- Trait bound: `Send + Sync`

---

### T-003: Agent loop trait, message types, and tool dispatcher
**Status:** [x] complete
**Requirement:** R-001.1, R-001.2, R-001.4, R-001.5, R-001.6, R-001.7
**Description:** Create the agent loop module with trait, message types, tool dispatcher, and error. The tool dispatcher is co-located in the agent_loop module since it shares message types.
**Files:**
- `src-tauri/src/core/agent_loop/traits.rs` — define `Message`, `MessageRole`, `MessageContent`, `ContentBlock`, `ToolUseRequest`, `ToolResultContent`, `MessageMetadata`, `ThinkResult`, `StopReason`, `TokenUsage`, `ActResult`, `SideEffect`, `ObserveResult`, `ContextUpdate`, `ContinueDecision`, `ContinueReason`, `AgentLoopConfig`, `AgentLoopOutcome`, `AgentLoop` trait, `ToolDefinition`, `ToolSource`, and `ToolDispatcher` trait
- `src-tauri/src/core/agent_loop/error.rs` — define `AgentLoopError` with severity methods, `ToolError`
- `src-tauri/src/core/agent_loop/mod.rs` — barrel re-export
**Acceptance:**
- `AgentLoop` trait has `run()`, `think()`, `act()`, `observe()` (async) and `should_continue()` (sync)
- `think/act/observe` are async, `should_continue` is sync with documented rationale
- Message type is provider-agnostic (`MessageContent` enum abstracts formats)
- Trait does NOT own model selection (receives `ModelConfig`) or tool dispatch (delegates to `ToolDispatcher`)
- `AgentLoopError` and `ToolError` defined in `error.rs` with module-level `Result<T>` alias
- Error semantics: `AgentLoopError` variants map to terminate/retry/escalate
- `ToolDispatcher` trait with async `dispatch()` and sync `list_tools()`
- Both traits bound `Send + Sync`

---

### T-004: Hook system traits, HookError, and registry
**Status:** [x] complete
**Requirement:** R-001.3
**Description:** Create the hook traits, `HookError` enum, and `HookRegistry` struct for cross-cutting concerns in the agent loop. Hooks stay flat in `core/hooks.rs` (cross-cutting infrastructure, not a domain module).
**Files:**
- `src-tauri/src/core/hooks.rs` — define `HookError` enum, `PreThinkHook`, `PostActHook`, `PostObserveHook` traits, `HookAction` enum, and `HookRegistry` struct with registration and execution methods
**Acceptance:**
- `HookError` enum with `Failed { hook_name, phase, source }` variant
- Three hook traits, each with a single async method returning `Result<_, HookError>` and a `name()` identifier
- `PreThinkHook::pre_think()` mutates messages and config (persona injection, context assembly)
- `PostActHook::post_act()` returns `HookAction` (continue/terminate/skip)
- `PostObserveHook::post_observe()` for memory extraction, summarization
- `HookRegistry` holds `Vec<Arc<dyn XxxHook>>` per hook type
- Registry has `run_pre_think`, `run_post_act`, `run_post_observe` execution methods
- `AgentLoopError::HookFailed` wraps `HookError` via `#[from]`
- All hook traits bound `Send + Sync`

---

### T-005: Session manager trait and types
**Status:** [x] complete
**Requirement:** R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-002.6
**Description:** Create the session module with trait, types, and error. `SessionId` is imported from `shared/id.rs`.
**Files:**
- `src-tauri/src/core/session/traits.rs` — define `Badge`, `SessionState`, `SessionCheckpoint`, `SessionSummary`, `SummaryTrigger`, `OrphanedSession`, and `SessionManager` trait (imports `SessionId` from `shared::id`)
- `src-tauri/src/core/session/error.rs` — define `SessionError` with module-level `Result<T>` alias
- `src-tauri/src/core/session/mod.rs` — barrel re-export
**Acceptance:**
- `SessionManager` trait with `create_session()`, `persist_state()`, `create_checkpoint()`, `detect_orphans()`, `recover_session()`, `rollback_to_checkpoint()`, `get_state()`, `list_checkpoints()` — all async
- `SessionState` includes all crash-survivable fields: conversation history, file context, tool state, active task, last summary, badge, version
- `SessionCheckpoint` for rollback with label support
- `SessionError` defined in `error.rs`
- State versioning via `version: u64` field
- Doc comments specify event emissions (`session:state_changed`, `session:checkpoint_reached`)
- Persistence guarantees documented (continuous/debounced, durability semantics)
- Crash recovery contract documented (orphan detection, recovery options, corruption detection)
- Trait bound `Send + Sync`

---

### T-006: Workflow engine trait and types
**Status:** [x] complete
**Requirement:** R-003.1, R-003.2, R-003.3, R-003.4, R-003.5, R-003.6, R-003.7, R-003.8
**Description:** Create the workflow module with trait, types, and error. `WorkflowId` and `NodeId` are imported from `shared/id.rs`.
**Files:**
- `src-tauri/src/core/workflow/traits.rs` — define `NodeStatus`, `GateType`, `Artifact`, `ArtifactType`, `WorkflowNode`, `WorkflowEdge`, `EdgeCondition`, `GateVerdict`, `DecisionLogEntry`, `WorkflowTemplate`, `Workflow`, and `WorkflowEngine` trait (imports `WorkflowId`, `NodeId` from `shared::id`)
- `src-tauri/src/core/workflow/error.rs` — define `WorkflowError` with module-level `Result<T>` alias
- `src-tauri/src/core/workflow/mod.rs` — barrel re-export
**Acceptance:**
- `WorkflowEngine` trait with `create_workflow()`, `create_from_template()`, `execute_node()`, `evaluate_gate()`, `pause()`, `resume()`, `rewind_to_node()`, `save_as_template()`, `get_workflow()` — all async
- `WorkflowNode` has id, name, type, status, gate type, agent config, input/output artifacts
- `WorkflowEdge` with optional `EdgeCondition` for conditional branching
- `WorkflowError` defined in `error.rs`
- Three gate types: auto (log and proceed), review (pause + notify), manual (assign + block)
- `DecisionLogEntry` for audit (reasoning, timestamp, confidence)
- `WorkflowTemplate` for reusable workflow patterns
- Pause preserves state, resume accepts modified plan, rewind rolls back
- Doc comments specify event emissions
- Trait bound `Send + Sync`

---

### T-007: Memory shared types and error
**Status:** [x] complete
**Requirement:** R-004.6, R-004.7, R-004.8
**Description:** Create the shared memory types used across all three tiers and the router, plus the memory error enum.
**Files:**
- `src-tauri/src/core/memory/types.rs` — define `Confidence`, `Contradiction`, `ContradictionSeverity`, `MemoryHealth`, `MemoryTier`, `MemoryResult`, `MemorySource`, `SharingConfig`, `SharingCategory`
- `src-tauri/src/core/memory/error.rs` — define `MemoryError` with module-level `Result<T>` alias
**Acceptance:**
- `Confidence` wrapper with clamping constructor (0.0-1.0)
- `Contradiction` type with severity levels (hard/soft)
- `MemoryHealth` with per-tier metrics: entry count, size, staleness, contradiction count, avg confidence, overall score
- `MemoryTier` enum: Working, Episodic, Semantic
- `MemoryResult` for cross-tier query results with tier, relevance, confidence, source
- `MemoryError` defined in `error.rs`
- `SharingConfig` with opt-in enabled flag and category-level granularity

---

### T-008: Memory tier traits (working, episodic, semantic)
**Status:** [x] complete
**Requirement:** R-004.1, R-004.2, R-004.3, R-004.4, R-004.6
**Description:** Create the three per-tier memory traits with their associated types.
**Files:**
- `src-tauri/src/core/memory/working.rs` — define `ContextHealth`, `CompactionResult`, `EpisodicExtraction`, `ExtractionType`, and `WorkingMemoryStore` trait
- `src-tauri/src/core/memory/episodic.rs` — define `EpisodicEntry`, `EpisodicEntryType`, and `EpisodicMemoryStore` trait
- `src-tauri/src/core/memory/semantic.rs` — define `SemanticEntity`, `EntityType`, `SemanticRelation`, `RelationType`, and `SemanticMemoryStore` trait
**Acceptance:**
- `WorkingMemoryStore`: sync `get_context()` + `health_score()`, async `compact()`, sync `append()`
- Compaction extracts entries for episodic promotion (tier promotion rule)
- `EpisodicMemoryStore`: async `store()`, `query_by_time()`, `query_by_similarity()`, `query_by_tags()`, `detect_contradictions()`, `health()`
- `SemanticMemoryStore`: async `add_entity()`, `add_relation()`, `query_structural()`, `query_by_type()`, `detect_contradictions()`, `health()`
- Contradiction detection is required on write for both episodic and semantic
- Every entry has a confidence score
- All traits bound `Send + Sync`

---

### T-009: Memory router trait
**Status:** [x] complete
**Requirement:** R-004.5
**Description:** Create the cross-tier memory query router.
**Files:**
- `src-tauri/src/core/memory/router.rs` — define `MemoryQuery` and `MemoryRouter` trait
- `src-tauri/src/core/memory/mod.rs` — barrel re-export for the memory module
**Acceptance:**
- `MemoryRouter` trait with async `query()` returning ranked, deduplicated `Vec<MemoryResult>` and async `health()` returning per-tier health
- `MemoryQuery` specifies which tiers to search, limit, min confidence, tags, entity types
- `mod.rs` re-exports all public types from `types`, `working`, `episodic`, `semantic`, `router`, `error`

---

### T-010: Persona engine trait and types
**Status:** [x] complete
**Requirement:** R-005.1, R-005.2, R-005.3, R-005.4, R-005.5, R-005.6
**Description:** Create the persona module with trait, types, and error.
**Files:**
- `src-tauri/src/core/persona/traits.rs` — define `Persona` struct, `PersonaPass`, `PersonaVerdict`, `PersonaFinding`, `FindingSeverity`, `ConsensusResult`, `ConsensusVerdict`, `DissentRecord`, and `PersonaEngine` trait
- `src-tauri/src/core/persona/error.rs` — define `PersonaError` with module-level `Result<T>` alias
- `src-tauri/src/core/persona/mod.rs` — barrel re-export
**Acceptance:**
- `Persona` struct with expertise domain, priority hierarchy, review criteria, blind spots, prompt template
- `PersonaEngine` trait with async `execute_pass()`, sync `evaluate_consensus()`, sync `compose()`, async `log_dissent()`
- `execute_pass()` takes persona + artifact + model config (model-independent: any persona on any model)
- `evaluate_consensus()` collects N passes, configurable N-of-M approvals, objections block by default
- `compose()` stacks personas with priority conflict resolution (first wins)
- `PersonaError` defined in `error.rs`
- `DissentRecord` preserves overruled reasoning with override reason and overrider identity
- Trait bound `Send + Sync`

---

### T-011: MCP integration layer traits
**Status:** [x] complete
**Requirement:** R-006.1, R-006.2, R-006.3, R-006.4, R-006.5, R-006.6
**Description:** Create the MCP client, server, tool registry, protocol adapter traits, and error.
**Files:**
- `src-tauri/src/core/mcp/types.rs` — define `McpToolInfo`, `McpConnectionState`, `McpCapabilities`
- `src-tauri/src/core/mcp/client.rs` — define `McpClient` trait
- `src-tauri/src/core/mcp/server.rs` — define `McpToolHandler` trait and `McpServer` trait
- `src-tauri/src/core/mcp/registry.rs` — define `ToolRegistry` trait
- `src-tauri/src/core/mcp/protocol.rs` — define `ProtocolAdapter` trait
- `src-tauri/src/core/mcp/error.rs` — define `McpError` with module-level `Result<T>` alias
- `src-tauri/src/core/mcp/mod.rs` — barrel re-export for MCP module
**Acceptance:**
- `McpClient`: async `connect()`, `discover_tools()`, `invoke_tool()`, `disconnect()`
- `McpServer`: async `start()`, `stop()`, sync `register_handler()`, `expose_tools()`
- `ToolRegistry`: sync `register_local()`, `get_tool()`, `list_all()`, async `refresh()`
- `ProtocolAdapter`: async `negotiate()`, `send_request()`, sync `protocol_name()`, `supported_versions()`
- `McpError` defined in `error.rs` with tool error variants: timeout, not-found, execution-failure, protocol-error
- `mod.rs` re-exports all public types
- All traits bound `Send + Sync`

---

### T-012: Observability traits (tracer and metrics)
**Status:** [x] complete
**Requirement:** R-008.1, R-008.2, R-008.3, R-008.4, R-008.5, R-008.6, R-008.7
**Description:** Create the observability module with traits, types, and error. `SpanId` is imported from `shared/id.rs`. Behind feature flags.
**Files:**
- `src-tauri/src/core/observability/traits.rs` — define `SpanContext`, `Subsystem`, `SpanKind`, `CostAttribution`, `LogEvent`, `LogLevel`, `ThinkingTraceStep`, `Tracer` trait, `Metrics` trait (imports `SpanId` from `shared::id`)
- `src-tauri/src/core/observability/error.rs` — define `ObservabilityError` with module-level `Result<T>` alias
- `src-tauri/src/core/observability/mod.rs` — barrel re-export
**Acceptance:**
- `Tracer` trait with sync `start_span()`, `end_span()`, `add_event()`, `set_attribute()` and async `record_cost()`, `record_thinking_trace()`
- `SpanContext.operation` has doc comment specifying naming convention: `cmd::<function>` for commands, `<domain>::<method>` for core impls
- `SpanKind` enum enumerates required spans: agent loop turn, tool invocation, model call, workflow node, gate evaluation, memory query, MCP call
- `Metrics` trait with sync `counter()`, `gauge()`, `histogram()`
- `LogEvent` struct with level, timestamp, span context, subsystem, message, structured fields
- `CostAttribution` records token count and estimated cost per model call, attributed to session + project
- `ThinkingTraceStep` captures reasoning steps, tool selection rationale, confidence
- `ObservabilityError` defined in `error.rs`
- All traits guarded by `#[cfg(feature = "telemetry")]` / `#[cfg_attr(...)]`
- All traits bound `Send + Sync`

---

### T-013: Event system and plugin traits
**Status:** [x] complete
**Requirement:** R-002.6, R-011.5, R-009.1, R-009.2, R-009.3, R-009.4, R-009.5, R-009.6
**Description:** Create the typed event system and the plugin module with trait, types, and error. Events stay flat in `core/events.rs` (shared enum, not a domain). Plugin gets a subdirectory.
**Files:**
- `src-tauri/src/core/events.rs` — define `SystemEvent` enum with all sub-event enums (`SessionEvent`, `WorkflowEvent`, `MemoryEvent`, `AgentLoopEvent`, `McpEvent`, `PluginEvent`, `ReliabilityEvent`, `AccountEvent`), `EventSender`/`EventReceiver` type aliases, `create_event_bus()` function (imports ID types from `shared::id`)
- `src-tauri/src/core/plugin/traits.rs` — define `PluginManifest`, `PluginCapability`, `PluginDependency`, `Plugin` trait, `ExtensionType`, `PluginHost` trait
- `src-tauri/src/core/plugin/error.rs` — define `PluginError` with module-level `Result<T>` alias
- `src-tauri/src/core/plugin/mod.rs` — barrel re-export
**Acceptance:**
- `SystemEvent` is a nested enum dispatched over dual channels (mpsc for critical, broadcast for informational)
- All subsystem events are represented as variants
- Events are `Clone` (required by broadcast channel)
- `Plugin` trait with async `activate()`, `deactivate()`, sync `manifest()`
- `PluginManifest` with name, version, capabilities (tools, personas, workflow node types, edit formats, review agents), dependencies, optional MCP config
- `PluginHost` trait with async `register_plugin()`, `unregister_plugin()`, sync `list_plugins()`, `get_extensions()`
- `PluginError` defined in `error.rs`
- Plugin isolation contract documented in doc comments (plugins cannot access host internals)
- Plugin error boundary documented (failure must not crash host)
- All traits bound `Send + Sync`

---

### T-014: Core module barrel exports, async boundary documentation, and safety policy
**Status:** [x] complete
**Requirement:** R-011.1, R-011.2, R-011.3, R-011.4
**Description:** Create the core module barrel re-export file and ensure all async/sync rationale, cancellation semantics, and `Send + Sync` constraints are documented across all trait files. Design cancellation semantics for each async trait method, not just document them generically.
**Files:**
- `src-tauri/src/core/mod.rs` — barrel re-export all core modules (agent_loop, session, workflow, memory, persona, mcp, model_router, observability, plugin, hooks, events, error)
**Acceptance:**
- `mod.rs` declares and re-exports all modules
- Every trait method across all files has explicit async/sync rationale in doc comments
- Async boundaries documented: model calls, tool invocations, disk I/O, MCP network calls, memory queries are async; pure computation is sync
- Each async trait method has a `// Cancellation:` doc comment specifying behavior if the future is dropped
- `Send + Sync` bounds on all trait objects, with rationale in module-level doc comments
- Event system contract documented: async via channels, consumers must not block producers
- `lib.rs` includes `#![deny(unsafe_code)]`

---

### T-015: Architecture documentation and ADRs
**Status:** [x] complete
**Requirement:** R-012.1, R-012.2, R-012.3, R-012.4, R-012.5
**Description:** Write the architecture overview document and all seven ADRs. The architecture doc visualizes system boundaries, data flows, and the trait dependency graph. Each ADR documents one key architectural decision with context, rationale, and consequences.
**Files:**
- `docs/architecture.md` — system architecture diagram (9 subsystems and relationships), runtime data flow (user input through TAOR cycle with workflow outer loop), trait dependency graph (who depends on whom), references to research synthesis
- `docs/adr/001-framework-free.md` — ADR: framework-free architecture with trait-based DI
- `docs/adr/002-mcp-native.md` — ADR: MCP as universal tool integration protocol
- `docs/adr/003-three-tier-memory.md` — ADR: three-tier memory architecture
- `docs/adr/004-graph-based-orchestration.md` — ADR: graph-based DAG workflow orchestration
- `docs/adr/005-trait-based-di.md` — ADR: trait-based dependency injection, no container
- `docs/adr/006-typed-event-system.md` — ADR: typed SystemEvent enum over broadcast channel
- `docs/adr/007-hook-composition.md` — ADR: individual hook traits via HookRegistry
**Acceptance:**
- `architecture.md` contains system diagram showing all 9 subsystems with call/event relationships
- Runtime data flow documented: user input -> session -> agent loop -> model/tools -> memory -> observe -> repeat
- Trait dependency graph shows constructor injection relationships
- Each ADR follows standard format: title, status, context, decision, consequences
- ADRs reference research synthesis findings that justify each choice
- Architecture doc references specific trait files for each subsystem
