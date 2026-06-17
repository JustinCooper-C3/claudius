# Feature: PTY Terminal Core

## Overview

PTY Terminal Core delivers the Rust PTY subsystem (~13 SP) that lets Claudius run the real interactive Claude Code TUI inside ConPTY pseudo-consoles on Windows, per ADR-016's terminal pivot. It spawns interactive `claude` processes with the correct launch environment, streams their raw output to the frontend over per-pane binary `tauri::ipc::Channel`s with reader-thread coalescing, accepts input and resize from the frontend, honors pause/resume flow-control signals, and guarantees clean process-tree teardown via per-pane Job Objects and drain-then-close ConPTY ordering. The trait surface (`PtyManager`, `OutputSink`) lives in `crates/claudius-core` with zero Tauri dependency; the Channel plumbing and `PaneRegistry` live in `src-tauri`. This spec is backend only: the xterm.js grid that consumes these commands is the sibling `20260610-terminal-grid` spec, and the launch-environment extraction it reuses is delivered by the sibling `20260610-headless-teardown` spec.

## Glossary

| Term | Definition |
|------|------------|
| PTY | Pseudo-terminal: a kernel-mediated terminal device pair; the child process believes it is attached to a real console |
| ConPTY | Windows pseudo-console API (`CreatePseudoConsole`); the Windows PTY backend used via portable-pty |
| Pane | One terminal instance in the future grid; backed by exactly one PTY session and one `claude` process tree |
| `PaneId` | Opaque identifier for a pane, generated at spawn, used by all subsequent commands |
| `PaneRegistry` | Tauri managed state mapping `PaneId` to its live PTY session and output sink |
| `OutputSink` | Core trait abstracting "where coalesced output bytes go"; implemented in src-tauri as a `tauri::ipc::Channel` wrapper so claudius-core stays Tauri-free |
| Coalescing | Batching PTY reads in the reader thread (byte cap or short time window) so each IPC message carries a meaningful chunk instead of per-read fragments |
| Job Object | Windows kernel object grouping a process tree; `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` kills every member when the job handle closes |
| Drain-then-close | ConPTY teardown ordering that keeps reading the output pipe through `ClosePseudoConsole` to avoid the documented deadlock on pre-24H2 Windows |
| conhost / OpenConsole | The console host process ConPTY spawns per pseudo-console; orphaning these is the failure mode of bad teardown |
| Flow control | Watermark-driven `pty_pause` / `pty_resume` signals from the frontend that stop and restart PTY draining to prevent webview overload |

## User Stories

### US-001: Spawn an interactive Claude Code session in a PTY
**As a** Claudius user,
**I want** the backend to spawn a real interactive `claude` process inside a ConPTY pseudo-console with the correct working directory, config isolation, and environment,
**So that** my terminal panes run full-fidelity Claude Code TUI sessions billed as interactive subscription usage.

**Acceptance Criteria:**
- [ ] R-001.1: A `pty_spawn` Tauri command accepts a `SpawnConfig` (cwd, optional `config_dir`, optional `resume_session_id`, initial `cols`/`rows`) plus a per-pane output channel, and returns a unique `PaneId` registered in the `PaneRegistry`. (Amended 2026-06-10: the original "optional extra env" field was dropped per design Key Decision 5; extra env exists only internally on `ClaudeLaunchSpec.extra_env`, never on the wire type.)
- [ ] R-001.2: The spawned child is interactive `claude` (no `-p`, no `--output-format`) attached to a ConPTY sized to the requested `cols` x `rows` via the portable-pty backend.
- [ ] R-001.3: The launch environment sets `CLAUDE_CODE_NO_FLICKER=1`, removes `CLAUDECODE`, removes `ANTHROPIC_API_KEY`, sets the child cwd to the pane's cwd, and sets `CLAUDE_CONFIG_DIR` if and only if `config_dir` is provided; this logic reuses the launch-config module extracted by the headless-teardown spec (adapted to portable-pty's `CommandBuilder`), with unit tests asserting each env rule.
- [ ] R-001.4 (amended 2026-06-10 per design Key Decision 2 and ADR-016 as amended 2026-06-10): upstream portable-pty defaults accepted; the ConPTY creation-flag patch (`PSEUDOCONSOLE_RESIZE_QUIRK` always, `PSEUDOCONSOLE_PASSTHROUGH_MODE` only on Windows 11 22H2 or later, `PSEUDOCONSOLE_WIN32_INPUT_MODE` never, since xterm.js cannot decode win32-input-mode) is a documented follow-up triggered by unacceptable resize artifacts; the flag-selection unit test ships with that follow-up, not this spec.
- [ ] R-001.5: Immediately after spawn, the child process is assigned to a freshly created per-pane Job Object configured with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
- [ ] R-001.6: A failed spawn (bad cwd, missing `claude` binary, ConPTY failure) returns `PtyError::SpawnFailed` with context, and leaves no registry entry, no Job Object handle, and no reader thread behind.
- [ ] R-001.7: Concurrent `pty_spawn` calls produce distinct `PaneId`s and independent sessions; the registry never aliases two panes to one PTY.

