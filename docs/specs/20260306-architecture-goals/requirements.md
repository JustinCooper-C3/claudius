# Feature: Architecture Goals & Basics

## Overview

Define the core architectural boundaries, trait interfaces, and design contracts for the Claudius platform. This spec does NOT implement anything -- it produces Rust trait definitions, architecture documentation, and ADRs that all future implementation specs build against. Every system boundary (agent loop, session, workflow, memory, persona, MCP, model router, observability, plugin) gets a trait contract specifying its guarantees, error semantics, async boundaries, and extension points. The output is the blueprint: the compiler-enforced contracts that make Claudius a platform rather than a pile of features.

This is Feature #3 in the Foundation Roadmap, following Tech Stack Selection (#1) and Standards & Conventions (#2). It consumes the project structure, error hierarchy, and DI patterns established by those specs and produces the trait files and architecture docs that the Full System Roadmap's 16 features implement against.

## Glossary

| Term | Definition |
|------|------------|
| TAOR | Think-Act-Observe-Repeat -- the agent execution loop pattern. Commodity infrastructure (~50 lines of core logic). |
| Trait-based DI | Rust idiom for dependency injection: define traits for domain boundaries, inject concrete implementations at app startup. The compiler enforces contracts. |
| Three-tier memory | Working memory (context window), episodic memory (session histories), semantic memory (knowledge graph). CPU cache hierarchy analogy for agent context. |
| Gate | A control point in a workflow DAG: auto (agent proceeds), review (pause for human), manual (human performs). |
| Persona | A composable reasoning lens that shapes how an agent thinks about a problem -- expertise domain, priority hierarchy, review criteria, blind spots. |
| MCP | Model Context Protocol -- the universal tool interface for agent-tool communication. 97M+ monthly SDK downloads. Non-negotiable for any new entrant. |
| A2A | Agent-to-Agent protocol -- companion to MCP for agent-agent coordination. Second priority after MCP. |
| Circuit breaker | Reliability pattern preventing runaway behavior (hallucination spirals, infinite retries). Opens when thresholds are exceeded. |
| Topology | A coordination DAG compiled from spec documents -- defines task boundaries, dependencies, delegation levels, and merge strategies for multi-agent dispatch. |
| Artifact | A typed output produced by a workflow node and consumed by downstream nodes (e.g., a spec produces a design, which feeds implementation). |
| Span | An observability unit representing a timed operation with context, following OpenTelemetry conventions. |

## User Stories

### US-001: Agent Loop Trait Contract
**As a** developer implementing the core agent loop,
**I want** a well-defined `AgentLoop` trait with explicit input/output types, lifecycle hooks, and extension points,
**So that** I can implement the TAOR cycle without ambiguity about what the loop owns versus what surrounding systems own.

**Acceptance Criteria:**
- [ ] R-001.1: An `AgentLoop` trait is defined with methods for `think()`, `act()`, `observe()`, and `should_continue()`, each with explicit input/output types
- [ ] R-001.2: The trait defines a `run()` method that orchestrates the TAOR cycle, calling think/act/observe in sequence until `should_continue()` returns false
- [ ] R-001.3: Extension points are defined for pre-think hooks (persona injection, context assembly), post-act hooks (observability, circuit breaker checks), and post-observe hooks (memory extraction)
- [ ] R-001.4: The trait specifies that model selection is NOT the loop's responsibility -- it receives a `ModelConfig` from the `ModelRouter`
- [ ] R-001.5: The trait specifies that tool dispatch is NOT the loop's responsibility -- it delegates to a `ToolDispatcher` trait
- [ ] R-001.6: Error semantics are defined: which errors terminate the loop, which trigger retry, which escalate to the session manager
- [ ] R-001.7: The trait is generic over its message type to support different conversation formats without coupling to a specific LLM provider

### US-002: Session Manager Trait Contract
**As a** developer building session persistence and crash recovery,
**I want** a `SessionManager` trait that defines the lifecycle guarantees for conversations,
**So that** I know exactly what state must be persisted, when persistence happens, and what crash recovery promises.

