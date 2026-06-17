# CLI Headless POC — Design

> **Spec:** `20260307-cli-headless-poc`
> **Status:** Draft
> **Created:** 2026-03-07

## Overview

Standalone Rust binary that spawns `claude` CLI in headless mode, reads streaming JSON from stdout, and parses it into typed Rust events. Lives in `poc/cli-headless/` with its own `Cargo.toml` — completely isolated from the Claudius workspace.

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Error handling patterns, Rust conventions |
| Product Vision | `CLAUDIUS.md` | Why we need Claude Code integration |

---

## Key Decisions

### D-001: Standalone Binary, Not a Workspace Member

**Decision:** The POC lives in `poc/cli-headless/` with its own `Cargo.toml` and is NOT added to the root `Cargo.toml` workspace members list.

**Why:** POC code is throwaway. We don't want it polluting the workspace, affecting compile times, or creating accidental dependencies. When the POC succeeds, we'll build the real implementation as a proper workspace crate informed by what we learned.

### D-002: Tokio for Async Subprocess IO

**Decision:** Use `tokio::process::Command` with piped stdout/stderr and `tokio::io::BufReader` for line-by-line streaming.

**Why:** The Claude CLI can stream output for minutes. Blocking IO would prevent us from handling timeouts, cancellation, or concurrent stderr reading. Tokio gives us all of that with minimal overhead. It also matches the Claudius tech stack.

### D-003: Why Not the Agent SDK

**Decision:** Use CLI headless mode instead of the TypeScript Agent SDK.

**Why:** The Agent SDK's `query()` function hijacks `process.stdout` and calls `process.exit()` when done. This makes it impossible to reliably capture output from a bun subprocess. The CLI headless mode writes clean JSON to stdout without any process lifecycle hijacking.

### D-004: Claude Binary Path Resolution

**Decision:** Look for `claude` on PATH. On Windows, this resolves to the `claude.cmd` shim installed by the Claude Code installer. If not found, return a typed error.

**Why:** The Claude Code installer adds `claude` to PATH on all platforms. We don't need to hardcode paths or search for the binary. If it's not on PATH, the user hasn't installed Claude Code — that's a clear, actionable error.

**Windows note:** `tokio::process::Command::new("claude")` on Windows will find `claude.cmd` via PATH automatically. No special handling needed.

### D-005: No Tests (POC Exemption)

**Decision:** No unit or integration tests. Verification is manual (run it, see if it works).

**Why:** This is a throwaway POC to prove an integration pattern. The real implementation will have proper tests. Writing tests against a live Claude Code CLI is flaky by nature — it requires auth, network, and a running Claude Code install.

---

## Claude CLI Headless Mode

### Invocation

```bash
# Basic prompt with streaming JSON output (--verbose is REQUIRED with -p)
claude -p "your prompt here" --output-format stream-json --verbose

# With tool restrictions
claude -p "read Cargo.toml" --output-format stream-json --verbose --allowedTools "Read,Bash"

# With model selection
claude -p "your prompt" --output-format stream-json --verbose --model claude-sonnet-4-20250514

# Resume a session
claude --resume <session-id> -p "follow up" --output-format stream-json --verbose

# Continue most recent session
claude --continue -p "follow up" --output-format stream-json --verbose

# Final JSON only (no streaming)
claude -p "your prompt" --output-format json
```

### Stream JSON Event Format (Verified via T-002)

**Prerequisite:** `--output-format stream-json` requires `--verbose` when used with `-p` (print mode). Without it, the CLI errors.

```bash
claude -p "prompt" --output-format stream-json --verbose
```

When using `--output-format stream-json`, Claude CLI outputs one JSON object per line. Unlike the raw Anthropic API (which streams token-level deltas), the CLI streams **message-level events** -- each line is a self-contained snapshot with complete content blocks. No delta accumulation needed.

#### Simple text response (3 lines):

```jsonl
{"type":"system","subtype":"init","cwd":"...","session_id":"<uuid>","tools":[...],"model":"claude-sonnet-4-6","mcp_servers":[...],"permissionMode":"default","apiKeySource":"ANTHROPIC_API_KEY","claude_code_version":"2.1.71","agents":[...],"skills":[...],"plugins":[...],"uuid":"<uuid>","fast_mode_state":"off"}
{"type":"assistant","message":{"model":"claude-sonnet-4-6","id":"msg_...","type":"message","role":"assistant","content":[{"type":"text","text":"Hello!"}],"stop_reason":null,"stop_sequence":null,"usage":{...},"context_management":null},"parent_tool_use_id":null,"session_id":"<uuid>","uuid":"<uuid>"}
{"type":"result","subtype":"success","is_error":false,"duration_ms":2241,"duration_api_ms":1469,"num_turns":1,"result":"Hello!","stop_reason":"end_turn","session_id":"<uuid>","total_cost_usd":0.07,"usage":{...},"modelUsage":{...},"permission_denials":[],"fast_mode_state":"off","uuid":"<uuid>"}
```

#### Tool use flow (9+ lines):

Multiple `assistant` events may share the same `message.id` -- each adds a new content block (thinking, tool_use, or text).

