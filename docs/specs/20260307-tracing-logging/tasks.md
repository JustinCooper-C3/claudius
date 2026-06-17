# Phase 1.1b: Standardize Tracing & Logging -- Tasks

> **Spec:** `20260307-tracing-logging`
> **Status:** Complete
> **Created:** 2026-03-07

## Summary

| Total | Pending | In Progress | Complete | Skipped | Points |
|-------|---------|-------------|----------|---------|--------|
| 8     | 0       | 0           | 8        | 0       | 18     |

---

## Tasks

### T-001: Add LoggingConfig to config schema

- **Status:** `[x]`
- **Effort:** S (2)
- **Depends on:** --
- **Requirements:** US-002, US-003

**Details:**

Add a `LoggingConfig` struct and wire it into `ClaudiusConfig`. All fields use `#[serde(default)]` for backwards compatibility.

1. Create `LoggingConfig` struct with:
   - `level: String` -- default `"debug"` (matches standards doc: debug in dev, info in prod; we start with debug since this is dev infrastructure)
   - `format: String` -- default `"pretty"` (alternatives: `"json"`)
   - Derives: `Debug, Clone, Serialize, Deserialize, Type` (specta `Type` required because `ClaudiusConfig` derives it — any nested struct must too)
2. Add `#[serde(default)] pub logging: LoggingConfig` field to `ClaudiusConfig`
3. Update `ClaudiusConfig::default()` to include `LoggingConfig::default()`
4. Add tests:
   - Default config includes logging with sane defaults
   - Empty TOML still deserializes (no regression)
   - Partial `[logging]` section merges with defaults
   - Full `[logging]` section deserializes correctly

**Files:**
- `crates/claudius-core/src/core/config/schema.rs` (modify)

**Done when:**
- `LoggingConfig` struct exists with `level` and `format` fields
- Existing config tests still pass
- New tests cover logging config serialization/deserialization
- `cargo test -p claudius-core` passes

---

### T-002: Add tracing-subscriber dependency and init module

- **Status:** `[x]`
- **Effort:** M (3)
- **Depends on:** T-001
- **Requirements:** US-001, US-002, US-003

**Details:**

Add `tracing-subscriber` to the Tauri app crate and create the initialization module.

1. Add to `src-tauri/Cargo.toml`:
   ```toml
   tracing-subscriber = { version = "0.3", features = ["fmt", "env-filter", "json"] }
   ```

2. Create `src-tauri/src/tracing_init.rs` with:
   ```
   pub fn init_tracing(config: &LoggingConfig)
   ```
   - Check `RUST_LOG` env var: if set, use `EnvFilter::from_default_env()`
   - If not set, use `EnvFilter::try_new(&config.level)` with fallback: `.unwrap_or_else(|e| { warn!("invalid logging level '{}': {e}, falling back to debug", config.level); EnvFilter::new("debug") })`
   - Build subscriber using `tracing_subscriber::registry()` with:
     - Pretty format layer when `config.format == "pretty"` (or default)
     - JSON format layer when `config.format == "json"`
   - Use `tracing::subscriber::set_global_default()` (not `.init()` which panics on double-init)
   - Log a startup message: `info!(level = %effective_level, format = %config.format, "tracing initialized")`

3. Add `pub mod tracing_init;` to module tree (either in `lib.rs` directly or via a local module declaration)

**Files:**
- `src-tauri/Cargo.toml` (modify)
- `src-tauri/src/tracing_init.rs` (create)
- `src-tauri/src/lib.rs` (modify -- add module declaration)

**Done when:**
- `tracing-subscriber` compiles without errors
- `init_tracing()` function handles pretty and JSON formats
- `RUST_LOG` env var is respected when set
- Config-driven level works as fallback
- Startup log message is emitted

---

### T-003: Wire subscriber init into app entry point

- **Status:** `[x]`
- **Effort:** S (1)
- **Depends on:** T-002
- **Requirements:** US-001

**Details:**

Call `init_tracing()` in `lib.rs::run()` so traces actually go somewhere.

1. In `lib.rs::run()`, after `load_config(None)` and before `tauri::Builder::default()`:
   ```
   tracing_init::init_tracing(&config.logging);
   ```
2. Verify: run `cargo tauri dev` and confirm log output appears in the terminal
3. Verify: the existing `tracing::{info, warn}` calls in provider commands now produce visible output

**Files:**
- `src-tauri/src/lib.rs` (modify)

**Done when:**
- `cargo tauri dev` shows colorized log output in the terminal
- Existing `info!` and `warn!` calls in `commands/provider.rs` produce output
- Setting `RUST_LOG=warn` suppresses debug/info messages

---

### T-004: Add #[instrument] to Tauri commands

- **Status:** `[x]`
- **Effort:** S (2)
- **Depends on:** T-002
- **Requirements:** US-004

