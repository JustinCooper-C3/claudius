# Claudius Foundation -- Domain Analysis

> Technical deep-dive for spec writers. Covers domain boundaries, entities, operations, and data flows for the foundation milestone.

---

## Domain Map

```
+------------------+     +------------------------+     +----------------------------+
|  Tech Stack      |     |  Standards &           |     |  Architecture Goals        |
|  Selection       |---->|  Conventions           |---->|  & Basics                  |
|                  |     |                        |     |                            |
|  - Runtime       |     |  - Project structure   |     |  - Agent loop boundary     |
|  - Package mgr   |     |  - Module boundaries   |     |  - Session manager         |
|  - Build tools   |     |  - Naming conventions  |     |  - Workflow orchestrator    |
|  - Test runner   |     |  - Error patterns      |     |  - Memory system           |
|  - Storage       |     |  - DI patterns         |     |  - Persona engine          |
|  - CLI framework |     |  - Config management   |     |  - MCP integration layer   |
|  - MCP SDK       |     |  - Logging standards   |     |  - Model router            |
|  - DI container  |     |  - Export conventions   |     |  - Observability contract  |
|  - Validation    |     |                        |     |  - Plugin boundary         |
+------------------+     +------------------------+     +----------------------------+
                                                                    |
                                                                    v
                                                        +----------------------------+
                                                        |  Runnable Skeleton / POC   |
                                                        |                            |
                                                        |  - Tauri v2 scaffold       |
                                                        |  - Rust backend (Tokio,    |
                                                        |    command, rusqlite)       |
                                                        |  - Vue 3 + Vite frontend   |
                                                        |  - xterm.js terminal       |
                                                        |  - Build validation        |
                                                        |  - CI baseline tests       |
                                                        +----------------------------+

Outputs:               Outputs:                      Outputs:                    Outputs:
  package.json           CLAUDE.md updates              docs/architecture.md        src-tauri/ (Rust backend)
  tsconfig.json          docs/standards.md              docs/adr/ (initial ADRs)    src/ (Vue frontend)
  vitest.config.ts       .eslintrc / biome.json         Interface definition files   Cargo.toml, tauri.conf.json
  .nvmrc / .node-version src/ directory scaffold         src/ scaffold with          vitest + cargo test passing
                                                          boundaries                 Working dev + build pipeline
```

---

## Domain 1: Tech Stack Selection

### Entities

| Entity | Description | Key Attributes |
|--------|-------------|----------------|
| Runtime Config | Node.js version, ES module settings | `engines`, `type: "module"` |
| Package Manifest | `package.json` with dependencies | `dependencies`, `devDependencies`, `scripts` |
| TypeScript Config | Compiler options, path aliases | `target`, `module`, `paths`, `strict` |
| Test Config | Vitest configuration | `globals`, `environment`, `coverage` |
| Build Config | Build pipeline settings | Entry points, output formats, sourcemaps |

### Relationships

- Package Manifest drives what's available to all other domains
- TypeScript Config constrains coding patterns (decorators, path aliases, strict mode)
- Test Config depends on TypeScript Config (same module resolution)
- Build Config depends on TypeScript Config (same target/module settings)

### Expected Operations

| Operation | Artifact | Description |
|-----------|----------|-------------|
| Initialize project | `package.json` | Create manifest with chosen runtime, deps |
| Configure TypeScript | `tsconfig.json`, `tsconfig.build.json` | Strict mode, ESM, path aliases |
| Configure testing | `vitest.config.ts` | Test runner setup, coverage thresholds |
| Configure build | `tsup.config.ts` or equivalent | Build pipeline for CLI distribution |
| Configure linting | `.eslintrc.js` or `biome.json` | Code quality enforcement |
| Pin Node version | `.nvmrc` or `.node-version` | Reproducible runtime across machines |
| Configure MCP SDK | MCP client/server deps | `@modelcontextprotocol/sdk` setup |

### File Structure Preview

