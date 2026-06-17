# Claudius System Architecture

## Subsystem Map

Claudius is composed of 10 core subsystems, 2 cross-cutting concerns, and 1 extension layer. All are defined as traits in `crates/claudius-core/src/core/` with no concrete implementations in core.

### Subsystems and Relationships

```
User Input
  |
  v
SessionManager --> [SystemEvent::Session]
  |
  +---> Provider (LLM execution API)
  |       |
  |       +---> ClaudeCodeProvider: spawns Claude CLI, reads stream-json
  |       +---> MessagesApiProvider (future): uses AgentLoop internally
  |
  +---> AgentLoop (TAOR cycle — used by MessagesApiProvider, NOT by ClaudeCodeProvider)
  |       |
  |       +---> ModelRouter (task-based model selection)
  |       +---> ToolDispatcher --> McpClient (MCP tool invocation)
  |       +---> HookRegistry
  |               +---> PreThinkHook (persona injection, context assembly)
  |               +---> PostActHook (circuit breaker, observability)
  |               +---> PostObserveHook (memory extraction, summarization)
  |
  +---> WorkflowEngine (DAG orchestration)
  |       +---> spawns AgentLoop per node
  |       +---> PersonaEngine (multi-pass review, consensus)
  |       +---> GateType: auto / review / manual
  |
  +---> MemoryRouter (cross-tier query)
          +---> WorkingMemoryStore (session context, compaction)
          +---> EpisodicMemoryStore (timestamped entries, similarity search)
          +---> SemanticMemoryStore (entities, relations, structural queries)

Cross-cutting (injected into all subsystems via Arc<dyn Trait>):
  - Tracer (spans, events, cost attribution) [feature-gated: telemetry]
  - Metrics (counters, gauges, histograms) [feature-gated: telemetry]
  - EventBus: SystemEvent enum over dual channels (mpsc critical, broadcast info)

Extension layer:
  - PluginHost (manifest, lifecycle, capability registration)
  - McpServer (expose Claudius tools to external agents)
```

### Subsystem Inventory

| Subsystem | Trait file | Primary trait | Purpose |
|-----------|-----------|---------------|---------|
| Agent Loop | `core/agent_loop/traits.rs` | `AgentLoop`, `ToolDispatcher` | TAOR cycle orchestration, tool dispatch |
| Provider | `core/provider/traits.rs` | `Provider` | LLM execution: spawn, stream events, cancel |
| Session | `core/session/traits.rs` | `SessionManager` | Lifecycle, persistence, crash recovery |
| Workflow | `core/workflow/traits.rs` | `WorkflowEngine` | DAG execution, gates, templates |
| Memory (Working) | `core/memory/working.rs` | `WorkingMemoryStore` | Session context, compaction, tier promotion |
| Memory (Episodic) | `core/memory/episodic.rs` | `EpisodicMemoryStore` | Time-indexed entries, similarity search |
| Memory (Semantic) | `core/memory/semantic.rs` | `SemanticMemoryStore` | Entities, relations, structural queries |
| Memory (Router) | `core/memory/router.rs` | `MemoryRouter` | Cross-tier query, ranked dedup |
| Persona | `core/persona/traits.rs` | `PersonaEngine` | Multi-pass review, consensus protocol |
| MCP | `core/mcp/` | `McpClient`, `McpServer`, `ToolRegistry`, `ProtocolAdapter` | Universal tool integration |
| Model Router | `core/model_router/traits.rs` | `ModelRouter` | Task-type routing, architect/editor split |
| Observability | `core/observability/traits.rs` | `Tracer`, `Metrics` | Spans, cost attribution, thinking traces |
| Plugin | `core/plugin/traits.rs` | `Plugin`, `PluginHost` | Extension lifecycle, capability registry |
| Hooks | `core/hooks.rs` | `PreThinkHook`, `PostActHook`, `PostObserveHook` | Cross-cutting agent loop concerns |
| Events | `core/events.rs` | `SystemEvent` enum | Typed dual-channel event bus |

---

## Runtime Data Flow

The agent loop follows the Think-Act-Observe-Repeat (TAOR) pattern. The workflow engine provides the outer coordination loop.

