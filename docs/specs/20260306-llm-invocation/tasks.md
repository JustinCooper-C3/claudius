# Tasks: LLM Invocation Layer

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Install Agent SDK and verify Bun can run it
- **Status:** [x]
- **Files:**
  - `package.json` (modify -- add `@anthropic-ai/claude-agent-sdk`)
- **Requirements:** R-002.1
- **Effort:** S
- **Details:** Add `@anthropic-ai/claude-agent-sdk` to `package.json` dependencies. Run `bun install`. Verify the package resolves by running `bun -e "const { query } = await import('@anthropic-ai/claude-agent-sdk'); console.log('SDK loaded')"`. If the import fails, debug the installation. Pin the version to `^0.2` to match the sibling project.
- **Done when:** `bun install` succeeds, Agent SDK imports without error.
- **Depends on:** None

## Core Implementation

### T-002: Create agent-worker.mjs subprocess script
- **Status:** [x]
- **Files:**
  - `src-tauri/agent-worker.mjs` (create)
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-002.6, R-001.6
- **Effort:** M
- **Details:** Port the agent-worker.mjs pattern from a sibling project (`D:\projects\sibling-project\libs\llm-runner\src\agent-worker.mjs`). Simplified for Claudius: no tool-use, no artifacts, no document provider. The worker reads params from a temp file (argv[2]), imports `query` from the Agent SDK, builds a user message with `<instructions>` wrapper to override Claude Code's system prompt, calls `query()` with `maxTurns: 1`, `permissionMode: 'plan'`, `persistSession: false`, `thinking: { type: 'disabled' }`. Iterates over conversation messages accumulating text and usage. Outputs `__AGENT_RESULT__` + JSON on stdout. On error outputs `__AGENT_ERROR__` + JSON. Deletes `CLAUDECODE` from env. Include model alias resolution (haiku/sonnet/opus -> full model IDs). Test manually: `bun src-tauri/agent-worker.mjs <params-file>` with a simple prompt.
- **Done when:** Running `bun src-tauri/agent-worker.mjs` with a valid params file returns a Claude response via the `__AGENT_RESULT__` marker. Tested with a real prompt.
- **Depends on:** T-001

### T-003: Create Rust LLM command with subprocess spawning
- **Status:** [x]
- **Files:**
  - `src-tauri/src/commands/llm.rs` (create)
  - `src-tauri/src/commands/mod.rs` (modify -- add `pub mod llm;`)
  - `src-tauri/src/lib.rs` (modify -- register command)
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4, R-001.5, R-001.6
- **Effort:** M
- **Details:** Create `llm.rs` with a `LlmResponse` struct (derives `Debug, Serialize, specta::Type`) containing: `text: String`, `model: String`, `input_tokens: u32`, `output_tokens: u32`, `cache_read_tokens: u32`, `cache_creation_tokens: u32`, `stop_reason: String`, `duration_ms: u64`. Create the `invoke_prompt(prompt: String, model: String) -> Result<LlmResponse, CommandError>` Tauri command. Implementation: (1) Build user message with `<instructions>` wrapper + system prompt, (2) serialize params to JSON temp file via `std::env::temp_dir()`, (3) resolve the `bun` binary path -- try `which bun` or check common locations (`~/.bun/bin/bun`, `/usr/local/bin/bun`, or the Windows equivalent) since Tauri's child process may not inherit the terminal's PATH, (4) spawn bun with args `["run", "<path-to-agent-worker.mjs>", "<temp-file>"]` using `std::process::Command`, (4) set env: clone current, remove `CLAUDECODE`, (5) capture stdout, (6) find `__AGENT_RESULT__` or `__AGENT_ERROR__` marker, (7) parse JSON, (8) clean up temp file, (9) return `LlmResponse`. Use `Instant::now()` for duration. Error codes: `LLM_SPAWN_ERROR`, `LLM_TIMEOUT`, `LLM_NO_RESULT`, `LLM_ERROR`, `LLM_PARSE_ERROR`. Register in `mod.rs` and `lib.rs`. Verify with `cargo check`.
- **Done when:** `cargo check --workspace` passes. The command is registered in the Tauri handler.
- **Depends on:** T-002

### T-004: Create frontend IPC wrapper and UI
- **Status:** [x]
- **Files:**
  - `src/ipc/llm.ts` (create)
  - `src/ipc/index.ts` (modify -- re-export)
  - `src/App.vue` (modify -- add prompt section)
- **Requirements:** R-003.1, R-003.2, R-003.3, R-003.4, R-003.5, R-003.6
- **Effort:** M
- **Details:** Create `src/ipc/llm.ts` with `invokePrompt(prompt: string, model?: string): Promise<LlmResponse>` using `typedInvoke`. Define the `LlmResponse` TypeScript interface matching the Rust struct. Re-export from `src/ipc/index.ts`. Update `App.vue` to add a "Claude Prompt" section with: a `<textarea>` for the prompt, a `<select>` for model (haiku/sonnet/opus, default sonnet), a "Send" button, a response display area (`<pre>` block), token usage stats display, a loading spinner/indicator, and error display. Follow existing BEM CSS patterns. Use `ref()` for reactive state. Handle the async call with try/catch, set loading state.
- **Done when:** TypeScript compiles. The UI renders the prompt section.
- **Depends on:** T-003

## Verification

### T-005: End-to-end verification (agent-automated)
- **Status:** [x]
- **Files:** (no new files -- verification only, may fix issues discovered)
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4
- **Effort:** S
- **Details:** Run `cargo tauri dev`. Use the terminal/console to verify: (1) the app launches with the prompt section visible, (2) verify `bun` is accessible from the Tauri process by checking the command can spawn. If bun is not in PATH when Tauri launches, fix by using an absolute path or adding to the Tauri env. Run a test prompt through the system by invoking the Tauri command directly (or via the UI if the dev tools console is accessible). Verify the response includes text and usage metrics. If any step fails, debug and fix.
- **Done when:** A prompt sent from the app returns a Claude response with usage metrics.
- **Depends on:** T-004

### T-006: Manual visual verification
- **Status:** [ ]
- **Files:** (no new files -- manual verification only)
- **Requirements:** R-003.1, R-003.2, R-003.3, R-003.4, R-003.5, R-003.6
- **Effort:** S
- **Details:** **This is a manual task for the user.** Run `cargo tauri dev`. Type a prompt like "What is Rust?" in the textarea. Select "sonnet" model. Click Send. Verify: (1) loading indicator appears, (2) response text displays after a few seconds, (3) token usage stats show (input tokens, output tokens, cache read, cache creation, duration), (4) the response makes sense. Try an invalid scenario (empty prompt) and verify error handling. Try "haiku" model to verify model selection works.
- **Done when:** User confirms: prompt input works, Claude responds, usage metrics display, errors handled.
- **Depends on:** T-005

---

## Summary

**Total:** 5/6 complete | **In Progress:** 0 | **Skipped:** 0

## Dependency Graph

```
T-001 (Install Agent SDK)
  |
  +---> T-002 (Agent worker script)
          |
          +---> T-003 (Rust LLM command)
                  |
                  +---> T-004 (Frontend IPC + UI)
                          |
                          +---> T-005 (E2E verification)
                                  |
                                  +---> T-006 (Manual verification)
```

Linear chain. Each task builds on the previous.

## Review

Founder review completed. 1 finding applied (F-001: bun path resolution). 1 advisory noted (sync subprocess is tech debt).