```
claudius/
  package.json
  tsconfig.json
  tsconfig.build.json
  vitest.config.ts
  biome.json (or .eslintrc.js)
  .nvmrc
  src/
    (created empty, populated by Standards spec)
```

---

## Domain 2: Standards & Conventions

### Entities

| Entity | Description | Key Attributes |
|--------|-------------|----------------|
| Project Layout | Directory structure convention | Core, features, shared, types |
| Module Boundary | Import restriction rules | Core cannot import features |
| Error Type | Typed error hierarchy | `code`, `statusCode`, `cause` |
| Config Schema | Validated configuration shape | Project, user, session layers |
| Log Entry | Structured log format | Level, timestamp, context, message |
| DI Token | Dependency injection identifier | Symbol-based, typed |

### Relationships

- Module Boundaries enforce the architecture from Domain 3
- Error Types are shared across all future domains (agent loop, MCP, memory)
- Config Schema layers: project < user < session (each overrides the previous)
- DI Tokens connect interfaces (Domain 3) to implementations (future specs)

### Expected Operations

| Operation | Artifact | Description |
|-----------|----------|-------------|
| Define project layout | `docs/standards.md`, directory scaffold | Document and create src/ structure |
| Define error hierarchy | `src/core/errors/` | Base error classes, error codes enum |
| Define config schema | `src/core/config/` | Zod schemas for config layers, loader |
| Define DI conventions | `src/core/di/` | Token definitions, container setup |
| Define logging standard | `src/core/logging/` | Structured logger interface |
| Update CLAUDE.md | `CLAUDE.md` | Tech Stack section, Code Standards updates |
| Configure import restrictions | ESLint/Biome rules or TSConfig paths | Enforce core/features boundary |

### File Structure Preview

```
src/
  core/
    errors/
      index.ts          # Base error classes
      codes.ts          # Error code enum
    config/
      schema.ts         # Zod config schemas
      loader.ts         # Config loading + layering
    di/
      tokens.ts         # DI token definitions
      container.ts      # Container bootstrap
    logging/
      index.ts          # Logger interface + factory
    types/
      index.ts          # Shared core types
  features/
    (empty -- populated by future feature specs)
  shared/
    (empty -- shared utilities added as needed)
```

---

## Domain 3: Architecture Goals & Basics

### Entities

| Entity | Description | Key Attributes |
|--------|-------------|----------------|
| AgentLoop | TAOR cycle controller | think, act, observe, shouldContinue |
| Session | Conversation lifecycle | id, state, history, metadata, summary |
| WorkflowGraph | DAG of task nodes | nodes, edges, state, current |
| WorkflowNode | Single task in a workflow | id, type, status, inputs, outputs, gate |
| MemoryTier | One of three memory layers | tier (working/episodic/semantic), store, retriever |
| Persona | Reasoning lens definition | name, expertise, priorities, constraints |
| MCPClient | Outbound MCP connection | transport, tools, resources |
| MCPServer | Inbound MCP interface | capabilities, handlers |
| ModelRoute | Model selection rule | task type, model, fallback, cost ceiling |
| Trace | Observability record | span, events, metrics, parent |
| PluginManifest | Extension declaration | name, version, contributes (tools, commands, personas) |

### Relationships

```
Session ---uses---> AgentLoop
Session ---has---> MemoryTier (working)
AgentLoop ---dispatches-to---> MCPClient (tool calls)
AgentLoop ---shaped-by---> Persona
AgentLoop ---routed-by---> ModelRoute
WorkflowGraph ---contains---> WorkflowNode[]
WorkflowNode ---may-spawn---> Session (agent execution)
WorkflowNode ---produces---> artifacts (fed to downstream nodes)
MemoryTier(working) ---promotes-to---> MemoryTier(episodic)
MemoryTier(episodic) ---distills-to---> MemoryTier(semantic)
Trace ---records---> AgentLoop decisions, MCPClient calls, WorkflowNode transitions
PluginManifest ---contributes---> tools, commands, personas, workflow node types
```

### Expected Operations

