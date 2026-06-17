# Design: PTY Terminal Core

## Technical Overview

This spec builds the Rust PTY subsystem mandated by ADR-016: a new `pty` domain that spawns interactive `claude` processes inside ConPTY pseudo-consoles, streams raw output to the frontend over per-pane binary `tauri::ipc::Channel`s with reader-side coalescing, accepts input/resize/pause/resume/kill through six thin Tauri commands, and guarantees Windows process-tree cleanup via per-pane Job Objects with drain-then-close ConPTY ordering.

The architecture follows the established core/features split. `core/pty/` holds the trait surface (`PtyManager`, `OutputSink`, `ExitNotifier`), wire types (`PaneId`, `SpawnConfig`, `ExitInfo`), and `PtyError`; it has zero Tauri dependency, so all logic remains testable via `cargo test -p claudius-core`. `features/pty/` holds the concrete implementation on upstream `portable-pty`: the `PaneRegistry` (the `PtyManager` implementation and pane bookkeeping table), the per-pane `PtySession` spawn/teardown engine, the coalescer, the Job Object FFI wrapper, and the claude command assembly that consumes the launch-environment module delivered by `20260610-headless-teardown`. `src-tauri` contributes only glue: `commands/pty.rs` (six thin handlers plus the `ChannelSink` and `TauriExitNotifier` adapters that implement the core traits over Tauri primitives), one event constant, and composition-root wiring in `lib.rs` that manages the registry as `Arc<dyn PtyManager>` and kills all panes on app exit.

Lifecycle exit notification uses a low-frequency Tauri event (`claudius:pty:exit`); the hot output path uses the per-pane Channel exclusively. All blocking PTY work runs on dedicated OS threads or `spawn_blocking` tasks that run to completion regardless of command-future cancellation, which is the backbone of the cancellation-safety story.

Roadmap estimate: ~13 SP.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| `20260610-headless-teardown` | Requirements approved; design/tasks pending; executes first (sequential, per founder ruling) | Delivers the extracted claude launch-environment module (`crates/claudius-core/src/shared/claude_launch.rs`, or `features/claude_launch/` if the shared litmus test fails), exposing env-var computation as data that `features/pty/launch.rs` applies to portable-pty's `CommandBuilder`. Also removes the headless provider stack (provider managed state, commands, exit hook) from `lib.rs`; this spec's `lib.rs` changes assume the post-teardown baseline. |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Embedded Terminal Architecture | `docs/adr/016-embedded-terminal-architecture.md` | Authoritative pivot decision: portable-pty, Job Objects, Channel transport, coalescing, flow control, launch env, drain-then-close; every locked choice this design implements |
| Terminal Pivot Roadmap | `docs/roadmaps/terminal-pivot/roadmap.md` | Feature 2 scope, ~13 SP, dependency ordering (teardown then pty-core then grid) |
| Terminal Pivot Domain Analysis | `docs/roadmaps/terminal-pivot/domain-analysis.md` | Entity/trait/command tables, file structure preview, output/input/resize/spawn data flows, cascade rules |
| Terminal Pivot Platform Inventory | `docs/roadmaps/terminal-pivot/platform-inventory.md` | Current-state snapshot: no PTY module exists, dependency gaps, test infrastructure constraints (`cargo test -p claudius` crash) |
| Coding Standards | `docs/standards.md` | Module boundaries, error code formula, trait-based DI, `#[instrument]` span naming, cancellation safety, unsafe policy, test conventions |
| Error Pattern | `docs/patterns/rust-error.rs` | Template followed by `PtyError` and the `CommandError` conversion |
| Trait Pattern | `docs/patterns/rust-trait.rs` | Template followed by `PtyManager`/`OutputSink`/`ExitNotifier` and their mocks |
| IPC Command Pattern | `docs/patterns/ipc-command.rs` | Template followed by the six `pty_*` handlers |
| Headless Teardown Requirements | `docs/specs/20260610-headless-teardown/requirements.md` | US-001 defines the launch module this spec consumes (builder-agnostic, data-shaped API) |
| Claudius User Data Directory | `docs/adr/011-claudius-user-data-directory.md` | Context only: layout persistence lands in terminal-grid, nothing here writes `~/.claudius/` |
| Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | Context only: explains why input bytes must reach the PTY unfiltered (`terminalFocus` flag is terminal-grid scope) |
| Claude Code Data Integration | `docs/adr/010-claude-code-data-integration.md` | Confirms the browser/JSONL surface is untouched by this spec |
| Tauri IPC guidance (events vs channels) | https://v2.tauri.app/concept/inter-process-communication/ | Justifies Channel for the hot path, events for lifecycle |
| ConPTY close deadlock | https://github.com/microsoft/terminal/issues/17688 | The pre-24H2 `ClosePseudoConsole` hang that drain-then-close avoids |
| portable-pty docs | https://docs.rs/portable-pty | Upstream API surface: `openpty`, `CommandBuilder`, `MasterPty`, `Child` |
| Reference implementation | https://github.com/Tnze/tauri-plugin-pty | Prior art for Tauri 2 + portable-pty wiring |

## Technical Approach

### Section 1: Module Layout and Trait Surface

New `pty` domain following the deterministic placement rules.

```
crates/claudius-core/src/core/pty/
  mod.rs          barrel: pub use of traits, types, error
  traits.rs       PtyManager, OutputSink, ExitNotifier
  types.rs        PaneId, SpawnConfig, ExitInfo
  error.rs        PtyError, pub type Result<T>

crates/claudius-core/src/features/pty/
  mod.rs          barrel
  registry.rs     PaneRegistry (implements PtyManager) + PaneEntry bookkeeping
  session.rs      PtySession: ConPTY spawn engine, thread wiring, teardown state machine
  coalescer.rs    coalescer loop, CoalesceConfig, tuning constants
  job_object.rs   JobObject FFI wrapper (module-level allow(unsafe_code))
  launch.rs       claude CommandBuilder assembly (consumes shared claude_launch)

src-tauri/src/commands/pty.rs   six thin handlers + ChannelSink + TauriExitNotifier
```

**Trait definitions (`core/pty/traits.rs`):**

```rust
#[async_trait]
pub trait PtyManager: Send + Sync {
    async fn spawn(&self, config: SpawnConfig, sink: Box<dyn OutputSink>) -> Result<PaneId>;
    async fn write(&self, pane_id: &PaneId, data: &[u8]) -> Result<()>;
    async fn resize(&self, pane_id: &PaneId, cols: u16, rows: u16) -> Result<()>;
    async fn kill(&self, pane_id: &PaneId) -> Result<()>;
    async fn pause(&self, pane_id: &PaneId) -> Result<()>;
    async fn resume(&self, pane_id: &PaneId) -> Result<()>;
    /// Tear down every pane (app shutdown). Infallible; logs per-pane failures.
    async fn kill_all(&self);
}

/// Destination for coalesced PTY output. Implemented in src-tauri as a
/// tauri::ipc::Channel wrapper (ChannelSink); claudius-core stays Tauri-free.
/// Sync (not async_trait): called from dedicated reader threads.
pub trait OutputSink: Send + Sync {
    /// Deliver one coalesced chunk of raw bytes.
    /// Returns false when the sink is closed; the reader loop must then stop.
    fn send(&self, chunk: Vec<u8>) -> bool;
}

/// Low-frequency lifecycle notification target. Implemented in src-tauri as
/// TauriExitNotifier emitting the claudius:pty:exit event.
pub trait ExitNotifier: Send + Sync {
    fn notify_exit(&self, info: ExitInfo);
}
```

