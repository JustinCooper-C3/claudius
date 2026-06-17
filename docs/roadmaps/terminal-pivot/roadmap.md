# Terminal Pivot Roadmap

> **Goal:** Replace the economically defunct headless `claude -p` integration with the real interactive Claude Code TUI, embedded in PTY-backed xterm.js terminals arranged in a user-controlled split-screen grid (rows x columns) on Windows.

**Authoritative ADR:** `docs/adr/016-embedded-terminal-architecture.md` records all locked decisions. ADRs 008 and 012 are superseded, ADR-015 is retired, ADR-014 is amended (controllers become pane-scoped). ADR-010 (read-only session browsing) and ADR-011 (`~/.claudius/` user data) are unchanged.

**Why now:** Anthropic's June 15, 2026 billing change moves `claude -p` and Agent SDK usage on Pro/Max plans to a capped monthly credit billed at API list rates. Interactive terminal use stays on subscription limits. The entire Claudius execution path (bidirectional stream-json, ADR-012) sits on exactly the surface being reclassified. The interactive TUI also delivers slash commands, skills, subagents, plan mode, permission UX, and image paste natively, none of which Claudius ever reached parity on.

---

## Current State

The headless provider stack is fully built and working: ~5.8K lines in `crates/claudius-core/src/features/provider/` (stream parser, CLI event types, persistent process machinery), provider Tauri commands, a typed IPC layer, per-session controllers with live message-stream rendering, and an image attachment pipeline. All of it targets the surface being repriced and is removed by this milestone. The recovery tag `headless-final` (commit 5d9dc58) preserves the last commit containing it.

The session/project browser (`features/browser/`: scanner, jsonl_parser, registry, session_cache) reads `~/.claude/` JSONL history read-only per ADR-010 and survives unchanged, as do the sidebar, command palette, keyboard shortcut system, settings, and `~/.claudius/` registry.

xterm.js was removed in the session 7 terminal cut; it returns as the rendering core of this milestone. No PTY infrastructure exists anywhere in the codebase today.

See `platform-inventory.md` for the full snapshot and `domain-analysis.md` for the technical deep-dive.

---

## Features

Each feature becomes one spec under `docs/specs/` (date prefix 20260610). Estimates are sprint points.

### 1. Headless Teardown (`20260610-headless-teardown`, ~8 SP)

Remove the entire headless provider stack from backend and frontend, preserving only the pieces the PTY world reuses. This is a deletion-heavy spec with one extraction: the Claude launch environment handling (`CLAUDECODE` strip, `ANTHROPIC_API_KEY` strip, `CLAUDE_CONFIG_DIR` isolation) moves out of `process.rs` into a standalone module that the PTY spawn path consumes later.

- Delete `features/provider/` stream.rs, cli_types.rs, persistent.rs, session_process.rs, stdin_writer.rs, process_monitor.rs, claude_code.rs, and the `-p` invocation paths in process.rs
- Extract env/config-dir handling from process.rs into a reusable launch-config module before deleting the rest
- Delete provider Tauri commands, provider events, and `src/ipc/provider.ts`
- Delete the live chat execution path: ChatInput send path, message-stream handling in SessionController, useProviderStore execution methods
- Delete the image attachment pipeline (ADR-015): paste cache backend, paste cache commands and IPC, image paste composable and components
- Keep `features/browser/` and all session/project browser UI untouched; JSONL history preview must still work after teardown
- All builds, tests, and lints green at the end; no dead `mod` declarations or orphaned barrel exports

### 2. PTY Terminal Core (`20260610-pty-terminal-core`, ~13 SP)

The Rust PTY subsystem: spawn interactive `claude` processes inside ConPTY pseudo-consoles, stream their output to the frontend over per-pane binary channels, and guarantee clean process-tree teardown on Windows.

- `portable-pty` (ConPTY backend), vendored or forked to add `PSEUDOCONSOLE_RESIZE_QUIRK` and `PSEUDOCONSOLE_PASSTHROUGH_MODE` creation flags; `PSEUDOCONSOLE_WIN32_INPUT_MODE` explicitly NOT enabled (xterm.js cannot decode it)
- `PaneRegistry` in Tauri managed state; one `PtySession` per pane
- Commands: `pty_spawn`, `pty_write`, `pty_resize`, `pty_kill`, `pty_pause`, `pty_resume` (thin handlers, typed `PtyError`)
- Per-pane `tauri::ipc::Channel` for binary output, with reader-thread coalescing (drain up to ~16-64 KB or a few-ms window per message)
- Job Object per pane (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) so killing a pane kills the whole `claude` process tree
- Drain-then-close ConPTY ordering to avoid the documented `ClosePseudoConsole` deadlock on pre-24H2 Windows
- Interactive `claude` launch config: `CLAUDE_CODE_NO_FLICKER=1`, `CLAUDECODE` stripped, per-pane cwd and `CLAUDE_CONFIG_DIR`, reusing the launch module extracted in Feature 1

