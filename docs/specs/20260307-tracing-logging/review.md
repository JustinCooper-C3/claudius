# Spec Review: Phase 1.1b Standardize Tracing & Logging

> **Reviewer:** Spec reviewer (automated)
> **Date:** 2026-03-07
> **Spec:** `specs/20260307-tracing-logging/`
> **Files reviewed:** requirements.md, design.md, tasks.md

---

## Verdict: PASS WITH FINDINGS

The spec is well-structured, well-scoped, and aligns cleanly with the standards doc and existing codebase. The assumptions about current code are accurate, the file inventory is correct, and the dependency chain between tasks is sensible. There are two blockers that must be fixed before implementation, plus several warnings and suggestions that would improve the spec.

---

## Findings

### F-001: LoggingConfig must derive specta::Type (BLOCKER)

**Affected:** T-001 (tasks.md), design.md File Inventory

`ClaudiusConfig` derives `specta::Type` (line 24 of `schema.rs`). Any struct nested inside it must also derive `Type`, otherwise the crate won't compile. The spec defines `LoggingConfig` with `#[serde(default)]` and serde derives but never mentions `specta::Type`.

**Fix:** Add `specta::Type` to `LoggingConfig`'s derive list:
```rust
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct LoggingConfig { ... }
```

This is a compile-time error, not a runtime issue, so it will be caught immediately -- but it should be in the spec to avoid confusion during implementation.

---

### F-002: Tauri v2 backend listen API is `app.listen()` on `AppHandle`, not `App` (BLOCKER)

**Affected:** T-007 (tasks.md), design.md D-006

The spec's T-007 code example shows:
```rust
app.listen(events::LOG_ENTRY, move |event| { ... });
```

In Tauri v2, `app.listen()` is available on `AppHandle`, but inside `.setup()` you receive `&mut App`. The correct pattern is:
```rust
let handle = app.handle().clone();
handle.listen(events::LOG_ENTRY, move |event| { ... });
```

The design doc's D-006 actually includes `let handle = app.handle().clone();` at line 269, but then the code block immediately below on line 270 still uses `app.listen()` directly. The tasks doc (T-007 step 3) repeats the same `app.listen()` pattern without the handle clone.

Additionally, `event.payload()` returns `&str` in Tauri v2 (not a typed payload), so `serde_json::from_str::<FrontendLogEntry>(event.payload())` is the correct deserialization approach. That part is fine.

**Fix:** Update T-007's code example to use `app.handle().clone()` then `handle.listen(...)`. The design doc already half-shows this but is inconsistent.

---

### F-003: `start_execution` is a private method, not a "public function" (WARNING)

**Affected:** T-005 (tasks.md), AC-004.2 (requirements.md)

The requirements say: "ClaudeCodeProvider public methods have #[instrument]." The tasks doc (T-005) lists `start_execution` for instrumentation. However, `start_execution` is a private `fn` on the impl block (line 120 of `claude_code.rs`), not a public method.

Standards doc Section 7 says `#[instrument]` is "required on core public functions" and "recommended on feature implementations." Since `start_execution` is the core workhorse (spawns process, creates channel, launches task), instrumenting it is absolutely the right call -- but the requirements should say "key methods" not "public methods" to be accurate.

Also, T-005 says to instrument the `Provider` trait impl methods (`execute`, `resume`, `continue_latest`, `cancel`). These are async trait methods via `#[async_trait]`. Adding `#[instrument]` alongside `#[async_trait]` works, but the attribute ordering matters: `#[instrument]` must come before `#[async_trait]` expands the function. In practice, placing `#[instrument]` directly above the `async fn` inside the `impl` block (below the `#[async_trait]` on the impl) works correctly. The spec should mention this subtlety.

**Fix:** (1) Acknowledge `start_execution` is private but still worth instrumenting. (2) Add a note about `#[instrument]` + `#[async_trait]` ordering in T-005.

---

### F-004: `continue_session` command is missing `session_id` field in T-004 (WARNING)

**Affected:** T-004 (tasks.md)

T-004 specifies `continue_session` instrument fields as:
```
fields(prompt_len = prompt.len())
```

But looking at the actual `continue_session` command (line 132 of `provider.rs`), it takes `prompt` and `options` -- no `session_id`. That's correct for a `--continue` command. However, the spec lists `continue_session` without a `session_id` field while `resume_session` has `%session_id`. This is fine and accurate -- just confirming no issue here.