**Key details:**
- `PtyManager` is `#[async_trait]` because commands dyn-dispatch it via `Arc<dyn PtyManager>` (standards: async_trait on core traits only). `OutputSink` and `ExitNotifier` are sync traits: they are invoked from plain OS threads, never awaited.
- `ExitNotifier` is an addition beyond the two traits named in R-007.1; the requirements left the exit mechanism to design, and constructor-injected trait DI (one notifier for all panes) matches the composition-root pattern better than per-spawn callbacks.
- The `PaneRegistry` (concrete struct in `features/pty/registry.rs`) implements `PtyManager` directly. It IS the registry the requirements describe: it owns the `PaneId -> PaneEntry` map and is installed as Tauri managed state. Putting it in claudius-core (rather than src-tauri) is what makes the pane bookkeeping unit-testable, since `cargo test -p claudius` crashes with STATUS_ENTRYPOINT_NOT_FOUND.
- Boundary check `! grep -rn "use crate::features" crates/claudius-core/src/core/` continues to pass; `core/pty/` imports only std, serde, specta, thiserror, uuid, async-trait.

### Section 2: Types and Wire Contract (pinned cross-spec)

All three types live in `core/pty/types.rs`, derive `Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type`, and use default serde field naming (snake_case on the wire, consistent with existing payloads). These shapes are the contract `20260610-terminal-grid` consumes verbatim.

```rust
/// Opaque pane identifier: a UUID v4 rendered as a String.
/// Newtype over String (not Uuid) per founder ruling: matches session-id
/// string conventions elsewhere and generates a plain `string` in TypeScript.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
pub struct PaneId(pub String);

impl PaneId {
    pub fn new() -> Self { Self(uuid::Uuid::new_v4().to_string()) }
}
// plus Default and Display impls (delegating to the inner String)

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct SpawnConfig {
    pub cwd: String,
    pub config_dir: Option<String>,
    pub resume_session_id: Option<String>,
    pub cols: u16,
    pub rows: u16,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct ExitInfo {
    pub pane_id: PaneId,
    pub exit_code: Option<i32>,
}
```

**Key details:**
- The frontend never passes raw argv or env. The backend assembles the `claude` command line (appending `--resume <id>` when `resume_session_id` is set) and the environment. `SpawnConfig` carries no extra internal fields; everything else is derived backend-side.
- `PaneId` lives in `core/pty/types.rs` per R-007.1 rather than `shared/id.rs`. The shared/id.rs IDs wrap `Uuid`; `PaneId` wraps `String` per founder ruling, and keeping it inside the pty domain barrel matches the approved requirement text. Recorded as Key Decision 3.
- Generated TypeScript: `PaneId = string`, `SpawnConfig { cwd: string; config_dir: string | null; resume_session_id: string | null; cols: number; rows: number }`, `ExitInfo { pane_id: PaneId; exit_code: number | null }`.
- `ExitInfo` doubles as the `claudius:pty:exit` event payload, exactly the founder-pinned shape `{ pane_id, exit_code: Option<i32> }`. An unavailable exit code (wait error) is `None`.

### Section 3: Error Model

`core/pty/error.rs`, per the rust-error pattern:

```rust
#[derive(Debug, Error)]
pub enum PtyError {
    #[error("failed to spawn claude in {cwd}: {reason}")]
    SpawnFailed { cwd: String, reason: String },

    #[error("pane not found: {pane_id}")]
    PaneNotFound { pane_id: PaneId },

    #[error("invalid terminal dimensions: {cols}x{rows}")]
    InvalidDimensions { cols: u16, rows: u16 },

    #[error("write to pane {pane_id} failed: {source}")]
    WriteFailed { pane_id: PaneId, source: std::io::Error },

    #[error("resize of pane {pane_id} failed: {reason}")]
    ResizeFailed { pane_id: PaneId, reason: String },

    #[error("kill of pane {pane_id} failed: {reason}")]
    KillFailed { pane_id: PaneId, reason: String },

    #[error("internal pty error: {context}")]
    Internal { context: String },
}

pub type Result<T> = std::result::Result<T, PtyError>;
```

`From<PtyError> for CommandError` is added to `crates/claudius-core/src/commands/error.rs` (the established home of all such conversions), with codes per the formula:

| Variant | Code | Redaction |
|---------|------|-----------|
| `SpawnFailed` | `PTY_SPAWN_FAILED` | Message keeps cwd and a human reason; portable-pty internals are not echoed verbatim, `details: None` |
| `PaneNotFound` | `PTY_PANE_NOT_FOUND` | Includes pane id (stable code per R-003.3) |
| `InvalidDimensions` | `PTY_INVALID_DIMENSIONS` | Includes cols/rows |
| `WriteFailed` | `PTY_WRITE_FAILED` | Generic message; the io::Error detail goes to the log only |
| `ResizeFailed` | `PTY_RESIZE_FAILED` | Generic message |
| `KillFailed` | `PTY_KILL_FAILED` | Generic message |
| `Internal` | `INTERNAL_ERROR` | Fully redacted (wraps windows-crate and other external failures), satisfying R-007.2's redaction clause |

portable-pty surfaces `anyhow::Error`; those are converted with `.map_err()` into `SpawnFailed`/`ResizeFailed`/`Internal` with context strings, never `#[from]` (no clean 1:1 mapping, and anyhow must not leak into domain enums).

### Section 4: Spawn Path

`PaneRegistry::spawn` validates, then delegates the blocking work to `tokio::task::spawn_blocking`:

