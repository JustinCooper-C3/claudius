# Feature: Runnable Skeleton / POC

## Overview

Scaffold the Tauri v2 desktop application on top of the existing Rust core skeleton, add a Vue 3 frontend, and prove that every integration point works end-to-end. This is validation, not feature building -- the goal is to confirm that the tech stack decisions from Feature 1, the conventions from Feature 2, and the architecture from Feature 3 all hold up when compiled, linked, and running together. The founding pain point (xterm.js `isWrapped` copy fix) gets its first proof here.

## Glossary

| Term | Definition |
|------|------------|
| Runnable skeleton | A minimal but fully integrated application that exercises every layer of the stack without implementing real features |
| isWrapped | An xterm.js buffer line property that indicates whether a line is a soft wrap (word wrap) vs a hard newline -- key to fixing the copy/paste newline corruption bug |
| IPC | Inter-Process Communication -- Tauri's mechanism for frontend (webview) to call Rust backend functions |
| specta | Rust crate that generates TypeScript types from Rust structs at build time |

## User Stories

### US-001: Tauri app launches and renders
**As a** developer setting up Claudius,
**I want** `cargo tauri dev` to launch a window with a Vue 3 frontend talking to the Rust backend,
**So that** I know the Tauri v2 + Vue 3 + Vite integration works before building real features.

**Acceptance Criteria:**
- [ ] R-001.1: `cargo tauri dev` compiles and launches a desktop window without errors
- [ ] R-001.2: The Vue 3 frontend renders inside the Tauri webview
- [ ] R-001.3: Hot-reload works -- editing a Vue component updates the webview without restarting
- [ ] R-001.4: The existing core skeleton (`src-tauri/src/core/`, `src-tauri/src/shared/`) compiles as part of the Tauri build without modification to existing trait definitions

### US-002: Rust-to-frontend IPC round-trip
**As a** developer setting up Claudius,
**I want** a Vue component to call a Rust Tauri command and display the result,
**So that** I know the IPC layer works and the typed wrapper pattern from our standards is viable.

**Acceptance Criteria:**
- [ ] R-002.1: A `greet` Tauri command exists in `src-tauri/src/commands/` following the thin-handler pattern
- [ ] R-002.2: A typed IPC wrapper in `src/ipc/` calls the command (never raw `invoke()`)
- [ ] R-002.3: A Vue component displays the greeting returned from the Rust backend
- [ ] R-002.4: The `CommandError` struct exists in `src-tauri/src/commands/error.rs` following the pattern from `docs/patterns/rust-error.rs`
- [ ] R-002.5: specta type generation is wired up in `build.rs` so Rust types are available as TypeScript interfaces

### US-003: SQLite connectivity proof
**As a** developer setting up Claudius,
**I want** the Rust backend to open a rusqlite connection, create a table, insert a row, and query it back,
**So that** I know the database layer works for future session/memory persistence.

**Acceptance Criteria:**
- [ ] R-003.1: A Tauri command opens an in-memory SQLite database, creates a table, inserts a row, queries it, and returns the result to the frontend
- [ ] R-003.2: The command follows the thin-handler pattern -- DB logic is in a testable function, the command just calls it
- [ ] R-003.3: Errors from rusqlite are converted to `CommandError` with proper redaction (INTERNAL_ERROR code)

### US-004: xterm.js terminal with isWrapped copy fix
**As a** developer setting up Claudius,
**I want** an embedded xterm.js terminal instance that proves the `isWrapped` copy fix works,
**So that** the founding pain point of Claudius is validated from day one.

**Acceptance Criteria:**
- [ ] R-004.1: An xterm.js `Terminal` instance is embedded in a Vue component
- [ ] R-004.2: The `@xterm/addon-fit` addon is installed and the terminal resizes with the window
- [ ] R-004.3: A custom copy handler reads `isWrapped` from buffer lines to strip word-wrap newlines while preserving real newlines
- [ ] R-004.4: The copy fix is testable in isolation (exported as a utility function, not buried in component lifecycle)

