# Aftermath: Todo Tracker — Tasks File Refactor

**Date:** 2026-03-18
**Scope:** Replaced JSONL event replay with direct `tasks/` directory reads for todo tracker data

## What Changed

The todo tracker originally reconstructed task state by replaying `TaskCreate`/`TaskUpdate` tool_use events from JSONL session files. This was architecturally wrong — Claude Code persists the canonical task state as individual JSON files at `~/.claude-<config>/tasks/<session-id>/<task-id>.json`, with deleted tasks already removed from disk.

### Root cause discoveries

1. **Task ID mismatch:** `TaskCreate` tool_use blocks have ephemeral API IDs (`toolu_01ABC...`), but `TaskUpdate.taskId` references Claude's internal numeric IDs (`"1"`, `"2"`, ...). The mapping only exists in `toolUseResult.task.id` on `user` event tool_results, which our session loader flattened to plain text.

2. **`deleted` status:** Claude Code deletes tasks by updating status to `"deleted"` and removing the file from disk. Our JSONL replayer was counting deleted tasks in totals.

3. **`progress` events:** Task tool_use blocks appear in both `assistant` and `progress` event types. Our scanner only checked `assistant`.

4. **Wrong fallback path:** `read_todos` looked in `~/.claude/todos/` (old location). Real data is at `~/.claude-<config>/tasks/<session-id>/`.

### Changes made

**Rust (crates/claudius-core + src-tauri):**
- Added `TaskFile` struct to `core/browser/types.rs` — typed representation of on-disk task JSON
- Added `count_tasks(config_dir, session_id)` to `jsonl_parser.rs` — reads `tasks/` directory, counts files, derives summary counts for sidebar
- Replaced `read_todos` command with `read_tasks(session_id, config_dir)` — returns `Vec<TaskFile>` with full task data
- Removed: `apply_task_updates()`, `tool_use_result` field on `RawLine`, all JSONL task replay logic (~100 lines), `read_todos` command

**Frontend (src/):**
- Added `TaskFile` interface to `types/todo.ts`, replacing `TodoOnDiskItem`
- Added `invokeReadTasks(sessionId, configDir)` IPC wrapper, replacing `invokeReadTodos`
- Simplified `useTodoTracker.ts` from 393 → 200 lines:
  - Single `restoreFromFiles()` method replaces three broken paths (`restoreFromMessages`, `restoreFromMeta`, `restoreFromFallback`)
  - Removed: `extractTaskId()`, `handleTaskCreateResult()`, `createTaskWithId()`, `pendingCreates` map
  - Kept: live event watcher (for real-time streaming), derived computations
- Simplified `App.vue`: single watcher on `activeSessionId` + post-execution reconciliation, replacing fragile two-watcher cascade

**Tests:**
- Rust: 7 `count_tasks` tests (basic, in_progress, empty, non-json filtering, all-complete, realistic session)
- Frontend: 15 composable tests (restoreFromFiles, derived computations, deleted handling, reset, realistic quill session)

## Decisions Made

| Decision | Rationale |
|----------|-----------|
| Read `tasks/` files as primary source | Claude's source of truth — already resolved IDs, statuses, blockers. No replay needed. |
| Keep JSONL scanner calling `count_tasks()` | Sidebar needs counts during batch scanning. `count_tasks()` is a cheap readdir per session. |
| Keep live event watcher with ephemeral IDs | During streaming, task files may not be written yet. On execution complete, `restoreFromFiles()` reconciles to canonical state. |
| Remove `restoreFromMessages()` entirely | The ChatMessage transform loses tool_result data (user events flattened to text), making ID mapping impossible. Not worth fixing when files are available. |

## What We Learned

1. **Claude Code's `tasks/` directory is the source of truth** — not JSONL events, not `~/.claude/todos/`. The path pattern is `~/.claude-<config>/tasks/<session-id>/<id>.json`.

2. **JSONL event replay is inherently fragile** for task tracking because:
   - Two different ID spaces (tool_use.id vs numeric task ID)
   - ID mapping only exists in `toolUseResult` on `user` events
   - Events span multiple types (`assistant`, `progress`, `user`)
   - `deleted` status requires filtering

3. **Agent-executed integration tasks need verification** — 5 of 19 original implementation tasks reported SUCCESS without modifying any files. All were "modify existing file" tasks. New file creation was reliable.

## Open Items

- [ ] The live event watcher still uses ephemeral `tool_use.id` as temporary keys during streaming. This works because `restoreFromFiles()` reconciles on execution complete, but if the user looks at the popover mid-execution, task subjects will show but IDs won't match Claude's.
- [ ] `count_tasks()` in the sidebar scanner adds one `readdir` per session during batch scanning. If this becomes a performance issue with hundreds of sessions, consider caching or batching.