1. **Validate:** `cols == 0 || rows == 0` returns `InvalidDimensions` before any FFI. A nonexistent `cwd` fails fast with `SpawnFailed` (explicit `Path::is_dir` check; clearer than the ConPTY error).
2. **Assemble the command** (`features/pty/launch.rs`): `build_claude_command(&SpawnConfig) -> CommandBuilder`.
   - argv: `claude`, plus `--resume <resume_session_id>` when set. No `-p`, no `--output-format`.
   - cwd: `SpawnConfig.cwd`.
   - env: build a `ClaudeLaunchSpec` whose `extra_env` carries the PTY-specific `("CLAUDE_CODE_NO_FLICKER", "1")` (fullscreen/alt-screen renderer per ADR-016; `extra_env` is the field headless-teardown's Key Decision 3 built for exactly this), then apply the data returned by `prepare_launch_env` (`shared/claude_launch`): remove `CLAUDECODE`, remove `ANTHROPIC_API_KEY`, set `CLAUDE_CONFIG_DIR` if and only if `config_dir` is provided, set `CLAUDE_CODE_NO_FLICKER=1`. The launch module exposes env mutations as data (set/remove lists), so applying them to portable-pty's `CommandBuilder` is a trivial loop; `launch.rs` owns that loop and adds nothing after it.
3. **Open the ConPTY:** `native_pty_system().openpty(PtySize { rows, cols, .. })` via upstream portable-pty (Key Decision 2: no fork for the MVP).
4. **Spawn the child:** `pair.slave.spawn_command(cmd)`, then drop the slave (standard portable-pty hygiene).
5. **Create and assign the Job Object** (`features/pty/job_object.rs`): `CreateJobObjectW`, `SetInformationJobObject(JobObjectExtendedLimitInformation)` with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, then `OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, pid)` + `AssignProcessToJobObject`. Assignment happens immediately after spawn, before the reader threads start, minimizing the window in which the child could fork un-jailed grandchildren (see Risks).
6. **Start the per-pane threads** (Section 5) and construct the `PaneEntry`.
7. **Register:** insert into the pane map as the single final step. The map insert is one sync mutex operation on a fully-constructed entry, so there is never a half-registered pane (R-007.7).

**Failure cleanup (R-001.6):** steps 3 through 6 build into drop-guarded locals (the `JobObject` wrapper closes its handle on drop, which kills anything already assigned; the pty pair closes on drop; threads are only started last). Any `?` early-return therefore leaves no registry entry, no Job Object handle, no conhost, and no threads.

**Concurrency (R-001.7):** `PaneId::new()` is UUID v4; each spawn builds an independent `PtySession`; the map insert asserts no existing key (debug assertion, practically impossible collision).

### Section 5: Output Path (Reader, Coalescer, Channel)

Three dedicated OS threads per pane (named `pty-read-<id8>`, `pty-coalesce-<id8>`, `pty-wait-<id8>`, where `<id8>` is the PaneId prefix):

```
ConPTY output pipe
  -> raw reader thread: wait_while_paused(); blocking read into 8 KB buf;
     push Vec<u8> into std::sync::mpsc::sync_channel (bounded, 16 slots)
  -> coalescer thread: recv_timeout against the window deadline; accumulate
     until COALESCE_MAX_BYTES or COALESCE_WINDOW elapses; flush to OutputSink
  -> ChannelSink (src-tauri): channel.send(InvokeResponseBody::Raw(bytes))
  -> frontend Channel onmessage (ArrayBuffer) -> xterm.write (terminal-grid)
```

**Coalescer (`features/pty/coalescer.rs`):**

```rust
/// Tuning constants. Single source of truth; adjust here after profiling.
/// Window: how long a flush may wait for more bytes once the first byte
/// of a batch arrives. Max: hard cap per Channel message.
pub const COALESCE_WINDOW: Duration = Duration::from_millis(4);
pub const COALESCE_MAX_BYTES: usize = 64 * 1024;
```

- Algorithm: on receiving the first fragment of a batch, arm a deadline of `now + COALESCE_WINDOW`. Keep `recv_timeout(remaining)` and appending until the deadline fires, the accumulated length reaches `COALESCE_MAX_BYTES` (flush immediately; excess bytes start the next batch), or the channel disconnects (flush whatever is pending, then exit). A lone small write therefore waits at most one window (R-002.2).
- Bytes are appended verbatim: no UTF-8 validation, no re-encoding, order preserved (R-002.4). Chunk boundaries may split escape sequences and multi-byte codepoints; that is fine, xterm.js reassembles.
- The loop runs as a free function `run_coalescer(rx: Receiver<Vec<u8>>, sink: &dyn OutputSink, cfg: CoalesceConfig) -> CoalesceStats` so unit tests drive it with plain std channels and a `MockOutputSink`, no PTY involved. `CoalesceConfig` defaults to the constants; tests shrink the window.
- `sink.send()` returning false (Channel closed, webview navigated or pane component destroyed) exits the loop cleanly; dropping the receiver makes the raw reader's next `send` fail, which exits the reader (R-002.5). No panics, no spinning.
- `CoalesceStats` (chunks flushed, bytes total, flushes by cause) is logged at `debug` when the thread exits (R-007.5 coalescer statistics).

**Why two threads:** a blocking `Read` cannot honor a time window single-threaded on Windows pipes without overlapped I/O. The bounded `sync_channel` (16 slots x at most 8 KB reads = at most 128 KB in flight) gives natural backpressure between the threads, and pausing the raw reader (not the coalescer) keeps backpressure in the OS pipe where it belongs (Section 6).

**ChannelSink (src-tauri, in `commands/pty.rs`, following the `TauriEmitter` precedent in `commands/startup.rs`):** wraps `tauri::ipc::Channel<InvokeResponseBody>`, sends `InvokeResponseBody::Raw(chunk)` (binary, zero base64), maps a send error to `false` once and remembers closed state. No PTY output ever touches the Tauri event system (R-002.1).

### Section 6: Flow Control (pause/resume)

Per-pane `PaneControl` shared with the threads:

```rust
struct PaneControl {
    /// paused flag + wakeup, owned by the raw reader's gate.
    gate: (std::sync::Mutex<GateState>, std::sync::Condvar),
    /// set once teardown is claimed; readers switch to unconditional drain.
    draining: AtomicBool,
    /// teardown ownership token (see Section 8).
    teardown_claimed: AtomicBool,
}
enum GateState { Running, Paused }
```

- `pty_pause`: sets `GateState::Paused`. The raw reader finishes its in-flight `read` and chunk push, then blocks on the condvar before the next read (R-004.1). Unconsumed output backs up in the ConPTY pipe; when the pipe fills, the child blocks on write, which is exactly the intended backpressure.
- `pty_resume`: sets `GateState::Running` and `notify_all`. Nothing was dropped or reordered because nothing was read while paused (R-004.2).
- Both are idempotent no-ops when already in the requested state, returning `Ok` (R-004.3). They are pure flag operations (no blocking work), executed inline in the async method; the gate mutex is std::sync and never held across an await.
- Every transition logs `debug!(pane_id = %id, paused = <bool>, "pane flow control transition")` and the current state is readable from the `PaneEntry` (R-004.4).
- Teardown sets `draining` and notifies the condvar; the gate condition is `Paused && !draining`, so a paused pane can never deadlock a kill (a paused reader would otherwise stall `ClosePseudoConsole` on pre-24H2 forever).

### Section 7: Input and Resize

- **Write:** `PaneRegistry::write` resolves the entry (sync map lock, released immediately), clones the `Arc` of the pane's writer (`std::sync::Mutex<Box<dyn Write + Send>>`, obtained once from `master.take_writer()` at spawn), and performs `write_all` + `flush` inside `spawn_blocking` (a full ConPTY input buffer must not stall an async executor thread). Bytes pass through unmodified; the command receives a `String` and writes its UTF-8 bytes, which is byte-identical to what a real terminal delivers for xterm.js `onData` strings, including ESC-prefixed control sequences and multi-byte paste content (R-003.1). Input bytes are never logged at any level (they can contain secrets).
- **Resize:** validate `cols/rows != 0` first (`InvalidDimensions`, R-003.4), then `master.resize(PtySize { rows, cols, .. })` inside `spawn_blocking`; portable-pty calls `ResizePseudoConsole`, the child receives the standard window-size change and repaints (R-003.2). The master handle lives behind its own `std::sync::Mutex<Option<Box<dyn MasterPty + Send>>>` in the entry (`Option` so teardown can take it).
- Unknown `PaneId` on any of write/resize/kill/pause/resume returns `PaneNotFound` -> `PTY_PANE_NOT_FOUND` (R-003.3).
- Repaint quality note: without the `PSEUDOCONSOLE_RESIZE_QUIRK` creation flag (deferred, Key Decision 2), ConPTY may synthesize an extra repaint per resize. The terminal-grid debounced fit (~75 ms) is the first-line mitigation; the flag patch is the documented follow-up if artifacts remain unacceptable.

### Section 8: Teardown, Kill, and Exit Detection

One teardown routine serves all four triggers (user `pty_kill`, child self-exit, `kill_all` at app shutdown, `PaneRegistry` drop backstop). First caller to swap `teardown_claimed` from false to true runs it; later callers return immediately (this is what makes double-kill and the kill-vs-self-exit race safe).

**Teardown sequence (drain-then-close, R-005.2):**
1. Set `draining = true`, notify the gate condvar (force-resumes a paused reader into drain mode).
2. Close the Job Object handle (`CloseHandle`). `KILL_ON_JOB_CLOSE` terminates the entire tree: the `claude` Node parent and every descendant, including any the child spawned itself (R-005.1). For a self-exited child this is a no-op for the parent and a sweep for stragglers.
3. Take and drop the `MasterPty` (`ClosePseudoConsole`). The raw reader is draining concurrently, so the documented pre-24H2 deadlock (close blocks until the output pipe is drained) cannot occur; the conhost/OpenConsole owned by the pseudo-console exits with it (R-005.3).
4. The reader hits EOF or `ERROR_BROKEN_PIPE`, pushes its final bytes, and exits; the coalescer flushes the final chunk to the sink and exits. Join both with a 5-second cap each; on timeout, detach and `warn!` (bounded, single-digit-seconds teardown, R-005.2).
5. Drop the sink. The Channel sender drops, so the frontend observes end-of-stream (R-005.6).
6. **Self-exit trigger only:** call `ExitNotifier::notify_exit(ExitInfo)`. This happens strictly after step 4's final flush, so the frontend never receives output for a pane it marked exited (R-006.3). Explicit `pty_kill` and shutdown do not emit the event: the frontend initiated those and the uniform rule "exit event means the child ended on its own" keeps the terminal-grid state machine simple.
7. Remove the registry entry (for `pty_kill`, the entry is removed at claim time instead, so concurrent commands fail fast with `PaneNotFound`).

**Trigger specifics:**
- `pty_kill`: claims the token, removes the entry, runs teardown in `spawn_blocking`, awaits the join handle. If the child already exited but the waiter has not finished cleanup, the claim race resolves to exactly one runner and `pty_kill` returns `Ok` either way (R-005.4 idempotence with respect to child state). After self-exit cleanup completed, the entry is gone and `pty_kill` returns `PaneNotFound`, consistent with R-006.4's "subsequent commands return a typed error".
- **Self-exit (R-006.1):** the waiter thread blocks on `child.wait()` (process-handle wait, never reader EOF, which portable-pty may simply not deliver on Windows). On return it records `ExitInfo { pane_id, exit_code: status.exit_code() as i32 }` (or `None` if wait errored), claims the token, and runs teardown inline on its own thread, ending with the notify and registry removal (R-006.4).
- `kill_all` (wired to `tauri::RunEvent::Exit` in `lib.rs`, replacing the removed provider `shutdown_all` hook): snapshots all entries, claims and tears each down on parallel threads, joins with the same bounded timeouts. No orphaned `claude`, `node`, `conhost`, or `OpenConsole` survives app exit (R-005.5).
- `impl Drop for PaneRegistry` is the backstop for abnormal paths: it closes every remaining Job Object handle (tree kill) and drops masters; reader threads still alive keep draining through the close. Field order in `PaneEntry` is declared job-object-first so derived drop order matches the teardown order.

### Section 9: Commands, Events, and Type Generation

**Six thin handlers in `src-tauri/src/commands/pty.rs`** (extract input -> call `Arc<dyn PtyManager>` -> map error; zero business logic). Exact public signatures, the contract terminal-grid consumes:

```rust
#[tauri::command]
#[specta::specta]
#[instrument(name = "cmd::pty_spawn", skip(pty, on_output),
             fields(cwd = %config.cwd, cols = config.cols, rows = config.rows,
                    has_config_dir = config.config_dir.is_some(),
                    resume = config.resume_session_id.is_some()))]
pub async fn pty_spawn(
    config: SpawnConfig,
    on_output: Channel<InvokeResponseBody>,
    pty: State<'_, Arc<dyn PtyManager>>,
) -> Result<PaneId, CommandError>;

pub async fn pty_write(pane_id: PaneId, data: String, pty: State<'_, Arc<dyn PtyManager>>)
    -> Result<(), CommandError>;

pub async fn pty_resize(pane_id: PaneId, cols: u16, rows: u16, pty: State<'_, Arc<dyn PtyManager>>)
    -> Result<(), CommandError>;

pub async fn pty_kill(pane_id: PaneId, pty: State<'_, Arc<dyn PtyManager>>)
    -> Result<(), CommandError>;

pub async fn pty_pause(pane_id: PaneId, pty: State<'_, Arc<dyn PtyManager>>)
    -> Result<(), CommandError>;

pub async fn pty_resume(pane_id: PaneId, pty: State<'_, Arc<dyn PtyManager>>)
    -> Result<(), CommandError>;
```

`pty_spawn` wraps the channel in `ChannelSink` and delegates; all six map `PtyError -> CommandError` via the `From` impl.

**Event:** one new constant in `src-tauri/src/events/mod.rs`:

```rust
/// Emitted when a pane's claude process exits on its own (not via pty_kill).
/// Payload: ExitInfo { pane_id: String, exit_code: Option<i32> }.
pub const PTY_EXIT: &str = "claudius:pty:exit";
```

`TauriExitNotifier` (also in `commands/pty.rs`) holds an `AppHandle` and implements `ExitNotifier` by emitting `PTY_EXIT` with the `ExitInfo` payload. Lifecycle events are low-frequency, so the event system is appropriate; only the output data path uses the Channel (founder ruling 1, R-006.2).

**Composition root (`lib.rs`):**
- In `setup()` (where the `AppHandle` exists, following the `StartupOrchestrator` precedent): construct `TauriExitNotifier`, then `PaneRegistry::new(Arc<dyn ExitNotifier>)`, then `app.manage::<Arc<dyn PtyManager>>(registry)`. Setup runs before any command can fire, so `State` resolution is safe.
- Register the six commands in the `tauri::generate_handler![...]` list (the central registration point) and in the `collect_commands![...]` list of the `export_typescript_bindings` test in `commands/mod.rs`.
- In the `run` callback, on `tauri::RunEvent::Exit`: resolve the managed `Arc<dyn PtyManager>` from the app handle and `block_on(manager.kill_all())`, mirroring the pattern the provider `shutdown_all` hook used before teardown.

**Type generation (R-007.4):** `PaneId`, `SpawnConfig`, and `ExitInfo` derive `specta::Type` and surface in `src/types/generated/bindings.ts`. Known risk: `Channel<InvokeResponseBody>` may not satisfy tauri-specta's export bounds. The current `bindings.ts` is already a partially hand-maintained mirror (its own header says so) and the existing `collect_commands` list is already partial, so the fallback is established practice: exclude `pty_spawn` from `collect_commands`, register the three payload types explicitly (tauri-specta `Builder::typ::<T>()`) or mirror them by hand, and keep `pty_spawn` registered in `generate_handler` regardless. The frontend wrapper (terminal-grid's `src/ipc/pty.ts`) owns the channel typing either way; raw `invoke()` outside `src/ipc/` stays forbidden.

