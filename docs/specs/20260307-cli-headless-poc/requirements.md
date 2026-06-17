# CLI Headless POC — Requirements

> **Spec:** `20260307-cli-headless-poc`
> **Status:** Draft
> **Created:** 2026-03-07

## Overview

Prove that Rust can reliably communicate with Claude Code via its CLI headless mode (`claude -p "prompt" --output-format stream-json`). This is a standalone POC — isolated from the main Claudius codebase — that validates the integration pattern before we build it into the real app.

### Why This Exists

Our previous approach (Agent SDK `query()` via bun subprocess) failed because the SDK hijacks stdout and calls `process.exit()` unpredictably. We couldn't get data back to Rust. The CLI headless mode gives us clean JSON on stdout without any SDK interference.

### Scope

- **In scope:** Spawning `claude` from Rust, reading streaming JSON, parsing events, session management, error handling
- **Out of scope:** Tauri integration, UI, database, production error handling, multi-agent orchestration, MCP tools

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Product Vision | `CLAUDIUS.md` | Strategic context |
| Coding Standards | `docs/standards.md` | Error handling, naming, Rust conventions |
| Foundation Roadmap | `docs/roadmaps/claudius-foundation/roadmap.md` | Where this POC fits |

---

## User Stories

### US-001: Basic Prompt and Response

**As a** developer validating the integration,
**I want to** send a text prompt to Claude Code via CLI and receive the text response back in Rust,
**so that** I can confirm end-to-end communication works.

**Acceptance Criteria:**

- [ ] AC-001.1: Rust binary spawns `claude -p "<prompt>" --output-format stream-json` as a child process
- [ ] AC-001.2: Stdout from the child process is captured and parsed as JSON
- [ ] AC-001.3: The final assistant text response is extracted and printed to the terminal
- [ ] AC-001.4: The process exit code is checked (0 = success)
- [ ] AC-001.5: Works on Windows 11

---

### US-002: Streaming Event Parsing

**As a** developer validating the integration,
**I want to** receive and parse streaming JSON events as they arrive (not wait for process completion),
**so that** I can confirm real-time event processing is viable.

**Acceptance Criteria:**

- [ ] AC-002.1: Events are read line-by-line from stdout as they stream in
- [ ] AC-002.2: Each JSON line is deserialized into a typed Rust struct
- [ ] AC-002.3: Different event types (message start, content block delta, message stop, etc.) are distinguished
- [ ] AC-002.4: Text content deltas are printed incrementally as they arrive (typewriter effect)
- [ ] AC-002.5: The stream gracefully handles the final event and process exit

---

### US-003: Tool Execution Visibility

**As a** developer validating the integration,
**I want to** see when Claude uses tools (file read, bash, etc.) during a response,
**so that** I can confirm tool execution events are parseable and displayable.

**Acceptance Criteria:**

- [ ] AC-003.1: Tool use events are identified from the streaming JSON
- [ ] AC-003.2: Tool name and input are displayed when a tool is invoked
- [ ] AC-003.3: Tool results are displayed when available
- [ ] AC-003.4: The prompt triggers at least one tool use (e.g., "read the file Cargo.toml and summarize it")

---

### US-004: Session Management

**As a** developer validating the integration,
**I want to** continue or resume a previous Claude Code session,
**so that** I can confirm session persistence works across invocations.

**Acceptance Criteria:**

- [ ] AC-004.1: A session ID is captured from the initial conversation
- [ ] AC-004.2: `--resume <session-id>` successfully continues a previous session
- [ ] AC-004.3: `--continue` successfully continues the most recent session
- [ ] AC-004.4: Context from the previous session is preserved (Claude remembers what was discussed)

---

### US-005: Error Handling

**As a** developer validating the integration,
**I want to** handle process failures, timeouts, and unexpected output gracefully,
**so that** I can understand the failure modes before building production code.

**Acceptance Criteria:**

- [ ] AC-005.1: Non-zero exit codes produce a typed error with the stderr content
- [ ] AC-005.2: A configurable timeout kills the process if it runs too long
- [ ] AC-005.3: Malformed JSON lines are logged and skipped without crashing
- [ ] AC-005.4: Missing `claude` binary produces a clear error message
- [ ] AC-005.5: All errors use `thiserror` typed error enums

---

## Non-Functional Requirements

| ID | Requirement |
|----|-------------|
| NFR-001 | POC is a standalone Rust binary — not a workspace member, not integrated with Tauri |
| NFR-002 | Uses `tokio` for async subprocess and IO |
| NFR-003 | Uses `thiserror` for error types, `serde` for JSON |
| NFR-004 | `#[deny(unsafe_code)]` at crate root |
| NFR-005 | Runs on Windows 11 (primary dev platform) |
| NFR-006 | No tests required (this is a POC, manual verification is sufficient) |

---

## Review

Founder review completed. 4 findings applied (F-001: agent runs CLI commands, F-002: --model flag, F-003: parallel tasks, F-004: poc/ in .gitignore). 1 advisory noted (F-005: event format is hypothesis until T-002).
