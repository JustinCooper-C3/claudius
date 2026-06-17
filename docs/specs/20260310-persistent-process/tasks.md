# Persistent Process — Tasks

> **Spec:** `docs/specs/20260310-persistent-process/`
> **ADR:** `docs/adr/012-persistent-process-architecture.md`
> **Status:** 16/16 complete

---

## Task Summary

| ID | Title | SP | Deps | Status |
|----|-------|----|------|--------|
| T-01 | Extend ProviderEvent with permission and subagent fields | 2 | — | [x] |
| T-02 | Extend PromptOptions with execution mode, budget, and turn limits | 1 | — | [x] |
| T-03 | Add new ProviderError variants for persistent process failures | 1 | — | [x] |
| T-04 | Add persistent process config flag to ClaudiusConfig | 1 | — | [x] |
| T-05 | Extend CLI types for control_request and parent_tool_use_id | 3 | T-01 | [x] |
| T-06 | Add PersistentClaudeArgs and spawn_claude_persistent | 3 | — | [x] |
| T-07 | Implement StdinWriter with mpsc-based serialized writes | 3 | — | [x] |
| T-08 | Implement SessionProcess state machine | 5 | T-06, T-07, T-13 | [x] |
| T-09 | Implement EventRouter for per-turn event channel routing | 5 | T-05, T-08 | [x] |
| T-10 | Implement ProcessMonitor with crash detection and auto-respawn | 5 | T-08 | [x] |
| T-11 | Implement PersistentExecutor orchestrator | 5 | T-08, T-09, T-10 | [x] |
| T-12 | Integrate persistent mode into ClaudeCodeProvider | 5 | T-02, T-04, T-11 | [x] |
| T-13 | Extend AbortOnDrop with two-stage shutdown | 2 | — | [x] |
| T-14 | Add respond_to_permission Tauri command | 3 | T-01, T-12 | [x] |
| T-15 | Add shutdown_session Tauri command | 2 | T-12 | [x] |
| T-16 | Update module exports and barrel files | 1 | T-05, T-06, T-07, T-08, T-09, T-10, T-11 | [x] |

**Total: 47 SP**

---

## Tasks

### T-01: Extend ProviderEvent with permission and subagent fields [2 SP]

**Files:**
- `crates/claudius-core/src/core/provider/types.rs`

**Details:**
- Add `PermissionRequest` variant to `ProviderEvent`:
  ```
  PermissionRequest { request_id: String, tool: String, input: serde_json::Value, message: Option<String> }
  ```
- Add `Reconnecting` variant to `ProviderEvent`:
  ```
  Reconnecting { session_id: String, attempt: u32, reason: String }
  ```
- Add `PermissionDecision` enum: `Allow`, `Deny`, `AllowAlways` (derives: `Debug, Clone, Serialize, Deserialize, Type`)
- Add `parent_tool_use_id: Option<String>` field to `TextOutput`, `ThinkingOutput`, `ToolUseStarted`, `ToolResult` variants
- All new fields use `#[serde(default)]` for backward compatibility

**Tests:**
- `PermissionRequest` serializes/deserializes roundtrip
- `Reconnecting` serializes/deserializes roundtrip
- `PermissionDecision` serializes all three variants correctly
- Existing event variants still deserialize without `parent_tool_use_id` (defaults to `None`)
- `TextOutput` with `parent_tool_use_id` set serializes/deserializes correctly

---

### T-02: Extend PromptOptions with execution mode, budget, and turn limits [1 SP]

**Files:**
- `crates/claudius-core/src/core/provider/types.rs`

**Details:**
- Add `ExecutionMode` enum to `types.rs`: `Persistent` (default), `OneShot`
- Add to `PromptOptions`:
  - `execution_mode: Option<ExecutionMode>` (None = use provider default)
  - `max_budget_usd: Option<f64>` (passed to CLI as `--max-budget-usd`)
  - `max_turns: Option<u32>` (passed to CLI as `--max-turns`)
- `ExecutionMode` derives: `Debug, Clone, Default, Serialize, Deserialize, Type`
- `Persistent` is the `#[default]` variant

