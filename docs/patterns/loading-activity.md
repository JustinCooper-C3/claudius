# Loading Activity Pattern

How to register and manage startup loading activities in Claudius.

## Overview

Loading activities are named tasks that run during app startup. They appear in the loading screen ticker, giving the user visibility into what the app is doing. The system is event-driven: the backend orchestrator emits Tauri events, and the frontend loading screen passively consumes them.

Adding a new activity requires **zero changes** to the loading screen UI.

## Registering an Activity

Activities are registered in `src-tauri/src/lib.rs` during the `setup()` closure:

```rust
orchestrator
    .register("my-activity", "Doing something...");
```

- `id` — unique slug (kebab-case). Used internally to track state.
- `label` — human-readable text shown in the loading ticker. End with `...`.

## Activity Lifecycle

```
register -> start -> (update)* -> complete | fail
```

| Method | Purpose |
|--------|---------|
| `register(id, label)` | Add activity to registry as `Pending` |
| `start(id)` | Mark as `Running`, emit update event |
| `update(id, detail)` | Set detail text (e.g., "47 found"), emit update event |
| `complete(id)` | Mark as `Completed`, emit update event |
| `fail(id)` | Mark as `Failed`, log warning, emit update event |
| `finish()` | Emit `startup:complete` summary event |

Each state change emits `claudius:startup:activity-update` with the full `LoadingActivity` object.

## Type Reference

### `LoadingActivity`

| Field | Type | Description |
|-------|------|-------------|
| `id` | `String` | Unique slug identifier |
| `label` | `String` | Human-readable label |
| `status` | `ActivityStatus` | `pending`, `running`, `completed`, `failed` |
| `detail` | `Option<String>` | Optional progress detail |

### `StartupComplete`

| Field | Type | Description |
|-------|------|-------------|
| `total_activities` | `usize` | Total registered activities |
| `completed` | `usize` | Count of completed activities |
| `failed` | `usize` | Count of failed activities |

## Event Reference

| Event | Payload | When |
|-------|---------|------|
| `claudius:startup:activity-update` | `LoadingActivity` | Any activity changes status or detail |
| `claudius:startup:complete` | `StartupComplete` | All activities finished (call `finish()`) |

## Best Practices

1. **Keep labels short** and end with `...` (e.g., "Discovering projects...")
2. **Use `detail` for dynamic counts**, not the label itself
3. **Always call `complete()` or `fail()`** — never leave an activity hanging
4. **Register activities in order** of expected execution
5. **Synchronous activities** that complete before frontend mount should be registered as pre-completed (start + complete immediately)
6. **Failed activities don't block startup** — they log via tracing, and the loading screen still dismisses

## Frontend

No changes needed. `LoadingScreen.vue` and `useLoadingScreen.ts` automatically consume all registered activities via Tauri events. The composable queries initial state on mount (via `get_startup_status` command) to handle the race condition where events fire before the webview is ready.
