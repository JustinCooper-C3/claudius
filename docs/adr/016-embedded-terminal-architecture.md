# ADR-016: Embedded Terminal Architecture

**Status:** Accepted
**Date:** 2026-06-10
**Supersedes:** ADR-008 (LLM Execution Architecture), ADR-012 (Persistent Process Architecture)
**Retires:** ADR-015 (Image Attachment Pipeline)
**Amends:** ADR-014 (Session Controller Architecture, scope reduced to pane lifecycle)

## Context

### The policy change

On 2026-06-15, Anthropic moves Claude Code headless mode (`claude -p`, stream-json output) and the Agent SDK off the Pro/Max subscription usage pool and onto a separate, capped monthly "Agent SDK credit" billed at API list rates: $20/mo (Pro), $100/mo (Max 5x), $200/mo (Max 20x), per user, no rollover. When the credit is exhausted or unclaimed, `-p` and SDK requests fail hard unless pay-per-token overage is enabled. Effective usage is roughly 25x less than the subscription pool for the same dollar value.

**Interactive Claude Code in a terminal or IDE is explicitly unaffected** and continues to draw from normal subscription limits. The official help center states the credit covers "the `claude -p` command in Claude Code (non-interactive mode)" while "Interactive Claude Code in the terminal or IDE continues to use your subscription usage limits exactly as before."

Claudius's entire execution path (ADR-008 Second Amendment, ADR-012) is built on exactly the surface being reclassified: `claude -p --output-format stream-json` and bidirectional stream-json. Under the credit, a Max 20x development workflow would exhaust $200 of API-rate usage in days. The headless integration is not banned, but it is economically nonviable as the primary path.

### The secondary realization

The headless integration was always a partial port. Claude Code's TUI handles slash commands, skills, subagent display, permission UX, plan mode, image paste, themes, and dozens of interaction patterns that Claudius never reimplemented on top of the JSON stream and realistically never would have at parity. Wrapping the interactive TUI delivers all of it for free, which is the logical conclusion of ADR-008's own amendment rationale: "Don't compete with your provider's agent loop. Compete with everything around it." The terminal is the purest form of full-capability wrapping.

### Terms-of-service positioning

What Anthropic banned (Jan-Apr 2026) is extracting consumer OAuth tokens for use in third-party API clients, and offering claude.ai login or rate limits inside third-party products. Running the real `claude` binary on the user's own machine under the user's own login has never been enforced against; billing classification is surface-based (TUI = interactive). PTY-wrapping the interactive CLI is a gray zone Anthropic has not addressed, and shipping tools (Happy Coder, claude-code-web, CCUI) operate publicly on this model. Risk of reclassification exists and is accepted; see Risks.

## Decision

Claudius embeds the **real interactive Claude Code TUI** in PTY-backed terminals rendered with xterm.js, arranged in a user-controlled split grid (rows x columns). The headless provider stack is **removed entirely**, not demoted to an option. The last commit containing it is tagged `headless-final` (bc77c82) for recovery.

This is terminal-only for now: no hybrid chat view, no live structured-event rendering. The session/project browser (ADR-010 read-only JSONL reading) is unaffected and remains the structured-data surface for history.

### Architecture

```
Vue 3 (WebView2)
  TerminalGrid (Splitpanes)
    TerminalPane (xterm.js + fit addon, WebGL with DOM fallback)
      input/resize/kill -> Tauri commands (pty_write, pty_resize, pty_kill)
      output <- tauri::ipc::Channel (binary, coalesced)

Rust (Tauri v2)
  PaneRegistry (managed state)
    PtySession per pane
      portable-pty (ConPTY backend)
      Job Object per pane (process tree kill)
      reader thread -> coalescer -> Channel
      child: claude (interactive)
        env: CLAUDE_CODE_NO_FLICKER=1, CLAUDECODE stripped
        cwd: pane's project directory
        CLAUDE_CONFIG_DIR: pane's account/config isolation (reused from existing provider env handling)
```

### Technical decisions

1. **PTY crate: `portable-pty`** (wezterm project). Battle-tested on Windows ConPTY, trait-based backend selection. Ship on upstream portable-pty first; a vendored or forked patch adding modern ConPTY creation flags (`PSEUDOCONSOLE_RESIZE_QUIRK`, `PSEUDOCONSOLE_PASSTHROUGH_MODE` on Win11 22H2+) is a documented follow-up applied only if resize artifacts prove unacceptable after the debounced-resize mitigation (amended 2026-06-10 during pty-terminal-core design). Do NOT enable `PSEUDOCONSOLE_WIN32_INPUT_MODE`: xterm.js does not implement win32-input-mode decoding.

