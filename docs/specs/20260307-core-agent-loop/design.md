# Phase 1.1: Core Agent Loop & MCP Integration -- Design

> **Spec:** `20260307-core-agent-loop`
> **Status:** Draft
> **Created:** 2026-03-07

## Overview

Port the CLI headless POC into production-quality code within `claudius-core`, define the `Provider` trait hierarchy, wire up Tauri commands and events for frontend streaming, implement static model routing, and reconcile the existing `AgentLoop` trait with the full-provider model.

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| LLM Execution Architecture | `docs/adr/008-llm-execution-architecture.md` | Provider selection logic, what Claudius owns vs Claude Code |
| System Architecture | `docs/architecture.md` | Subsystem map, trait dependency graph |
| Coding Standards | `docs/standards.md` | File placement, error handling, IPC patterns |
| Reference Patterns | `docs/patterns/` | Error enums, traits, commands, IPC wrappers |
| CLI Headless POC | `poc/cli-headless/src/` | Working code to port |
| Stream Output Research | `poc/cli-headless/research/stream-output.md` | CLI event format details |

---

## Key Decisions

### D-001: Provider Trait as the Public API

**Decision:** Define a new `Provider` trait in `core/provider/` that serves as the public execution API. The existing `AgentLoop` trait is preserved for future internal use.

**Why:** ADR-008 (amended) says Claude Code owns the TAOR loop. The `AgentLoop` trait was designed for Claudius running its own loop. For `ClaudeCodeProvider`, we don't think/act/observe -- we spawn a process and read events. The `Provider` trait captures this higher-level abstraction: "execute a prompt and give me an event stream."

**Reconciliation:**
```
Provider (public API -- what consumers call)
  |
  +-- ClaudeCodeProvider: implements Provider only
  |     Spawns Claude CLI, reads events, no TAOR
  |
  +-- MessagesApiProvider (future): implements Provider
        Uses AgentLoop internally for its own TAOR cycle
        AgentLoop.think() = Messages API call
        AgentLoop.act() = ToolDispatcher.dispatch()
        AgentLoop.observe() = process results
```

### D-002: Event Stream via tokio::sync::mpsc

**Decision:** `Provider::execute()` returns an `mpsc::Receiver<ProviderEvent>` rather than an async iterator or callback.

**Why:** mpsc channels decouple the producer (child process reader) from the consumer (Tauri event forwarder). The child process reader pushes events as they arrive. The Tauri command reads from the channel and forwards to the frontend. This also makes cancellation clean -- dropping the receiver signals the sender to stop.

### D-003: CLI Event Types Ported, Not Shared

**Decision:** The CLI event types from the POC (`CliEvent`, `SystemEvent`, `AssistantEvent`, etc.) are ported into `claudius-core` as `ProviderEvent` types with refinements. They are NOT shared with the POC. Inner structs are renamed to `CliSystemEvent`, `CliAssistantEvent`, `CliUserEvent`, `CliResultEvent` to avoid collision with the existing `SystemEvent` enum in `core/events.rs`.

**Why:** The POC types were quick-and-dirty with many `Option<Value>` fields. Production types should have proper enums, typed fields where known, and specta derives for TypeScript generation.

### D-004: Tauri Events for Streaming, Not Commands

**Decision:** Use Tauri events (`app.emit()`) for streaming provider events to the frontend, not command responses. The initial `execute_prompt` command starts the execution and returns immediately. Events stream asynchronously.

**Why:** Tauri commands are request/response. A prompt execution can take minutes with many intermediate events. Returning all events as a single command response defeats the purpose of streaming. Instead: command starts execution -> returns a handle/session ID -> events stream via Tauri event system -> final result event signals completion.

### D-005: Static Model Routing via TOML

**Decision:** Implement the `ModelRouter` trait with a static TOML config reader. No dynamic/adaptive routing.

**Why:** The roadmap explicitly defers dynamic routing to Phase 3+. For now, a TOML config with `default`, `architect`, and `fast` model names is sufficient. The `ModelRouter::route()` method maps `TaskType` to the configured model.

### D-006: Process Cleanup on Drop

**Decision:** The `ClaudeCodeProvider` must kill orphaned child processes when the execution is cancelled or the provider is dropped.