This domain produces **interface definitions and architecture documentation**, not implementations. Operations are documentation and design artifacts.

| Operation | Artifact | Description |
|-----------|----------|-------------|
| Define agent loop interface | `src/core/types/agent-loop.ts` | IAgentLoop, ThinkResult, ActResult, ObserveResult |
| Define session interface | `src/core/types/session.ts` | ISession, SessionState, SessionMetadata |
| Define workflow interfaces | `src/core/types/workflow.ts` | IWorkflowGraph, IWorkflowNode, GateType, NodeStatus |
| Define memory interfaces | `src/core/types/memory.ts` | IMemoryTier, IMemoryStore, IMemoryRetriever, MemoryEntry |
| Define persona interface | `src/core/types/persona.ts` | IPersona, PersonaConfig, ReasoningLens |
| Define MCP interfaces | `src/core/types/mcp.ts` | IMCPClient, IMCPServer, ToolRegistration |
| Define model router interface | `src/core/types/model-router.ts` | IModelRouter, ModelRoute, RoutingDecision |
| Define observability contract | `src/core/types/observability.ts` | ITracer, ISpan, IMetrics |
| Define plugin interface | `src/core/types/plugin.ts` | IPlugin, PluginManifest, ExtensionPoint |
| Write architecture doc | `docs/architecture.md` | System overview, boundaries, data flows |
| Write initial ADRs | `docs/adr/` | Key decisions with rationale |

### File Structure Preview

```
src/
  core/
    types/
      agent-loop.ts     # Agent loop contract
      session.ts        # Session lifecycle contract
      workflow.ts        # Workflow orchestration contract
      memory.ts         # Three-tier memory contract
      persona.ts        # Persona system contract
      mcp.ts            # MCP integration contract
      model-router.ts   # Model routing contract
      observability.ts  # Tracing and metrics contract
      plugin.ts         # Plugin extension contract
      index.ts          # Barrel export

docs/
  architecture.md       # System overview diagram and narrative
  adr/
    001-framework-free.md
    002-mcp-native.md
    003-three-tier-memory.md
    004-graph-based-orchestration.md
```

---

## Domain 4: Runnable Skeleton / POC

### Entities

| Entity | Description | Key Attributes |
|--------|-------------|----------------|
| Tauri App Shell | The top-level Tauri v2 project | `tauri.conf.json`, `Cargo.toml`, window config |
| Rust Backend | Minimal `src-tauri/` crate | Tokio runtime, Tauri command handlers, rusqlite |
| Vue Frontend | Vite-based Vue 3 SPA | Single component, Tauri IPC bindings |
| Terminal Instance | xterm.js embedded terminal | Terminal options, `isWrapped` copy handler |
| Build Pipeline | Dev and release build config | `cargo tauri dev`, `cargo tauri build` |
| CI Baseline | Minimal passing test suites | `cargo test`, `vitest` |

### Relationships

- Tauri App Shell depends on all three prior domains (tech stack chosen, conventions defined, architecture documented)
- Rust Backend proves the backend stack (Tokio, rusqlite, Tauri commands) works together
- Vue Frontend proves the frontend stack (Vue 3, Vite, Tauri IPC) works together
- Terminal Instance validates the xterm.js integration and the `isWrapped` copy fix
- Build Pipeline validates that `cargo tauri dev` and `cargo tauri build` produce working artifacts
- CI Baseline establishes the green-bar starting point for all future development

### Expected Operations

| Operation | Artifact | Description |
|-----------|----------|-------------|
| Scaffold Tauri project | `src-tauri/`, `src/`, `Cargo.toml`, `tauri.conf.json` | `cargo tauri init` with convention-compliant structure |
| Create hello-world command | `src-tauri/src/main.rs` or `lib.rs` | Tauri `#[command]` that returns a greeting via IPC |
| Add rusqlite connection test | `src-tauri/src/` | Open SQLite DB, create table, insert row, query, close |
| Create Vue frontend shell | `src/App.vue`, `src/main.ts` | Vue 3 app that calls the Tauri command and renders result |
| Embed xterm.js terminal | `src/components/Terminal.vue` | Terminal component with `isWrapped` copy fix proven |
| Validate dev build | CLI | `cargo tauri dev` launches app, frontend renders, IPC works |
| Validate release build | Binary | `cargo tauri build` produces a distributable single binary |
| Add Rust test | `src-tauri/src/` or `tests/` | Trivial `cargo test` that passes |
| Add frontend test | `src/__tests__/` or co-located | Trivial `vitest` test that passes |

