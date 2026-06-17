# Claudius Foundation Roadmap

> **Goal:** Establish the foundational decisions and infrastructure for Claudius -- tech stack, coding standards, and core architecture. Everything else in the product vision builds on these decisions.

---

## Current State

Claudius is a greenfield project in the brainstorming and research phase. No source code exists yet. The project has:

- A product vision document (`docs/vision.md`) covering 10 feature areas across 3 planned phases
- A completed research synthesis (`docs/research/20260306-ai-coding-landscape/02-synthesis.md`) with 6 deep-dive reports on the AI coding agent landscape
- Inherited conventions from a sibling project (spec-driven workflow, DI patterns, conventional commits)
- Agent tooling and hooks scaffolded under `.claude/`
- Spec templates under `docs/specs/_templates/`

No `package.json`, `tsconfig.json`, or source directories exist. See `platform-inventory.md` for details.

---

## Features

### 1. Tech Stack Selection

Decide on the concrete technology choices that every line of code will depend on. Architecture: Rust backend + TypeScript frontend in a Tauri desktop app.

**Backend (Rust — the brain)**
- **Language:** Rust (agent loop, orchestration, memory, MCP, CLI)
- **Async runtime:** Tokio
- **Storage:** rusqlite (SQLite) for all domain data. Kuzu deferred to Phase 3 for knowledge graph.
- **MCP SDK:** Rust MCP SDK or custom MCP client implementation
- **CLI framework:** clap (Rust-native, replaces Commander.js)
- **Testing:** cargo test + integration test harness
- **Schema validation:** serde + custom validation (Rust-native)
- **DI pattern:** Trait-based dependency injection (Rust idiom, no container needed)

