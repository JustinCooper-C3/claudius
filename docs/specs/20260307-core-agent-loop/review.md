# Spec Review: Core Agent Loop & MCP Integration

> **Reviewer:** Automated spec review
> **Date:** 2026-03-07
> **Verdict:** PASS WITH FINDINGS

## Summary

This is a well-structured spec that correctly ports the CLI headless POC into production-quality code, defines a clean Provider trait hierarchy, and wires everything through to the frontend. The architecture is sound, file placement follows standards, and the task breakdown is thorough with sensible dependencies. There are two blockers (ADR-008 misalignment and a missing dependency declaration), three warnings, and several suggestions.

---

## Findings

### F-001: ADR-008 Contradicts the CLI Approach -- Needs Amendment

- **Severity:** Blocker
- **Location:** `docs/adr/008-llm-execution-architecture.md` (lines 51-53, 70)
- **Issue:** ADR-008 explicitly **rejects** the CLI approach (Option D: "Rejected: too much coupling to CLI interface specifics, fragile stdout parsing") and instead selects Option C ("Agent SDK as full provider"). The amended decision says "Claudius uses the **Claude Agent SDK** as a full-featured provider" and the architecture diagram shows "Spawns Agent SDK subprocess." However, this spec implements the rejected Option D -- spawning `claude` as a CLI child process and parsing stdout JSON.

  The project MEMORY.md records the pivot ("Agent SDK abandoned (stdout hijacking). CLI headless mode is the integration path."), and the POC proves the CLI approach works. But ADR-008 was never updated to reflect this. Any future developer reading ADR-008 will see a flat contradiction with the implementation.

- **Fix:** Add a second amendment to ADR-008 (or create ADR-010) documenting the pivot from Agent SDK subprocess to CLI headless mode. Include the rationale (Agent SDK hijacks stdout, making subprocess communication impossible) and reference the POC verification results. T-011 (docs update) should explicitly include this ADR amendment.

---

### F-002: Missing `dashmap` Dependency Declaration

- **Severity:** Blocker
- **Location:** `design.md` (Dependency Changes section), `tasks.md` (T-005)
- **Issue:** T-005 specifies `DashMap<ExecutionId, tokio::task::JoinHandle<()>>` for the internal execution registry in `ClaudeCodeProvider`. OQ-001 in design.md also recommends `DashMap<ExecutionId, AbortHandle>` in Tauri managed state. However, `dashmap` is not listed in the Dependency Changes section of design.md for either `claudius-core/Cargo.toml` or `src-tauri/Cargo.toml`. The crate is not currently in either Cargo.toml.

  Additionally, there is an inconsistency: T-005 puts the DashMap inside `ClaudeCodeProvider` (in `claudius-core`), while OQ-001 recommends it as Tauri managed state (in `src-tauri`). The design needs to pick one location.

- **Fix:** Either (a) add `dashmap` to the dependency table for whichever crate will hold it, or (b) switch to `tokio::sync::Mutex<HashMap<...>>` which is already available (tokio sync is listed). Also resolve whether the execution registry lives in `ClaudeCodeProvider` (core) or in the Tauri command layer (src-tauri). Given that `cancel_execution` is a Tauri command and the child process handles are managed per-execution, the Tauri layer is the more natural home -- but if it's in core, the `Provider` trait's `cancel()` method can access it directly. Either way, document the decision.

---

### F-003: POC `SystemEvent` Name Collision with Existing `core::events::SystemEvent`

- **Severity:** Warning
- **Location:** `design.md` (D-003), `tasks.md` (T-002)
- **Issue:** D-003 correctly identifies this collision and says the CLI types will be renamed to `CliSystemEvent`, `CliAssistantEvent`, etc. to avoid collision with the existing `SystemEvent` in `core/events.rs`. However, T-002's details still reference `CliEvent::System(SystemEvent)` in the type hierarchy, which would shadow the existing `SystemEvent`. The POC's `types.rs` also uses `pub struct SystemEvent` for the CLI system init event.

  This is acknowledged in D-003 but T-002 should be explicit about the renaming: the inner structs must be `CliSystemEvent`, `CliAssistantEvent`, etc. (not `SystemEvent`, `AssistantEvent`).

- **Fix:** No code fix needed -- this is already addressed by D-003. But T-002's details section should explicitly list the renamed types (`CliSystemEvent`, `CliAssistantEvent`, `CliUserEvent`, `CliResultEvent`) to avoid confusion during implementation.

---

### F-004: `--continue` Flag Not Accounted For