**Details:**

Add `#[instrument]` to all Tauri commands following the `cmd::<fn>` span naming convention from standards doc Section 7.

1. `commands/greet.rs` -- `greet`:
   - `#[instrument(name = "cmd::greet", fields(name = %name))]`

2. `commands/db_test.rs` -- `test_sqlite`:
   - `#[instrument(name = "cmd::test_sqlite")]`

3. `commands/provider.rs` -- all 5 commands:
   - `execute_prompt`: `#[instrument(name = "cmd::execute_prompt", skip(provider, registry, app_handle), fields(prompt_len = prompt.len()))]`
   - `resume_session`: `#[instrument(name = "cmd::resume_session", skip(provider, registry, app_handle), fields(%session_id, prompt_len = prompt.len()))]`
   - `continue_session`: `#[instrument(name = "cmd::continue_session", skip(provider, registry, app_handle), fields(prompt_len = prompt.len()))]`
   - `cancel_execution`: `#[instrument(name = "cmd::cancel_execution", skip(registry), fields(%execution_id))]`
   - `get_model_config`: `#[instrument(name = "cmd::get_model_config", skip(config))]`

4. Add `use tracing::instrument;` where not already imported.

**Files:**
- `src-tauri/src/commands/greet.rs` (modify)
- `src-tauri/src/commands/db_test.rs` (modify)
- `src-tauri/src/commands/provider.rs` (modify)

**Done when:**
- All 7 Tauri commands have `#[instrument]` with correct span names
- Trait objects and large params are `skip`ped
- Identifying fields are included in spans
- `cargo build -p claudius` compiles without warnings

---

### T-005: Add #[instrument] to claudius-core public functions

- **Status:** `[x]`
- **Effort:** S (2)
- **Depends on:** T-002
- **Requirements:** US-004

**Details:**

Add `#[instrument]` to key functions in `claudius-core`. These are the core functions that benefit from span context.

1. `features/provider/claude_code.rs`:
   - `start_execution`: `#[instrument(name = "provider::start_execution", skip(self), fields(%execution_id, prompt_len = args.prompt.len()))]`
     - Note: `execution_id` is created inside the function, so either record it after creation or use `Span::current().record()`; alternatively, the existing `info!` call already logs it -- just add `#[instrument]` with `skip(self)` and let the inner `info!` provide the detail.
   - `build_args`: skip -- this is a trivial pure function, no I/O
   - `execute` / `resume` / `continue_latest` (trait impls): `#[instrument(name = "provider::execute", skip(self, options), fields(prompt_len = prompt.len()))]` and similar for resume/continue. Skip `self` since the provider is stateless config.
     - **Note:** `#[instrument]` + `#[async_trait]` ordering: place `#[instrument]` directly above `async fn` inside the `impl` block (below the `#[async_trait]` on the impl). This is the correct ordering — `#[async_trait]` transforms the impl, `#[instrument]` wraps individual methods.
   - `cancel`: `#[instrument(name = "provider::cancel", skip(self), fields(%execution_id))]`

2. `features/provider/stream.rs`:
   - `read_events`: `#[instrument(name = "provider::read_events", skip(stdout, tx))]`

3. `core/config/loader.rs`:
   - `load_config`: `#[instrument(name = "config::load", fields(project_dir = ?project_dir))]`

4. Add `use tracing::instrument;` where not already imported.

**Files:**
- `crates/claudius-core/src/features/provider/claude_code.rs` (modify)
- `crates/claudius-core/src/features/provider/stream.rs` (modify)
- `crates/claudius-core/src/core/config/loader.rs` (modify)

**Done when:**
- Key public functions have `#[instrument]` with correct domain span names
- `skip` is used on `self`, trait objects, channel senders, and `ChildStdout`
- `cargo test -p claudius-core` passes (212+ tests, no regressions)
- `cargo clippy -p claudius-core` clean

---

### T-006: Create frontend structured logger

- **Status:** `[x]`
- **Effort:** M (3)
- **Depends on:** --
- **Requirements:** US-005

**Details:**

Create a frontend logger utility that emits structured log entries via Tauri events and optionally to the browser console.

1. Create `src/utils/logger.ts`:
   - Define `LogEntry` interface: `{ level: 'debug' | 'info' | 'warn' | 'error', module: string, message: string, fields?: Record<string, unknown> }`
   - Export a `createLogger(module: string)` factory function that returns an object with `debug`, `info`, `warn`, `error` methods
   - Each method:
     - Builds a `LogEntry` payload
     - Calls `emit('claudius:log:entry', payload)` from `@tauri-apps/api/event`
     - In dev mode (`import.meta.env.DEV`), also calls the corresponding `console.*` method with a formatted prefix: `[module] message`
   - Module name convention: `<directory>:<fileName>` (e.g., `'stores:useProviderStore'`)

