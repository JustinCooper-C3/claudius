# Feature: Project & Session Browser

## Overview

A read-only UI for discovering and browsing Claude Code projects and sessions. This is the entry point into the Claudius workspace -- before you can manage active sessions (Phase 1.4), you need to see what exists. The feature introduces a sidebar for project navigation, a session list per project, and a session preview panel that replays conversations from JSONL files using the existing chat message components.

On the backend, new data-layer traits abstract session discovery and project registry behind interfaces (supporting web portability per ADR-009), a JSONL parser extracts metadata from Claude Code session files, a project scanner discovers projects across `~/.claude/` and isolated config dirs, and a `.claudius/` user data directory stores Claudius-specific state (project grouping, ordering, preferences). Background migration scans on every launch to pick up new projects and sessions.

## Glossary

| Term | Definition |
|------|------------|
| Project | A directory on disk that Claude Code has been used in. Identified by its filesystem path. |
| Config dir | A Claude Code configuration directory (`~/.claude/` or `~/.claude-<slug>/`). Contains session files, account state, and credentials. |
| Project slug | Path-derived directory name under `~/.claude/projects/`. Format: `DRIVE--path-segments-joined-by-dashes` (e.g., `C--Development-claudius`). |
| Config dir slug | Path-derived slug for isolated config dirs. Format: `path-segments-joined-by-dashes` WITHOUT drive prefix (e.g., `projects-sibling-project`). |
| Session | A single conversation transcript stored as a UUID-named JSONL file under a project slug directory. |
| Session metadata | Extracted summary of a session: timestamps, model, message count, last prompt, token usage, branch. |
| Project group | A user-defined category for organizing projects in the sidebar (e.g., "Side Projects", "Work", "Personal"). |
| Background migration | A non-blocking scan that runs on app launch to discover new projects, config dirs, and sessions. |
| `.claudius/` | Claudius-owned user data directory (`~/.claudius/`) storing project registry, preferences, and account info. |

## User Stories

### US-001: Project discovery and sidebar navigation
**As a** developer with multiple Claude Code projects,
**I want** a sidebar showing all discovered projects with their sessions,
**So that** I can quickly navigate between projects and find past conversations.

**Acceptance Criteria:**
- [ ] R-001.1: A collapsible sidebar panel appears on the left side of the application
- [ ] R-001.2: The sidebar lists all projects discovered from `~/.claude/projects/` directory scanning
- [ ] R-001.3: Each project shows its display name (derived from the last path segment by default)
- [ ] R-001.4: Projects are expandable to show their sessions, collapsed by default
- [ ] R-001.5: The sidebar is resizable with a drag handle between it and the main content area
- [ ] R-001.6: The sidebar can be fully collapsed/hidden via a toggle button or keyboard shortcut
- [ ] R-001.7: Isolated config dirs (`~/.claude-<slug>/`) are also scanned and their sessions attributed to the correct project

### US-002: Session list with metadata
**As a** developer browsing past Claude Code sessions,
**I want** sessions listed per project with useful metadata at a glance,
**So that** I can identify and select the session I am looking for without opening each one.

**Acceptance Criteria:**
- [ ] R-002.1: Sessions within a project are listed in reverse chronological order (most recent first)
- [ ] R-002.2: Each session entry shows the last user prompt as its title (truncated to ~80 chars)
- [ ] R-002.3: Each session entry shows the timestamp of its last activity
- [ ] R-002.4: Each session entry shows the model used (e.g., "claude-sonnet-4")
- [ ] R-002.5: Each session entry shows the git branch it was on (if available)
- [ ] R-002.6: Each session entry shows the message count (user + assistant messages)
- [ ] R-002.7: Sessions are loaded lazily -- metadata is extracted only when a project is expanded
- [ ] R-002.8: A loading indicator appears while session metadata is being extracted

### US-003: Session preview (read-only conversation display)
**As a** developer who wants to review a past conversation,
**I want** to click a session and see its full conversation displayed in the main content area,
**So that** I can read the exchange without starting a new Claude Code process.

**Acceptance Criteria:**
- [ ] R-003.1: Clicking a session in the sidebar loads and displays its conversation in the main content area
- [ ] R-003.2: The conversation reuses existing chat message components (ChatMessageUser, ChatMessageAssistant, ChatMessageSystem)
- [ ] R-003.3: User messages display the prompt text
- [ ] R-003.4: Assistant messages display text content with markdown rendering
- [ ] R-003.5: Thinking blocks and tool use blocks display as collapsible detail blocks (reusing DetailBlockThinking, DetailBlockToolUse)
- [ ] R-003.6: The session preview is read-only -- no input area, no process started
- [ ] R-003.7: A loading indicator appears while the session JSONL is being parsed
- [ ] R-003.8: The preview shows session metadata at the top (model, total tokens, total cost, duration, branch)
- [ ] R-003.9: Progress messages and file-history-snapshot messages are filtered out (not displayed)
- [ ] R-003.10: Corrupt or unparseable JSONL lines are silently skipped with a warning logged

### US-004: Project grouping and ordering
**As a** developer managing many projects,
**I want** to organize projects into named groups and control their display order,
**So that** the sidebar stays organized as my project count grows.

