# Tasks: Loading Screen

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Create startup domain types and error enum in core
- **Status:** [x]
- **SP:** 2
- **Covers:** R-002.1, R-002.8
- **Files:** `crates/claudius-core/src/core/startup/mod.rs`, `crates/claudius-core/src/core/startup/types.rs`, `crates/claudius-core/src/core/startup/error.rs`, `crates/claudius-core/src/core/mod.rs`
- **Details:**
  - Create `core/startup/` directory with `mod.rs`, `types.rs`, `error.rs`
  - Types: `LoadingActivity` (id, label, status, detail), `ActivityStatus` enum (Pending, Running, Completed, Failed), `StartupComplete` (total_activities, completed, failed)
  - All types derive: `Debug, Clone, Serialize, Deserialize, Type`
  - `ActivityStatus` also derives `PartialEq, Eq` with `#[serde(rename_all = "snake_case")]`
  - `StartupError` enum: `ActivityNotFound { id }`, `DuplicateActivity { id }` (thiserror)
  - `pub type Result<T> = std::result::Result<T, StartupError>;`
  - Add `pub mod startup;` to `core/mod.rs` with barrel re-exports
  - Do NOT add to `ClaudiusError` — startup errors are handled locally
- **Done when:**
  - `cargo check -p claudius-core` succeeds
  - All types are serializable/deserializable
  - StartupError has proper Display/Error impls via thiserror

### T-002: Add startup event constants
- **Status:** [x]
- **SP:** 1
- **Covers:** R-002.3, R-002.4, R-002.7
- **Files:** `src-tauri/src/events/mod.rs`
- **Details:**
  - Add `pub const STARTUP_ACTIVITY_UPDATE: &str = "claudius:startup:activity-update";`
  - Add `pub const STARTUP_COMPLETE: &str = "claudius:startup:complete";`
  - Follow existing doc comment style for each constant
- **Done when:**
  - Constants defined with doc comments
  - `cargo check -p claudius` succeeds
- **Depends on:** None

---

## Backend Implementation

### T-003: Implement StartupOrchestrator
- **Status:** [x]
- **SP:** 5
- **Covers:** R-002.2, R-002.3, R-002.5, R-002.7, R-002.8, R-002.9
- **Files:** `crates/claudius-core/src/features/startup/mod.rs`, `crates/claudius-core/src/features/startup/orchestrator.rs`, `crates/claudius-core/src/features/mod.rs`
- **Details:**
  - Create `features/startup/` directory with `mod.rs` and `orchestrator.rs`
  - `StartupOrchestrator` struct: `activities: std::sync::Mutex<Vec<LoadingActivity>>`, takes `Box<dyn StartupEmitter>` (not generic — keeps the type concrete for Tauri managed state)
  - Define a minimal `StartupEmitter` trait in the same file (local testability abstraction, not a DI contract — pragmatism clause):
    ```rust
    pub trait StartupEmitter: Send + Sync {
      fn emit_activity(&self, activity: &LoadingActivity);
      fn emit_complete(&self, summary: &StartupComplete);
    }
    ```
  - Using `Box<dyn StartupEmitter>` avoids generic type parameters leaking into `State<'_, Arc<StartupOrchestrator>>` in commands
  - This avoids a hard dependency on `tauri::AppHandle` in `claudius-core`
  - Methods: `new()`, `register(id, label) -> &Self`, `start(id)`, `update(id, detail)`, `complete(id)`, `fail(id)`, `finish()`, `get_all() -> Vec<LoadingActivity>`, `is_all_done() -> bool`
  - `register` returns `&Self` for fluent API chaining (uses interior mutability)
  - `start`/`update`/`complete`/`fail` emit `activity-update` event after each state change
  - `finish` emits `startup:complete` with summary counts
  - `fail` logs the error via `tracing::warn!` but does not block
  - Add `pub mod startup;` to `features/mod.rs` with barrel re-exports
  - Write unit tests: register, start/complete lifecycle, duplicate registration, activity not found, fail doesn't block, is_all_done logic
- **Done when:**
  - `cargo test -p claudius-core` passes all orchestrator tests
  - Fluent API works for registration
  - All status transitions emit events via the emitter trait

### T-004: Create get_startup_status command
- **Status:** [x]
- **SP:** 2
- **Covers:** R-002.2
- **Files:** `src-tauri/src/commands/startup.rs`, `src-tauri/src/commands/mod.rs`
- **Details:**
  - New command file `commands/startup.rs`
  - `get_startup_status` command: retrieves `Arc<StartupOrchestrator>` from managed state, calls `get_all()`
  - Returns `Vec<LoadingActivity>`
  - Annotated with `#[tauri::command]` and `#[specta::specta]`
  - Register in `commands/mod.rs` and add to `invoke_handler` in `lib.rs`
  - Implement `StartupEmitter` for a `TauriEmitter` wrapper around `AppHandle` in `src-tauri/src/` (likely in `commands/startup.rs` or a small adapter file)
- **Done when:**
  - Command registered and callable
  - Returns current activity state
  - `cargo check -p claudius` succeeds

### T-005: Refactor lib.rs setup to use StartupOrchestrator
- **Status:** [x]
- **SP:** 5
- **Covers:** R-003.1, R-003.2, R-003.3, R-003.4, R-003.5
- **Files:** `src-tauri/src/lib.rs`
- **Details:**
  - Create `StartupOrchestrator` in `setup()` closure with `TauriEmitter`
  - Register activities: `load-config`, `init-logging`, `discover-projects`, `load-registry`
  - Config and tracing are synchronous and complete before setup — register as pre-completed (Option B from design)
  - In the async spawn block, wrap browser discovery with orchestrator calls
  - Call `orchestrator.finish()` at the end of the async block
  - Add orchestrator to `.manage()` via `app.manage()` for the startup command to access
  - Handle errors: if discovery fails, call `fail()` instead of returning early — then still call `finish()`