### Section 10: Observability

Structured `tracing` at every boundary (R-007.5). Summary of the logging plan:

| Site | Level | Fields |
|------|-------|--------|
| Command entry (all six) | span | `cmd::pty_*` name, `pane_id` (or spawn fields above), `skip(pty, on_output)` |
| Spawn success | info | `pane_id`, `pid`, `cwd`, `has_config_dir`, `resume`, `cols`, `rows` |
| Launch env application | debug | which vars set/removed (names only, never values), delegated to the claude_launch module's own debug log plus a `launch.rs` summary |
| Spawn failure | warn | `error = %e`, `cwd` |
| Resize | debug | `pane_id`, `cols`, `rows` |
| Pause/resume transition | debug | `pane_id`, `paused` (every transition, R-004.4) |
| Kill | info | `pane_id`, `duration_ms` |
| Reader/coalescer thread start | debug | `pane_id` |
| Reader/coalescer thread exit | debug | `pane_id`, `bytes_total`, `chunks`, flush-cause counts (coalescer stats) |
| Child exit (waiter) | info | `pane_id`, `exit_code` |
| Teardown join timeout | warn | `pane_id`, which thread detached |
| Job Object failures | error | `pane_id`, `error = %e` |

Never logged: PTY input bytes, PTY output bytes, env var values. Logs flow to `~/.claudius/logs/` via the existing tracing pipeline; nothing new is needed there.

