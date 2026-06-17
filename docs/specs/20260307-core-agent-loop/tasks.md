# Phase 1.1: Core Agent Loop & MCP Integration -- Tasks

> **Spec:** `20260307-core-agent-loop`
> **Status:** Draft
> **Created:** 2026-03-07

## Summary

| Total | Pending | In Progress | Complete | Skipped | Points |
|-------|---------|-------------|----------|---------|--------|
| 11    | 0       | 0           | 11       | 0       | 27     |

---

## Tasks

### T-001: Define Provider trait and core types

- **Status:** `[x]`
- **Effort:** M (3)
- **Depends on:** --
- **Requirements:** US-001, US-006

**Details:**

Create the `core/provider/` module with the `Provider` trait, event types, and error enum. This is the foundational abstraction that everything else builds on.

1. Create `core/provider/traits.rs` with the `Provider` trait:
   - `execute(prompt: &str, options: PromptOptions) -> Result<(ExecutionHandle, mpsc::Receiver<ProviderEvent>)>`
   - `resume(session_id: &str, prompt: &str, options: PromptOptions) -> Result<(ExecutionHandle, mpsc::Receiver<ProviderEvent>)>`
   - `continue_latest(prompt: &str, options: PromptOptions) -> Result<(ExecutionHandle, mpsc::Receiver<ProviderEvent>)>`
   - `cancel(execution_id: &ExecutionId) -> Result<()>`
   - Uses `#[async_trait]` since it's in `core/` and will be dyn-dispatched
   - Requires `Send + Sync`

2. Create `core/provider/types.rs` with:
   - `PromptOptions { model: Option<String>, timeout_seconds: Option<u64>, working_directory: Option<String> }`
   - `ExecutionHandle { execution_id: ExecutionId, session_id: Option<String> }`
   - `ProviderEvent` enum: `SessionStarted`, `TextOutput`, `ThinkingOutput`, `ToolUseStarted`, `ToolResult`, `Completed`, `Failed`, `StreamError`
   - `ProviderUsage { input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd }`
   - IPC types derive `Clone, Serialize, Deserialize, Type` (specta). `Clone` is required by Tauri's `emit()`.

4a. Add `ExecutionId` (newtype over UUID) to `shared/id.rs` alongside the existing branded ID types (`SessionId`, `WorkflowId`, etc.) — per standards doc Section 11.

3. Create `core/provider/error.rs` with `ProviderError` enum following the per-module pattern

4. Create `core/provider/mod.rs` barrel

5. Update `core/mod.rs` to add `pub mod provider` and barrel re-exports

6. Update `lib.rs` if needed

7. Add documentation explaining the Provider vs AgentLoop relationship (US-006)

**Files:**
- `crates/claudius-core/src/core/provider/mod.rs` (create)
- `crates/claudius-core/src/core/provider/traits.rs` (create)
- `crates/claudius-core/src/core/provider/types.rs` (create)
- `crates/claudius-core/src/core/provider/error.rs` (create)
- `crates/claudius-core/src/shared/id.rs` (modify — add `ExecutionId`)
- `crates/claudius-core/src/core/error.rs` (modify — add `Provider(#[from] ProviderError)` variant to `ClaudiusError`)
- `crates/claudius-core/src/core/mod.rs` (modify)

**Done when:**
- `Provider` trait compiles with all method signatures
- `ProviderEvent` enum covers all CLI event mappings from the design
- `ProviderError` has `severity()` method and `Result<T>` alias
- `cargo test -p claudius-core` passes with no regressions
- Doc comments explain Provider vs AgentLoop reconciliation

---

### T-002: Define CLI event types for deserialization

- **Status:** `[x]`
- **Effort:** M (2)
- **Depends on:** T-001
- **Requirements:** US-001, US-002

**Details:**

Port and refine the POC's `types.rs` into production CLI event types. These are the raw JSON shapes from `claude --output-format stream-json` -- internal to the provider, not exposed to consumers.

