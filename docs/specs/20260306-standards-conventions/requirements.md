# Feature: Standards & Conventions

## Overview

Define the coding standards, project structure, and development patterns that all Claudius code must follow. This is the second foundation feature -- it takes the tech stack decisions (Rust + Tauri + Vue 3) and codifies how code is organized, named, tested, and integrated across the Rust backend and TypeScript frontend. These standards are the law of the land before any implementation begins. Every future spec references this document to know where files go, how errors are shaped, how modules talk to each other, and what "done right" looks like.

## Glossary

| Term | Definition |
|------|------------|
| Core | Code that defines domain boundaries, traits, types, and foundational infrastructure. Cannot import from Features. |
| Features | Code that implements specific product capabilities (workflow nodes, persona implementations, etc.). May import from Core. |
| TAOR | Think-Act-Observe-Repeat -- the agent loop pattern. Relevant here because it defines the core module boundary. |
| Trait-based DI | Rust's idiomatic dependency injection: define traits for domain boundaries, inject concrete impls at startup. No container framework needed. |
| IPC | Inter-process communication between the Rust backend and the Vue frontend via Tauri's command/event system. |
| Barrel export | An `index.ts` (or `mod.rs`) file that re-exports the public API of a module, hiding internal structure. |
| MCP | Model Context Protocol -- the universal tool interface for agent-tool communication. |

## User Stories

### US-001: Project Directory Layout
**As a** developer working on Claudius,
**I want** a clearly defined directory structure for the Tauri app,
**So that** I always know where to put new files and where to find existing ones.

**Acceptance Criteria:**
- [ ] R-001.1: A documented directory layout exists covering `src-tauri/` (Rust backend) and `src/` (Vue frontend) with at least two levels of depth
- [ ] R-001.2: The Rust side defines top-level modules: `core/`, `features/`, `shared/`
- [ ] R-001.3: The Vue side defines top-level directories: `components/`, `composables/`, `stores/`, `views/`, `types/`, `ipc/`
- [ ] R-001.4: The layout specifies where tests live (co-located with source for both Rust and TypeScript)
- [ ] R-001.5: A `docs/` directory structure is defined for architecture docs, ADRs, and standards

### US-002: Rust Module Boundaries
**As a** developer working on Claudius,
**I want** explicit rules for what belongs in Core vs Features in the Rust codebase,
**So that** the dependency direction is enforced and Core remains stable.

**Acceptance Criteria:**
- [ ] R-002.1: A written definition of what constitutes "core" in Rust (agent loop traits, MCP traits, memory traits, error types, config, observability interfaces)
- [ ] R-002.2: A written definition of what constitutes "features" in Rust (workflow node implementations, persona implementations, tool implementations, integration adapters)
- [ ] R-002.3: The rule "core cannot import from features" is documented with enforcement mechanism (Rust module visibility, `pub(crate)` boundaries, or linting)
- [ ] R-002.4: A `shared/` module is defined for utilities that both core and features may use, with guidelines on what qualifies as shared
- [ ] R-002.5: The boundary rules are testable -- a CI check or compile-time enforcement can verify no violations exist

### US-003: Rust Coding Conventions
**As a** developer working on Claudius,
**I want** consistent Rust conventions for naming, visibility, file organization, and module structure,
**So that** the codebase is predictable and reviewable.

**Acceptance Criteria:**
- [ ] R-003.1: Module naming conventions are documented (snake_case modules, one module per domain concept)
- [ ] R-003.2: File organization rules are documented: when to use `mod.rs` vs named files, maximum module nesting depth
- [ ] R-003.3: Visibility conventions are documented: default to private, `pub(crate)` for cross-module within the crate, `pub` only for the public API surface
- [ ] R-003.4: Struct/enum/trait naming conventions are documented (PascalCase types, snake_case functions, SCREAMING_SNAKE_CASE constants)
- [ ] R-003.5: `use` import ordering convention is documented (std, external crates, crate-internal, separated by blank lines)
- [ ] R-003.6: Barrel re-exports via `mod.rs` or `lib.rs` are defined for each module's public API

### US-004: Rust Error Handling Patterns
**As a** developer working on Claudius,
**I want** a defined error hierarchy using `thiserror`,
**So that** errors are typed, contextual, and consistent across the entire Rust backend.