### Section 11: Unsafe Policy and Cancellation Safety

**Unsafe (R-007.6):** `#[deny(unsafe_code)]` stays at both crate roots. Exactly one module opts out:

```rust
// features/pty/job_object.rs
// Justification: the windows crate exposes Job Object and process APIs as
// unsafe extern functions; no safe wrapper exists for
// CreateJobObjectW / SetInformationJobObject / AssignProcessToJobObject.
#![allow(unsafe_code)]
```

Every `unsafe` block carries a `// SAFETY:` comment (valid handle provenance, struct zero-initialization for `JOBOBJECT_EXTENDED_LIMIT_INFORMATION`, handle closed exactly once via the `Drop` impl). The `JobObject` wrapper needs `unsafe impl Send` with a SAFETY comment (kernel object handles are not thread-affine). The module exposes a fully safe API: `JobObject::new_kill_on_close() -> Result<JobObject>`, `assign_pid(u32) -> Result<()>`, `Drop` closes the handle. Non-Windows targets get a `#[cfg(not(windows))]` no-op stub so `cargo check` stays green cross-platform; only Windows is built and supported this milestone.

**Cancellation safety (R-007.7):** Tauri commands can be dropped by the frontend at any time. The design rule: every multi-step mutation runs inside a `spawn_blocking` task (or a dedicated thread) that runs to completion whether or not the command future survives; the async methods only await `JoinHandle`s. Consequences, documented with `// Cancellation:` comments:
- Dropped `pty_spawn`: the blocking task still finishes and registers a fully healthy pane; the frontend just never learns the `PaneId`. The registry is consistent (no half-registered pane); the orphan is reaped by `kill_all` at shutdown. Accepted: there is no user-facing path that cancels a spawn.
- Dropped `pty_kill`: teardown completes anyway; the entry was removed at claim time.
- Locks: the pane map is `std::sync::Mutex<HashMap<PaneId, Arc<PaneEntry>>>` with strictly synchronous, short critical sections, never held across an await (standards-sanctioned). Per-pane writer and master mutexes are likewise std::sync and only locked inside blocking contexts. `tokio::sync::Mutex` is reserved for any future section that genuinely must hold across an await; none exists in this design, which satisfies the spirit and letter of the rule.

### Section 12: Requirements Coverage