1. Create `features/provider/cli_types.rs` with refined types from POC. **All inner structs are prefixed `Cli` to avoid collision with `core::events::SystemEvent`:**
   - `CliEvent` top-level enum (tagged by `type` field): `System(CliSystemEvent)`, `Assistant(CliAssistantEvent)`, `User(CliUserEvent)`, `Result(CliResultEvent)`
   - `CliSystemEvent`: session_id, model, tools, cwd, claude_code_version, permission_mode
   - `CliAssistantEvent`: message (with content blocks), parent_tool_use_id, session_id
   - `CliUserEvent`: message (tool results), tool_use_result, session_id
   - `CliResultEvent`: is_error, duration_ms, num_turns, result, stop_reason, session_id, total_cost_usd, usage, model_usage
   - `CliContentBlock` enum: `Text`, `Thinking`, `ToolUse`, `Unknown`
   - `CliUserContentBlock` enum: `ToolResult`, `ToolReference`, `Unknown`
   - Use `#[serde(default)]` and `Option<T>` for resilient parsing
   - Use `serde_json::Value` for fields we don't need to fully parse (usage, model_usage)

2. Add conversion: `impl From<CliEvent> for Vec<ProviderEvent>` (one CLI event can produce multiple provider events, e.g., assistant with multiple content blocks)

3. Write unit tests with real JSON samples from `poc/cli-headless/research/stream-output.md`

**Files:**
- `crates/claudius-core/src/features/provider/cli_types.rs` (create)
- `crates/claudius-core/src/features/provider/mod.rs` (create)
- `crates/claudius-core/src/features/mod.rs` (create)
- `crates/claudius-core/src/lib.rs` (modify -- add `pub mod features`)

**Done when:**
- All 4 CLI event types deserialize from real JSON samples
- Content block types (text, thinking, tool_use) are properly parsed
- `Unknown` catch-all variants handle unexpected types without panic
- Unit tests verify round-trip parsing from real CLI output
- Conversion to `ProviderEvent` covers all mappings from the design table

---

### T-003: Implement process spawning and AbortOnDrop

- **Status:** `[x]`
- **Effort:** M (2)
- **Depends on:** T-001
- **Requirements:** US-001, US-004

**Details:**

Port and refine the POC's `process.rs` into production code with proper cleanup.

1. Create `features/provider/process.rs` with:
   - `ClaudeArgs` struct: prompt, resume_session_id, continue_latest (bool), model, timeout_seconds, working_directory
   - `spawn_claude(args: &ClaudeArgs) -> Result<Child>`: spawn with piped stdout/stderr, `env_remove("CLAUDECODE")`
   - `AbortOnDrop` guard struct wrapping `Child` that kills the process on drop
   - Two-stage kill: attempt `kill()` (SIGTERM equivalent), then `wait_with_output()` with timeout, then force kill

2. Handle Windows-specific concerns:
   - `claude.cmd` is found via PATH automatically by `Command::new("claude")`
   - Process kill semantics differ on Windows (no SIGTERM, just TerminateProcess)

3. Unit test: `AbortOnDrop` drops cleanly even if process already exited

**Files:**
- `crates/claudius-core/src/features/provider/process.rs` (create)

**Done when:**
- `spawn_claude` builds correct CLI args including --resume, --model, --verbose, --output-format
- `CLAUDECODE` env var is stripped
- `AbortOnDrop` kills the child process on drop
- Missing binary returns `ProviderError::ClaudeNotFound`
- Process spawning works on Windows 11

---

### T-004: Implement stdout stream reader

- **Status:** `[x]`
- **Effort:** M (2)
- **Depends on:** T-002, T-003
- **Requirements:** US-002

**Details:**

Port and refine the POC's `stream.rs` into production code with proper channel-based event forwarding.

1. Create `features/provider/stream.rs` with:
   - `read_events(stdout: ChildStdout, tx: mpsc::Sender<ProviderEvent>) -> Result<()>`
   - Reads line-by-line via `BufReader`
   - Parses each line as `CliEvent`
   - Converts to `ProviderEvent` and sends through channel
   - Malformed lines are logged via `tracing::warn!` and skipped (no crash)
   - On EOF, function returns