**Acceptance Criteria:**
- [ ] R-004.1: A base error strategy is documented: `thiserror` for library errors, `anyhow` only at application boundaries (main, CLI, Tauri commands)
- [ ] R-004.2: Per-module error enums are required (e.g., `AgentLoopError`, `McpError`, `MemoryError`, `ConfigError`)
- [ ] R-004.3: Error enums must include a `code` field or variant for programmatic matching
- [ ] R-004.4: Error conversion rules are documented: when to use `#[from]` for automatic conversion vs explicit mapping
- [ ] R-004.5: Tauri command error handling is specified: how Rust errors become frontend-consumable error responses (serialization, status codes, detail redaction for sensitive errors)
- [ ] R-004.6: The `Result<T, E>` alias pattern is defined for each module (e.g., `type Result<T> = std::result::Result<T, AgentLoopError>`)

### US-005: Vue/TypeScript Conventions
**As a** developer working on the Claudius frontend,
**I want** consistent Vue 3 and TypeScript conventions,
**So that** components, composables, and stores follow predictable patterns.

**Acceptance Criteria:**
- [ ] R-005.1: Component naming is documented: PascalCase filenames, multi-word names, prefix conventions (e.g., `Base` for base components, `The` for singleton layout components)
- [ ] R-005.2: All components must use `<script setup lang="ts">` with Composition API -- Options API is not permitted
- [ ] R-005.3: Composable conventions are documented: `use{Name}` prefix, return typed objects, co-locate with feature or in `composables/` for shared
- [ ] R-005.4: Pinia store conventions are documented: one store per domain, `defineStore` with setup syntax, naming convention (`use{Domain}Store`)
- [ ] R-005.5: TypeScript strict mode is required, `any` is prohibited except with explicit justification comment
- [ ] R-005.6: `@claudius/*` namespace is defined for any internal npm packages (frontend only)
- [ ] R-005.7: Import ordering convention is documented (vue, external libs, internal modules, types, styles)

### US-006: IPC Type Safety and Cross-Boundary Patterns
**As a** developer working on Claudius,
**I want** type-safe communication between Rust and TypeScript,
**So that** IPC contracts are enforced at compile time on both sides and event naming is consistent.

**Acceptance Criteria:**
- [ ] R-006.1: Tauri command definition conventions are documented: where commands live in Rust, how they are registered, naming conventions (snake_case in Rust, camelCase in TypeScript)
- [ ] R-006.2: A TypeScript type generation strategy is defined -- how Rust types (via serde) become TypeScript interfaces (e.g., `ts-rs`, `specta`, or manual type mirroring with a sync check)
- [ ] R-006.3: Tauri event naming conventions are documented: namespaced event names (e.g., `claudius:session:updated`), payload typing
- [ ] R-006.4: A typed IPC wrapper pattern is defined for the frontend (`src/ipc/` directory with typed invoke/listen helpers)
- [ ] R-006.5: Error propagation across the IPC boundary is defined: how Rust errors become typed TypeScript errors

### US-007: Logging and Observability Standards
**As a** developer working on Claudius,
**I want** consistent structured logging and observability conventions,
**So that** debugging, tracing, and monitoring are built in from day one.

**Acceptance Criteria:**
- [ ] R-007.1: The `tracing` crate is the standard for Rust-side structured logging (not `log` or `println!`)
- [ ] R-007.2: Log levels are defined with usage guidelines: `error` (user-impacting failures), `warn` (recoverable issues), `info` (significant state changes), `debug` (developer diagnostics), `trace` (fine-grained execution flow)
- [ ] R-007.3: Structured fields are required on all log entries: at minimum `module`, `operation`, and contextual IDs (session_id, node_id, etc.)
- [ ] R-007.4: A standard log format is defined for development (human-readable) and production (JSON structured)
- [ ] R-007.5: Span conventions are documented: when to create a tracing span (every public function in core, every Tauri command, every tool invocation)
- [ ] R-007.6: Frontend logging conventions are defined (console levels, structured payloads, integration with backend logging via IPC)
- [ ] R-007.7: Observability hooks are defined: extension points where plugins or external tools can subscribe to traces and metrics

### US-008: Configuration Management
**As a** developer working on Claudius,
**I want** a defined configuration loading and layering strategy,
**So that** settings are predictable, validated, and overridable at the right scopes.