**Acceptance Criteria:**
- [ ] R-002.1: A `SessionManager` trait is defined with methods for `create_session()`, `persist_state()`, `create_checkpoint()`, `detect_orphans()`, and `recover_session()`
- [ ] R-002.2: The `SessionState` struct is defined with all fields that must survive a crash: conversation history, file context, tool state, active task, last summary, badge status
- [ ] R-002.3: Persistence guarantees are documented: continuous persistence (debounced, not just on clean exit), with explicit durability semantics (fsync or equivalent)
- [ ] R-002.4: Crash recovery contract specifies: orphan detection on startup, recovery options (resume/inspect/discard), and corruption detection with self-repair strategy
- [ ] R-002.5: Session state versioning is specified for rollback to earlier checkpoints
- [ ] R-002.6: The trait defines event emissions for state changes (`session:state_changed`, `session:checkpoint_reached`) consumed by other subsystems

### US-003: Workflow Orchestrator Trait Contract
**As a** developer building the workflow engine or the spec-to-topology compiler,
**I want** a `WorkflowEngine` trait that defines graph-based state machine semantics,
**So that** I can implement DAG execution, gate evaluation, and artifact flow against a clear contract.

**Acceptance Criteria:**
- [ ] R-003.1: A `WorkflowEngine` trait is defined with methods for `create_workflow()`, `execute_node()`, `evaluate_gate()`, `pause()`, `resume()`, and `rewind_to_node()`
- [ ] R-003.2: `WorkflowNode` type defines: id, node type, status (pending/running/completed/failed/skipped), agent config, gate type (auto/review/manual), input artifacts, output artifacts
- [ ] R-003.3: `WorkflowEdge` type defines dependency relationships with optional conditions for conditional branching
- [ ] R-003.4: Artifact flow contract specifies: artifacts are typed, produced by nodes, and automatically available to downstream nodes via dependency resolution
- [ ] R-003.5: Gate evaluation contract specifies: auto gates log reasoning and proceed, review gates pause and emit notification events, manual gates assign to human and block
- [ ] R-003.6: Pause/resume/rewind semantics are specified: pausing preserves all state, resuming can accept a modified plan, rewinding rolls back to a specific node's pre-execution state
- [ ] R-003.7: Template support is specified: workflows can be saved as templates and instantiated from templates
- [ ] R-003.8: Decision logging contract specifies: every auto-gate decision records reasoning, timestamp, and confidence for audit

### US-004: Memory System Trait Contracts
**As a** developer implementing the three-tier memory system,
**I want** separate trait definitions for each memory tier with explicit promotion rules and query patterns,
**So that** I can implement each tier independently while ensuring they compose correctly.

**Acceptance Criteria:**
- [ ] R-004.1: A `WorkingMemoryStore` trait is defined for context window management with methods for `get_context()`, `compact()`, and `health_score()`
- [ ] R-004.2: An `EpisodicMemoryStore` trait is defined for session history storage with methods for `store()`, `query_by_time()`, `query_by_similarity()`, and `query_by_tags()`
- [ ] R-004.3: A `SemanticMemoryStore` trait is defined for the knowledge graph with methods for `add_entity()`, `add_relation()`, `query_structural()`, and `query_by_type()`
- [ ] R-004.4: Tier promotion rules are specified: working memory compaction extracts entries into episodic memory; episodic memory distillation promotes patterns into semantic memory
- [ ] R-004.5: A `MemoryRouter` trait is defined for cross-tier queries with a unified `query()` method that searches all tiers and returns ranked, deduplicated results
- [ ] R-004.6: Confidence scoring contract specifies: every memory entry has a confidence score, and contradiction detection is a required operation on write
- [ ] R-004.7: Memory health metrics are specified: per-tier size, staleness, contradiction count, and overall health score
- [ ] R-004.8: Cross-project sharing boundaries are specified: opt-in per project, with category-level granularity (conventions, patterns, decisions)

### US-005: Persona Engine Trait Contract
**As a** developer implementing persona gates or quality review agents,
**I want** a `Persona` trait that defines how reasoning lenses compose and how multi-perspective consensus works,
**So that** I can build review agents and perspective orchestration against a stable contract.

