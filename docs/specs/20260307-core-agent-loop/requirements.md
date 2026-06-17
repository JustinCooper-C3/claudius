# Phase 1.1: Core Agent Loop & MCP Integration -- Requirements

> **Spec:** `20260307-core-agent-loop`
> **Status:** Draft
> **Created:** 2026-03-07

## Overview

Build the foundational execution layer for Claudius: spawn Claude Code CLI as a full-featured provider, stream events to the frontend in real-time, and reconcile the existing `AgentLoop` trait architecture with the full-provider model established in ADR-008.

This is the universal dependency -- every other feature in the roadmap (session persistence, workspace model, memory, workflow orchestration, etc.) requires this to exist before it can be built.

### Why This Exists

The CLI headless POC (`poc/cli-headless/`) proved that Rust can reliably communicate with Claude Code via `claude -p "..." --output-format stream-json --verbose`. All 7 E2E scenarios passed. This spec takes those POC learnings and builds the real, production-quality implementation inside `claudius-core` with full Tauri integration, typed event streaming to the Vue frontend, and a `Provider` trait abstraction that supports future `MessagesApiProvider` overflow.

### Scope

- **In scope:** Provider trait, `ClaudeCodeProvider` implementation (porting POC code), CLI event types, error handling, model routing config (TOML), Tauri command + event wiring, frontend event listeners and basic display, trait reconciliation (Provider vs AgentLoop)
- **Out of scope:** `MessagesApiProvider` implementation (just define the trait surface), MCP server (exposing Claudius tools), MCP client (consuming external tools -- existing trait stays as-is), session persistence/crash recovery (Phase 1.2), workflow engine, memory system, persona gates, edit format system

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| LLM Execution Architecture | `docs/adr/008-llm-execution-architecture.md` | Full-provider wrapping decision, provider selection logic |
| System Architecture | `docs/architecture.md` | Subsystem map, trait dependency graph, TAOR flow |
| Coding Standards | `docs/standards.md` | File placement, error handling, IPC patterns, DI conventions |
| Reference Patterns | `docs/patterns/` | Error enums, traits, commands, IPC wrappers |
| CLI Headless POC | `poc/cli-headless/` | Working Rust code for process spawning, event parsing, session extraction |
| Stream Output Research | `poc/cli-headless/research/stream-output.md` | CLI event format, content block types, streaming granularity |
| E2E Verification | `poc/cli-headless/research/verification-results.md` | 7/7 PASS, CLAUDECODE env var discovery, go recommendation |
| Full System Roadmap | `docs/roadmaps/claudius-full-system/roadmap.md` | Feature 1 description, dependency graph |
| Foundation Roadmap | `docs/roadmaps/claudius-foundation/roadmap.md` | Tech stack, domain analysis |
| Existing Agent Loop Trait | `crates/claudius-core/src/core/agent_loop/traits.rs` | TAOR trait needing reconciliation |
| Existing Model Router Trait | `crates/claudius-core/src/core/model_router/traits.rs` | Routing types and trait |
| Existing MCP Client Trait | `crates/claudius-core/src/core/mcp/client.rs` | MCP client trait (stays as-is) |
| Product Vision | `CLAUDIUS.md` | Strategic context |

---

## User Stories

### US-001: Execute a Prompt via Claude Code CLI

**As a** user interacting with Claudius,
**I want to** send a text prompt and have it executed by Claude Code via the CLI,
**so that** Claude Code handles tool execution, multi-turn reasoning, and extended thinking while Claudius manages the session and displays results.

**Acceptance Criteria:**

- [ ] AC-001.1: A `Provider` trait is defined in `core/` with `execute(prompt, options) -> EventStream` and `resume(session_id, prompt) -> EventStream` methods
- [ ] AC-001.2: A `ClaudeCodeProvider` implements the `Provider` trait by spawning `claude -p "..." --output-format stream-json --verbose` as a child process
- [ ] AC-001.3: The `CLAUDECODE` env var is stripped from the child process environment (`.env_remove("CLAUDECODE")`)
- [ ] AC-001.4: The child process stdout is parsed line-by-line into typed Rust event structs
- [ ] AC-001.5: The session ID (UUID v4) is extracted from the stream and made available to the caller
- [ ] AC-001.6: The final result event (cost, duration, turns, stop reason) is captured and returned
- [ ] AC-001.7: The provider works on Windows 11 (primary dev platform)

---

### US-002: Stream Events to the Frontend

**As a** user watching Claudius work,
**I want to** see Claude Code's output streamed in real-time (text, thinking blocks, tool invocations, tool results),
**so that** I can follow what the agent is doing without waiting for completion.

**Acceptance Criteria:**

- [ ] AC-002.1: CLI events are forwarded to the Tauri frontend via typed events as they arrive (not batched until completion)
- [ ] AC-002.2: Text content blocks are displayed in the UI as they stream
- [ ] AC-002.3: Thinking blocks are displayed (collapsible/distinguished from text)
- [ ] AC-002.4: Tool use events show the tool name and input
- [ ] AC-002.5: Tool result events show the outcome (truncated if large)
- [ ] AC-002.6: The result summary (cost, duration, turns) is displayed when the stream completes
- [ ] AC-002.7: Event names follow the `claudius:<domain>:<action>` convention