2. Session ID extraction: capture from the first `System` event and include in subsequent events

3. Handle edge cases:
   - Empty lines (skip)
   - Partial JSON (log and skip)
   - Channel closed (stop reading, return)

**Files:**
- `crates/claudius-core/src/features/provider/stream.rs` (create)

**Done when:**
- Line-by-line parsing works with `BufReader`
- Malformed JSON logs a warning and continues
- Session ID is extracted from system init event
- Channel send failure (receiver dropped) stops reading gracefully
- Uses `tracing` for structured logging

---

### T-005: Implement ClaudeCodeProvider

- **Status:** `[x]`
- **Effort:** L (4)
- **Depends on:** T-003, T-004
- **Requirements:** US-001, US-003, US-004

**Details:**

Wire together process spawning, stream reading, and the `Provider` trait into the `ClaudeCodeProvider` struct.

1. Create `features/provider/claude_code.rs` with:
   - `ClaudeCodeProvider` struct holding config (timeout, default model)
   - `impl Provider for ClaudeCodeProvider`:
     - `execute()`: build `ClaudeArgs`, spawn process, start stream reader in background task, return `(ExecutionHandle, Receiver)`
     - `resume()`: same as execute but with `--resume <session_id>`
     - `cancel()`: look up running execution, trigger `AbortOnDrop`
   - The `ClaudeCodeProvider` itself is stateless — the execution registry (`Mutex<HashMap<ExecutionId, AbortHandle>>`) lives in the Tauri managed state layer (T-007), not here
   - Timeout handling: `tokio::time::timeout` wraps the entire execution

2. Ensure cancellation safety:
   - Dropping the `Receiver` should signal the background task to stop
   - Background task holds `AbortOnDrop` guard -- child process is killed if task panics or is cancelled
   - `cancel()` aborts the background task

3. Write integration-style tests (mock child process where possible, test the wiring)

**Files:**
- `crates/claudius-core/src/features/provider/claude_code.rs` (create)
- `crates/claudius-core/src/features/provider/mod.rs` (modify)

**Done when:**
- `ClaudeCodeProvider` implements `Provider`
- `execute()` spawns a child process and returns an event stream
- `resume()` passes `--resume` flag correctly
- `cancel()` kills the running child process
- Timeout triggers `ProviderError::Timeout` and kills the child
- Dropping the receiver stops the background task
- Unit tests cover: argument building, cancellation, timeout

---

### T-006: Implement config module and TomlModelRouter

- **Status:** `[x]`
- **Effort:** M (3)
- **Depends on:** T-001
- **Requirements:** US-005

**Details:**

Create the config module and the first `ModelRouter` implementation.

1. Create `core/config/schema.rs` with:
   - `ClaudiusConfig` struct with `config_version`, `models: ModelsConfig`, `provider: ProviderConfig`
   - `ModelsConfig { default, architect, fast }` -- all `String` model names
   - `ProviderConfig { timeout_seconds }` -- provider-specific settings
   - All fields have `#[serde(default)]` with sane defaults
   - Derive `Serialize, Deserialize, Type` for IPC types

2. Create `core/config/loader.rs` with:
   - `load_config(project_dir: Option<&Path>) -> Result<ClaudiusConfig>`
   - Tries `./claudius.toml` relative to project_dir
   - Falls back to compiled defaults
   - Uses `toml` crate for parsing

3. Create `core/config/error.rs` with `ConfigError` enum

4. Create `features/model_router/toml_router.rs` with:
   - `TomlModelRouter` struct holding `ModelsConfig`
   - `impl ModelRouter for TomlModelRouter`:
     - `route()`: maps `TaskType::Think/Review` -> architect, `TaskType::Edit` -> default, `TaskType::Summarize` -> fast
     - `default_config()`: returns default model
     - `available_models()`: returns all three configured models

5. Write unit tests for config loading and model routing