**Acceptance Criteria:**
- [ ] R-005.1: A `Persona` data struct is defined with fields for expertise domain, priority hierarchy, review criteria, blind spots, and prompt template, and a `PersonaEngine` trait provides the execution interface
- [ ] R-005.2: Composition rules are specified: personas can be stacked (merged), with explicit rules for priority conflict resolution when stacking
- [ ] R-005.3: An `execute_pass()` method is defined that takes an artifact and model config, returning a `PersonaPass` with verdict (approve/object/abstain), findings, and reasoning
- [ ] R-005.4: Consensus protocol is specified: `ConsensusGate` collects N passes, requires configurable N-of-M approvals, with objections blocking by default
- [ ] R-005.5: Dissent logging contract specifies: overruled personas have their reasoning preserved with the override reason and overrider identity
- [ ] R-005.6: The trait is model-independent: any persona can run on any model tier (the persona defines *how* to think, the model router decides *what thinks*)

### US-006: MCP Integration Layer Trait Contracts
**As a** developer integrating external tools or exposing Claudius capabilities to other agents,
**I want** `McpClient` and `McpServer` trait definitions with tool registration and protocol abstraction,
**So that** I can implement MCP compliance without coupling to a specific protocol version.

**Acceptance Criteria:**
- [ ] R-006.1: An `McpClient` trait is defined with methods for `connect()`, `discover_tools()`, `invoke_tool()`, and `disconnect()`
- [ ] R-006.2: An `McpServer` trait is defined with methods for `start()`, `register_handler()`, `expose_tools()`, and `stop()`
- [ ] R-006.3: A `ToolRegistry` trait is defined that aggregates tools from local registration and MCP client discovery into a unified namespace
- [ ] R-006.4: Protocol abstraction layer is specified: a `ProtocolAdapter` trait that shields internals from MCP version changes and future A2A support
- [ ] R-006.5: Tool registration contract specifies: tools are registered via DI with name, description, input schema (JSON Schema), and handler function
- [ ] R-006.6: Error handling for tool invocation is specified: timeout, tool-not-found, tool-execution-failure, and protocol-error are distinct error variants

### US-007: Model Router Trait Contract
**As a** developer implementing model selection or cost-aware routing,
**I want** a `ModelRouter` trait that defines how models are selected per task type,
**So that** I can implement architect/editor separation and cost-aware fallback chains.

**Acceptance Criteria:**
- [ ] R-007.1: A `ModelRouter` trait is defined with a `route()` method that takes task context (type, complexity, budget) and returns a `ModelConfig`
- [ ] R-007.2: Routing criteria are specified: task type (think/edit/summarize/review), complexity estimate, cost ceiling, and model preference overrides
- [ ] R-007.3: Fallback chain contract specifies: if the preferred model is unavailable or over budget, the router tries alternatives in priority order
- [ ] R-007.4: Architect/editor separation is specified as a routing pattern: reasoning tasks route to high-capability models, code editing tasks route to cost-effective models
- [ ] R-007.5: The `ModelConfig` struct is defined with: provider, model name, temperature, max tokens, and system prompt
- [ ] R-007.6: Cost tracking integration point is specified: every routing decision emits cost metadata consumed by the usage tracker

### US-008: Observability Contract
**As a** developer implementing any Claudius subsystem,
**I want** a clear observability contract that specifies what gets traced, logged, and metered,
**So that** I can instrument my code consistently and debugging is never "add logging after the fact."

**Acceptance Criteria:**
- [ ] R-008.1: A `Tracer` trait is defined following OpenTelemetry conventions with methods for `start_span()`, `end_span()`, `add_event()`, and `set_attribute()`
- [ ] R-008.2: Required spans are enumerated: agent loop turn, tool invocation, model call, workflow node execution, gate evaluation, memory query, MCP call
- [ ] R-008.3: A `Metrics` trait is defined for counters, gauges, and histograms covering: turn count, tool call duration, model token usage, workflow node duration, memory tier sizes, error rates
- [ ] R-008.4: Structured log event format is specified: level, timestamp, span context, subsystem tag, message, and structured fields
- [ ] R-008.5: Cost attribution contract specifies: every model call records token count and estimated cost, attributed to session, project, and account
- [ ] R-008.6: Thinking trace contract specifies: agent reasoning steps, tool selection rationale, and decision chains are capturable (not just final outputs)
- [ ] R-008.7: All observability traits are behind feature flags so they can be compiled out for minimal overhead in production