### File Structure Preview

```
claudius/
  Cargo.toml                    # Workspace root (if needed)
  package.json                  # Frontend deps (Vue, xterm.js, vitest)
  vite.config.ts                # Vite config for Tauri frontend
  vitest.config.ts              # Frontend test config
  tsconfig.json                 # TypeScript config
  src/                          # Vue frontend
    main.ts                     # App entry point
    App.vue                     # Root component
    components/
      Terminal.vue              # xterm.js terminal with isWrapped fix
    __tests__/
      smoke.test.ts             # Trivial vitest test (green bar)
  src-tauri/                    # Rust backend
    Cargo.toml                  # Crate manifest (tauri, tokio, rusqlite)
    tauri.conf.json             # Tauri app config
    src/
      main.rs                   # Tauri app entry, command registration
      commands.rs               # Hello-world command, DB connection test
    tests/
      smoke.rs                  # Trivial cargo test (green bar)
```

---

## Shared Types

Types that span multiple domains and should live in `src/core/types/`:

| Type | Used By | Description |
|------|---------|-------------|
| `Result<T, E>` | All domains | Success/failure wrapper (no thrown exceptions for expected errors) |
| `Id` / `SessionId` / `NodeId` | Session, Workflow, Memory | Branded string types for entity IDs |
| `Timestamp` | All domains | ISO 8601 timestamp type |
| `JsonValue` | Config, MCP, Workflow | Safe JSON type for serialization boundaries |
| `EventEmitter<T>` | Session, Workflow, AgentLoop | Typed event emitter interface |
| `Disposable` | All domains | Cleanup/teardown contract |

---

## Cascade Rules

Not yet applicable -- no persistent data stores exist in the foundation milestone. Cascade rules will be defined when memory storage (SQLite, graph DB) and session persistence are implemented. For now, note the expected cascades:

- **Session deleted** -> working memory for that session is purged
- **Workflow deleted** -> all child nodes and their artifacts are removed
- **Persona deleted** -> workflows referencing it fall back to default persona

---

## Event/Data Flow

### Foundation Milestone Data Flow

```
[Tech Stack Decisions]
        |
        | produces: package.json, tsconfig.json, tool configs
        v
[Standards Decisions]
        |
        | produces: directory scaffold, error types, DI setup, CLAUDE.md updates
        | consumes: package.json (knows what tools are available)
        v
[Architecture Decisions]
        |
        | produces: interface files, architecture.md, ADRs
        | consumes: directory scaffold (knows where files go), DI tokens (registers interfaces)
        v
[Runnable Skeleton]
        |
        | produces: working Tauri app, passing tests, validated build pipeline
        | consumes: all prior outputs (tech choices, conventions, architecture contracts)
        v
[Ready for Implementation Specs]
```

### Runtime Data Flow (designed in this milestone, built later)

```
User Input --> Session --> AgentLoop --> [Think] --> ModelRouter --> LLM API
                                            |
                                     [Act] --> MCPClient --> Tool Execution
                                            |
                                   [Observe] --> MemoryTier(working) --> update context
                                            |
                                   [Repeat or Stop]
                                            |
                              Trace ------> Observability Pipeline

WorkflowGraph --> next WorkflowNode --> spawn Session --> AgentLoop (above)
                      |
               [Gate Check] --> auto: proceed / review: pause for human / manual: assign to human
```

This runtime flow is what the architecture interfaces describe. Implementation happens in subsequent milestones.
