# CLI Headless POC — Tasks

> **Spec:** `20260307-cli-headless-poc`
> **Status:** Draft
> **Created:** 2026-03-07

## Summary

| Total | Pending | In Progress | Complete | Skipped | Points |
|-------|---------|-------------|----------|---------|--------|
| 9     | 0       | 0           | 9        | 0       | 16     |

---

## Tasks

### T-001: Scaffold POC project

- **Status:** `[x]`
- **Effort:** S (1)
- **Depends on:** —
- **Requirements:** NFR-001, NFR-002, NFR-003, NFR-004

**Details:**

Create the standalone POC project structure:

- `poc/cli-headless/Cargo.toml` with dependencies (tokio, serde, serde_json, thiserror)
- `poc/cli-headless/src/main.rs` with `#![deny(unsafe_code)]` and a hello-world tokio main
- `poc/cli-headless/src/error.rs` with the `CliPocError` enum
- Verify it compiles and runs: `cd poc/cli-headless && cargo run`
- Do NOT add to root workspace `Cargo.toml`

**Files:**
- `poc/cli-headless/Cargo.toml` (create)
- `poc/cli-headless/src/main.rs` (create)
- `poc/cli-headless/src/error.rs` (create)

**Done when:**
- `cargo run` in `poc/cli-headless/` prints hello world
- `#![deny(unsafe_code)]` is set at crate root
- Not listed in root `Cargo.toml` workspace members

---

### T-002: Research stream-json output format

- **Status:** `[x]`
- **Effort:** M (2)
- **Depends on:** T-001
- **Requirements:** US-002, US-003

**Details:**

Run `claude` CLI with `--output-format stream-json` and document the actual JSON event format. The executing agent runs these commands directly via Bash (not manual). Output goes into a markdown file in the POC directory.

Steps:
1. Run via Bash: `claude -p "Say hello" --output-format stream-json`
2. Run via Bash: `claude -p "Read the file poc/cli-headless/Cargo.toml and summarize it" --output-format stream-json --allowedTools "Read"`
3. Run via Bash: `claude -p "Say hello" --output-format json` (for comparison)
4. Save raw output to `poc/cli-headless/research/stream-output.md`
5. Document each event type, its fields, and when it appears
6. Note the session ID location and result event format
7. Update design.md if the actual format differs from the guesses

**Files:**
- `poc/cli-headless/research/stream-output.md` (create)
- `specs/20260307-cli-headless-poc/design.md` (update if needed)

**Done when:**
- Raw JSON output from at least 2 different prompts is captured
- Every event type is documented with field descriptions
- Tool use events are captured and documented
- Session ID location is identified

---

### T-003: Define Rust types for CLI JSON events

- **Status:** `[x]`
- **Effort:** M (2)
- **Depends on:** T-002
- **Requirements:** US-002, US-003

**Details:**

Based on the research from T-002, define serde-deserializable Rust types for the streaming JSON events. Use `#[serde(tag = "type", ...)]` for enum discrimination where appropriate.

Key types to define:
- `CliEvent` — top-level enum covering all event types
- Content block types (text, tool_use)
- Delta types (text_delta, input_json_delta)
- Result/summary event type
- Any nested structs needed for message, usage, etc.

Use `#[serde(default)]` and `Option<T>` liberally — we want resilient parsing that doesn't crash on unexpected fields.

**Files:**
- `poc/cli-headless/src/types.rs` (create)
- `poc/cli-headless/src/main.rs` (update — add `mod types`)

**Done when:**
- All observed event types from T-002 have corresponding Rust types
- Types compile and derive `Debug, Deserialize`
- A quick smoke test in main.rs can parse a hardcoded JSON line into a `CliEvent`

---

### T-004: Implement basic prompt to response

- **Status:** `[x]`
- **Effort:** M (2)
- **Depends on:** T-003
- **Requirements:** US-001

**Details:**

Implement the core subprocess spawning logic:

1. `process.rs` — function to spawn `claude` with given args, return piped stdout/stderr and child handle
2. `main.rs` — take a prompt from command line args, spawn claude, collect all stdout, print the final result text
3. Handle the case where `claude` is not found on PATH
4. Check exit code after process completes

This task does NOT do streaming yet — just collect all output and parse the final result.

**Usage:**
```bash
cd poc/cli-headless
cargo run -- "What is 2 + 2?"
```

**Files:**
- `poc/cli-headless/src/process.rs` (create)
- `poc/cli-headless/src/main.rs` (update)
- `poc/cli-headless/src/error.rs` (update if needed)

**Done when:**
- `cargo run -- "What is 2+2?"` spawns claude and prints the response text
- Missing claude binary produces `CliPocError::ClaudeNotFound`
- Non-zero exit code produces `CliPocError::ProcessFailed`

---

### T-005: Implement streaming event handling

- **Status:** `[x]`
- **Effort:** M (2)
- **Depends on:** T-004
- **Requirements:** US-002

**Details:**

Switch from "collect all then parse" to true streaming:

1. `stream.rs` — async function that takes a `ChildStdout`, wraps in `BufReader`, reads line-by-line, parses each as `CliEvent`, and yields/processes events as they arrive
2. `display.rs` — print functions for each event type (text deltas printed without newline for typewriter effect)
3. Update `main.rs` to use the streaming path

Text content should appear character-by-character (well, delta-by-delta) as Claude generates it.