- **Severity:** Warning
- **Location:** `design.md`, `tasks.md` (T-003, T-005)
- **Issue:** The POC's `process.rs` handles `--continue` (continue the most recent session without a session ID), and the POC verification results mention "Consider `--continue` for sequential multi-turn within the same session." However, the spec's `Provider` trait only defines `resume(session_id, prompt)` which requires an explicit session ID. There is no mechanism for `--continue` (resume the most recent session without knowing its ID).

  The POC's `ClaudeArgs` struct has `continue_session: bool`, but T-003's `ClaudeArgs` does not include this field.

- **Fix:** Either (a) add a `continue_latest()` method to the `Provider` trait or add an optional `continue_latest: bool` field to `PromptOptions`, or (b) explicitly document this as out-of-scope. Given the POC already supports it and it costs almost nothing to wire through, option (a) is recommended.

---

### F-005: `ExecutionId` Should Be in `shared/id.rs`, Not `core/provider/types.rs`

- **Severity:** Warning
- **Location:** `design.md` (File Inventory), `tasks.md` (T-001)
- **Issue:** The spec defines `ExecutionId` as a "newtype over UUID" in `core/provider/types.rs`. Per the project's established pattern in `shared/id.rs`, all branded UUID newtypes live in `shared/id.rs` -- that is where `SessionId`, `WorkflowId`, `NodeId`, and `SpanId` already live.

  The standards doc (`docs/standards.md` Section 11) is explicit: "A branded ID type -> `src-tauri/src/shared/id.rs`". The shared vs core litmus test: "If the type compiles with zero imports from `core/`, it goes in `shared/`." An `ExecutionId` wrapping UUID has zero core imports.

- **Fix:** Move `ExecutionId` to `crates/claudius-core/src/shared/id.rs` alongside the other ID types. Import it from there in `core/provider/types.rs`.

---

### F-006: `ProviderEvent` and Config Types Need specta Derives But Live in `claudius-core`

- **Severity:** Suggestion
- **Location:** `design.md` (NFR-003), `tasks.md` (T-001, T-006)
- **Issue:** NFR-003 says "All types crossing the IPC boundary derive `Serialize`, `Deserialize`, and `specta::Type`." T-001 confirms `ProviderEvent` and friends get specta derives. This is fine and consistent with existing practice (`claudius-core` already has specta as a dependency).

  However, T-008 notes "TypeScript types match the Rust types" and says "define manually for now since specta export is broken on Windows cargo test." This is a pragmatic decision documented in the test strategy comment in `src-tauri/src/lib.rs`. The spec should note this limitation explicitly in T-008 to avoid confusion -- the specta derives are present but the export test can only run under `cargo tauri test`.

- **Fix:** Add a note in T-008 clarifying that specta derives are present on Rust types but TypeScript types are hand-written until the specta export pipeline is stabilized. This is informational only.

---

### F-007: `ClaudiusError` Missing `ProviderError` Variant

- **Severity:** Suggestion
- **Location:** `crates/claudius-core/src/core/error.rs`, `design.md` (Error Handling)
- **Issue:** The design specifies `ProviderError` as a new error type in `core/provider/error.rs`. The existing `ClaudiusError` in `core/error.rs` wraps errors from Model, AgentLoop, Session, Workflow, Memory, and Mcp. If the provider can fail at app startup (e.g., checking for the `claude` binary), `ProviderError` should also have a variant in `ClaudiusError`.

  The spec's error flow diagram shows `ProviderError -> CommandError` for the command layer, which is correct. But if `ClaudeCodeProvider` initialization fails during `app.rs` wiring, there's no path for that error.

- **Fix:** Add `Provider(#[from] ProviderError)` variant to `ClaudiusError`. This is a minor addition but maintains the pattern. Alternatively, if provider construction is infallible (just stores config), document that initialization cannot fail.

---

### F-008: Tauri `app_handle.emit()` Requires Serializable Payloads

- **Severity:** Suggestion
- **Location:** `tasks.md` (T-007)
- **Issue:** T-007 describes forwarding events via `app_handle.emit("claudius:provider:event", event)`. In Tauri v2, `emit()` requires the payload to implement `serde::Serialize` and `Clone`. The `ProviderEvent` enum already gets `Serialize` from the specta derive requirement, but `Clone` is not mentioned in T-001's derive list.

  Looking at the existing `SystemEvent` in `core/events.rs`, all events derive `Clone` (the code comments explain this is required for broadcast channels). `ProviderEvent` will need the same.

