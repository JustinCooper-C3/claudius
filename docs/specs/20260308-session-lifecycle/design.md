# Design: Session Lifecycle & Execution

## Key Decisions

### KD-1: Extend existing infrastructure, don't replace

The existing `Provider` trait, `ClaudeCodeProvider`, `ClaudeArgs`, `spawn_claude`, and `AbortOnDrop` are extended with new capabilities. No breaking changes to existing callers. The `execute`, `resume`, `continue_latest`, and `cancel` methods continue to work as before. New functionality is additive: a `fork()` method on the trait, `config_dir` on `PromptOptions`, and `fork_session` flag on `ClaudeArgs`.

### KD-2: Config dir as a PromptOptions field

Rather than adding `config_dir` as a separate parameter to every `Provider` method, it's a new `Option<String>` field on `PromptOptions`. This keeps the API surface clean and means existing callers that don't care about config dirs pass `None` (via `Default`). The process spawner reads `config_dir` from `PromptOptions` and sets `CLAUDE_CONFIG_DIR` on the child.

### KD-3: Running session registry as Tauri managed state

The `SessionExecutionMap` (mapping Claude session UUIDs to Claudius execution IDs) is Tauri managed state, not a core trait. It's an application-boundary concern — the same pattern as the existing `ExecutionRegistry`. The two are kept in sync: when an execution starts for a session, it's registered in both; when it ends, it's removed from both.

### KD-4: Two-stage shutdown is Unix-only

Windows `TerminateProcess` is immediate with no graceful shutdown concept. On Unix, the existing `start_kill()` sends SIGKILL, which is also immediate. For graceful shutdown, we add a `graceful_kill()` method that sends SIGTERM first, waits a grace period, then sends SIGKILL. On Windows, this degrades to immediate `TerminateProcess` (which is the existing behavior). The grace period is configurable (default 5s).

### KD-5: Process-starts-on-first-message is a frontend pattern

The backend doesn't need to know about "preview mode". The frontend simply doesn't call `resume_session` until the user sends a message. The session is "selected" in the UI (showing preview from Phase 1.3), and the process starts when `handleSend` is called. This is a UI concern, not a backend concern.

### KD-6: Config dir creation uses std::fs (no async)

Creating a config dir is a synchronous filesystem operation (mkdir + copy 3 files). Using `std::fs` is simpler than `tokio::fs` for this use case and doesn't block the tokio runtime meaningfully. The Tauri command wraps it in `spawn_blocking` for safety.

### KD-7: Phase 1.3 dependency handled via minimal interface

Since Phase 1.3 may not exist yet, this spec defines the minimal types it needs from Phase 1.3 (project path, config dir list). If Phase 1.3 creates a `ProjectRegistry` trait, the session lifecycle commands consume it. If not, the config dir picker uses a simple list of config dir paths passed from the frontend.

## Process Lifecycle State Machine

```
         [Not Started]
              |
              | resume/fork/execute (first message)
              v
         [Starting]
              |
              | child process spawned, stdout connected
              v
         [Running] <---------+
              |               |
              | stream event  | (loop)
              v               |
         [Streaming] --------+
              |
              | EOF / Completed / Failed
              v
         [Completed | Failed]
              |
              | cleanup
              v
         [Terminated]

  Cancellation can occur from [Running] or [Streaming]:
    [Running/Streaming]
              |
              | cancel requested
              v
         [Cancelling]
              |
              | SIGTERM (Unix) or TerminateProcess (Win)
              | wait grace period
              | SIGKILL if still running (Unix only)
              v
         [Terminated]
```

## File Inventory

### Rust Changes (claudius-core)

| File | Action | Description |
|------|--------|-------------|
| `crates/claudius-core/src/core/provider/types.rs` | **Modify** | Add `config_dir: Option<String>` to `PromptOptions` |
| `crates/claudius-core/src/core/provider/traits.rs` | **Modify** | Add `fork()` method to `Provider` trait |
| `crates/claudius-core/src/features/provider/process.rs` | **Modify** | Add `fork_session` and `config_dir` to `ClaudeArgs`, update `spawn_claude` to set `CLAUDE_CONFIG_DIR` env var, add `GracefulShutdown` with two-stage kill |
| `crates/claudius-core/src/features/provider/claude_code.rs` | **Modify** | Implement `fork()` on `ClaudeCodeProvider`, pass `config_dir` from `PromptOptions` through to `ClaudeArgs` |
| `crates/claudius-core/src/features/provider/config_dir.rs` | **Create** | Config dir creation: `create_config_dir(project_path)` — creates `~/.claude-<slug>/`, seeds from default, returns path |
| `crates/claudius-core/src/features/provider/mod.rs` | **Modify** | Add `pub mod config_dir;` |