Actually, on re-reading: `resume_session`'s instrument is listed as:
```
fields(%session_id, prompt_len = prompt.len())
```

The `%session_id` syntax requires `session_id` to implement `Display`. The `session_id` parameter is a `String`, which implements `Display`, so this is fine.

**No fix needed** -- this finding is a false alarm on closer inspection.

---

### F-005: Missing `serde_json` dependency consideration for `FrontendLogEntry` (WARNING)

**Affected:** T-007 (tasks.md)

T-007 defines `FrontendLogEntry` with `fields: Option<serde_json::Value>` and uses `serde_json::from_str()` to parse event payloads. The `src-tauri/Cargo.toml` already has `serde_json = "1"` as a dependency (line 18), so this is fine. However, the spec's "Dependency Changes" section (design.md line 152-158) only mentions `tracing-subscriber` and says "No changes to crates/claudius-core/Cargo.toml." This is accurate but could be more explicit about `serde_json` already being present.

**No fix required** -- just flagging that the implementer should verify `serde_json` is available (it is).

---

### F-006: `set_global_default` vs `try_init` for test compatibility (WARNING)

**Affected:** T-002 (tasks.md), NFR-003 (requirements.md)

T-002 says to use `tracing::subscriber::set_global_default()` instead of `.init()` because `.init()` panics on double-init. This is the right call for the app entry point.

However, NFR-003 says "tests should use tracing-subscriber's try_init() or a test-specific subscriber if needed." The current codebase (212 tests in `claudius-core`) doesn't initialize any subscriber -- trace calls are silently dropped. Adding `#[instrument]` to `claudius-core` functions won't break tests (instrument without a subscriber is a no-op), but if any future test wants log output, it'll need `tracing_subscriber::fmt().try_init()` which is fine.

The concern: `set_global_default()` in `lib.rs::run()` only runs when the Tauri app starts. `cargo test -p claudius-core` never calls `run()`, so there's no subscriber conflict. `cargo test -p claudius` crashes anyway (known WebView2 issue). This is all fine. Just confirming the spec's reasoning holds up.

**No fix required** -- the approach is sound.

---

### F-007: `ipc/index.ts` barrel export note is vague (SUGGESTION)

**Affected:** design.md File Inventory, T-006 (tasks.md)

Design doc says: `src/ipc/index.ts` -- "Export logger if barrel pattern is used." T-006 step 3 says: "Export from src/utils/logger.ts (no barrel re-export needed since utils are imported directly)."

These two statements contradict. The design doc lists `ipc/index.ts` as a modified file, but T-006 says no barrel re-export is needed. Since the logger lives in `src/utils/` (not `src/ipc/`), and there is no `src/utils/index.ts` barrel in the current codebase, the T-006 note is correct -- the logger is imported directly.

**Fix:** Remove `src/ipc/index.ts` from the "Modified Files" table in design.md, or add a note that this is optional/deferred.

---

### F-008: `process.rs` missing from instrumentation list (SUGGESTION)

**Affected:** T-005 (tasks.md), design.md File Inventory

`process.rs` contains `spawn_claude()`, which is the function that actually creates the child process. The design doc's modified files table does not list `process.rs`, and T-005 does not mention it. Standards doc says `#[instrument]` is "recommended on feature implementations."

`spawn_claude` is a sync function that does I/O (process spawning), which is exactly the kind of function that benefits from a span. It's not critical to include in this spec (the `start_execution` span will cover it), but it's worth noting as a follow-up or optional addition.

**Fix (optional):** Add `spawn_claude` to T-005 as an optional instrumentation target with `#[instrument(name = "provider::spawn_claude", skip(args), fields(prompt_len = args.prompt.len()))]`.

---

### F-009: Design doc references `src-tauri/src/events/mod.rs` for event constants -- file exists (SUGGESTION)

**Affected:** design.md Architecture References

The design doc references `src-tauri/src/events/mod.rs` for the `LOG_ENTRY` constant. This file exists and currently has three constants (`PROVIDER_EVENT`, `PROVIDER_COMPLETED`, `PROVIDER_ERROR`). Adding `LOG_ENTRY` here follows the established pattern perfectly. No issue -- just confirming.

---

### F-010: Config-driven level: `EnvFilter::new()` with invalid string behavior (SUGGESTION)

**Affected:** T-002 (tasks.md), AC-002.5 (requirements.md)

AC-002.5 says: "An invalid [logging].level value falls back to the compiled default (debug) with a warning."

