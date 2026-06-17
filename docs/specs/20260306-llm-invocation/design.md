# Design: LLM Invocation Layer

## Technical Overview

Port the AgentSdkRunner subprocess pattern from a sibling project component to Claudius. The Rust backend spawns a Bun child process that calls the Claude Agent SDK's `query()` function, which authenticates via Max OAuth. Results are returned via stdout markers. The frontend calls a Tauri command, which spawns the subprocess, parses the result, and returns it.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| 20260306-skeleton-fixes | Complete (7/7) | Workspace split, app runs |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| ADR-008 | `docs/adr/008-llm-execution-architecture.md` | Execution architecture decision |
| The Box AgentSdkRunner | External reference | Source pattern |
| IPC patterns | `docs/patterns/` | Command/wrapper conventions |

## Technical Approach

### Section 1: Overall Architecture

```
Vue UI (prompt input)
  |
  v
src/ipc/llm.ts (typed wrapper)
  |
  v (Tauri IPC)
src-tauri/src/commands/llm.rs (Tauri command)
  |
  v (std::process::Command)
src-tauri/agent-worker.mjs (Bun subprocess)
  |
  v (Agent SDK query())
Claude API (via Max OAuth)
  |
  v (stdout __AGENT_RESULT__ marker)
Back up the chain to UI
```

### Section 2: Agent Worker Script

**Location:** `src-tauri/agent-worker.mjs`

Lives alongside the Tauri crate (not in the frontend `src/`). Bun executes it as a standalone script.

The worker:
1. Reads params from a temp file (path passed as `argv[2]`)
2. Imports `query` from `@anthropic-ai/claude-agent-sdk`
3. Packs the system prompt into the user message with `<instructions>` wrapper (because the Agent SDK injects its own Claude Code system prompt)
4. Calls `query()` with model, prompt, and options
5. Iterates over conversation messages, accumulating text and usage
6. Outputs `__AGENT_RESULT__` + JSON on stdout
7. On error, outputs `__AGENT_ERROR__` + JSON on stdout

**Params file format (JSON):**
```json
{
  "model": "claude-sonnet-4-20250514",
  "systemPrompt": "You are a helpful assistant.",
  "userMessage": "<instructions>...</instructions>\n\nUser's actual prompt",
  "maxTokens": 4096
}
```

**Result format (JSON after marker):**
```json
{
  "text": "Response from Claude",
  "usage": {
    "input_tokens": 150,
    "output_tokens": 200,
    "cache_read_input_tokens": 100,
    "cache_creation_input_tokens": 50
  },
  "model": "claude-sonnet-4-20250514",
  "stopReason": "end_turn",
  "numTurns": 1
}
```

**Key options passed to `query()`:**
```javascript
{
  model,
  systemPrompt,
  tools: [],
  maxTurns: 1,
  permissionMode: 'plan',
  persistSession: false,
  settingSources: [],
  thinking: { type: 'disabled' },
  env: { ...process.env without CLAUDECODE }
}
```

**Model aliases** (hardcoded in worker for now):
```javascript
const MODEL_ALIASES = {
  haiku: 'claude-haiku-4-5-20251001',
  sonnet: 'claude-sonnet-4-6',
  opus: 'claude-opus-4-6',
};
```

### Section 3: Rust Subprocess Spawner

**Location:** `src-tauri/src/commands/llm.rs`

A Tauri command that:
1. Receives prompt and model from the frontend
2. Builds the user message with `<instructions>` wrapper
3. Writes params to a temp file (avoids command-line length limits on Windows)
4. Spawns `bun run agent-worker.mjs <temp-file>` as a child process
5. Captures stdout, looks for `__AGENT_RESULT__` or `__AGENT_ERROR__` markers
6. Parses the JSON result
7. Cleans up temp file
8. Returns structured result to frontend

**Environment handling:**
- Clone current env vars
- Remove `CLAUDECODE` to prevent context injection
- Pass to child process

**Subprocess execution:**
- Use `std::process::Command` (sync, blocking -- acceptable for POC)
- Timeout: 120 seconds
- Max stdout buffer: reasonable limit (the response is text, not binary)
- Working directory: `src-tauri/` (where `agent-worker.mjs` lives)