### US-005: Build produces distributable binary
**As a** developer setting up Claudius,
**I want** `cargo tauri build` to produce a single distributable binary,
**So that** I know the release pipeline works before adding real features.

**Acceptance Criteria:**
- [ ] R-005.1: `cargo tauri build` completes successfully
- [ ] R-005.2: The output binary launches and functions identically to dev mode

### US-006: Test baseline passes
**As a** developer setting up Claudius,
**I want** `cargo test` and `bun test` to pass with at least one meaningful test each,
**So that** the CI green-bar starting point is established.

**Acceptance Criteria:**
- [ ] R-006.1: `cargo test` passes (existing 18 tests plus any new tests from this skeleton)
- [ ] R-006.2: `bun test` (vitest) passes with at least one frontend test
- [ ] R-006.3: The `isWrapped` copy-fix utility has a unit test

### US-007: Convention compliance
**As a** developer setting up Claudius,
**I want** the project structure, naming, and config to align with the standards from Feature 2,
**So that** every file added by this skeleton is a correct reference for future development.

**Acceptance Criteria:**
- [ ] R-007.1: Directory structure matches `docs/standards.md` Section 1 layout
- [ ] R-007.2: Rust modules follow barrel re-export pattern (mod.rs with pub use)
- [ ] R-007.3: Frontend follows `<script setup lang="ts">`, path aliases (`@/`), import ordering
- [ ] R-007.4: Config files present: `tsconfig.json` (strict), `biome.json`, `vite.config.ts`, `vitest.config.ts`
- [ ] R-007.5: Tauri config (`tauri.conf.json`) follows Tauri v2 schema
- [ ] R-007.6: `src-tauri/build.rs` exists for specta type generation
- [ ] R-007.7: No raw `invoke()` calls outside `src/ipc/invoke.ts`

## Out of Scope

- Implementing any real domain feature (sessions, workflows, memory, personas)
- Database migrations or schema design beyond the connectivity proof
- tracing/observability setup (skeleton only needs println-level proof of life)
- Plugin system integration
- CI/CD pipeline configuration (GitHub Actions, etc.)
- MCP client/server integration
- Multi-window or tabbed workspace UI
- Production error handling or logging infrastructure
- app.rs composition root with real DI wiring (that comes with the first real feature)

## Dependencies

- Feature 1: Tech Stack Selection (decided)
- Feature 2: Standards & Conventions (13/13 tasks complete -- `docs/standards.md`, `docs/patterns/`)
- Feature 3: Architecture Goals (15/15 tasks complete -- 42 source files in `src-tauri/src/core/` and `src-tauri/src/shared/`)
- Rust toolchain installed on dev machine (`rustup`, `cargo`, Tauri CLI)
- Bun installed for frontend package management

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Directory layout, naming, IPC patterns, error handling, testing |
| Architecture | `docs/architecture.md` | Subsystem map, trait inventory, dependency graph |
| Pattern: IPC Command | `docs/patterns/ipc-command.rs` | Tauri command thin-handler pattern |
| Pattern: IPC Wrapper | `docs/patterns/ipc-wrapper.ts` | Frontend typed invoke wrapper |
| Pattern: Vue Component | `docs/patterns/vue-component.vue` | Script setup, import ordering, BEM |
| Pattern: Pinia Store | `docs/patterns/vue-store.ts` | Store setup syntax |
| Pattern: Rust Error | `docs/patterns/rust-error.rs` | CommandError struct, From conversions |
| Foundation Roadmap | `docs/roadmaps/claudius-foundation/roadmap.md` | Feature 4 scope definition |
| Product Vision | `CLAUDIUS.md` | xterm.js isWrapped motivation, workspace model |
| Existing Cargo.toml | `src-tauri/Cargo.toml` | Current deps to preserve |
| Existing Core Skeleton | `src-tauri/src/core/mod.rs` | 9 subsystem modules, barrel exports |

## Open Questions

None -- all tech stack, convention, and architecture decisions are locked.

## Review

Founder review completed during spec creation. No open issues.
