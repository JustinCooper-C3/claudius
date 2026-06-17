# Feature: Todo Tracker

## Overview

Claude Code's task tools (`TaskCreate`, `TaskUpdate`) create and update task lists during sessions. Claudius currently renders these as generic `tool_use` JSON blocks — useless raw data. This feature adds first-class todo tracking: a compact chip in the SessionBar showing progress at a glance, a popover panel with the full task list, collapsed badges in the chat stream, and session restore support. The todo state is derived from `TaskCreate`/`TaskUpdate` tool_use events (live) or JSONL/`~/.claude/todos/` files (restore).

## Glossary

| Term | Definition |
|------|------------|
| TaskCreate | Claude Code's built-in tool for creating a new task during a session. Emits a `tool_use` content block with `name: "TaskCreate"`. Input: `{ subject, description, activeForm? }`. |
| TaskUpdate | Claude Code's built-in tool for updating an existing task during a session. Emits a `tool_use` content block with `name: "TaskUpdate"`. Input: `{ taskId, status?, subject?, description?, activeForm?, addBlockedBy?, addBlocks?, metadata? }`. |
| Task tools | Collective term for `TaskCreate`, `TaskUpdate`, and related tools (`TaskGet`, `TaskList`, `TaskStop`, `TaskOutput`). Only `TaskCreate` and `TaskUpdate` are relevant for state tracking. |
| Todo chip | The compact, clickable widget in the SessionBar showing done/total count, mini progress bar, and current task name. |
| Todo popover | The floating panel that appears above the SessionBar when the chip is clicked, showing the full task list. |
| Todo badge | The collapsed one-liner shown inline in the chat stream when a task tool_use block is encountered. |
| Todo item | A single task normalized from task tool payloads: `{ id, subject, description, status, activeForm?, blockedBy?, blocks? }`. |

## User Stories

### US-001: See todo progress at a glance

**As a** Claudius user watching a session,
**I want** a compact todo chip in the session bar showing completion progress,
**So that** I can track how far Claude is through its task list without interrupting the chat flow.

**Acceptance Criteria:**
- [ ] R-001.1: The todo chip renders in the SessionBar when a `TaskCreate` or `TaskUpdate` event has been received (or restored) for the active session
- [ ] R-001.2: The chip displays a checkbox icon, a done/total counter (e.g. "2/6"), a mini progress bar, and the current in-progress task name truncated with ellipsis
- [ ] R-001.3: When all tasks are complete, the chip icon changes to a filled checkbox and the task name reads "All tasks complete" with success color
- [ ] R-001.4: The chip is not rendered when no task tool data exists for the session
- [ ] R-001.5: The chip updates reactively as new `TaskCreate`/`TaskUpdate` events arrive during a live session

### US-002: View full task list in a popover

**As a** Claudius user,
**I want** to click the todo chip to see the full task list in a popover panel,
**So that** I can review all tasks, their statuses, and any blockers without leaving the chat view.

**Acceptance Criteria:**
- [ ] R-002.1: Clicking the todo chip opens a popover panel positioned above the session bar using `position: fixed` with JS-calculated coordinates to avoid overflow clipping
- [ ] R-002.2: The popover auto-scrolls to the current in-progress task on open
- [ ] R-002.3: Completed tasks are visually struck through and muted
- [ ] R-002.4: The current in-progress task has an accent-colored left border highlight
- [ ] R-002.5: Tasks with structured `blockedBy` data display a warning-colored blocker tag showing the blocking task IDs
- [ ] R-002.6: The popover has a header with title and done/open summary, a scrollable task list body, and a footer with a full-width progress bar and counter
- [ ] R-002.7: Clicking outside the popover (click-away backdrop) dismisses it
- [ ] R-002.8: The popover updates reactively when new `TaskCreate`/`TaskUpdate` events arrive while it is open
- [ ] R-002.9: The popover is scrollable when the task list exceeds the max height (360px)

### US-003: See task tool calls as collapsed badges in chat

