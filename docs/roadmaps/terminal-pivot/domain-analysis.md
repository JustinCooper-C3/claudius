# Terminal Pivot: Domain Analysis

> Technical deep-dive for spec writers. Maps the teardown inventory, the new `pty` domain, the frontend terminal grid, file placement, cascade rules, and data flows. All locked decisions trace to `docs/adr/016-embedded-terminal-architecture.md`.

---

## Domain Map

```
+--------------------------------------------------------------+
| Vue 3 (WebView2)                                             |
|                                                              |
|  TerminalGrid (Splitpanes)        Sidebar / Browser (KEEP)   |
|    TerminalPane (xterm.js)          useBrowserStore          |
|      fit + webgl addons             src/ipc/browser.ts       |
|      flow control (watermarks)                               |
|    useTerminalPanes /                                        |
|    SessionController (pane-scoped)                           |
|         |                                                    |
|  src/ipc/pty.ts (typed wrappers)                             |
+---------|----------------------------------------------------+
          | invoke: pty_spawn/write/resize/kill/pause/resume
          | Channel: binary coalesced output (per pane)
+---------v----------------------------------------------------+
| src-tauri                                                    |
|   commands/pty.rs (thin handlers)                            |
|   PaneRegistry (managed state, owns Channel senders)         |
+---------|----------------------------------------------------+
          | Arc<dyn ...> trait calls
+---------v----------------------------------------------------+
| crates/claudius-core                                         |
|   core/pty/        traits, types, PtyError (no Tauri dep)    |
|   features/pty/    portable-pty backend, coalescer,          |
|                    Job Object, claude launch config          |
|   features/browser/  (KEEP: scanner, jsonl_parser, registry) |
+---------|----------------------------------------------------+
          | ConPTY (RESIZE_QUIRK, PASSTHROUGH_MODE)
+---------v----------------------------------------------------+
| claude (interactive TUI)  env: CLAUDE_CODE_NO_FLICKER=1,     |
|   CLAUDECODE stripped, per-pane cwd + CLAUDE_CONFIG_DIR      |
|   Job Object: KILL_ON_JOB_CLOSE                              |
+--------------------------------------------------------------+
```

`crates/claudius-core` has no Tauri dependency. `tauri::ipc::Channel` is a Tauri type, so the Channel plumbing lives in `src-tauri`; core exposes an output-sink abstraction that src-tauri implements with a Channel.

---

## Domain 1: Headless Teardown

A deletion domain with one extraction. No new entities. The spec is an inventory walk plus build/test verification.

### Removal inventory: Rust (`crates/claudius-core`)

| File | Lines | Fate |
|------|-------|------|
| `features/provider/stream.rs` | 724 | Delete (stream-json reader) |
| `features/provider/cli_types.rs` | 1363 | Delete (CLI event deserialization) |
| `features/provider/persistent.rs` | 428 | Delete (persistent process) |
| `features/provider/session_process.rs` | 524 | Delete |
| `features/provider/stdin_writer.rs` | 354 | Delete |
| `features/provider/process_monitor.rs` | 377 | Delete |
| `features/provider/claude_code.rs` | 905 | Delete (ClaudeCodeProvider) |
| `features/provider/process.rs` | 1097 | Delete `-p` invocation paths; EXTRACT env/config-dir handling first |
| `core/provider/` (traits, types, error) | | Open Question 2: consumers vanish with the above; delete or leave dormant |
| `core/paste_cache/`, `features/paste_cache/` | | Delete (ADR-015 retired) |
| `features/model_router/`, `core/model_router/` | | Open Question 2: only consumer was headless prompt dispatch |