2. Example usage:
   ```typescript
   const log = createLogger('stores:useProviderStore')
   log.info('execution started', { executionId: id })
   ```

3. Export from `src/utils/logger.ts` (no barrel re-export needed since utils are imported directly).

**Files:**
- `src/utils/logger.ts` (create)

**Done when:**
- `createLogger()` factory produces a logger with `debug`, `info`, `warn`, `error` methods
- Each method emits a `claudius:log:entry` Tauri event
- Dev mode also prints to browser console
- `LogEntry` interface is well-typed
- No TypeScript errors

---

### T-007: Wire Rust-side frontend log listener

- **Status:** `[x]`
- **Effort:** M (3)
- **Depends on:** T-003, T-006
- **Requirements:** US-005

**Details:**

Register a Tauri event listener on the Rust side that receives `claudius:log:entry` events from the frontend and feeds them into the tracing subscriber.

1. Add `LOG_ENTRY` constant to `src-tauri/src/events/mod.rs`:
   ```rust
   pub const LOG_ENTRY: &str = "claudius:log:entry";
   ```

2. Define a `FrontendLogEntry` struct in `src-tauri/src/tracing_init.rs` (or a dedicated file):
   ```rust
   #[derive(Debug, Deserialize)]
   struct FrontendLogEntry {
       level: String,
       module: String,
       message: String,
       fields: Option<serde_json::Value>,
   }
   ```

3. In `lib.rs`, inside the `.setup()` closure, register the listener. Note: Tauri v2's `.setup()` provides `&mut App`, but `listen()` is on `AppHandle`, so clone the handle first:
   ```rust
   let handle = app.handle().clone();
   handle.listen(events::LOG_ENTRY, move |event| {
       if let Ok(entry) = serde_json::from_str::<FrontendLogEntry>(event.payload()) {
           match entry.level.as_str() {
               "error" => tracing::error!(target: "frontend", module = %entry.module, fields = ?entry.fields, "{}", entry.message),
               "warn"  => tracing::warn!(target: "frontend", module = %entry.module, fields = ?entry.fields, "{}", entry.message),
               "info"  => tracing::info!(target: "frontend", module = %entry.module, fields = ?entry.fields, "{}", entry.message),
               _       => tracing::debug!(target: "frontend", module = %entry.module, fields = ?entry.fields, "{}", entry.message),
           }
       }
   });
   ```

4. Verify: use the logger from `App.vue` or any component, confirm the log appears in the terminal.

**Files:**
- `src-tauri/src/events/mod.rs` (modify)
- `src-tauri/src/lib.rs` (modify -- add listener in `.setup()`)
- `src-tauri/src/tracing_init.rs` (modify -- add `FrontendLogEntry` struct)

**Done when:**
- `LOG_ENTRY` event constant exists
- Frontend log events are received and logged through the tracing subscriber
- Frontend logs appear in terminal output with `target: "frontend"` distinguishing them
- Invalid/malformed events are handled gracefully (logged and skipped)

---

### T-008: Smoke test and verify end-to-end

- **Status:** `[x]`
- **Effort:** S (2)
- **Depends on:** T-003, T-004, T-005, T-007
- **Requirements:** US-001, US-002, US-003, US-004, US-005

**Details:**

Manual verification that the full tracing pipeline works end-to-end. No automated integration tests (the subscriber requires the Tauri runtime which can't run in `cargo test`).

1. **Dev pretty output:** Run `cargo tauri dev`, verify colorized log output appears:
   - Startup message: "tracing initialized"
   - Command span entries when clicking Greet/SQLite buttons
   - Provider logs when executing a prompt (if Claude CLI is available)

2. **RUST_LOG override:** Run with `RUST_LOG=warn cargo tauri dev`, verify only warn/error logs appear.

3. **Module filtering:** Run with `RUST_LOG=claudius=debug,claudius_core::features::provider=trace cargo tauri dev`, verify trace-level provider logs appear while other modules stay at debug.

4. **JSON format:** Set `[logging] format = "json"` in `claudius.toml`, verify JSON output per line.

5. **Frontend bridge:** Add a temporary `log.info('test message')` call in `App.vue`, verify it appears in terminal output with `frontend` target.

6. **Config fallback:** Remove `[logging]` section, verify defaults work. Set invalid level value, verify graceful fallback.

7. Verify `cargo test -p claudius-core` still passes with no regressions (212+ tests).
8. Verify `cargo clippy -p claudius -p claudius-core` is clean.

**Files:**
- No file changes (verification only)
- Optionally: update `claudius.toml` at project root for testing, then revert

**Done when:**
- All 6 verification scenarios pass
- Tests pass, clippy clean
- Tracing is fully operational for development use
