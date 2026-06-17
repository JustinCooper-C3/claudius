# ADR-008: LLM Execution Architecture

**Status:** Superseded by [ADR-016: Embedded Terminal Architecture](016-embedded-terminal-architecture.md) (2026-06-10)
**Date:** 2026-03-06
**Amended:** 2026-03-07 (Option B → Option C: full provider)
**Second Amendment:** 2026-03-07 (Agent SDK → CLI headless mode)

**Supersession note (2026-06-10):** Anthropic's June 15, 2026 billing change moved `claude -p` / Agent SDK usage on Pro/Max plans to a capped credit at API rates, making the headless integration economically nonviable. Claudius now embeds the interactive Claude Code TUI via PTY (ADR-016). The headless provider stack was removed; last commit containing it is tagged `headless-final`. The core philosophy of this ADR (full-capability wrapping: "don't compete with your provider's agent loop") survives and reaches its purest form in the terminal embed. The frontend execution model portions were already superseded by [ADR-014](014-session-controller-architecture.md).

## Context

Claudius is a Rust/Tauri desktop app that needs to invoke Claude models for its agent loop. Three constraints shape this decision:

1. **The backend is Rust.** There is no official Rust SDK for Claude. The Claude Agent SDK exists only in TypeScript and Python.
2. **We use Claude Max subscriptions** with OAuth tokens for development and testing. Max has a usage cap -- running out of tokens kills the dev session.
3. **Context caching** can reduce input token costs by 80-90% on long agent sessions, which matters both for Max quota burn rate and API key overflow costs.

The core question: how does a Rust app talk to Claude, and how do we get caching?

## Investigation

### Option A: Pure Rust (reqwest to Messages API)

Call `api.anthropic.com/v1/messages` directly using `reqwest`. Implement the TAOR agent loop, SSE streaming, and tool_use handling in Rust. Authenticate with either API key or Max OAuth token.

**Tested:** Max OAuth token against the public Messages API.

```
curl https://api.anthropic.com/v1/messages \
  -H "Authorization: Bearer sk-ant-oat01-..." \
  → {"error": "OAuth authentication is currently not supported."}
```

Result: **Blocked.** Anthropic explicitly rejects OAuth tokens on the public Messages API. This is server-side policy, not a client issue. The same rejection occurs with and without the `prompt-caching` beta header.

This means pure Rust with Max OAuth is not possible. An API key works but costs money per token.

### Option B: Agent SDK subprocess (lobotomized)

Spawn a Bun/Node child process running the Claude Agent SDK's `query()` function with all capabilities stripped: `tools: []`, `maxTurns: 1`, `thinking: { type: 'disabled' }`, `persistSession: false`. Use Claude Code as a dumb inference endpoint, then rebuild the agent loop, tool execution, session management, and context handling ourselves in Rust.

**Prior art:** A sibling project component uses this pattern for simple LLM calls.

**Problem:** This lobotomizes Claude Code. We strip out the very capabilities that make it powerful (tools, multi-turn, thinking, session management) and then have to rebuild them from scratch. We're fighting the SDK instead of riding it.

### Option C: Agent SDK as full provider (harness pattern)

Wrap Claude Code via the Agent SDK as a **full-featured provider** -- keep tools, multi-turn conversations, extended thinking, and session management intact. Claudius adds orchestration, workspace management, and reliability on top. Claude Code handles the coding; Claudius handles the orchestrating.

**Prior art:** T3 Code (Ping.gg) wraps OpenAI's `codex app-server` this way. Codex retains all its capabilities. T3 Code adds UI, event sourcing orchestration, streaming, error recovery, and workspace management on top. They don't rebuild what Codex already does -- they build what it doesn't.

**Key insight:** Don't compete with your provider's agent loop. Compete with everything around it.

### Option D: Claude Code CLI as engine

Use Claude Code CLI instances as worker processes. Rejected: too much coupling to CLI interface specifics, fragile stdout parsing.

### Caching investigation

Initial concern: the Agent SDK's `query()` doesn't expose `cache_control` parameters, so we can't place explicit cache breakpoints. This seemed to require the direct Messages API (Option A) for caching, creating a tension with Max OAuth.