The extraction target: env handling at process.rs lines ~109-139 and ~252-267 (`env_remove("CLAUDECODE")`, `env_remove("ANTHROPIC_API_KEY")`, conditional `CLAUDE_CONFIG_DIR`). Recommended destination: `features/pty/launch.rs` (create the module skeleton during teardown) or a transitional `features/claude_launch/` if the pty feature must not exist yet. The spec design phase picks one; the function signature should accept any `std::process::Command`-like builder so the PTY spawn path (which uses portable-pty's `CommandBuilder`) can reuse the logic, likely as a small trait or a pair of helpers.

### Removal inventory: src-tauri

| Surface | Fate |
|---------|------|
| `commands/provider.rs` (execute_prompt, resume_session, continue_session, cancel_execution, fork_session, get_running_sessions, get_model_config, respond_to_permission, shutdown_session) | Delete |
| `commands/paste_cache.rs` | Delete |
| `events/mod.rs`: `PROVIDER_EVENT`, `PROVIDER_COMPLETED`, `PROVIDER_ERROR` | Delete |
| Command registration + managed execution state in `lib.rs` | Delete provider entries |

### Removal inventory: frontend (`src/`)

| Surface | Fate |
|---------|------|
| `ipc/provider.ts`, `ipc/pasteCache.ts` | Delete |
| `stores/useProviderStore.ts` execution methods (executePrompt, resumeSession, cancelExecution, forkSession, loadRunningSessions) | Delete; evaluate whether anything (activeConfigDir) survives or moves |
| `composables/SessionController.ts` live message-stream handling (provider event routing, isExecuting transitions, streaming assembly) | Delete; JSONL preview transform stays |
| `components/ChatInput.vue` send path | Delete send wiring; component fate is Open Question 2 |
| `composables/useImagePaste.ts`, `components/ImageAttachmentChip.vue`, `ImageLightbox.vue`, `ImageThumbnailContextMenu.vue`, `MessageImageGallery.vue` | Delete (ADR-015) |

### Survives unchanged (verify after teardown)

- `features/browser/` (scanner.rs, jsonl_parser.rs, registry.rs, session_cache.rs) and `commands/browser.rs`
- Sidebar, command palette, shortcut system, settings, templates, startup, skills
- `useBrowserStore`, `src/ipc/browser.ts`, JSONL history preview rendering (ChatThread and message components in read-only mode)
- `~/.claudius/` registry and accounts (ADR-011)

---

## Domain 2: PTY Core (Rust)

### Entities

| Entity | Key Fields | Location |
|--------|-----------|----------|
| `PaneId` | opaque id (uuid or u32) | `core/pty/types.rs` |
| `SpawnConfig` | `cwd`, `config_dir: Option<PathBuf>`, `cols`, `rows`, extra env | `core/pty/types.rs` |
| `PtySession` | pane id, pty master handle, child handle, Job Object handle, reader-thread join handle, paused flag | `features/pty/` (impl detail behind trait) |
| `PaneRegistry` | `HashMap<PaneId, PaneEntry>` where entry pairs the session with its Channel sink | `src-tauri` managed state |
| `PtyError` | typed thiserror enum (`SpawnFailed`, `PaneNotFound`, `ResizeFailed`, `WriteFailed`, `KillFailed`, ...) plus `type Result<T>` | `core/pty/error.rs` |
| `ExitInfo` | pane id, exit code, signal-ish reason | `core/pty/types.rs` |

### Trait surface (trait-based DI, `Arc<dyn Trait + Send + Sync>`)

| Trait | Responsibility | Notes |
|-------|---------------|-------|
| `PtyManager` (`core/pty/traits.rs`) | spawn, write, resize, kill, pause, resume by pane id | `#[async_trait]` (dyn-dispatched from commands) |
| `OutputSink` (`core/pty/traits.rs`) | `send(bytes)`, `closed()` callback for coalesced chunks | Implemented in src-tauri as a `tauri::ipc::Channel` wrapper; keeps core Tauri-free |

### Operations (Tauri commands, thin handlers in `src-tauri/src/commands/pty.rs`)

| Command | Input | Output | Notes |
|---------|-------|--------|-------|
| `pty_spawn` | `SpawnConfig`, `Channel<...>` | `PaneId` | Builds launch env (NO_FLICKER, CLAUDECODE strip, CLAUDE_CONFIG_DIR), assigns Job Object, starts reader thread |
| `pty_write` | `PaneId`, bytes/string | `()` | Keystrokes and paste from xterm onData |
| `pty_resize` | `PaneId`, `cols`, `rows` | `()` | Called by debounced frontend fit |
| `pty_kill` | `PaneId` | `()` | Drain-then-close ConPTY order, Job Object close kills tree |
| `pty_pause` | `PaneId` | `()` | Reader thread stops draining (backpressure) |
| `pty_resume` | `PaneId` | `()` | Reader thread resumes |

Pane exit notification: a `claudius:pty:exited` Tauri event (low frequency, event system is fine here) or a terminal Channel message; design phase picks one. High-throughput output never goes through the event system.

### Hard requirements carried from ADR-016

- portable-pty vendored or forked: add `PSEUDOCONSOLE_RESIZE_QUIRK` and `PSEUDOCONSOLE_PASSTHROUGH_MODE` (Win11 22H2+) creation flags; do NOT enable `PSEUDOCONSOLE_WIN32_INPUT_MODE`
- Coalescing in the reader thread: drain available bytes up to ~16-64 KB or a few-ms window per Channel message
- Job Object per pane with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (`TerminateProcess` alone orphans Node grandchildren)
- Drain output pipe through `ClosePseudoConsole` on pre-24H2 Windows (deadlock otherwise)
- `tokio::sync::Mutex` across await points; commands may be dropped mid-flight (cancellation safety)
- Job Object FFI needs `#[allow(unsafe_code)]` at module level with justification and `// SAFETY:` comments (crate root denies unsafe)
- Tracing at every boundary: spawn (cwd, config dir, pane id), resize, kill, pause/resume transitions, reader-thread exit, coalescer stats at debug

### File structure preview

```
crates/claudius-core/src/core/pty/
  mod.rs          barrel
  traits.rs       PtyManager, OutputSink
  types.rs        PaneId, SpawnConfig, ExitInfo
  error.rs        PtyError, Result<T>

crates/claudius-core/src/features/pty/
  mod.rs          barrel
  portable.rs     PortablePtyManager (portable-pty ConPTY backend)
  coalescer.rs    reader-thread drain/coalesce loop
  job_object.rs   Job Object create/assign/close (unsafe, justified)
  launch.rs       claude launch config (extracted env/config-dir handling)

src-tauri/src/
  commands/pty.rs       thin command handlers
  (lib.rs)              PaneRegistry managed state, ChannelSink impl
```

---

## Domain 3: Terminal Grid (frontend)

### Entities

| Entity | Key Fields | Location |
|--------|-----------|----------|
| `PaneState` | `paneId`, `projectPath`, `configDir`, `status` (running/exited), `rendererMode` (webgl/dom), `focused` | `src/stores/useTerminalStore.ts` (or pane-scoped SessionController state; design phase decides the split) |
| `GridLayout` | recursive split tree: direction, sizes, leaf pane bindings | store + persisted |
| `PersistedLayout` | grid tree plus per-pane cwd/config bindings | `~/.claudius/` per ADR-011 (file vs existing settings store decided in design) |
| `FlowControlState` | per-pane pending-byte counter, paused flag | inside TerminalPane/composable |

### Operations

| Operation | Layer | Backing |
|-----------|-------|---------|
| Spawn pane (project/config picked) | store action | `ipc/pty.ts` `ptySpawn(config, channel)` |
| Forward input | TerminalPane (xterm onData) | `ptyWrite` |
| Resize pane | ResizeObserver -> ~75 ms debounce -> fit() | `ptyResize` |
| Close pane | grid control / process exit | `ptyKill`, layout reflow |
| Pause/resume output | watermark check in write callback | `ptyPause` / `ptyResume` |
| Split pane h/v | grid control | layout tree mutation + spawn |
| Persist/restore layout | store watcher / startup | `~/.claudius/` |
| Focus pane | click/keyboard | sets `terminalFocus` context flag |
| Renderer budget | focus/visibility watcher | webgl addon attach/detach per pane |

### Hard requirements carried from ADR-016

- `@xterm/xterm` + `@xterm/addon-fit` + `@xterm/addon-webgl`; the canvas addon is deprecated and must not be used
- WebGL context budget ~8: focused/visible panes WebGL, background panes DOM renderer, `webglcontextlost` demotes a pane at runtime
- Watermark flow control mandatory: track xterm write-buffer depth via `term.write(data, callback)`, pause at ~500 KB pending, resume at ~64 KB
- Scrollback 1000-2000 lines per pane (Claude Code fullscreen mode uses the alternate screen)
- Splitpanes (Vue 3) for nested h/v splits; Dockview is the deferred upgrade path
- `terminalFocus` context flag registered through the existing ref-counted flag system in `useCommandRegistry` (ADR-013); conflicting app shortcuts gain `when: { terminalFocus: false }` style conditions rather than a reserved modifier namespace
- `createLogger('terminal:pane')` style logging for spawn/kill/focus/renderer-demotion/flow-control transitions

### File structure preview

```
src/components/terminal/
  TerminalGrid.vue        Splitpanes tree, pane chrome, split/close controls
  TerminalPane.vue        xterm instance, addons, flow control, input forwarding
  index.ts                barrel

src/composables/
  useTerminalRenderer.ts  WebGL budget + DOM fallback + contextlost handling
  useTerminalResize.ts    ResizeObserver + debounced fit + pty_resize
  (SessionController.ts)  re-scoped: pane lifecycle, not message streams

src/ipc/
  pty.ts                  typed wrappers: ptySpawn/ptyWrite/ptyResize/ptyKill/ptyPause/ptyResume

src/stores/
  useTerminalStore.ts     panes, grid layout, persistence
```

New frontend deps: `@xterm/xterm`, `@xterm/addon-fit`, `@xterm/addon-webgl`, `splitpanes`. New Rust deps: vendored/forked `portable-pty`, `windows` (Job Objects).

---

## Shared Types

| Type | Defined | Consumed by |
|------|---------|-------------|
| `PaneId` | `core/pty/types.rs`, specta-generated to `src/types/generated/` | commands, ipc/pty.ts, store, components |
| `SpawnConfig` | same | NewSession-style flows, store, commands |
| `ExitInfo` | same | exited event, store status |
| `PersistedLayout` | frontend type + serde mirror if persisted via Rust settings | store, settings/preferences |
| `ProjectRecord` / `ConfigDirRecord` | existing `src/types/browser.ts` | pane spawn pickers (project path + config dir feed `SpawnConfig`) |

specta type generation (Rust to TS) applies to all command inputs/outputs, same as the browser domain.

---

## Cascade Rules

| Trigger | Cascade |
|---------|---------|
| User closes pane | `pty_kill` -> drain-then-close ConPTY -> Job Object close kills process tree -> Channel closes -> frontend disposes xterm + addons (frees WebGL context) -> layout tree reflows -> persisted layout updates |
| `claude` process exits on its own | reader thread observes EOF -> exit notification -> pane shows exited state (close or respawn affordance; design decides) -> renderer context freed |
| App shutdown | PaneRegistry drop kills all Job Objects -> no orphaned conhost/node trees; ordered drain on pre-24H2 |
| Pane loses focus | `terminalFocus` flag decrements -> app shortcuts re-enable -> renderer may demote to DOM if budget pressured |
| `webglcontextlost` | pane demotes to DOM renderer permanently for that pane (re-promotion optional, design decides) |
| Project deleted/hidden in browser | no cascade to running panes (pane holds its own cwd); spawn pickers just stop offering it |
| Layout restore references a dead cwd | pane spawns anyway (claude handles missing context) or prompts; design decides |

---

## Event / Data Flow

### Output path (hot, Channel only)

```
claude writes to ConPTY
  -> reader thread drains (respecting paused flag)
  -> coalescer batches (~16-64 KB or few-ms window)
  -> OutputSink (tauri::ipc::Channel, binary)
  -> ipc/pty.ts channel handler
  -> term.write(bytes, callback)
  -> callback decrements pending counter
  -> watermark check: >500 KB pending => ptyPause; <64 KB => ptyResume
```

### Input path

```
keystroke/paste in focused TerminalPane
  -> xterm onData
  -> ptyWrite(paneId, data)            [invoke]
  -> PtyManager.write -> ConPTY -> claude TUI
(image paste: xterm forwards natively; no Claudius pipeline, ADR-015 retired)
```

### Resize path

```
window/split drag
  -> per-pane ResizeObserver
  -> ~75 ms debounce
  -> fit addon recomputes cols/rows
  -> ptyResize(paneId, cols, rows)
  -> ConPTY resize (RESIZE_QUIRK flag set) -> claude repaints once, not per tick
```

### Spawn path

```
user picks project + config dir (browser data feeds the picker)
  -> SpawnConfig { cwd, config_dir, cols, rows }
  -> ptySpawn(config, new Channel)
  -> launch.rs builds env: CLAUDE_CODE_NO_FLICKER=1, env_remove CLAUDECODE,
     env_remove ANTHROPIC_API_KEY, CLAUDE_CONFIG_DIR if set
  -> portable-pty opens ConPTY, spawns claude, assigns Job Object
  -> reader thread starts -> PaneId returned -> grid binds pane -> layout persisted
```

### Focus / shortcut path

```
pane gains focus
  -> acquireContextFlag('terminalFocus')
  -> command registry suppresses conflicting app shortcuts
  -> all keys flow to xterm -> pty_write
pane blurs -> releaseContextFlag('terminalFocus') -> app shortcuts restored
```
