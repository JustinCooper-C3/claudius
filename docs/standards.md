# Claudius Coding Standards & Conventions

> **Source of truth** for all coding standards, project structure, and development patterns in Claudius.
> Every spec and implementation task references this document.
>
> **Tech stack:** Rust + Tauri v2 + Vue 3 + TypeScript + SQLite + Bun

> **Pragmatism clause:** These are defaults, not laws. Deviate when you have a reason. Document the deviation in a code comment. The goal is consistency, not compliance theater.

---

## Table of Contents

1. [Project Directory Layout](#1-project-directory-layout)
2. [Rust Module Boundaries](#2-rust-module-boundaries)
3. [Rust Coding Conventions](#3-rust-coding-conventions)
4. [Rust Error Handling](#4-rust-error-handling)
5. [Vue/TypeScript Conventions](#5-vuetypescript-conventions)
6. [IPC Type Safety & Cross-Boundary Patterns](#6-ipc-type-safety--cross-boundary-patterns)
7. [Logging & Observability](#7-logging--observability)
8. [Configuration Management](#8-configuration-management)
9. [Trait-Based Dependency Injection](#9-trait-based-dependency-injection)
10. [Testing Conventions](#10-testing-conventions)
11. [Agent-Friendly Code Organization](#11-agent-friendly-code-organization)
12. [Commit & Code Review Standards](#12-commit--code-review-standards)
13. [Keyboard Shortcuts & Command System](#13-keyboard-shortcuts--command-system)

---

## 1. Project Directory Layout

### Complete Project Structure

```
claudius/
  # Root configs
  Cargo.toml                        # Rust workspace root (single crate initially)
  package.json                      # Frontend deps (Vue, xterm.js, vitest)
  bun.lock                          # Bun lockfile
  vite.config.ts                    # Vite config for Tauri frontend
  vitest.config.ts                  # Frontend test config
  tsconfig.json                     # TypeScript config (strict mode)
  biome.json                        # Frontend linting/formatting
  claudius.toml                     # Project-level Claudius config

  # Documentation & scripts
  CLAUDE.md                         # Agent instructions (inherited + Claudius-specific)
  scripts/                          # Dev tooling (session launcher, etc.)
  docs/
    vision.md                       # Product vision
    standards.md                    # THIS FILE -- full coding standards
    architecture.md                 # System architecture (Feature #3 output)
    specs/                          # Feature specs (requirements, design, tasks)
    playground/                     # UX prototype HTML files
    poc/                            # Archived proof-of-concept code (gitignored)
    patterns/                       # Reference code patterns
      rust-error.rs                 # Error type template
      rust-trait.rs                 # Trait + impl template
      vue-component.vue             # Component template
      vue-composable.ts             # Composable template
      vue-store.ts                  # Pinia store template
      vue-modal.vue                 # Modal dialog template
      vue-context-menu.vue          # Right-click context menu template
      vue-overlay.vue               # Command palette / overlay template
      vue-multi-select.ts           # Multi-select composable template
      vue-drag-drop.ts              # Drag-and-drop composable template
      vue-keyboard-nav.ts           # Keyboard navigation composable template
      ipc-command.rs                # Tauri command template
      ipc-wrapper.ts                # Frontend IPC wrapper template
    adr/                            # Architecture Decision Records
    roadmaps/                       # Feature roadmaps
    research/                       # Research projects
    reference/                      # Schema docs, external references

  # Rust backend
  src-tauri/
    Cargo.toml                      # Crate manifest (tauri, tokio, rusqlite, etc.)
    tauri.conf.json                 # Tauri app config (JSON, Tauri-managed)
    build.rs                        # Build script (specta type generation)
    clippy.toml                     # Clippy configuration
    src/
      main.rs                       # Tauri app entry, plugin registration
      lib.rs                        # Crate root, module tree declaration
      app.rs                        # Composition root -- wires all DI

      core/                         # Domain boundaries, traits, types
        mod.rs                      # Barrel: pub use of core public API
        error.rs                    # Base error types, Result alias
        config/
          mod.rs                    # Barrel
          schema.rs                 # Config struct definitions
          loader.rs                 # TOML loading, layer merging, validation
        agent_loop/
          mod.rs                    # Barrel
          traits.rs                 # AgentLoop, ThinkResult, ActResult traits
        session/
          mod.rs                    # Barrel
          traits.rs                 # SessionManager, Session traits
          types.rs                  # SessionState, SessionMetadata
        workflow/
          mod.rs                    # Barrel
          traits.rs                 # WorkflowEngine, WorkflowNode traits
        memory/
          mod.rs                    # Barrel
          traits.rs                 # MemoryStore, MemoryRetriever traits
        mcp/
          mod.rs                    # Barrel
          traits.rs                 # McpClient, McpServer traits
        persona/
          mod.rs                    # Barrel
          traits.rs                 # PersonaEngine, Persona traits
        model_router/
          mod.rs                    # Barrel
          traits.rs                 # ModelRouter, RoutingDecision traits
        observability/
          mod.rs                    # Barrel
          traits.rs                 # Tracer, MetricsCollector traits

      features/                     # Concrete implementations (organized by domain)
        mod.rs                      # Barrel: pub use of feature public API
        session/
          mod.rs                    # Barrel
          sqlite.rs                 # SqliteSessionManager impl
          memory.rs                 # InMemorySessionManager impl (tests)
        # Future: workflow/, memory/, model_router/, etc.

      shared/                       # Utilities used by both core and features
        mod.rs                      # Barrel
        id.rs                       # Branded ID types (SessionId, NodeId, etc.)
        timestamp.rs                # Timestamp utilities

      commands/                     # Tauri command handlers (thin layer)
        mod.rs                      # Barrel + command registration function
        error.rs                    # CommandError struct
        # Future: session.rs, workflow.rs, etc.

      events/                       # Tauri event definitions
        mod.rs                      # Barrel + event name constants

    tests/                          # Integration tests
      common/
        mod.rs                      # Shared test utilities, test app builder

  # Vue frontend
  src/
    main.ts                         # App entry point
    App.vue                         # Root component

    components/                     # Shared/base components
      base/                         # Base components (BaseButton, BaseInput, etc.)
      layout/                       # Layout singletons (TheHeader, TheSidebar, etc.)

    composables/                    # Shared composables

    stores/                         # Pinia stores

    views/                          # Route-level page components

    types/                          # Shared TypeScript types
      index.ts                      # Barrel
      generated/                    # specta-generated types from Rust (DO NOT EDIT)
        index.ts                    # Auto-generated barrel

    ipc/                            # Tauri IPC wrappers
      index.ts                      # Barrel
      invoke.ts                     # Typed invoke helper
      events.ts                     # Typed event listener helpers
      errors.ts                     # IPC error types and mapping

    utils/                          # Frontend utilities
      logger.ts                     # Frontend structured logger

    assets/                         # Static assets (CSS, images, fonts)
      styles/
        main.css                    # Global styles

    __tests__/                      # Global test utilities (if needed)
      setup.ts                      # Vitest global setup
```

### Key Layout Rules

1. **Rust modules use directory-with-`mod.rs`** for any module with more than one file. Single-file modules are fine for leaf concepts. When a second file is needed, migrate from `foo.rs` to `foo/mod.rs` + subfiles.

2. **Maximum nesting depth: 4 levels** from `src/` (e.g., `src/core/config/loader.rs`). Deeper than 4 levels is a code smell -- restructure rather than nest further.

3. **Tests co-locate with source:**
   - **Rust:** Unit tests use `#[cfg(test)] mod tests` in the same file as the code under test. Integration tests live in `src-tauri/tests/`.
   - **TypeScript/Vue:** Test files are named `{SourceFile}.spec.ts` and placed adjacent to the source file.

4. **`generated/` directories are machine-written** -- never hand-edit files in these directories.

5. **`commands/` is separate from `core/`** -- Tauri commands are an application boundary layer, not domain logic.

6. **Features organized by domain:** `features/<domain>/<impl>.rs`. Always. Even with one implementation. Example: `features/session/sqlite.rs`, `features/session/memory.rs`.

---

## 2. Rust Module Boundaries

### Dependency Direction

```
                    +--------------+
                    |   commands/  |  Application boundary (Tauri)
                    |   main.rs    |  Can import: core, features, shared
                    |   app.rs     |
                    +------+-------+
                           | uses
              +------------+------------+
              v            v            v
        +----------+ +----------+ +----------+
        |   core/  | | features/| |  shared/ |
        |          | |          | |          |
        | Traits   | | Impls    | | Utilities|
        | Types    | | Adapters | | Helpers  |
        | Errors   | | Handlers | | ID types |
        +----------+ +----+-----+ +----------+
              ^            |            ^
              |  imports   |  imports   |
              +------------+------------+

        core/ CANNOT import from features/
        features/ CAN import from core/ and shared/
        shared/ CANNOT import from core/ or features/
```

### core/ -- Domain Boundaries

The `core/` module defines **what** the system does without specifying **how**. It contains only abstractions and types -- never concrete implementations.

**What belongs in core/:** Traits, error enums, domain types (state enums, metadata structs), config schema, observability interfaces.

**What does NOT belong in core/:** Anything that depends on a specific database, API, runtime, or external service. Concrete struct implementations (those go in `features/`). Utility functions with no domain semantics (those go in `shared/`).

### features/ -- Concrete Implementations

The `features/` module provides **how** the system works. Each feature implements one or more `core/` traits with concrete logic, external integrations, and real I/O.

**Directory structure:** Features are organized by domain, not by implementation name:

```
features/
  session/
    mod.rs              # Barrel export
    sqlite.rs           # SessionManager impl backed by SQLite
    memory.rs           # SessionManager impl backed by in-memory store
  workflow/
    mod.rs              # Barrel export
    think_node.rs       # WorkflowNode impl for think step
    act_node.rs         # WorkflowNode impl for act step
  model_router/
    mod.rs              # Barrel export
    anthropic.rs        # ModelRouter impl for Anthropic API
```

### shared/ -- Pure Utilities

The `shared/` module contains pure utility code with **zero domain knowledge**. If you removed every other module, `shared/` should still compile with no missing dependencies.

**The rule:** If it imports anything from `core/` or `features/`, it does not belong in `shared/`.

### Shared vs Core Type Boundary

**Decision rule:** If the type compiles with zero imports from `core/`, it goes in `shared/`. If it needs core types, it goes in `core/<domain>/types.rs`.

| Type Kind | Location | Example |
|-----------|----------|---------|
| Branded newtypes (IDs wrapping UUID/String) | `shared/id.rs` | `SessionId` (newtype over Uuid, no core imports) |
| Domain enums, state types, metadata structs | `core/<domain>/types.rs` | `SessionState` (domain enum) |

### Import Rules Summary

| Module | Can import from | Cannot import from |
|--------|----------------|-------------------|
| `core/` | `std`, external crates, `shared/` | `features/`, `commands/`, `events/` |
| `features/` | `std`, external crates, `core/`, `shared/` | `commands/`, `events/` |
| `shared/` | `std`, external crates | `core/`, `features/`, `commands/`, `events/` |
| `commands/` | everything (`core/`, `features/`, `shared/`) | -- |
| `events/` | `core/` (for payload types), `shared/` | `features/`, `commands/` |

### Enforcement

Primary: CI grep check that fails the build if any file in `core/` imports from `features/`:

```bash
! grep -rn "use crate::features" src/core/
```

Future: Cargo workspace split (`claudius-core` crate) when complexity warrants it.

### Deterministic File Placement Rule

Agents must be able to derive file paths from names without guessing:

| Given | Derive path |
|-------|-------------|
| Feature domain `X`, impl `Y` | `src-tauri/src/features/<X>/<Y>.rs` |
| Core domain `X` | `src-tauri/src/core/<X>/` |
| Trait `XManager` | `src-tauri/src/core/<x>/traits.rs` |
| Error `XError` | `src-tauri/src/core/<x>/error.rs` (or `core/error.rs` for `ClaudiusError`) |
| Tauri command for domain `X` | `src-tauri/src/commands/<x>.rs` |
| Shared utility | `src-tauri/src/shared/<utility_name>.rs` |

---

## 3. Rust Coding Conventions

### Naming

Types use `PascalCase`, functions/methods use `snake_case`, constants use `SCREAMING_SNAKE_CASE`, modules use `snake_case`. Acronyms in type names use PascalCase capitalization: `Mcp`, `Llm`, `Api`. Module names are fully lowercase: `mcp`, `llm`. Enforced by clippy (`clippy::upper_case_acronyms`).

### Visibility

Default private. Use `pub(crate)` for cross-module internal types. Use `pub` for barrel exports and Tauri commands. Start private, widen only when the compiler tells you to.

### Import Ordering

Group with blank lines: (1) std, (2) external crates, (3) crate-internal, (4) self module. Sort alphabetically within groups. Will be enforced by rustfmt when `group_imports` stabilizes.

### Barrel Re-Export Pattern

Every module with a `mod.rs` re-exports its public API. Consumers always import from the barrel -- never reach into internal files. Barrel exports all `pub` items. `pub(crate)` items are NOT re-exported.

### Struct and Enum Conventions

| Rule | Detail |
|------|--------|
| `Debug` derive | All public structs derive `Debug` at minimum |
| IPC types | Derive `Serialize`, `Deserialize` (serde) and `specta::Type` for TypeScript generation |
| Error enums | Derive `thiserror::Error` (see [Section 4](#4-rust-error-handling)) |
| Builder pattern | Builders for structs with many optional fields. Named struct construction for required fields. `Default` + struct update syntax for mixed. |

### ID Type Required Derives

ID types in `shared/id.rs` must derive: `Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type` and implement `Display`. This ensures they work in error variants, hash maps, IPC serialization, and structured logging.

### Trait Name to File Location Mapping

**The pattern:** Trait `XManager` (or `XEngine`, `XStore`, etc.) lives at `core/<x>/traits.rs`, where `<x>` is the `snake_case` domain module name. Implementations of that trait live in `features/<x>/` as concrete structs.

---

## 4. Rust Error Handling

### Strategy: thiserror + anyhow

| Crate | Where to Use | Purpose |
|-------|-------------|---------|
| `thiserror` | Domain code (`core/`, `features/`, `shared/`) | Typed, enum-based errors with `#[error("...")]` messages |
| `anyhow` | App boundaries only (`main.rs`, startup, shutdown) | Catch-all with `.context()` for human-readable context |

**The rule:** Domain code uses `thiserror`. `anyhow` is used only at app startup boundaries with explicit `.context()`, never via `#[from]`.

### Per-Module Error Enums

Every module that can fail defines its own error enum. **Naming rule:** Module `foo` produces `FooError`. Module `foo_bar` produces `FooBarError`. No exceptions.

> See `docs/patterns/rust-error.rs` for the complete pattern.

### Error Code Derivation Formula

Variants map as `{MODULE}_{VARIANT}` in SCREAMING_SNAKE_CASE. Variants wrapping external crate errors (`#[from]` on external types like rusqlite, serde_json) are ALWAYS redacted to `INTERNAL_ERROR`.

Examples: `SessionError::NotFound` -> `SESSION_NOT_FOUND`, `SessionError::Storage` -> `INTERNAL_ERROR`.

### ClaudiusError -- App Boundary Only

`ClaudiusError` exists ONLY for app boundaries (`main.rs`, startup, shutdown) where multiple subsystems can fail. It is NOT a god enum that all commands convert through.

```rust
// src-tauri/src/core/error.rs

use thiserror::Error;

#[derive(Debug, Error)]
pub enum ClaudiusError {
    #[error(transparent)]
    AgentLoop(#[from] crate::core::agent_loop::AgentLoopError),

    #[error(transparent)]
    Session(#[from] crate::core::session::SessionError),

    #[error(transparent)]
    Config(#[from] crate::core::config::ConfigError),

    #[error(transparent)]
    Mcp(#[from] crate::core::mcp::McpError),

    #[error(transparent)]
    Memory(#[from] crate::core::memory::MemoryError),

    #[error(transparent)]
    Workflow(#[from] crate::core::workflow::WorkflowError),
}

pub type Result<T> = std::result::Result<T, ClaudiusError>;
```

### `#[error(transparent)]` Guidance

Use `#[error(transparent)]` on wrapper variants where you want the inner error's Display to pass through without prefixing. This avoids redundant "session error: session not found" messages -- you get just "session not found".

### Command Error Conversion

Commands convert directly from module errors: `SessionError -> CommandError`. NOT through a god enum. Each command handler maps its domain error directly:

```rust
// Commands convert domain errors directly -- no ClaudiusError middleman
#[tauri::command]
#[specta::specta]
pub async fn get_session(
    id: String,
    session_mgr: State<'_, Arc<dyn SessionManager>>,
) -> Result<Session, CommandError> {
    session_mgr.get(&id).await.map_err(CommandError::from)
    // SessionError -> CommandError directly
}
```

Implement `From<SessionError> for CommandError`, `From<WorkflowError> for CommandError`, etc. as needed per command module.

### Module-Level Result Alias

Every module that defines an error enum also defines `pub type Result<T> = std::result::Result<T, FooError>;`. Functions in the module use this alias.

### Error Conversion Rules

| Scenario | Pattern |
|----------|---------|
| External crate error with 1:1 mapping | `#[from]` on the domain error variant |
| External crate error needing context | `.map_err()` with explicit variant construction |
| Adding context at app boundaries | `anyhow::Context` trait (`.context()`) |
| Within domain code, adding context | Create a specific error variant -- do NOT use `anyhow` |

Use `#[from]` when there is a clean 1:1 mapping. Use `.map_err()` when you need to attach context or when the source error could map to multiple variants. Never use `#[from]` for the same source error type in multiple variants.

### Tauri Command Error Serialization

Tauri commands serialize all errors as `CommandError`:

> See `docs/patterns/ipc-command.rs` for the complete pattern.

**Redaction rule:** Errors wrapping external crate errors or containing sensitive information MUST redact the details. Use a generic message and `details: None`. Domain errors with user-facing information (like "session not found") can include relevant identifiers.

---

## 5. Vue/TypeScript Conventions

### Component Naming

| Prefix | Usage | Location | Example |
|--------|-------|----------|---------|
| `Base` | Reusable base components | `src/components/base/` | `BaseButton.vue` |
| `The` | Singleton layout components | `src/components/layout/` | `TheHeader.vue` |
| (none) | Feature components | `src/views/` or feature directories | `SessionPanel.vue` |

### Frontend Feature Directories

Route-level pages: `src/views/{Domain}View.vue`. Sub-components: `src/views/{domain}/`. Reusable across views: promote to `src/components/`.

### Script Setup Mandate

All components **must** use `<script setup lang="ts">`. The Options API is **prohibited**.

> See `docs/patterns/vue-component.vue` for the complete component template with section ordering.

**Script section ordering:** Vue imports -> external imports -> internal imports -> props/emits -> composables -> reactive state -> computed -> methods -> lifecycle.

### Composable Conventions

| Rule | Detail |
|------|--------|
| Naming | Always prefix with `use{Name}` (e.g., `useSession`, `useWorkflow`) |
| Return type | Always return a **named object** -- never a tuple or array |
| Shared composables | `src/composables/` |
| Feature-specific | Co-locate with feature; promote to `src/composables/` when a second consumer appears |
| Cleanup | Use `onUnmounted` for cleanup |

> See `docs/patterns/vue-composable.ts` for the complete pattern.

### Pinia Store Conventions

| Rule | Detail |
|------|--------|
| Syntax | Always use **setup syntax** with `defineStore('name', () => { ... })` |
| Naming | `use{Domain}Store` (e.g., `useSessionStore`) |
| File naming | `src/stores/use{Domain}Store.ts` |
| IPC calls | Stores call **IPC wrappers** from `src/ipc/` -- never call `invoke()` directly |
| Business logic | Stores are **state containers only**. Business logic belongs in composables. |

> See `docs/patterns/vue-store.ts` for the complete pattern.

### TypeScript Rules

| Rule | Detail |
|------|--------|
| Strict mode | **Required.** `"strict": true` in `tsconfig.json`. |
| `any` prohibition | Use `unknown` and narrow, or define a proper type. Escape hatch requires justification comment. |
| Path aliases | `@/` maps to `src/` |

### Biome (Linting & Formatting)

Claudius uses [Biome](https://biomejs.dev/) v2 for frontend linting and formatting. Configuration lives in `biome.json`. Biome replaced the ESLint + Prettier combination — it does both in a single pass.

**Version:** 2.x (pinned as `^2` in `package.json`)

**Scope:** `src/**/*.ts` and `src/**/*.vue` only. Config files, scripts, and test fixtures are excluded.

**Commands:**
- `bun run lint` — check for lint errors (no auto-fix)
- `bun run format` — auto-format all source files

**Formatter settings:**

| Setting | Value | Rationale |
|---------|-------|-----------|
| Indent | 2 spaces | Standard for Vue/TS projects |
| Line width | 100 chars | Wider than 80, avoids excessive wrapping in templates |
| Quotes | Single | Consistency with Vue ecosystem |
| Semicolons | As needed (omitted) | Cleaner, matches modern TS style |
| Line endings | LF | Cross-platform consistency (biome v2 enforces this) |

**Rule overrides:**

| Rule | Setting | Why |
|------|---------|-----|
| `noExplicitAny` | off | Vue SFC type inference gaps and Tauri IPC boundaries make `any` occasionally unavoidable. The TypeScript `strict` mode catches most real issues. |
| `noAssignInExpressions` | off | Common in Vue watchers and ref assignments (e.g., `if (el = ref.value)`). The pattern is idiomatic in Vue component code. |
| `noUnusedVariables` | warn | Vue SFC false positives — template-referenced variables appear unused to the linter. Warning keeps visibility without blocking builds. |
| `noUnusedImports` | warn | Same Vue SFC false positive issue as unused variables. |
| `organizeImports` | off | Disabled to avoid conflicts with the manual import ordering convention (Vue core → external → internal → types). Biome's auto-sort doesn't respect our grouping rules. |

**Migration note (v1 → v2):** Biome v2 moved `organizeImports` from top-level to `assist.actions.source`, renamed `files.include` to `files.includes` (plural), and tightened formatter defaults (notably enforcing LF line endings). The migration was performed during the todo-tracker feature (2026-03-18).

### CSS Naming

BEM with kebab-case block names (e.g., `session-panel__header--compact`).

### Arrow Functions

Named functions use `function` declarations. Inline callbacks (watchers, `.map()`, event handlers) use arrow functions.

### Frontend Import Ordering

Group with blank lines: (1) Vue core, (2) external libraries, (3) internal modules, (4) types (`import type`, always last). Sort alphabetically within groups.

### Tauri WebView Gotchas (Windows / WebView2)

Browser APIs that work fine in a normal browser can behave differently inside Tauri's WebView2. When a browser API fails silently or behaves unexpectedly, check the **platform layer first** before debugging JavaScript.

| API | Gotcha | Fix |
|-----|--------|-----|
| HTML5 Drag & Drop | WebView2's native file-drop handler intercepts all drag events. In-page DnD shows cancel cursor. | Set `"dragDropEnabled": false` in `tauri.conf.json` window config |
| `tokio::spawn` in setup | Panics at runtime — WebView2 DLLs not loaded yet | Use `tauri::async_runtime::spawn` |
| `cargo test -p claudius` | Crashes with STATUS_ENTRYPOINT_NOT_FOUND (WebView2 DLL linkage) | Test via `cargo test -p claudius-core` instead |

**Rule of thumb:** If a fix doesn't work after 2 attempts at the JS/Vue layer, the problem is probably in the Tauri config, WebView2 behavior, or Rust backend — not in your component code.

---

## 6. IPC Type Safety & Cross-Boundary Patterns

### specta Type Generation

specta generates TypeScript interfaces from Rust structs at build time. Any struct or enum crossing the IPC boundary must derive `Serialize`, `Deserialize` (serde), and `specta::Type`.

**Rules:**
- Output directory: `src/types/generated/` -- committed to version control
- Files in `generated/` are machine-written, never hand-edited
- Frontend imports from `@/types/generated`

### Tauri Command Conventions

Commands live in `src-tauri/src/commands/`. Each domain gets its own command file. Commands are **thin handlers**: extract input -> call service -> shape response. No business logic.

> See `docs/patterns/ipc-command.rs` for the complete command template.

| Rule | Detail |
|------|--------|
| Annotations | Both `#[tauri::command]` and `#[specta::specta]` required |
| Error return type | Always `Result<T, CommandError>` |
| State injection | Use `State<'_, Arc<dyn Trait>>` for DI'd services |
| Registration | Central `register_commands()` in `commands/mod.rs` |

### Event Naming Convention

Format: `claudius:<domain>:<action>`. Domain is lowercase. Action is lowercase, hyphen-separated for multi-word.

Examples: `claudius:session:updated`, `claudius:workflow:node-changed`, `claudius:log:entry`

All event names defined as constants in `src-tauri/src/events/mod.rs` -- never use string literals.

### Typed IPC Wrapper Pattern

The frontend **never** calls `invoke()` directly. All IPC calls go through typed wrappers in `src/ipc/`.

> See `docs/patterns/ipc-wrapper.ts` for the complete wrapper template.

**The rule:** A raw `invoke()` call outside `src/ipc/invoke.ts` is a bug.

### IPC Error Propagation

```
Rust domain error (e.g., SessionError::NotFound)
        |  (From<SessionError> for CommandError)
CommandError { code, message, details }
        |  (IPC boundary)
Raw error object
        |  (mapCommandError in src/ipc/errors.ts)
ClaudiusIpcError { code, message, details }
```

| Rule | Detail |
|------|--------|
| `CommandError.code` is the stable contract | Frontend matches on `code`, never on `message` text |
| `message` is for humans | May change between releases |
| Sensitive errors are redacted | Generic messages and `details: None` |
| Frontend always gets `ClaudiusIpcError` | `typedInvoke` wrapper ensures mapping |

---

## 7. Logging & Observability

### Standard: `tracing`

The `tracing` crate is the **only** logging mechanism for Rust code. No `println!`, no `log` crate, no `eprintln!` in production paths.

### Log Levels

| Level | Usage | Examples |
|-------|-------|----------|
| `error` | User-impacting failures, unrecoverable | Session crash, DB corruption |
| `warn` | Recoverable issues, degraded behavior | Config fallback, retry succeeded |
| `info` | Significant state changes | Session created, workflow started |
| `debug` | Developer diagnostics | Config loaded, cache hit/miss |
| `trace` | Fine-grained execution flow | Entering function, raw payloads |

Default: `debug` in dev, `info` in prod. Overridable via `RUST_LOG`. Sensitive data must **never** appear in any log level.

### Structured Fields

All log entries must use structured fields rather than string interpolation.

- Use `%` (Display) for user-facing values: `session_id = %id`
- Use `?` (Debug) for developer-facing values: `state = ?session.state`
- Use `error = %e` for error context on `warn`/`error` entries
- `skip()` large or non-Debug parameters
- Field names are `snake_case`

### Span Conventions

`#[instrument]` is required on:
- Tauri commands
- Core public functions

`#[instrument]` is recommended on:
- Feature implementations

Do not create spans on trivial getters or pure computation -- only on I/O, state changes, and cross-boundary calls. Always `skip` trait object parameters and large payloads.

### Span Naming Convention

| Location | Pattern | Example |
|----------|---------|---------|
| Commands | `cmd::<function_name>` | `cmd::get_session` |
| Core trait impls | `<domain>::<method_name>` | `session::create` |
| Feature impls | `<feature>::<method_name>` | `sqlite_session::create` |

### Dev vs Prod Log Format

| Environment | Format | Crate |
|-------------|--------|-------|
| Development | Pretty-printed, colorized | `tracing-subscriber` with `fmt::format::Pretty` |
| Production | JSON structured (one object per line) | `tracing-subscriber` with `fmt::format::Json` |

Format determined by configuration, not compile-time feature flags.

### Frontend Unified Logging

Frontend logs are **forwarded to the Rust backend** via Tauri events, producing a single unified log stream. No `console.log` in production code -- use the structured logger.

**Logger module formula:** `<directory>:<fileName without extension>`. Examples: `stores:useSessionStore`, `composables:useSession`, `views:SessionView`.

**Rules:**
- Module names use colon-separated paths: `'views:SessionView'`, `'composables:useSession'`
- Backend listener receives `claudius:log:entry` events and feeds them into the `tracing` pipeline
- In development, logs also print to browser console
- In production, browser console output is suppressed

---

## 8. Configuration Management

### Layer Architecture

```
Session overrides (env vars, CLI flags)     -- highest priority
        |
User config (~/.claudius/config.toml)
        |
Project config (./claudius.toml)
        |
Compiled defaults                           -- lowest priority
```

Every config field has a compiled default so Claudius runs with zero config files present.

### Config Format: TOML

All configuration files use TOML. All fields use `#[serde(default)]` so partial config files are valid.

```toml
# claudius.toml -- project-level config example
config_version = 1

[logging]
level = "info"
format = "pretty"

[models]
default = "claude-sonnet-4-20250514"
architect = "claude-opus-4-20250514"
fast = "claude-haiku-4-20250514"

[session]
auto_save_interval_secs = 30
max_turns = 200
compaction_threshold = 0.5
```

### Config File Locations

| Layer | Location | Checked Into Repo? |
|-------|----------|-------------------|
| **Project** | `./claudius.toml` in repository root | Yes |
| **User** | `~/.claudius/config.toml` (`%USERPROFILE%/.claudius/config.toml` on Windows) | No |
| **Session** | Environment variables and CLI flags | No |

**Environment variable naming:** `CLAUDIUS_<SECTION>_<FIELD>` in SCREAMING_SNAKE_CASE.

### Config Validation

Fail-fast: serde deserialization catches type mismatches, then `validate()` checks semantic constraints. If validation fails at startup, Claudius prints all errors and exits non-zero. No partial configs.

### Sensitive Config Handling

**Rule: Secrets never go in project-level config.** API keys, tokens, and credentials belong in user-level config or environment variables only. Config values can reference env vars using `${VAR_NAME}` syntax.

### Schema Evolution

`config_version` field tracks schema version. Unknown fields are silently ignored (`#[serde(deny_unknown_fields)]` is **never** used on config types). Migration strategy TBD when first breaking change occurs.

---

## 9. Trait-Based Dependency Injection

Trait-based DI; no container framework.

### Architecture Overview

```
core/        defines TRAITS (contracts)
                |
features/    provides IMPLS (concrete types)
                |
app.rs       WIRES them together (composition root)
                |
commands/    receives them via Tauri State
```

Depend on abstractions, not concretions. Only the composition root (`app.rs`) knows which concrete type satisfies each trait.

### Trait Definition Rules

Traits live in `core/` -- always. Never define a DI trait in `features/`.

| Rule | Details |
|------|---------|
| Location | `core/<domain>/traits.rs` |
| Async traits | Use `#[async_trait]` on traits in `core/` (they are all dyn-dispatched via `Arc<dyn Trait>`). Use native `async fn` in traits elsewhere (features, shared, tests). This avoids unnecessary `Box<dyn Future>` heap allocations on static dispatch. |
| Thread safety | All traits require `Send + Sync` supertraits |
| Trait objects | Use `Arc<dyn Trait>` for shared ownership across Tauri managed state |
| Documentation | Every trait gets a doc comment explaining its purpose |
| Barrel export | Re-export traits from `core/<domain>/mod.rs` |

> See `docs/patterns/rust-trait.rs` for the complete pattern.

### Implementations in Features

Concrete implementations live in `features/<domain>/`. Each implementation imports the trait from `core/` and provides the real behavior.

| Rule | Details |
|------|---------|
| Location | `features/<domain>/<impl>.rs` (e.g., `features/session/sqlite.rs`) |
| Imports | Import the trait and types from `core/`, never the reverse |
| Naming | Name the struct to reflect the implementation strategy (e.g., `SqliteSessionManager`, `InMemorySessionManager`) |
| Async traits | Use `#[async_trait]` when implementing core traits (dyn-dispatched). Use native `async fn` for feature-internal traits. |

### Composition Root

The composition root is `src-tauri/src/app.rs`. This is the **single location** where concrete types are constructed and wired to their trait interfaces.

| Rule | Details |
|------|---------|
| Single location | `app.rs` is the only file that imports concrete types from `features/` |
| Explicit wiring | Every dependency is visibly constructed and assigned |
| Config-driven | Implementation choices can be driven by configuration |
| Auditable | `grep "Arc::new" src-tauri/src/app.rs` shows every concrete type |

### Test Doubles Over Mock Frameworks

No mock frameworks (`mockall`, etc.). Hand-written test doubles implement the trait with canned responses.

| Rule | Details |
|------|---------|
| Test-only compilation | All test doubles gated behind `#[cfg(test)]` |
| Single-file doubles | Define in `#[cfg(test)] mod tests` when only used locally |
| Shared doubles | Place in `<module>/testutil.rs` when needed across files |
| Naming | Prefix with `Mock` (e.g., `MockSessionManager`) |

---

## 10. Testing Conventions

### Rust Unit Tests

Co-located in the same file inside `#[cfg(test)] mod tests` at the bottom.

### Rust Test Naming Convention

Use `test_<behavior>_when_<condition>` or `test_<behavior>_<expected_result>`. Use `_when_` clause for specific preconditions. Omit for obvious happy-path tests.

### Rust Integration Tests

Live in `src-tauri/tests/`. Use a shared `common/` module for test fixtures.

### DI-Based Test Isolation

Tests wire test doubles instead of real implementations. All cross-module dependencies flow through traits.

### Vue/TypeScript Testing

**Framework:** Vitest, co-located with source. **File naming:** `{Name}.spec.ts` adjacent to the source file.

### Vue/TypeScript Test Naming

Use `describe` blocks named after the component/composable/store, with `it` descriptions in plain English. Use `_when_` clause for specific preconditions. Omit for obvious happy-path tests.

### IPC Mocking

Mock at the IPC wrapper level, not globally:

```typescript
vi.mock('@/ipc/session', () => ({
  invokeGetSession: vi.fn().mockResolvedValue({ id: 'test-1', name: 'Test', state: 'Active' }),
}))
```

### Coverage Guidelines

No hard percentage target. Required categories:

| Category | Requirement |
|----------|-------------|
| **Public trait methods** | Every method on every trait in `core/` has at least one test |
| **Error paths** | Every error variant has a test that triggers it |
| **Tauri commands** | At least one happy path + one error path per command |
| **IPC wrappers** | Type correctness and error mapping verified |
| **Config loading** | Defaults, project override, user override, and env override scenarios |

---

## 11. Agent-Friendly Code Organization

This section consolidates all deterministic lookup rules so agents can derive file paths, names, and conventions without searching.

### File Placement Decision Tree

| You have... | It goes in... |
|-------------|---------------|
| A trait for domain `X` | `src-tauri/src/core/<x>/traits.rs` |
| An error enum for domain `X` | `src-tauri/src/core/<x>/error.rs` |
| Domain types for `X` (state enums, metadata) | `src-tauri/src/core/<x>/types.rs` |
| A concrete impl `Y` for domain `X` | `src-tauri/src/features/<x>/<y>.rs` |
| A Tauri command for domain `X` | `src-tauri/src/commands/<x>.rs` |
| A branded ID type | `src-tauri/src/shared/id.rs` |
| A pure utility function | `src-tauri/src/shared/<name>.rs` |
| A Vue page for domain `X` | `src/views/{X}View.vue` |
| A sub-component for domain `X` | `src/views/{x}/` |
| A shared Vue component | `src/components/` (or `base/`, `layout/`) |
| A composable | `src/composables/use{X}.ts` |
| A Pinia store | `src/stores/use{X}Store.ts` |
| An IPC wrapper for domain `X` | `src/ipc/<x>.ts` |

### Error Naming Formula

Module `foo` -> `FooError` enum in `core/foo/error.rs`. Module `foo_bar` -> `FooBarError`.

### Error Code Formula

Variant `FooError::NotFound` -> `FOO_NOT_FOUND`. Variants wrapping external crate types -> `INTERNAL_ERROR` (always redacted).

### Feature Directory Formula

`features/<domain>/<impl>.rs`. Always organized by domain, even with one implementation. Example: `features/session/sqlite.rs`.

### Shared vs Core Decision

If the type compiles with zero imports from `core/`, it goes in `shared/`. Otherwise `core/<domain>/types.rs`.

### Acronym Rule

Acronyms in type names use PascalCase capitalization: `Mcp`, `Llm`, `Api`. Module names are fully lowercase: `mcp`, `llm`. Matches `clippy::upper_case_acronyms`.

### Barrel Export Rule

Barrel exports all `pub` items. `pub(crate)` items are NOT re-exported. Consumers import from the barrel, never reach into internal files.

### Commit Scope Rule

New scope when new `core/<domain>/` module created. Update both `docs/standards.md` and `CLAUDE.md`.

---

## 12. Commit & Code Review Standards

Claudius follows [Conventional Commits](https://www.conventionalcommits.org/) as defined in `CLAUDE.md`.

### Commit Format

```
<type>(<scope>): <description>

[optional body]

[optional footer(s)]
```

**Types:** `feat`, `fix`, `refactor`, `docs`, `chore`, `test`, `style`

**Rules:**
- Description in **lowercase**, imperative mood, no period
- Subject line under 72 characters
- Breaking changes: `!` after scope -- `feat(api)!: remove deprecated endpoint`
- Body explains **why**, not what

### Claudius-Specific Commit Scopes

| Scope | Directories | Usage |
|-------|-------------|-------|
| `agent` | `core/agent_loop/`, `features/agent_loop/` | Agent loop, TAOR cycle |
| `mcp` | `core/mcp/`, `features/mcp/` | MCP client/server |
| `workflow` | `core/workflow/`, `features/workflow/` | Workflow orchestration |
| `memory` | `core/memory/`, `features/memory/` | Memory system |
| `session` | `core/session/`, `features/session/` | Session management |
| `persona` | `core/persona/`, `features/persona/` | Persona engine |
| `config` | `core/config/`, `claudius.toml` | Configuration |
| `ipc` | `commands/`, `events/`, `src/ipc/` | IPC layer |
| `ui` | `src/components/`, `src/views/`, `src/assets/` | Frontend UI |
| `store` | `src/stores/` | Pinia stores |
| `db` | Database migrations, rusqlite code | Storage layer |
| `log` | Logging, tracing, observability code | Logging/observability |
| `template` | `core/template/`, `features/template/`, `commands/template` | Template management |
| `startup` | `core/startup/`, `features/startup/`, `commands/startup` | Startup loading activities |
| `deps` | `Cargo.toml`, `package.json` | Dependency changes |

### PR Conventions

**Title format:** Same as commit messages -- `<type>(<scope>): <description>`

**Description template:**

```markdown
## Summary
What changed and why (2-3 sentences max).

## Test Plan
How it was tested and what commands to run to verify.

## Spec Reference
- `specs/<YYYYMMDD-feature>/tasks.md#T-NNN`
```

Every PR must reference a spec task. One PR per task is the default.

---

## 13. Keyboard Shortcuts & Command System

> **Full architectural rationale:** [ADR-013: Keyboard Shortcut System](adr/013-keyboard-shortcut-system.md)
> **Reference implementation:** a prior project (`C:\projects\prior-project\src\composables\useCommandRegistry.ts`)

Claudius uses a centralized command-based keyboard shortcut system. Shortcuts are user-configurable, context-aware, and discoverable via inline hints, command palette, and cheat sheet.

### Core Concepts

| Concept | Description |
|---------|-------------|
| **Command** | A named action (`session.new`) with a handler, label, group, and `when` conditions |
| **Keybinding** | Maps a key combination (`Ctrl+KeyN`) to one or more command IDs |
| **Context flag** | A reactive boolean (`modalOpen`, `hasActiveTab`) that gates command activation |
| **Default bindings** | Ship with the app in code — the baseline |
| **User overrides** | Persisted in SQLite `app_settings` — deltas from defaults |

### Command Registration

Commands are registered via composables in the component that owns the action. Register on mount, auto-deregistered on unmount.

| Rule | Detail |
|------|--------|
| Command registration | `useCommands(commands)` — registers command handlers |
| Context flags | `useContextFlag(name, ref)` — sets a reactive context flag |
| Singleton registry | Module-level reactive state, not provide/inject |
| Lifecycle | Commands registered in `onMounted`, cleaned up in `onUnmounted` |
| Ownership | The component that **performs** the action registers the command |

### Command ID Naming

Format: `<domain>.<action>` in camelCase.

| Domain | Example Commands |
|--------|-----------------|
| `session` | `session.new`, `session.fork`, `session.cancel` |
| `tab` | `tab.close`, `tab.next`, `tab.previous`, `tab.reopenClosed`, `tab.goTo1`–`tab.goTo9` |
| `app` | `app.commandPalette`, `app.toggleSidebar`, `app.showShortcuts` |
| `modal` | `modal.close` |
| `palette` | `palette.close` |

Command IDs are a **stable contract** — renaming breaks user overrides. Choose descriptive IDs from the start. The persistence schema includes a `version` field to enable migrations when unavoidable.

### Key Combination Format

Uses `KeyboardEvent.code` for layout-independent key identification. Modifiers always in canonical order: `Ctrl+Alt+Shift+Meta`.

| Storage Format | Display Label | Notes |
|----------------|---------------|-------|
| `KeyF` | F | Letter keys use `Key` prefix |
| `Ctrl+KeyA` | Ctrl+A | Modified key |
| `Ctrl+Shift+KeyF` | Ctrl+Shift+F | Canonical modifier order |
| `Escape` | Esc | Special key name |
| `ArrowLeft` | ← | Arrow keys |
| `PageUp` | PgUp | Navigation keys |
| `Numpad1` | Num1 | Numpad distinguished from `Digit1` |

### Context Flags

Commands declare required context via `when: string[]`. Supports positive flags and `!`-prefixed negation.

| Flag | Set by | True when |
|------|--------|-----------|
| `inputFocused` | Global listener | Active element is input/textarea/contenteditable |
| `modalOpen` | BaseModal, NewSessionModal | Any modal/dialog is open |
| `paletteOpen` | CommandPalette | Command palette is visible |
| `sidebarFocused` | TheSidebar | Sidebar has focus |
| `hasActiveTab` | useWorkspace | One or more tabs open in current context |
| `isExecuting` | useProviderStore | A session is currently executing |

**Condition evaluation:**
- `"hasActiveTab"` → flag must be `true`
- `"!modalOpen"` → flag must be `false`
- All conditions AND-combined

### Dispatch Algorithm

Global listener on `document` in the **capture phase** (`addEventListener("keydown", handler, true)`).

1. Normalize event → canonical key combo string (using `event.code` + modifier state)
2. **Input guard:** if `inputFocused` and key is a printable character with no modifiers → pass through. Non-printable keys (Escape, arrows, function keys) and modified keys (Ctrl+X) always dispatch.
3. Look up key combo → get candidate command ID list (ordered)
4. Iterate candidates. First whose `when` conditions all pass → call handler, `stopPropagation()` + `preventDefault()`
5. No candidate passes → event falls through to element-scoped handlers and browser defaults

### Binding Map Structure

The resolved binding map is **`Map<string, string[]>`** — one key combo maps to an ordered list of candidate command IDs. Same key, different contexts:

```
Escape → ["modal.close", "palette.close"]
         modal.close:   when: ["modalOpen"]
         palette.close: when: ["paletteOpen"]
```

Dispatcher tries candidates in order; first match wins.

### Discoverability

| Mechanism | Binding | Purpose |
|-----------|---------|---------|
| **Inline hints** | — | `useShortcutLabel(commandId)` resolves current binding as display string. Render as `<kbd>` in tooltips, toolbar buttons, context menu items. Updates reactively on rebind. |
| **Command palette** | `Ctrl+P` | Searchable overlay. Backed by the command registry. Existing `CommandPalette.vue` extended. |
| **Cheat sheet** | `Shift+?` | Read-only overlay grouped by command group. All commands with current bindings. |

### Keybinding Persistence

User overrides stored as delta from defaults in SQLite `app_settings`:

```json
{
  "version": 1,
  "bindings": [
    { "key": "Ctrl+KeyG", "command": "session.new" },
    { "key": "Ctrl+KeyN", "command": "-" }
  ]
}
```

`"-"` as command means "unbind." Only deltas from defaults are stored.

### Default Keybindings

| Key | Command | When | Label |
|-----|---------|------|-------|
| `Ctrl+KeyN` | `session.new` | `!modalOpen`, `!paletteOpen` | New Session |
| `Ctrl+KeyW` | `tab.close` | `hasActiveTab`, `!modalOpen` | Close Tab |
| `Ctrl+Tab` | `tab.next` | `hasActiveTab`, `!modalOpen` | Next Tab |
| `Ctrl+Shift+Tab` | `tab.previous` | `hasActiveTab`, `!modalOpen` | Previous Tab |
| `Ctrl+Shift+KeyT` | `tab.reopenClosed` | `!modalOpen` | Reopen Closed Tab |
| `Ctrl+Digit1`–`Ctrl+Digit9` | `tab.goTo1`–`tab.goTo9` | `hasActiveTab`, `!modalOpen` | Go to Tab 1–9 |
| `Ctrl+KeyP` | `app.commandPalette` | `!modalOpen` | Command Palette |
| `Ctrl+KeyB` | `app.toggleSidebar` | `!modalOpen` | Toggle Sidebar |
| `Escape` | `modal.close` | `modalOpen` | Close Modal |
| `Escape` | `palette.close` | `paletteOpen` | Close Palette |
| `Shift+Slash` | `app.showShortcuts` | `!modalOpen`, `!inputFocused` | Show Shortcuts |

### File Placement

| File | Purpose |
|------|---------|
| `src/composables/useCommandRegistry.ts` | Singleton registry, dispatcher, keybinding resolver |
| `src/composables/useCommands.ts` | Composable for components to register commands |
| `src/composables/useContextFlag.ts` | Composable for components to set context flags |
| `src/composables/useShortcutLabel.ts` | Composable to resolve current binding display string |
| `src/components/base/ShortcutCheatSheet.vue` | Shortcut reference overlay |
| Tests | `.spec.ts` adjacent to each file above |

### Adding a New Shortcut (Checklist)

1. Define the command ID following `<domain>.<action>` naming
2. Register via `useCommands` in the owning component
3. Add a default keybinding in the defaults map (`useCommandRegistry.ts`)
4. Set appropriate `when` conditions (use `!` negation for exclusion)
5. Add `useShortcutLabel` to any related UI elements (tooltips, menu items, toolbar buttons)
6. Add tests for the command handler and context gating
7. The settings UI, command palette, and cheat sheet pick it up automatically

### Migration of Existing Handlers

The capture-phase listener intercepts before element-scoped handlers. Components whose keys overlap with registered commands **must be migrated together**.

**Migrate with initial implementation:**

1. `App.vue` `handleKeydown` — Ctrl+N, Ctrl+W, Ctrl+Tab, Ctrl+1-9 (all move to commands)
2. `CommandPalette.vue` — Ctrl+P open (registered as command)
3. `isOverlayActive()` guard — replaced entirely by `when` conditions

**Migrate incrementally (no overlap risk):**

- `BaseModal` Escape/Tab (element-scoped is fine)
- `NewSessionModal` arrows/Enter/Backspace (listbox context, element-scoped is correct)
- `ChatInput` Enter/Shift+Enter (input context, protected by `inputFocused` guard)
- `BaseContextMenu` Escape (element-scoped is fine)

---

## Cross-Cutting Concerns

### Cancellation Safety

- Use `tokio::sync::Mutex` (not `std::sync::Mutex`) when the lock is held across `.await` points
- `std::sync::Mutex` is fine for synchronous-only critical sections (shorter hold times, no await)
- `tokio::select!` branches must be cancellation-safe -- if a branch is dropped mid-await, it must not leave state inconsistent
- Tauri commands can be dropped by the frontend at any time; do not assume a command runs to completion
- For multi-step operations, prefer idempotent writes or use database transactions
- When in doubt, document cancellation behavior on the function with a `// Cancellation:` comment

### Unsafe Policy

- `#[deny(unsafe_code)]` at crate root as default
- `#[allow(unsafe_code)]` only on specific modules with a justification comment
- Every `unsafe` block requires a `// SAFETY:` comment explaining which invariants are upheld and why
- Prefer safe abstractions; use `unsafe` only when no safe alternative exists
- PR review is mandatory for any `unsafe` addition