**Files:**
- `crates/claudius-core/src/core/config/mod.rs` (create)
- `crates/claudius-core/src/core/config/schema.rs` (create)
- `crates/claudius-core/src/core/config/loader.rs` (create)
- `crates/claudius-core/src/core/config/error.rs` (create)
- `crates/claudius-core/src/features/model_router/mod.rs` (create)
- `crates/claudius-core/src/features/model_router/toml_router.rs` (create)
- `crates/claudius-core/src/core/mod.rs` (modify -- add `pub mod config`)
- `crates/claudius-core/src/features/mod.rs` (modify)
- `crates/claudius-core/Cargo.toml` (modify -- add `toml` dependency)

**Done when:**
- `ClaudiusConfig` deserializes from TOML with all defaults working
- `load_config()` reads `claudius.toml` and falls back to defaults
- `TomlModelRouter` implements `ModelRouter` trait
- `route()` correctly maps task types to models
- Unit tests cover: default config, partial TOML, full TOML, routing logic
- `cargo test -p claudius-core` passes

---

### T-007: Wire Tauri commands for provider

- **Status:** `[x]`
- **Effort:** M (3)
- **Depends on:** T-005, T-006
- **Requirements:** US-001, US-002, US-003, US-004, US-005

**Details:**

Create the Tauri command layer that bridges the frontend to the `ClaudeCodeProvider`.

1. Create `src-tauri/src/commands/provider.rs` with thin commands:
   - `execute_prompt(prompt, options, provider, app_handle) -> Result<ExecutionId, CommandError>`
     - Calls `provider.execute(prompt, options)`
     - Spawns background task to forward events via `app_handle.emit("claudius:provider:event", event)`
     - Returns `ExecutionId` immediately
   - `resume_session(session_id, prompt, options, ...) -> Result<ExecutionId, CommandError>`
   - `cancel_execution(execution_id, ...) -> Result<(), CommandError>`
   - `get_model_config(config) -> Result<ModelsConfig, CommandError>`

2. Create `src-tauri/src/events/mod.rs` with event name constants:
   - `PROVIDER_EVENT = "claudius:provider:event"`
   - `PROVIDER_COMPLETED = "claudius:provider:completed"`
   - `PROVIDER_ERROR = "claudius:provider:error"`

3. Register commands in `src-tauri/src/commands/mod.rs` and `src-tauri/src/lib.rs`:
   - Add `ClaudeCodeProvider` as managed state (wrapped in `Arc<dyn Provider>`)
   - Add `ClaudiusConfig` as managed state
   - Register all new commands in `generate_handler!`

