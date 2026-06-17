# Tasks: Todo Tracker

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Phase 1: Types & Data Model

### T-001: Create TodoItem, TodoState, and task tool input types
- **Status:** [x]
- **Files:** `src/types/todo.ts`
- **Requirements:** R-005.1
- **Effort:** S
- **Details:** Create `src/types/todo.ts` with the following exported types:
  - `TodoItem` interface: `{ id: string, subject: string, description: string, status: 'pending' | 'in_progress' | 'completed', activeForm?: string, blockedBy?: string[], blocks?: string[] }`
  - `TodoState` interface: `{ items: Map<string, TodoItem>, sessionId: string | null }`
  - `TaskCreateInput` interface: `{ subject: string, description: string, activeForm?: string }` (shape of `ToolUseBlock.input` when `toolName === "TaskCreate"`)
  - `TaskUpdateInput` interface: `{ taskId: string, status?: 'pending' | 'in_progress' | 'completed', subject?: string, description?: string, activeForm?: string, addBlockedBy?: string[], addBlocks?: string[], metadata?: Record<string, unknown> }` (shape of `ToolUseBlock.input` when `toolName === "TaskUpdate"`)
  - `TodoOnDiskItem` interface: `{ content: string, status: string, activeForm?: string }` (on-disk format from `~/.claude/todos/`, maps `content` → `subject`)
  - `TASK_TOOL_NAMES` constant: `new Set(['TaskCreate', 'TaskUpdate', 'TaskGet', 'TaskList', 'TaskStop', 'TaskOutput'])` for tool name matching
  - Export all types and the constant from the file.
- **Done when:** File exists, types compile, imports resolve cleanly from other modules.
- **Depends on:** None

### T-002: Add todo summary fields to Rust SessionMeta
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/browser/types.rs`
- **Requirements:** R-006.1, R-006.5
- **Effort:** S
- **Details:** Add three optional fields to the `SessionMeta` struct, after `custom_title`:
  ```rust
  /// Number of completed todo items (from replayed TaskCreate/TaskUpdate blocks).
  pub todo_done_count: Option<u32>,
  /// Total number of todo items (from replayed TaskCreate/TaskUpdate blocks).
  pub todo_total_count: Option<u32>,
  /// Subject text of the current in-progress task.
  pub todo_current_task: Option<String>,
  ```
  Also update the `Ok(SessionMeta { ... })` construction in `jsonl_parser.rs::extract_metadata()` to initialize these three fields as `None` (they'll be populated in T-008). Ensure `#[serde(default)]` isn't needed since `Option<T>` defaults to `None` with serde.
- **Done when:** `cargo build -p claudius-core` compiles. Existing tests pass (`cargo test -p claudius-core`).
- **Depends on:** None

### T-003: Add todo summary fields to TypeScript SessionMeta
- **Status:** [x]
- **Files:** `src/types/browser.ts`
- **Requirements:** R-006.1, R-006.5
- **Effort:** S
- **Details:** Add three optional fields to the `SessionMeta` interface in `src/types/browser.ts`, after `custom_title`:
  ```typescript
  todo_done_count: number | null
  todo_total_count: number | null
  todo_current_task: string | null
  ```
  These mirror the Rust-side fields added in T-002.
- **Done when:** TypeScript compiles. No runtime changes needed yet.
- **Depends on:** None

---

## Phase 2: State Management

### T-004: Create useTodoTracker composable
- **Status:** [x]
- **Files:** `src/composables/useTodoTracker.ts`
- **Requirements:** R-005.1, R-005.2, R-005.3, R-005.4, R-005.5, R-005.6, R-001.5, R-002.8
- **Effort:** L
- **Details:** Create `src/composables/useTodoTracker.ts`. This is the core state manager for the todo tracker feature. Implementation:

  **State:**
  ```typescript
  const todoState = ref<TodoState>({ items: new Map(), sessionId: null })
  ```

  **Core handlers:**
  - `handleTaskCreate(blockId: string, input: TaskCreateInput)`: create a `TodoItem` with `id = blockId`, `subject = input.subject`, `description = input.description`, `status = 'pending'`, `activeForm = input.activeForm`. Add to `todoState.value.items` map.
  - `handleTaskUpdate(input: TaskUpdateInput)`: find item by `input.taskId` in map. If found, merge only the fields present: `status`, `subject`, `description`, `activeForm`. For `addBlockedBy`, append to existing `blockedBy` array (deduplicating). For `addBlocks`, append to existing `blocks` array (deduplicating). If not found, log warning and skip.

  **Derived computations (all `computed`):**
  - `itemsArray`: `Array.from(todoState.value.items.values())` (convenience for components)
  - `doneCount`: count of items where `status === 'completed'`
  - `totalCount`: `todoState.value.items.size`
  - `currentTask`: first item where `status === 'in_progress'`, or `null`
  - `progressPercent`: `totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0`
  - `allComplete`: `totalCount > 0 && doneCount === totalCount`
  - `blockers`: items where `blockedBy?.length > 0`, return `Array<{ item: TodoItem, blockedByIds: string[] }>`

  **Live event watching:**
  - Import `useProviderStore` and watch `providerStore.events.length` (same pattern as `useTabMessages.ts`)
  - Maintain a `processedCount` cursor
  - When new events arrive, iterate from cursor and check for:
    - `event.type === 'ToolUseStarted' && event.tool_name === 'TaskCreate'` → call `handleTaskCreate(event.tool_id, event.input as TaskCreateInput)`
    - `event.type === 'ToolUseStarted' && event.tool_name === 'TaskUpdate'` → call `handleTaskUpdate(event.input as TaskUpdateInput)`
  - Use `createLogger('composables:useTodoTracker')` for logging

  **Restore from ChatMessage[]:**
  - Export function `restoreFromMessages(messages: ChatMessage[], sessionId: string)`: scan `messages` in forward order, find all `ToolUseBlock` entries where `toolName` is `'TaskCreate'` or `'TaskUpdate'`, replay each through `handleTaskCreate`/`handleTaskUpdate` to reconstruct state
  - If no task tool blocks found, return `false` (caller should try fallback)

  **Restore from fallback (IPC):**
  - Export function `restoreFromFallback(sessionId: string)`: call `invokeReadTodos(sessionId)` (from `src/ipc/browser.ts`, created in T-009), map `TodoOnDiskItem[]` to `TodoItem[]` (mapping `content` → `subject`, generating index-based ids, `description = ''`), populate state map

  **Reset:**
  - Export function `reset()`: clear `todoState.value.items = new Map()`, `todoState.value.sessionId = null`, reset `processedCount = 0`

  **Return value:** `{ todoState, itemsArray, doneCount, totalCount, currentTask, progressPercent, allComplete, blockers, restoreFromMessages, restoreFromFallback, reset }`

  Use `createLogger('composables:useTodoTracker')` for debug/info logging at state transitions.
