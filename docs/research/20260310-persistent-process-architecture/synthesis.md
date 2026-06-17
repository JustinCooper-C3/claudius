# Persistent Process Architecture -- Research Synthesis

> **Research Project:** `20260310-persistent-process-architecture`
> **Synthesized:** 2026-03-10
> **Goals Addressed:** Evaluate bidirectional stream-json mode for persistent Claude Code process lifecycle

---

## 1. Research Summary

Claudius currently spawns a fresh Claude Code CLI process per interaction turn (`claude -p "prompt" --output-format stream-json --verbose`). This spawn-per-turn model works but wastes approximately 50K tokens on config loading overhead each time, prevents proper use of Claude Code's internal Agent tool (subagents, background tasks), and forces permission handling through `--dangerously-skip-permissions` rather than programmatic interception.

Claude Code's bidirectional stream-json mode (`--input-format stream-json --output-format stream-json`) keeps a single process alive across multiple turns, communicating over stdin/stdout JSON pipes. This eliminates per-turn config loading, enables full subagent visibility, and introduces a `control_request`/`control_response` protocol for permission interception -- allowing Claudius to present permission UI natively rather than bypassing permissions entirely.

The research also reveals a rich subagent architecture running in-process within Claude Code, new CLI capabilities added since the original POC, concurrency patterns using git worktrees, and a set of known bugs that any persistent process implementation must account for.

---

## 2. Current Architecture (Spawn-Per-Turn)

The existing `ClaudeCodeProvider` (ADR-008, Second Amendment) spawns a new process for every user interaction:

```
User prompt -> spawn `claude -p "..." --output-format stream-json --verbose` -> read stdout -> process exits
```

**Characteristics:**
- Each turn is a fresh OS process with full config loading (~50K tokens of system prompt, settings, CLAUDE.md, memory)
- Session continuity achieved via `--resume <session_id>`, but the process still loads everything from scratch
- No visibility into internal agent activity -- subagent tool calls appear as opaque blocks
- Permission handling requires `--dangerously-skip-permissions` (security concern) or manual TTY interaction (not possible in headless mode)
- Process lifecycle is simple: spawn, read, done. No keepalive, no crash recovery needed

**Pain Points:**
- ~50K token overhead per turn is wasteful on Max quota and adds latency
- Cannot leverage Claude Code's Agent tool properly -- each turn is isolated, so background agents and multi-step internal planning don't persist
- No way to intercept permissions programmatically
- No streaming of subagent activity to UI

---

## 3. Bidirectional Stream-JSON Mode

Claude Code supports a persistent process mode where both input and output use stream-json:

```
claude --input-format stream-json --output-format stream-json [--verbose] [--resume <id>]
```

**How It Works:**
- Process starts and stays alive, listening on stdin for JSON messages
- Each user message is written to stdin as a JSON object
- Responses stream back on stdout as JSON events (same format as current `--output-format stream-json`)
- Multi-turn conversation happens over a single pipe -- no respawn, no config reload
- The SDK acts as both client and server on the same channel

**Permission Protocol:**
- When Claude Code needs permission for a tool use, it emits a `control_request` event on stdout
- The parent process (Claudius) evaluates the request and writes a `control_response` back on stdin
- This enables programmatic permission handling -- Claudius can show a permission dialog in the UI, apply auto-approve rules, or deny dangerous operations
- Eliminates the need for `--dangerously-skip-permissions`

**Token Savings:**
- Config loads once on process startup (first turn)
- Subsequent turns inherit the loaded context -- no re-reading of CLAUDE.md, settings, system prompt
- Estimated savings: ~50K tokens per turn after the first, or ~10x reduction for a typical 10-turn session

---

## 4. Subagent Architecture

Claude Code's Agent tool spawns subagents that run **in-process** (not as separate OS processes). These are isolated context windows within the same Claude Code process.

**Subagent Types:**
- **Explore** -- Uses Haiku model, read-only tools. For codebase exploration and information gathering.
- **Plan** -- Read-only tools. For planning and analysis without side effects.
- **General-purpose** -- Full tool access. For implementation tasks requiring file writes, bash execution, etc.

**Execution Model:**
- Subagents are spawned by the main agent via the `Agent` tool
- Background subagents (`run_in_background: true`) execute concurrently with the main agent
- All subagent events are visible in the stream via the `parent_tool_use_id` field, which links events to the originating tool use
- Subagents cannot spawn other subagents (hard constraint -- single level of nesting)

