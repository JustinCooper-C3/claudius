# Persistent Process — Requirements

> **Spec:** `docs/specs/20260310-persistent-process/`
> **ADR:** `docs/adr/012-persistent-process-architecture.md`
> **Research:** `docs/research/20260310-persistent-process-architecture/synthesis.md`
> **Estimate:** ~47 SP
> **Status:** Draft

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| ADR-012 | `docs/adr/012-persistent-process-architecture.md` | Decision: persistent process per session, phased rollout |
| Persistent Process Research | `docs/research/20260310-persistent-process-architecture/synthesis.md` | Bidirectional stream-json protocol, subagent architecture, known bugs |
| ADR-008 | `docs/adr/008-llm-execution-architecture.md` | Spawn-per-turn baseline, CLI headless mode |
| ADR-010 | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for Claude data |
| Coding Standards | `docs/standards.md` | Module boundaries, error handling, naming |
| Provider Trait | `crates/claudius-core/src/core/provider/traits.rs` | Current Provider interface (must not change) |
| Provider Types | `crates/claudius-core/src/core/provider/types.rs` | ProviderEvent enum, PromptOptions, ExecutionHandle |
| Provider Errors | `crates/claudius-core/src/core/provider/error.rs` | ProviderError enum |
| ClaudeCodeProvider | `crates/claudius-core/src/features/provider/claude_code.rs` | Current spawn-per-turn implementation |
| Process Spawning | `crates/claudius-core/src/features/provider/process.rs` | ClaudeArgs, spawn_claude, AbortOnDrop |
| Stream Reader | `crates/claudius-core/src/features/provider/stream.rs` | read_events, StreamResult |
| CLI Types | `crates/claudius-core/src/features/provider/cli_types.rs` | CliEvent deserialization |
| Tauri Commands | `src-tauri/src/commands/provider.rs` | ExecutionRegistry, event forwarding |

---

## Overview

Claudius currently spawns a fresh Claude Code CLI process per interaction turn. This wastes ~50K tokens on config loading each time, prevents subagent visibility, has no programmatic permission handling (interactive TTY prompts hang in headless mode), and kills background agents between turns.

Claude Code supports bidirectional stream-json mode (`--input-format stream-json --output-format stream-json`) that keeps a single process alive across multiple turns, communicating via stdin/stdout JSON pipes. This mode also introduces a `control_request`/`control_response` protocol for programmatic permission interception.

This spec implements persistent process mode across four phases, as defined in ADR-012.

---

## User Stories

### US-1: Persistent Process Lifecycle

**As** a user interacting with Claude in a session,
**I want** a single Claude Code process to stay alive across all my turns,
**so that** I don't waste tokens reloading config on every message and my conversation stays fast.

**Acceptance Criteria:**
- On the first prompt in a session, Claudius spawns a Claude Code process in bidirectional stream-json mode
- Subsequent prompts in the same session are written to the existing process's stdin (no respawn)
- The process stays alive until the session is closed, the user navigates away, or the process crashes
- Config (~50K tokens) loads once on first turn; subsequent turns have zero config overhead
- The `Provider` trait interface does not change — persistent vs one-shot is an implementation detail of `ClaudeCodeProvider`
- PromptOptions gains `max_budget_usd` and `max_turns` fields for budget/turn limits on background tasks

### US-2: Process Health and Crash Recovery

**As** a user in a long-running session,
**I want** Claudius to detect when my Claude process dies and automatically restart it,
**so that** I don't lose my session or have to manually recover.

**Acceptance Criteria:**
- Claudius detects process death via stdout EOF or unexpected exit code
- On crash, Claudius logs the exit code and last received event
- Claudius automatically respawns with `--resume <session_id>` to continue the session
- Maximum 3 auto-respawn attempts per session before surfacing an error to the user
- Known Bug #29642 (SIGTERM after 3-10 min): heartbeat monitoring detects the kill and triggers respawn
- The UI shows a brief "reconnecting..." indicator during respawn, not a hard error

### US-3: Graceful Shutdown

**As** a user closing a session or navigating away,
**I want** the Claude process to shut down cleanly,
**so that** no orphaned processes consume resources.

