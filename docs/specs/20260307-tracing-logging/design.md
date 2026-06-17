# Phase 1.1b: Standardize Tracing & Logging -- Design

> **Spec:** `20260307-tracing-logging`
> **Status:** Draft
> **Created:** 2026-03-07

## Overview

Initialize a `tracing-subscriber` in the Tauri app entry point, extend `ClaudiusConfig` with a `[logging]` section, add `#[instrument]` spans to all commands and key core functions, and create a frontend logger that bridges logs to the Rust subscriber via Tauri events.

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Section 7 (logging levels, span conventions, frontend unified logging), Section 8 (config layers) |
| Reference Patterns | `docs/patterns/ipc-command.rs` | `#[instrument]` usage on commands |
| Config Schema | `crates/claudius-core/src/core/config/schema.rs` | Extend with `LoggingConfig` |
| App Entry | `src-tauri/src/lib.rs` | Subscriber init location |
| Events Module | `src-tauri/src/events/mod.rs` | Add `LOG_ENTRY` constant |

---

## Key Decisions

### D-001: Subscriber Lives in the Tauri App Crate, Not `claudius-core`

**Decision:** `tracing-subscriber` is a dependency of `src-tauri/Cargo.toml` only. Subscriber initialization happens in `lib.rs::run()` before the Tauri builder. `claudius-core` continues to depend on `tracing` (the facade) only.

**Why:** The subscriber is an application-level concern. `claudius-core` emits traces via the `tracing` facade -- it does not care who collects them. This keeps `claudius-core` clean and testable (tests can install their own subscriber or none). The Tauri app crate is the composition root and owns subscriber setup.

### D-002: EnvFilter with Config Fallback

**Decision:** Use `tracing_subscriber::EnvFilter` initialized from:
1. `RUST_LOG` env var (if set -- highest priority)
2. `[logging].level` from config (if loaded)
3. Compiled default: `"debug"` in dev (debug_assertions), `"info"` otherwise

**Why:** `RUST_LOG` is the standard Rust ecosystem convention. Developers expect it to work. The config provides a persistent default for projects. The compiled default ensures zero-config works.

### D-003: Format Selection via Enum, Not Feature Flag

**Decision:** The log format (`pretty` vs `json`) is determined at runtime from config, not compile-time. We use `tracing_subscriber::fmt::Layer` with dynamic format selection.

**Why:** Standards doc says "Format determined by configuration, not compile-time feature flags." A developer should be able to switch to JSON by editing `claudius.toml` without recompiling.

**Implementation note:** Since `tracing-subscriber`'s `fmt::Layer` is generic over the format, we cannot simply branch at runtime with a single layer. The idiomatic approach is to build the subscriber with `Registry` and conditionally add either a pretty layer or a JSON layer using `.with()` and `Option<Layer>` (the `None` variant is a no-op layer).

### D-004: Frontend Logger Emits Tauri Events

**Decision:** The frontend `logger.ts` creates a `LogEntry` payload and emits it as a `claudius:log:entry` Tauri event. The Rust side listens for this event and feeds it into the tracing subscriber via `tracing::info!` (or appropriate level).

**Why:** This produces a unified log stream. The alternative -- frontend logs only going to `console.log` -- means you have to check two places. By forwarding to the backend, `RUST_LOG` filtering applies to frontend logs too.

**LogEntry payload shape:**
```
{
  level: "debug" | "info" | "warn" | "error",
  module: "stores:useProviderStore",
  message: "prompt execution started",
  fields?: { executionId: "abc-123" }
}
```

### D-005: Subscriber Init Happens Before Tauri Builder

**Decision:** Call `init_tracing(&config)` at the top of `lib.rs::run()`, immediately after `load_config()` and before `tauri::Builder::default()`.

**Why:** We want trace output from the Tauri builder itself (plugin registration, state management). If we defer subscriber init until after `.setup()`, we miss early lifecycle traces. Config loading can fail, but we handle that by falling back to defaults -- tracing should always be available.

### D-006: Log Entry Event Listener Uses setup() Hook

**Decision:** The Rust-side listener for `claudius:log:entry` events is registered in the Tauri `.setup()` closure, where we have access to the `AppHandle`.