**Resolution:** Anthropic implemented **automatic prompt caching** across the platform. The API automatically caches the last cacheable block and slides the breakpoint forward as conversations grow. This applies to all inference paths, including the Agent SDK/Claude Code route.

Evidence:
- A Claude Code engineer confirmed: "Prompt caching is the architectural constraint around which the entire product is built. They declare SEVs when cache hit rates drop."
- Without caching, a 100-turn Opus session costs $50-100 in input tokens. With it, $10-19. This is why Max at $20/month is economically viable.
- Auto-caching uses 1 of 4 available breakpoint slots. The remaining 3 can be used for explicit control if the API is accessed directly.

## Decision

~~Claudius uses the Agent SDK via subprocess as a lobotomized inference endpoint.~~

**Amended (2026-03-07):** ~~Claudius uses the Claude Agent SDK as a full-featured provider (Option C), wrapping Claude Code with all its capabilities intact.~~

**Second Amendment (2026-03-07):** Claudius uses the **Claude Code CLI in headless mode** as a full-featured provider, spawning `claude -p "..." --output-format stream-json --verbose` as a child process. The Agent SDK approach (Option C) was abandoned because the SDK hijacks stdout for JSON-RPC transport, making subprocess communication impossible. CLI headless mode (Option D) provides the same full-capability wrapping with a clean, parseable JSON stream protocol. Claudius owns the orchestration layer above: workspace management, workflow DAGs, persona gates, crash recovery, and multi-session coordination. Claude Code owns the agent execution layer below: tools, file operations, bash, context management, multi-turn reasoning.

A direct Messages API runner (API key + explicit `cache_control`) serves as overflow when Max quota runs low.

### Architecture

```
Claudius (Rust / Tauri) — the orchestrator
  |
  +-- WorkspaceManager
  |     Sessions, tabs, crash recovery, haiku summaries
  |
  +-- WorkflowEngine
  |     DAGs, gates, artifact flow, persona routing
  |
  +-- ProviderManager (Rust trait)
  |     Selects provider based on quota, routes to runner
  |
  +-- ClaudeCodeProvider (primary)
  |     Spawns Claude Code CLI process (`claude -p ... --output-format stream-json --verbose`)
  |     Tools: enabled (file ops, bash, search, etc.)
  |     Multi-turn: enabled (session resume via --resume)
  |     Thinking: configurable per-task
  |     Sessions: managed by Claudius, persisted for resume
  |     Streaming: message-level JSON events forwarded to UI in real-time
  |     Auth: Max OAuth ($0/call, automatic caching)
  |     Env: `.env_remove("CLAUDECODE")` required for nested invocation
  |
  +-- MessagesApiProvider (overflow)
        reqwest -> Messages API
        API key, pay-per-token
        Explicit cache_control breakpoints (80-90% savings)
        Activated when Max quota runs low
```

### What Claudius owns vs what Claude Code owns

```
Claudius (orchestration layer):
  - Which sessions run and when
  - Workflow DAG execution and gating
  - Persona lens injection (system prompt shaping)
  - Crash recovery and session persistence
  - Workspace UI (tabs, badges, summaries)
  - Multi-session coordination
  - Usage tracking and account management
  - Context budget allocation across workflow nodes
  - Error classification and recovery strategy

Claude Code / Agent SDK (execution layer):
  - Tool execution (file read/write, bash, search)
  - Multi-turn agent loop (think-act-observe-repeat)
  - Context management and auto-compression
  - Permission model for safe execution
  - MCP server integration
  - Extended thinking
  - Token-level caching (automatic)
```

### Provider selection logic

```
ProviderManager decision:
  1. Check Max quota status
     - Healthy  -> ClaudeCodeProvider (free, full capabilities)
     - Low      -> MessagesApiProvider (paid, explicitly cached)
     - Exhausted -> MessagesApiProvider (paid, explicitly cached)

  2. Task complexity routing (within selected provider)
     - Simple (summaries, formatting) -> Haiku
     - Standard (implementation)      -> Sonnet
     - Complex (architecture, review)  -> Opus

  3. Capability routing
     - Needs tools/file access -> ClaudeCodeProvider (always)
     - Pure text generation    -> Either provider
     - Needs explicit caching  -> MessagesApiProvider
```

### Credential flow