### 3. Terminal Grid (`20260610-terminal-grid`, ~16 SP)

The frontend terminal experience: xterm.js panes in a user-controlled split grid, with renderer budgeting, flow control, resize damping, keyboard-shortcut coexistence, and layout persistence.

- `TerminalPane` component: `@xterm/xterm` plus fit addon, typed IPC wrapper (`src/ipc/pty.ts`), input forwarding, scrollback capped at 1000-2000 lines
- WebGL renderer with automatic DOM fallback: ~8-context budget, focused/visible panes get WebGL, background panes demote to DOM, `webglcontextlost` downgrades at runtime
- Watermark flow control wired to `pty_pause`/`pty_resume` (~500 KB high / 64 KB low write-buffer watermarks); mandatory, one runaway pane must not OOM the webview
- `TerminalGrid` layout on Splitpanes: nested horizontal/vertical splits, add/close/split pane controls
- Per-pane ResizeObserver feeding a debounced (~75 ms) `fit()` then `pty_resize`, damping ConPTY repaint storms during window drags
- `terminalFocus` context flag in the existing command registry (ADR-013): app shortcuts that conflict with terminal input yield while a pane owns focus
- Layout persistence in `~/.claudius/` per ADR-011 (grid structure, pane cwd/config bindings)
- Pane lifecycle integration with SessionController per amended ADR-014: controllers become pane-scoped (PTY handle, focus, layout position), not message-stream state

---

## Dependency Graph

```
1. headless-teardown
      |  (extracted claude launch-config module)
      v
2. pty-terminal-core
      |  (pty_* commands + per-pane Channel contract)
      v
3. terminal-grid
```

Features 1 and 2 touch almost disjoint code (deletion vs new `pty` domain); the only coupling is the extracted launch-config module. Whether they can run as parallel specs is Open Question 4. Feature 3 hard-depends on Feature 2's command surface.

Total: ~37 SP.

---

## Beyond This Milestone

Deferred deliberately; listed here so specs do not accidentally build toward them:

- **Live JSONL tailing:** tail `~/.claude/projects/<slug>/<uuid>.jsonl` alongside a running pane to feed structured dashboards, notifications, and cross-session status without touching execution. The obvious next milestone once the terminal core is stable.
- **Hybrid chat view:** re-light the dormant chat rendering against tailed JSONL for a structured live view next to the terminal.
- **Dockview docking upgrade:** replace Splitpanes if drag-to-rearrange docking and floating panes are wanted.
- **Sanctioned programmatic surfaces:** if Anthropic ships a subscription-priced programmatic API, the `headless-final` tag preserves a working integration to resurrect.

---

## Open Questions

1. **Pane and session-browser interplay.** What does clicking a historical session in the browser do in the terminal world: open the read-only JSONL preview (as today), spawn a pane running `claude --resume <session-id>` in that project, or offer both? Same question for the New Session flow (does NewSessionModal become a "spawn pane with project/config" picker?). This shapes terminal-grid scope and should be settled before its requirements phase.
2. **Fate of dormant chat surfaces.** History rendering (ChatThread, message components, JSONL transform) stays for the browser preview either way. But live-execution-only surfaces (ChatInput, StreamingPill, slash-command autocomplete, live todo tracking) and backend code whose only consumer was headless execution (`core/provider/` types, `model_router`) need a verdict: delete in teardown (clean slate, recoverable from `headless-final`) or leave dormant for the JSONL-tailing milestone.
3. **Max pane count policy.** ADR-016 caps the practical grid at ~8-12 panes via the WebGL budget, but does the UI enforce a hard cap, warn softly, or allow unbounded panes with DOM-renderer demotion only?
4. **Parallel spec execution.** May headless-teardown and pty-terminal-core run as parallel sessions? They are nearly disjoint, but the launch-config extraction must land before PTY spawn consumes it, and both touch `features/` barrels and command registration in `lib.rs`.