**Return type:**
```rust
#[derive(Debug, Serialize, specta::Type)]
pub struct LlmResponse {
    pub text: String,
    pub model: String,
    pub input_tokens: u32,
    pub output_tokens: u32,
    pub cache_read_tokens: u32,
    pub cache_creation_tokens: u32,
    pub stop_reason: String,
    pub duration_ms: u64,
}
```

**Error handling:**
- Subprocess spawn failure -> CommandError with code `LLM_SPAWN_ERROR`
- Subprocess timeout -> CommandError with code `LLM_TIMEOUT`
- No result marker in stdout -> CommandError with code `LLM_NO_RESULT`
- `__AGENT_ERROR__` marker -> CommandError with code `LLM_ERROR` and the error message
- JSON parse failure -> CommandError with code `LLM_PARSE_ERROR`

### Section 4: Tauri Command Registration

Add the `invoke_prompt` command to `lib.rs`:

```rust
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::greet::greet,
            commands::db_test::test_sqlite,
            commands::llm::invoke_prompt,
        ])
        .run(tauri::generate_context!())
        .expect("error running claudius");
}
```

### Section 5: Frontend IPC Wrapper

**Location:** `src/ipc/llm.ts`

```typescript
export async function invokePrompt(
  prompt: string,
  model?: string,
): Promise<LlmResponse> {
  return typedInvoke<LlmResponse>('invoke_prompt', {
    prompt,
    model: model ?? 'sonnet',
  });
}
```

**Location:** `src/ipc/index.ts` -- add re-export.

### Section 6: UI Integration

**Location:** `src/App.vue` -- add a prompt section below the existing skeleton demos.

The prompt section contains:
- A `<textarea>` for the prompt
- A model selector dropdown (haiku/sonnet/opus)
- A "Send" button
- A response display area (pre-formatted text)
- Token usage stats (input, output, cache read, cache creation, duration)
- Loading state indicator
- Error display

This is POC UI -- not pretty, just functional. BEM CSS following existing patterns.

### Section 7: Package Dependencies

**`package.json`** -- add `@anthropic-ai/claude-agent-sdk` as a dependency. This is needed by `agent-worker.mjs` which Bun executes.

Note: The Agent SDK is a *runtime* dependency of the worker script, not a build dependency of the Vue app. It lives in the root `package.json` because Bun resolves from the project root.

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `src-tauri/agent-worker.mjs` | Create | Bun subprocess script calling Agent SDK |
| `src-tauri/src/commands/llm.rs` | Create | Tauri command for LLM invocation |
| `src-tauri/src/commands/mod.rs` | Modify | Add `pub mod llm;` |
| `src-tauri/src/lib.rs` | Modify | Register `invoke_prompt` command |
| `src/ipc/llm.ts` | Create | Typed IPC wrapper for invoke_prompt |
| `src/ipc/index.ts` | Modify | Re-export llm module |
| `src/App.vue` | Modify | Add prompt UI section |
| `package.json` | Modify | Add `@anthropic-ai/claude-agent-sdk` |

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Worker location | `src-tauri/agent-worker.mjs` | `src/worker/`, `scripts/` | Colocated with the Rust code that spawns it |
| 2 | Subprocess runtime | Bun | Node.js | Already installed, faster startup, project convention |
| 3 | Param passing | Temp file | CLI args, stdin | Avoids ENAMETOOLONG on Windows (proven in a sibling project) |
| 4 | Response parsing | Stdout markers | Structured IPC, sockets | Simple, proven pattern from a sibling project |
| 5 | Sync subprocess | `std::process::Command` | `tokio::process::Command` | Simpler for POC; async upgrade later |
| 6 | No streaming | Full response return | SSE, chunked | POC scope; streaming is a separate spec |
| 7 | System prompt injection | `<instructions>` wrapper in user message | Direct system param | Agent SDK injects its own system prompt; user message override is proven pattern |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Agent SDK not installed via bun | High | Medium | Task includes `bun install` verification |
| OAuth token expired | Medium | Low | Agent SDK handles refresh automatically |
| Bun not in PATH from Tauri | Medium | Medium | Use absolute bun path or verify in task |
| Agent SDK API changes | Medium | Low | Pin version in package.json |
| Subprocess timeout on slow models | Medium | Medium | 120s timeout, configurable later |

## Review

Founder review completed. 1 finding applied (F-001: bun path resolution). 1 advisory noted (sync subprocess is tech debt).
