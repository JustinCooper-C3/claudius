# Feature: Session Lifecycle & Execution

## Overview

Extend Claudius's existing provider infrastructure to support full session lifecycle management: resuming existing Claude Code sessions by UUID, forking sessions to branch conversations, managing `CLAUDE_CONFIG_DIR` for multi-account/multi-config isolation, and tracking running processes with graceful shutdown. Currently, users can only start new prompts or continue the most recent session. This feature enables targeted session resume, session forking, config dir selection, and process lifecycle management — the execution backbone for the workspace experience.

## Glossary

| Term | Definition |
|------|------------|
| Config dir | A Claude Code configuration directory (`~/.claude/` default or `~/.claude-<slug>/` isolated). Each has its own `.claude.json`, `.credentials.json`, sessions, and MCP config. |
| Session UUID | The UUID v4 identifier for a Claude Code session, used as the JSONL filename and present in every message's `sessionId` field |
| Session resume | Starting a Claude CLI process with `--resume <UUID>` to continue a specific conversation with full context |
| Session fork | Starting a Claude CLI process with `--resume <UUID> --fork-session` to branch from an existing conversation without modifying the original |
| Config dir slug | The path-derived name for isolated config dirs (e.g., `~/.claude-projects-sibling-project/`). Omits drive prefix unlike project directory slugs. |
| Execution registry | The `HashMap<String, JoinHandle<()>>` in Tauri managed state that tracks running background tasks for cancellation |
| Process lifecycle | The spawn → run → terminate/complete cycle of a Claude CLI child process |

## User Stories

### US-001: Resume a specific session by UUID
**As a** developer who wants to continue a previous Claude Code conversation,
**I want** to resume a specific session by its UUID,
**So that** I can pick up exactly where I left off rather than just continuing the most recent session.

**Acceptance Criteria:**
- [ ] R-001.1: The `Provider` trait's existing `resume()` method is used with a session UUID and a new prompt to continue that session
- [ ] R-001.2: A `config_dir` parameter can be provided to set `CLAUDE_CONFIG_DIR` on the child process, targeting the correct config
- [ ] R-001.3: The `resume_session` Tauri command accepts an optional `config_dir` parameter
- [ ] R-001.4: The frontend can invoke `resumeSession(sessionId, prompt, configDir?, options?)` through a typed IPC wrapper
- [ ] R-001.5: If the session UUID does not exist in the target config dir, the CLI returns an error and Claudius surfaces it to the user

### US-002: Fork a session to branch the conversation
**As a** developer who wants to explore an alternative approach without losing the original conversation,
**I want** to fork an existing session,
**So that** I get a new session branched from the original, while the original remains unchanged.