### Rust Changes (src-tauri)

| File | Action | Description |
|------|--------|-------------|
| `src-tauri/src/commands/provider.rs` | **Modify** | Add `fork_session` command, add `get_running_sessions` command, add `create_config_dir` command. Update `execute_prompt` and `resume_session` to register in `SessionExecutionMap`. |
| `src-tauri/src/lib.rs` | **Modify** | Register new commands, add `SessionExecutionMap` managed state |
| `src-tauri/src/events/mod.rs` | **Modify** | Add `PROVIDER_SESSION_CONNECTED` event constant for when a session's running execution is found |

### Frontend Changes

| File | Action | Description |
|------|--------|-------------|
| `src/ipc/provider.ts` | **Modify** | Add `invokeForkSession`, `invokeGetRunningSessions`, `invokeCreateConfigDir` wrappers. Update `PromptOptions` to include `config_dir`. |
| `src/stores/useProviderStore.ts` | **Modify** | Add `forkSession` action, `runningSessions` state, `activeConfigDir` state |
| `src/composables/useSessionLifecycle.ts` | **Create** | Composable encapsulating session start flow: check if running → connect vs start new, config dir selection logic |
| `src/components/ConfigDirPicker.vue` | **Create** | Config dir selector dropdown shown when a project has multiple configs |
| `src/types/chat.ts` | **Modify** | Add `configDir` field to relevant types if needed |

## Detailed Design

### 1. PromptOptions Extension

```rust
// core/provider/types.rs
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct PromptOptions {
    pub model: Option<String>,
    pub timeout_seconds: Option<u64>,
    pub working_directory: Option<String>,
    /// Claude Code config directory override.
    /// Sets `CLAUDE_CONFIG_DIR` on the child process.
    /// When `None`, uses the default `~/.claude/` behavior.
    pub config_dir: Option<String>,
}
```

### 2. Provider Trait Extension

```rust
// core/provider/traits.rs — new method added to existing trait
async fn fork(
    &self,
    session_id: &str,
    prompt: &str,
    options: PromptOptions,
) -> Result<(ExecutionHandle, mpsc::Receiver<ProviderEvent>)>;
```

### 3. ClaudeArgs Extension

```rust
// features/provider/process.rs
pub struct ClaudeArgs {
    pub prompt: String,
    pub resume_session_id: Option<String>,
    pub continue_latest: bool,
    pub fork_session: bool,       // NEW: --fork-session flag
    pub model: Option<String>,
    pub timeout_seconds: Option<u64>,
    pub working_directory: Option<PathBuf>,
    pub config_dir: Option<PathBuf>,  // NEW: CLAUDE_CONFIG_DIR
}
```

The `to_args()` method adds `--fork-session` when `fork_session` is true.
The `spawn_claude()` function sets `CLAUDE_CONFIG_DIR` env var when `config_dir` is `Some`.

### 4. Graceful Shutdown

```rust
// features/provider/process.rs — new struct
pub struct GracefulShutdown {
    child: Option<Child>,
    grace_period: Duration,
}

impl GracefulShutdown {
    pub fn new(child: Child, grace_period: Duration) -> Self { ... }

    /// Attempt graceful shutdown: SIGTERM → wait → SIGKILL
    pub async fn shutdown(&mut self) -> Option<ExitStatus> {
        if let Some(ref mut child) = self.child {
            // On Unix: send SIGTERM via libc::kill
            // On Windows: start_kill() (TerminateProcess is all we have)
            #[cfg(unix)]
            {
                if let Some(pid) = child.id() {
                    unsafe { libc::kill(pid as i32, libc::SIGTERM); }
                }
                // Wait for grace period
                match tokio::time::timeout(self.grace_period, child.wait()).await {
                    Ok(Ok(status)) => return Some(status),
                    _ => { let _ = child.start_kill(); }
                }
            }
            #[cfg(windows)]
            {
                let _ = child.start_kill();
            }
            child.wait().await.ok()
        } else {
            None
        }
    }
}
```

**Note:** This requires `#[allow(unsafe_code)]` on the process module with a `// SAFETY:` comment. The `libc::kill` call is safe because we own the `Child` and its PID.

