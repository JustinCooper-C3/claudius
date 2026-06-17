# Persistent Process — Design

> **Spec:** `docs/specs/20260310-persistent-process/`
> **ADR:** `docs/adr/012-persistent-process-architecture.md`
> **Status:** Draft

---

## Architecture References

Same as `requirements.md`.

---

## Technical Approach

The persistent process is implemented entirely within the `ClaudeCodeProvider` and its supporting modules. The `Provider` trait interface does not change — the frontend, Tauri commands, IPC layer, and stores are unaware of whether the provider uses spawn-per-turn or persistent process. This is a pure backend implementation concern.

The implementation adds four new internal modules alongside the existing ones:

1. **`SessionProcess`** — owns the child process, stdin writer, and stdout reader for a persistent session
2. **`StdinWriter`** — serialized message writer for the bidirectional protocol
3. **`ProcessMonitor`** — health checking, crash detection, auto-respawn logic
4. **Extended `CliEvent` parsing** — `control_request` events and `parent_tool_use_id` extraction

---

## Architecture

```
Provider trait (unchanged)
  |
  +-- ClaudeCodeProvider
        |
        +-- OneShot mode (existing): spawn_claude() -> read_events() -> done
        |
        +-- Persistent mode (new):
              |
              +-- SessionProcessRegistry (HashMap<session_id, SessionProcess>)
              |     |
              |     +-- SessionProcess
              |           +-- Child process (stdin + stdout handles)
              |           +-- StdinWriter (mpsc channel -> stdin, serialized writes)
              |           +-- stdout reader task (existing read_events, running continuously)
              |           +-- ProcessMonitor (health check, crash detection)
              |           +-- state: Idle | Processing | WaitingForPermission
              |
              +-- On execute/resume: check registry for existing process
              |     +-- Found + Idle: write prompt to stdin, return event receiver
              |     +-- Found + Processing: return AlreadyRunning error
              |     +-- Not found: spawn new persistent process, register, write prompt
              |
              +-- On cancel: signal the active turn to stop (not the process)
              +-- On session close: close stdin -> graceful shutdown -> force kill
```

---

## Design Decisions

### D-1: SessionProcess as internal state holder

The `ClaudeCodeProvider` is currently stateless. Persistent mode requires state: a registry of live processes indexed by session ID. Rather than making `ClaudeCodeProvider` stateful, we introduce a `SessionProcessRegistry` (wrapped in `Arc<tokio::sync::Mutex<>>`) that the provider holds internally. This keeps the `Provider` trait's `Send + Sync` contract intact and makes the state explicit.

**Alternative considered:** Store process state in Tauri managed state alongside `ExecutionRegistry`. Rejected because process lifecycle is a provider concern, not a command-layer concern. The Tauri layer should only know about execution IDs, not process internals.

### D-2: StdinWriter via mpsc channel

Stdin writes must be serialized — concurrent writes to a pipe produce garbled output. Rather than locking the stdin handle directly (which would require holding a mutex across `.await` points), we use a `tokio::sync::mpsc` channel. A dedicated writer task drains the channel and writes to stdin sequentially. Callers send messages to the channel without blocking.

Message types:
```rust
enum StdinMessage {
    UserPrompt { prompt: String },
    ControlResponse { request_id: String, decision: PermissionDecision },
    Close,
}
```

### D-3: Turn-scoped event channels

Each turn (prompt -> response) gets its own `mpsc::Receiver<ProviderEvent>`. The persistent stdout reader task runs continuously, but it routes events to the active turn's channel. When a turn completes (result event received), the channel is closed. The next `execute()` call creates a new channel for the next turn.

This preserves the existing contract: `execute()` returns `(ExecutionHandle, Receiver<ProviderEvent>)` where the receiver yields events for that turn only.

### D-4: Process state machine

Each `SessionProcess` tracks its state:

```
Spawning -> Idle -> Processing -> Idle -> Processing -> ...
                 -> WaitingForPermission -> Processing
                 -> Crashed -> Respawning -> Idle
```

- `Spawning`: process is starting, waiting for system init event
- `Idle`: process alive, no active turn, ready for next prompt
- `Processing`: a turn is active, events streaming to the current receiver
- `WaitingForPermission`: a `control_request` was received, waiting for user response
- `Crashed`: process died unexpectedly
- `Respawning`: auto-respawn in progress

### D-5: Crash detection and auto-respawn

The stdout reader task detects process death when `lines.next_line()` returns `None` (EOF) unexpectedly (no preceding result event). On crash:

1. Log exit code and last received event
2. Increment crash counter
3. If crashes < 3: respawn with `--resume <session_id>`, transition to `Respawning`
4. If crashes >= 3: emit `ProviderEvent::Failed` with a "persistent process unstable" message, fall back to one-shot for this session
5. Send `ProviderEvent::Reconnecting` to the active turn's channel (if any) so the UI can show a brief indicator

### D-6: Permission interception flow

```
Claude Code stdout: {"type":"control_request","id":"cr-1","tool":"Bash","input":{"command":"rm -rf /"}}
  |
  +-> Stream reader parses as CliEvent::ControlRequest
  +-> Converts to ProviderEvent::PermissionRequest { request_id, tool, input }
  +-> Emitted to active turn's event channel
  +-> Tauri event forwarder sends to frontend
  +-> Frontend renders permission dialog
  +-> User approves/denies
  +-> Frontend calls new Tauri command: respond_to_permission(session_id, request_id, decision)
  +-> Tauri command looks up SessionProcess, sends ControlResponse via StdinWriter
  +-> Claude Code stdin: {"type":"control_response","id":"cr-1","permission":"allow"}
  +-> Claude Code continues execution
```

The `PermissionDecision` enum:
```rust
enum PermissionDecision {
    Allow,
    Deny,
    AllowAlways,  // Remember for this tool type
}
```

### D-7: Subagent event routing

Events with `parent_tool_use_id` present are subagent events. The stream reader extracts this field and includes it in the corresponding `ProviderEvent` variant. No special routing is needed — subagent events flow through the same turn channel as main agent events. The frontend uses `parent_tool_use_id` to decide how to render them.

The `CliAssistantEvent` and `CliUserEvent` structs gain an optional `parent_tool_use_id: Option<String>` field (with `#[serde(default)]` for backward compatibility). This field propagates through to `ProviderEvent` variants.

### D-8: Graceful shutdown (two-stage kill)

Following the T3Code pattern identified in the research:

1. Close stdin (EOF signal) — process should exit gracefully
2. Wait 5 seconds
3. Send SIGTERM (Unix) / TerminateProcess (Windows)
4. Wait 2 seconds
5. Send SIGKILL (Unix) / already terminated (Windows)
6. On Unix: kill the entire process group (`killpg`) to catch orphaned children (Bug #17764)

### D-9: ExecutionMode in PromptOptions

```rust
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub enum ExecutionMode {
    #[default]
    Persistent,
    OneShot,
}
```

Added to `PromptOptions`. The provider checks this field and routes to the appropriate implementation. Interactive sessions default to `Persistent`. The Tauri command layer passes it through without interpretation.

### D-10: Feature flag for persistent mode

A `persistent_process_enabled: bool` field in `ClaudiusConfig` (defaults to `true`). When `false`, all executions use one-shot mode regardless of `PromptOptions.execution_mode`. This allows disabling persistent mode globally if Bug #29642 makes it unusable.

**Note:** ADR-012 Phase 1 says "off by default" but this spec implements Phases 1-3 together. Since all phases ship simultaneously, the flag defaults to `true` (on). The ADR's phased rollout plan was designed for incremental delivery; this spec delivers the complete feature in one pass.

---

## File Inventory

### Rust — Core Types (modify)

| File | Change |
|------|--------|
| `crates/claudius-core/src/core/provider/types.rs` | Add `ExecutionMode` enum, `PermissionDecision` enum. Add `PermissionRequest` and `Reconnecting` variants to `ProviderEvent`. Add `parent_tool_use_id: Option<String>` to `TextOutput`, `ThinkingOutput`, `ToolUseStarted`, `ToolResult`. Add `execution_mode`, `max_budget_usd`, `max_turns` to `PromptOptions`. |
| `crates/claudius-core/src/core/provider/error.rs` | Add `ProcessCrashed`, `StdinWriteFailed`, `RespawnLimitExceeded` variants to `ProviderError`. |

### Rust — Feature Implementation (new)

| File | Purpose |
|------|---------|
| `crates/claudius-core/src/features/provider/session_process.rs` | `SessionProcess` struct: owns child process, stdin writer, state machine, crash counter. `SessionProcessRegistry` type alias. |
| `crates/claudius-core/src/features/provider/stdin_writer.rs` | `StdinWriter` struct: mpsc-based serialized stdin writer. `StdinMessage` enum. Writer task spawning. |
| `crates/claudius-core/src/features/provider/process_monitor.rs` | `ProcessMonitor`: crash detection, auto-respawn logic, heartbeat checks. |
| `crates/claudius-core/src/features/provider/persistent.rs` | `PersistentExecutor`: top-level orchestrator for persistent mode. Manages registry lookups, process spawning, turn routing. |

### Rust — Feature Implementation (modify)

| File | Change |
|------|--------|
| `crates/claudius-core/src/features/provider/claude_code.rs` | Add `SessionProcessRegistry` field. Route `execute`/`resume`/`continue_latest`/`fork` through persistent or one-shot path based on `ExecutionMode`. Add `shutdown_session` method. |
| `crates/claudius-core/src/features/provider/process.rs` | Add `spawn_claude_persistent()` function that uses `--input-format stream-json --output-format stream-json` (no `-p`). Add `PersistentClaudeArgs` struct. Extend `AbortOnDrop` with two-stage shutdown. |
| `crates/claudius-core/src/features/provider/stream.rs` | Extract stdout reader into reusable `EventRouter` that can route events to per-turn channels. Handle `control_request` events. |
| `crates/claudius-core/src/features/provider/cli_types.rs` | Add `CliEvent::ControlRequest` variant. Add `parent_tool_use_id` field to `CliAssistantEvent` and `CliUserEvent`. Add `CliControlRequest` struct. Add `CliControlResponse` struct (for serialization to stdin). |
| `crates/claudius-core/src/features/provider/mod.rs` | Export new modules. |

### Rust — Tauri Commands (modify)

| File | Change |
|------|--------|
| `src-tauri/src/commands/provider.rs` | Add `respond_to_permission` command. Add `shutdown_session` command. Update `ExecutionRegistry` to handle persistent process lifetimes (execution IDs change per turn, process persists). |

### Rust — Config (modify)

| File | Change |
|------|--------|
| `crates/claudius-core/src/core/config/schema.rs` | Add `persistent_process_enabled: bool` to `ClaudiusConfig`. |

---

## Stream Protocol Detail

### Stdin Messages (Claudius -> Claude Code)

**User prompt:**
```json
{"type":"user","message":{"role":"user","content":"Write a hello world program"}}
```

**Control response:**
```json
{"type":"control_response","id":"cr-1","permission":"allow"}
```

### Stdout Events (Claude Code -> Claudius)

All existing event types remain unchanged. New event types:

**Control request:**
```json
{"type":"control_request","id":"cr-1","tool":"Bash","input":{"command":"rm -rf /tmp/test"},"message":"Claude wants to run a bash command"}
```

**Events with subagent context:**
```json
{"type":"assistant","message":{"id":"msg-1","content":[{"type":"text","text":"Found the file"}]},"session_id":"s1","parent_tool_use_id":"tu-42"}
```

The `parent_tool_use_id` field appears on any event that originated from a subagent. Its absence means the event is from the main agent.

---

## Error Handling

| Scenario | Error | Behavior |
|----------|-------|----------|
| Process crash (unexpected EOF) | `ProcessCrashed` | Auto-respawn up to 3 times, then `RespawnLimitExceeded` |
| Stdin write fails (broken pipe) | `StdinWriteFailed` | Mark process as crashed, trigger respawn |
| Process doesn't exit on shutdown | N/A | Two-stage kill (SIGTERM -> SIGKILL) |
| Unknown event type in stdout | N/A | `serde(other)` catch-all, log warning, skip |
| Permission response for unknown request | N/A | Log warning, ignore (process may have already timed out) |
| Spawn-per-turn fallback triggered | N/A | Log warning, emit `ProviderEvent::StreamError` with message |
| `control_request` with unknown tool | N/A | Forward to UI as-is — let user decide |
| Concurrent execute() on same session | `AlreadyRunning` | Return error with existing execution ID |
| ResultMessage missing (Bug #30333) | N/A | 30-second idle timeout triggers synthetic completion |

---

## Migration Plan

The migration is invisible to consumers of the `Provider` trait:

1. **Phase 1 (this spec):** Add persistent process mode to `ClaudeCodeProvider`, feature-flagged on by default
2. **Phase 2 (this spec):** Add permission interception — `control_request`/`control_response` protocol
3. **Phase 3 (this spec):** Add subagent event parsing — `parent_tool_use_id` extraction
4. **Phase 4 (future):** Deprecate spawn-per-turn for interactive sessions. Retain for one-shot/automation.

Within this spec, all four phases are implemented but the rollout is controlled by the feature flag. The flag defaults to `true`, making persistent mode active for new sessions. Setting it to `false` reverts all sessions to one-shot mode.

---

## Risk Assessment

| Risk | Probability | Impact | Mitigation |
|------|-------------|--------|------------|
| Bug #29642 (SIGTERM) kills persistent processes frequently | High | High | Heartbeat + auto-respawn + fallback to one-shot after 3 crashes |
| Bidirectional stream-json protocol changes in new CLI versions | Medium | Medium | `serde(default)` + `serde(other)` for forward compat; protocol isolated behind abstraction |
| Stdin writer deadlocks or loses messages | Low | High | mpsc channel with bounded buffer; broken pipe detection; extensive unit tests |
| Process state machine gets into invalid state | Low | Medium | Exhaustive match on state transitions; tracing on every transition; panic-on-invalid in debug builds |
| Orphaned processes on app crash | Medium | Medium | Two-stage kill in `AbortOnDrop::drop()`; OS process group kill on Unix |
| Permission dialog blocks indefinitely | Low | Low | No timeout on permission — user controls pacing. Process blocks naturally. |

---

## Testing Strategy

| Layer | Tests |
|-------|-------|
| Unit: `StdinWriter` | Serializes messages correctly, handles broken pipe, respects ordering |
| Unit: `SessionProcess` | State machine transitions, crash counter, shutdown sequence |
| Unit: `ProcessMonitor` | Crash detection triggers respawn, respawn limit enforcement |
| Unit: `PersistentExecutor` | Registry lookup, process reuse across turns, fallback to one-shot |
| Unit: `CliEvent` extensions | `ControlRequest` deserialization, `parent_tool_use_id` extraction |
| Unit: `ProviderEvent` extensions | New variants serialize/deserialize, backward compatibility |
| Unit: `ClaudeArgs` extensions | Persistent mode args built correctly (no `-p`, bidirectional flags) |
| Integration: `ClaudeCodeProvider` | Persistent execute -> resume reuses process (requires Claude CLI) |
| Integration: Permission flow | control_request -> PermissionRequest event -> control_response -> continue |