**Why:** If a Tauri command is dropped (user navigates away, app closes), the Claude CLI child process would keep running. We use an `AbortOnDrop` guard that kills the child process in its `Drop` implementation. Follows the two-stage kill pattern from the T3Code analysis: attempt graceful shutdown, then force kill after a grace period.

### D-007: No features/ Directory for Provider Yet

**Decision:** The `ClaudeCodeProvider` implementation lives in `features/provider/claude_code.rs` in `claudius-core`. However, `claudius-core` gets `tokio/process` added as a dependency since process spawning is core to the provider's job.

**Why:** The POC proved this code is straightforward and does not need Tauri. It reads stdout, parses JSON, and sends events through a channel. All of that is pure Rust + tokio. Keeping it in `claudius-core` means it's testable without the Tauri runtime (which crashes on `cargo test` on Windows).

### D-008: Config Module Bootstrapping

**Decision:** Create a minimal `core/config/` module with TOML schema types and a loader. This is the first concrete config implementation.

**Why:** Model routing needs config. The standards doc specifies TOML with layered config (compiled defaults -> project -> user -> session). We implement the minimal viable version: compiled defaults + optional `claudius.toml` file.

---

## Architecture

### Runtime Flow

```
User types prompt in Vue frontend
  |
  v
invokeExecutePrompt(prompt, options)    [src/ipc/provider.ts]
  |
  v
execute_prompt(prompt, options)          [src-tauri/src/commands/provider.rs]
  |  Returns immediately with execution_id
  |  Spawns background tokio task
  |
  v
ClaudeCodeProvider::execute()            [claudius-core features/provider/claude_code.rs]
  |
  +-- ModelRouter::route(task_type)      -> model name
  +-- Build CLI args: claude -p "..." --output-format stream-json --verbose --model X
  +-- env_remove("CLAUDECODE")
  +-- tokio::process::Command::spawn()
  |
  +-- Background task reads stdout line-by-line:
  |     for each line:
  |       parse as CliEvent
  |       convert to ProviderEvent
  |       send to mpsc channel
  |       emit Tauri event: claudius:provider:event
  |
  +-- On stream end:
        emit Tauri event: claudius:provider:completed
        clean up child process
```

### Trait Hierarchy

```
core/provider/traits.rs
  Provider (async_trait, Send + Sync)
    execute(prompt, options) -> (ExecutionHandle, mpsc::Receiver<ProviderEvent>)
    resume(session_id, prompt, options) -> (ExecutionHandle, mpsc::Receiver<ProviderEvent>)
    continue_latest(prompt, options) -> (ExecutionHandle, mpsc::Receiver<ProviderEvent>)
    cancel(execution_id) -> Result<()>

core/agent_loop/traits.rs  (UNCHANGED)
  AgentLoop (async_trait, Send + Sync)
    run(), think(), act(), observe(), should_continue()

core/model_router/traits.rs  (UNCHANGED)
  ModelRouter (sync, Send + Sync)
    route(), default_config(), available_models()
```

### Event Type Mapping

CLI JSON events map to `ProviderEvent` variants:

| CLI `type` | CLI subtype/content | `ProviderEvent` variant |
|------------|--------------------|-----------------------|
| `system` | `init` | `SessionStarted { session_id, model, tools, cwd }` |
| `assistant` | `content[].type = "text"` | `TextOutput { text, message_id }` |
| `assistant` | `content[].type = "thinking"` | `ThinkingOutput { thinking, message_id }` |
| `assistant` | `content[].type = "tool_use"` | `ToolUseStarted { tool_name, tool_id, input }` |
| `user` | `content[].type = "tool_result"` | `ToolResult { tool_id, content }` |
| `result` | `success` | `Completed { result, cost_usd, duration_ms, num_turns, session_id, usage }` |
| `result` | `is_error = true` | `Failed { error, session_id }` |
| (parse error) | -- | `StreamError { message }` |

### IPC Surface

**Tauri Commands (src-tauri/src/commands/provider.rs):**