### US-009: Plugin Boundary Contract
**As a** developer designing the plugin system or building a plugin,
**I want** a `PluginHost` trait and registration protocol that define where plugins can hook in,
**So that** extension points are designed into the architecture from day one, even if the plugin runtime comes later.

**Acceptance Criteria:**
- [ ] R-009.1: A `Plugin` trait is defined with lifecycle methods: `activate()`, `deactivate()`, and `manifest()` returning a `PluginManifest`
- [ ] R-009.2: `PluginManifest` struct is defined with: name, version, capabilities (tools, personas, workflow node types, edit formats, review agents), and dependencies
- [ ] R-009.3: Extension point registry is specified: a `PluginHost` trait with `register_extension()` and `unregister_extension()` methods for each extension type
- [ ] R-009.4: Plugin isolation contract specifies: plugins run in isolated contexts and cannot access host internals except through defined extension points
- [ ] R-009.5: Plugin error boundaries are specified: a plugin failure must not crash the host; errors are contained and reported through the observability system
- [ ] R-009.6: The manifest format is forward-compatible with MCP-based distribution (plugins are or wrap MCP servers)

### US-010: Cross-Cutting Error Propagation Contract
**As a** spec writer designing features that span multiple system boundaries,
**I want** a documented error propagation model that defines how errors flow across trait boundaries,
**So that** I can design error handling in my feature spec without guessing how upstream/downstream systems behave.

**Acceptance Criteria:**
- [ ] R-010.1: A typed error hierarchy is defined with top-level categories: `AgentLoopError`, `SessionError`, `WorkflowError`, `MemoryError`, `McpError`, `ModelError`, `PluginError`, `ToolError`, `ObservabilityError`, `PersonaError`
- [ ] R-010.2: Each error type includes: error code (enum), human-readable message, optional cause chain, and severity (recoverable/fatal/transient)
- [ ] R-010.3: Cross-boundary error propagation rules are documented: which errors propagate up, which are handled locally, which trigger circuit breakers
- [ ] R-010.4: The `Result<T, E>` pattern is mandated for all trait methods -- no panics for expected error cases
- [ ] R-010.5: Error context enrichment rules are specified: each boundary crossing adds context (which subsystem, what operation, relevant IDs) without losing the original cause

### US-011: Async Boundary Contract
**As a** developer implementing any trait in this architecture,
**I want** clear documentation of which trait methods are async, which are sync, and where the async boundaries lie,
**So that** I don't accidentally block the Tokio runtime or create unexpected concurrency issues.

**Acceptance Criteria:**
- [ ] R-011.1: Every trait method is explicitly marked as `async` or sync with rationale documented
- [ ] R-011.2: Async boundaries are identified: model calls, tool invocations, disk I/O (persistence), MCP network calls, and memory queries are async; pure computation (routing decisions, schema validation) is sync
- [ ] R-011.3: Cancellation semantics are specified: what happens when an async operation is cancelled mid-flight (e.g., user aborts a workflow node)
- [ ] R-011.4: Concurrency constraints are documented: which traits are `Send + Sync`, which use interior mutability, which require exclusive access
- [ ] R-011.5: The event system contract specifies: events are emitted asynchronously via channels, consumers must not block producers

### US-012: Architecture Documentation
**As a** new contributor or spec writer joining the project,
**I want** a `docs/architecture.md` that visualizes the system boundaries and data flows,
**So that** I can understand how the pieces fit together without reading every trait file.

**Acceptance Criteria:**
- [ ] R-012.1: A system architecture diagram shows all nine subsystems and their relationships (who calls whom, who emits events to whom)
- [ ] R-012.2: The runtime data flow is documented: user input -> session -> agent loop -> model/tools -> memory -> observe -> repeat, with workflow orchestration as the outer loop
- [ ] R-012.3: The trait dependency graph is documented: which traits depend on which other traits (e.g., `AgentLoop` depends on `ToolDispatcher`, `ModelRouter`, `Tracer`)
- [ ] R-012.4: Initial ADRs are produced for the key architectural decisions: framework-free architecture, MCP-native integration, three-tier memory, graph-based orchestration, trait-based DI
- [ ] R-012.5: The document references the research synthesis findings that justify each architectural choice