**Custom Subagent Definitions:**
- The `--agents` flag accepts inline JSON defining custom subagent configurations
- Allows Claudius to define specialized agent profiles (e.g., a security reviewer, a test writer) that Claude Code spawns internally

**Implications for Claudius:**
- Parse `parent_tool_use_id` to render subagent activity in a nested UI (e.g., collapsible tree of agent work)
- Monitor background agent progress and surface it in the session view
- Subagent visibility is only possible with persistent process mode -- spawn-per-turn loses this entirely

---

## 5. Token Overhead Mitigation

Each Claude Code subprocess loads the entire global configuration on startup, consuming approximately 50K tokens. For the persistent process model, this cost is paid once. For spawn-per-turn, four isolation layers can reduce this overhead:

**4-Layer Isolation Strategy:**
1. **Scoped working directory** -- Restrict the process to only see relevant project files
2. **Git boundary** -- Use git repository root as a natural boundary for file discovery
3. **Empty plugin directory** -- Provide a clean plugin dir to prevent loading unrelated MCP servers and plugins
4. **`--setting-sources 'project,local'`** -- Restrict settings loading to project and local sources only, skipping global and user-level configs

**Result:** Reduces per-turn overhead from ~50K to ~5K tokens for spawn-per-turn mode.

**Persistent process comparison:** Pays the full ~50K on first turn, then zero additional config overhead on subsequent turns. For sessions longer than 2 turns, persistent process is strictly more efficient.

---

## 6. Known Bugs

Any persistent process implementation must account for these known issues:

| Bug | ID | Impact | Mitigation |
|-----|----|--------|------------|
| ResultMessage not emitted after long sessions with many background subagents | #30333 | Session completion detection fails -- Claudius may not know when a turn is done | Implement timeout-based completion detection as fallback; monitor for process idle |
| Background subagents cannot access MCP tools | #13254 | Limits background agent capabilities to built-in tools only | Design workflows that don't depend on MCP in background agents |
| Orphaned bash processes from background agents | #17764 | Resource leaks accumulate over long sessions | Implement process tree monitoring; periodic cleanup of orphaned children |
| SIGTERM after 3-10 minutes in headless sessions | #29642 | Process dies unexpectedly during long-running operations | Implement keepalive heartbeat; auto-respawn with `--resume` on unexpected termination |
| Background subagents continue after stop | #28570 | Orphaned work continues consuming tokens after user cancels | Track active subagents; implement force-kill on cancel; monitor for unexpected activity post-stop |

**Risk Assessment:** Bug #29642 (SIGTERM) is the highest-impact issue for persistent process mode. A process that dies after 3-10 minutes defeats the purpose of persistence. Mitigation requires robust crash detection and automatic respawn with session resume.

---

## 7. New CLI Capabilities Since POC

The following flags and capabilities have been added since the original CLI headless POC (ADR-008, Second Amendment):

| Flag | Purpose | Relevance to Claudius |
|------|---------|----------------------|
| `--input-format stream-json` | Bidirectional JSON pipe mode | Core enabler for persistent process architecture |
| `--agents` | Inline JSON subagent definitions | Custom agent profiles for specialized tasks |
| `--agent` | Select a specific agent configuration | Agent routing per task type |
| `-w` / `--worktree` | Git worktree isolation for execution | Parallel session isolation |
| `--json-schema` | Constrain output to a JSON schema | Structured output for tool results |
| `--fallback-model` | Fallback model when primary is unavailable | Graceful degradation on quota exhaustion |
| `--permission-prompt-tool` | Custom MCP tool for permission handling | Alternative permission interception path |
| `--max-budget-usd` | Budget cap for the session | Cost control for background/autonomous tasks |
| `--max-turns` | Turn limit for the session | Prevent runaway agent loops |
| `--no-session-persistence` | Ephemeral sessions (no JSONL written) | Scratch/preview executions without polluting history |
| `--include-partial-messages` | Include partial messages in stream output | More granular streaming for UI |
| `--setting-sources` | Restrict which setting sources are loaded | Token overhead reduction (see Section 5) |
| `--chrome` | Use Chrome instead of headless browser | Browser-based tool execution |
| `--remote` / `--teleport` | Remote execution modes | Future distributed execution |

---

## 8. Concurrency

Claude Code was not designed for same-directory concurrent execution. Multiple processes operating on the same working directory can cause git conflicts, file corruption, and race conditions.

**Isolation Strategies:**