**Tests:**
- `PromptOptions::default()` has `execution_mode: None`, `max_budget_usd: None`, `max_turns: None`
- `ExecutionMode` default is `Persistent`
- `PromptOptions` with all new fields serializes/deserializes roundtrip
- Existing `PromptOptions` JSON without new fields deserializes correctly (serde default)

---

### T-03: Add new ProviderError variants for persistent process failures [1 SP]

**Files:**
- `crates/claudius-core/src/core/provider/error.rs`

**Details:**
- Add `ProcessCrashed` variant: `{ session_id: String, exit_code: Option<i32>, message: String }`
- Add `StdinWriteFailed` variant: `{ session_id: String, message: String }`
- Add `RespawnLimitExceeded` variant: `{ session_id: String, attempts: u32 }`
- Classify severities: `ProcessCrashed` = Transient, `StdinWriteFailed` = Transient, `RespawnLimitExceeded` = Fatal
- Update `is_terminal()` and `is_retryable()` (already derived from `severity()`)

**Tests:**
- `ProcessCrashed` is transient and retryable
- `StdinWriteFailed` is transient and retryable
- `RespawnLimitExceeded` is fatal and terminal
- Display messages include session_id and relevant details

---

### T-04: Add persistent process config flag to ClaudiusConfig [1 SP]

**Files:**
- `crates/claudius-core/src/core/config/schema.rs`

**Details:**
- Add `persistent_process_enabled: bool` field to `ClaudiusConfig` (or appropriate sub-config)
- Default to `true` via `#[serde(default = "default_true")]`
- Add `default_true()` helper if not already present

**Tests:**
- Default config has `persistent_process_enabled = true`
- Config with `persistent_process_enabled = false` deserializes correctly
- Config without the field deserializes with default `true`

---

### T-05: Extend CLI types for control_request and parent_tool_use_id [3 SP]

**Depends on:** T-01

**Files:**
- `crates/claudius-core/src/features/provider/cli_types.rs`

**Details:**
- Add `ControlRequest(CliControlRequest)` variant to `CliEvent`
- Add `CliControlRequest` struct:
  ```
  id: String
  tool: Option<String>
  input: Option<serde_json::Value>
  message: Option<String>
  // serde(default) on all optional fields
  ```
- Add `CliControlResponse` struct (for serialization to stdin):
  ```
  type: "control_response" (serde rename)
  id: String
  permission: String  // "allow", "deny", "allowAlways"
  ```
- Add `parent_tool_use_id: Option<String>` with `#[serde(default)]` to `CliAssistantEvent`
- Add `parent_tool_use_id: Option<String>` with `#[serde(default)]` to `CliUserEvent`
- Update `From<CliEvent> for Vec<ProviderEvent>` to:
  - Convert `ControlRequest` -> `ProviderEvent::PermissionRequest`
  - Propagate `parent_tool_use_id` from `CliAssistantEvent`/`CliUserEvent` into `ProviderEvent` variants

**Tests:**
- `CliControlRequest` deserializes from sample JSON
- `CliControlResponse` serializes to expected JSON format
- `CliAssistantEvent` with `parent_tool_use_id` deserializes correctly
- `CliAssistantEvent` without `parent_tool_use_id` deserializes with `None` (backward compat)
- Conversion from `CliEvent::ControlRequest` produces `ProviderEvent::PermissionRequest`
- Conversion from assistant event with `parent_tool_use_id` propagates to `ProviderEvent::TextOutput`
- Existing event JSON without `parent_tool_use_id` still parses (no regression)

---

### T-06: Add PersistentClaudeArgs and spawn_claude_persistent [3 SP]

**Files:**
- `crates/claudius-core/src/features/provider/process.rs`

**Details:**
- Add `PersistentClaudeArgs` struct:
  ```
  session_id: Option<String>    // --resume <id> if present
  model: Option<String>
  working_directory: Option<PathBuf>
  config_dir: Option<PathBuf>
  max_budget_usd: Option<f64>   // --max-budget-usd
  max_turns: Option<u32>        // --max-turns
  ```