| Requirement | Where addressed |
|-------------|-----------------|
| R-001.1 .. R-001.3, R-001.5 .. R-001.7 | Sections 4, 9 (spawn path, launch assembly, Job Object, registry, failure cleanup, command signature) |
| R-001.4 (ConPTY creation flags) | Deferred by founder ruling; Key Decision 2 records the follow-up design (upstream crate now, flag fork only if debounced resize proves insufficient). The flag-selection unit test ships with that follow-up, not this spec. |
| R-002.1 .. R-002.5 | Section 5 (Channel-only output, coalescer, OutputSink, binary passthrough, closed-sink handling) |
| R-003.1 .. R-003.4 | Section 7 (write/resize, PaneNotFound, dimension validation) |
| R-004.1 .. R-004.4 | Section 6 (gate, idempotence, logging) |
| R-005.1 .. R-005.6 | Section 8 (Job Object close, drain-then-close, bounded teardown, kill_all, Drop backstop, channel close) |
| R-006.1 .. R-006.4 | Section 8 (waiter thread wait(), flush-before-notify, event payload, post-exit errors) |
| R-007.1 .. R-007.7 | Sections 1, 3, 9, 10, 11 (module layout, error codes, thin commands + specta, generated types, tracing, unsafe, cancellation) |

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `crates/claudius-core/src/core/pty/mod.rs` | Create | Barrel: re-export traits, types, error |
| `crates/claudius-core/src/core/pty/traits.rs` | Create | `PtyManager` (`#[async_trait]`), `OutputSink`, `ExitNotifier`; `MockPtyManager`/`MockOutputSink`/`MockExitNotifier` test doubles behind `#[cfg(test)]` in a `testutil` submodule shared across the feature's tests |
| `crates/claudius-core/src/core/pty/types.rs` | Create | `PaneId`, `SpawnConfig`, `ExitInfo` with serde + specta derives; co-located serde round-trip tests |
| `crates/claudius-core/src/core/pty/error.rs` | Create | `PtyError` (thiserror) + `pub type Result<T>` |
| `crates/claudius-core/src/features/pty/mod.rs` | Create | Barrel: `PaneRegistry`, coalescer constants, launch helper |
| `crates/claudius-core/src/features/pty/registry.rs` | Create | `PaneRegistry` (implements `PtyManager`), `PaneEntry`, `PaneControl`, pane map bookkeeping, `kill_all`, `Drop` backstop; co-located bookkeeping tests with stub entries |
| `crates/claudius-core/src/features/pty/session.rs` | Create | `PtySession` spawn engine (openpty, spawn, job assign, thread start), teardown state machine, waiter thread; takes an arbitrary `CommandBuilder` so integration tests can drive `cmd.exe` |
| `crates/claudius-core/src/features/pty/coalescer.rs` | Create | `COALESCE_WINDOW` / `COALESCE_MAX_BYTES` constants, `CoalesceConfig`, `run_coalescer` loop, `CoalesceStats`; co-located unit tests |
| `crates/claudius-core/src/features/pty/job_object.rs` | Create | `JobObject` safe wrapper over windows-crate FFI; module-level `#[allow(unsafe_code)]` with justification and SAFETY comments; `#[cfg(not(windows))]` stub |
| `crates/claudius-core/src/features/pty/launch.rs` | Create | `build_claude_command(&SpawnConfig) -> CommandBuilder`: argv (`--resume` conditional), cwd, claude_launch env data application (`CLAUDE_CODE_NO_FLICKER=1` injected via `ClaudeLaunchSpec.extra_env`); co-located env-rule tests |
| `crates/claudius-core/tests/pty_integration.rs` | Create | Windows-gated integration suite: cmd.exe spawn/output/kill smoke, Job Object grandchild tree kill, exit detection via wait, pause/resume byte integrity, bounded teardown timing, conhost enumeration |
| `crates/claudius-core/tests/common/mod.rs` | Create | Shared integration helpers: `KillOnDrop` Job Object guard, child-process enumeration via Toolhelp snapshot, deterministic-output command builders |
| `crates/claudius-core/src/core/mod.rs` | Modify | Add `pub mod pty;` plus barrel re-exports (`PtyManager`, `OutputSink`, `ExitNotifier`, `PaneId`, `SpawnConfig`, `ExitInfo`, `PtyError`) |
| `crates/claudius-core/src/features/mod.rs` | Modify | Add `pub mod pty;` |
| `crates/claudius-core/src/commands/error.rs` | Modify | Add `From<PtyError> for CommandError` with the code table from Section 3; co-located mapping/redaction tests |
| `crates/claudius-core/Cargo.toml` | Modify | Add `portable-pty = "0.9"` (crates.io, pin latest at implementation) and `windows = { version = "0.61", features = ["Win32_Foundation", "Win32_System_JobObjects", "Win32_System_Threading"] }`; dev-only extra feature `Win32_System_Diagnostics_ToolHelp` for test process enumeration |
| `src-tauri/src/commands/pty.rs` | Create | Six thin handlers (signatures in Section 9), `ChannelSink: OutputSink`, `TauriExitNotifier: ExitNotifier` |
| `src-tauri/src/commands/mod.rs` | Modify | `pub mod pty;`; add the six commands to the `export_typescript_bindings` `collect_commands![...]` list (with the `pty_spawn` channel-export fallback from Section 9 if needed) |
| `src-tauri/src/events/mod.rs` | Modify | Add `PTY_EXIT` constant (`claudius:pty:exit`) |
| `src-tauri/src/lib.rs` | Modify | Setup-phase construction of `TauriExitNotifier` + `PaneRegistry`, `app.manage::<Arc<dyn PtyManager>>`, six entries in `generate_handler!`, `kill_all` on `RunEvent::Exit` (assumes post-teardown lib.rs baseline) |
| `src/types/generated/bindings.ts` | Modify | Regenerated (or hand-mirrored per current practice) to include `PaneId`, `SpawnConfig`, `ExitInfo`; machine-written content, no manual edits beyond the established mirror process |

No changes to: root `Cargo.toml` (workspace members unchanged), `package.json` (no frontend deps; xterm.js belongs to terminal-grid), `tauri.conf.json`, `src/ipc/` (terminal-grid creates `src/ipc/pty.ts`).

## Data Model Changes

None. No database schema, no `~/.claudius/` files (layout persistence is terminal-grid scope per ADR-011). All pane state is in-memory and dies with the app.

## API Changes

New IPC surface (full contract for terminal-grid):

| Command | Input | Output | Errors (codes) |
|---------|-------|--------|----------------|
| `pty_spawn` | `config: SpawnConfig`, `on_output: Channel<InvokeResponseBody>` | `PaneId` | `PTY_SPAWN_FAILED`, `PTY_INVALID_DIMENSIONS`, `INTERNAL_ERROR` |
| `pty_write` | `pane_id: PaneId`, `data: String` | `()` | `PTY_PANE_NOT_FOUND`, `PTY_WRITE_FAILED` |
| `pty_resize` | `pane_id: PaneId`, `cols: u16`, `rows: u16` | `()` | `PTY_PANE_NOT_FOUND`, `PTY_INVALID_DIMENSIONS`, `PTY_RESIZE_FAILED` |
| `pty_kill` | `pane_id: PaneId` | `()` | `PTY_PANE_NOT_FOUND`, `PTY_KILL_FAILED` |
| `pty_pause` | `pane_id: PaneId` | `()` | `PTY_PANE_NOT_FOUND` |
| `pty_resume` | `pane_id: PaneId` | `()` | `PTY_PANE_NOT_FOUND` |

Channel messages: raw binary chunks (`InvokeResponseBody::Raw`), at most `COALESCE_MAX_BYTES` (64 KB) each; frontend receives `ArrayBuffer` per message. The channel closes (no further messages) after kill or exit teardown.

New event: `claudius:pty:exit`, payload `ExitInfo { pane_id: string, exit_code: number | null }`. Emitted exactly once per pane, only for self-exit (never for `pty_kill` or app shutdown).

TypeScript shapes (generated): `PaneId = string`; `SpawnConfig { cwd: string; config_dir: string | null; resume_session_id: string | null; cols: number; rows: number }`; `ExitInfo { pane_id: PaneId; exit_code: number | null }`.

## Test Strategy

All Rust tests run with `cargo test -p claudius-core`, never `-p claudius`. Unit tests are co-located `#[cfg(test)] mod tests`; integration tests live in `crates/claudius-core/tests/` and are `#[cfg(windows)]`-gated. Hand-written test doubles only, no mock frameworks.

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `features/pty/launch.rs` | co-located | `CLAUDE_CODE_NO_FLICKER=1` set; `CLAUDECODE` and `ANTHROPIC_API_KEY` removed (via claude_launch data); `CLAUDE_CONFIG_DIR` set iff `config_dir` provided; cwd applied to `CommandBuilder`; `--resume <id>` present iff `resume_session_id` set, absent otherwise; base argv is plain `claude` with no `-p`/`--output-format` |
| `features/pty/coalescer.rs` | co-located | Byte-cap flush at 64 KB; window flush with shrunken test window; lone small write delayed at most one window; order preservation and verbatim binary passthrough across chunk boundaries (escape sequence split across fragments reassembles byte-identical); closed `MockOutputSink` terminates the loop; disconnect flushes pending bytes; `CoalesceStats` counts correct |
| `features/pty/registry.rs` | co-located | Insert/lookup/remove with stub entries; distinct UUID v4 ids across concurrent spawns; `PaneNotFound` for unknown ids on all five pane operations; idempotent pause/pause and resume/resume; double-kill: second call gets `PaneNotFound`; `kill_all` empties the map; dimension validation (`cols == 0`, `rows == 0`) at spawn and resize |
| `core/pty/types.rs` | co-located | `PaneId` serde round-trip (serializes as plain string), uniqueness, Display; `SpawnConfig` round-trip with `None`/`Some` optionals; `ExitInfo` round-trip with `null` exit code |
| `core/pty/error.rs` + `commands/error.rs` | co-located in `commands/error.rs` | Every `PtyError` variant maps to its table code; `Internal` redacts to `INTERNAL_ERROR` with generic message and `details: None`; `WriteFailed` message excludes io::Error internals; every variant has at least one triggering test |
| `core/pty/traits.rs` | co-located | Mock conformance smoke (MockPtyManager spawn returns distinct ids, errors propagate) so downstream consumers have a verified double |