```
~/.claude/.credentials.json
  {
    "claudeAiOauth": {
      "accessToken": "sk-ant-oat01-...",
      "refreshToken": "sk-ant-ort01-...",
      "expiresAt": <timestamp>,
      "subscriptionType": "max",
      "rateLimitTier": "default_claude_max_20x"
    }
  }

ClaudeCodeProvider: SDK reads credentials automatically, handles refresh
MessagesApiProvider: Uses ANTHROPIC_API_KEY env var (separate from OAuth)
```

### Streaming and event forwarding

The CLI's `--output-format stream-json` emits one JSON object per line to stdout. Events are **message-level** (not token-level): each line contains a complete message with all content blocks. Four event types are emitted: `system` (init), `assistant` (text/thinking/tool_use), `user` (tool results), and `result` (final summary with cost/usage).

```
Claude CLI stdout (stream-json) -> line-by-line BufReader
  |
  +-- system event    -> extract session_id, model, capabilities
  +-- assistant event -> stream text, thinking, tool_use blocks to UI
  +-- user event      -> display tool results in UI
  +-- result event    -> update session state, usage metrics, cost
```

The CLI communicates via stdout (unlike the Agent SDK, which hijacks stdout for JSON-RPC). This makes subprocess communication straightforward: spawn, read stdout line-by-line, parse JSON.

## Amendment Rationale (2026-03-07)

### What changed

The original decision (Option B) treated the Agent SDK as a dumb inference endpoint -- stripping tools, limiting to single turns, disabling thinking. This was the "lobotomized" approach.

### Why it changed

Competitive analysis of T3 Code (Ping.gg) revealed a fundamentally different approach: wrap the LLM provider as a **full-featured agent**, keeping all capabilities intact, and build orchestration on top. Key observations:

1. **T3 Code doesn't rebuild Codex's agent loop** -- it wraps it. Codex handles tools, multi-turn, sessions. T3 Code handles workspace, orchestration, streaming UI, error recovery.

2. **Rebuilding solved problems is waste** -- Claude Code already has excellent tool execution, context management, and permission models. Stripping these and rebuilding them in Rust is unnecessary complexity.

3. **The value is in the orchestration layer** -- what nobody else builds. Workspace management, workflow DAGs, persona gates, crash recovery, multi-session coordination. That's Claudius's competitive advantage, not reimplementing `file_read`.

4. **Separation of concerns** -- Claude Code is good at being an agent. Claudius should be good at being an orchestrator. Let each layer do what it does best.

### What stays the same

- Subprocess isolation (Agent SDK hijacks stdio)
- Max OAuth as primary auth ($0/call)
- Automatic prompt caching
- Messages API overflow runner
- Rust owns the orchestration layer
- Params via temp file (Windows ENAMETOOLONG)
- Result via file (stdout hijacked by SDK)
- `CLAUDECODE` env var deleted

---

## Second Amendment Rationale (2026-03-07): Agent SDK → CLI Headless Mode

### What changed

The first amendment chose Option C (Agent SDK as full provider). Implementation revealed that the Agent SDK hijacks stdout for JSON-RPC transport, making it impossible to communicate with the subprocess via standard I/O. The workaround (result files, temp file params) added fragile complexity.

Option D (CLI headless mode) was re-evaluated and found to be the superior integration path. The CLI's `--output-format stream-json` provides a clean, line-delimited JSON protocol on stdout with no hijacking.

### Why it changed

1. **Agent SDK stdout hijacking** -- The SDK uses stdout as a JSON-RPC transport channel. Any output from the SDK subprocess goes through this channel, not to the parent process's stdout. This makes subprocess communication through pipes impossible without the temp-file workaround.

2. **CLI headless mode works** -- A full POC (`docs/poc/cli-headless/`) verified 7/7 E2E scenarios: basic prompt, streaming, tool use, session resume, timeout, missing binary, and model selection. See `poc/cli-headless/research/verification-results.md`.

3. **Simpler architecture** -- CLI mode uses standard process spawning and stdout piping. No temp files for params or results. No Bun/Node runtime dependency.

4. **`.env_remove("CLAUDECODE")` unlocks nesting** -- The `CLAUDECODE=1` env var prevents nested Claude Code sessions. Stripping it from the child process environment allows Claudius (running inside Claude Code) to spawn additional Claude Code instances.