**Acceptance Criteria:**
- Closing stdin signals EOF to the process, triggering graceful shutdown
- Claudius waits up to 5 seconds for the process to exit after stdin close
- If the process doesn't exit within 5 seconds, Claudius sends SIGTERM (Unix) / TerminateProcess (Windows)
- If the process doesn't exit within 2 seconds after SIGTERM, Claudius sends SIGKILL
- Known Bug #17764 (orphaned bash processes): Claudius monitors the process tree and kills orphaned children
- All process cleanup happens on session close, app shutdown, and navigation away

### US-4: Permission Interception

**As** a user,
**I want** Claudius to show me a native permission dialog when Claude needs approval,
**so that** I can review and approve/deny tool operations without `--dangerously-skip-permissions`.

**Acceptance Criteria:**
- `control_request` events on stdout are parsed and forwarded to the UI as `ProviderEvent::PermissionRequest`
- The UI renders a permission dialog showing: tool name, input parameters, and the permission question
- User can approve (with optional "always allow" for this tool) or deny
- User decision is written back to the process's stdin as a `control_response` JSON message
- The process blocks until a response is received (no timeout on the Claudius side)
- Permission responses are logged for audit/debugging
- Permission handling replaces the current approach where no permission flag is passed (causing interactive prompts that hang in headless mode)

### US-5: Subagent Event Visibility

**As** a user watching Claude work,
**I want** to see what subagents (Explore, Plan, General-purpose) are doing,
**so that** I understand what's happening behind the scenes.

**Acceptance Criteria:**
- Events with `parent_tool_use_id` present are identified as subagent events
- `ProviderEvent` variants gain an optional `parent_tool_use_id` field
- The frontend can use `parent_tool_use_id` to render subagent activity in a nested/collapsible UI
- Background subagent events (`run_in_background: true`) are surfaced alongside the main agent's work
- Known Bug #28570 (background subagents continue after stop): events from stopped subagents are filtered or marked as stale
- Subagent nesting is single-level only (subagents cannot spawn other subagents per Claude Code constraints)

### US-6: Bidirectional Stream Protocol

**As** the system,
**I want** a robust stdin/stdout JSON protocol handler,
**so that** I can reliably send prompts and receive events over a single persistent pipe.

**Acceptance Criteria:**
- User prompts are serialized as JSON and written to the process's stdin (one JSON object per line, newline-terminated)
- The input message format follows Claude Code's `--input-format stream-json` specification
- Stdout is read line-by-line and parsed as JSON events (same as current `--output-format stream-json`)
- The reader handles interleaved events from the main agent and subagents
- Stdin writes are serialized (no concurrent writes from multiple tasks)
- The protocol handler detects turn completion (result event received) and signals readiness for the next prompt
- `serde(default)` on all event fields for forward compatibility with new CLI versions

### US-7: Fallback to Spawn-Per-Turn

**As** a system administrator or automation user,
**I want** spawn-per-turn mode retained for one-shot scripts and ephemeral tasks,
**so that** I can use Claudius for quick, isolated operations without the overhead of a persistent process.