**Acceptance Criteria:**
- [ ] R-004.1: Projects can be assigned to user-defined groups (e.g., "Work", "Personal", "Side Projects")
- [ ] R-004.2: Groups appear as collapsible section headers in the sidebar
- [ ] R-004.3: Ungrouped projects appear in a default "Other" section at the bottom
- [ ] R-004.4: Projects within a group can be manually reordered (drag-and-drop or up/down)
- [ ] R-004.5: Group assignments and ordering persist across app restarts (stored in `~/.claudius/projects.json`)
- [ ] R-004.6: A right-click context menu or inline control allows assigning a project to a group

### US-005: Background project discovery (migration)
**As a** developer who uses Claude Code across many projects,
**I want** Claudius to automatically discover new projects and sessions on launch,
**So that** I always see an up-to-date project list without manual configuration.

**Acceptance Criteria:**
- [ ] R-005.1: On app launch, a background scan discovers projects from `~/.claude/projects/` and `~/.claude-*/`
- [ ] R-005.2: The scan is non-blocking -- the app is usable immediately while scanning proceeds
- [ ] R-005.3: Newly discovered projects are added to the sidebar as they are found
- [ ] R-005.4: The scan maps isolated config dir slugs (no drive prefix) to project slugs (with drive prefix)
- [ ] R-005.5: The `.claudius/` directory is created on first launch if it does not exist
- [ ] R-005.6: Project registry state is persisted to `~/.claudius/projects.json`

### US-006: JSONL parsing resilience
**As a** developer whose Claude Code may have been interrupted mid-write,
**I want** the JSONL parser to be fault-tolerant,
**So that** a single corrupt line does not prevent me from viewing an entire session.

**Acceptance Criteria:**
- [ ] R-006.1: The JSONL parser processes files line by line
- [ ] R-006.2: Lines that fail JSON deserialization are skipped with a warning logged
- [ ] R-006.3: The parser extracts metadata without reading the entire file when possible (read first and last lines for timestamps, count lines for message count)
- [ ] R-006.4: Unknown message types are ignored (forward-compatible with new Claude Code versions)
- [ ] R-006.5: The parser handles empty files and files with only whitespace gracefully

### US-007: Layout integration with existing chat UI
**As a** developer switching between browsing sessions and using the active chat,
**I want** the sidebar and session preview to coexist with the active chat interface,
**So that** I can browse history and work on new prompts without mode switching.

**Acceptance Criteria:**
- [ ] R-007.1: The sidebar + main content area layout replaces the current full-width single-column layout
- [ ] R-007.2: When no session is selected for preview, the main content area shows the active chat interface (existing behavior)
- [ ] R-007.3: When a session is selected for preview, the main content area shows the session preview (replacing the active chat temporarily)
- [ ] R-007.4: A clear visual indicator shows whether the main area is in "active chat" or "session preview" mode
- [ ] R-007.5: Clicking "New Session" or a back button returns to the active chat interface
- [ ] R-007.6: The sidebar state (expanded projects, scroll position) persists across mode switches

## Out of Scope

- Active session management (resume, fork, create) -- Phase 1.4: Session Lifecycle & Execution
- Account harvesting from `.credentials.json` -- deferred to Phase 1.4 (multi-account)
- Account registry and switching UI -- Phase 5: Multi-Account & Usage Management
- Config dir creation -- Phase 1.4
- Session search/filter -- future enhancement
- Multi-session tabs or split views -- Phase 2: Workspace & Session Model
- Settings panel or preferences UI
- Session deletion or archiving (read-only contract, ADR-010)
- Drag-and-drop project reordering between groups (use context menu for now)
- SQLite-backed session index -- may be added as optimization later
- Sub-agent transcript display -- future enhancement (main session only)

## Dependencies

- **Existing chat UI components**: `ChatMessageUser`, `ChatMessageAssistant`, `ChatMessageSystem`, `DetailBlockThinking`, `DetailBlockToolUse`, `ChatThread`, `useMarkdown` composable -- all reused for session preview rendering
- **Existing provider infrastructure**: `ProviderEvent` types inform the JSONL-to-ChatMessage mapping
- **ADR-010**: Read-only contract for Claude Code data files
- **ADR-011**: `.claudius/` directory structure and bootstrap
- **Claude data schema**: `docs/reference/claude-data-schema.md` defines the JSONL format contract
- **ADR-009**: Web portability -- data access behind traits, no direct filesystem in core

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Read-Only Contract | `docs/adr/010-claude-code-data-integration.md` | Establishes read-only access to Claude Code files |
| Claudius User Data | `docs/adr/011-claudius-user-data-directory.md` | Defines `.claudius/` directory, projects.json, background migration |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL format, directory layout, slug conventions |
| Web Portability | `docs/adr/009-web-portability.md` | Data access must be behind traits for web swapability |
| LLM Architecture | `docs/adr/008-llm-execution-architecture.md` | Provider architecture context |
| Coding Standards | `docs/standards.md` | Module boundaries, error handling, IPC patterns |
| Reference Patterns | `docs/patterns/` | Rust error, trait, command, IPC wrapper, store templates |
| Full System Roadmap | `docs/roadmaps/claudius-full-system/roadmap.md` | Phase 1.3 context, dependency on Phase 1.1 |
| System Architecture | `docs/architecture.md` | Subsystem map, trait dependency graph |
| Existing Provider Types | `crates/claudius-core/src/features/provider/cli_types.rs` | CLI event deserialization patterns to reuse |
| Existing Chat Types | `src/types/chat.ts` | ChatMessage/ContentBlock types for session preview |

## Open Questions

None -- all decisions deferred to design phase.