- **Done when:**
  - App starts with orchestrator emitting events
  - `get_startup_status` returns activity states
  - Background discovery reports progress
  - Failed activities don't prevent startup completion
  - `cargo check -p claudius` succeeds

---

## Frontend Implementation

### T-006: Create startup IPC wrapper
- **Status:** [x]
- **SP:** 1
- **Covers:** R-002.3, R-002.4
- **Files:** `src/ipc/startup.ts`, `src/ipc/index.ts`
- **Details:**
  - Create `src/ipc/startup.ts` with typed wrapper for `get_startup_status` command
  - Define `LoadingActivity` and `StartupComplete` TypeScript types (mirror Rust types)
  - `invokeGetStartupStatus(): Promise<LoadingActivity[]>`
  - Event listeners: `onStartupActivityUpdate()`, `onStartupComplete()`
  - Re-export from `src/ipc/index.ts`
- **Done when:**
  - Typed wrapper compiles
  - Returns `LoadingActivity[]` from backend

### T-007: Create useLoadingScreen composable
- **Status:** [x]
- **SP:** 3
- **Covers:** R-001.3, R-001.4, R-001.5, R-001.7, R-001.8, R-002.3, R-002.7, R-002.9
- **Files:** `src/composables/useLoadingScreen.ts`, `src/composables/index.ts`
- **Details:**
  - Create `useLoadingScreen` composable
  - State: `activities: Ref<LoadingActivity[]>`, `isLoading: Ref<boolean>`
  - Computed: `currentActivity` — the most recently started `running` activity, or null
  - On mount: query initial state, listen for events, safety timeout (30s)
  - Cleanup: unlisten on unmount
  - Re-export from `src/composables/index.ts`
- **Done when:**
  - Composable reacts to events
  - Initial state query handles race condition
  - Timeout safety net works
  - Cleanup on unmount

### T-008: Create LoadingScreen.vue component
- **Status:** [x]
- **SP:** 3
- **Covers:** R-001.1, R-001.2, R-001.3, R-001.4, R-001.5, R-001.6, R-001.9, R-004.1, R-004.2, R-004.3, R-004.4, R-004.5, R-004.6
- **Files:** `src/components/LoadingScreen.vue`
- **Details:**
  - Full-screen overlay: `position: fixed; inset: 0; z-index: 9999`
  - Background: `var(--color-bg-primary)`, centered content
  - Claudius wordmark, activity ticker with crossfade, pulsing dot
  - Takes `currentActivity` prop from App.vue
  - BEM class naming
- **Done when:**
  - Component renders full-screen overlay
  - Ticker updates from prop
  - Pulsing dot animates
  - Fade-out on dismiss

### T-009: Integrate LoadingScreen into App.vue
- **Status:** [x]
- **SP:** 2
- **Covers:** R-001.7, R-001.8, R-003.6
- **Files:** `src/App.vue`
- **Details:**
  - Import `LoadingScreen` and `useLoadingScreen`
  - `v-if` for loading screen (Transition wrapper for fade-out)
  - `v-show` for app layout (DOM exists for stores, hidden visually)
  - Keep existing `browserStore.loadProjects()` in `onMounted`
- **Done when:**
  - Loading screen shows on app launch
  - App layout hidden during loading
  - Smooth fade-out transition on dismiss
  - No flash of content before loading screen
  - Browser store still gets project data

---

## Standards & Documentation

### T-010: Create loading activity standards document
- **Status:** [x]
- **SP:** 2
- **Covers:** R-002.6
- **Files:** `docs/patterns/loading-activity.md`
- **Details:**
  - Created standards doc with overview, registration, lifecycle, type reference, event reference, best practices
  - Updated `CLAUDE.md` Documentation Reference table
  - Added `startup` to commit scopes in `CLAUDE.md` and `docs/standards.md`
- **Done when:**
  - Standards doc exists and is comprehensive
  - CLAUDE.md reference table and commit scopes updated
  - `docs/standards.md` commit scopes updated
  - A developer can add a new activity by reading only this doc

---

## Testing

### T-011: Unit tests for StartupOrchestrator
- **Status:** [x]
- **SP:** 3
- **Covers:** R-002.2, R-002.8, R-002.9
- **Files:** `crates/claudius-core/src/features/startup/orchestrator.rs`
- **Details:**
  - Tests co-located in `#[cfg(test)] mod tests` in orchestrator.rs
  - `MockEmitter` test double captures emitted events
  - 12 test cases covering: register, duplicate, start, update, complete, fail, unknown activity, is_all_done (3 variants), finish summary, fluent registration
- **Done when:**
  - All tests pass via `cargo test -p claudius-core`
  - MockEmitter captures all emitted events for assertions
  - Coverage of happy path, error paths, and edge cases

---

## Summary

**Total:** 11/11 complete | **In Progress:** 0 | **Skipped:** 0

**Estimated Total SP:** 29

| Phase | Tasks | SP |
|-------|-------|----|
| Setup | T-001, T-002 | 3 |
| Backend | T-003, T-004, T-005 | 12 |
| Frontend | T-006, T-007, T-008, T-009 | 9 |
| Standards | T-010 | 2 |
| Testing | T-011 | 3 |