**Acceptance Criteria:**
- [ ] R-008.1: Three configuration layers are defined: project-level (checked into repo), user-level (per-machine), session-level (runtime overrides)
- [ ] R-008.2: Layer precedence is documented: session > user > project > defaults
- [ ] R-008.3: Config file format is specified (TOML for Rust-side config, aligning with Cargo conventions)
- [ ] R-008.4: Config validation strategy is documented: serde deserialization with custom validation logic, fail-fast on invalid config at startup
- [ ] R-008.5: Config file locations are specified for each layer (e.g., `claudius.toml` in project root, `~/.config/claudius/config.toml` for user, CLI flags / env vars for session)
- [ ] R-008.6: Sensitive config handling is documented: secrets never in project-level config, environment variable interpolation for credentials
- [ ] R-008.7: Config schema evolution strategy is documented: how config changes are versioned and migrated

### US-009: Trait-Based Dependency Injection Patterns
**As a** developer working on Claudius,
**I want** consistent DI conventions using Rust traits,
**So that** domain boundaries are testable and implementations are swappable.

**Acceptance Criteria:**
- [ ] R-009.1: Trait definition conventions are documented: traits live in `core/`, concrete impls live in `features/` or alongside their domain module
- [ ] R-009.2: The pattern for injecting dependencies is documented: constructor injection via trait objects (`Box<dyn Trait>` or `Arc<dyn Trait>`) with `Send + Sync` bounds where needed
- [ ] R-009.3: App startup wiring is documented: a top-level composition root (e.g., `main.rs` or `app.rs`) constructs all concrete implementations and wires them together
- [ ] R-009.4: Test double conventions are documented: mock/stub implementations of traits for unit testing, placed in `#[cfg(test)]` modules or a `testutil` module
- [ ] R-009.5: The decision NOT to use a DI container framework is documented with rationale (Rust's type system + traits is sufficient, no runtime reflection needed)

### US-010: Testing Conventions
**As a** developer working on Claudius,
**I want** clear testing standards for both Rust and TypeScript,
**So that** tests are consistent, co-located, and useful.

**Acceptance Criteria:**
- [ ] R-010.1: Rust unit tests use `#[cfg(test)] mod tests` in the same file as the code under test
- [ ] R-010.2: Rust integration tests live in `src-tauri/tests/` with access to the full crate public API
- [ ] R-010.3: Vue/TypeScript tests use Vitest and are co-located with source (e.g., `FooComponent.spec.ts` next to `FooComponent.vue`)
- [ ] R-010.4: Test naming conventions are documented: Rust uses `#[test] fn test_<behavior>_when_<condition>()`, TypeScript uses `describe`/`it` with behavior descriptions
- [ ] R-010.5: DI-based test isolation is required: tests inject mock/stub trait implementations, never depend on global state
- [ ] R-010.6: Integration test harness patterns are defined: how to set up a test Tauri app context, how to test IPC round-trips
- [ ] R-010.7: Test coverage expectations are documented (not a hard percentage, but guidelines: all public trait methods, all error paths, all Tauri commands)

### US-011: Agent-Friendly Code Organization
**As a** Claude agent working on Claudius,
**I want** conventions that are unambiguous and machine-parseable,
**So that** I can find files, understand boundaries, and generate correct code without guessing.

**Acceptance Criteria:**
- [ ] R-011.1: Every module has a barrel export (`mod.rs` / `index.ts`) that defines its public API -- agents read the barrel to understand what a module offers
- [ ] R-011.2: Module boundaries are enforceable by the compiler or linter, not just documented -- agents can rely on build failures to catch violations
- [ ] R-011.3: Error types are predictable: given a module name, the agent can derive the error enum name (e.g., module `mcp` -> `McpError`)
- [ ] R-011.4: File placement is deterministic: given a feature name, the agent can derive the directory path (e.g., feature `workflow` -> `src-tauri/src/features/workflow/`)
- [ ] R-011.5: Trait names map predictably to their file locations (e.g., trait `SessionManager` -> `src-tauri/src/core/session.rs` or `src-tauri/src/core/session/mod.rs`)

### US-012: Commit and Code Review Standards
**As a** developer or agent working on Claudius,
**I want** commit message and code review conventions baked into the standards,
**So that** version history is navigable and reviews are consistent.

**Acceptance Criteria:**
- [ ] R-012.1: Conventional Commits format is required (inherited from CLAUDE.md) with Claudius-specific scopes defined (e.g., `agent`, `mcp`, `workflow`, `memory`, `ui`, `ipc`, `config`)
- [ ] R-012.2: Commit scope mapping is documented: which directories map to which scopes
- [ ] R-012.3: PR conventions are documented: title format, description template, required sections (summary, test plan)

## Out of Scope

- Actual implementation of the directory scaffold, error types, config loader, or DI wiring (those are design/tasks phase deliverables of this spec, or belong to the Architecture Goals spec)
- Choosing specific Rust crates beyond those already decided (thiserror, anyhow, tracing, serde, clap, tokio, rusqlite)
- CI/CD pipeline configuration (belongs in a separate infrastructure spec)
- Linting tool selection and configuration (Clippy for Rust is assumed, frontend linting TBD in a future spec)
- Plugin architecture conventions (deferred to Phase 4)
- Defining the actual trait interfaces (that is the Architecture Goals spec, Feature #3)
- Frontend build optimization or deployment configuration

## Dependencies

- **Tech Stack Selection (Feature #1):** All conventions depend on the tech stack being decided. The stack is decided: Rust + Tauri v2 + Vue 3 + SQLite.
- **Foundation Roadmap decisions:** OQ-1 through OQ-9 are all resolved. This spec can proceed without blocking on open questions.
- **CLAUDE.md inherited standards:** Spec-driven workflow, conventional commits, core/features boundary, co-located tests, `@claudius/*` namespace -- these are inputs, not things to re-decide.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Product Vision | `CLAUDIUS.md` | Feature areas inform what "core" vs "features" means |
| Foundation Roadmap | `docs/roadmaps/claudius-foundation/roadmap.md` | Tech stack decisions, Feature #2 scope definition |
| Domain Analysis | `docs/roadmaps/claudius-foundation/domain-analysis.md` | Entity definitions, file structure previews, module relationships |
| Research Synthesis | `docs/research/20260306-ai-coding-landscape/02-synthesis.md` | Architecture patterns (TAOR, graph state machines, DI, MCP), development phases |
| Agent Loop Architecture Report | `docs/research/20260306-ai-coding-landscape/02-research/agent-loop-architecture.md` | TAOR loop structure, edit format patterns, architect+editor separation |
| Frameworks & Protocols Report | `docs/research/20260306-ai-coding-landscape/02-research/frameworks-and-protocols.md` | MCP protocol, DI patterns, graph-based orchestration |
| Project Instructions | `CLAUDE.md` | Inherited standards: commits, module boundaries, naming, testing |

## Open Questions

- [x] ~~OQ-1: **Tauri type generation tool**~~ DECIDED: specta. Tauri-native, maintained by the Tauri team, generates both TypeScript types AND command bindings from Rust structs. Eliminates the entire class of IPC type drift bugs. ts-rs only solves half the problem (types but not commands), manual mirroring is a guaranteed maintenance trap.
- [x] ~~OQ-2: **Cargo workspace now or later?**~~ DECIDED: Single crate now, workspace when complexity warrants it. The roadmap already says this — no need to over-engineer upfront. Split when you have a clear second crate (e.g., `claudius-core` library vs `claudius-app` binary).
- [x] ~~OQ-3: **Frontend package manager**~~ DECIDED: Bun. User confirmed "lets go bun" during tech stack discussion. Evaluate pnpm only if Bun causes Tauri-specific issues.
- [x] ~~OQ-4: **Config file format precedence**~~ DECIDED: TOML for all Claudius config, leave Tauri's JSON alone. TOML supports comments (critical for self-documenting config), is the Rust ecosystem standard, and serde handles it natively. Tauri's `tauri.conf.json` stays as-is — it's Tauri's business and rarely hand-edited. JSON without comments is a non-starter for human-edited config. YAML is a landmine factory.
- [x] ~~OQ-5: **Clippy lint level**~~ DECIDED: `clippy::all` now, graduate to `clippy::pedantic` once the codebase stabilizes. Pedantic on a greenfield project is masochism — you'd spend more time writing `#[allow(...)]` annotations than actual code.
- [x] ~~OQ-6: **Frontend logging strategy**~~ DECIDED: Unified logging via Tauri events. The whole point of Claudius is observability from day one. Forward frontend logs to the Rust backend for a single log stream. The IPC overhead is negligible for log events — we're not streaming video.

## Review

_Not yet reviewed. Run `/spec-review standards-conventions` to analyze this document against the codebase._