- Add `PersistentClaudeArgs::to_args()` that builds:
  ```
  --input-format stream-json --output-format stream-json --verbose
  [--resume <id>] [--model <m>] [--max-budget-usd <n>] [--max-turns <n>]
  ```
  - Note: NO `-p` flag — prompts go through stdin in persistent mode
- Add `spawn_claude_persistent(args: &PersistentClaudeArgs) -> Result<Child, ProviderError>`:
  - Same as `spawn_claude` but uses `PersistentClaudeArgs`
  - Pipes stdin (Stdio::piped) in addition to stdout and stderr
  - Removes `CLAUDECODE` env var (same as existing)

**Tests:**
- `PersistentClaudeArgs::to_args()` with minimal args produces correct CLI vector
- `PersistentClaudeArgs::to_args()` with all fields produces correct CLI vector
- No `-p` flag in persistent args
- `--input-format stream-json` is present
- `--max-budget-usd` and `--max-turns` appear when set
- `spawn_claude_persistent` with missing binary returns `ClaudeNotFound`

---

### T-07: Implement StdinWriter with mpsc-based serialized writes [3 SP]

**Files:**
- `crates/claudius-core/src/features/provider/stdin_writer.rs` (new)

**Details:**
- `StdinMessage` enum:
  ```
  UserPrompt { prompt: String }
  ControlResponse { request_id: String, decision: PermissionDecision }
  Close
  ```
- `StdinWriter` struct:
  - Holds `mpsc::Sender<StdinMessage>`
  - `send_prompt(&self, prompt: &str) -> Result<()>`
  - `send_control_response(&self, request_id: &str, decision: PermissionDecision) -> Result<()>`
  - `close(&self) -> Result<()>`
- Internal writer task (spawned on construction):
  - Reads from mpsc receiver
  - Serializes each message to JSON + newline
  - Writes to `ChildStdin`
  - On `Close` message: drops stdin handle (EOF signal)
  - On write error: logs warning, returns (process likely dead)
- `StdinWriter::new(stdin: ChildStdin) -> Self` — spawns the writer task
- `StdinWriter` is `Clone` (holds `Sender` which is `Clone`)
- Channel buffer size: 16 (small — prompts are infrequent)

**Serialization formats:**
- `UserPrompt` -> `{"type":"user","message":{"role":"user","content":"<prompt>"}}`
- `ControlResponse` -> `{"type":"control_response","id":"<request_id>","permission":"<allow|deny|allowAlways>"}`
- `Close` -> drops the stdin handle (EOF), no message sent

**Tests:**
- Serialize `UserPrompt` to expected JSON format (nested `type: "user"` wrapper with `message.role` and `message.content`)
- Serialize `ControlResponse` to expected JSON format
- `Close` drops the writer task
- Sending after close returns error
- Messages arrive in order (send 3, verify order on the read side)
- Write error on broken pipe does not panic

---

### T-08: Implement SessionProcess state machine [5 SP]

**Depends on:** T-06, T-07, T-13

**Files:**
- `crates/claudius-core/src/features/provider/session_process.rs` (new)

**Details:**
- `ProcessState` enum: `Spawning`, `Idle`, `Processing`, `WaitingForPermission`, `Crashed`, `Respawning`
- `SessionProcess` struct:
  ```
  session_id: String
  child: Child (via AbortOnDrop)
  stdin_writer: StdinWriter
  state: ProcessState
  crash_count: u32
  last_event_time: Instant
  turn_tx: Option<mpsc::Sender<ProviderEvent>>  // active turn's event sender
  ```
- Methods:
  - `spawn(args: PersistentClaudeArgs) -> Result<Self>` — spawn process, wait for system event
  - `send_prompt(prompt: &str) -> Result<mpsc::Receiver<ProviderEvent>>` — create turn channel, write prompt, transition to Processing
  - `send_control_response(request_id: &str, decision: PermissionDecision) -> Result<()>` — write response, transition back to Processing
  - `shutdown(self)` — close stdin, wait, force kill
  - `is_idle(&self) -> bool`
  - `is_alive(&self) -> bool`
  - `mark_crashed(&mut self, exit_code: Option<i32>)`
  - `mark_turn_complete(&mut self)` — transition to Idle, close turn channel