- **Git worktrees (`-w`)** -- Cleanest isolation. Each concurrent session gets its own worktree with independent branch and working tree. Claude Code natively supports this via the `-w` flag.
- **CLAUDE_CONFIG_DIR** -- Config-level isolation. Each session uses a separate config directory to prevent settings and credential conflicts. Already used by the Claudius bootstrapper (`start-claude-root.bat`).
- **Budget caps (`--max-budget-usd`)** -- Financial isolation for background tasks. Prevents a runaway background agent from burning the entire Max quota.

**Recommendation:** For parallel interactive sessions, use git worktrees. For background autonomous tasks, combine worktrees with budget caps. CLAUDE_CONFIG_DIR isolation is always applied.

---

## 9. Agent SDK

The `@anthropic-ai/claude-agent-sdk` (TypeScript) provides native programmatic access to the same agent loop that powers the CLI:

**Capabilities:**
- Async generator interface for streaming events
- Same tools, agent loop, and context management as the CLI
- Full hook system: `PreToolUse`, `PostToolUse`, `Stop`, `SessionStart`, `SessionEnd`
- Direct access to agent internals (no stdout parsing)

**Hooks:**
- `PreToolUse` -- Intercept and modify tool calls before execution (permission layer)
- `PostToolUse` -- Post-process tool results (logging, caching)
- `Stop` -- Control session termination conditions
- `SessionStart` / `SessionEnd` -- Lifecycle management

**Relevance to Claudius:**
- For a Rust/Tauri application, bridging to Node.js/Bun for the Agent SDK adds runtime complexity
- The CLI pipe approach (`--input-format stream-json --output-format stream-json`) provides equivalent functionality without the Node.js dependency
- The SDK is more relevant for TypeScript-native applications or future Claudius web deployment
- Hook patterns from the SDK inform the design of Claudius's permission interception layer (the `control_request`/`control_response` protocol maps to `PreToolUse`/`PostToolUse`)

---

## 10. Architectural Recommendation

Adopt bidirectional stream-json mode as the default for interactive sessions. Keep spawn-per-turn for one-shot scripts and ephemeral tasks.

```
Interactive Session (persistent process):
  Claudius spawns: claude --input-format stream-json --output-format stream-json --resume <id>
    ├── Turn 1: write prompt to stdin -> read events from stdout
    ├── Turn 2: write prompt to stdin -> read events from stdout (no config reload)
    ├── Permission: read control_request -> show UI -> write control_response
    ├── Subagent: parse parent_tool_use_id -> render nested activity
    └── Session end: close stdin -> process exits gracefully

One-Shot Task (spawn-per-turn, retained):
  Claudius spawns: claude -p "..." --output-format stream-json --setting-sources 'project,local'
    ├── Single turn execution
    ├── Process exits on completion
    └── ~5K token overhead (with isolation layers)

Crash Recovery:
  Process dies unexpectedly (Bug #29642 or other)
    ├── Detect: stdout EOF or process exit code
    ├── Respawn: claude --input-format stream-json --output-format stream-json --resume <session_id>
    └── Resume: continue from last known state
```

---

## 11. Sources

### Official Documentation
- Claude Code CLI Reference: https://docs.anthropic.com/en/docs/claude-code/cli-reference
- Claude Code SDK Overview: https://docs.anthropic.com/en/docs/claude-code/sdk
- Claude Code Headless Mode: https://docs.anthropic.com/en/docs/claude-code/headless-mode
- Claude Code Sub-Agents: https://docs.anthropic.com/en/docs/claude-code/sub-agents
- Agent SDK npm: https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk

### GitHub Issues (Known Bugs)
- ResultMessage not emitted: https://github.com/anthropics/claude-code/issues/30333
- Background subagents can't access MCP tools: https://github.com/anthropics/claude-code/issues/13254
- Orphaned bash processes: https://github.com/anthropics/claude-code/issues/17764
- SIGTERM in headless sessions: https://github.com/anthropics/claude-code/issues/29642
- Background subagents continue after stop: https://github.com/anthropics/claude-code/issues/28570

### Internal References
- ADR-008: LLM Execution Architecture (`docs/adr/008-llm-execution-architecture.md`)
- ADR-010: Claude Code Data Integration (`docs/adr/010-claude-code-data-integration.md`)
- CLI Headless POC: `docs/poc/cli-headless/`
- ClaudeCodeProvider: `crates/claudius-core/src/features/provider/claude_code.rs`
- Process spawning: `crates/claudius-core/src/features/provider/process.rs`
- Stream reader: `crates/claudius-core/src/features/provider/stream.rs`
- CLI event types: `crates/claudius-core/src/features/provider/cli_types.rs`
