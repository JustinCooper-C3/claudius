# Tasks: Session Lifecycle & Execution

## Summary

| Status | Count |
|--------|-------|
| Total  | 10    |
| Pending | 0   |
| In Progress | 0 |
| Complete | 10  |
| Skipped | 0   |
| **Total SP** | **22** |

## Task Breakdown

### T-001: Add `config_dir` to PromptOptions and `fork_session` to ClaudeArgs [2 SP]
**Status:** `[x]`
**Depends on:** none
**Requirements:** R-003.3, R-002.1

**Scope:**
- Add `config_dir: Option<String>` field to `PromptOptions` in `core/provider/types.rs`
- Add `fork_session: bool` and `config_dir: Option<PathBuf>` fields to `ClaudeArgs` in `features/provider/process.rs`
- Update `ClaudeArgs::to_args()` to emit `--fork-session` flag when `fork_session` is true
- Update `spawn_claude()` to set `CLAUDE_CONFIG_DIR` env var when `config_dir` is `Some`
- Update all existing tests that construct `ClaudeArgs` to include the new fields
- Add new tests for `--fork-session` flag generation and `CLAUDE_CONFIG_DIR` env var

**Files:**
- `crates/claudius-core/src/core/provider/types.rs`
- `crates/claudius-core/src/features/provider/process.rs`

---

### T-002: Add `fork()` method to Provider trait and implement in ClaudeCodeProvider [3 SP]
**Status:** `[x]`
**Depends on:** T-001
**Requirements:** R-002.1, R-002.2, R-002.5

**Scope:**
- Add `fork()` method to `Provider` trait in `core/provider/traits.rs`
- Implement `fork()` in `ClaudeCodeProvider` — builds args with `fork_session: true` and `resume_session_id: Some(session_id)`
- Update `build_args()` to pass `config_dir` from `PromptOptions` through to `ClaudeArgs`
- Add unit tests for `fork()` argument construction
- Verify existing `execute`, `resume`, `continue_latest` still pass `config_dir` correctly

**Files:**
- `crates/claudius-core/src/core/provider/traits.rs`
- `crates/claudius-core/src/features/provider/claude_code.rs`

---

### T-003: Create config dir module [3 SP]
**Status:** `[x]`
**Depends on:** none
**Requirements:** R-003.4, R-003.5, R-003.6

**Scope:**
- Create `crates/claudius-core/src/features/provider/config_dir.rs`
- Implement `create_config_dir(project_path: &Path) -> Result<PathBuf, ConfigDirError>`
- Implement `path_to_config_slug(path: &Path) -> String` (drive letter omitted, path segments joined by `-`)
- Implement `list_config_dirs() -> Vec<PathBuf>` (scan `~/.claude-*/` directories)
- Define `ConfigDirError` enum with variants: `HomeNotFound`, `Io(std::io::Error)`, `InvalidPath`
- Add `dirs` crate to `claudius-core/Cargo.toml` dependencies
- Register module in `features/provider/mod.rs`
- Add unit tests for slug generation, creation, idempotency, listing

**Files:**
- `crates/claudius-core/src/features/provider/config_dir.rs` (new)
- `crates/claudius-core/src/features/provider/mod.rs`
- `crates/claudius-core/Cargo.toml`

---

### T-004: Add SessionExecutionMap and update Tauri commands [3 SP]
**Status:** `[x]`
**Depends on:** T-002
**Requirements:** R-004.1, R-004.2, R-004.3, R-004.5

**Scope:**
- Define `SessionExecutionMap` type in `src-tauri/src/commands/provider.rs`
- Register `SessionExecutionMap` as Tauri managed state in `lib.rs`
- Update `execute_prompt` to accept `SessionExecutionMap` state and register session→execution mapping in the event forwarder (once session ID is known from `SessionStarted` event)
- Update `resume_session` similarly
- Update `cancel_execution` to also remove from `SessionExecutionMap`
- Update event forwarder to remove session from `SessionExecutionMap` on completion/error
- Update `resume_session` to check `SessionExecutionMap` first — if session is already running, return the existing execution ID

**Files:**
- `src-tauri/src/commands/provider.rs`
- `src-tauri/src/lib.rs`

---

### T-005: Add `fork_session` and `create_config_dir` Tauri commands [2 SP]
**Status:** `[x]`
**Depends on:** T-002, T-003, T-004
**Requirements:** R-002.4, R-003.4, R-004.4

**Scope:**
- Add `fork_session` command (session_id, prompt, options) — calls `provider.fork()`, registers in both registries
- Add `create_config_dir` command (project_path: String) — calls `config_dir::create_config_dir()`, wraps in `spawn_blocking`
- Add `get_running_sessions` command — reads `SessionExecutionMap` and returns entries
- Register all three commands in `lib.rs` invoke handler
- Add event constants for new events if needed

**Files:**
- `src-tauri/src/commands/provider.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/src/events/mod.rs`

---

### T-006: Update frontend IPC wrappers [2 SP]
**Status:** `[x]`
**Depends on:** T-005
**Requirements:** R-001.4, R-002.4, R-003.4, R-004.4