- **Fix:** Add `Clone` to the derive list for `ProviderEvent` and its nested types in T-001. This is a minor addition but easy to miss.

---

### F-009: Store Naming Convention

- **Severity:** Suggestion
- **Location:** `tasks.md` (T-009)
- **Issue:** T-009 creates `src/stores/useProviderStore.ts`. The standards doc says store file naming is `src/stores/use{Domain}Store.ts`. This is correct. However, the store function name should use `defineStore('provider', ...)` with the setup syntax per the Pinia store pattern.

  This is just a reminder -- the spec's naming is already correct. No fix needed.

- **Fix:** None. The naming follows conventions.

---

### F-010: Missing `tracing` Dependency for `claudius-core`

- **Severity:** Suggestion
- **Location:** `design.md` (Dependency Changes)
- **Issue:** The design lists `tracing = "0.1"` as a new dependency for `claudius-core`. Checking the current `Cargo.toml`, `tracing` is indeed not present. The POC uses `eprintln!` for logging, and the production code will use `tracing::warn!` for malformed JSON lines (T-004). This is correctly identified.

  Just confirming: this dependency is properly called out and justified.

- **Fix:** None. Correctly documented.

---

### F-011: Task T-004 Dependency Should Include T-002, Not T-003

- **Severity:** Suggestion
- **Location:** `tasks.md` (T-004 dependency list vs. dependency graph)
- **Issue:** T-004 (stdout stream reader) is listed as depending on both T-002 and T-003. Looking at the dependency graph diagram, T-004 depends on T-002 (CLI event types) and T-003 (process spawning). The T-004 code reads from `ChildStdout` (needs T-003's process types) and parses into `CliEvent` (needs T-002's types), so both dependencies are correct.

  However, the graph shows T-003's arrow going directly to T-005, with T-004 only receiving from T-002. The graph is slightly misleading -- T-004 does need `ChildStdout` from tokio (which T-003 wraps), but it could arguably just take `ChildStdout` directly without depending on T-003's `ClaudeArgs` or `spawn_claude`.

- **Fix:** This is cosmetic. The task table has the correct dependencies. The graph could be clearer, but it doesn't affect implementation.

---

### F-012: `CommandError` Lives in `claudius-core`, But `From<ProviderError>` Must Live in `src-tauri`

- **Severity:** Suggestion
- **Location:** `design.md` (Error Flow), `tasks.md` (T-007)
- **Issue:** The spec says T-007 implements `From<ProviderError> for CommandError`. Since `CommandError` is defined in `claudius-core::commands::error` and `ProviderError` will be in `claudius-core::core::provider::error`, the `From` impl can live in `claudius-core` itself (both types are in the same crate, satisfying Rust's orphan rule).

  However, per the established pattern (see `docs/patterns/rust-error.rs`), command error conversions are documented as living in the command module. T-007 places this impl in `src-tauri/src/commands/provider.rs`, but it could equally live in `claudius-core/src/commands/` since both types are in that crate. The spec should be explicit about which crate gets the `From` impl.

- **Fix:** Clarify in T-007 whether `From<ProviderError> for CommandError` lives in `claudius-core/src/commands/` (alongside the existing `CommandError`) or in `src-tauri/src/commands/provider.rs`. The former is cleaner for Rust's orphan rules.

---

## Checklist

- [x] Standards compliance -- File placement follows conventions. Naming uses `ProviderError` (correct). PascalCase acronyms observed. Barrel exports planned. `#[deny(unsafe_code)]` enforced. async_trait on core traits. DI pattern with `Arc<dyn Provider>`.
- [x] Architecture alignment -- Provider trait fits alongside AgentLoop. Web portability maintained (core stays Tauri-free). Event streaming via Tauri events is the right approach. Config module bootstrapping is sensible. **One gap: ADR-008 needs amendment (F-001).**
- [x] POC alignment -- All POC learnings incorporated: CLAUDECODE env var stripping, session resume, timeout handling, JSON parsing resilience, Windows support. **One gap: `--continue` flag dropped (F-004).**
- [x] Task completeness -- All files in design.md are covered by tasks. Dependencies are sensible. Effort estimates are reasonable (27 SP total). Done-when criteria are specific and verifiable. **One gap: missing dashmap dependency (F-002).**
- [x] No conflicts/gaps -- No naming conflicts with existing code (CliSystemEvent naming avoids collision). No circular dependency risks. Event streaming works with Tauri v2's event system. specta derives are present. **Minor gaps: ExecutionId placement (F-005), Clone derive (F-008), ClaudiusError variant (F-007).**