4. Implement `From<ProviderError> for CommandError` in `claudius-core/src/commands/` (both types are in the same crate, satisfying Rust's orphan rule) with appropriate redaction

5. Add `tokio` with `process` and `sync` features to `src-tauri/Cargo.toml` if not present

**Files:**
- `src-tauri/src/commands/provider.rs` (create)
- `src-tauri/src/events/mod.rs` (create)
- `src-tauri/src/commands/mod.rs` (modify)
- `src-tauri/src/lib.rs` (modify)
- `src-tauri/Cargo.toml` (modify if needed)

**Done when:**
- `execute_prompt` command starts a Claude Code execution and returns immediately
- Events are emitted to the frontend via Tauri event system
- `cancel_execution` kills the running child process
- `get_model_config` returns the current configuration
- All commands have `#[tauri::command]` and `#[specta::specta]` annotations
- `From<ProviderError> for CommandError` redacts internal errors
- Commands are registered and the Tauri app compiles

---

### T-008: Create frontend IPC wrappers and event listeners

- **Status:** `[x]`
- **Effort:** M (2)
- **Depends on:** T-007
- **Requirements:** US-002

**Details:**

Create the TypeScript IPC layer following the typed wrapper pattern.

1. Create `src/ipc/provider.ts` with:
   - `invokeExecutePrompt(prompt: string, options?: PromptOptions): Promise<string>` (returns execution ID)
   - `invokeResumeSession(sessionId: string, prompt: string, options?: PromptOptions): Promise<string>`
   - `invokeCancelExecution(executionId: string): Promise<void>`
   - `invokeGetModelConfig(): Promise<ModelsConfig>`
   - `onProviderEvent(callback: (event: ProviderEvent) => void): Promise<UnlistenFn>`
   - `onProviderCompleted(callback: (data: { executionId: string; sessionId: string }) => void): Promise<UnlistenFn>`
   - `onProviderError(callback: (data: { executionId: string; error: string }) => void): Promise<UnlistenFn>`

2. Define TypeScript types for `ProviderEvent`, `PromptOptions`, `ModelsConfig` manually. Note: specta derives are present on the Rust types but TypeScript types are hand-written until the specta export pipeline is stabilized (the export test can only run under `cargo tauri test`, not `cargo test -p claudius-core` — see STATUS_ENTRYPOINT_NOT_FOUND issue in MEMORY.md).

3. Update `src/ipc/index.ts` barrel to export provider wrappers

**Files:**
- `src/ipc/provider.ts` (create)
- `src/ipc/index.ts` (modify)

**Done when:**
- All command wrappers use `typedInvoke` (never raw `invoke`)
- Event listeners use `listen` with typed payloads
- TypeScript types match the Rust types
- Barrel export updated
- No `any` types

---

### T-009: Create Pinia store and basic event display component

- **Status:** `[x]`
- **Effort:** M (3)
- **Depends on:** T-008
- **Requirements:** US-002

**Details:**

Create the frontend state management and a basic component to display streaming events.

1. Create `src/stores/useProviderStore.ts` with:
   - State: `events: ProviderEvent[]`, `isExecuting: boolean`, `currentExecutionId: string | null`, `lastSessionId: string | null`
   - Actions: `executePrompt(prompt, options)`, `resumeSession(sessionId, prompt)`, `cancelExecution()`, `clearEvents()`
   - The store subscribes to provider events on creation and populates the events array

2. Create `src/components/ProviderEventLog.vue` with:
   - Renders a scrollable list of `ProviderEvent` items
   - Text blocks: rendered as markdown-ish text
   - Thinking blocks: collapsible, visually distinct (e.g., italic or muted)
   - Tool use: shows tool name and input in a styled block
   - Tool result: shows output (truncated)
   - Completed: shows cost, duration, turns summary
   - Auto-scrolls to bottom on new events

3. Update `src/App.vue` to include:
   - A prompt input field and "Send" button
   - The `ProviderEventLog` component
   - Basic execution controls (send, cancel)
   - Display of session ID for resume testing

**Files:**
- `src/stores/useProviderStore.ts` (create)
- `src/components/ProviderEventLog.vue` (create)
- `src/App.vue` (modify)

**Done when:**
- Store manages execution lifecycle (start, events, complete, cancel)
- Event log component renders all event types
- User can type a prompt, send it, and see streaming events
- User can cancel a running execution
- Session ID is displayed for manual resume testing
- Events auto-scroll

---

### T-010: Write comprehensive tests

- **Status:** `[x]`
- **Effort:** M (2)
- **Depends on:** T-005, T-006
- **Requirements:** NFR-010

**Details:**

Write unit tests for all public trait methods and critical paths. Integration tests that require a live Claude CLI are marked `#[ignore]`.

1. Provider trait contract tests:
   - `ClaudeCodeProvider` argument building (all combinations of resume, model, timeout)
   - Event conversion: `CliEvent` -> `ProviderEvent` for all event types
   - Error severity classification
   - `AbortOnDrop` cleanup behavior

2. Config tests:
   - Default config has sane values
   - Partial TOML merges correctly
   - Missing file returns defaults
   - Invalid TOML returns `ConfigError`

3. Model router tests:
   - Each `TaskType` routes to the correct model
   - `default_config()` returns the default model
   - `available_models()` returns all configured models
   - Custom model preference overrides routing

4. Integration tests (marked `#[ignore]`):
   - Live CLI execution with "Say hello"
   - Session resume
   - Timeout behavior

**Files:**
- Tests co-located in their respective source files (inside `#[cfg(test)] mod tests`)
- `crates/claudius-core/tests/provider_integration.rs` (create -- `#[ignore]` tests)

**Done when:**
- Every public method on `Provider`, `ModelRouter`, config loader has at least one test
- Every `ProviderError` variant has a test that triggers it
- Every `ProviderEvent` variant has a parsing test
- `cargo test -p claudius-core` passes (integration tests skipped)
- No regressions in existing 21 tests

---

### T-011: Update architecture docs and ADR cross-references

- **Status:** `[x]`
- **Effort:** S (1)
- **Depends on:** T-005, T-006, T-007
- **Requirements:** US-006

**Details:**

Update documentation to reflect the new Provider subsystem and trait reconciliation.

1. **Amend ADR-008** with a second amendment documenting the Agent SDK → CLI headless pivot:
   - The Agent SDK hijacks stdout, making subprocess communication impossible
   - CLI headless mode (`claude -p ... --output-format stream-json --verbose`) is the proven integration path
   - Reference POC verification results (7/7 PASS)
   - Update the architecture diagram (replace "Spawns Agent SDK subprocess" with "Spawns Claude Code CLI")
   - Update the decision text to reflect Option D (CLI) is now the chosen approach

2. Update `docs/architecture.md`:
   - Add Provider to the subsystem inventory table
   - Update the subsystem map diagram to show Provider alongside AgentLoop
   - Add Provider to the trait dependency graph
   - Add note about Provider vs AgentLoop relationship

3. Update `CLAUDE.md`:
   - Add `provider` to the commit scopes list
   - Update the documentation reference table if new docs created

**Files:**
- `docs/adr/008-llm-execution-architecture.md` (modify — second amendment)
- `docs/architecture.md` (modify)
- `CLAUDE.md` (modify)

**Done when:**
- ADR-008 has second amendment documenting SDK → CLI pivot with rationale
- Architecture doc reflects the Provider subsystem
- Trait dependency graph shows Provider
- Commit scope `provider` is documented
- ADR-008 cross-references are correct

---

## Dependency Graph

```
T-001 (Provider trait + types)
  |
  +---> T-002 (CLI event types)
  |       |
  |       +---> T-004 (Stream reader)
  |               |
  +---> T-003 (Process spawning)       +---> T-005 (ClaudeCodeProvider)
  |       |                             |
  |       +-----------------------------+
  |
  +---> T-006 (Config + ModelRouter)
          |
          +---> T-007 (Tauri commands) <--- T-005
                  |
                  +---> T-008 (Frontend IPC wrappers)
                          |
                          +---> T-009 (Store + UI component)

T-005, T-006 ---> T-010 (Tests)
T-005, T-006, T-007 ---> T-011 (Docs)
```

Parallelism opportunities:
- T-002 and T-003 are independent (both depend only on T-001)
- T-006 is independent of T-002/T-003/T-004 (depends only on T-001)
- T-010 and T-011 can run in parallel after their dependencies complete

---

## Task Summary

| Task | Description | Effort | Depends On | Status |
|------|-------------|--------|------------|--------|
| T-001 | Provider trait and core types | M (3) | -- | `[x]` |
| T-002 | CLI event types for deserialization | M (2) | T-001 | `[x]` |
| T-003 | Process spawning and AbortOnDrop | M (2) | T-001 | `[x]` |
| T-004 | Stdout stream reader | M (2) | T-002, T-003 | `[x]` |
| T-005 | ClaudeCodeProvider implementation | L (4) | T-003, T-004 | `[x]` |
| T-006 | Config module and TomlModelRouter | M (3) | T-001 | `[x]` |
| T-007 | Tauri commands for provider | M (3) | T-005, T-006 | `[x]` |
| T-008 | Frontend IPC wrappers and events | M (2) | T-007 | `[x]` |
| T-009 | Pinia store and event display component | M (3) | T-008 | `[x]` |
| T-010 | Comprehensive tests | M (2) | T-005, T-006 | `[x]` |
| T-011 | Architecture docs update | S (1) | T-005, T-006, T-007 | `[x]` |