`EnvFilter::new()` does not silently fall back -- it will parse the string as a filter directive. If the string is truly invalid (not a valid level or filter expression), `EnvFilter::new()` actually succeeds but may produce unexpected behavior. The safer approach is `EnvFilter::try_new()` which returns a `Result`, letting you catch parse errors and fall back explicitly.

**Fix:** In T-002, use `EnvFilter::try_new(&config.level).unwrap_or_else(|e| { warn!(...); EnvFilter::new("debug") })` to implement the graceful fallback described in AC-002.5.

---

### F-011: `get_model_config` takes `State<'_, ClaudiusConfig>` not `State<'_, Arc<dyn Trait>>` (SUGGESTION)

**Affected:** T-004 (tasks.md)

T-004 says to skip `config` in `get_model_config`'s instrument: `skip(config)`. Looking at the actual signature (line 186-188 of `provider.rs`):
```rust
pub async fn get_model_config(
    config: State<'_, ClaudiusConfig>,
) -> Result<ModelsConfig, CommandError>
```

`ClaudiusConfig` derives `Debug`, and `State<'_>` is not directly Debug-printable, so `skip(config)` is still the right call to avoid noisy span output. The spec is correct here.

---

### F-012: Standards doc span naming says `<domain>::<method_name>` for core trait impls (SUGGESTION)

**Affected:** T-005 (tasks.md)

Standards doc Section 7 says:
- Commands: `cmd::<function_name>`
- Core trait impls: `<domain>::<method_name>`
- Feature impls: `<feature>::<method_name>`

T-005 uses `provider::execute`, `provider::resume`, etc. Since `ClaudeCodeProvider` is a feature implementation (not a core trait), the span naming should arguably be `claude_code::execute` or similar per the standard. However, `provider::execute` is more useful for tracing (you care about the domain, not the impl strategy). The standards doc's distinction between core and feature naming is aspirational -- in practice, using the domain name (`provider::`) is better for readability and filtering.

**Fix (optional):** Either keep `provider::` (pragmatic) and note the deviation, or use `claude_code_provider::` to follow the letter of the standard. Recommend keeping `provider::` and noting the pragmatism clause.

---

## Summary

### What's Good

- **Accurate codebase assumptions**: Every file referenced in the spec exists and matches the described state. The spec author clearly read the code.
- **Clean dependency boundaries**: `tracing-subscriber` only in the app crate, `tracing` facade in `claudius-core` -- textbook separation. D-001 is exactly right.
- **Config approach is solid**: `#[serde(default)]` on `LoggingConfig`, `RUST_LOG` env override, compiled defaults. Follows standards doc Section 8 perfectly.
- **Format selection via runtime config**: D-003's approach (Registry + optional layers) is the idiomatic `tracing-subscriber` pattern for runtime format switching.
- **Task dependency chain is correct**: T-001 (config) -> T-002 (subscriber) -> T-003 (wire up) is clean. T-006 (frontend) is independent. T-007 depends on both T-003 and T-006.
- **Scope is well-bounded**: The out-of-scope list is explicit and sensible. No scope creep risk.
- **Frontend logger design**: `createLogger(module)` factory with `emit()` + console dual-output matches the pattern doc (`docs/patterns/ipc-wrapper.ts` line 157-163).
- **Event naming**: `claudius:log:entry` follows the `claudius:<domain>:<action>` convention.

### What Needs Attention

1. **BLOCKER: `LoggingConfig` must derive `specta::Type`** (F-001). Without this, adding the field to `ClaudiusConfig` won't compile. Simple fix but must be in the spec.
2. **BLOCKER: Backend `listen` API usage** (F-002). The code examples use `app.listen()` but Tauri v2's `setup` provides `&mut App`, requiring `app.handle().clone()` first. The design doc half-shows this but the tasks doc doesn't.
3. **WARNING: `#[instrument]` + `#[async_trait]` ordering** (F-003). Not a compile error but could cause confusion. A one-line note in T-005 prevents debugging headaches.
4. **SUGGESTION: Use `EnvFilter::try_new()`** (F-010) for proper fallback behavior matching AC-002.5.
5. **SUGGESTION: Remove `src/ipc/index.ts`** from modified files list (F-007) since the logger lives in `src/utils/` and isn't barrel-exported through `ipc/`.

### Effort Assessment

18 story points across 8 tasks feels right for this scope. This is solid developer infrastructure work -- not glamorous, but it will pay dividends immediately when the next provider debugging session happens.