**Frontend (TypeScript — the cockpit)**
- **UI framework:** Vue 3 (Composition API, script setup, Pinia, VueUse)
- **Terminal:** xterm.js (embedded terminal instances with isWrapped copy fix)
- **Build tooling:** Vite (Tauri's default frontend bundler)
- **Package manager:** Bun or pnpm (frontend only)
- **Dashboards/viz:** DAG visualization library TBD

**Desktop Shell**
- **Framework:** Tauri v2 (Rust backend + webview frontend)
- **IPC:** Tauri command/event system (backend ↔ frontend)
- **Distribution:** Single binary, no runtime dependencies for end users

### 2. Standards & Conventions

Codify the coding standards, project structure, and development patterns specific to Claudius. Inherits from a sibling project but needs Claudius-specific decisions documented.

- **Project structure:** Define directory layout (src/core, src/features, src/shared, etc.)
- **Module boundaries:** Core vs Features separation -- what constitutes "core"
- **Naming conventions:** Claudius-specific package namespace (`@claudius/*`)
- **Error handling patterns:** Typed error hierarchy for agent operations, tool failures, MCP errors
- **Logging & telemetry conventions:** Structured logging format, log levels, observability hooks
- **Configuration management:** How config is loaded, layered, validated (project-level, user-level, session-level)
- **DI patterns:** Token registration conventions, container bootstrapping, test isolation patterns
- **Export conventions:** Barrel exports, public API surface boundaries

### 3. Architecture Goals & Basics

Define the core architectural boundaries, interfaces, and key design decisions. This is the blueprint that all future specs implement against -- not implementation, just the contract.

- **Agent loop boundary:** The TAOR (Think-Act-Observe-Repeat) loop as a thin core (~50 lines), with all intelligence in surrounding systems
- **Session manager:** Lifecycle management for conversations, state persistence, crash recovery contract
- **Workflow orchestrator:** Graph-based state machine interface for spec-driven task execution
- **Memory system:** Three-tier architecture (working/episodic/semantic) -- interface boundaries only
- **Persona engine:** Composable reasoning lenses that shape agent behavior -- interface contract
- **MCP integration layer:** Client and server interfaces, tool registration, protocol abstraction
- **Model router:** Interface for multi-model dispatch (architect/editor separation, cost-aware routing)
- **Observability contract:** What gets traced, what gets logged, what gets metered -- from day one
- **Plugin boundary:** Extension points and their contracts (even if plugins come later)

### 4. Runnable Skeleton / POC

Scaffold the Tauri v2 app and prove every integration point works with a minimal end-to-end demo. This is NOT building features -- it's validating that every tech stack decision from Feature 1 actually works together before real implementation begins.

- **Project scaffold:** `cargo tauri init` with directory structure matching the conventions defined in Feature 2
- **Rust backend:** Minimal Tokio async runtime, a hello-world Tauri command, rusqlite connection test (open DB, create table, insert, query, close)
- **Vue frontend:** Basic Vue 3 app with Vite, a single component that calls the Tauri command via IPC and displays the result
- **xterm.js terminal:** Embed a terminal instance, prove the `isWrapped` copy fix works (the founding pain point that motivated Claudius)
- **Build & run:** `cargo tauri dev` launches the app successfully, `cargo tauri build` produces a single distributable binary
- **CI baseline:** `cargo test` passes on a trivial Rust test, `vitest` passes on a trivial frontend test -- the green-bar starting point
- **Convention compliance:** Project structure, naming, and config files align with the standards from Feature 2

---

## Dependency Graph

```
[1. Tech Stack Selection]
        |
        v
[2. Standards & Conventions]
        |
        v
[3. Architecture Goals & Basics]
        |
        v
[4. Runnable Skeleton / POC]
```

Linear dependency chain. You can't define coding standards without knowing the language and tooling. You can't draw architectural boundaries without established conventions for how code is organized. And you can't scaffold a runnable app without all three preceding decisions locked in. Each feature builds directly on the previous one.

---

## Beyond This Milestone

With the foundation locked and the runnable skeleton proving the plumbing works end-to-end, the next milestones map to the research synthesis phases. The skeleton serves as the bridge -- Phase 1 implementation builds directly on top of the validated Tauri app scaffold rather than starting from zero.

- **Phase 1 (Foundation Implementation):** Implement the TAOR agent loop, MCP client/server, graph-based workflow engine, basic edit format, git integration + worktree support -- building on the runnable skeleton's validated project structure
- **Phase 2 (Reliability):** Circuit breakers, observability, context compaction, sandboxed execution, hybrid pipeline-agentic architecture
- **Phase 3 (Intelligence):** Three-tier memory, code-aware semantic memory, architect+editor model separation, multi-agent dispatch, spec-driven coordination
- **Phase 4 (Ecosystem):** Plugin packaging, A2A protocol, GitHub Agentic Workflows integration, event-driven triggers

The product vision (`docs/vision.md`) describes the full feature set across workspace/session model, workflow orchestration, research engine, quality gates, persona system, memory, usage management, integrations, git orchestration, and extensibility.

---

## Open Questions

These require human decisions before specs can be written. The research synthesis provides leanings but not final answers.

### ~~OQ-1: Package Manager~~ DECIDED (SUPERSEDED)

**Decision:** Cargo for Rust backend (no choice here). Bun or pnpm for the TypeScript frontend only — lightweight concern, evaluate during frontend setup.

### ~~OQ-2: CLI Framework~~ DECIDED (SUPERSEDED)

**Decision:** clap (Rust-native). Commander.js decision superseded by Rust core pivot. clap is the standard Rust CLI framework — derive macros, subcommands, shell completions, all built-in.

### ~~OQ-3: TUI Library (or Defer?)~~ DECIDED

**Decision:** Tauri GUI with embedded xterm.js — not TUI. The product vision requires tabbed workspaces, drag-to-detach windows, DAG visualizations, and dashboards that terminals can't deliver. xterm.js also solves the word-wrap copy/paste problem (isWrapped property lets us strip fake newlines on copy). CLI headless mode retained for automation/CI. Architecture: Claudius Core (Bun/TS) ← IPC → Tauri shell (Rust + webview + xterm.js).

### ~~OQ-4: DI Container~~ DECIDED (SUPERSEDED)

**Decision:** Trait-based dependency injection — Rust idiom. No container needed. Define traits for each domain boundary (MemoryStore, SessionManager, WorkflowEngine, etc.), inject concrete implementations at app startup. The compiler enforces the contracts.

### ~~OQ-5: Monorepo or Single Package?~~ DECIDED (UPDATED)

**Decision:** Tauri standard layout — single Rust crate with Tauri frontend. `src-tauri/` (Rust backend) + `src/` (TypeScript frontend). Cargo workspaces if/when the Rust side needs splitting into crates. Standard Tauri project structure.

### ~~OQ-6: Namespace~~ DECIDED

**Decision:** `@claudius/*` — project-specific namespace. Internal name, may create a public-facing name later.

### ~~OQ-7: Research Open Decisions~~ DECIDED

**7a: Framework-free?** — Confirmed. Rust core, no agent frameworks. Trait-based abstractions owned by Claudius.
**7b: Standalone-first?** — Confirmed. Tauri desktop app is the primary experience. Rust core works headlessly via CLI. Plugin exports come later.
**7c: Memory backend?** — rusqlite (SQLite) for all domain data in the Rust backend. Kuzu deferred to Phase 3. Webview uses localStorage for UI-only state.

### ~~OQ-9: Frontend Framework~~ DECIDED

**Decision:** Vue 3 (Composition API, `<script setup>`). Convention transfer from a sibling project, strong ecosystem (Pinia, VueUse, vue-flow), first-class Tauri support. No compelling reason to switch — spend brain cycles on Rust, not re-learning frontend.

### ~~OQ-8: Target Node.js Version~~ DECIDED (SUPERSEDED)

**Decision:** N/A — Rust is the backend runtime. No Node.js dependency. Frontend uses whatever Vite/Tauri needs for the dev server (Node 22 LTS or Bun).