```
1. User Input
   -> SessionManager.create_session() or restore existing
   -> WorkflowEngine resolves next node (or direct AgentLoop for single tasks)

2. AgentLoop.run(messages, config, hooks)
   |
   +-- [PreThinkHooks] mutate messages + config
   |     - PersonaInjectionHook: prepend persona system prompt
   |     - ContextAssemblyHook: query MemoryRouter, assemble context
   |
   +-- [Think] AgentLoop.think()
   |     -> ModelRouter.route(task_type, complexity) -> ModelConfig
   |     -> LLM API call (async) -> ThinkResult
   |
   +-- [Act] AgentLoop.act()
   |     -> ToolDispatcher.dispatch() -> McpClient.invoke_tool() (async)
   |     -> ActResult with side effects
   |
   +-- [PostActHooks] inspect result
   |     - CircuitBreakerHook: check turn count, diff size -> HookAction
   |     - ObservabilityHook: record span, tool call chain
   |
   +-- [Observe] AgentLoop.observe()
   |     -> Process tool results, update working memory
   |     -> ObserveResult with context updates
   |
   +-- [PostObserveHooks] extract knowledge
   |     - MemoryExtractionHook: promote entries to episodic/semantic
   |     - SummarizationHook: compress working memory if needed
   |
   +-- [should_continue?] sync decision
   |     -> Continue: loop back to PreThinkHooks
   |     -> Terminate: return AgentLoopOutcome

3. WorkflowEngine post-node
   -> Gate evaluation: auto (log + proceed) / review (pause) / manual (block)
   -> Artifact passing between nodes
   -> Next node or workflow complete

4. Throughout:
   -> Tracer records spans per turn, tool call, model call
   -> EventBus broadcasts SystemEvent variants
   -> SessionManager persists state (debounced)
```

---

## Trait Dependency Graph

Constructor injection relationships -- who receives whom as `Arc<dyn Trait>`.

```
Provider (public execution API — what commands call)
  <- ModelRouter (for model selection)
  Note: ClaudeCodeProvider has NO trait deps (stateless, spawns CLI)
        MessagesApiProvider (future) would inject AgentLoop

AgentLoop (internal TAOR cycle — only for providers that run their own loop)
  <- ModelRouter
  <- ToolDispatcher
  <- HookRegistry
  <- Tracer (optional, feature-gated)

ToolDispatcher
  <- ToolRegistry
  <- McpClient

HookRegistry
  <- Vec<Arc<dyn PreThinkHook>>
  <- Vec<Arc<dyn PostActHook>>
  <- Vec<Arc<dyn PostObserveHook>>

WorkflowEngine
  <- AgentLoop (factory or instance per node)
  <- PersonaEngine
  <- SessionManager (state persistence)
  <- Tracer (optional)

SessionManager
  <- EventBus (EventSender)

MemoryRouter
  <- WorkingMemoryStore
  <- EpisodicMemoryStore
  <- SemanticMemoryStore

PersonaEngine
  <- ModelRouter (model-independent: any persona on any model)

McpClient
  <- ProtocolAdapter

McpServer
  <- Vec<Arc<dyn McpToolHandler>>

PluginHost
  <- ToolRegistry (for tool extension)
  <- EventBus (for plugin lifecycle events)
```

All trait objects are `Arc<dyn Trait + Send + Sync>`. Composition root lives in `app.rs` (future), wiring concrete implementations to trait bounds.

---

## Key Architecture Decisions

See `docs/adr/` for full rationale:

- [ADR-001](adr/001-framework-free.md) -- Framework-free architecture
- [ADR-002](adr/002-mcp-native.md) -- MCP as universal tool integration
- [ADR-003](adr/003-three-tier-memory.md) -- Three-tier memory architecture
- [ADR-004](adr/004-graph-based-orchestration.md) -- Graph-based DAG workflow
- [ADR-005](adr/005-trait-based-di.md) -- Trait-based DI, no container
- [ADR-006](adr/006-typed-event-system.md) -- Typed SystemEvent enum, dual-channel
- [ADR-007](adr/007-hook-composition.md) -- Individual hook traits via HookRegistry
- [ADR-008](adr/008-llm-execution-architecture.md) -- LLM execution: CLI headless mode (amended 2x)
- [ADR-009](adr/009-web-portability.md) -- Web portability constraint

### Provider vs AgentLoop

The `Provider` trait is the **public execution API** — what commands and services call to run prompts. The `AgentLoop` trait is an **internal implementation detail** for providers that run their own Think-Act-Observe-Repeat cycle.

`ClaudeCodeProvider` implements `Provider` only. It spawns a Claude CLI process and streams events. Claude Code handles the TAOR cycle internally. A future `MessagesApiProvider` would implement `Provider` and use `AgentLoop` internally for its own TAOR loop against the Messages API.

See `crates/claudius-core/src/core/provider/traits.rs` for the full reconciliation docs.

## References

- Research synthesis: `docs/research/20260306-ai-coding-landscape/02-synthesis.md`
- Design doc: `specs/20260306-architecture-goals/design.md`
- Trait source (core): `crates/claudius-core/src/core/`
- Trait source (Tauri shell): `src-tauri/src/commands/`