**Decision: Skip GracefulShutdown for now.** The existing `AbortOnDrop` with `start_kill()` works on both platforms. Two-stage graceful shutdown is a nice-to-have but adds complexity (libc dependency, unsafe code, platform-specific behavior). We can add it later if Claude CLI processes need cleanup time. For now, `start_kill()` (which is SIGKILL on Unix, TerminateProcess on Windows) is sufficient.

### 5. Config Dir Creation

```rust
// features/provider/config_dir.rs
use std::path::{Path, PathBuf};
use std::fs;

/// Create a new Claude Code config directory for a project.
///
/// Creates `~/.claude-<slug>/` and seeds it with config files
/// from the default `~/.claude/` directory.
///
/// Returns the path to the created config dir.
pub fn create_config_dir(project_path: &Path) -> Result<PathBuf, ConfigDirError> {
    let slug = path_to_config_slug(project_path);
    let home = dirs::home_dir().ok_or(ConfigDirError::HomeNotFound)?;
    let config_dir = home.join(format!(".claude-{slug}"));

    if config_dir.exists() {
        return Ok(config_dir); // Idempotent
    }

    fs::create_dir_all(&config_dir)?;

    // Seed from default config
    let default_claude = home.join(".claude");
    for file in &["settings.json", "settings.local.json", "CLAUDE.md"] {
        let src = default_claude.join(file);
        if src.exists() {
            fs::copy(&src, config_dir.join(file))?;
        }
    }

    Ok(config_dir)
}

/// Convert a filesystem path to a config dir slug.
/// Example: `D:\projects\sibling-project` -> `projects-sibling-project`
/// (Config dir slugs omit the drive prefix, unlike project slugs.)
fn path_to_config_slug(path: &Path) -> String {
    // Implementation handles Windows drive letters and path separators
}
```

### 6. Session Execution Map

```rust
// src-tauri/src/commands/provider.rs — new type
/// Maps Claude Code session UUIDs to active Claudius execution IDs.
///
/// When a session is being actively executed (CLI process running),
/// it appears in this map. Used to:
/// 1. Prevent duplicate processes for the same session
/// 2. Connect to running sessions instead of spawning new ones
/// 3. Clean up on completion
pub type SessionExecutionMap = tokio::sync::Mutex<HashMap<String, String>>;
```

The `execute_prompt`, `resume_session`, `fork_session` commands register the session→execution mapping after the execution starts (once the session ID is known from the `SessionStarted` event). The event forwarder task removes the mapping on completion/error.

### 7. Frontend Store Changes

The `useProviderStore` gains:
- `activeConfigDir: ref<string | null>` — currently selected config dir
- `runningSessions: ref<Map<string, string>>` — session UUID → execution ID
- `forkSession(sessionId, prompt, configDir?, options?)` action
- Updated `resumeSession` to accept `configDir`

### 8. Config Dir Picker Component

A simple dropdown component (`ConfigDirPicker.vue`) that:
- Receives a list of config dirs with display metadata (account name/email)
- Emits the selected config dir path
- Remembers the last selection (stored in `preferences.json` via Phase 1.3)
- Auto-selects when only one config dir exists

## Module Boundary Compliance

- **core/ never imports features/**: `PromptOptions` and `Provider` trait changes are in `core/`. Config dir creation logic is in `features/`.
- **claudius-core has no Tauri dependency**: All new Rust code in `claudius-core` uses only std, tokio, serde, and existing dependencies.
- **New dependency**: `dirs` crate for `home_dir()` in `config_dir.rs`. This is a lightweight, widely-used crate for cross-platform home directory resolution.
- **Commands are thin handlers**: The `fork_session` and `create_config_dir` commands follow the existing pattern — extract input, call service, shape response.
- **IPC wrappers**: All new frontend commands go through typed wrappers in `src/ipc/provider.ts`.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Rust Error Pattern | `docs/patterns/rust-error.rs` | Error enum pattern for `ConfigDirError` |
| Rust Trait Pattern | `docs/patterns/rust-trait.rs` | `fork()` method addition follows existing trait pattern |
| IPC Command Pattern | `docs/patterns/ipc-command.rs` | New command handler pattern |
| IPC Wrapper Pattern | `docs/patterns/ipc-wrapper.ts` | New frontend wrapper pattern |
| Vue Component Pattern | `docs/patterns/vue-component.vue` | ConfigDirPicker component |
| Vue Store Pattern | `docs/patterns/vue-store.ts` | Store extension pattern |