- `SessionProcessRegistry` type alias: `Arc<tokio::sync::Mutex<HashMap<String, SessionProcess>>>`
- All state transitions logged via `tracing`

**Tests:**
- `spawn` creates process in `Spawning` state (mock process)
- State transitions: `Idle -> Processing -> Idle`
- State transitions: `Processing -> WaitingForPermission -> Processing`
- `send_prompt` on non-Idle state returns `AlreadyRunning`
- `mark_crashed` increments crash counter
- `shutdown` drops stdin and kills process
- `SessionProcess` is `Send` (required for Mutex)

---

### T-09: Implement EventRouter for per-turn event channel routing [5 SP]

**Depends on:** T-05, T-08

**Files:**
- `crates/claudius-core/src/features/provider/stream.rs` (modify — extract and extend)

**Details:**
- Refactor `read_events` into two parts:
  1. `read_events` (existing) — one-shot mode, reads until EOF, unchanged
  2. `EventRouter` (new) — persistent mode, reads continuously, routes events to active turn channels
- `EventRouter` struct:
  - Holds a reference to the `SessionProcess` (via shared state or callback)
  - Reads stdout line-by-line continuously
  - On each event:
    - Parse JSON
    - If `CliEvent::ControlRequest`: convert to `ProviderEvent::PermissionRequest`, send to turn channel, update process state to `WaitingForPermission`
    - If `CliEvent::Result`: send to turn channel, call `mark_turn_complete()` on SessionProcess
    - Otherwise: send to turn channel with `parent_tool_use_id` propagated
  - On EOF: mark process as crashed (unexpected), trigger respawn logic
  - On channel closed (turn receiver dropped by consumer): continue reading, discard events until next turn starts
  - Bug #30333 mitigation: if 30 seconds pass with no events during a Processing state, emit synthetic `Completed` event
- `EventRouter::spawn(stdout: ChildStdout, session: Arc<Mutex<SessionProcess>>) -> JoinHandle<()>`

**Design note:** `EventRouter` references `SessionProcess` (to call `mark_turn_complete()`) and `SessionProcess` references `EventRouter` (to spawn it). Break the cycle by having `SessionProcess::spawn()` return the stdout handle without starting the router, then let the caller (e.g., `PersistentExecutor`) spawn the `EventRouter` separately with both the stdout and the `Arc<Mutex<SessionProcess>>`.

