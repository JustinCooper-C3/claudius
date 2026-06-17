# ADR-012: Persistent Process Architecture

**Status:** Superseded by [ADR-016: Embedded Terminal Architecture](016-embedded-terminal-architecture.md) (2026-06-10)
**Date:** 2026-03-10

**Supersession note (2026-06-10):** Bidirectional stream-json is part of the headless surface that Anthropic's June 15, 2026 billing change moved to a capped credit. The persistent process stack (`persistent.rs`, `session_process.rs`, `stdin_writer.rs`, `process_monitor.rs`) was removed; last commit containing it is tagged `headless-final`. The interactive TUI under PTY (ADR-016) natively provides what this ADR engineered: persistent context, permission UX, and subagent visibility.

**Frontend Companion:** [ADR-014: Session Controller Architecture](014-session-controller-architecture.md) defines the frontend counterpart, a per-session `SessionController` that owns the process handle, execution state, and message routing. The backend `SessionProcess` maps to the frontend `SessionController`.

## Context

Claudius's current Claude Code integration (ADR-008, Second Amendment) spawns a fresh CLI process per interaction turn: `claude -p "prompt" --output-format stream-json --verbose`. This spawn-per-turn model has three significant limitations:

1. **Token waste.** Each process loads the full global config (~50K tokens of system prompt, CLAUDE.md, settings, memory) on startup. For a 10-turn session, that is ~500K tokens burned on config alone.
2. **No subagent visibility.** Claude Code's internal Agent tool spawns in-process subagents (Explore, Plan, General-purpose) and supports background agents. Spawn-per-turn treats each turn as isolated -- subagent activity is invisible and background agents cannot persist across turns.
3. **Permission bypass.** Without a persistent process, there is no channel for programmatic permission handling. The current workaround is `--dangerously-skip-permissions`, which is a security concern. Interactive TTY permission prompts are not possible in headless mode.
4. **No background agent support.** Claude Code's `run_in_background: true` subagents execute concurrently within a single process. Spawn-per-turn kills the process after each turn, terminating any background work.

Claude Code now supports bidirectional stream-json mode (`--input-format stream-json --output-format stream-json`) which keeps a single process alive across multiple turns, communicating via stdin/stdout JSON pipes. This mode also introduces a `control_request`/`control_response` protocol for permission interception.

## Decision

Claudius adopts bidirectional stream-json mode for a **persistent Claude Code process per active session**. Spawn-per-turn is retained for one-shot scripts and ephemeral tasks.

### Key aspects

1. **Single long-lived process per session.** Spawn once on the first prompt, communicate via stdin/stdout JSON pipe, keep alive until the session closes or the user navigates away.

2. **Permission interception.** Handle `control_request` events from stdout to show permission UI in Claudius. Write `control_response` to stdin with the user's decision. Eliminates `--dangerously-skip-permissions`.

3. **Subagent visibility.** Parse `parent_tool_use_id` on stream events to identify subagent activity. Render subagent work as nested UI elements (collapsible tree of agent activity).

4. **Token overhead elimination.** Config loads once on process startup. Subsequent turns inherit the loaded context with zero additional config overhead.

5. **Background agent support.** Claude Code's internal background tasks function normally within the persistent process. Claudius monitors their events and surfaces progress in the UI.

6. **Fallback to spawn-per-turn.** One-shot scripts, ephemeral tasks, and crash recovery use the existing spawn-per-turn model. When a persistent process dies unexpectedly, Claudius respawns with `--resume <session_id>`.

### Architecture

```
Claudius (Tauri)
  └── SessionProcess (one per active session)
        ├── stdin:  JSON messages (user prompts, control_responses)
        ├── stdout: JSON events (assistant messages, control_requests, subagent events)
        ├── Lifecycle: spawn on first prompt, keep alive, kill on session close
        ├── Reconnect: if process dies, respawn with --resume <session_id>
        └── Isolation: CLAUDE_CONFIG_DIR per session, worktrees for parallel sessions
```

### Process lifecycle

```
Session opened:
  1. Spawn: claude --input-format stream-json --output-format stream-json --resume <id>
  2. Wait for system event (confirms process ready)
  3. Forward user prompts to stdin as JSON

During session:
  4. Read stdout line-by-line, parse JSON events
  5. On assistant events: forward to UI (text, thinking, tool_use)
  6. On control_request: show permission dialog -> write control_response to stdin
  7. On subagent events (parent_tool_use_id present): render in nested UI

Session closed or navigated away:
  8. Close stdin (signals EOF to process)
  9. Wait for process exit with timeout
  10. Force kill if process does not exit gracefully

Crash recovery:
  11. Detect: stdout EOF or unexpected process exit
  12. Log crash details (exit code, last event)
  13. Respawn: repeat from step 1 with same session ID
```

### What changes in the provider layer

The `ClaudeCodeProvider` trait and implementation (`crates/claudius-core/src/features/provider/`) gain a new execution mode:

- **`ExecutionMode::Persistent`** -- bidirectional stream-json, process stays alive
- **`ExecutionMode::OneShot`** -- current spawn-per-turn behavior (retained)

The `Provider` trait remains unchanged at the interface level. The execution mode is selected based on context: interactive sessions use `Persistent`, script/automation tasks use `OneShot`.

## Alternatives Considered

### Keep spawn-per-turn with token optimization only

Apply the 4-layer isolation strategy (`--setting-sources 'project,local'`, scoped working dir, git boundary, empty plugin dir) to reduce per-turn overhead from ~50K to ~5K tokens without changing the process model.

Rejected: This addresses token waste but not subagent visibility, permission handling, or background agent support. These capabilities require a persistent process.

### Agent SDK (TypeScript) via Node.js bridge

Use `@anthropic-ai/claude-agent-sdk` for native async generator access to the agent loop, with hooks for `PreToolUse`/`PostToolUse` permission interception.

Rejected: Adding a Node.js/Bun runtime dependency to a Rust/Tauri application introduces unnecessary complexity. The CLI pipe approach provides equivalent functionality. The SDK's hook system informs the design of Claudius's permission interception, but the implementation uses the CLI's `control_request`/`control_response` protocol instead.

### Custom MCP permission tool (`--permission-prompt-tool`)

Use the `--permission-prompt-tool` flag to route permission prompts through a custom MCP tool that Claudius hosts.

Deferred: This is a viable alternative to `control_request`/`control_response` and may be explored as a complementary mechanism. The bidirectional stream protocol is simpler for the initial implementation since it does not require running an MCP server.

## Consequences

**Positive:**
- ~10x token savings for multi-turn sessions (config loads once instead of per turn)
- Full subagent and background task support -- Claudius becomes a true orchestration layer
- Proper permission handling without security bypasses
- Subagent UI visibility enables rich agent activity rendering
- Enables future features: custom subagent definitions (`--agents`), budget caps (`--max-budget-usd`), turn limits (`--max-turns`)

**Negative:**
- Process lifecycle management complexity: keepalive monitoring, crash detection, graceful shutdown, orphan cleanup
- Must handle known bugs: ResultMessage not emitted (#30333), SIGTERM after 3-10 min (#29642), orphaned bash processes (#17764), background agents continuing after stop (#28570)
- Single point of failure per session -- process crash interrupts the session (mitigated by auto-respawn with `--resume`)
- Two execution modes to maintain (`Persistent` and `OneShot`)

**Risks:**
- Bug #29642 (SIGTERM after 3-10 min in headless sessions) could make persistent processes unreliable. Mitigation: implement heartbeat monitoring and auto-respawn. If the bug is not fixed upstream, fall back to spawn-per-turn with token optimization.
- Bidirectional stream-json is a newer feature with less battle-testing than one-shot headless mode. Mitigation: retain spawn-per-turn as fallback; implement feature flag to switch between modes.
- `control_request`/`control_response` protocol may change as Claude Code evolves. Mitigation: isolate protocol handling behind an abstraction; `serde(default)` for forward compatibility.

## Migration

- **Phase 1:** Add persistent process mode alongside existing spawn-per-turn. Feature-flagged, off by default.
- **Phase 2:** Permission interception UI -- render `control_request` events as permission dialogs, write `control_response` on user decision.
- **Phase 3:** Subagent event rendering -- parse `parent_tool_use_id`, build nested activity UI.
- **Phase 4:** Deprecate spawn-per-turn for interactive sessions. Retain for one-shot scripts and automation.

> **Implementation deviation (2026-03-11):** The implementation spec (`docs/specs/20260310-persistent-process/`) ships Phases 1-3 together with persistent mode **on by default**, rather than the incremental rollout proposed above. Rationale: permission interception (Phase 2) and subagent visibility (Phase 3) are tightly coupled to the persistent process -- shipping Phase 1 alone would mean running persistent mode with no permission handling, which is worse than the current spawn-per-turn approach. The feature flag is retained for fallback/degradation but defaults to enabled.

## References

- ADR-008: LLM Execution Architecture (`docs/adr/008-llm-execution-architecture.md`) -- spawn-per-turn remains for one-shot mode, persistent process becomes default for interactive sessions
- ADR-010: Claude Code Data Integration (`docs/adr/010-claude-code-data-integration.md`) -- read-only contract for session data
- Persistent process research: `docs/research/20260310-persistent-process-architecture/synthesis.md`
- Claude Code CLI Reference: https://docs.anthropic.com/en/docs/claude-code/cli-reference
- Claude Code Headless Mode: https://docs.anthropic.com/en/docs/claude-code/headless-mode
- Claude Code Sub-Agents: https://docs.anthropic.com/en/docs/claude-code/sub-agents
- ClaudeCodeProvider impl: `crates/claudius-core/src/features/provider/claude_code.rs`
- Process spawning: `crates/claudius-core/src/features/provider/process.rs`
- Stream reader: `crates/claudius-core/src/features/provider/stream.rs`
