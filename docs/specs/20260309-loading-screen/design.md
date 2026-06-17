# Design: Loading Screen

## Technical Overview

This feature adds a startup loading screen to Claudius with a reusable "loading activity" pattern. The backend defines a `StartupOrchestrator` that tracks named activities and emits Tauri events as they progress. The frontend renders a full-screen overlay that listens for these events and displays a ticker. The overlay gates the main app layout — nothing beneath it is visible or interactive until all activities complete.

The core design principle: **feature modules register activities, the orchestrator manages lifecycle, the frontend passively consumes events**. Adding a new loading activity requires zero changes to the loading screen component.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| `specs/20260307-terminal-ui-overhaul/` | Complete (14/14) | App layout, dark theme, CSS variables |
| `specs/20260308-project-session-browser/` | Complete (12/12) | Browser discovery is a startup activity |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Module boundaries, event naming, DI patterns |
| Reference Patterns | `docs/patterns/` | All relevant starter templates |
| Event Constants | `src-tauri/src/events/mod.rs` | Event naming convention |
| App Startup | `src-tauri/src/lib.rs` | Current setup() sequence to refactor |
| Vue Component Pattern | `docs/patterns/vue-component.vue` | Component structure |
| Composable Pattern | `docs/patterns/vue-composable.ts` | Composable conventions |

## Technical Approach

### Section 1: `startup` Domain in `claudius-core`

A lightweight domain with types only (no traits in core — the orchestrator is a concrete utility, not a DI-injected service). This is a pragmatic deviation: startup orchestration is infrastructure, not a swappable domain abstraction. There's no scenario where you'd inject a "mock startup orchestrator."

**Core types** (`core/startup/types.rs`):

```rust
/// Identifies a loading activity's current status.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ActivityStatus {
    Pending,
    Running,
    Completed,
    Failed,
}

/// A single startup activity with progress reporting.
/// Emitted via Tauri events for frontend consumption.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct LoadingActivity {
    /// Unique slug identifier (e.g., "discover-projects")
    pub id: String,
    /// Human-readable label (e.g., "Discovering projects...")
    pub label: String,
    /// Current status
    pub status: ActivityStatus,
    /// Optional progress detail (e.g., "47 found")
    pub detail: Option<String>,
}

/// Payload for the startup:complete event.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct StartupComplete {
    /// Total number of activities that were registered
    pub total_activities: usize,
    /// Number that completed successfully
    pub completed: usize,
    /// Number that failed (but didn't block startup)
    pub failed: usize,
}
```

**Error types** (`core/startup/error.rs`):

```rust
#[derive(Debug, Error)]
pub enum StartupError {
    #[error("activity '{id}' not found in registry")]
    ActivityNotFound { id: String },

    #[error("activity '{id}' already registered")]
    DuplicateActivity { id: String },
}
```

No `ClaudiusError` variant needed — startup errors are handled locally, never cross the command boundary.

### Section 2: `StartupOrchestrator` in `features/startup/`

A concrete struct (not trait-based) that lives in `features/startup/orchestrator.rs`. It owns the activity registry and emits events via a type-erased `StartupEmitter` trait (a local testability abstraction defined in the same file, not a DI contract in core — pragmatism clause).

```rust
pub trait StartupEmitter: Send + Sync {
    fn emit_activity(&self, activity: &LoadingActivity);
    fn emit_complete(&self, summary: &StartupComplete);
}

pub struct StartupOrchestrator {
    activities: std::sync::Mutex<Vec<LoadingActivity>>,
    emitter: Box<dyn StartupEmitter>,
}
```

Using `Box<dyn StartupEmitter>` keeps the `StartupOrchestrator` type concrete (no generic parameter), which is critical for Tauri managed state: `State<'_, Arc<StartupOrchestrator>>`. The `TauriEmitter` adapter implementing `StartupEmitter` for `AppHandle` lives in `src-tauri/src/commands/startup.rs`.

**Key methods:**