- **Done when:** Composable compiles, exports all listed members. Manual verification deferred to integration.
- **Depends on:** T-001

---

## Phase 3: Components

### T-005: Create TodoChip component
- **Status:** [x]
- **Files:** `src/components/TodoChip.vue`
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4, R-001.5
- **Effort:** M
- **Details:** Create `src/components/TodoChip.vue`. Reference `docs/playground/todo-tracker.html` for visual design.

  **Props:**
  ```typescript
  defineProps<{
    doneCount: number
    totalCount: number
    progressPercent: number
    currentTaskName: string | null
    allComplete: boolean
  }>()
  ```

  **Emits:** `@click` (no payload — parent toggles popover)

  **Template structure:**
  - Root element: `<button class="todo-chip" @click="$emit('click')">`
  - Checkbox icon: use a `<span>` with CSS. When `allComplete`, add modifier class `todo-chip--complete`
  - Counter: `<span class="todo-chip__count">{{ doneCount }}/{{ totalCount }}</span>`
  - Progress bar: `<span class="todo-chip__progress"><span class="todo-chip__progress-fill" :style="{ width: progressPercent + '%' }" /></span>`
  - Task name: `<span class="todo-chip__task">{{ allComplete ? 'All tasks complete' : (currentTaskName ?? '') }}</span>` with `text-overflow: ellipsis`

  **CSS (scoped, BEM):**
  - `.todo-chip`: `display: inline-flex; align-items: center; gap: 6px; cursor: pointer; padding: 2px 8px; border-radius: 4px; border: none; background: transparent; font-size: 10px; color: var(--text-secondary); font-family: var(--font-chat);`
  - `.todo-chip:hover`: `background: var(--surface-hover);`
  - `.todo-chip--complete .todo-chip__task`: `color: var(--success);`
  - `.todo-chip__progress`: `width: 40px; height: 3px; background: var(--stroke); border-radius: 2px; overflow: hidden;`
  - `.todo-chip__progress-fill`: `height: 100%; background: var(--accent); border-radius: 2px; transition: width 0.2s;`
  - `.todo-chip--complete .todo-chip__progress-fill`: `background: var(--success);`
  - `.todo-chip__task`: `max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;`

  The component is not rendered externally when `totalCount === 0` — that guard lives in `SessionBar.vue` (T-010).
- **Done when:** Component renders with all visual states. Matches playground prototype styling.
- **Depends on:** T-001