### US-002: Stream PTY output to the frontend efficiently
**As a** terminal-grid frontend (downstream consumer),
**I want** each pane's raw PTY output delivered over its own binary channel in coalesced chunks,
**So that** xterm.js can render high-throughput output without saturating the single WebView2 IPC pipe or flooding the event system.

**Acceptance Criteria:**
- [ ] R-002.1: PTY output is delivered exclusively through the per-pane `tauri::ipc::Channel` with binary payloads; no PTY output ever flows through the Tauri event system.
- [ ] R-002.2: The reader thread coalesces output: each channel message carries the bytes available up to a configured cap (default in the 16 to 64 KB range) or whatever arrived within a configured few-millisecond window, whichever closes first; a lone small write is not delayed beyond the window. Cap and window are constants tunable in one place.
- [ ] R-002.3: An `OutputSink` trait in `core/pty/traits.rs` abstracts the delivery target; `crates/claudius-core` compiles with zero Tauri dependencies (verified by its `Cargo.toml` and `cargo check -p claudius-core`), and the Channel-backed sink implementation lives in `src-tauri` only.
- [ ] R-002.4: Output bytes are passed through verbatim and in order (no lossy UTF-8 conversion, no re-encoding); VT/ANSI escape sequences arrive intact, verified by a coalescer unit test with binary input spanning chunk boundaries.
- [ ] R-002.5: The reader thread observes the pane's paused flag and the sink's closed state: a closed sink stops the reader loop cleanly instead of panicking or spinning.

### US-003: Send input and resize the terminal
**As a** terminal-grid frontend,
**I want** typed commands to write keystrokes and resize the pseudo-console,
**So that** keyboard input, paste, and pane-size changes reach the Claude Code TUI exactly as a real terminal would deliver them.

**Acceptance Criteria:**
- [ ] R-003.1: A `pty_write` command forwards arbitrary bytes (including control sequences and multi-byte UTF-8 paste content) for a given `PaneId` to the PTY master unmodified.
- [ ] R-003.2: A `pty_resize` command applies `cols`/`rows` to the ConPTY; after a successful call the PTY reports the new size, and the child receives the standard resize signal (one repaint, given the `RESIZE_QUIRK` flag).
- [ ] R-003.3: `pty_write` and `pty_resize` against an unknown `PaneId` return `PtyError::PaneNotFound`, surfaced over IPC as a `CommandError` with stable code `PTY_PANE_NOT_FOUND`.
- [ ] R-003.4: `pty_resize` rejects `cols == 0` or `rows == 0` with a typed error (no panic, no FFI call with invalid dimensions).

### US-004: Flow control pause and resume
**As a** terminal-grid frontend enforcing write-buffer watermarks,
**I want** `pty_pause` and `pty_resume` commands that stop and restart output draining per pane,
**So that** one runaway command in one pane cannot OOM the webview or starve sibling panes.

**Acceptance Criteria:**
- [ ] R-004.1: `pty_pause` causes the pane's reader thread to stop draining PTY output after the in-flight chunk completes; no further channel messages are sent while paused (backpressure accumulates in the OS pipe).
- [ ] R-004.2: `pty_resume` restarts draining; bytes are neither dropped nor reordered across a pause/resume cycle (everything the reader had not yet consumed is delivered after resume), verified by a test pausing mid-stream and comparing total delivered output.
- [ ] R-004.3: `pty_pause` on an already-paused pane and `pty_resume` on a running pane are idempotent no-ops returning `Ok`.
- [ ] R-004.4: Paused state is tracked per pane in the registry, and every pause/resume transition is logged with structured fields (`pane_id`, new state).

### US-005: Kill panes and clean up the whole process tree
**As a** Claudius user closing a pane or exiting the app,
**I want** the entire `claude` process tree (Node parent plus all spawned children) and its console host terminated reliably,
**So that** no orphaned `claude`, `node`, `conhost`, or `OpenConsole` processes survive and silently burn CPU or hold file locks.