5. **stream-json is message-level** -- Events arrive as complete messages (not token-level). Each JSON line contains all content blocks for that message. This is a known limitation but sufficient for the UI event log.

### What stays the same (from first amendment)

- Full-capability wrapping: Claude Code retains all tools, thinking, sessions
- Subprocess isolation: each execution is a separate OS process
- Max OAuth as primary auth ($0/call)
- Automatic prompt caching
- Messages API overflow runner (future)
- Rust owns the orchestration layer
- `CLAUDECODE` env var must be stripped from child environment
- Claudius orchestrates, Claude Code executes

### What changed (from first amendment)

- ~~Agent SDK subprocess~~ → Claude Code CLI subprocess (`claude -p ...`)
- ~~Bun/Node runtime required~~ → No additional runtime (CLI is self-contained)
- ~~stdout hijacked by JSON-RPC~~ → stdout is the event stream (stream-json)
- ~~Params via temp file~~ → Params via CLI arguments
- ~~Result via file~~ → Result via final `result` event in stream
- ~~`query()` async iterable~~ → Line-delimited JSON on stdout
- Option C → Option D as the chosen approach

### Implementation evidence

The `ClaudeCodeProvider` is implemented in `crates/claudius-core/src/features/provider/claude_code.rs` with:
- `Provider` trait in `crates/claudius-core/src/core/provider/traits.rs`
- Process spawning with `env_remove("CLAUDECODE")` in `features/provider/process.rs`
- Stream reader (BufReader line-by-line) in `features/provider/stream.rs`
- CLI event deserialization in `features/provider/cli_types.rs`

## Consequences

**Positive:**
- Max OAuth gives $0/call for primary development and testing
- Automatic caching reduces quota burn by ~80-90% on long sessions
- Claude Code's full toolset available without reimplementation
- Claudius focuses on its unique value: orchestration, workspace, workflows
- Faster time-to-value -- don't rebuild tool execution, context management, permissions
- Future Claude Code improvements (new tools, better context) come for free
- Streaming events enable rich UI (tool execution display, thinking visualization)

**Negative:**
- CLI subprocess per execution -- process spawn overhead per invocation
- Two providers to maintain (CLI subprocess + direct API, future)
- Max OAuth endpoint is opaque -- no control over caching strategy or request structure
- Dependent on Claude Code CLI's stability and `--output-format stream-json` contract
- Less control over the agent loop itself -- we shape inputs and handle outputs, but Claude Code decides how to execute
- Streaming is message-level, not token-level -- no typewriter effect for long responses

**Risks:**
- Anthropic could change the CLI's stream-json format or remove headless mode
- Max usage cap means aggressive workloads may exhaust quota mid-session
- Subprocess spawning adds latency per invocation vs. in-process calls
- Claude Code CLI updates could change JSON schema (mitigated by `serde(default)` + `Unknown` catch-all variants)
- Claude Code's tool execution might not match our exact needs (mitigated by MessagesApiProvider fallback)

## References

- Sibling project component: `D:\projects\sibling-project\engineering\llm-runner\src\agent-sdk-runner.ts`
- Sibling project OAuth research: `D:\projects\sibling-project\engineering\research\claude-oauth-and-sdk-auth.md`
- T3 Code competitive analysis: `docs/research/20260307-t3code-analysis/`
- CLI headless POC: `docs/poc/cli-headless/` (Rust binary, 7/7 E2E scenarios verified)
- POC verification results: `docs/poc/cli-headless/research/verification-results.md`
- Provider trait: `crates/claudius-core/src/core/provider/traits.rs`
- ClaudeCodeProvider impl: `crates/claudius-core/src/features/provider/claude_code.rs`
- Core agent loop spec: `specs/20260307-core-agent-loop/`
- Agent SDK docs: https://platform.claude.com/docs/en/agent-sdk/overview
- Prompt caching docs: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- OAuth credential storage: `~/.claude/.credentials.json`
- ADR-001 (framework-free): Rust trait boundaries remain the orchestration layer
- ADR-005 (trait-based DI): `ProviderManager` and `ClaudeCodeProvider` follow the same trait pattern