| Command | Args | Returns | Purpose |
|---------|------|---------|---------|
| `execute_prompt` | `prompt: String, options: PromptOptions` | `ExecutionId` | Start execution, returns immediately |
| `resume_session` | `session_id: String, prompt: String, options: PromptOptions` | `ExecutionId` | Resume previous session |
| `continue_session` | `prompt: String, options: PromptOptions` | `ExecutionId` | Continue most recent session (no explicit ID) |
| `cancel_execution` | `execution_id: String` | `()` | Cancel a running execution |
| `get_model_config` | -- | `ModelRoutingConfig` | Get current model configuration |

**Tauri Events (emitted to frontend):**

| Event Name | Payload | When |
|------------|---------|------|
| `claudius:provider:event` | `ProviderEvent` | Each parsed CLI event |
| `claudius:provider:completed` | `{ execution_id, session_id }` | Stream finished successfully |
| `claudius:provider:error` | `{ execution_id, error }` | Stream failed |

**Frontend IPC Wrappers (src/ipc/provider.ts):**

| Function | Purpose |
|----------|---------|
| `invokeExecutePrompt(prompt, options)` | Start execution |
| `invokeResumeSession(sessionId, prompt, options)` | Resume session |
| `invokeContinueSession(prompt, options)` | Continue most recent session |
| `invokeCancelExecution(executionId)` | Cancel execution |
| `invokeGetModelConfig()` | Get model config |
| `onProviderEvent(callback)` | Listen for streaming events |
| `onProviderCompleted(callback)` | Listen for completion |
| `onProviderError(callback)` | Listen for errors |

---

## Error Handling

### ProviderError (core/provider/error.rs)

```
ProviderError
  ClaudeNotFound          -- claude binary not on PATH
  ProcessFailed           -- non-zero exit code + stderr
  Timeout                 -- configurable timeout exceeded
  JsonParse               -- malformed JSON line (logged + skipped)
  Io                      -- IO error from child process
  SessionNotFound         -- resume requested but session doesn't exist
  AlreadyRunning          -- execution already in progress for this ID
  Cancelled               -- execution was cancelled by user
```

Follows the per-module pattern: `ProviderError` with `severity()` method and `pub type Result<T>` alias.

### Error Flow

```
ProviderError (claudius-core)
  -> From<ProviderError> for CommandError (claudius-core/src/commands/ — same crate, orphan rule OK)
     -> IPC boundary
        -> ClaudiusIpcError (frontend)
```

Redaction: `Io` and `JsonParse` variants are redacted to `INTERNAL_ERROR` at the command boundary. `ClaudeNotFound` and `Timeout` are user-facing with actionable messages.

---

## File Inventory

### New Files

| File | Crate | Purpose | US Refs |
|------|-------|---------|---------|
| `crates/claudius-core/src/core/provider/mod.rs` | core | Barrel for provider module | US-001, US-006 |
| `crates/claudius-core/src/core/provider/traits.rs` | core | `Provider` trait definition | US-001, US-006 |
| `crates/claudius-core/src/core/provider/types.rs` | core | `ProviderEvent`, `PromptOptions`, `ExecutionHandle` (note: `ExecutionId` lives in `shared/id.rs`) | US-001, US-002 |
| `crates/claudius-core/src/core/provider/error.rs` | core | `ProviderError` enum | US-004 |
| `crates/claudius-core/src/features/mod.rs` | core | Barrel for features (first feature module) | US-001 |
| `crates/claudius-core/src/features/provider/mod.rs` | core | Barrel for provider feature | US-001 |
| `crates/claudius-core/src/features/provider/claude_code.rs` | core | `ClaudeCodeProvider` struct + impl | US-001, US-003, US-004 |
| `crates/claudius-core/src/features/provider/cli_types.rs` | core | Raw CLI JSON event types (serde) | US-001, US-002 |
| `crates/claudius-core/src/features/provider/stream.rs` | core | Stdout line reader, event parser | US-002 |
| `crates/claudius-core/src/features/provider/process.rs` | core | Child process spawning, AbortOnDrop guard | US-001, US-004 |
| `crates/claudius-core/src/core/config/mod.rs` | core | Barrel for config module | US-005 |
| `crates/claudius-core/src/core/config/schema.rs` | core | `ClaudiusConfig`, `ModelsConfig` structs | US-005 |
| `crates/claudius-core/src/core/config/loader.rs` | core | TOML file loading, layer merging | US-005 |
| `crates/claudius-core/src/core/config/error.rs` | core | `ConfigError` enum | US-005 |
| `crates/claudius-core/src/features/model_router/mod.rs` | core | Barrel for model router feature | US-005 |
| `crates/claudius-core/src/features/model_router/toml_router.rs` | core | `TomlModelRouter` impl of `ModelRouter` | US-005 |
| `src-tauri/src/commands/provider.rs` | tauri | Tauri commands for prompt execution | US-001, US-002, US-003 |
| `src-tauri/src/events/mod.rs` | tauri | Event name constants | US-002 |
| `src/ipc/provider.ts` | frontend | Typed IPC wrappers for provider commands + events | US-002 |
| `src/stores/useProviderStore.ts` | frontend | Pinia store for execution state and events | US-002 |
| `src/components/ProviderEventLog.vue` | frontend | Component to display streaming events | US-002 |