## Out of Scope

- **Implementation code.** This spec produces trait definitions, type definitions, architecture docs, and ADRs. No concrete implementations, no business logic, no tests against implementations.
- **Storage backend selection.** rusqlite is decided (Tech Stack spec), but schema design, migration strategy, and query patterns are deferred to implementation specs.
- **UI/UX design.** The workspace, tabs, badges, and session resume panel are defined in the Full System Roadmap. This spec only defines the backend traits those features consume.
- **Edit format system.** The specific edit formats (search/replace blocks, unified diffs, etc.) are an implementation concern for the agent loop spec.
- **Sandboxing strategy.** Plugin isolation and tool execution sandboxing are implementation details deferred to their respective specs.
- **A2A protocol support.** MCP is the priority. A2A is mentioned as a future protocol the `ProtocolAdapter` should accommodate but is not designed here.
- **Review agent specializations.** The persona trait defines the contract; specific review agent personas (code, security, compliance, UX) are defined in the Quality Gates spec.
- **Concrete workflow templates.** The workflow engine trait supports templates; specific templates ("new feature end-to-end", "bug triage") are created during workflow engine implementation.
- **Kuzu/graph DB specifics.** The semantic memory trait is defined; the graph storage backend choice (Kuzu) is a Phase 3 implementation detail.

## Dependencies