**As a** Claudius user reading a chat thread,
**I want** task tool_use blocks to render as compact collapsed badges instead of raw JSON,
**So that** the chat stays readable and I can see that task updates happened without the noise.

**Acceptance Criteria:**
- [ ] R-003.1: When a `ToolUseBlock` has `toolName` matching a task tool (`TaskCreate`, `TaskUpdate`, `TaskGet`, `TaskList`, `TaskStop`, `TaskOutput`), the chat renders a collapsed badge instead of the default expandable `DetailBlockToolUse` component
- [ ] R-003.2: The badge displays a checkbox icon and a summary string (e.g. "TaskCreate — Fix login bug" or "TaskUpdate — Fix login bug → completed")
- [ ] R-003.3: The badge is not expandable — clicking it does not show raw JSON input/output
- [ ] R-003.4: The badge summary is derived from the `ToolUseBlock.input` payload: for `TaskCreate`, show the `subject`; for `TaskUpdate`, show `subject` (if present) and `status` change
- [ ] R-003.5: The full task list is never shown inline in the chat — it only lives in the popover

### US-004: Restore todo state when loading a session

**As a** Claudius user opening a previously-viewed session,
**I want** the todo tracker to reconstruct its state from saved session data,
**So that** I see the correct task progress without needing to re-run the session.

**Acceptance Criteria:**
- [ ] R-004.1: When restoring a session, the todo state is reconstructed by replaying all `TaskCreate` and `TaskUpdate` tool_use blocks found in the session's JSONL data
- [ ] R-004.2: If no task tool blocks exist in the JSONL, fall back to reading `~/.claude/todos/<session-uuid>-agent-*.json` files for that session
- [ ] R-004.3: The restored state populates the same chip and popover as live sessions — the UI is identical regardless of data source
- [ ] R-004.4: If neither JSONL nor todos directory contains task data for the session, no chip is shown (graceful absence)

### US-005: Manage todo state across the session lifecycle

**As a** developer,
**I want** a well-defined state model for todo tracking,
**So that** the chip, popover, and badges all derive from a single source of truth that handles live updates and session switches cleanly.

**Acceptance Criteria:**
- [ ] R-005.1: Todo state is modeled as a `Map<string, TodoItem>` keyed by taskId. `TodoItem`: `{ id: string, subject: string, description: string, status: 'pending' | 'in_progress' | 'completed', activeForm?: string, blockedBy?: string[], blocks?: string[] }`
- [ ] R-005.2: `TaskCreate` events append a new entry to the map (generating an id from the tool_use block id). `TaskUpdate` events merge fields into the existing entry by `taskId`. This is an upsert model, not full snapshot replacement.
- [ ] R-005.3: Derived state (done count, total count, current task, progress percentage) is computed reactively from the todo map values
- [ ] R-005.4: When switching sessions, the todo state resets and rehydrates from the new session's data (JSONL restore or live events)
- [ ] R-005.5: The todo state is scoped to the active session — multiple sessions do not share or bleed todo state
- [ ] R-005.6: Blocker information is derived from structured `blockedBy`/`blocks` arrays on `TaskUpdate` events — not a text-scanning heuristic

### US-006: See todo progress when previewing a session

**As a** Claudius user browsing sessions in the sidebar,
**I want** to see todo progress in the session preview,
**So that** I can quickly identify which sessions have in-progress or completed task lists before opening them.