**Files:**
- `poc/cli-headless/src/stream.rs` (create)
- `poc/cli-headless/src/display.rs` (create)
- `poc/cli-headless/src/main.rs` (update)

**Done when:**
- Running a prompt shows text appearing incrementally (not all at once)
- Each event type is printed with a descriptive label
- Malformed JSON lines are logged and skipped (no crash)

---

### T-006: Add tool execution event parsing

- **Status:** `[x]`
- **Effort:** M (2)
- **Depends on:** T-005 (parallel with T-007)
- **Requirements:** US-003

**Details:**

Enhance the display layer to show tool use events clearly:

1. When a tool_use content block starts, print the tool name and input
2. When a tool result arrives, print the result (truncated if long)
3. Test with a prompt that triggers tool use: `"Read the file poc/cli-headless/Cargo.toml and tell me the dependencies"`

Display format (example):
```
[tool:Read] Reading file: poc/cli-headless/Cargo.toml
[tool:Read] Result: (245 chars) [dependencies]\ntokio = ...
```

**Files:**
- `poc/cli-headless/src/display.rs` (update)
- `poc/cli-headless/src/types.rs` (update if new event types discovered)

**Done when:**
- Tool use events display tool name and input clearly
- Tool result events display (truncated) output
- A prompt triggering file read shows the full tool lifecycle

---

### T-007: Add session resume support

- **Status:** `[x]`
- **Effort:** M (2)
- **Depends on:** T-005 (parallel with T-006)
- **Requirements:** US-004

**Details:**

1. Extract session ID from the streaming events (likely in the init or result event)
2. Print the session ID at the end of each run
3. Add `--resume <session-id>` and `--continue` flags to the POC binary
4. When --resume is passed, add `--resume <id>` to the claude CLI args
5. When --continue is passed, add `--continue` to the claude CLI args
6. `session.rs` — logic for extracting and passing session IDs

**Usage:**
```bash
# First run — note the session ID printed at the end
cargo run -- "Remember that my favorite color is blue"

# Resume — Claude should remember the color
cargo run -- --resume abc123 "What is my favorite color?"

# Continue most recent
cargo run -- --continue "What is my favorite color?"
```

**Files:**
- `poc/cli-headless/src/session.rs` (create)
- `poc/cli-headless/src/main.rs` (update — arg parsing)
- `poc/cli-headless/src/process.rs` (update — pass resume args)

**Done when:**
- Session ID is printed after each run
- `--resume <id>` successfully continues a previous session
- `--continue` successfully continues the most recent session
- Claude demonstrates memory of previous conversation context

---

### T-008: Add error handling and timeout

- **Status:** `[x]`
- **Effort:** S (1)
- **Depends on:** T-005
- **Requirements:** US-005

**Details:**

1. Add a `--timeout <seconds>` flag (default: 120s)
2. Use `tokio::time::timeout` to wrap the entire prompt execution
3. On timeout, kill the child process and return `CliPocError::Timeout`
4. Ensure stderr is captured and included in error messages
5. Verify all error paths produce clear, typed errors

**Files:**
- `poc/cli-headless/src/process.rs` (update)
- `poc/cli-headless/src/main.rs` (update)
- `poc/cli-headless/src/error.rs` (update if needed)

**Done when:**
- `--timeout 5` with a slow prompt kills the process and reports timeout
- Process failures include stderr content in the error
- All error variants are exercised or manually verified

---

### T-009: End-to-end verification

- **Status:** `[x]`
- **Effort:** M (2)
- **Depends on:** T-004, T-005, T-006, T-007, T-008
- **Requirements:** All

**Details:**

Run through all scenarios manually and document results. This is the "does it actually work" gate.

Test scenarios:
1. **Basic prompt:** `cargo run -- "What is the capital of France?"`
2. **Streaming:** Verify text appears incrementally, not all at once
3. **Tool use:** `cargo run -- "Read poc/cli-headless/Cargo.toml and list the dependencies"`
4. **Session resume:** Run two prompts, resume the first, verify context
5. **Timeout:** `cargo run -- --timeout 5 "Write a 5000 word essay"` (should timeout)
6. **Missing binary:** Rename claude temporarily, verify error
7. **Model selection:** `cargo run -- --model claude-sonnet-4-20250514 "Hello"`

Write results to `poc/cli-headless/research/verification-results.md`.

**Files:**
- `poc/cli-headless/research/verification-results.md` (create)

**Done when:**
- All 7 test scenarios executed and results documented
- Pass/fail status for each scenario
- Any discovered issues or limitations are noted
- Go/no-go recommendation for building the real implementation

---

## Dependency Graph

```
T-001 (Scaffold)
  |
  +---> T-002 (Research stream-json format)
          |
          +---> T-003 (Define Rust types)
                  |
                  +---> T-004 (Basic prompt/response)
                          |
                          +---> T-005 (Streaming events)
                                  |
                                  +---> T-006 (Tool events)  ──┐
                                  |                             |
                                  +---> T-007 (Sessions)       +---> T-009 (E2E verification)
                                  |                             |
                                  +---> T-008 (Error/timeout) ─┘
```

T-006, T-007, and T-008 are independent branches from T-005 — can run in parallel.

---

## Review

Founder review completed. 4 findings applied (F-001: agent runs CLI commands, F-002: --model flag, F-003: parallel task deps, F-004: poc/ in .gitignore). 1 advisory noted (F-005: event format is hypothesis until T-002).