**Acceptance Criteria:**
- [ ] R-005.1: `pty_kill` terminates the pane's full process tree by closing its Job Object (`KILL_ON_JOB_CLOSE`); an integration test spawning a process that spawns a grandchild verifies no member of the tree survives the kill.
- [ ] R-005.2: Teardown follows drain-then-close ordering: the output pipe continues to be drained through `ClosePseudoConsole` so the documented pre-24H2 deadlock cannot occur; `pty_kill` completes within a bounded time (single-digit seconds) even with pending output.
- [ ] R-005.3: After `pty_kill`, no conhost/OpenConsole process associated with the pane remains (verified in the integration smoke test where the environment allows process enumeration).
- [ ] R-005.4: `pty_kill` on an unknown `PaneId` returns `PtyError::PaneNotFound`; killing a pane whose child already exited still succeeds and performs resource cleanup (idempotent with respect to the child's state).
- [ ] R-005.5: Dropping the `PaneRegistry` at app shutdown closes every remaining Job Object and pseudo-console with the same drain-then-close ordering, so app exit leaves no orphaned process trees.
- [ ] R-005.6: After kill, the registry entry is removed, the reader thread terminates and is joined (or detaches safely), and the output channel is closed so the frontend observes end-of-stream.

### US-006: Detect child exit and notify the frontend
**As a** terminal-grid frontend,
**I want** a reliable notification when a pane's `claude` process exits on its own (quit, crash, or kill from outside),
**So that** the pane can render an exited state and offer close or respawn affordances instead of a frozen terminal.

**Acceptance Criteria:**
- [ ] R-006.1: Child exit is detected via process wait on the child handle, not by relying on reader-thread EOF (portable-pty on Windows may never deliver EOF on the output reader after child exit).
- [ ] R-006.2: On exit, the frontend receives an `ExitInfo` payload (pane id, exit code when available, or a failure reason) through the notification mechanism the design phase selects (low-frequency Tauri event `claudius:pty:exited` or a terminal channel message); high-throughput output never uses the event system regardless of this choice.
- [ ] R-006.3: Buffered output already read from the PTY is flushed to the sink before the exit notification is emitted, so the frontend never receives output for a pane it already marked exited.
- [ ] R-006.4: After self-exit, pane resources are cleaned up (Job Object closed, ConPTY closed with drain-then-close), and a subsequent `pty_write` or `pty_resize` for that pane returns a typed error rather than silently succeeding.

### US-007: Standards-compliant, observable, typed subsystem
**As a** Claudius developer,
**I want** the PTY domain to follow the project's module boundaries, error conventions, DI pattern, logging requirements, and type-generation pipeline,
**So that** the subsystem is testable in isolation, debuggable from logs alone, and consumable by the frontend with full type safety.

**Acceptance Criteria:**
- [ ] R-007.1: `core/pty/` contains `traits.rs` (`PtyManager` with `#[async_trait]`, `OutputSink`), `types.rs` (`PaneId`, `SpawnConfig`, `ExitInfo`), `error.rs` (`PtyError`, `pub type Result<T>`), and a barrel `mod.rs`; concrete implementations live in `features/pty/`; the existing boundary check (`core/` never imports `features/`) passes.
- [ ] R-007.2: `PtyError` is a thiserror enum with at least `SpawnFailed`, `PaneNotFound`, `WriteFailed`, `ResizeFailed`, and `KillFailed` variants; `From<PtyError> for CommandError` maps codes per the standard formula (`PTY_PANE_NOT_FOUND`, etc.), and variants wrapping external errors redact to `INTERNAL_ERROR`.
- [ ] R-007.3: Commands `pty_spawn`, `pty_write`, `pty_resize`, `pty_kill`, `pty_pause`, `pty_resume` are thin snake_case handlers in `src-tauri/src/commands/pty.rs` with `#[tauri::command]` and `#[specta::specta]`, registered through the central registration function, resolving the pane through the `PaneRegistry` managed state.
- [ ] R-007.4: All IPC payload types (`PaneId`, `SpawnConfig`, `ExitInfo`, and any command DTOs) derive `Serialize`, `Deserialize`, and `specta::Type`, and appear in the generated TypeScript under `src/types/generated/` after a build.
- [ ] R-007.5: Structured `tracing` coverage exists at every boundary: command entry (`cmd::pty_*` spans), spawn (pane_id, cwd, config_dir presence, cols/rows), resize, kill, pause/resume transitions, reader-thread start/exit, child exit (code/reason), and coalescer statistics at `debug`.
- [ ] R-007.6: The Job Object FFI module carries a module-level `#[allow(unsafe_code)]` with a justification comment, every `unsafe` block has a `// SAFETY:` comment, and the crate-root `#[deny(unsafe_code)]` remains in force everywhere else.
- [ ] R-007.7: Locks held across `.await` points use `tokio::sync::Mutex`; command handlers are cancellation-safe (a command dropped mid-flight leaves the registry consistent, with no half-registered pane).

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| `features/pty/launch` (launch config) | Unit | Env assembly rules: `CLAUDE_CODE_NO_FLICKER=1` set, `CLAUDECODE` and `ANTHROPIC_API_KEY` removed, `CLAUDE_CONFIG_DIR` conditional on `config_dir`, cwd applied to the `CommandBuilder` |
| `features/pty` coalescer | Unit | Byte-cap and time-window batching, order preservation, binary passthrough across chunk boundaries, paused-flag behavior, closed-sink termination (driven by a `MockOutputSink`) |
| ConPTY flag selection | Unit | Deferred to the flag-patch follow-up per amended R-001.4: `RESIZE_QUIRK` always, `PASSTHROUGH_MODE` gated on Win11 22H2+, `WIN32_INPUT_MODE` never |
| `core/pty` types and errors | Unit | `PtyError` to `CommandError` code mapping (including redaction), `PaneId` serde round-trip, `SpawnConfig` defaults |
| Pane bookkeeping logic | Unit | Insert/lookup/remove, distinct id generation, idempotent pause/resume and double-kill behavior, using hand-written test doubles (no mock frameworks) |
| PTY spawn/IO/kill smoke | Integration | Spawn `cmd.exe /c echo ...` under ConPTY, receive expected output through the sink, kill, assert bounded teardown time and no orphaned conhost/OpenConsole where process enumeration is feasible |
| Job Object tree kill | Integration | Spawn a process that spawns a grandchild; closing the Job Object kills both |
| Exit detection | Integration | Spawn a short-lived process; exit is detected via process wait (not reader EOF) and `ExitInfo` is produced |
| Tauri command handlers | Unit | Happy path plus at least one error path per command, exercised against a mock `PtyManager` to the extent possible without a webview runtime |

**Testing rules:**
- Rust unit tests are co-located in `#[cfg(test)] mod tests`; PTY integration tests live with the claudius-core crate (`crates/claudius-core/tests/`) because the implementation lives there and `cargo test -p claudius` crashes with STATUS_ENTRYPOINT_NOT_FOUND.
- Run Rust tests with `cargo test -p claudius-core`, never `-p claudius`.
- Hand-written test doubles (`MockOutputSink`, `MockPtyManager`) behind `#[cfg(test)]`; no mock frameworks.
- Integration tests must clean up spawned processes even on test failure (Job Object close in drop guards), so a red test run does not litter the machine with consoles.
- Every `PtyError` variant has at least one test that triggers it.

## Out of Scope

- All frontend work: xterm.js panes, `TerminalGrid`/Splitpanes layout, `src/ipc/pty.ts` wrappers, renderer budgeting, watermark tracking and the decision of when to call pause/resume (the backend only honors the signals); all of this is the `20260610-terminal-grid` spec.
- The launch-config extraction itself: `headless-teardown` delivers the reusable claude env module; this spec consumes and adapts it.
- JSONL tailing, hybrid chat views, or any structured runtime data extraction (deferred per ADR-016).
- Non-Windows platforms: portable-pty keeps the unix path nearly free, but only Windows is built, tested, and supported in this milestone; no macOS/Linux acceptance criteria.
- Layout or pane persistence in `~/.claudius/` (terminal-grid scope per ADR-011).
- Session browser integration and New Session flow changes (roadmap Open Question 1). Note (2026-06-10): `resume_session_id` and the backend `--resume` argv assembly ARE in scope (shipped by the spawn path, T-003/T-007); only the UX wiring around them is excluded.
- Shell sessions other than `claude` as a product feature; arbitrary commands (e.g., `cmd.exe`) appear only in tests.
- `PSEUDOCONSOLE_WIN32_INPUT_MODE` support (explicitly excluded; xterm.js cannot decode it).

## Dependencies

- `20260610-headless-teardown` (sibling spec, executes first): delivers the extracted claude launch-config module (`CLAUDECODE` strip, `ANTHROPIC_API_KEY` strip, conditional `CLAUDE_CONFIG_DIR`) that the PTY spawn path reuses; coordination required on the module's final location and signature.
- `portable-pty` crate (wezterm project), vendored or forked to add the modern ConPTY creation flags; new Rust dependency.
- `windows` crate for Job Object FFI (`CreateJobObjectW`, `SetInformationJobObject`, `AssignProcessToJobObject`); new Rust dependency.
- Tauri v2 `tauri::ipc::Channel` (src-tauri side only) for binary per-pane output streaming.
- specta pinned ecosystem (rc.22 / rc.21 / 0.0.9) for TypeScript generation of the new command payloads.
- Windows 10 (pre-24H2 drain-then-close path) and Windows 11 22H2+ (passthrough flag path) as the target OS matrix; `claude` CLI installed and on PATH at runtime.
- Existing infrastructure: `CommandError` in `src-tauri/src/commands/error.rs`, central command registration, `tracing` pipeline to `~/.claudius/logs/`.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Embedded Terminal Architecture | `docs/adr/016-embedded-terminal-architecture.md` | Authoritative pivot decision: portable-pty, ConPTY flags, Job Objects, Channel transport, coalescing, launch env; all locked choices this spec implements |
| Terminal Pivot Roadmap | `docs/roadmaps/terminal-pivot/roadmap.md` | Feature 2 scope definition, ~13 SP estimate, dependency on headless-teardown, open questions |
| Terminal Pivot Domain Analysis | `docs/roadmaps/terminal-pivot/domain-analysis.md` | PTY domain entities, trait split (PtyManager/OutputSink), command table, file structure preview, cascade rules, data flows |
| Terminal Pivot Platform Inventory | `docs/roadmaps/terminal-pivot/platform-inventory.md` | Current-state snapshot: no PTY module exists, dependency gaps, test infrastructure constraints |
| Coding Standards | `docs/standards.md` | Module boundaries (core/features/shared), error naming and code formula, trait-based DI, logging, cancellation safety, unsafe policy, testing conventions |
| Error Pattern | `docs/patterns/rust-error.rs` | Template for `PtyError` (thiserror, Result alias) |
| Trait Pattern | `docs/patterns/rust-trait.rs` | Template for `PtyManager` / `OutputSink` trait definitions and impls |
| IPC Command Pattern | `docs/patterns/ipc-command.rs` | Template for the thin `pty_*` command handlers |
| Claudius User Data Directory | `docs/adr/011-claudius-user-data-directory.md` | Context: layout persistence lands there later (terminal-grid), not in this spec |
| Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | Context only: `terminalFocus` flag is frontend scope, but informs why input bytes must pass through unfiltered |
| Claude Code Data Integration | `docs/adr/010-claude-code-data-integration.md` | Confirms the browser/JSONL surface is untouched by this spec |

## Open Questions

- [ ] Exit notification mechanism: low-frequency Tauri event `claudius:pty:exited` versus a terminal message on the pane's output channel. Domain analysis defers this to the design phase; design must pick one and define the `ExitInfo` wire shape.
- [ ] Vendor versus fork for portable-pty: in-repo vendored copy (full control, manual upstream syncs) or a git-dependency fork (cleaner Cargo story, public fork maintenance). Also: exact mechanism for detecting Windows 11 22H2+ at runtime to gate `PSEUDOCONSOLE_PASSTHROUGH_MODE`.
- [ ] Final location and signature of the launch-config module delivered by headless-teardown (`features/pty/launch.rs` skeleton versus transitional `features/claude_launch/`); this spec's design must align with whatever that spec ships.
- [ ] `PaneId` representation: UUID versus monotonic u32. Affects specta output and frontend ergonomics; design phase decides.
- [ ] Exact coalescer defaults (byte cap within the 16 to 64 KB range, window in ms) and whether they warrant config exposure or stay compile-time constants until profiling says otherwise.
- [ ] Parallel execution with headless-teardown (roadmap Open Question 4): nearly disjoint code, but both touch `features/` barrels and `lib.rs` command registration, and the launch module must land before PTY spawn consumes it.

## Review

_Not yet reviewed. Run `/spec-review pty-terminal-core` to analyze this document against the codebase._

---

**Documentation Reference note (resolved 2026-06-10):** ADR-016, the terminal-pivot roadmap documents, and the three terminal-pivot specs are now listed in CLAUDE.md's Documentation Reference table.