---

### US-003: Resume a Previous Session

**As a** user returning to a task,
**I want to** send a follow-up prompt to a previous Claude Code session,
**so that** the agent retains context from our earlier conversation.

**Acceptance Criteria:**

- [ ] AC-003.1: The `Provider::resume()` method passes `--resume <session-id>` to the Claude CLI
- [ ] AC-003.2: The `Provider::continue_latest()` method passes `--continue` to the Claude CLI (resumes most recent session without explicit ID)
- [ ] AC-003.3: Claude Code retains conversation context across resume calls
- [ ] AC-003.4: The session ID is preserved (same UUID returned on resume)

---

### US-004: Handle Errors and Timeouts Gracefully

**As a** user or system integrator,
**I want** clear, typed errors when things go wrong (missing binary, process crash, timeout, malformed output),
**so that** the system can display actionable messages and implement recovery logic.

**Acceptance Criteria:**

- [ ] AC-004.1: A `ProviderError` enum is defined with variants for: binary not found, process failed, timeout, JSON parse failure, IO error
- [ ] AC-004.2: A configurable timeout kills the child process if it exceeds the limit
- [ ] AC-004.3: Malformed JSON lines are logged and skipped without crashing the stream
- [ ] AC-004.4: Stderr output from the child process is captured and included in error reporting
- [ ] AC-004.5: `ProviderError` converts to `CommandError` for the IPC boundary with appropriate redaction

---

### US-005: Model Selection via Configuration

**As a** user or administrator,
**I want to** configure which model Claude Code uses (via TOML config),
**so that** I can control cost and capability (e.g., Sonnet for routine work, Opus for architecture).

**Acceptance Criteria:**

- [ ] AC-005.1: A `[models]` section in `claudius.toml` configures default, architect, and fast model names
- [ ] AC-005.2: The existing `ModelRouter` trait's `route()` method is implemented with a static TOML-driven config
- [ ] AC-005.3: The `--model` flag is passed to the Claude CLI based on the routing decision
- [ ] AC-005.4: A Tauri command exposes the current model configuration to the frontend

---

### US-006: Provider Trait Reconciliation

**As a** developer building future providers,
**I want** a clean trait hierarchy where `Provider` (high-level, Claude Code wrapping) and `AgentLoop` (low-level, TAOR) coexist,
**so that** the `MessagesApiProvider` can implement both `Provider` AND use `AgentLoop` internally, while `ClaudeCodeProvider` only implements `Provider`.

**Acceptance Criteria:**

- [ ] AC-006.1: A `Provider` trait exists in `core/provider/traits.rs` with `execute()` and `resume()` methods
- [ ] AC-006.2: The existing `AgentLoop` trait is preserved unchanged for future `MessagesApiProvider` use
- [ ] AC-006.3: Documentation explains the relationship: `Provider` is the public API, `AgentLoop` is an internal implementation detail for providers that run their own TAOR loop
- [ ] AC-006.4: Both traits live in `core/` following the trait-based DI pattern

---

## Non-Functional Requirements

| ID | Requirement |
|----|-------------|
| NFR-001 | Provider types (CLI event structs, config, options) live in `claudius-core` -- no Tauri dependency |
| NFR-002 | Tauri commands and event forwarding live in `src-tauri/` (app shell) |
| NFR-003 | All types crossing the IPC boundary derive `Serialize`, `Deserialize`, and `specta::Type` |
| NFR-004 | `#[deny(unsafe_code)]` enforced -- no unsafe in any new code |
| NFR-005 | `tokio` for async subprocess IO and streaming |
| NFR-006 | `thiserror` for error types following the per-module pattern |
| NFR-007 | Event names are constants defined in `src-tauri/src/events/` |
| NFR-008 | Frontend never calls `invoke()` directly -- typed IPC wrappers in `src/ipc/` |
| NFR-009 | Cancellation safety: dropping a Tauri command must not leave orphaned child processes |
| NFR-010 | All public trait methods have at least one unit test |
| NFR-011 | New Rust dependencies added to `claudius-core/Cargo.toml` must be justified |

---

## Scope Boundary: What This Spec Does NOT Cover

| Area | Status | Where It Lives |
|------|--------|----------------|
| `MessagesApiProvider` implementation | Deferred | Future spec (Phase 3+) |
| MCP server (exposing Claudius tools) | Deferred | Future spec |
| MCP client impl (consuming external tools) | Existing trait, no impl yet | `core/mcp/client.rs` stays as-is |
| Session persistence to disk | Deferred | Phase 1.2 (`20260307-session-persistence`) |
| Crash recovery | Deferred | Phase 1.2 |
| Workflow orchestration | Deferred | Phase 3.2 |
| Memory system | Deferred | Phase 3.1 |
| Persona gates / system prompt shaping | Deferred | Phase 4.1 |
| Edit format system | N/A | Claude Code handles internally |
| Plugin system | Deferred | Phase 5.4 |
| Multi-account / usage tracking | Deferred | Phase 5.1 |
| True token-level streaming | Not possible | CLI outputs message-level events (known limitation) |