### Modified Files

| File | Change | US Refs |
|------|--------|---------|
| `crates/claudius-core/src/lib.rs` | Add `pub mod features` | US-001 |
| `crates/claudius-core/src/core/mod.rs` | Add `pub mod provider`, `pub mod config`, barrel re-exports | US-001, US-005 |
| `crates/claudius-core/Cargo.toml` | Add `tokio/process`, `toml` dependencies | US-001, US-005 |
| `src-tauri/src/lib.rs` | Register provider commands, manage state | US-001 |
| `src-tauri/src/commands/mod.rs` | Add `pub mod provider` | US-001 |
| `src-tauri/Cargo.toml` | Add `tokio` with `process` feature (if not present) | US-001 |
| `src/ipc/index.ts` | Export provider wrappers | US-002 |
| `src/App.vue` | Add provider demo section (or new view) | US-002 |
| `docs/architecture.md` | Add Provider subsystem to inventory | US-006 |

---

## Dependency Changes

### claudius-core/Cargo.toml additions

| Crate | Version | Features | Justification |
|-------|---------|----------|---------------|
| `tokio` | `1` | `process`, `io-util`, `time`, `sync` | Child process spawning, buffered IO, timeout, channels |
| `toml` | `0.8` | -- | TOML config file parsing |
| `tracing` | `0.1` | -- | Structured logging (already used elsewhere, needed in features) |

### src-tauri/Cargo.toml additions

| Crate | Version | Features | Justification |
|-------|---------|----------|---------------|
| `tokio` | `1` | `process`, `sync` | Background task for event streaming |

---

## Config Schema

Minimal `claudius.toml` for model routing:

```toml
config_version = 1

[models]
default = "claude-sonnet-4-20250514"
architect = "claude-opus-4-20250514"
fast = "claude-haiku-4-20250514"

[provider]
timeout_seconds = 300
```

The config loader follows the layered approach from `docs/standards.md`:
1. Compiled defaults (all fields have sane defaults via `Default` trait)
2. Project config (`./claudius.toml` if present)
3. User config (`~/.config/claudius/config.toml` or `%APPDATA%/claudius/config.toml` if present)
4. Environment variables (`CLAUDIUS_MODELS_DEFAULT`, etc.) -- deferred to later

For this spec, only layers 1 and 2 are implemented. Layer 3 and 4 are straightforward additions later.

---

## Open Questions

### OQ-001: Execution State Management — RESOLVED

**Context:** When a prompt is executing, we need to track the running child process so `cancel_execution` can find it. This implies some form of execution registry in the Tauri app state.

**Impact:** Architecture of the commands/provider.rs layer.

**Resolution:** Use `tokio::sync::Mutex<HashMap<ExecutionId, AbortHandle>>` in Tauri managed state. We'll have at most a handful of concurrent executions — no need for `dashmap`. The registry lives in the Tauri layer (not `claudius-core`) because the commands need it and it couples to Tauri managed state. The `Provider` trait's `cancel()` method takes an `ExecutionId` and the Tauri command layer resolves it to the `AbortHandle`.

### OQ-002: Multiple Concurrent Executions

**Context:** Should Claudius allow multiple Claude Code sessions running simultaneously?

**Impact:** Provider state management, resource consumption.

**Recommendation:** Yes, allow it. Each execution is an independent child process. The future workspace model (Phase 2) will manage multiple sessions. Limit is soft (configurable max concurrent), not hard. Resolve during T-007.