### T-006: Create TodoPopover component
- **Status:** [x]
- **Files:** `src/components/TodoPopover.vue`
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-002.6, R-002.7, R-002.8, R-002.9
- **Effort:** L
- **Details:** Create `src/components/TodoPopover.vue`. Reference `docs/playground/todo-tracker.html` for visual design. Follow `docs/patterns/vue-modal.vue` for Teleport + backdrop pattern.

  **Props:**
  ```typescript
  defineProps<{
    open: boolean
    items: TodoItem[]
    doneCount: number
    totalCount: number
    progressPercent: number
    anchorEl: HTMLElement | null
  }>()
  ```

  **Emits:** `@close`

  **Template structure:**
  - Wrap in `<Teleport to="body">` + `v-if="open"`
  - Backdrop: `<div class="todo-popover-backdrop" @click="$emit('close')" />` — transparent, `position: fixed; inset: 0; z-index: 999;`
  - Panel: `<div class="todo-popover" :style="popoverStyle" ref="panelRef">` with `z-index: 1000`
  - Header: title "Tasks", done/open summary text (`{{ doneCount }} done · {{ totalCount - doneCount }} open`), close button (`×`)
  - Body: `<div class="todo-popover__body">` with `max-height: 360px; overflow-y: auto;`
    - `v-for="item in items"` rendering each task item:
      - Container: `<div class="todo-popover__item" :class="itemClass(item)" :ref="el => setItemRef(item, el)">`
      - Checkbox indicator (CSS-only, circle/check based on status)
      - Content text: `<span class="todo-popover__item-text">{{ item.subject }}</span>`
      - If completed: add class `todo-popover__item--done` (strikethrough + muted text)
      - If in_progress: add class `todo-popover__item--current` (accent left border via `border-left: 3px solid var(--accent)`)
      - Blocker tag: if `item.blockedBy?.length`, show `<span class="todo-popover__blocker">blocked by {{ item.blockedBy.length }} task(s)</span>` in warning color
  - Footer: full-width progress bar + `{{ doneCount }}/{{ totalCount }} tasks` counter

  **Positioning logic (in `<script setup>`):**
  - Compute `popoverStyle` as `computed` returning `{ position: 'fixed', left, bottom }` using `anchorEl.getBoundingClientRect()`
  - Position above anchor: `bottom = window.innerHeight - anchorRect.top + 8`
  - Center horizontally: `left = anchorRect.left + anchorRect.width / 2 - panelWidth / 2`, clamped to `[8, window.innerWidth - panelWidth - 8]`
  - Panel width: `320px` (fixed via CSS)
  - Use `useEventListener('resize', recalculate)` from VueUse or manual `addEventListener`
  - Recalculate on `open` change via `watch`

  **Auto-scroll on open:**
  - `watch(() => props.open, (isOpen) => { if (isOpen) nextTick(() => scrollToCurrentTask()) })`
  - `scrollToCurrentTask()`: find the element with `todo-popover__item--current` class and call `el.scrollIntoView({ block: 'center', behavior: 'smooth' })`

  **CSS (scoped, BEM):**
  - Match playground prototype styling closely
  - `.todo-popover`: `position: fixed; width: 320px; background: var(--surface); border: 1px solid var(--stroke); border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.3);`
  - `.todo-popover__item--done .todo-popover__item-text`: `text-decoration: line-through; color: var(--text-muted);`
  - `.todo-popover__item--current`: `border-left: 3px solid var(--accent);`
  - `.todo-popover__blocker`: `font-size: 9px; padding: 1px 6px; border-radius: 3px; background: rgba(var(--warning-rgb), 0.15); color: var(--warning);`
- **Done when:** Popover opens/closes correctly, positions above anchor, auto-scrolls to current task, dismisses on backdrop click. All visual states render per prototype.
- **Depends on:** T-001

### T-007: Create TodoBadge component
- **Status:** [x]
- **Files:** `src/components/TodoBadge.vue`
- **Requirements:** R-003.1, R-003.2, R-003.3, R-003.4, R-003.5
- **Effort:** S
- **Details:** Create `src/components/TodoBadge.vue`. Reference `docs/playground/todo-tracker.html` for visual design.

  **Props:**
  ```typescript
  import type { ToolUseBlock } from '@/types/chat'
  defineProps<{
    block: ToolUseBlock
  }>()
  ```

  **Template:** Single `<div class="todo-badge">` with:
  - Checkbox icon (CSS `::before` or inline SVG/entity)
  - Summary text computed from `block.toolName` and `block.input`:
    - `TaskCreate`: `"TaskCreate — ${input.subject}"` (cast `block.input as TaskCreateInput`)
    - `TaskUpdate`: `"TaskUpdate — ${input.subject ?? ''} → ${input.status ?? ''}"` (cast `block.input as TaskUpdateInput`), showing subject if present and status if present
    - Other task tools (`TaskGet`, `TaskList`, `TaskStop`, `TaskOutput`): `"${block.toolName}"` (generic label)
    - Wrap in a computed or inline function `badgeSummary`

  **CSS (scoped, BEM):**
  - `.todo-badge`: `display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 6px; background: var(--surface-hover); font-size: 11px; color: var(--text-secondary); font-family: var(--font-chat);`
  - Not expandable — no `<details>`, no click handler, no cursor: pointer

  Graceful fallback: if `block.input` is malformed, render the tool name as a generic label.
- **Done when:** Badge renders correct summary for TaskCreate, TaskUpdate, and other task tool cases. Not clickable/expandable.
- **Depends on:** T-001

---

## Phase 4: Backend