| Method | Purpose |
|--------|---------|
| `new(emitter: Box<dyn StartupEmitter>) -> Self` | Create orchestrator with emitter |
| `register(id, label) -> &mut Self` | Register a new activity (fluent API) |
| `start(&self, id)` | Mark activity as running, emit event |
| `update(&self, id, detail)` | Update detail text (e.g., count), emit event |
| `complete(&self, id)` | Mark activity as completed, emit event |
| `fail(&self, id, error)` | Mark activity as failed, log error, emit event |
| `finish(&self)` | Emit startup:complete event with summary |
| `is_all_done(&self) -> bool` | Check if all activities are completed or failed |

The orchestrator uses interior mutability (`std::sync::Mutex<Vec<LoadingActivity>>`) since all mutations happen on the async runtime thread during setup, and we need `&self` for the borrow checker to be happy when passing it into closures.

**Event emission:** Each method that changes state emits `claudius:startup:activity-update` with the full `LoadingActivity` payload. This is intentionally the full object (not a diff) — the frontend replaces its local copy on each event.

### Section 3: Refactored `lib.rs` Setup

The current `setup()` closure in `lib.rs` performs startup work inline. This refactoring wraps each step in an orchestrator activity:

```rust
// Before: inline work
let config = load_config(None).unwrap_or_default();
tracing_init::init_tracing(&config.logging);
// ... spawn background discovery ...

// After: orchestrated activities
let mut orchestrator = StartupOrchestrator::new(handle.clone());
orchestrator
    .register("load-config", "Loading configuration...")
    .register("init-logging", "Initializing logging...")
    .register("discover-projects", "Discovering projects...")
    .register("load-registry", "Loading project registry...");

orchestrator.start("load-config");
let config = load_config(None).unwrap_or_default();
orchestrator.complete("load-config");

orchestrator.start("init-logging");
tracing_init::init_tracing(&config.logging);
orchestrator.complete("init-logging");

// Browser discovery stays async — orchestrator is cloned/shared via Arc
let orch = orchestrator.clone(); // or Arc<StartupOrchestrator>
tauri::async_runtime::spawn(async move {
    orch.start("discover-projects");
    // ... existing discovery logic ...
    orch.update("discover-projects", &format!("{} found", count));
    orch.complete("discover-projects");

    orch.start("load-registry");
    // ... existing merge logic ...
    orch.complete("load-registry");

    orch.finish();
});
```

Note: config and tracing init are synchronous and happen before the async spawn. The orchestrator emits events for these immediately. The frontend may not catch the very first events if it hasn't mounted yet, so the orchestrator also exposes a `get_all()` method and a Tauri command `get_startup_status` for the frontend to poll the current state on mount.

### Section 4: Frontend Loading Screen

**`LoadingScreen.vue`** — a full-screen overlay component:

- Absolutely positioned over the entire viewport (z-index above everything)
- Dark background (`--color-bg-primary`), centered content
- Claudius wordmark in `--color-text-primary`, mono font
- Activity ticker below: current running activity label + detail
- Subtle pulsing dot (CSS animation) next to the ticker
- `v-if` gated by a `isLoading` flag from the composable

**`useLoadingScreen.ts`** composable:

```typescript
// Returns:
{
  isLoading: Ref<boolean>,      // true until startup complete
  currentActivity: Ref<LoadingActivity | null>,
  activities: Ref<LoadingActivity[]>,
}
```

The composable:
1. On creation, calls `get_startup_status` command to get current state (handles race where events were emitted before frontend mounted)
2. Listens to `claudius:startup:activity-update` events to update individual activities
3. Listens to `claudius:startup:complete` to set `isLoading = false`
4. `currentActivity` computed: the most recently started `running` activity (or the last one if all done)

**Integration in `App.vue`:**

```vue
<template>
  <LoadingScreen v-if="isLoading" />
  <div v-else class="app">
    <!-- existing layout -->
  </div>
</template>
```

The `v-if / v-else` ensures zero flash of content. The loading screen is the only thing rendered until startup completes.

### Section 5: Standards Document

A new `docs/patterns/loading-activity.md` that documents:

1. How to register a new activity (code example in `lib.rs`)
2. The `LoadingActivity` type and `ActivityStatus` enum
3. Event names and payloads
4. Best practices: keep labels short, use detail for counts, always call complete or fail
5. Frontend auto-consumes — no UI changes needed when adding activities

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `crates/claudius-core/src/core/startup/mod.rs` | Create | Barrel exports for startup types |
| `crates/claudius-core/src/core/startup/types.rs` | Create | `LoadingActivity`, `ActivityStatus`, `StartupComplete` types |
| `crates/claudius-core/src/core/startup/error.rs` | Create | `StartupError` enum |
| `crates/claudius-core/src/core/mod.rs` | Modify | Add `pub mod startup;` with barrel re-exports |
| `crates/claudius-core/src/features/startup/mod.rs` | Create | Barrel export for orchestrator |
| `crates/claudius-core/src/features/startup/orchestrator.rs` | Create | `StartupOrchestrator` concrete implementation |
| `crates/claudius-core/src/features/mod.rs` | Modify | Add `pub mod startup;` |
| `src-tauri/src/events/mod.rs` | Modify | Add `STARTUP_ACTIVITY_UPDATE` and `STARTUP_COMPLETE` constants |
| `src-tauri/src/commands/startup.rs` | Create | `get_startup_status` command |
| `src-tauri/src/commands/mod.rs` | Modify | Add startup command registration |
| `src-tauri/src/lib.rs` | Modify | Refactor setup() to use `StartupOrchestrator`, register activities |
| `src/components/LoadingScreen.vue` | Create | Full-screen loading overlay component |
| `src/composables/useLoadingScreen.ts` | Create | Loading screen composable (event listener, state) |
| `src/composables/index.ts` | Modify | Re-export `useLoadingScreen` |
| `src/ipc/startup.ts` | Create | IPC wrapper for `get_startup_status` |
| `src/ipc/index.ts` | Modify | Re-export startup IPC |
| `src/App.vue` | Modify | Add loading gate with `LoadingScreen` |
| `docs/patterns/loading-activity.md` | Create | Standards doc for adding loading activities |

## Data Model Changes

None. All types are transient (in-memory only during startup).

## API Changes

### New Tauri Command

| Command | Args | Returns | Description |
|---------|------|---------|-------------|
| `get_startup_status` | None | `Vec<LoadingActivity>` | Returns current state of all registered activities |

### New Tauri Events

| Event | Payload | Description |
|-------|---------|-------------|
| `claudius:startup:activity-update` | `LoadingActivity` | Emitted when any activity changes status or detail |
| `claudius:startup:complete` | `StartupComplete` | Emitted once when all activities finish |

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Orchestrator location | Concrete struct in `features/startup/`, types in `core/startup/` | Trait-based DI | Startup orchestration is infrastructure — there's no second implementation to swap. Pragmatism clause. |
| 2 | Event granularity | One event per activity state change (full object) | Diff-based events, single "all activities" event | Simple, idempotent — frontend replaces its copy. No ordering issues. |
| 3 | Race condition handling | Command `get_startup_status` for initial state + events for updates | Only events (miss early ones), only polling (wasteful) | Hybrid covers the gap between backend start and frontend mount. |
| 4 | Activity registration | Fluent builder in `lib.rs` setup | Config-driven, auto-discovery | Explicit registration is auditable and debuggable. `grep register lib.rs` shows all activities. |
| 5 | Failed activities | Log + continue, don't block startup | Show errors on splash, block until resolved | Loading screen is informational. Errors surface via tracing and the error banner post-load. |
| 6 | Orchestrator sharing | `Arc<StartupOrchestrator>` with interior `Mutex` + `Box<dyn StartupEmitter>` | Channels, generic type param, shared state via Tauri manage | Arc+Mutex is idiomatic. Box<dyn> avoids generic leakage into managed state. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Frontend mounts after all activities complete | Med | Med | `get_startup_status` command returns final state; composable checks on mount |
| Orchestrator event emission before Tauri webview is ready | Low | Low | Events are fire-and-forget; initial state query on mount covers this |
| Activity never calls complete/fail (leaked activity) | Med | Low | Add a timeout in the composable (e.g., 30s) that auto-dismisses the loading screen with a warning log |
| Synchronous activities (config, tracing) complete before frontend can see them | Low | High | Acceptable — frontend queries initial state and shows the first running async activity |

## Review

_Not yet reviewed. Run `/spec-review loading-screen` to analyze this document against the codebase._