**Acceptance Criteria:**
- `PromptOptions` gains an `execution_mode` field: `Persistent` (default for interactive sessions) or `OneShot` (current behavior)
- OneShot mode uses the existing spawn-per-turn implementation unchanged
- OneShot mode applies the 4-layer isolation strategy (`--setting-sources 'project,local'`) to reduce per-turn overhead to ~5K tokens
- When persistent mode fails (3 consecutive crashes), Claudius falls back to OneShot for that session with a user-visible warning
- A global feature flag allows disabling persistent mode entirely (for debugging or if Bug #29642 makes it unusable)

### US-8: Stdin Writer

**As** the system,
**I want** a dedicated stdin writer component that manages the write side of the bidirectional pipe,
**so that** user prompts, control responses, and other messages are written reliably and sequentially.

**Acceptance Criteria:**
- `StdinWriter` wraps the child process's stdin handle
- All messages are newline-terminated JSON
- Writes are serialized via a `tokio::sync::mpsc` channel (no concurrent writes to stdin)
- The writer supports three message types: user prompt, control response, and close (EOF)
- Closing the writer drops the stdin handle, signaling EOF to the process
- Write errors (broken pipe) are reported via the event channel as `ProviderEvent::Failed`
- The writer is `Send + Sync` for use across tokio tasks

---

## Scope

### In Scope

- Persistent process spawning and lifecycle management (spawn, keepalive, shutdown, crash recovery)
- Bidirectional stream-json protocol (stdin writer, stdout reader)
- Permission interception (`control_request` -> UI -> `control_response`)
- Subagent event parsing (`parent_tool_use_id` extraction and forwarding)
- `ProviderEvent` extensions for permission requests and subagent context
- Process health monitoring (heartbeat, crash detection, auto-respawn)
- Graceful shutdown with two-stage kill (SIGTERM -> SIGKILL)
- Fallback to spawn-per-turn on persistent failure
- Feature flag for disabling persistent mode
- `PromptOptions` extensions (execution mode, budget, turn limits)
- Known bug mitigations (#29642, #30333, #17764, #28570)

### Out of Scope

- Custom subagent definitions (`--agents` flag) — future enhancement
- Git worktree isolation for parallel sessions (`-w` flag) — future enhancement
- `--permission-prompt-tool` MCP alternative — deferred per ADR-012
- Frontend permission dialog UI design/component — this spec covers the data flow only; UI design is a separate spec
- Frontend subagent activity rendering — this spec covers the event types only; UI is a separate spec
- Multiple concurrent persistent processes per project — one at a time per session

---

## Dependencies

| Dependency | Type | Impact |
|-----------|------|--------|
| Claude Code CLI with `--input-format stream-json` | External | Required — must be installed and support bidirectional mode |
| Current `ClaudeCodeProvider` implementation | Internal | Modified — gains persistent process mode alongside existing one-shot |
| `ProviderEvent` enum | Internal | Extended — new variants for permission requests and subagent context |
| `PromptOptions` struct | Internal | Extended — new fields for execution mode, budget, turn limits |
| `ClaudeArgs` / `spawn_claude` | Internal | Extended — new argument builder for persistent mode |
| ExecutionRegistry (Tauri commands) | Internal | Modified — persistent processes have longer lifetimes than one-shot |
| SessionExecutionMap (Tauri commands) | Internal | Modified — maps persist across turns, not just single executions |

---

## Non-Functional Requirements

- **Performance:** First turn latency same as current (process spawn + config load). Second turn onward: < 100ms overhead (stdin write + event parsing, no process spawn or config load).
- **Reliability:** Auto-respawn on crash with max 3 retries. Graceful degradation to one-shot mode.
- **Process cleanup:** No orphaned processes on session close, navigation, or app shutdown. Two-stage kill ensures process termination.
- **Memory:** One persistent process per active session. Idle sessions do not hold processes.
- **Observability:** All process lifecycle events (spawn, crash, respawn, shutdown) logged via `tracing`. Crash details include exit code, signal, and last event received.
- **Security:** All permissions flow through user approval via `control_request`/`control_response` protocol. No permission bypass flags needed.
- **Compatibility:** `Provider` trait interface unchanged. Frontend code unaware of persistent vs one-shot. All existing tests continue to pass.

---

## Known Bugs to Mitigate

| Bug | ID | Impact | Mitigation Strategy |
|-----|------|--------|-------------------|
| ResultMessage not emitted | #30333 | Turn completion detection fails after long sessions with many background subagents | Timeout-based completion fallback: if no result event within 30s of last activity, assume turn complete |
| SIGTERM after 3-10 min | #29642 | Process killed unexpectedly during long operations | Heartbeat monitoring + auto-respawn with `--resume`. If >3 crashes in a session, fall back to one-shot |
| Orphaned bash processes | #17764 | Resource leaks from background agent child processes | Process tree monitoring on shutdown; kill entire process group, not just the parent |
| Background subagents continue after stop | #28570 | Orphaned work continues consuming tokens | Track active subagent tool_use_ids; filter events from stopped subagents; force-kill on cancel |
| Background subagents can't access MCP tools | #13254 | Limits background agent capabilities | Informational — no mitigation needed, just don't depend on MCP in background agents |
