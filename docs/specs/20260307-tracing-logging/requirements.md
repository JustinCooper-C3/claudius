# Phase 1.1b: Standardize Tracing & Logging -- Requirements

> **Spec:** `20260307-tracing-logging`
> **Status:** Draft
> **Created:** 2026-03-07

## Overview

Wire up `tracing-subscriber` so that the existing `tracing::{info, warn}` calls in `claudius-core` and `src-tauri` actually produce visible output. Add `#[instrument]` spans to commands and core public functions per the standards doc. Bridge frontend logs into the same pipeline via Tauri events.

This is developer infrastructure -- no user-facing features, no new product capabilities. The goal is: "when I run Claudius, I can see structured logs in my terminal, and when something goes wrong, I have a trail to follow."

### Why This Exists

The `tracing` crate is already a dependency in both workspace members. Several `tracing::{info, warn}` calls exist in `ClaudeCodeProvider`, `stream.rs`, and the provider commands. But **no subscriber is initialized** -- all trace output vanishes into the void. The standards doc (Section 7) defines comprehensive logging conventions that are 100% unimplemented.

### Scope

- **In scope:** Subscriber initialization, config schema for `[logging]`, `#[instrument]` on commands and core functions, frontend structured logger, Tauri event bridge for frontend->backend log forwarding
- **Out of scope:** OpenTelemetry export, `Tracer`/`Metrics` trait implementations (Phase 3+, gated behind `telemetry` feature), cost attribution, thinking traces, `console.log` suppression in prod builds, log file rotation, remote log shipping

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Section 7 (Logging & Observability), Section 8 (Configuration) |
| Reference Patterns | `docs/patterns/ipc-command.rs` | Shows `#[instrument]` pattern for commands |
| Reference Patterns | `docs/patterns/ipc-wrapper.ts` | Shows `claudius:log:entry` event pattern |
| Config Schema | `crates/claudius-core/src/core/config/schema.rs` | Existing `ClaudiusConfig` to extend |
| Config Loader | `crates/claudius-core/src/core/config/loader.rs` | Config loading path |
| App Entry | `src-tauri/src/lib.rs` | Where subscriber init goes |
| Observability Module | `crates/claudius-core/src/core/observability/` | Phase 3+ telemetry traits (stays gated) |
| Event Constants | `src-tauri/src/events/mod.rs` | Event naming pattern |
| Product Vision | `CLAUDIUS.md` | Strategic context |

---

## User Stories

### US-001: Visible Log Output During Development

**As a** developer working on Claudius,
**I want to** see structured log output in my terminal when running the app in dev mode,
**so that** I can diagnose issues, trace execution flow, and verify behavior without adding temporary `println!` calls.

**Acceptance Criteria:**

- [ ] AC-001.1: Running `cargo tauri dev` produces colorized, pretty-printed log output in the terminal
- [ ] AC-001.2: Log entries include timestamp, level, span context, module path, and structured fields
- [ ] AC-001.3: The default log level in dev is `debug` (shows debug, info, warn, error)
- [ ] AC-001.4: Existing `tracing::{info, warn}` calls in provider code produce visible output

---

### US-002: Config-Driven Log Levels

**As a** developer debugging a specific subsystem,
**I want to** control log verbosity via `RUST_LOG` env var or `claudius.toml` config,
**so that** I can increase verbosity for the module I care about without drowning in noise from everything else.

**Acceptance Criteria:**

- [ ] AC-002.1: `RUST_LOG=claudius_core::features::provider=trace` shows trace-level logs only for the provider module
- [ ] AC-002.2: `RUST_LOG` takes precedence over config file settings
- [ ] AC-002.3: A `[logging]` section in `claudius.toml` sets the default level when `RUST_LOG` is not set
- [ ] AC-002.4: The `[logging].format` field switches between `"pretty"` (default) and `"json"` output
- [ ] AC-002.5: An invalid `[logging].level` value falls back to the compiled default (`debug`) with a warning

---

### US-003: Structured JSON Log Output

**As a** developer needing machine-parseable logs,
**I want to** switch to JSON-formatted log output via config,
**so that** I can pipe logs to tools like `jq`, log aggregators, or future analytics.

**Acceptance Criteria:**