```jsonl
{"type":"system","subtype":"init",...}
{"type":"assistant","message":{"content":[{"type":"thinking","thinking":"...","signature":"..."}],...},...}
{"type":"assistant","message":{"content":[{"type":"tool_use","id":"toolu_...","name":"ToolSearch","input":{...},"caller":{"type":"direct"}}],...},...}
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"toolu_...","content":[...]}]},"tool_use_result":{...},...}
{"type":"assistant","message":{"content":[{"type":"thinking","thinking":"...","signature":"..."}],...},...}
{"type":"assistant","message":{"content":[{"type":"tool_use","id":"toolu_...","name":"Read","input":{"file_path":"..."},"caller":{"type":"direct"}}],...},...}
{"type":"user","message":{"content":[{"tool_use_id":"toolu_...","type":"tool_result","content":"..."}]},"tool_use_result":{"type":"text","file":{...}},...}
{"type":"assistant","message":{"content":[{"type":"text","text":"Final answer here"}],...},...}
{"type":"result","subtype":"success","is_error":false,"num_turns":3,"result":"Final answer here",...}
```

#### Content block types observed in `assistant.message.content[]`:

| Type | Fields | Notes |
|------|--------|-------|
| `text` | `text` | Text output |
| `thinking` | `thinking`, `signature` | Extended thinking with crypto signature |
| `tool_use` | `id`, `name`, `input`, `caller` | Tool invocation; `caller.type` is `"direct"` |

#### Event type summary:

| Event Type | Subtype | When | Key Fields |
|------------|---------|------|------------|
| `system` | `init` | First event always | `session_id`, `cwd`, `tools[]`, `model`, `mcp_servers[]`, `permissionMode`, `claude_code_version`, `plugins[]` |
| `assistant` | _(none)_ | Each content block from assistant | `message` (full Anthropic message), `parent_tool_use_id`, `session_id`, `uuid` |
| `user` | _(none)_ | Tool results | `message` (with `tool_result`), `tool_use_result` (enriched metadata), `session_id`, `uuid` |
| `result` | `success` | Final event | `is_error`, `duration_ms`, `duration_api_ms`, `num_turns`, `result`, `stop_reason`, `session_id`, `total_cost_usd`, `usage`, `modelUsage`, `permission_denials[]` |

#### Session ID location:

Present in every event: `system.session_id`, `assistant.session_id`, `user.session_id`, `result.session_id`. Format: UUID v4.

> **Research:** Full raw output and detailed analysis in `poc/cli-headless/research/stream-output.md`.

---

## File Inventory

| File | Purpose | US Refs |
|------|---------|---------|
| `poc/cli-headless/Cargo.toml` | Crate manifest — tokio, serde, serde_json, thiserror | All |
| `poc/cli-headless/src/main.rs` | Entry point, CLI arg handling, orchestration | All |
| `poc/cli-headless/src/types.rs` | Rust types for streaming JSON events | US-002, US-003 |
| `poc/cli-headless/src/process.rs` | Spawning claude, piping stdio, timeout handling | US-001, US-005 |
| `poc/cli-headless/src/stream.rs` | Line-by-line JSON parsing, event dispatch | US-002, US-003 |
| `poc/cli-headless/src/session.rs` | Session ID extraction, resume/continue logic | US-004 |
| `poc/cli-headless/src/error.rs` | Typed error enum (CliPocError) | US-005 |
| `poc/cli-headless/src/display.rs` | Pretty-printing events to terminal | US-002, US-003 |

---

## Process Architecture

```
main.rs
  |
  +-- parse CLI args (prompt, --resume, --continue, --timeout)
  |
  +-- process.rs::spawn_claude(args)
  |     |
  |     +-- tokio::process::Command::new("claude")
  |     +-- .args(["-p", prompt, "--output-format", "stream-json", "--verbose"])
  |     +-- .stdout(Stdio::piped()).stderr(Stdio::piped())
  |     +-- .spawn()
  |
  +-- stream.rs::read_events(stdout) -- async stream of CliEvent
  |     |
  |     +-- BufReader::new(stdout).lines()
  |     +-- serde_json::from_str::<CliEvent>(line)
  |     +-- yield parsed events
  |
  +-- for each event:
  |     +-- display.rs::print_event(event)
  |     +-- if session_id found -> save for resume
  |
  +-- wait for process exit
  +-- check exit code
  +-- print summary (session_id, cost, duration)
```

---

## Error Type

```rust
#[derive(Debug, thiserror::Error)]
pub enum CliPocError {
    #[error("claude binary not found on PATH")]
    ClaudeNotFound,

    #[error("claude process exited with code {code}: {stderr}")]
    ProcessFailed { code: i32, stderr: String },

    #[error("claude process timed out after {seconds}s")]
    Timeout { seconds: u64 },

    #[error("failed to parse JSON event: {source}")]
    JsonParse {
        line: String,
        #[source]
        source: serde_json::Error,
    },

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
}
```

---

## Dependencies

```toml
[dependencies]
tokio = { version = "1", features = ["full"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
thiserror = "2"
```

Minimal and intentional. No clap (overkill for a POC — just use `std::env::args`). No tracing (println is fine for a POC).

---

## Open Questions

None — this is a POC. We'll discover the answers by building it.

---

## Review

Founder review completed. 4 findings applied (F-001: agent runs CLI commands, F-002: --model flag added, F-003: parallel task deps, F-004: poc/ in .gitignore). 1 advisory noted (F-005: event format was hypothesis — now verified by T-002 research, hypothesis section replaced with empirical data).