### Integration Tests (`crates/claudius-core/tests/pty_integration.rs`)

| Scenario | What it proves |
|----------|----------------|
| Spawn `cmd.exe /c echo marker` under ConPTY via `PtySession` with a recording sink; assert marker bytes arrive; kill; assert teardown completes under 5 s | Requirements R-001/R-002/R-005 end-to-end on the real ConPTY path (the `PtySession` engine accepts an arbitrary `CommandBuilder`; `claude` itself is never spawned in tests) |
| Spawn a cmd.exe that starts a background child (`ping`-based long-runner) plus its own long-runner; capture both PIDs; close the Job Object; assert neither PID survives | R-005.1 tree kill including grandchildren |
| After kill, enumerate child processes of the test process via Toolhelp snapshot; assert no `conhost.exe`/`OpenConsole.exe` associated with the pane remains | R-005.3 (skipped with a log line where enumeration is not feasible) |
| Spawn `cmd.exe /c exit 7`; assert the waiter delivers `ExitInfo { exit_code: Some(7) }` to a `MockExitNotifier` via process wait, with all sink bytes flushed before the notify, and that post-exit write/resize return `PaneNotFound` | R-006.1 .. R-006.4 |
| Spawn a deterministic byte producer; pause mid-stream; assert no sink messages while paused; resume; assert total delivered bytes equal expected, in order | R-004.1/R-004.2 |
| Intentionally failing spawn (nonexistent cwd); assert `SpawnFailed`, empty registry, no job handle leak | R-001.6 |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `MockOutputSink` | `core/pty/traits.rs` `#[cfg(test)] testutil` | Records chunks; flips to closed on demand; used by coalescer and session tests |
| `MockExitNotifier` | same | Captures `ExitInfo` notifications with ordering relative to sink flushes |
| `MockPtyManager` | same | Canned-response manager for future consumers and trait-conformance tests |
| `KillOnDrop` guard | `crates/claudius-core/tests/common/mod.rs` | Wraps test-spawned panes/jobs; closes the Job Object on drop so a red test never litters the machine with consoles |
| Process enumeration | `crates/claudius-core/tests/common/mod.rs` | Toolhelp32 snapshot walk (dev-only windows feature) to find surviving children/conhost by parent PID and image name |

No additions to `src/test/factories.ts`: this spec has zero frontend test surface (terminal-grid owns that).

### What NOT to Test