**Acceptance Criteria:**
- [ ] R-006.1: When previewing a session (hover or selection in the sidebar), the preview displays todo progress if task tool data exists in that session's JSONL data
- [ ] R-006.2: The preview shows a compact summary: done/total count and a mini progress bar (same visual language as the SessionBar chip)
- [ ] R-006.3: If no task tool data exists for the previewed session, no todo information is shown
- [ ] R-006.4: The current in-progress task name is shown in the preview, truncated if needed
- [ ] R-006.5: Todo preview data is extracted during session scanning/indexing (by replaying TaskCreate/TaskUpdate blocks) — not by re-parsing full JSONL on every hover

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| Todo state model | Unit | Parse TaskCreate/TaskUpdate input payloads into TodoItem map, validate upsert logic |
| Derived computations | Unit | done/total count, progress percentage, current task detection, blockedBy/blocks handling |
| Todo badge rendering | Unit | Correct summary label generation from TaskCreate and TaskUpdate blocks |
| Session restore parsing | Unit | Replay TaskCreate/TaskUpdate blocks from mock JSONL, parse todos directory JSON (on-disk format mapping) |
| TodoChip component | Unit | Renders chip with correct count/progress/label, hides when no data |
| TodoPopover component | Unit | Renders task list with correct status classes, blocker tags, progress footer |
| State lifecycle | Integration | Session switch clears and rehydrates todo state correctly |
| Session preview todos | Unit | Correct extraction of todo summary during session scan |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- **Editing todos from Claudius** — the todo list is read-only. Claude Code owns task creation/updates via the TaskCreate/TaskUpdate tools.
- **Persisting todo state in Claudius's own database** — we read from Claude's data (JSONL or todos directory) and hold state in memory only.
- **Sorting or filtering** — tasks render in the order they are created. Filtering/sorting is a future enhancement.
- **Notifications or alerts** — no toasts, sounds, or system notifications when tasks complete.
- **Subagent todo tracking** — only the main session's task tool events are tracked. Subagent todos (if they exist) are ignored for now.
- **Drag-and-drop reordering** — the list is display-only.

## Dependencies

- `ProviderEvent::ToolUseStarted` — the existing event type that carries task tool_use data during live sessions
- `ToolUseBlock` (frontend `@/types/chat`) — the existing content block type that carries tool_use data in the chat message model
- `SessionBar.vue` — the host component for the todo chip
- `DetailBlockToolUse.vue` — the existing generic tool rendering component (task tools will bypass this)
- `useTabMessages.ts` — the composable that routes ProviderEvents into per-session ChatMessage arrays (the canonical event router used by App.vue)
- Claude Code's `~/.claude/todos/` directory — JSON files containing todo arrays keyed by session UUID. On-disk format uses `{ content, status, activeForm? }` (different field names from tool_use events: `content` maps to `subject`)

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Claude Data Schema | `docs/reference/claude-data-schema.md` | Task tool data format, JSONL structure, `~/.claude/todos/` directory layout |
| Coding Standards | `docs/standards.md` | Module boundaries, naming, error handling, testing conventions |
| Provider Types | `crates/claudius-core/src/core/provider/types.rs` | `ProviderEvent::ToolUseStarted` — the event that carries task tool data |
| CLI Types | `crates/claudius-core/src/features/provider/cli_types.rs` | Raw CLI event deserialization types |
| Chat Types | `src/types/chat.ts` | `ToolUseBlock`, `ContentBlock` — frontend content block model |
| SessionBar Component | `src/components/SessionBar.vue` | Host component for the todo chip |
| DetailBlockToolUse | `src/components/DetailBlockToolUse.vue` | Generic tool rendering — task tools will use a different renderer |
| Todo Tracker Playground | `docs/playground/todo-tracker.html` | Approved UX prototype — visual reference for chip, popover, and badge design |
| ADR-010 Claude Data | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for Claude Code's on-disk data |
| Vue Modal Pattern | `docs/patterns/vue-modal.vue` | Reference for popover backdrop/dismiss behavior |

## Open Questions

- [ ] OQ-001: Should the todo chip position in the SessionBar be fixed (always after model) or configurable? **Recommendation:** Fixed position, between model and tokens — keeps it predictable.
- [ ] OQ-002: When multiple TaskCreate/TaskUpdate events arrive in quick succession (common during task planning), should the chip animate the counter change? **Recommendation:** No animation — just update reactively. Keeps it simple and avoids jank.

## Review

_Not yet reviewed. Run `/spec-review todo-tracker` to analyze this document against the codebase._