2. **Process tree cleanup: Job Objects.** `TerminateProcess` does not kill grandchildren on Windows, and `claude` (Node) spawns children. Each pane's child process is assigned to a Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`. Output pipe must be drained through `ClosePseudoConsole` on pre-24H2 Windows to avoid the documented deadlock.

3. **IPC transport: `tauri::ipc::Channel` per pane** for PTY output. Tauri's event system is documented as unsuitable for high-throughput streaming. Output is coalesced in the reader thread (drain available bytes up to ~16-64 KB or a few ms window per message). Input, resize, and lifecycle go through plain invoke commands.

4. **Flow control: watermark pause/resume.** Frontend tracks xterm.js write-buffer depth and toggles pty pause/resume at high/low watermarks (~500 KB / 64 KB), mirroring the xterm.js flow control guide. Mandatory, not optional: one runaway command in one pane can otherwise OOM the webview or starve sibling panes.

5. **Renderer: `@xterm/addon-webgl` with automatic DOM fallback.** The canvas addon is deprecated (removed in xterm v6). Browsers cap live WebGL contexts at roughly 8-16 per page, so WebGL contexts are budgeted (~8): focused/visible panes get WebGL, background panes demote to the DOM renderer, `webglcontextlost` downgrades a pane at runtime. Scrollback capped at 1000-2000 lines per pane (Claude Code's fullscreen mode uses the alternate screen and barely needs it).

6. **Resize: debounced fit.** Per-pane ResizeObserver -> debounced (~75 ms) `fit()` -> `pty_resize(cols, rows)`. ConPTY synthesizes full-screen repaints on resize; resize storms across N panes during a window drag must be damped.

7. **Layout: Splitpanes** (Vue 3 native, nested horizontal/vertical splits, resize events). Dockview deferred as the upgrade path if drag-to-rearrange docking is wanted later. Layout state persists per ADR-011 in `~/.claudius/`.

8. **Claude launch config:** every pane spawns interactive `claude` with `CLAUDE_CODE_NO_FLICKER=1` (fullscreen/alt-screen renderer, built for xterm.js-class embedded terminals), `CLAUDECODE` env stripped (nested invocation, carried over from the headless implementation), per-pane working directory and `CLAUDE_CONFIG_DIR`. Host shell semantics are PowerShell-compatible; Git Bash is not a supported host.

9. **Keyboard shortcuts: terminal-focus context flag.** When a terminal pane owns focus, keystrokes belong to Claude Code. The existing command/shortcut system (ADR-013) gains a `terminalFocus` context flag; app shortcuts that conflict with terminal input are disabled in that context rather than reserving a modifier namespace. Revisit if users report shortcut starvation.

### What is removed vs what survives

| Component | Fate |
|-----------|------|
| `features/provider/stream.rs` (stream-json reader) | Removed |
| `features/provider/cli_types.rs` (CLI event deserialization) | Removed |
| `features/provider/persistent.rs`, `session_process.rs`, `stdin_writer.rs`, `process_monitor.rs` | Removed |
| `claude -p` / bidirectional invocation in `process.rs` | Removed; env/config-dir handling extracted and reused for PTY spawn |
| Provider Tauri commands + `src/ipc/provider.ts` + live chat execution path | Removed |
| Image attachment pipeline (ADR-015) | Removed; Claude Code TUI handles image paste natively, xterm.js forwards it |
| `features/browser/` (scanner, jsonl_parser, registry) | **Survives unchanged**: powers project/session history browsing per ADR-010 |
| Session/project browser UI, command palette, shortcut system, settings | Survive |
| SessionController (ADR-014) | Survives, scope reduced: pane/terminal lifecycle, not message-stream state |
| `~/.claudius/` registry, accounts, preferences (ADR-011) | Survives; gains terminal layout persistence |

## Alternatives Considered

### Accept credit metering, keep headless as primary

Claim the Agent SDK credit and continue with stream-json. Rejected: $200/mo at API list rates is roughly 25x less effective usage than the Max subscription pool, with hard failures on exhaustion. Unusable for daily multi-session development.

### API key billing

Move execution to pay-per-token API billing. Rejected: abandons the subscription economics that motivated the architecture (ADR-008's "$0/call" premise).

### Keep headless as a demoted opt-in mode

Retain the stream-json stack behind a setting for users with credit/API budget. Rejected by the founder: carrying ~5K lines of parser and process-state machinery for a secondary path is maintenance drag; the code is recoverable from the `headless-final` tag if a sanctioned programmatic surface becomes viable again.

### Hybrid: terminal + live JSONL tailing for structured chat views

Tail `~/.claude/projects/<slug>/<uuid>.jsonl` while the terminal runs to feed the existing chat rendering. Deferred, not rejected: the TUI already renders commands, skills, subagents, and permissions natively, and Claudius never ported those to chat parity. JSONL tailing remains the obvious future path for structured augmentation (dashboards, notifications, cross-session status) without touching execution.

## Consequences

**Positive:**
- Execution bills as interactive subscription usage: full Pro/Max pool, no credit cap.
- Full Claude Code feature surface for free: slash commands, skills, subagents, plan mode, permission UX, image paste, themes, future features on day one.
- Deletes ~5K lines of wire-format coupling (stream parser, CLI event types, process state machines) and the entire class of "CLI changed its JSON schema" breakage.
- Split-screen multi-session work becomes the headline feature instead of a stretch goal.
- Differentiated position: existing Claude Code GUIs (opcode, T3 Code) are headless/structured-parsing designs facing the same June 15 cliff.

**Negative:**
- Loss of structured execution data at runtime: no programmatic message stream, no typed tool events, no programmatic permission interception. Claudius becomes a terminal host + session browser until JSONL tailing lands.
- Frontend chat execution UI (live thread rendering, ChatInput send path) goes dormant.
- Terminal emulation is a new, deep subsystem (PTY lifecycle, flow control, renderer budgets) with Windows-specific sharp edges.
- Programmatic orchestration (workflow DAGs driving prompts) loses its transport; future automation must use sanctioned surfaces or synthetic terminal input.

**Risks:**
- **Reclassification risk:** Anthropic could decide PTY-embedded TUIs count as programmatic. Unenforced today, surface-based billing suggests otherwise, but the posture can change. Mitigation: Claudius runs the unmodified binary under the user's own login; no token extraction, no login brokering.
- **ConPTY lifecycle hangs / orphaned conhost processes** on pre-24H2 Windows. Mitigation: drain-then-close ordering, Job Objects, integration tests on Win10.
- **Claude Code Windows rendering regressions** (ConPTY repaint bugs recur across CLI versions). Mitigation: fullscreen mode default, track CLI versions, smoke-test on update.
- **WebGL context exhaustion** with large grids. Mitigation: context budget + DOM fallback, cap practical grid size (~8-12 panes).
- **Throughput saturation** of the single WebView2 IPC pipe. Mitigation: coalescing + watermark flow control from day one.

## References

- Agent SDK credit policy: https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan
- Headless mode docs (June 15 banner): https://code.claude.com/docs/en/headless
- Fullscreen renderer (`CLAUDE_CODE_NO_FLICKER`): https://code.claude.com/docs/en/fullscreen
- Tauri IPC guidance (events vs channels): https://v2.tauri.app/concept/inter-process-communication/
- xterm.js flow control guide: https://xtermjs.org/docs/guides/flowcontrol/
- xterm.js shared-context issue (WebGL limits): https://github.com/xtermjs/xterm.js/issues/4379
- ConPTY close deadlock: https://github.com/microsoft/terminal/issues/17688
- portable-pty: https://docs.rs/portable-pty
- Reference implementation (Tauri 2 + portable-pty): https://github.com/Tnze/tauri-plugin-pty
- Prior art running interactive Claude Code under PTY + xterm.js: https://github.com/vultuk/claude-code-web
- VS Code terminal renderer strategy: https://code.visualstudio.com/docs/terminal/appearance
- ADR-008: LLM Execution Architecture (superseded)
- ADR-012: Persistent Process Architecture (superseded)
- ADR-010: Claude Code Data Integration (unchanged, session browser contract)
- ADR-011: Claudius User Data Directory (unchanged, gains layout persistence)
- ADR-013: Keyboard Shortcut System (gains `terminalFocus` context flag)
- ADR-014: Session Controller Architecture (amended, pane-scoped)
- Recovery tag: `headless-final` (commit bc77c82)