- [ ] AC-003.1: Setting `[logging] format = "json"` in `claudius.toml` produces one JSON object per log line
- [ ] AC-003.2: JSON output includes `timestamp`, `level`, `target`, `span`, `fields`, and `message` keys
- [ ] AC-003.3: Pretty and JSON formats are selected at runtime (not compile-time)

---

### US-004: Span Instrumentation on Commands and Core Functions

**As a** developer tracing a request through the system,
**I want** Tauri commands and core public functions annotated with `#[instrument]`,
**so that** log entries include span context showing which command triggered them and what parameters were involved.

**Acceptance Criteria:**

- [ ] AC-004.1: All Tauri commands in `src-tauri/src/commands/` have `#[instrument]` with `name = "cmd::<fn>"` span naming
- [ ] AC-004.2: `ClaudeCodeProvider` public methods have `#[instrument]` with `provider::<method>` span naming
- [ ] AC-004.3: `read_events` in `stream.rs` has `#[instrument]` with `provider::read_events` span naming
- [ ] AC-004.4: `load_config` in `loader.rs` has `#[instrument]` with `config::load` span naming
- [ ] AC-004.5: Trait object parameters (`State<'_, Arc<dyn T>>`) and large payloads are `skip`ped in spans
- [ ] AC-004.6: Span fields use structured format: `%` for Display values, `?` for Debug values

---

### US-005: Frontend Log Bridge

**As a** developer debugging frontend-backend interactions,
**I want** frontend logs forwarded to the Rust tracing subscriber via Tauri events,
**so that** I see a unified log stream (frontend + backend) in one place.

**Acceptance Criteria:**

- [ ] AC-005.1: A `logger.ts` utility exists at `src/utils/logger.ts` with `debug`, `info`, `warn`, `error` methods
- [ ] AC-005.2: Each logger call emits a `claudius:log:entry` Tauri event with level, module, message, and optional fields
- [ ] AC-005.3: The Rust backend listens for `claudius:log:entry` events and logs them through the tracing subscriber
- [ ] AC-005.4: Frontend logs appear in the same terminal output as backend logs, distinguished by a `[frontend]` target or similar marker
- [ ] AC-005.5: In dev mode, the logger also prints to the browser console for convenience
- [ ] AC-005.6: Logger module names follow the `<directory>:<fileName>` convention (e.g., `stores:useProviderStore`)

---

## Non-Functional Requirements

### NFR-001: Zero Performance Regression

The tracing subscriber initialization and `#[instrument]` macros must not introduce measurable latency to command execution. `tracing` is designed for this -- the requirement is "don't do anything weird like synchronous file writes in the subscriber."

### NFR-002: Clean Compilation

No new warnings from `cargo clippy -p claudius -p claudius-core`. No new TypeScript errors from `bun run check` (if configured).

### NFR-003: Test Compatibility

`cargo test -p claudius-core` must still pass (212+ tests). Subscriber initialization should not interfere with test output -- tests should use `tracing-subscriber`'s `try_init()` or a test-specific subscriber if needed.

### NFR-004: No Breaking Config Changes

Adding `[logging]` to `ClaudiusConfig` must not break existing `claudius.toml` files. All new fields use `#[serde(default)]`.

---

## Scope Boundaries

### In Scope

| Item | Rationale |
|------|-----------|
| `tracing-subscriber` dependency with `fmt`, `env-filter`, `json` features | Core infrastructure |
| Subscriber init in `lib.rs` before Tauri builder | Entry point wiring |
| `LoggingConfig` schema with `level` and `format` fields | Config-driven behavior |
| `#[instrument]` on all Tauri commands | Standards compliance |
| `#[instrument]` on key `claudius-core` functions | Standards compliance |
| Frontend `logger.ts` utility | Unified logging |
| Rust-side `claudius:log:entry` event listener | Frontend bridge |
| Event name constant for `claudius:log:entry` | Naming convention |

### Out of Scope

| Item | Rationale |
|------|-----------|
| `Tracer`/`Metrics` trait implementations | Phase 3+, gated behind `telemetry` feature |
| OpenTelemetry export | Phase 3+ |
| Cost attribution, thinking traces | Phase 3+ |
| Log file rotation/persistence | Not needed for dev infrastructure |
| `console.log` suppression in prod | Nice-to-have, defer |
| Remote log shipping | Phase 5+ |
| Frontend log levels driven by config | Overkill for now -- hardcode dev=console+event, prod=event-only |
