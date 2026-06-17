# Design: Todo Tracker

## 1. Technical Approach

The todo tracker surfaces Claude Code's task tool invocations (`TaskCreate`, `TaskUpdate`) as first-class UI elements across three layers: a SessionBar chip (US-001), a popover panel (US-002), and collapsed chat badges (US-003). State is restored from JSONL/todos files (US-004), managed through a dedicated composable (US-005), and exposed in session previews (US-006).

### Data Flow

```
Source (3 paths)                    State                          UI
-------------------                 -----                          --
Live: ProviderEvent                                    TodoChip (SessionBar)
  ToolUseStarted ──┐                                   TodoPopover (Teleport)
  (TaskCreate/     ├──> useTodoTracker ──> todoState ──> TodoBadge (chat inline)
   TaskUpdate)     │    (composable)       (Map by id)  SessionPreview (sidebar)
Restore: JSONL     │
  replay all task  │
  tool blocks   ───┤
                   │
Fallback: todos/   │
  session JSON  ───┘
```

**Live sessions:** `useTabMessages` already processes `ToolUseStarted` events. The new `useTodoTracker` composable watches the same `providerStore.events` array and intercepts events where `tool_name` is `"TaskCreate"` or `"TaskUpdate"`. `TaskCreate` appends a new item to the state map; `TaskUpdate` merges fields into an existing item by `taskId`.

**Session restore:** When a session is loaded via the browser, `useSessionPreview` transforms `SessionMessage[]` into `ChatMessage[]`. The JSONL parser already extracts `ToolUse` blocks including task tools. The composable replays all `TaskCreate` and `TaskUpdate` blocks in order from the message list to reconstruct state. If no task tool blocks exist in the JSONL, falls back to reading `~/.claude/todos/<session-uuid>-agent-*.json` files via a new Tauri command.

**Session preview (US-006):** Todo summary data is extracted during metadata scanning in `jsonl_parser.rs::extract_metadata()` by replaying `TaskCreate`/`TaskUpdate` tool_use blocks to derive task counts. This adds `todo_done_count`, `todo_total_count`, and `todo_current_task` fields to `SessionMeta`.

## 2. Data Model

### TypeScript Types

```typescript
// src/types/todo.ts

/** A single normalized task derived from TaskCreate/TaskUpdate tool events. */
export interface TodoItem {
  id: string
  subject: string
  description: string
  status: 'pending' | 'in_progress' | 'completed'
  activeForm?: string
  blockedBy?: string[]
  blocks?: string[]
}

/** The reactive todo state shape. */
export interface TodoState {
  /** Task map keyed by id — TaskCreate appends, TaskUpdate merges. */
  items: Map<string, TodoItem>
  /** Session ID this state belongs to. */
  sessionId: string | null
}

/** Input payload for TaskCreate tool_use blocks. */
export interface TaskCreateInput {
  subject: string
  description: string
  activeForm?: string
}

/** Input payload for TaskUpdate tool_use blocks. */
export interface TaskUpdateInput {
  taskId: string
  status?: 'pending' | 'in_progress' | 'completed'
  subject?: string
  description?: string
  activeForm?: string
  addBlockedBy?: string[]
  addBlocks?: string[]
  metadata?: Record<string, unknown>
}

/** On-disk format from ~/.claude/todos/ files (different field names from tool_use). */
export interface TodoOnDiskItem {
  content: string    // maps to TodoItem.subject
  status: string     // maps to TodoItem.status
  activeForm?: string
}

/** Derived computations (computed from TodoState.items). */
// Not a stored type — these are computed refs in the composable:
// - doneCount: number
// - totalCount: number
// - currentTask: TodoItem | null (first item with status 'in_progress')
// - progressPercent: number (0-100)
// - blockers: Array<{ item: TodoItem, blockedByIds: string[] }>
```

### Task Tool Input Payload Shapes

Claude Code uses two tools for task management. Each `ToolUseBlock` has a different `input` shape depending on the tool:

**TaskCreate** — appends a new task:
```typescript
// ToolUseBlock.input when toolName === "TaskCreate"
{ subject: string, description: string, activeForm?: string }
```
The task id is derived from the `ToolUseBlock.id` (the tool_use block's unique identifier).

**TaskUpdate** — partial merge into an existing task:
```typescript
// ToolUseBlock.input when toolName === "TaskUpdate"
{ taskId: string, status?: string, subject?: string, description?: string,
  activeForm?: string, addBlockedBy?: string[], addBlocks?: string[], metadata?: object }
```
Only the fields present in the input are merged. `addBlockedBy`/`addBlocks` are appended to existing arrays.

### On-Disk Format Mapping

Files in `~/.claude/todos/` use a different schema from the tool_use events:

| On-disk field | Maps to | Notes |
|---------------|---------|-------|
| `content` | `TodoItem.subject` | Different field name |
| `status` | `TodoItem.status` | Same values |
| `activeForm` | `TodoItem.activeForm` | Same field |
| (none) | `TodoItem.id` | Generated as index-based id during import |
| (none) | `TodoItem.description` | Not available on disk, set to empty string |
| (none) | `TodoItem.blockedBy` | Not available on disk |
| (none) | `TodoItem.blocks` | Not available on disk |

### Rust-Side Type Additions

```rust
// Added to SessionMeta in core/browser/types.rs

/// Number of completed todo items (from replayed TaskCreate/TaskUpdate blocks).
pub todo_done_count: Option<u32>,
/// Total number of todo items (from replayed TaskCreate/TaskUpdate blocks).
pub todo_total_count: Option<u32>,
/// Subject text of the current in-progress task.
pub todo_current_task: Option<String>,
```

No new Rust error types or traits needed — this feature reads existing data through existing paths. The only Rust-side work is:
1. Extending `SessionMeta` with optional todo summary fields
2. Extending `extract_metadata()` to replay TaskCreate/TaskUpdate blocks during the existing scan
3. A new Tauri command to read `~/.claude/todos/` JSON files as fallback

## 3. State Management

### Location: Composable (`useTodoTracker`)

Todo state lives in a composable, not a Pinia store. Rationale:
- Todo state is **session-scoped** — it belongs to the active view, not global app state
- It derives from the same event stream that `useTabMessages` uses
- It needs to reset on session switch (composable lifecycle aligns with view lifecycle)
- No other component outside the current session view needs to write to it

### Live Event Updates

`useTodoTracker` watches `providerStore.events.length` (same pattern as `useTabMessages`). When new `ToolUseStarted` events arrive, the composable checks for task tool names:

**`TaskCreate`:**
1. Parses `event.input` as `TaskCreateInput`
2. Generates an id from the tool_use block's `id` field
3. Creates a new `TodoItem` with `status: 'pending'` and appends it to `todoState.items` map
4. All derived computations update reactively

**`TaskUpdate`:**
1. Parses `event.input` as `TaskUpdateInput`
2. Looks up the existing item by `input.taskId` in the map
3. Merges only the fields present in the input (partial update)
4. For `addBlockedBy`/`addBlocks`, appends to existing arrays (deduplicating)
5. All derived computations update reactively

If a `TaskUpdate` references a `taskId` not in the map, the update is logged as a warning and skipped (defensive — the TaskCreate may have been in a subagent session).

### Session Restore Rehydration

When browsing a historical session, the composable accepts a `ChatMessage[]` array and replays all `TaskCreate` and `TaskUpdate` `ToolUseBlock` entries in order (forward scan). Each block is processed through the same `handleTaskCreate`/`handleTaskUpdate` logic as live events, rebuilding the map incrementally.

For the `~/.claude/todos/` fallback (R-004.2), a new IPC wrapper calls a Tauri command that reads JSON files matching the session UUID pattern. The command returns `TodoOnDiskItem[]` or null. The composable maps the on-disk format to `TodoItem[]` (mapping `content` → `subject`, generating index-based ids, setting `description` to empty string).

### Session Switching

When the active session changes:
1. The composable's `reset()` function clears `todoState.items` map and `todoState.sessionId`
2. If the new session has chat messages, the composable replays them for TaskCreate/TaskUpdate data
3. If no data found in messages, the fallback IPC call attempts `~/.claude/todos/` lookup

## 4. Component Architecture

### `TodoChip.vue` — SessionBar chip

**Location:** `src/components/TodoChip.vue`

**Props:**
- `doneCount: number`
- `totalCount: number`
- `progressPercent: number`
- `currentTaskName: string | null`
- `allComplete: boolean`

**Behavior:**
- Renders inline in `SessionBar.vue` template between the model name and tokens spans (direct template modification, not via slot)
- Shows checkbox icon, done/total counter, mini progress bar, truncated current task name
- When `allComplete`, icon changes to filled checkbox, text shows "All tasks complete" in success color
- Click emits `@click` which the parent uses to toggle the popover
- Not rendered when `totalCount === 0`

**CSS:** BEM with `todo-chip` block. Mirrors the playground prototype styling.

### `TodoPopover.vue` — floating panel

**Location:** `src/components/TodoPopover.vue`

**Props:**
- `open: boolean`
- `items: TodoItem[]` (passed as `itemsArray` from the composable)
- `doneCount: number`
- `totalCount: number`
- `progressPercent: number`
- `anchorEl: HTMLElement | null` (the chip element, for positioning)

**Emits:**
- `@close`

**Behavior:**
- Uses `<Teleport to="body">` to escape parent overflow clipping (following the modal pattern)
- Positioned with `position: fixed` + JS-calculated coordinates based on `anchorEl.getBoundingClientRect()`
- Positioned **above** the anchor (bottom-anchored), centered horizontally with viewport clamping
- Repositions on window resize via `useEventListener('resize', ...)`
- Click-away dismissal via transparent backdrop div (same pattern as playground prototype)
- Auto-scrolls to the current in-progress task on open via `scrollIntoView({ block: 'center' })`
- Scrollable body with `max-height: 360px`
- Header: title + done/open summary + close button
- Body: task list with status-based styling (strikethrough for done, accent border for current, blocker tags)
- Footer: full-width progress bar + counter

**Blocker display:** Uses structured `blockedBy` array from `TodoItem`. If `item.blockedBy` has entries, renders a warning-colored blocker tag showing the blocking task IDs. No regex heuristic needed.

### `TodoBadge.vue` — collapsed inline badge for chat

**Location:** `src/components/TodoBadge.vue`

**Props:**
- `block: ToolUseBlock` (a task tool_use block — TaskCreate, TaskUpdate, or other task tools)

**Behavior:**
- Renders a compact one-liner: checkbox icon + summary text
- Summary derived from `block.toolName` and `block.input`:
  - `TaskCreate`: "TaskCreate — {subject}"
  - `TaskUpdate`: "TaskUpdate — {subject} → {status}" (or just "TaskUpdate — → {status}" if no subject in input)
  - Other task tools (`TaskGet`, `TaskList`, `TaskStop`, `TaskOutput`): "{toolName}" (generic label)
- Not expandable (no `<details>`, no click handler)
- Styled as an inline-flex badge matching the playground's `.tool-use-collapsed` class

### Changes to Existing Components

**`SessionBar.vue`:**
- Import `TodoChip.vue`
- Accept new props or use the composable directly: `todoState` from parent
- Render `<TodoChip>` after the model name segment, wrapped in a `v-if` guarding on `totalCount > 0`
- Hold a template ref on the chip for popover anchor positioning
- Manage popover open/close state

**`ChatMessageAssistant.vue`:**
- Import `TodoBadge.vue`
- Define a constant set of task tool names: `const TASK_TOOL_NAMES = new Set(['TaskCreate', 'TaskUpdate', 'TaskGet', 'TaskList', 'TaskStop', 'TaskOutput'])`
- In the `v-for` block rendering, add a condition: when `block.type === 'tool-use' && TASK_TOOL_NAMES.has(block.toolName)`, render `<TodoBadge>` instead of `<DetailBlockToolUse>`
- No changes to `DetailBlockToolUse.vue` itself

**`useTabMessages.ts`:**
- No structural changes needed. Task tool events already flow through as `ToolUseStarted` -> `ToolUseBlock`. The `useTodoTracker` composable watches the same event stream independently.

## 5. Session Preview Integration (US-006)

### Data Extraction Strategy

**During metadata scan (Rust side):** The existing `extract_metadata()` function in `jsonl_parser.rs` already iterates every line. We extend the `Some("assistant")` match arm to also check content blocks for `tool_use` blocks where `name` is `"TaskCreate"` or `"TaskUpdate"`. The scanner maintains a `HashMap<String, (String, String)>` (task_id -> (subject, status)) and replays events:
- `TaskCreate`: insert a new entry with `status = "pending"` and `subject` from `input.subject`
- `TaskUpdate`: update the existing entry's `status` and/or `subject` if present in input

After the scan, derive:
- `todo_total_count`: map size
- `todo_done_count`: count where status is `"completed"`
- `todo_current_task`: `subject` of the first entry where status is `"in_progress"`

**Why during scan, not on hover:** R-006.5 explicitly requires extraction during scanning/indexing, not re-parsing on every hover. Adding three optional fields to `SessionMeta` is cheap and avoids per-hover JSONL reads.

### Frontend Changes

**`SessionMeta` type (TypeScript):** Add three optional fields:
```typescript
todo_done_count: number | null
todo_total_count: number | null
todo_current_task: string | null
```

**Session list item rendering:** Where sessions are rendered in the sidebar, check `session.todo_total_count != null && session.todo_total_count > 0` and display a compact summary: done/total count, mini progress bar, and truncated current task name. Same visual language as the `TodoChip`.

## 6. File Inventory

| File | Action | Purpose |
|------|--------|---------|
| `src/types/todo.ts` | Create | `TodoItem`, `TodoState`, `TaskCreateInput`, `TaskUpdateInput`, `TodoOnDiskItem` type definitions |
| `src/composables/useTodoTracker.ts` | Create | Core composable: event watching, upsert state management, restore, derived computations |
| `src/composables/useTodoTracker.spec.ts` | Create | Unit tests for state parsing, upsert logic, derivations, blockedBy handling |
| `src/components/TodoChip.vue` | Create | SessionBar progress chip |
| `src/components/TodoChip.spec.ts` | Create | Component unit tests |
| `src/components/TodoPopover.vue` | Create | Floating task list panel with Teleport |
| `src/components/TodoPopover.spec.ts` | Create | Component unit tests |
| `src/components/TodoBadge.vue` | Create | Collapsed inline badge for chat stream |
| `src/components/TodoBadge.spec.ts` | Create | Component unit tests |
| `src/components/SessionBar.vue` | Modify | Integrate TodoChip, manage popover state |
| `src/components/ChatMessageAssistant.vue` | Modify | Route task tool blocks to TodoBadge instead of DetailBlockToolUse |
| `src/composables/useSessionPreview.ts` | Modify | Extract todo state from restored session messages for preview |
| `src/types/browser.ts` | Modify | Add `todo_done_count`, `todo_total_count`, `todo_current_task` to `SessionMeta` |
| `crates/claudius-core/src/core/browser/types.rs` | Modify | Add todo summary fields to `SessionMeta` struct |
| `crates/claudius-core/src/features/browser/jsonl_parser.rs` | Modify | Replay TaskCreate/TaskUpdate data during metadata scan |
| `src/ipc/browser.ts` | Modify | Add `invokeReadTodos` IPC wrapper for fallback |
| `src-tauri/src/commands/browser.rs` | Modify | Add `read_todos` command for `~/.claude/todos/` fallback |

## 7. Key Decisions

**D-01: Composable over Pinia store.**
Todo state is session-scoped and view-local. A composable aligns with the lifecycle — it resets naturally on session switch and doesn't pollute global state. Multiple components (chip, popover, badge) share the same composable instance via provide/inject or props drilling from the parent view. This matches the existing pattern where `useTabMessages` is a composable, not a store.

**D-02: Popover uses `position: fixed` + JS positioning + Teleport.**
The SessionBar has `overflow: hidden` on its parent chain. A CSS-only popover anchored inside the bar would get clipped. The playground prototype validates this approach: calculate position from `getBoundingClientRect()`, clamp to viewport bounds, render via `<Teleport to="body">`. This is the same escape-hatch pattern used by `vue-modal.vue` and `vue-overlay.vue`.

**D-03: Blocker display from structured data.**
R-005.6 uses the structured `blockedBy`/`blocks` arrays from `TaskUpdate` events. This is better than regex heuristics — real dependency data, no false positives, and it surfaces the actual blocking task IDs for potential future linking.

**D-04: Session preview extraction during scan, not on demand.**
Adding three `Option<T>` fields to `SessionMeta` is negligible cost. The alternative — re-parsing JSONL on hover — violates R-006.5 and would cause visible latency on large sessions. The metadata scan already iterates every line, so detecting task tool blocks is a cheap check within the existing loop.

**D-05: Upsert model (append + merge), not snapshot replacement.**
R-005.2 reflects reality: `TaskCreate` appends a new task, `TaskUpdate` merges fields into an existing task by `taskId`. The composable maintains a `Map<string, TodoItem>` and applies incremental updates. This is slightly more complex than snapshot replacement but matches the actual tool behavior. Session restore replays all events in order to reconstruct state.

**D-06: `~/.claude/todos/` fallback via Tauri command.**
Per R-004.2, if no task tool blocks exist in the JSONL, we fall back to reading `~/.claude/todos/<session-uuid>-agent-*.json` files. This requires a Rust command because the frontend cannot access the filesystem directly (Tauri security model). The command reads matching JSON files, parses the on-disk format (`TodoOnDiskItem[]`), and returns the raw data for the frontend to map. This respects the read-only contract (ADR-010).

**D-07: TodoBadge replaces DetailBlockToolUse for all task tools.**
Rather than modifying `DetailBlockToolUse.vue` with special-case logic, `ChatMessageAssistant.vue` routes all task tool blocks (`TaskCreate`, `TaskUpdate`, `TaskGet`, `TaskList`, `TaskStop`, `TaskOutput`) to a separate `TodoBadge.vue` component. This keeps the generic tool renderer clean and follows the single-responsibility principle.

## 8. Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Requirements | `docs/specs/20260317-todo-tracker/requirements.md` | Source of truth for acceptance criteria and scope |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | Task tool data format, `~/.claude/todos/` directory, JSONL structure |
| ADR-010 Claude Data | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for Claude Code's on-disk data |
| Coding Standards | `docs/standards.md` | Module boundaries, component naming, testing conventions |
| Vue Modal Pattern | `docs/patterns/vue-modal.vue` | Teleport + backdrop + focus management pattern |
| Vue Overlay Pattern | `docs/patterns/vue-overlay.vue` | Fixed positioning + keyboard nav pattern |
| Playground Prototype | `docs/playground/todo-tracker.html` | Approved visual design for chip, popover, and badge |
| Provider Types (Rust) | `crates/claudius-core/src/core/provider/types.rs` | `ProviderEvent::ToolUseStarted` shape |
| Provider Types (TS) | `src/ipc/provider.ts` | `ToolUseStartedEvent` interface |
| Chat Types | `src/types/chat.ts` | `ToolUseBlock`, `ContentBlock` discriminated union |
| Browser Types (Rust) | `crates/claudius-core/src/core/browser/types.rs` | `SessionMeta` struct to extend |
| Browser Types (TS) | `src/types/browser.ts` | `SessionMeta` interface to extend |
| JSONL Parser | `crates/claudius-core/src/features/browser/jsonl_parser.rs` | `extract_metadata()` function to extend |
| Tab Messages | `src/composables/useTabMessages.ts` | Event processing pattern to follow |
| Session Preview | `src/composables/useSessionPreview.ts` | Session restore data flow |
| SessionBar | `src/components/SessionBar.vue` | Host component for TodoChip |
| ChatMessageAssistant | `src/components/ChatMessageAssistant.vue` | Block routing for TodoBadge |
| DetailBlockToolUse | `src/components/DetailBlockToolUse.vue` | Generic tool renderer (task tools bypass this) |
| Provider Store | `src/stores/useProviderStore.ts` | Event stream source |
| Browser Store | `src/stores/useBrowserStore.ts` | Session selection lifecycle |