### T-008: Replay TaskCreate/TaskUpdate data during JSONL metadata scan
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/jsonl_parser.rs`
- **Requirements:** R-006.1, R-006.2, R-006.4, R-006.5
- **Effort:** M
- **Details:** Extend `extract_metadata()` in `jsonl_parser.rs` to replay TaskCreate/TaskUpdate blocks during the existing line-by-line scan. Changes:

  1. Add a mutable HashMap before the scan loop to track tasks:
     ```rust
     use std::collections::HashMap;
     // task_id -> (subject, status)
     let mut todo_tasks: HashMap<String, (String, String)> = HashMap::new();
     ```

  2. Inside the `Some("assistant")` match arm, after the existing usage extraction, check `msg.content` for task tool_use blocks. The content is `Option<Value>` — when it's a JSON array, iterate its elements looking for objects where `type === "tool_use"`:
     ```rust
     if let Some(Value::Array(ref blocks)) = msg.content {
         for block in blocks {
             if block.get("type").and_then(|v| v.as_str()) != Some("tool_use") {
                 continue;
             }
             let tool_name = block.get("name").and_then(|v| v.as_str());
             let input = block.get("input");

             match tool_name {
                 Some("TaskCreate") => {
                     if let Some(input) = input {
                         let id = block.get("id")
                             .and_then(|v| v.as_str())
                             .unwrap_or("unknown")
                             .to_string();
                         let subject = input.get("subject")
                             .and_then(|v| v.as_str())
                             .unwrap_or("")
                             .to_string();
                         todo_tasks.insert(id, (subject, "pending".to_string()));
                     }
                 }
                 Some("TaskUpdate") => {
                     if let Some(input) = input {
                         if let Some(task_id) = input.get("taskId").and_then(|v| v.as_str()) {
                             if let Some(entry) = todo_tasks.get_mut(task_id) {
                                 if let Some(status) = input.get("status").and_then(|v| v.as_str()) {
                                     entry.1 = status.to_string();
                                 }
                                 if let Some(subject) = input.get("subject").and_then(|v| v.as_str()) {
                                     entry.0 = subject.to_string();
                                 }
                             }
                         }
                     }
                 }
                 _ => {}
             }
         }
     }
     ```

  3. After the scan loop, derive summary fields from the HashMap:
     ```rust
     let (todo_done_count, todo_total_count, todo_current_task) = if todo_tasks.is_empty() {
         (None, None, None)
     } else {
         let total = todo_tasks.len() as u32;
         let done = todo_tasks.values().filter(|(_, s)| s == "completed").count() as u32;
         let current = todo_tasks.values()
             .find(|(_, s)| s == "in_progress")
             .map(|(subj, _)| subj.clone());
         (Some(done), Some(total), current)
     };
     ```

  4. In the `Ok(SessionMeta { ... })` return, set:
     ```rust
     todo_done_count,
     todo_total_count,
     todo_current_task,
     ```
- **Done when:** `cargo test -p claudius-core` passes. A JSONL file with TaskCreate/TaskUpdate blocks populates the three fields in SessionMeta.
- **Depends on:** T-002

### T-009: Add read_todos Tauri command and IPC wrapper
- **Status:** [x]
- **Files:** `src-tauri/src/commands/browser.rs`, `src/ipc/browser.ts`
- **Requirements:** R-004.2
- **Effort:** M
- **Details:** Create a new Tauri command `read_todos` that reads task data fallback from `~/.claude/todos/`.

  **Rust command** (add to `src-tauri/src/commands/browser.rs`):
  ```rust
  #[instrument(name = "cmd::read_todos", fields(%session_id))]
  #[tauri::command]
  #[specta::specta]
  pub async fn read_todos(session_id: String) -> Result<Option<Vec<serde_json::Value>>, CommandError> {
  ```
  - Resolve `~/.claude/todos/` directory (use `dirs::home_dir()` + `.claude/todos/`)
  - Glob for files matching `{session_id}-agent-*.json`
  - If no files found, return `Ok(None)`
  - Read the first matching file, parse as JSON array of todo items
  - Return `Ok(Some(todos_array))`
  - Wrap IO errors into `CommandError`
  - Log at `info` level with session_id and file count

  **Register the command** in `src-tauri/src/main.rs` (or wherever commands are registered — check the existing `invoke_handler` setup).

  **IPC wrapper** (add to `src/ipc/browser.ts`):
  ```typescript
  export async function invokeReadTodos(sessionId: string): Promise<TodoOnDiskItem[] | null> {
    return typedInvoke<TodoOnDiskItem[] | null>('read_todos', { sessionId })
  }
  ```
  Add import for `TodoOnDiskItem` from `@/types/todo`. The caller (`useTodoTracker`) handles mapping `TodoOnDiskItem` → `TodoItem` (mapping `content` → `subject`, generating index-based ids).
- **Done when:** Command compiles, IPC wrapper exists. `cargo build -p claudius` succeeds.
- **Depends on:** T-001

---

## Phase 5: Integration

### T-010: Integrate TodoChip into SessionBar
- **Status:** [x]
- **Files:** `src/components/SessionBar.vue`
- **Requirements:** R-001.1, R-001.4, R-001.5, R-002.1, R-002.7
- **Effort:** M
- **Details:** Wire the TodoChip and TodoPopover into SessionBar.vue.

  1. Add new props to SessionBar (or use provide/inject from the parent view):
     ```typescript
     // Add to existing defineProps
     todoState?: { items: TodoItem[], sessionId: string | null }
     todoDoneCount?: number
     todoTotalCount?: number
     todoProgressPercent?: number
     todoCurrentTaskName?: string | null
     todoAllComplete?: boolean
     ```
     Alternatively, the parent view can pass the composable's return values. Choose the pattern that matches existing SessionBar prop style (currently it receives `messages`, `isExecuting`, `error`). Since SessionBar already derives data from messages, the cleanest approach is to add explicit props for todo data from the parent.

  2. Import `TodoChip` and `TodoPopover` components.

  3. Add local state:
     ```typescript
     const showPopover = ref(false)
     const chipRef = ref<HTMLElement | null>(null)
     ```

  4. In the template, after the model `<span>` and before the tokens `<span>`, insert:
     ```html
     <TodoChip
       v-if="todoTotalCount && todoTotalCount > 0"
       ref="chipRef"
       :done-count="todoDoneCount ?? 0"
       :total-count="todoTotalCount ?? 0"
       :progress-percent="todoProgressPercent ?? 0"
       :current-task-name="todoCurrentTaskName ?? null"
       :all-complete="todoAllComplete ?? false"
       @click="showPopover = !showPopover"
     />
     ```

  5. After the `</div>` closing `session-bar__content`, add the popover:
     ```html
     <TodoPopover
       :open="showPopover"
       :items="todoState?.items ?? []"
       :done-count="todoDoneCount ?? 0"
       :total-count="todoTotalCount ?? 0"
       :progress-percent="todoProgressPercent ?? 0"
       :anchor-el="chipRef?.$el ?? chipRef"
       @close="showPopover = false"
     />
     ```

  Note: The parent view (likely `ChatView.vue` or equivalent) needs to instantiate `useTodoTracker()` and pass its values down. That wiring depends on the app's view hierarchy — check which component owns `SessionBar` and pass props accordingly.
- **Done when:** TodoChip appears in SessionBar when todo data exists. Clicking it toggles the popover. Popover dismisses on click-away.
- **Depends on:** T-004, T-005, T-006

### T-011: Route task tool blocks to TodoBadge in chat
- **Status:** [x]
- **Files:** `src/components/ChatMessageAssistant.vue`
- **Requirements:** R-003.1, R-003.2, R-003.3, R-003.5
- **Effort:** S
- **Details:** Modify `ChatMessageAssistant.vue` to render `TodoBadge` instead of `DetailBlockToolUse` for all task tool blocks.

  1. Add imports at top of `<script setup>`:
     ```typescript
     import TodoBadge from '@/components/TodoBadge.vue'
     import { TASK_TOOL_NAMES } from '@/types/todo'
     ```

  2. In the template's `v-for` block, change the ToolUseBlock rendering from:
     ```html
     <DetailBlockToolUse
       v-else-if="block.type === 'tool-use'"
       :block="block"
     />
     ```
     To:
     ```html
     <TodoBadge
       v-else-if="block.type === 'tool-use' && TASK_TOOL_NAMES.has(block.toolName)"
       :block="block"
     />
     <DetailBlockToolUse
       v-else-if="block.type === 'tool-use'"
       :block="block"
     />
     ```
     Order matters: the TodoBadge condition must come first since it's more specific. The `TASK_TOOL_NAMES` set includes `TaskCreate`, `TaskUpdate`, `TaskGet`, `TaskList`, `TaskStop`, `TaskOutput`.
- **Done when:** Task tool_use blocks render as compact badges. All other tool_use blocks still render via DetailBlockToolUse.
- **Depends on:** T-007

### T-012: Wire useTodoTracker into the parent view
- **Status:** [x]
- **Files:** `src/App.vue`
- **Requirements:** R-005.4, R-005.5, R-004.1, R-004.3, R-004.4
- **Effort:** M
- **Details:** Instantiate `useTodoTracker` in `src/App.vue`, which is the parent view that owns the session lifecycle via `useTabMessages` and `useWorkspace`. Wire it to SessionBar props and session switching.

  1. `App.vue` renders `<SessionBar>` and `<ChatThread>` — this is where `useTodoTracker()` should be called.

  2. Call the composable:
     ```typescript
     const { todoState, itemsArray, doneCount, totalCount, currentTask, progressPercent, allComplete, blockers, restoreFromMessages, restoreFromFallback, reset } = useTodoTracker()
     ```

  3. Pass computed values to `<SessionBar>` as props (matching T-010's prop additions).

  4. On session switch (watch for active session changes):
     ```typescript
     watch(activeSessionId, async (newId) => {
       reset()
       if (newId && chatMessages.value.length > 0) {
         const found = restoreFromMessages(chatMessages.value, newId)
         if (!found) {
           await restoreFromFallback(newId)
         }
       }
     })
     ```

  5. When session messages are loaded (JSONL restore), call `restoreFromMessages()` after the messages are populated.

  `App.vue` already manages `useTabMessages()` and `useWorkspace()` — it is the correct host for `useTodoTracker()`. The session switch watcher should use `activeSessionId` (already computed in App.vue from `activeTab.value?.sessionId`).
- **Done when:** Todo state rehydrates on session switch. Chip shows for sessions with task tool data. Clears when switching to sessions without it.
- **Depends on:** T-004, T-010

### T-013: Add todo summary to session preview in sidebar
- **Status:** [x]
- **Files:** `src/composables/useSessionPreview.ts`, sidebar session list component
- **Requirements:** R-006.1, R-006.2, R-006.3, R-006.4
- **Effort:** M
- **Details:** Display todo progress in session list items using the `todo_done_count`, `todo_total_count`, and `todo_current_task` fields from `SessionMeta` (populated by T-008 via the Rust scanner).

  1. In the sidebar component that renders session list items, check `session.todo_total_count != null && session.todo_total_count > 0`.
  2. When true, render a compact summary below or inline with the session title:
     - Done/total counter: `{{ session.todo_done_count }}/{{ session.todo_total_count }}`
     - Mini progress bar (same styling as TodoChip's progress bar)
     - Current task name: `{{ session.todo_current_task }}` truncated with ellipsis
  3. When `session.todo_total_count` is null or 0, show nothing.
  4. Style to match the compact visual language of the SessionBar chip — small font, muted colors.

  Find the session list item component by searching for where `SessionMeta` properties like `last_prompt` are rendered in the sidebar.
- **Done when:** Sessions with task tool data show a compact todo summary in the sidebar list. Sessions without it show no extra content.
- **Depends on:** T-003, T-008

---

## Phase 6: Testing

### T-014: Unit tests for useTodoTracker composable
- **Status:** [x]
- **Files:** `src/composables/useTodoTracker.spec.ts`
- **Requirements:** R-005.1, R-005.2, R-005.3, R-005.5, R-005.6
- **Effort:** M
- **Details:** Create co-located tests for the composable. Test cases:
  - **TaskCreate handling:** `restoreFromMessages()` with a `ChatMessage[]` containing a `TaskCreate` `ToolUseBlock` appends item to `todoState.items` map correctly
  - **TaskUpdate handling:** After a `TaskCreate`, a `TaskUpdate` with matching `taskId` merges fields (e.g. status change to `'completed'`)
  - **Upsert model:** Calling `restoreFromMessages()` with multiple TaskCreate blocks appends all (not replaces); TaskUpdate merges into existing entries
  - **Derived computations:**
    - `doneCount` correctly counts `'completed'` items
    - `totalCount` equals `items.size`
    - `currentTask` returns the first `'in_progress'` item
    - `progressPercent` computes `Math.round((done/total)*100)`, returns 0 when no items
    - `allComplete` is true only when `doneCount === totalCount && totalCount > 0`
  - **Blocker tracking:** `TaskUpdate` with `addBlockedBy: ['task-123']` populates `blockedBy` array on the item; subsequent `addBlockedBy` appends and deduplicates
  - **Unknown taskId:** `TaskUpdate` referencing a non-existent `taskId` is skipped gracefully (no crash)
  - **Reset:** After `reset()`, all state is cleared, `totalCount === 0`
  - **Session scoping:** After `restoreFromMessages` with session "A", calling `reset()` clears state

  Mock `useProviderStore` for live event tests (or skip live event watching tests and focus on restore/derived logic).
- **Done when:** All tests pass via `bun test` or `vitest`.
- **Depends on:** T-004

### T-015: Unit tests for TodoChip component
- **Status:** [x]
- **Files:** `src/components/TodoChip.spec.ts`
- **Requirements:** R-001.2, R-001.3, R-001.4
- **Effort:** S
- **Details:** Test cases:
  - Renders counter text "2/6" when `doneCount=2, totalCount=6`
  - Renders progress bar fill at 33% width when `progressPercent=33`
  - Shows current task name truncated (verify text content matches prop)
  - Shows "All tasks complete" and success styling when `allComplete=true`
  - Emits `click` event when clicked
  - Component renders without errors when given valid props
- **Done when:** All tests pass.
- **Depends on:** T-005

### T-016: Unit tests for TodoPopover component
- **Status:** [x]
- **Files:** `src/components/TodoPopover.spec.ts`
- **Requirements:** R-002.3, R-002.4, R-002.5, R-002.6, R-002.9
- **Effort:** M
- **Details:** Test cases:
  - Does not render when `open=false`
  - Renders task list with correct item count when `open=true`
  - Completed items have strikethrough class (`todo-popover__item--done`)
  - In-progress item has accent border class (`todo-popover__item--current`)
  - Items with `blockedBy` array entries show blocker tag
  - Header shows correct done/open summary
  - Footer shows progress bar and counter
  - Emits `close` when backdrop is clicked
  - Body is scrollable (has `max-height` style or `overflow-y: auto`)

  Use `@vue/test-utils` `mount()` with `global.stubs: { Teleport: true }` to handle the Teleport.
- **Done when:** All tests pass.
- **Depends on:** T-006

### T-017: Unit tests for TodoBadge component
- **Status:** [x]
- **Files:** `src/components/TodoBadge.spec.ts`
- **Requirements:** R-003.2, R-003.4
- **Effort:** S
- **Details:** Test cases:
  - Renders "TaskCreate — Fix login bug" when `toolName === 'TaskCreate'` and `input.subject === 'Fix login bug'`
  - Renders "TaskUpdate — Fix login bug → completed" when `toolName === 'TaskUpdate'` and `input` has `subject` and `status`
  - Renders "TaskUpdate — → in_progress" when `toolName === 'TaskUpdate'` and `input` has only `status` (no subject)
  - Renders generic tool name label for other task tools (e.g. `toolName === 'TaskGet'`)
  - Renders generic fallback label when `block.input` is malformed
  - Is not expandable (no `<details>` element in rendered output)

  Create mock `ToolUseBlock` objects with appropriate `input` payloads.
- **Done when:** All tests pass.
- **Depends on:** T-007

### T-018: Unit tests for JSONL TaskCreate/TaskUpdate extraction
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/jsonl_parser.rs` (add tests to existing `#[cfg(test)]` module)
- **Requirements:** R-006.5
- **Effort:** M
- **Details:** Add tests to the existing test module in `jsonl_parser.rs`:
  - **TaskCreate extraction:** Create a JSONL string with an assistant message containing a `tool_use` content block where `name === "TaskCreate"` and `input` has `subject` and `description`. Call `extract_metadata()` and verify `todo_total_count` is 1, `todo_done_count` is 0, `todo_current_task` is `None` (status is pending).
  - **TaskCreate + TaskUpdate:** JSONL with a TaskCreate followed by a TaskUpdate setting `status: "in_progress"` — verify `todo_current_task` is populated with the subject.
  - **Multiple tasks:** JSONL with multiple TaskCreate and TaskUpdate blocks — verify counts reflect replayed state correctly.
  - **TaskUpdate to completed:** Verify `todo_done_count` increments when a task's status is updated to `"completed"`.
  - **No task tools:** JSONL with only text content — verify all three fields are `None`.
  - **Malformed input:** TaskCreate block with missing `subject` — verify graceful handling (task created with empty subject).
  - **TaskUpdate for unknown taskId:** TaskUpdate referencing a non-existent id — verify it's skipped gracefully.

  Follow existing test patterns in the file (inline JSONL strings, call `extract_metadata()` with temp file path).
- **Done when:** `cargo test -p claudius-core` passes with new tests.
- **Depends on:** T-008

---

## Phase 7: Verification

### T-019: Build and lint verification
- **Status:** [x]
- **Files:** (none — verification only)
- **Requirements:** All
- **Effort:** S
- **Details:** Run full verification:
  1. `cargo build -p claudius-core` — Rust core compiles
  2. `cargo build -p claudius` — Tauri app compiles (includes new command registration)
  3. `cargo test -p claudius-core` — all Rust tests pass
  4. `bun run build` (or `bunx vite build`) — frontend compiles
  5. `bun run lint` (or `bunx biome check`) — no lint errors
  6. `bun test` (or `bunx vitest run`) — all frontend tests pass

  Fix any compilation errors, type mismatches, or lint violations found.
- **Done when:** All six commands succeed with zero errors.
- **Depends on:** T-001 through T-018

---

## Summary

**Total:** 19/19 complete | **In Progress:** 0 | **Pending:** 0

### Requirements Coverage

| Requirement | Task(s) |
|-------------|---------|
| R-001.1 | T-005, T-010 |
| R-001.2 | T-005, T-015 |
| R-001.3 | T-005, T-015 |
| R-001.4 | T-010, T-015 |
| R-001.5 | T-004, T-010 |
| R-002.1 | T-006, T-010 |
| R-002.2 | T-006 |
| R-002.3 | T-006, T-016 |
| R-002.4 | T-006, T-016 |
| R-002.5 | T-006, T-016 |
| R-002.6 | T-006, T-016 |
| R-002.7 | T-006, T-010 |
| R-002.8 | T-004, T-006 |
| R-002.9 | T-006, T-016 |
| R-003.1 | T-011 |
| R-003.2 | T-007, T-017 |
| R-003.3 | T-007, T-017 |
| R-003.4 | T-007, T-017 |
| R-003.5 | T-007, T-011 |
| R-004.1 | T-004, T-012 |
| R-004.2 | T-009, T-004 |
| R-004.3 | T-012 |
| R-004.4 | T-012 |
| R-005.1 | T-001, T-004, T-014 |
| R-005.2 | T-004, T-014 |
| R-005.3 | T-004, T-014 |
| R-005.4 | T-012 |
| R-005.5 | T-004, T-012, T-014 |
| R-005.6 | T-004, T-014 |
| R-006.1 | T-002, T-003, T-008, T-013 |
| R-006.2 | T-008, T-013 |
| R-006.3 | T-013 |
| R-006.4 | T-008, T-013 |
| R-006.5 | T-002, T-008, T-018 |

---

## Review

**Status:** PASS WITH FINDINGS (all warnings resolved)
**Reviewed:** 2026-03-17
**Reviewer:** spec-reviewer agent
**Updated:** 2026-03-17 — all 4 warnings resolved in spec documents

### Findings

#### ~~WARNING-001: Event processing architecture mismatch — useChatMessages references~~ RESOLVED

All references to `useChatMessages` updated to `useTabMessages` across design.md, tasks.md, and requirements.md. The design and tasks now correctly reference the canonical event router used by `App.vue`.

#### ~~WARNING-002: T-004 references `event.id` but ToolUseStartedEvent has `tool_id`~~ RESOLVED

T-004's live event watching section updated from `event.id` to `event.tool_id`, matching the actual `ToolUseStartedEvent` field name in `ProviderEvent::ToolUseStarted { tool_id, ... }` (Rust) and `src/ipc/provider.ts` (TypeScript).

#### ~~WARNING-003: T-012 parent view is vague — it is App.vue~~ RESOLVED

T-012 now explicitly names `src/App.vue` as the target file and references `useTabMessages` and `useWorkspace` as the composables used for session lifecycle management.

#### ~~WARNING-004: Design references useChatMessages for event pattern but useTabMessages is the canonical implementation~~ RESOLVED

All references updated across all three spec documents to point to `useTabMessages` as the canonical pattern. Addressed together with WARNING-001.

#### NOTE-001: SessionBar.vue has no slot for inline content between model and tokens

T-010 says to insert `<TodoChip>` "after the model name segment, wrapped in a `v-if`". Looking at `SessionBar.vue`, the model and tokens are sibling `<span>` elements inside `.session-bar__content`. There's an `<slot name="extra">` at the end, but no slot between model and tokens. Adding the chip inline is straightforward (just add another `<span>` sibling), but the task should clarify that this is a template modification, not a slot injection.

**Impact:** None — the task already says "direct template modification, not via slot." Just confirming the approach is correct.

#### NOTE-002: JSONL parser metadata return struct construction

T-002 says to update `Ok(SessionMeta { ... })` in `jsonl_parser.rs::extract_metadata()` to initialize the three new fields as `None`. The actual construction at line 219-239 of `jsonl_parser.rs` uses named field syntax. The implementer needs to add `todo_done_count: None, todo_total_count: None, todo_current_task: None` to that struct literal. This is straightforward but worth confirming the task's guidance matches the actual code location (it does).

#### NOTE-003: T-009 read_todos command returns `Vec<serde_json::Value>` not a typed struct

T-009's Rust command signature returns `Option<Vec<serde_json::Value>>` rather than a typed `Vec<TodoOnDiskItem>`. This is fine pragmatically (the frontend does the mapping), but it means the Rust side doesn't validate the on-disk format. Since this is a read-only fallback for Claude Code's data (ADR-010), keeping it as raw `Value` is actually appropriate — no need to maintain a Rust struct that mirrors Claude Code's internal format.

### Previous Blocker Verification

**BLOCKER-001 (wrong tool names):** FIXED. The spec now correctly uses `TaskCreate`/`TaskUpdate` throughout, with proper `TaskCreateInput` and `TaskUpdateInput` shapes matching the actual tool payloads (subject/description, not content; addBlockedBy/addBlocks for structured blockers).

**BLOCKER-002 (wrong data model):** FIXED. The `TodoItem` model uses `subject` and `description` fields. The on-disk format mapping table correctly documents `content` -> `subject`. The upsert model (append via TaskCreate, merge via TaskUpdate) is correct. No snapshot replacement.

### Standards Compliance

- File placement: All new files follow deterministic rules (composables in `src/composables/`, components in `src/components/`, types in `src/types/`, IPC wrappers in `src/ipc/`). PASS.
- Component naming: `TodoChip`, `TodoPopover`, `TodoBadge` — no prefix (feature components, not base/layout). Correct per conventions. PASS.
- Composable naming: `useTodoTracker` — correct `use{Name}` prefix. PASS.
- Module boundaries: No core-imports-from-features violations. The Rust changes are in `core/browser/types.rs` (type additions) and `features/browser/jsonl_parser.rs` (implementation). PASS.
- IPC pattern: `invokeReadTodos` wrapper in `src/ipc/browser.ts` — never raw `invoke()`. PASS.
- Test co-location: All `.spec.ts` files adjacent to source. PASS.
- CSS naming: BEM with `todo-chip`, `todo-popover`, `todo-badge` blocks. PASS.
- ADR-010 (read-only): All data read from Claude's files, never written. PASS.

### Requirements Coverage

All 31 requirements (R-001.1 through R-006.5) are covered in the Requirements Coverage table with at least one task each. PASS.

### Task Dependencies

Dependency chains are correct. Phase ordering is logical: Types -> State -> Components -> Backend -> Integration -> Testing -> Verification. No circular dependencies. PASS.

### Effort Estimates

Reasonable. T-004 (composable, L) and T-006 (popover, L) are the largest. T-012 (parent view wiring, M) may be underestimated given the need to understand the `useTabMessages`/`useWorkspace` interaction in `App.vue`. Overall: reasonable with minor adjustment needed for T-012.

### Summary

The spec is well-structured and all previous blockers and warnings are fully resolved. The design correctly references `useTabMessages` as the canonical event router, `event.tool_id` as the correct field name, and `App.vue` as the definitive parent view. The 3 NOTEs are informational and require no changes.

### Recommendations

1. ~~Fix WARNING-002 (event.id -> event.tool_id) in T-004 before implementation.~~ DONE.
2. ~~Update T-004 and the design to reference `useTabMessages` instead of `useChatMessages`.~~ DONE.
3. ~~Update T-012 to explicitly name `src/App.vue` as the target file.~~ DONE.
4. Consider whether `useTodoTracker` should derive state from `ChatMessage[]` (output of tabMessages) rather than watching raw provider events — simpler, less duplication.