**Acceptance Criteria:**
- [ ] R-002.1: A new `fork()` method is added to the `Provider` trait that spawns `claude --resume <UUID> --fork-session -p "prompt" --output-format stream-json --verbose`
- [ ] R-002.2: The fork operation returns a new execution handle with a new session ID (the forked session's UUID)
- [ ] R-002.3: The original session's JSONL file is not modified
- [ ] R-002.4: A `fork_session` Tauri command is available for frontend invocation
- [ ] R-002.5: The `config_dir` parameter is supported on fork, same as resume

### US-003: Config dir management for multi-account support
**As a** developer with multiple Claude Code identities (personal, work, project-specific),
**I want** to select which config dir to use when starting or resuming a session,
**So that** each session uses the right account, MCP servers, and permission settings.

**Acceptance Criteria:**
- [ ] R-003.1: `CLAUDE_CONFIG_DIR` is passed as an environment variable on the child process when a config dir is specified
- [ ] R-003.2: When no config dir is specified, the child process inherits the default `~/.claude/` behavior
- [ ] R-003.3: All provider execution methods (`execute`, `resume`, `continue_latest`, `fork`) accept an optional `config_dir` parameter via `PromptOptions`
- [ ] R-003.4: A `create_config_dir` Tauri command creates a new `~/.claude-<slug>/` directory, seeded from the default config
- [ ] R-003.5: The seeding copies `settings.json`, `settings.local.json`, and `CLAUDE.md` from `~/.claude/` to the new config dir
- [ ] R-003.6: Config dir creation is idempotent — if the directory already exists, it returns success without overwriting

### US-004: Track running sessions and prevent duplicate processes
**As a** developer who may click a session that's already running,
**I want** Claudius to track which sessions have active processes,
**So that** I connect to the running process instead of spawning a duplicate.

**Acceptance Criteria:**
- [ ] R-004.1: A running session registry maps Claude session UUIDs to active execution IDs
- [ ] R-004.2: If a user tries to resume a session that already has a running process, Claudius returns the existing execution ID instead of spawning a new process
- [ ] R-004.3: When an execution completes (normally or with error), it is removed from the running session registry
- [ ] R-004.4: A `get_running_sessions` Tauri command returns the list of currently running session UUIDs with their execution IDs
- [ ] R-004.5: The execution registry and session registry are kept in sync

### US-005: Graceful process shutdown
**As a** developer who wants clean shutdowns,
**I want** Claude CLI processes to be terminated gracefully,
**So that** the process has a chance to clean up before being forcefully killed.

**Acceptance Criteria:**
- [ ] R-005.1: On cancellation, the process receives a termination signal (SIGTERM on Unix, TerminateProcess on Windows) first
- [ ] R-005.2: A configurable grace period (default 5 seconds) is allowed before sending SIGKILL / force kill
- [ ] R-005.3: If the process exits within the grace period, no force kill is needed
- [ ] R-005.4: On app shutdown, all running executions are gracefully terminated
- [ ] R-005.5: The `AbortOnDrop` guard in `process.rs` is enhanced to support the two-stage shutdown

### US-006: Process starts on first message
**As a** developer who clicks a session in the browser,
**I want** the process to start only when I send a message,
**So that** I can preview session content without consuming resources.

**Acceptance Criteria:**
- [ ] R-006.1: Clicking a session in the browser loads session preview data (from Phase 1.3) without starting a CLI process
- [ ] R-006.2: When the user sends the first message to a selected session, the CLI process starts with `--resume <UUID>`
- [ ] R-006.3: The frontend distinguishes between "session selected" (preview mode) and "session active" (process running) states
- [ ] R-006.4: The ChatInput component is enabled when a session is selected, indicating readiness to start a process

### US-007: Frontend config dir picker
**As a** developer with multiple config dirs for a project,
**I want** a config dir selector when starting or resuming a session,
**So that** I can choose which account/identity/MCP setup to use.

**Acceptance Criteria:**
- [ ] R-007.1: When a project has multiple associated config dirs, a picker is shown before session execution
- [ ] R-007.2: The picker displays the account name/email associated with each config dir (if known)
- [ ] R-007.3: The last-used config dir for a project is remembered and pre-selected
- [ ] R-007.4: If a project has only one config dir, the picker is skipped
- [ ] R-007.5: The selected config dir is passed to all provider execution commands

## Out of Scope

- Session discovery and browsing UI (Phase 1.3: Project & Session Browser)
- JSONL file reading and session metadata extraction (Phase 1.3)
- Project registry and `.claudius/` directory management (Phase 1.3)
- Multi-tab session management (Phase 2: Workspace & Session Model)
- Account management UI (future phase)
- Token refresh flow for expired credentials (future phase)
- Sidebar navigation (Phase 2)
- Session persistence to Claudius-owned storage (we read Claude Code's data per ADR-010)

## Dependencies

- **Phase 1.3 (Project & Session Browser):** Provides the data layer for project registry, config dir mappings, and session discovery. This spec consumes those traits but does not define them. If Phase 1.3 traits don't exist yet, this spec defines minimal interfaces and notes the dependency.
- **Existing provider infrastructure:** `Provider` trait, `ClaudeCodeProvider`, `ClaudeArgs`, `spawn_claude`, `AbortOnDrop`, `read_events` — all extended, not replaced.
- **ADR-008:** CLI headless mode as the integration path. `env_remove("CLAUDECODE")` required.
- **ADR-010:** Read-only contract for Claude Code data. Creating new config dirs is an explicit exception per ADR-011.
- **ADR-011:** `.claudius/` directory for project/config registry. Config dir creation follows this ADR's seeding pattern.
- **ADR-009:** Web portability — traits in `core/`, impls in `features/`, no Tauri dependency in `claudius-core`.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| LLM Provider Architecture | `docs/adr/008-llm-execution-architecture.md` | CLI headless mode, streaming, env_remove("CLAUDECODE") |
| Claude Data Integration | `docs/adr/010-claude-code-data-integration.md` | Read-only contract, JSONL format, session UUID source |
| Claudius User Data Dir | `docs/adr/011-claudius-user-data-directory.md` | Config dir creation, seeding pattern, project registry |
| Web Portability | `docs/adr/009-web-portability.md` | Traits in core, no Tauri in claudius-core |
| Coding Standards | `docs/standards.md` | Module boundaries, error handling, DI patterns |
| Reference Patterns | `docs/patterns/` | Error, trait, command, IPC wrapper templates |
| System Architecture | `docs/architecture.md` | Provider subsystem relationship map |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL format, config dir layout, slug conventions |
| Provider Trait | `crates/claudius-core/src/core/provider/traits.rs` | Existing Provider trait being extended |
| ClaudeCodeProvider | `crates/claudius-core/src/features/provider/claude_code.rs` | Existing implementation being extended |
| Process Module | `crates/claudius-core/src/features/provider/process.rs` | ClaudeArgs, spawn_claude, AbortOnDrop |
| Provider Commands | `src-tauri/src/commands/provider.rs` | Existing Tauri commands being extended |
| Full System Roadmap | `docs/roadmaps/claudius-full-system/roadmap.md` | Phase 1.4 context |

## Open Questions

- [x] OQ-1: **Two-stage shutdown on Windows** — Windows doesn't have SIGTERM. `TerminateProcess` is immediate (like SIGKILL). Should we use `GenerateConsoleCtrlEvent` (CTRL_C) as the graceful signal? **Decision:** Use the existing `start_kill()` behavior on Windows (TerminateProcess is the only reliable option). Two-stage is Unix-only. On Windows, the AbortOnDrop guard already does the right thing.
- [x] OQ-2: **Config dir parameter placement** — Should `config_dir` be a new field on `PromptOptions` or a separate parameter on each method? **Decision:** Add `config_dir: Option<String>` to `PromptOptions`. This keeps the API surface clean and all options in one struct.
- [x] OQ-3: **Running session registry location** — Should the running session registry live in `claudius-core` (as a trait) or in `src-tauri` (as managed state)? **Decision:** The registry is Tauri managed state in `src-tauri` (like the existing `ExecutionRegistry`). It's an application-boundary concern, not domain logic. A `SessionExecutionMap` type alongside `ExecutionRegistry`.