- The six command handler bodies in `src-tauri`: one-line delegations with no logic, and `cargo test -p claudius` crashes (STATUS_ENTRYPOINT_NOT_FOUND). All testable logic (validation, bookkeeping, error mapping) lives in claudius-core where it is tested; handlers are covered by `cargo tauri dev` smoke and terminal-grid's E2E work.
- `ChannelSink` / `TauriExitNotifier`: trivial Tauri glue over tested traits; verified at app smoke level.
- Spawning the real `claude` binary: requires login and burns subscription usage; integration tests use `cmd.exe` only (per requirements Out of Scope).
- Pre-24H2 `ClosePseudoConsole` deadlock reproduction: cannot simulate an OS version in tests; the drain-then-close ordering is enforced by design and the bounded-teardown timing assertion catches regressions indirectly.
- ConPTY creation-flag selection (`RESIZE_QUIRK`/`PASSTHROUGH_MODE`): deferred with the fork follow-up (Key Decision 2); its unit test ships with that follow-up.
- Barrels, the `PTY_EXIT` constant, generated `bindings.ts`.

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Exit notification mechanism | Tauri event `claudius:pty:exit`, payload `ExitInfo { pane_id, exit_code: Option<i32> }`, emitted only on self-exit | Terminal sentinel message on the pane's output Channel; emitting on every teardown | Founder ruling. Lifecycle events are low-frequency, so the event system is appropriate; a sentinel in the byte stream would pollute the binary contract. Only the output data path uses the Channel. Kill/shutdown skip the event because the frontend initiated them. |
| 2 | portable-pty dependency strategy | Upstream `portable-pty` from crates.io for the MVP; the modern ConPTY creation-flag patch (`PSEUDOCONSOLE_RESIZE_QUIRK` always, `PSEUDOCONSOLE_PASSTHROUGH_MODE` gated on Win11 22H2+, build 22621 or later, detected via `RtlGetVersion`-style version query; `WIN32_INPUT_MODE` never) is a documented follow-up via a `[patch.crates-io]` git fork or vendored copy (the portable-pty-psmux approach), applied only if resize artifacts prove unacceptable after terminal-grid's debounced-resize mitigation | (a) Fork/vendor immediately with the flags (R-001.4 as written); (b) vendored in-repo copy with manual upstream syncs; (c) different PTY crate (conpty, winpty) | Founder ruling. The upstream crate is battle-tested and keeps the Cargo story clean; the fork is real maintenance cost that may never be needed since `CLAUDE_CODE_NO_FLICKER` fullscreen mode plus the 75 ms debounce already damp repaint storms. The follow-up design (flag-selection module + unit test) is specified so it can be picked up without re-research. This supersedes R-001.4 for this spec; the requirement's test lands with the follow-up. |
| 3 | `PaneId` representation | Newtype over `String` containing a UUID v4, defined in `core/pty/types.rs` | Newtype over `Uuid` in `shared/id.rs` (house style for IDs); monotonic `u32` | Founder ruling: string UUIDs match session-id conventions elsewhere and generate a plain `string` in TypeScript with zero conversion friction. Placement in `core/pty/types.rs` follows approved R-007.1 verbatim; deviation from the shared/id.rs litmus is recorded here as the sanctioned exception. |
| 4 | Launch module consumption | Consume `shared/claude_launch` (delivered by headless-teardown) as data: env set/remove lists applied to portable-pty's `CommandBuilder` in `features/pty/launch.rs`, which adds the PTY-only argv pieces (`--resume`) and routes `CLAUDE_CODE_NO_FLICKER=1` through `ClaudeLaunchSpec.extra_env` | Re-deriving env logic in the pty feature; a Command-mutating trait the launch module implements per builder type | Founder ruling pins the data-shaped API (env computation as data, not Command mutation), which makes one tested source of truth trivially applicable to any builder. headless-teardown is a hard prerequisite and lands first (sequential execution, ruling 7). |
| 5 | `SpawnConfig` wire shape | `{ cwd, config_dir?, resume_session_id?, cols, rows }`; backend assembles argv and env; frontend never passes raw argv | Frontend-supplied argv/env; separate resume command | Founder ruling; pinned cross-spec contract with terminal-grid. Keeping argv assembly backend-side preserves the env-isolation invariants and keeps the IPC surface minimal. |
| 6 | Coalescer tuning | 4 ms window, 64 KB cap, `pub const` pair in `coalescer.rs`, documented as tunable after profiling | 16 KB cap; config-file exposure; adaptive batching | Founder ruling. Constants in one place satisfy R-002.2; config exposure is deferred until profiling proves a need. |
| 7 | Registry placement | `PaneRegistry` is the `PtyManager` implementation in `features/pty/registry.rs` (claudius-core) and is installed as the `Arc<dyn PtyManager>` managed state in src-tauri | A separate registry struct living in src-tauri wrapping a core manager; registry inside src-tauri only | The bookkeeping logic must be unit-testable, and `cargo test -p claudius` cannot run; placing the registry in claudius-core is the only arrangement that satisfies the testing requirements while keeping "PaneRegistry is the managed state" literally true. |
| 8 | Threading model | Three named OS threads per pane (raw reader, coalescer, waiter) plus `spawn_blocking` for command-initiated blocking ops; bounded std `sync_channel` (16 slots) between reader and coalescer | Single reader thread with size-only batching (no time window possible on blocking reads); async reads via overlapped I/O; tokio tasks with `block_in_place` | Blocking `Read` on Windows pipes cannot honor a time window single-threaded without overlapped I/O complexity. Roughly 36 threads at the 12-pane ceiling is negligible. The bounded channel caps in-flight memory at ~128 KB per pane and gives free backpressure. |
| 9 | Pause gating point | Pause gates the raw reader (the thread doing `read()` on the PTY), via Mutex+Condvar; teardown force-resumes through a `draining` flag | Pausing the coalescer (data would pile unbounded in the inter-thread channel); pausing the sink only | Backpressure must accumulate in the OS pipe (and ultimately block the child) per R-004.1; gating any later stage just moves the OOM into Claudius. The `draining` override guarantees a paused pane cannot deadlock drain-then-close. |
| 10 | Teardown unification | One teardown routine with an atomic claim token shared by kill, self-exit, kill_all, and Drop; kill removes the registry entry at claim time, self-exit removes at the end | Independent paths per trigger; lock-based serialization | A single claimed routine makes double-kill, kill-vs-exit races, and shutdown idempotent by construction (R-005.4) and keeps drain-then-close ordering in exactly one place. |
| 11 | Lock strategy | Pane map and per-pane handles behind `std::sync::Mutex` with strictly sync critical sections never held across `.await`; all blocking I/O in `spawn_blocking` tasks that run to completion | `tokio::sync::Mutex` everywhere; `DashMap` | Standards permit std Mutex for sync-only sections; the run-to-completion blocking tasks are what make dropped commands harmless (R-007.7). tokio Mutex would only be needed if a lock spanned an await, and none does. |
| 12 | `pty_write` payload type | `String` (UTF-8), written as raw bytes | `Vec<u8>` (serializes as a JSON number array, pathological for large pastes); base64 string | xterm.js `onData` emits JS strings; their UTF-8 encoding is byte-identical to real terminal input for everything Claude Code's TUI consumes, including ESC sequences. xterm's rare `onBinary` path is a terminal-grid concern and can be revisited there. |
| 13 | Output channel payload | `Channel<InvokeResponseBody>` sending `InvokeResponseBody::Raw(Vec<u8>)` | `Channel<Vec<u8>>` (JSON number arrays); events (explicitly forbidden by ADR-016) | Raw frames are the only zero-overhead binary path through Tauri IPC; the frontend receives `ArrayBuffer` per message, ideal for `term.write(new Uint8Array(buf))`. |
| 14 | Exit wiring | `ExitNotifier` trait injected into `PaneRegistry::new` at the composition root (constructed in `setup()` where `AppHandle` exists, per the StartupOrchestrator precedent) | Per-spawn `Box<dyn FnOnce(ExitInfo)>` callbacks threaded through the trait; emitting directly from a src-tauri-side waiter | Constructor-injected trait DI matches the house pattern, keeps the `spawn` signature clean, and gives tests a trivial `MockExitNotifier` seam. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| `Channel<InvokeResponseBody>` not exportable by tauri-specta (`pty_spawn` breaks the bindings test) | Low | Medium | Established fallback: exclude `pty_spawn` from `collect_commands`, register payload types via `Builder::typ` or the existing hand-mirror practice in `bindings.ts`; runtime registration in `generate_handler!` is unaffected; terminal-grid's typed wrapper owns the channel typing regardless |
| Job Object assignment race: child spawns a grandchild in the gap between `spawn_command` and `AssignProcessToJobObject` | Medium (orphan survives kill) | Low | Assignment happens immediately after spawn, before reader threads start; `claude` takes hundreds of ms to fork helpers. A complete fix needs `CREATE_SUSPENDED`, which portable-pty does not expose; noted as a candidate addition to the Key Decision 2 fork follow-up |
| `ClosePseudoConsole` deadlock on pre-24H2 Windows 10 | High (frozen kill, orphaned conhost) | Low | Drain-then-close enforced structurally: the reader is always draining (the `draining` flag overrides pause) when the master drops; bounded joins (5 s) plus `warn!` detach as last resort; integration test asserts teardown time |
| ConPTY resize artifacts without `RESIZE_QUIRK` (extra repaints, flicker during drags) | Medium (cosmetic) | Medium | `CLAUDE_CODE_NO_FLICKER` fullscreen renderer plus terminal-grid's 75 ms debounced fit; if still unacceptable, apply the documented flag-patch follow-up (Key Decision 2) |
| Reader thread never reaches EOF after close (pipe quirk) leaking a thread per closed pane | Low | Low | Bounded join with detach + warn; detached reader holds only its pipe handle and dies with the process; coalescer exits independently on channel disconnect |
| `claude` not resolvable by `CreateProcess` (npm `.cmd` shim instead of a native `claude.exe` on PATH) | High (every spawn fails) | Low | Same resolution semantics as the proven headless spawn path (native installer ships `claude.exe`); `SpawnFailed` surfaces a clear message naming the binary; a `where claude`-style preflight diagnostic can be added at task level if support traffic warrants |
| Runaway output with a paused pane fills the ConPTY pipe and blocks `claude` mid-write for long periods | Low (by design) | Medium | This is the intended backpressure (xterm.js flow control guide model); terminal-grid's low watermark (~64 KB) resumes long before user-visible stalls; in-flight memory inside Claudius is capped (~128 KB/pane) by the bounded channel |
| Concurrent spawn storms (many panes at once) contending on the pane map | Low | Low | Map critical sections are O(1) inserts/lookups; all heavy work happens outside the lock on per-pane threads |

## Review

_Not yet reviewed. Run `/spec-review pty-terminal-core` to analyze this document against the codebase._

---

**Documentation Reference note (resolved 2026-06-10):** ADR-016, the terminal-pivot roadmap set (`docs/roadmaps/terminal-pivot/`), and the three terminal-pivot specs are now listed in CLAUDE.md's Documentation Reference table.