**Tests:**
- Router forwards events to active turn channel
- Router handles turn completion (result event closes turn channel)
- Router handles `control_request` by forwarding `PermissionRequest`
- Router survives dropped turn receiver (doesn't crash)
- Router detects EOF and marks process as crashed
- Router handles malformed JSON (logs warning, continues)
- Timeout detection: synthetic completion after 30s idle

---

### T-10: Implement ProcessMonitor with crash detection and auto-respawn [5 SP]

**Depends on:** T-08

**Files:**
- `crates/claudius-core/src/features/provider/process_monitor.rs` (new)

**Details:**
- `ProcessMonitor` struct:
  - Watches a `SessionProcess` for crashes
  - On crash detection (process state transitions to `Crashed`):
    1. Check crash count against limit (3)
    2. If under limit: respawn with `spawn_claude_persistent` using `--resume <session_id>`
    3. Update `SessionProcess` with new child process, stdin writer
    4. Transition state to `Idle`
    5. Restart `EventRouter` with new stdout
    6. If active turn was in progress: emit `ProviderEvent::Reconnecting` to turn channel
    7. If over limit: emit `ProviderEvent::Failed` with "respawn limit exceeded" message
  - Heartbeat check: periodically verify process is still alive via `child.try_wait()`
  - Heartbeat interval: 30 seconds
- `ProcessMonitor::spawn(session: Arc<Mutex<SessionProcess>>, args: PersistentClaudeArgs) -> JoinHandle<()>`
- The monitor runs as a background tokio task for the lifetime of the session

**Tests:**
- Monitor detects crash and triggers respawn
- Monitor respects crash limit (3 attempts)
- Monitor emits `Reconnecting` event on respawn
- Monitor emits `Failed` when limit exceeded
- Heartbeat detects dead process
- Monitor stops when session is shut down (channel closed)

---

### T-11: Implement PersistentExecutor orchestrator [5 SP]

**Depends on:** T-08, T-09, T-10

**Files:**
- `crates/claudius-core/src/features/provider/persistent.rs` (new)

**Details:**
- `PersistentExecutor` struct:
  - Holds `SessionProcessRegistry` (shared across all calls)
  - `execute(&self, prompt: &str, options: PromptOptions) -> Result<(ExecutionHandle, Receiver<ProviderEvent>)>`
    1. Determine session_id from options or generate new
    2. Check registry for existing `SessionProcess`
    3. If found and idle: write prompt to stdin, return turn channel
    4. If found and processing: return `AlreadyRunning`
    5. If not found: spawn new process, register, write prompt, return turn channel
  - `resume(&self, session_id: &str, prompt: &str, options: PromptOptions) -> Result<...>`
    1. Same as execute but uses `--resume <session_id>` on spawn
    2. Reuses existing process if session_id matches
  - `respond_to_permission(&self, session_id: &str, request_id: &str, decision: PermissionDecision) -> Result<()>`
    1. Look up session in registry
    2. Send control response via StdinWriter
  - `shutdown(&self, session_id: &str) -> Result<()>`
    1. Remove from registry
    2. Call `SessionProcess::shutdown()`
  - `shutdown_all(&self)` — shutdown all persistent processes (app exit)
- New `ExecutionHandle` includes session_id immediately for persistent mode (known at spawn time from `--resume`)

**Tests:**
- First execute spawns new process
- Second execute on same session reuses process
- Execute on busy session returns `AlreadyRunning`
- Resume with session_id reuses or spawns
- `respond_to_permission` sends control response
- `shutdown` kills process and removes from registry
- `shutdown_all` cleans up everything

---

### T-12: Integrate persistent mode into ClaudeCodeProvider [5 SP]

**Depends on:** T-02, T-04, T-11

**Files:**
- `crates/claudius-core/src/features/provider/claude_code.rs`

**Details:**
- Add `SessionProcessRegistry` field to `ClaudeCodeProvider` (wrapped in `Arc`)
- Add `PersistentExecutor` field (or construct on demand from the registry)
- Modify `ClaudeCodeProvider::new()` to accept config (for `persistent_process_enabled`)
- In each `Provider` trait method (`execute`, `resume`, `continue_latest`, `fork`, `cancel`):
  - Check `persistent_process_enabled` config and `options.execution_mode`
  - If persistent: delegate to `PersistentExecutor`
  - If one-shot: use existing `start_execution` path (unchanged)
- `cancel` in persistent mode: signal the active turn to stop but keep the process alive
- `fork` in persistent mode: always spawns a new process (forked sessions get their own process)
- `ClaudeCodeProvider` drops `#[derive(Clone)]` (holds `Arc<Mutex>` state). Not a breaking change: consumers already use `Arc<dyn Provider>`. Register `Arc<ClaudeCodeProvider>` in app.rs for direct access by permission/shutdown commands.
- Add `shutdown_session(&self, session_id: &str)` method (not part of `Provider` trait — called directly)
- Add `shutdown_all(&self)` for app exit cleanup

**Tests:**
- With `persistent_process_enabled = false`: all calls use one-shot path (existing behavior)
- With persistent enabled and `OneShot` execution mode: uses one-shot path
- With persistent enabled and `Persistent` execution mode: uses persistent path
- Cancel in persistent mode does not kill the process
- Fork always spawns new process
- `ClaudeCodeProvider` is `Send + Sync`

---

### T-13: Extend AbortOnDrop with two-stage shutdown [2 SP]

**Files:**
- `crates/claudius-core/src/features/provider/process.rs`

**Details:**
- Add `AbortOnDrop::graceful_shutdown(self, timeout: Duration) -> Result<ExitStatus>`:
  1. Close stdin (if still held — take it out)
  2. Wait `timeout` for process exit (`child.wait()` with `tokio::time::timeout`)
  3. If still running: send SIGTERM (Unix) or skip (Windows — TerminateProcess is already harsh)
  4. Wait 2 more seconds
  5. If still running: `start_kill()` (SIGKILL on Unix, TerminateProcess on Windows)
  6. On Unix: `killpg(pid, SIGKILL)` to kill orphaned children in the process group
- The existing `Drop` impl remains unchanged (immediate kill for non-graceful scenarios)
- Add `AbortOnDrop::take_stdin(&mut self) -> Option<ChildStdin>` for persistent mode

**Tests:**
- `graceful_shutdown` with fast-exiting process returns immediately
- `graceful_shutdown` with stuck process escalates to kill
- `take_stdin` returns stdin and subsequent calls return None
- Existing `Drop` behavior unchanged (doesn't regress)

---

### T-14: Add respond_to_permission Tauri command [3 SP]

**Depends on:** T-01, T-12

**Files:**
- `src-tauri/src/commands/provider.rs`
- `src-tauri/src/commands/mod.rs` (register command)
- `src-tauri/src/app.rs` (register `Arc<ClaudeCodeProvider>` as separate Tauri managed state alongside existing `Arc<dyn Provider>`)
- `src-tauri/src/lib.rs` (register in invoke_handler, update command registration)
- `src/ipc/provider.ts` (add IPC wrapper)

**Details:**
- New command: `respond_to_permission(session_id: String, request_id: String, decision: PermissionDecision)`
  - Access `ClaudeCodeProvider` directly via Tauri managed state (registered separately as `Arc<ClaudeCodeProvider>` alongside `Arc<dyn Provider>`)
  - Call `provider.respond_to_permission(session_id, request_id, decision)`
  - Return `Result<(), CommandError>`
- The `Provider` trait does not need this method — it's specific to persistent mode. Register `Arc<ClaudeCodeProvider>` in app.rs alongside `Arc<dyn Provider>` to avoid downcasting.
- Register in specta and invoke_handler
- Add IPC wrapper: `invokeRespondToPermission(sessionId: string, requestId: string, decision: PermissionDecision): Promise<void>`

**Tests:**
- Command with valid session and request succeeds
- Command with unknown session returns error
- IPC wrapper compiles and type-aligns

---

### T-15: Add shutdown_session Tauri command [2 SP]

**Depends on:** T-12

**Files:**
- `src-tauri/src/commands/provider.rs`
- `src-tauri/src/commands/mod.rs` (register command)
- `src-tauri/src/lib.rs` (register in invoke_handler)
- `src/ipc/provider.ts` (add IPC wrapper)

**Details:**
- New command: `shutdown_session(session_id: String)`
  - Call `provider.shutdown_session(session_id)` on `ClaudeCodeProvider`
  - Also clean up `ExecutionRegistry` and `SessionExecutionMap` entries for this session
  - Return `Result<(), CommandError>`
- Hook into app shutdown (`tauri::RunEvent::Exit`) to call `shutdown_all()`
- Register in specta and invoke_handler
- Add IPC wrapper: `invokeShutdownSession(sessionId: string): Promise<void>`

**Tests:**
- Command shuts down persistent process for session
- Command is safe to call when no process exists for session
- App shutdown calls `shutdown_all`

---

### T-16: Update module exports and barrel files [1 SP]

**Depends on:** T-05, T-06, T-07, T-08, T-09, T-10, T-11

**Files:**
- `crates/claudius-core/src/features/provider/mod.rs`
- `crates/claudius-core/src/core/provider/mod.rs` (if types barrel needs updating)

**Details:**
- Add `pub mod session_process;` to features/provider/mod.rs
- Add `pub mod stdin_writer;` to features/provider/mod.rs
- Add `pub mod process_monitor;` to features/provider/mod.rs
- Add `pub mod persistent;` to features/provider/mod.rs
- Re-export public types from each new module in the barrel
- Verify `ExecutionMode`, `PermissionDecision` are exported from core/provider types barrel
- Verify all new types are available through the crate's public API

**Tests:**
- Crate compiles with all new modules
- Public types accessible from `claudius_core::core::provider::types::*`
- Public types accessible from `claudius_core::features::provider::*`