- **specs/20260306-standards-conventions/** (Feature #2, Foundation Roadmap): Must be completed first. This spec consumes the project directory structure, error handling patterns, DI conventions, logging standards, and module boundary rules established there. Trait files will be placed according to the directory scaffold it defines.
- **Tech Stack Selection** (Feature #1, Foundation Roadmap): Confirmed decisions on Rust + Tokio, trait-based DI, rusqlite, Tauri v2, Vue 3, clap, serde. These constrain the trait designs (e.g., async via Tokio, serialization via serde, no DI container).
- **Research Synthesis** (`docs/research/20260306-ai-coding-landscape/02-synthesis.md`): Architectural patterns, competitive analysis, and risk mitigations that justify every design choice in this spec.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Product Vision | `CLAUDIUS.md` | Feature areas, problem space, phasing -- the "why" behind every subsystem |
| Research Synthesis | `docs/research/20260306-ai-coding-landscape/02-synthesis.md` | Competitive landscape, architectural patterns (TAOR commodity, three-tier memory, MCP consensus, 17x error trap), risk mitigations |
| Foundation Roadmap | `docs/roadmaps/claudius-foundation/roadmap.md` | Feature #3 definition, dependency chain, tech stack decisions, open questions resolved |
| Foundation Domain Analysis | `docs/roadmaps/claudius-foundation/domain-analysis.md` | Entity definitions, relationships, expected operations, file structure previews for all architecture domains |
| Full System Roadmap | `docs/roadmaps/claudius-full-system/roadmap.md` | 16 features across 5 phases that implement against these contracts; dependency graph showing what depends on what |
| Full System Domain Analysis | `docs/roadmaps/claudius-full-system/domain-analysis.md` | Detailed entity definitions, relationships, cascade rules, and event/data flow for all 14 domains |
| Agent Loop Research | `docs/research/20260306-ai-coding-landscape/02-research/agent-loop-architecture.md` | TAOR pattern, architect/editor separation, edit format problem, Claude Code internals |
| Multi-Agent Orchestration Research | `docs/research/20260306-ai-coding-landscape/02-research/multi-agent-orchestration.md` | 17x error trap, topology-aware coordination, spec-driven decomposition, CCPM analysis |
| Memory & Context Research | `docs/research/20260306-ai-coding-landscape/02-research/memory-and-context.md` | Three-tier memory consensus, "lost in the middle" problem, Mem0 analysis, code-aware memory gap |
| Frameworks & Protocols Research | `docs/research/20260306-ai-coding-landscape/02-research/frameworks-and-protocols.md` | MCP/A2A protocol stack, LangGraph patterns, plugin architecture, DI patterns |
| Failure Modes Research | `docs/research/20260306-ai-coding-landscape/02-research/failure-modes-reliability.md` | Circuit breakers, hallucination spirals, hybrid pipeline-agentic architecture, observability gap |

## Open Questions

- [x] ~~OQ-1: **Trait granularity for agent loop hooks**~~ DECIDED: Individual traits (`PreThinkHook`, `PostActHook`, `PostObserveHook`) composed via a `HookRegistry` struct that holds `Vec<Arc<dyn XxxHook>>` per hook type. Each hook is a single-method trait — tiny, testable, zero ceremony. The registry runs them in order, giving middleware-style composability with compile-time type safety. Persona engine implements `PreThinkHook`, circuit breaker implements `PostActHook`, memory extraction implements `PostObserveHook` — each concern touches only its hook.
- [x] ~~OQ-2: **Async trait design**~~ DECIDED: Native async traits (stable since Rust 1.75) as the default. Use `async_trait` crate ONLY where `dyn` dispatch is required (trait objects behind `Box<dyn Trait>`). This gives us zero-cost async for concrete types and boxed futures only where polymorphism demands it. Review per-trait during design phase.
- [x] ~~OQ-3: **Error propagation across Tokio task boundaries**~~ DECIDED: `JoinHandle<Result<T, E>>` for short-lived tasks (single tool call, single model call). `tokio::sync::mpsc` channels for long-running tasks (workflow nodes, agent loops) that need to stream progress and errors back to the orchestrator. Standard Tokio patterns — no need to invent.
- [x] ~~OQ-4: **Event system design**~~ DECIDED: Hybrid typed enum + single channel. A `SystemEvent` enum with nested variants (`Session(SessionEvent)`, `Workflow(WorkflowEvent)`, `Memory(MemoryEvent)`, etc.) over a single `tokio::sync::broadcast` channel. Subscribers pattern-match on variants they care about. Adding a new event variant forces the compiler to flag every unhandled match — that's a feature, not a bug. Enums over polymorphism, exhaustive matching over dynamic dispatch. The Rust way. **Design phase evolved this to dual-channel:** `mpsc` for critical events (guaranteed delivery) and `broadcast` for informational events (fire-and-forget). See design.md Section 9.
- [x] ~~OQ-5: **Memory trait -- single unified trait vs per-tier traits?**~~ DECIDED: Per-tier traits + MemoryRouter. The whole point of three-tier memory is that each tier has different storage characteristics, query patterns, and lifecycle. A unified trait would be a god-object. Per-tier traits let us implement SQLite-backed episodic memory in Phase 1 and swap in Kuzu for semantic memory in Phase 3 without touching the others.
- [x] ~~OQ-6: **Plugin isolation mechanism**~~ DECIDED: Deferred to Phase 4. The `Plugin` trait and `PluginManifest` contracts are designed now — they don't change regardless of isolation mechanism. Leaning toward MCP-native (plugins as MCP servers) for tool plugins + WASM (wasmtime) for deeper integrations (personas, workflow nodes), but the decision is punted until we actually build the plugin runtime. Define the contracts, not the sandbox.
- [x] ~~OQ-7: **Model router -- static config vs dynamic routing?**~~ DECIDED: Static config first. Define routing rules in TOML config (task type → model mapping, cost ceilings, fallback chains). Dynamic/adaptive routing is a Phase 3+ optimization — premature optimization of model selection is the root of all evil when we don't even have usage data yet.
- [x] ~~OQ-8: **Observability overhead budget**~~ DECIDED: Both. Compile-time feature flags (`#[cfg(feature = "telemetry")]`) for zero-cost opt-out in minimal builds, plus runtime sampling rate for production tuning. Default: all tracing ON in dev, sampling in production. The binary size cost of tracing instrumentation is negligible; the runtime cost is controlled by the subscriber.
- [x] ~~OQ-9: **`Send + Sync` defaults**~~ DECIDED: Default to `Send + Sync` on all trait objects, relax only where proven unnecessary. In async Rust with Tokio, you almost always need `Send` for trait objects used across `.await` points. Starting permissive and tightening is painful (adding bounds breaks callers); starting strict and relaxing is easy (removing bounds is backwards-compatible).

## Review

_Not yet reviewed. Run `/spec-review architecture-goals` to analyze this document against the codebase._