**Why:** Tauri event listeners require an `AppHandle` or `Window`. The `.setup()` hook is the earliest point where we have a fully initialized app handle. This is standard Tauri practice for backend event listeners.

---

## Runtime Flow

```
App startup:
  load_config() -> ClaudiusConfig { logging: LoggingConfig { level, format } }
       |
  init_tracing(&config.logging)
       |
       +-- RUST_LOG set? -> EnvFilter::from_default_env()
       +-- not set?     -> EnvFilter::new(config.logging.level)
       |
       +-- format == "json"?   -> Registry + json fmt layer
       +-- format == "pretty"? -> Registry + pretty fmt layer
       |
  tauri::Builder::default()
       .setup(|app| {
           // Register claudius:log:entry listener
           let handle = app.handle().clone();
           handle.listen("claudius:log:entry", move |event| {
               // Deserialize LogEntry, emit via tracing macros
           });
       })

Runtime (backend):
  #[instrument(name = "cmd::execute_prompt")]
  execute_prompt() {
      info!("prompt execution started");  // -> subscriber -> terminal
      provider.execute(...)               // ClaudeCodeProvider has its own spans
  }

Runtime (frontend):
  logger.info('stores:useProviderStore', 'execution started', { id })
       |
  emit('claudius:log:entry', { level, module, message, fields })
       |
  [Tauri event bus]
       |
  Rust listener -> tracing::info!(target: "frontend", ...)
       |
  subscriber -> terminal (unified with backend logs)
```

---

## File Inventory

### New Files

| File | Crate | Purpose | US Refs |
|------|-------|---------|---------|
| `src-tauri/src/tracing_init.rs` | claudius | Subscriber initialization function | US-001, US-002, US-003 |
| `src/utils/logger.ts` | frontend | Structured frontend logger | US-005 |

### Modified Files

| File | Crate | Changes | US Refs |
|------|-------|---------|---------|
| `src-tauri/Cargo.toml` | claudius | Add `tracing-subscriber` with `fmt`, `env-filter`, `json` features | US-001 |
| `crates/claudius-core/src/core/config/schema.rs` | claudius-core | Add `LoggingConfig` struct (derives include `specta::Type`), `logging` field on `ClaudiusConfig` | US-002 |
| `src-tauri/src/lib.rs` | claudius | Call `init_tracing()`, register log entry event listener in `.setup()` | US-001, US-005 |
| `src-tauri/src/events/mod.rs` | claudius | Add `LOG_ENTRY` event constant | US-005 |
| `src-tauri/src/commands/greet.rs` | claudius | Add `#[instrument]` | US-004 |
| `src-tauri/src/commands/db_test.rs` | claudius | Add `#[instrument]` | US-004 |
| `src-tauri/src/commands/provider.rs` | claudius | Add `#[instrument]` to all 5 commands | US-004 |
| `crates/claudius-core/src/features/provider/claude_code.rs` | claudius-core | Add `#[instrument]` to `start_execution`, `build_args` | US-004 |
| `crates/claudius-core/src/features/provider/stream.rs` | claudius-core | Add `#[instrument]` to `read_events` | US-004 |
| `crates/claudius-core/src/core/config/loader.rs` | claudius-core | Add `#[instrument]` to `load_config` | US-004 |

---

## Dependency Changes

### `src-tauri/Cargo.toml`

```toml
tracing-subscriber = { version = "0.3", features = ["fmt", "env-filter", "json"] }
```

No changes to `crates/claudius-core/Cargo.toml` -- it already has `tracing = "0.1"`.

---

## Error Handling

No new error types are introduced. The subscriber initialization is infallible (we fall back to defaults if config is malformed). The frontend log bridge uses fire-and-forget event emission -- if the backend listener fails to parse a log entry, it logs a warning and continues.

Specific fallback behaviors:
- `RUST_LOG` parse failure: `tracing-subscriber` prints a warning to stderr and uses a permissive default
- Invalid `[logging].level` string: `EnvFilter::try_new()` returns `Err`, we log a warning and fall back to `"debug"`
- Missing `[logging]` section: `#[serde(default)]` provides compiled defaults
- Frontend log event with missing fields: Rust listener logs what it can, skips what it can't

---

## Open Questions

None. All decisions align with the standards doc (Section 7, Section 8) and existing codebase patterns. The scope is narrow and well-defined.