**Scope:**
- Update `PromptOptions` in `src/ipc/provider.ts` to include `config_dir?: string`
- Add `invokeForkSession(sessionId, prompt, options?)` wrapper
- Add `invokeCreateConfigDir(projectPath: string)` wrapper returning the created path
- Add `invokeGetRunningSessions()` wrapper returning `Map<string, string>`
- Update `invokeResumeSession` to pass `config_dir` through options
- Update `invokeExecutePrompt` similarly

**Files:**
- `src/ipc/provider.ts`

---

### T-007: Update useProviderStore with session lifecycle state [2 SP]
**Status:** `[x]`
**Depends on:** T-006
**Requirements:** R-004.2, R-006.3

**Scope:**
- Add `activeConfigDir: ref<string | null>` state
- Add `runningSessions: ref<Map<string, string>>` state (session UUID → execution ID)
- Add `forkSession(sessionId, prompt, configDir?, options?)` action
- Update `resumeSession` to check `runningSessions` first — if already running, set `currentExecutionId` to the existing one
- Update `executePrompt` and `resumeSession` to pass `activeConfigDir` in options when set
- Add `loadRunningSessions()` action to populate `runningSessions` from backend
- Add `setActiveConfigDir(configDir: string | null)` action

**Files:**
- `src/stores/useProviderStore.ts`

---

### T-008: Create useSessionLifecycle composable [2 SP]
**Status:** `[x]`
**Depends on:** T-007
**Requirements:** R-006.1, R-006.2, R-006.3, R-006.4

**Scope:**
- Create `src/composables/useSessionLifecycle.ts`
- Implement `startSession(sessionId, prompt)`: checks if session is running → connect or start new
- Implement `forkSession(sessionId, prompt)`: forks and tracks the new session
- Expose reactive state: `sessionState` (idle, connecting, running, completed, failed)
- Handle config dir selection: if multiple configs exist, emit event to show picker
- Export from composables barrel (`src/composables/index.ts`)

**Files:**
- `src/composables/useSessionLifecycle.ts` (new)
- `src/composables/index.ts`

---

### T-009: Create ConfigDirPicker component [2 SP]
**Status:** `[x]`
**Depends on:** T-006
**Requirements:** R-007.1, R-007.2, R-007.3, R-007.4, R-007.5

**Scope:**
- Create `src/components/ConfigDirPicker.vue`
- Props: `configDirs: Array<{ path: string, accountName?: string, accountEmail?: string }>`, `selectedDir?: string`
- Emits: `select(path: string)`
- Renders as a dropdown/select with account name and path
- Auto-selects when only one config dir exists
- Uses `<script setup lang="ts">` and scoped styles per standards

**Files:**
- `src/components/ConfigDirPicker.vue` (new)

---

### T-010: Wire session lifecycle into App.vue [1 SP]
**Status:** `[x]`
**Depends on:** T-007, T-008, T-009
**Requirements:** R-001.3, R-006.2, R-007.5

**Scope:**
- Update `App.vue` `handleSend` to use `useSessionLifecycle.startSession()` when a session is selected (from Phase 1.3 sidebar)
- Pass `activeConfigDir` from store to provider commands
- Show `ConfigDirPicker` in the SessionBar or as a modal when multiple configs are available
- Ensure existing execute/continue flow still works when no session is selected (new session mode)

**Files:**
- `src/App.vue`
- `src/components/SessionBar.vue`

---

## Requirement Coverage Matrix

| Requirement | Task(s) |
|-------------|---------|
| R-001.1 | T-002 |
| R-001.2 | T-001, T-002 |
| R-001.3 | T-004, T-005 |
| R-001.4 | T-006 |
| R-001.5 | T-002 (error propagation through existing ProviderError::SessionNotFound) |
| R-002.1 | T-001, T-002 |
| R-002.2 | T-002 |
| R-002.3 | T-002 (Claude Code handles this — original JSONL untouched by fork) |
| R-002.4 | T-005 |
| R-002.5 | T-001, T-005 |
| R-003.1 | T-001 |
| R-003.2 | T-001 |
| R-003.3 | T-001 |
| R-003.4 | T-003, T-005 |
| R-003.5 | T-003 |
| R-003.6 | T-003 |
| R-004.1 | T-004 |
| R-004.2 | T-004, T-007 |
| R-004.3 | T-004 |
| R-004.4 | T-005 |
| R-004.5 | T-004 |
| R-005.1 | Deferred (existing start_kill is sufficient) |
| R-005.2 | Deferred |
| R-005.3 | Deferred |
| R-005.4 | T-004 (cleanup on completion) |
| R-005.5 | Deferred |
| R-006.1 | T-008 |
| R-006.2 | T-008, T-010 |
| R-006.3 | T-007, T-008 |
| R-006.4 | T-010 |
| R-007.1 | T-009 |
| R-007.2 | T-009 |
| R-007.3 | T-009 |
| R-007.4 | T-009 |
| R-007.5 | T-009, T-010 |

## Notes

- US-005 (Graceful shutdown) tasks are deferred. The existing `AbortOnDrop` with `start_kill()` is sufficient for now. Graceful SIGTERM→SIGKILL can be added when we have evidence that Claude CLI processes need cleanup time.
- Phase 1.3 dependency: Tasks T-008 and T-010 reference "session selected from Phase 1.3 sidebar." If Phase 1.3 is not complete when these tasks execute, the integration points will be stubbed with TODO comments.
