# Design: Headless Teardown

## Technical Overview

This is a deletion-heavy spec with exactly one extraction. The headless provider stack (stream-json parser, CLI event types, persistent process machinery, model router, paste cache) is removed from `crates/claudius-core`, the provider and paste cache command surfaces are removed from `src-tauri`, and the frontend live execution path (send, cancel, fork, streaming assembly, provider event routing, image attachment plumbing) is removed from `src/`. Before any provider file is deleted, the Claude launch environment handling (the `CLAUDECODE` strip, `ANTHROPIC_API_KEY` strip, conditional `CLAUDE_CONFIG_DIR`, working directory) is extracted from `features/provider/process.rs` into a new standalone module that the `20260610-pty-terminal-core` spec consumes next.

Code analysis supports the **`shared/claude_launch.rs`** destination (the cross-spec primary): the extracted logic is a pure function over env var names, optional paths, and string pairs. It needs only `std` and `tracing`, zero imports from `core/`, so it passes the shared litmus test ("compiles with zero core imports = shared"). The fallback `features/claude_launch/` is not needed. A side benefit: placing it in `shared/` means this spec and `pty-terminal-core` do not contend on `features/mod.rs`, reducing the parallel-session conflict surface flagged in roadmap Open Question 4.

What survives, verified at the end: the session/project browser (ADR-010), historical transcript rendering (ChatThread and message components, including image thumbnails via the relocated `ImageRef`), the todo tracker (task-file backed), sidebar, command palette, keyboard shortcuts, settings, templates, skills, and startup surfaces. Recovery for everything deleted is git tag `headless-final` at commit bc77c82 (verified present: `git rev-list -n 1 headless-final` resolves to bc77c82, two chore commits after 5d9dc58 with zero code delta under `crates/`, `src/`, or `src-tauri/`).

Founder rulings applied in this design: `ImageRef` is relocated to the browser domain (not deleted); `MessageImageGallery.vue` and `ImageLightbox.vue` stay as historical renderers; `ModelConfig` references in foundation scaffolding traits are pruned outright (clean slate, recoverable from the tag); the todo tracker survives on its task-file feed.

## Prerequisites

None. This spec executes first in the terminal-pivot roadmap. `20260610-pty-terminal-core` depends on this spec's US-001 extraction landing before its PTY spawn path consumes it.

| Spec | Status | Why Required |
|------|--------|--------------|
| None | - | This is the first spec of the terminal-pivot milestone |

Hard gate before any deletion commit: verify `git rev-list -n 1 headless-final` resolves to bc77c82 (R-006.7). Already confirmed during design research.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Embedded Terminal Architecture | `docs/adr/016-embedded-terminal-architecture.md` | Authoritative pivot decision; removal-vs-survival table; recovery tag; launch env reuse mandate |
| Terminal Pivot Roadmap | `docs/roadmaps/terminal-pivot/roadmap.md` | Feature scope, ~8 SP, dependency chain, Open Question 4 (parallel execution) |
| Terminal Pivot Domain Analysis | `docs/roadmaps/terminal-pivot/domain-analysis.md` | File-level teardown inventory; extraction points (process.rs lines ~109-139, ~252-267); future `SpawnConfig` shape the launch module must serve |
| Terminal Pivot Platform Inventory | `docs/roadmaps/terminal-pivot/platform-inventory.md` | Current-state module snapshot; dependency inventory; spec status table |
| LLM Execution Architecture | `docs/adr/008-llm-execution-architecture.md` | Superseded; describes the stack being removed |
| Persistent Process Architecture | `docs/adr/012-persistent-process-architecture.md` | Superseded; bidirectional stream-json machinery being removed |
| Session Controller Architecture | `docs/adr/014-session-controller-architecture.md` | Amended; defines the controller's surviving responsibilities (preview transform, tab lifecycle) |
| Image Attachment Pipeline | `docs/adr/015-image-attachment-pipeline.md` | Retired; defines the pipeline removed in US-005 |
| Claude Code Data Integration | `docs/adr/010-claude-code-data-integration.md` | Unchanged read-only contract for the surviving browser |
| Claudius User Data Directory | `docs/adr/011-claudius-user-data-directory.md` | `~/.claudius/` survives; paste-cache subtree usage ends |
| Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | Context flag system; `isExecuting` flag retired here |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL contract behind the surviving historical preview |
| Coding Standards | `docs/standards.md` | Shared-vs-core litmus test (section 2), barrel exports, error enums, logging, test conventions |
| Reference Patterns | `docs/patterns/rust-error.rs`, `docs/patterns/rust-trait.rs` | Templates consulted for the launch module (no error enum needed; module is infallible) |
| Image Paste Feature Spec | `docs/specs/20260415-image-paste/` | Origin spec of the US-005 removals; documents `ImageRef` wire-format history |
| Persistent Process Spec | `docs/specs/20260310-persistent-process/` | Origin spec of the US-002 machinery |
| Session Controllers Spec | `docs/specs/20260320-session-controllers/` | Origin of SessionController; identifies the transform/pagination scope that survives |
| Todo Tracker Spec | `docs/specs/20260317-todo-tracker/` | Documents the task-file feed (`read_tasks`) the surviving tracker uses |
| Slash Command Autocomplete Spec | `docs/specs/20260324-slash-command-autocomplete/` | Origin of `useSlashAutocomplete` and `SlashCommandDropdown`, deleted here |

## Technical Approach

### Section 1: Claude launch environment extraction (US-001)

Create `crates/claudius-core/src/shared/claude_launch.rs`. The module is **pure data computation**, deliberately not coupled to `std::process::Command`, so portable-pty's `CommandBuilder` can consume the same output in `pty-terminal-core` (cross-spec contract: expose env-var computation as data, not Command mutation).

**Public API:**

```rust
/// Env var names, exported so consumers and tests share one source of truth.
pub const ENV_CLAUDECODE: &str = "CLAUDECODE";
pub const ENV_ANTHROPIC_API_KEY: &str = "ANTHROPIC_API_KEY";
pub const ENV_CLAUDE_CONFIG_DIR: &str = "CLAUDE_CONFIG_DIR";

/// Input: what the caller knows about the desired launch.
#[derive(Debug, Clone, Default)]
pub struct ClaudeLaunchSpec {
    pub working_directory: Option<PathBuf>,
    pub config_dir: Option<PathBuf>,
    /// Caller-specific additions (e.g. pty-terminal-core passes
    /// ("CLAUDE_CODE_NO_FLICKER", "1") without this module changing).
    pub extra_env: Vec<(String, String)>,
}

/// Output: builder-agnostic launch data.
#[derive(Debug, Clone, PartialEq)]
pub struct ClaudeLaunchEnv {
    /// Always contains ENV_CLAUDECODE and ENV_ANTHROPIC_API_KEY.
    pub remove_vars: Vec<&'static str>,
    /// CLAUDE_CONFIG_DIR (only when config_dir was provided) plus extra_env.
    pub set_vars: Vec<(String, String)>,
    pub working_directory: Option<PathBuf>,
}

/// Pure, infallible. Logs the prepared context at tracing::debug
/// (cwd, config_dir presence as bool, names of stripped vars; never values).
pub fn prepare_launch_env(spec: &ClaudeLaunchSpec) -> ClaudeLaunchEnv
```

**Key details:**
- Why each var matters is preserved in doc comments lifted from `process.rs`: `CLAUDECODE` blocks nested invocation; a leaked `ANTHROPIC_API_KEY` silently flips the CLI to API billing (the exact failure mode ADR-016 exists to avoid); `CLAUDE_CONFIG_DIR` provides per-account isolation.
- Consumption pattern is documented in the module docs for both builder families: `for v in env.remove_vars { cmd.env_remove(v) }` on `std::process::Command`, and the equivalent `CommandBuilder::env_remove`/`env`/`cwd` calls for portable-pty.
- No error enum: the function cannot fail, so no `ClaudeLaunchError` and no `Result` alias (standards section 4 applies only to fallible modules).
- Export through the `shared/mod.rs` barrel.
- Co-located `#[cfg(test)]` tests cover R-001.3: both vars always in `remove_vars`, `CLAUDE_CONFIG_DIR` present only when provided, working directory passthrough, `extra_env` ordering and passthrough.
- **Ordering (R-001.4):** the extraction lands as its own commit (`feat(provider): extract claude launch env handling into shared module` or similar) before any deletion commit touches `features/provider/`.

### Section 2: Rust core teardown (US-002, Rust half of US-005)

All in `crates/claudius-core`.

**Deletions (whole directories):** `features/provider/` (9 files, ~5.8K lines), `features/model_router/` (2 files), `features/paste_cache/` (3 files), `core/provider/` (4 files), `core/model_router/` (3 files), `core/paste_cache/` (4 files), `src/test_helpers/` (2 files, paste-cache fixtures only), the two ignored provider integration tests in `tests/`, and the four binary image fixtures under `tests/fixtures/images/` (their only consumers are paste-cache tests).

**`ImageRef` relocation (R-005.1, first, same commit as or before the paste-cache deletion):** move the `ImageRef` struct, its doc comments, and its serde round-trip unit tests from `core/paste_cache/types.rs` into `core/browser/types.rs` (the surviving consumer's home; `SessionMessage.attachments: Vec<ImageRef>` already lives there). Update the doc comment to describe its surviving role: the wire format for image references extracted from `[Image: <path>]` tokens in historical JSONL. `paste_cache::ImageRef` has five import sites, not one. Two survive the teardown: `core/browser/types.rs` (now defines the type and drops its import) and `features/browser/jsonl_parser.rs` (repointed from `crate::core::paste_cache::ImageRef` to `crate::core::browser::ImageRef`). Three are doomed consumers deleted later: `core/provider/types.rs` and `features/provider/claude_code.rs` (deleted with the provider stack) and `src-tauri/src/commands/provider.rs` (deleted in the src-tauri teardown). To keep those three compiling until their deletion, leave a temporary transitional re-export `pub use crate::core::browser::ImageRef;` in `core/paste_cache/mod.rs`, comment-marked as deprecated (do not use the `#[deprecated]` attribute, which would trip the clippy `-D warnings` gate on the still-present provider consumers). The flat re-export at `core/mod.rs` line 132 (paste_cache group) keeps resolving through the temporary alias and is left untouched during the relocation; when `core/paste_cache/` is deleted, that line is removed and `ImageRef` is re-exported from the Browser group in `core/mod.rs` instead (deferring this avoids a duplicate re-export while the alias lives). Re-export from `core/browser/mod.rs` at relocation time. Existing jsonl_parser image-extraction tests must pass unchanged.

**`ModelConfig` prune (founder ruling: strip, do not inline):**

| File | Change |
|------|--------|
| `core/hooks.rs` | `PreThinkHook::pre_think` and `HookRegistry::run_pre_think` drop the `config: &ModelConfig` parameter; doc comments about "read the model config for context budget decisions" updated; test mock hooks updated |
| `core/agent_loop/traits.rs` | `AgentLoopConfig` drops the `model_config` field; `AgentLoop::think` drops the `config: &ModelConfig` parameter; doc comment "the loop does NOT own model selection (that's ModelRouter)" rewritten without the ModelRouter reference |
| `core/persona/traits.rs` | `PersonaEngine::execute_pass` drops the `model_config: &ModelConfig` parameter; doc comments updated |
| `core/workflow/traits.rs` | `WorkflowNode` drops the `agent_config: Option<ModelConfig>` field; doc comment updated |

Scaffolding reintroduces a model type when a real consumer exists; nothing else references these signatures today (they are unimplemented foundation traits).

**Error surface:** `core/error.rs` drops the `Model` and `Provider` variants from `ClaudiusError`. `commands/error.rs` drops the `From<ProviderError>` and `From<PasteCacheError>` impls, their imports, and their conversion tests (Browser, Settings, Skill conversions stay).

**Config schema (R-002.4):** `core/config/schema.rs` drops `ModelsConfig` and `ProviderConfig` (their only consumers were `ClaudeCodeProvider` construction, `get_model_config`, and `TomlModelRouter`). `ClaudiusConfig` keeps `config_version` and `logging`. All schema tests referencing `models`/`provider` sections are pruned or rewritten against `logging`. `core/config/mod.rs` barrel and its doc list updated. `core/config/loader.rs` survives; audit its tests for references to removed sections and update.

**Barrels and crate root:** `core/mod.rs` drops the `model_router`, `provider`, and `paste_cache` module declarations, their re-export blocks, and their rows in the module inventory doc table; `features/mod.rs` drops `provider`, `model_router`, `paste_cache`; `lib.rs` drops the `test_helpers` module declaration and its cfg gate.

**`Cargo.toml`:** remove `image` and `infer` (only consumers: `features/paste_cache/`), the optional `tempfile` dependency and the `test-helpers` feature (only consumer: deleted `test_helpers/`). `tempfile` stays in `[dev-dependencies]` (browser, skill, and template tests use it). `regex` stays (jsonl_parser). `tokio` features stay as-is for now; a follow-up audit of the `process` feature belongs to pty-terminal-core, which will need process spawning anyway.

### Section 3: src-tauri teardown (US-003)

**Deletions:** `commands/provider.rs` (9 commands plus the `ExecutionRegistry` and `SessionExecutionMap` types defined there) and `commands/paste_cache.rs` (5 commands).

**`lib.rs`:**
- Remove imports: `Provider` trait, `ClaudeCodeProvider`, `PasteCacheManager`, `FilesystemPasteCacheManager`.
- Remove the `ClaudeCodeProvider` construction, the `Arc<dyn Provider>` cast, `ExecutionRegistry`, `SessionExecutionMap`, and the paste cache construction.
- Remove the corresponding `.manage(...)` calls: `provider`, `claude_provider`, `registry`, `session_map`, `paste_cache`. Also remove `.manage(config)`: its only command consumer was `get_model_config` (verified by grep); the local `config` variable stays for `tracing_init`.
- Remove the `paste-cache-gc` startup activity registration and the GC sweep background task.
- Remove the 14 provider/paste-cache entries from `invoke_handler`.
- Replace the `.run(move |_app_handle, event| ... shutdown_all ...)` exit hook with a plain `.run(|_, _| {})` (or `.run()` equivalent); there is no longer any process state to tear down.

**`commands/mod.rs`:** drop the `paste_cache` and `provider` module declarations and the 14 entries in the ignored `export_typescript_bindings` test's `collect_commands![]` list.

**`events/mod.rs`:** remove `PROVIDER_EVENT`, `PROVIDER_COMPLETED`, `PROVIDER_ERROR`. Survivors: `LOG_ENTRY`, `BROWSER_PROJECTS_UPDATED`, `STARTUP_ACTIVITY_UPDATE`, `STARTUP_COMPLETE`.

**specta note (R-003.5):** `src/types/generated/bindings.ts` currently contains only the hand-maintained `CommandError` interface; provider and paste-cache TS types were always hand-written in `src/ipc/*.ts`, never specta-generated. So R-003.5 is satisfied by updating the `collect_commands` list and verifying `src/types/generated/` is unchanged; no regeneration run is required.

### Section 4: Frontend live execution path teardown (US-004)

**Deleted modules (each with its co-located spec where one exists):** `ipc/provider.ts` (no co-located spec exists, contrary to the requirements wording; nothing to delete there), `ipc/pasteCache.ts`, `stores/useProviderStore.ts`, `composables/useImagePaste.ts`, `composables/useSlashAutocomplete.ts`, `components/ChatInput.vue`, `components/StreamingPill.vue`, `components/SlashCommandDropdown.vue`, `components/ImageAttachmentChip.vue`, `components/ImageThumbnailContextMenu.vue`, and `components/ChatEmptyState.vue` (orphaned: zero consumers found; it is a "send a message to get started" live-execution surface).

**`ipc/index.ts`:** remove the provider export block (12 functions, 18 types) and the pasteCache export block.

**Type relocations:**
- `types/browser.ts` defines `ImageRef` locally (TS mirror of the relocated Rust type: `{ path: string; display_name: string | null }`), replacing its import from `ipc/provider`. `types/index.ts` already re-exports `* from './browser'`, so `@/types` consumers get it for free.
- `types/chat.ts` repoints its `ImageRef` import to `@/types/browser`.
- `types/session.ts` is rewritten: drop all `ipc/provider` and `ipc/pasteCache` imports; drop `pendingImageEntries` from `ControllerOptions`; drop `SessionState` and the `state`, `isExecuting`, `error`, `executionId`, `forkMode` members and the `send`, `cancel`, `handleEvent`, `handleCompleted`, `handleError`, `clearError` methods from `SessionControllerInterface`.
- `types/palette.ts` drops the `{ type: 'fork-session' }` action variant (no producer remains).

**`SessionController.ts` (R-004.4, amended ADR-014 scope):** keep identity fields, `sessionId`, `messages`, `previewLoaded`, pagination state (`hasMoreMessages`, `isLoadingOlder`, `totalMessageCount`, `loadOlderError`), `scrollPosition`, `generateMessageId`, `transformSessionMessages`, `loadPreview`, `loadOlderMessages`, `pin`, `dispose`. Remove: `send`, `cancel`, `handleEvent`, `handleCompleted`, `handleError`, `getOrCreateAssistantMessage`, `findToolUseBlock`, `isExecuting`, `error`, `executionId`, `state`, `forkMode`, `pendingPermissionRequest`, `pendingImageEntries`, the `ipc/provider` and `ipc/pasteCache` imports, and the `invokeShutdownSession` call in `dispose` (dispose becomes pure ref reset). `SessionController.transform.spec.ts` is retained and must stay green with only its `ipc/provider`/`ipc/pasteCache` mocks removed. `SessionController.spec.ts` is pruned to construction, preview/pagination, and dispose coverage.

**`useSessionControllers.ts`:** remove the global Tauri listener initialization (`onProviderEvent`/`onProviderCompleted`/`onProviderError`), `executionIdToTabId`, `extractSessionId`, `findConnectingController`, `getControllerByExecutionId`, `registerExecutionId`, and the unlisten bookkeeping. Keep the `Map<tabId, SessionController>` registry: `createController`, `getController`, `getControllerBySessionId`, `disposeController`, `disposeAll`, `_resetForTesting` (simplified).

**`App.vue` (R-004.3):** drop the `useProviderStore` import and instance, the `loadRunningSessions` calls (mount, focus handler, and the isExecuting completion watcher, which is removed entirely), the `useContextFlag('isExecuting', ...)` registration, the `:running-sessions` prop on `WorkspaceTabBar`, `handleForkSession` and the `@fork-session` binding, and the `'fork-session'` palette case. The pendingSession watcher keeps creating tab plus controller (the modal still opens an empty preview-less tab; repurposing it is terminal-grid scope) minus `pendingImageEntries`.

**Execution-status consumers go static-idle:**
- `useContentPanel.ts`: `getSessionStatus` returns `'idle'` unconditionally (no store import); the ACTIVE/RECENT section machinery, sorting, and `SessionStatus` typing are kept unchanged to avoid a panel redesign (ACTIVE simply never populates). The no-op `dismissSession` is removed along with the dead `dismiss` menu item.
- `useGroupStatus.ts`: drop the provider store; `getGroupStatus` walks nothing and returns the idle aggregate. The pure `computeAggregateStatus` and its tests are kept (rail badge contract is unchanged).
- `usePaletteSearch.ts`: drop the provider store; call `categoryWeight({ isRunning: false, isRecent })`. `utils/fuzzySearch.ts` is unchanged.
- `WorkspaceTabBar.vue`: drop the `runningSessions` prop and the running/idle derivation; tab status dot rendering for `'running'` is removed.
- `SidebarContentPanel.vue`: drop the provider store, the `stop` (cancel-execution) and `dismiss` context menu items and handlers, and the `Fork` item plus `fork-session` emit. `TheSidebar.vue` drops the `fork-session` emit passthrough.

**`SessionView.vue` (R-004.5):** becomes a read-only historical preview host. Remove the `ChatInput` import/render/refs, `handleSend`, `handleCancel`, `handleDismissError`, the error banner, the `is-executing`/`error` props passed to `SessionBar`, the focus-input logic, and the isExecuting-keyed todo reconciliation watcher (the sessionId-keyed `restoreFromFiles` watcher remains the single feed). Keep `ChatThread`, scroll save/restore, prepend-scroll coordination, and the todo tracker wiring. `SessionBar.vue` drops the `isExecuting` and `error` props and the running/error status derivation; it remains the todo display surface.

**Todo tracker (R-004.7, design ruling):** `useTodoTracker` keeps `restoreFromFiles` (backed by the surviving `read_tasks` browser command), `reset`, and all derived computations. The live message watcher, `handleTaskCreate`, `handleTaskUpdate`, and the `messages` parameter are removed: they were the mid-execution reconciliation path, and against a historical preview they would double-populate items already restored from task files under different keys. `TodoBadge`, `TodoChip`, `TodoPopover` are untouched.

**`NewSessionModal.vue` and `useNewSession.ts` (R-004.6):** the carousel picker (context, codebase, lens) survives as a shell. Remove the attachment strip (`ImageAttachmentChip`, `ImageThumbnailContextMenu`, `useImagePaste` wiring) and any prompt-send affordances. `useNewSession.ts` drops `PasteCacheEntry`, `imageEntries` on `PendingSession`, `modalImageEntries`, and `setModalImageEntries`.

**Incomplete-tool rendering (consequence of deleting `StreamingPill`):** `utils/chatDensity.ts` renames `AnalyzedTool.streaming` to `AnalyzedTool.incomplete` (it means "result is null", which in a historical transcript is an interrupted tool, not a live stream). `ToolOneliner.vue` drops the `StreamingPill` branch and renders incomplete tools as a normal one-liner row with a neutral status marker (`...` instead of the check or FAIL) and no expandable result. `ToolGroup.vue` renames its `isStreaming` derivation and replaces the "Using tools..." header with the normal collapsed header. `chatDensity.spec.ts`, `ToolGroup.spec.ts`, `ToolOneliner.spec.ts`, and the `makeStreamingTool` factory (renamed `makeIncompleteTool`) are updated.

**Doc and flag hygiene (R-004.8):** `useContextFlag.ts` drops the `isExecuting` row from its known-flags doc list; `utils/logger.ts` doc examples stop naming `useProviderStore`/`ipc:provider`; `composables/index.ts` drops the `SessionState` re-export. Surviving spec files lose their now-dead `vi.mock('@/ipc/provider', ...)` and `vi.mock('@/ipc/pasteCache', ...)` blocks: `App.spec.ts`, `CommandPalette.spec.ts`, `useContentPanel.spec.ts`, `useGroupStatus.spec.ts`, `usePaletteSearch.spec.ts`, `useNewSession.spec.ts`, `useSessionControllers.spec.ts`, `SessionView.spec.ts`, `SidebarContentPanel.spec.ts`, `SidebarRail.spec.ts`, `NewSessionModal.spec.ts`, `SessionController.transform.spec.ts`.

### Section 5: Image pipeline removal, historical rendering preserved (US-005)

The Rust half (paste cache deletion, `ImageRef` relocation) is covered in Section 2; the frontend deletions in Section 4. What remains is keeping historical thumbnails working:

- **`MessageImageGallery.vue` stays.** Its `ImageRef` import repoints to `@/types/browser`. The adapter that synthesized full `Attachment` records (with fake `PasteCacheEntry` payloads) for the lightbox is replaced by a slim mapping to the new lightbox type.
- **`ImageLightbox.vue` stays.** It currently consumes `Attachment` from `useImagePaste` but only reads `entry.path`, `originalName`, and `status`. Define and export a minimal local type in `ImageLightbox.vue`:

```ts
export interface LightboxImage {
  path: string
  displayName: string | null
  broken: boolean
}
```

  The template and helpers read these three fields; the `lightbox-open` context flag, focus trap, zoom/pan, and copy-to-clipboard behavior are unchanged. `MessageImageGallery` maps `ImageRef[]` plus its `brokenMap` into `LightboxImage[]`.
- `ChatMessageUser.vue` needs no changes (it passes `msg.attachments` straight through).
- Behavior gates: opening a historical session whose JSONL contains `[Image: <path>]` markers still shows thumbnails via `convertFileSrc` and opens the lightbox; a missing file still renders the not-found placeholder in both gallery and lightbox (R-005.4).
- R-005.5/R-005.6: after Section 3 removes the GC sweep, grep `src/` for `pasteCache`, `useImagePaste`, `PasteCacheEntry` (zero matches) and grep the workspace for `paste-cache` path constants (zero matches outside docs/specs).

### Section 6: Verification (US-006)

Run after all deletions land, in this order:

1. **Grep gates:**
   - `grep -rn "features::provider\|core::provider\|model_router\|paste_cache" crates/claudius-core/src src-tauri/src` returns zero matches (R-002.5, extended to paste_cache).
   - `grep -rn "pasteCache\|useImagePaste\|PasteCacheEntry\|ipc/provider\|useProviderStore" src/` returns zero matches (R-005.6, extended).
   - `grep -rn "use crate::features" crates/claudius-core/src/core/` still returns zero matches (standards boundary check).
2. **Rust:** `cargo clippy --workspace -- -D warnings` clean; `cargo fmt --check` clean; `cargo test -p claudius-core` green (never `-p claudius`; it crashes with STATUS_ENTRYPOINT_NOT_FOUND); `#[deny(unsafe_code)]` untouched at both crate roots.
3. **Frontend:** `bun vitest run` green with no skipped or commented-out suites; `bun run lint` (Biome) clean.
4. **App launch:** `cargo tauri dev` (not `bun run tauri dev`); the app boots with no missing-managed-state errors, loads the project browser, opens a historical session preview (including one with image markers and one with an interrupted tool call), and the console shows no errors.
5. **Survival spot-checks (R-006.1, R-006.2):** `git diff --stat headless-final` shows `features/browser/`, `core/browser/` (except `types.rs`/`mod.rs` ImageRef relocation), `commands/browser.rs`, sidebar, palette, shortcuts, settings, templates, skills, and startup files untouched.

## File Inventory

### Created

| File | Action | Description |
|------|--------|-------------|
| `crates/claudius-core/src/shared/claude_launch.rs` | Create | Claude launch env module: consts, `ClaudeLaunchSpec`, `ClaudeLaunchEnv`, `prepare_launch_env`, debug logging, co-located tests |

### Deleted: Rust, claudius-core

| File | Action | Description |
|------|--------|-------------|
| `crates/claudius-core/src/features/provider/stream.rs` | Delete | Stream-json reader (724 lines) |
| `crates/claudius-core/src/features/provider/cli_types.rs` | Delete | CLI event deserialization (1363 lines) |
| `crates/claudius-core/src/features/provider/persistent.rs` | Delete | Persistent process (428 lines) |
| `crates/claudius-core/src/features/provider/session_process.rs` | Delete | Session process state machine (524 lines) |
| `crates/claudius-core/src/features/provider/stdin_writer.rs` | Delete | Bidirectional stdin writer (354 lines) |
| `crates/claudius-core/src/features/provider/process_monitor.rs` | Delete | Process monitor (377 lines) |
| `crates/claudius-core/src/features/provider/claude_code.rs` | Delete | ClaudeCodeProvider (905 lines) |
| `crates/claudius-core/src/features/provider/process.rs` | Delete | Spawn paths (1097 lines); deleted only after the Section 1 extraction commit lands |
| `crates/claudius-core/src/features/provider/mod.rs` | Delete | Provider feature barrel |
| `crates/claudius-core/src/features/model_router/toml_router.rs` | Delete | TomlModelRouter (406 lines) |
| `crates/claudius-core/src/features/model_router/mod.rs` | Delete | Model router feature barrel |
| `crates/claudius-core/src/features/paste_cache/filesystem.rs` | Delete | FilesystemPasteCacheManager (1044 lines) |
| `crates/claudius-core/src/features/paste_cache/image_ops.rs` | Delete | Image sniff/decode/encode ops (650 lines) |
| `crates/claudius-core/src/features/paste_cache/mod.rs` | Delete | Paste cache feature barrel |
| `crates/claudius-core/src/core/provider/traits.rs` | Delete | Provider trait |
| `crates/claudius-core/src/core/provider/types.rs` | Delete | ProviderEvent, PromptOptions, ExecutionHandle (890 lines) |
| `crates/claudius-core/src/core/provider/error.rs` | Delete | ProviderError |
| `crates/claudius-core/src/core/provider/mod.rs` | Delete | Provider core barrel |
| `crates/claudius-core/src/core/model_router/traits.rs` | Delete | ModelRouter, ModelConfig, RoutingDecision |
| `crates/claudius-core/src/core/model_router/error.rs` | Delete | ModelError |
| `crates/claudius-core/src/core/model_router/mod.rs` | Delete | Model router core barrel |
| `crates/claudius-core/src/core/paste_cache/traits.rs` | Delete | PasteCacheManager trait |
| `crates/claudius-core/src/core/paste_cache/types.rs` | Delete | PasteCacheEntry, GcReport; `ImageRef` relocated out first (R-005.1) |
| `crates/claudius-core/src/core/paste_cache/error.rs` | Delete | PasteCacheError |
| `crates/claudius-core/src/core/paste_cache/mod.rs` | Delete | Paste cache core barrel; carries the temporary `ImageRef` re-export from the relocation until deleted |
| `crates/claudius-core/src/test_helpers/mod.rs` | Delete | Test helper barrel (paste-cache only) |
| `crates/claudius-core/src/test_helpers/paste_cache.rs` | Delete | Fixture loaders, temp cache root helper |
| `crates/claudius-core/tests/provider_integration.rs` | Delete | Ignored live-CLI provider integration tests |
| `crates/claudius-core/tests/persistent_process_integration.rs` | Delete | Ignored live-CLI persistent process tests |
| `crates/claudius-core/tests/fixtures/images/animated.gif` | Delete | Paste cache test fixture |
| `crates/claudius-core/tests/fixtures/images/bogus.svg` | Delete | Paste cache test fixture |
| `crates/claudius-core/tests/fixtures/images/huge.jpg` | Delete | Paste cache test fixture |
| `crates/claudius-core/tests/fixtures/images/small.png` | Delete | Paste cache test fixture |

### Deleted: Rust, src-tauri

| File | Action | Description |
|------|--------|-------------|
| `src-tauri/src/commands/provider.rs` | Delete | 9 commands, ExecutionRegistry, SessionExecutionMap (489 lines) |
| `src-tauri/src/commands/paste_cache.rs` | Delete | 5 paste cache commands (194 lines) |

### Deleted: Frontend

| File | Action | Description |
|------|--------|-------------|
| `src/ipc/provider.ts` | Delete | Provider IPC wrappers, event listeners, hand-written types (no co-located spec exists) |
| `src/ipc/pasteCache.ts` | Delete | Paste cache IPC wrappers |
| `src/ipc/pasteCache.spec.ts` | Delete | Its spec |
| `src/stores/useProviderStore.ts` | Delete | Execution IPC pass-through store; `activeConfigDir` has no surviving consumer |
| `src/stores/useProviderStore.spec.ts` | Delete | Its spec |
| `src/composables/useImagePaste.ts` | Delete | ADR-015 paste/drag-drop composable, `Attachment` type |
| `src/composables/useImagePaste.spec.ts` | Delete | Its spec |
| `src/composables/useSlashAutocomplete.ts` | Delete | Live-input slash autocomplete |
| `src/composables/useSlashAutocomplete.spec.ts` | Delete | Its spec |
| `src/components/ChatInput.vue` | Delete | Send composer |
| `src/components/ChatInput.spec.ts` | Delete | Its spec |
| `src/components/StreamingPill.vue` | Delete | Live streaming indicator |
| `src/components/StreamingPill.spec.ts` | Delete | Its spec |
| `src/components/SlashCommandDropdown.vue` | Delete | Autocomplete dropdown |
| `src/components/SlashCommandDropdown.spec.ts` | Delete | Its spec |
| `src/components/ImageAttachmentChip.vue` | Delete | Composer attachment chip |
| `src/components/ImageAttachmentChip.spec.ts` | Delete | Its spec |
| `src/components/ImageThumbnailContextMenu.vue` | Delete | Attachment right-click menu (consumers: ChatInput, NewSessionModal wiring, both removed) |
| `src/components/ImageThumbnailContextMenu.spec.ts` | Delete | Its spec |
| `src/components/ChatEmptyState.vue` | Delete | Orphaned "send a message" empty state; zero consumers verified |

### Modified: Rust, claudius-core

| File | Action | Description |
|------|--------|-------------|
| `crates/claudius-core/src/shared/mod.rs` | Modify | Add `pub mod claude_launch;` and barrel re-exports |
| `crates/claudius-core/src/lib.rs` | Modify | Drop `test_helpers` module declaration and cfg gate |
| `crates/claudius-core/src/core/mod.rs` | Modify | Drop `model_router`/`provider`/`paste_cache` mods, re-export blocks, doc-table rows; `ImageRef` re-exported via Browser group |
| `crates/claudius-core/src/features/mod.rs` | Modify | Drop `provider`, `model_router`, `paste_cache` declarations |
| `crates/claudius-core/src/core/error.rs` | Modify | Drop `Model` and `Provider` variants from `ClaudiusError` |
| `crates/claudius-core/src/core/hooks.rs` | Modify | Drop `ModelConfig` param from `PreThinkHook::pre_think` and `run_pre_think`; update docs and test mocks |
| `crates/claudius-core/src/core/agent_loop/traits.rs` | Modify | Drop `AgentLoopConfig.model_config` field and `think` config param; update docs |
| `crates/claudius-core/src/core/persona/traits.rs` | Modify | Drop `execute_pass` model_config param; update docs |
| `crates/claudius-core/src/core/workflow/traits.rs` | Modify | Drop `WorkflowNode.agent_config` field; update docs |
| `crates/claudius-core/src/core/config/schema.rs` | Modify | Drop `ModelsConfig` and `ProviderConfig`; keep `config_version` + `logging`; prune tests |
| `crates/claudius-core/src/core/config/mod.rs` | Modify | Barrel and doc list updated |
| `crates/claudius-core/src/core/config/loader.rs` | Modify | Audit/update tests referencing removed config sections |
| `crates/claudius-core/src/core/browser/types.rs` | Modify | `ImageRef` struct and its tests relocated here; import dropped |
| `crates/claudius-core/src/core/browser/mod.rs` | Modify | Re-export `ImageRef` |
| `crates/claudius-core/src/features/browser/jsonl_parser.rs` | Modify | Import `ImageRef` from `core::browser` |
| `crates/claudius-core/src/commands/error.rs` | Modify | Drop `From<ProviderError>` and `From<PasteCacheError>` impls, imports, and their tests |
| `crates/claudius-core/Cargo.toml` | Modify | Remove `image`, `infer`, optional `tempfile`, `test-helpers` feature |

### Modified: Rust, src-tauri

| File | Action | Description |
|------|--------|-------------|
| `src-tauri/src/lib.rs` | Modify | Drop provider/paste-cache imports, construction, 5 `.manage` calls plus `.manage(config)`, GC sweep task, `paste-cache-gc` activity, 14 invoke_handler entries, `shutdown_all` exit hook |
| `src-tauri/src/commands/mod.rs` | Modify | Drop `provider`/`paste_cache` mods and the 14 entries in the ignored bindings-export test |
| `src-tauri/src/events/mod.rs` | Modify | Drop the 3 `PROVIDER_*` constants |

### Modified: Frontend

| File | Action | Description |
|------|--------|-------------|
| `src/ipc/index.ts` | Modify | Drop provider and pasteCache export blocks |
| `src/types/browser.ts` | Modify | Define `ImageRef` locally; drop `ipc/provider` import |
| `src/types/chat.ts` | Modify | Repoint `ImageRef` import to `@/types/browser` |
| `src/types/session.ts` | Modify | Drop provider/pasteCache imports, `SessionState`, execution members of `SessionControllerInterface`, `pendingImageEntries` |
| `src/types/palette.ts` | Modify | Drop `fork-session` action variant |
| `src/composables/index.ts` | Modify | Drop `SessionState` re-export |
| `src/composables/SessionController.ts` | Modify | Remove send/cancel/event-routing/execution state; keep transform, preview, pagination, scroll, dispose (no shutdown IPC) |
| `src/composables/SessionController.spec.ts` | Modify | Prune to construction/preview/pagination/dispose; drop provider/pasteCache mocks |
| `src/composables/SessionController.transform.spec.ts` | Modify | Retained green; drop dead `ipc/provider` mock |
| `src/composables/useSessionControllers.ts` | Modify | Remove event listeners and executionId routing; keep registry CRUD |
| `src/composables/useSessionControllers.spec.ts` | Modify | Prune routing tests; registry tests stay |
| `src/composables/useNewSession.ts` | Modify | Drop `PasteCacheEntry`/`imageEntries`/`modalImageEntries`/`setModalImageEntries` |
| `src/composables/useNewSession.spec.ts` | Modify | Drop image-entry tests and provider mock |
| `src/composables/useTodoTracker.ts` | Modify | Remove live message watcher and `messages` param; file-restore only |
| `src/composables/useTodoTracker.spec.ts` | Modify | Drop watcher tests; keep restoreFromFiles coverage |
| `src/composables/useContentPanel.ts` | Modify | `getSessionStatus` returns `'idle'`; drop provider store and `dismissSession` |
| `src/composables/useContentPanel.spec.ts` | Modify | Update for static-idle status; drop mocks |
| `src/composables/useGroupStatus.ts` | Modify | Drop provider store; `getGroupStatus` returns idle aggregate; keep `computeAggregateStatus` |
| `src/composables/useGroupStatus.spec.ts` | Modify | Drop running-state tests; pure-function tests stay |
| `src/composables/usePaletteSearch.ts` | Modify | Drop provider store; `isRunning: false` in `categoryWeight` |
| `src/composables/usePaletteSearch.spec.ts` | Modify | Drop running-badge tests and mocks |
| `src/composables/useContextFlag.ts` | Modify | Drop `isExecuting` from known-flags doc list |
| `src/App.vue` | Modify | Drop provider store, `isExecuting` flag, `loadRunningSessions` calls and watcher, `running-sessions` prop, fork handling, palette fork case |
| `src/App.spec.ts` | Modify | Drop provider mocks and execution/fork/state assertions |
| `src/components/SessionView.vue` | Modify | Read-only preview host: drop ChatInput, send/cancel, error banner, isExecuting watcher and props |
| `src/components/SessionView.spec.ts` | Modify | Update for read-only rendering; drop mocks |
| `src/components/SessionBar.vue` | Modify | Drop `isExecuting`/`error` props and running/error status; keep todo display |
| `src/components/ToolOneliner.vue` | Modify | Drop StreamingPill; incomplete tools render neutral one-liner row |
| `src/components/ToolOneliner.spec.ts` | Modify | Replace streaming-pill test with incomplete-row test |
| `src/components/ToolGroup.vue` | Modify | Rename `isStreaming` derivation; neutral header for incomplete groups |
| `src/components/ToolGroup.spec.ts` | Modify | Update header expectation |
| `src/components/MessageImageGallery.vue` | Modify | `ImageRef` from `@/types/browser`; map to `LightboxImage` instead of synthesized `Attachment` |
| `src/components/MessageImageGallery.spec.ts` | Modify | Repoint type imports; thumbnail and placeholder coverage retained |
| `src/components/ImageLightbox.vue` | Modify | Replace `Attachment` with exported local `LightboxImage`; behavior unchanged |
| `src/components/ImageLightbox.spec.ts` | Modify | Update fixtures to `LightboxImage` |
| `src/components/sidebar/NewSessionModal.vue` | Modify | Strip attachment strip and image-paste wiring; carousel picker shell survives |
| `src/components/sidebar/NewSessionModal.spec.ts` | Modify | Drop image-paste/pending-entry tests and mocks |
| `src/components/sidebar/SidebarContentPanel.vue` | Modify | Drop provider store, stop/dismiss/Fork menu items and `fork-session` emit |
| `src/components/sidebar/SidebarContentPanel.spec.ts` | Modify | Drop fork/stop tests and mocks |
| `src/components/sidebar/TheSidebar.vue` | Modify | Drop `fork-session` emit passthrough |
| `src/components/sidebar/SidebarRail.spec.ts` | Modify | Drop dead `ipc/provider` mock |
| `src/components/workspace/WorkspaceTabBar.vue` | Modify | Drop `runningSessions` prop and running-status dot |
| `src/components/workspace/WorkspaceTabBar.spec.ts` | Modify | Drop running-status tests |
| `src/components/CommandPalette.spec.ts` | Modify | Drop dead `ipc/provider` mock |
| `src/utils/chatDensity.ts` | Modify | Rename `AnalyzedTool.streaming` to `incomplete` |
| `src/utils/chatDensity.spec.ts` | Modify | Rename coverage |
| `src/utils/logger.ts` | Modify | Doc examples stop referencing provider modules |
| `src/test/factories.ts` | Modify | Remove `makeProviderEvent`, provider store mock factory, `makePasteCacheEntry`, `makeAttachment`, `mockSavePasteImage`; rename `makeStreamingTool` to `makeIncompleteTool`; repoint `ImageRef` import |

Inventory totals: 1 created, 55 deleted (33 claudius-core, 2 src-tauri, 20 frontend), 70 modified (17 claudius-core, 3 src-tauri, 50 frontend).

## Data Model Changes

None. No database schema changes. Type-level relocations only: Rust `ImageRef` moves from `core/paste_cache/types.rs` to `core/browser/types.rs` with identical shape and serde representation (`{ path: String, display_name: Option<String> }`), so existing JSONL parsing and the `SessionMessage.attachments` wire format are byte-identical. The TS mirror moves from `ipc/provider.ts` to `types/browser.ts` with an identical interface.

## API Changes

**Removed Tauri commands (14):** `execute_prompt`, `resume_session`, `continue_session`, `cancel_execution`, `fork_session`, `get_running_sessions`, `get_model_config`, `respond_to_permission`, `shutdown_session`, `save_paste_image`, `delete_paste_image`, `delete_session_paste_cache`, `promote_pending_paste_cache`, `gc_pending_paste_cache`.

**Removed Tauri events (3):** `claudius:provider:event`, `claudius:provider:completed`, `claudius:provider:error`.

**New internal API (not IPC):** `claudius_core::shared::claude_launch::{prepare_launch_env, ClaudeLaunchSpec, ClaudeLaunchEnv, ENV_CLAUDECODE, ENV_ANTHROPIC_API_KEY, ENV_CLAUDE_CONFIG_DIR}`, consumed by `pty-terminal-core` next.

No new or modified IPC endpoints. `src/types/generated/` is unchanged (it contains only `CommandError`).

## Test Strategy

All Rust tests run via `cargo test -p claudius-core` (never `-p claudius`). Frontend tests are Vitest, co-located `.spec.ts`, with mocking at the IPC wrapper layer only.

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `shared/claude_launch.rs` | co-located `#[cfg(test)]` | `remove_vars` always contains both strip targets; `CLAUDE_CONFIG_DIR` in `set_vars` only when `config_dir` provided; working directory passthrough (Some and None); `extra_env` passthrough and ordering; default spec produces strips-only output |
| `core/browser/types.rs` (relocated `ImageRef`) | co-located | Serde round-trip tests moved with the struct; `features/browser/jsonl_parser.rs` image-extraction tests pass unchanged |
| `core/hooks.rs` | co-located | Registry run order and short-circuiting still covered with the slimmed `pre_think` signature |
| `core/config/schema.rs` | co-located | Defaults, empty TOML, partial TOML, and logging-section tests rewritten without `models`/`provider` sections |
| `commands/error.rs` (claudius-core) | co-located | Browser/Settings/Skill conversions and redaction still covered; provider/paste-cache conversion tests deleted |
| `src/composables/SessionController.ts` | `SessionController.spec.ts`, `SessionController.transform.spec.ts` | Transform spec retained green (R-004.4 anchor); construction, loadPreview pagination, loadOlderMessages auto-load cap, dispose reset |
| `src/composables/useSessionControllers.ts` | `useSessionControllers.spec.ts` | create/get/dispose/disposeAll, getControllerBySessionId; no listener tests remain |
| `src/composables/useTodoTracker.ts` | `useTodoTracker.spec.ts` | `restoreFromFiles` happy path, empty-dir false return, IPC failure tolerance (mock `@/ipc/browser`), derived counts, reset |
| `src/composables/useContentPanel.ts` | `useContentPanel.spec.ts` | Sections build with all sessions idle (RECENT populated, ACTIVE empty, activeCount 0); lazy loading watcher unchanged |
| `src/composables/useGroupStatus.ts` | `useGroupStatus.spec.ts` | `computeAggregateStatus` pure cases retained; `getGroupStatus` returns idle |
| `src/composables/usePaletteSearch.ts` | `usePaletteSearch.spec.ts` | Scoring without running boost; recency boost still applies |
| `src/components/SessionView.vue` | `SessionView.spec.ts` | Renders ChatThread for preview messages, no input/cancel affordance, todo restore on sessionId change, scroll save/restore |
| `src/components/MessageImageGallery.vue` | `MessageImageGallery.spec.ts` | Thumbnail render from `ImageRef[]`, broken-image placeholder, lightbox open with `LightboxImage` mapping |
| `src/components/ImageLightbox.vue` | `ImageLightbox.spec.ts` | Open/close/navigate over `LightboxImage[]`; broken state rendering |
| `src/components/sidebar/NewSessionModal.vue` | `NewSessionModal.spec.ts` | Carousel navigation and pendingSession creation without image entries |
| `src/components/ToolOneliner.vue` / `ToolGroup.vue` | co-located specs | Incomplete tool renders neutral row (no pill); group header neutral |
| `src/components/workspace/WorkspaceTabBar.vue` | `WorkspaceTabBar.spec.ts` | Tabs render without status dots |
| `src/App.vue` | `App.spec.ts` | Boot, tab open/close, pendingSession flow without provider store |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `makeIncompleteTool()` | `src/test/factories.ts` | Renamed from `makeStreamingTool`; `AnalyzedTool` with `incomplete: true` |
| Removed: `makeProviderEvent`, provider store mock, `makePasteCacheEntry`, `makeAttachment`, `mockSavePasteImage` | `src/test/factories.ts` | Deleted with their consumers; not abandoned in place |

No new shared factories are needed; `makeSession`, `makeProject`, browser factories are untouched.

### What NOT to Test

- The deleted code (its tests are deleted with it; no skipped or commented-out suites may remain)
- Barrel files (`mod.rs`, `index.ts`) and `Cargo.toml`/config edits (covered by compile and lint gates)
- `cargo tauri dev` launch behavior (manual verification gate, not automated)
- `StreamingPill`/`ChatInput` interaction behavior (deleted surfaces)
- `convertFileSrc` internals (Tauri API; mocked at module boundary as today)

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Launch module home | `shared/claude_launch.rs` | `features/claude_launch/` with barrel; `features/pty/launch.rs` skeleton | Passes the shared litmus test (only `std` + `tracing`, zero core imports); cross-spec contract names this as primary; avoids `features/mod.rs` contention if specs run in parallel |
| 2 | Launch module API shape | Pure data (`ClaudeLaunchSpec` in, `ClaudeLaunchEnv` out) | Trait abstraction over command builders; generic function with builder closures | Cross-spec contract pins data-not-mutation; works identically for `std::process::Command` and portable-pty `CommandBuilder`; trivially testable without process spawning |
| 3 | `extra_env` field on the spec | Include it now | Add later in pty-terminal-core | Lets PTY pass `CLAUDE_CODE_NO_FLICKER=1` (ADR-016 decision 8) without modifying this module after handoff; one Vec field, no speculation beyond a named ADR requirement. pty-terminal-core's launch task consumes `extra_env` for `CLAUDE_CODE_NO_FLICKER=1` (that sibling spec is being aligned to do so), so the field has a concrete consumer |
| 4 | `ImageRef` Rust home | `core/browser/types.rs` | New `core/browser/image.rs`; `shared/` | Its only surviving consumers are `SessionMessage.attachments` (same file) and `jsonl_parser`; co-locating with the consumer matches the standards type-placement rule; `shared/` rejected because it is a domain wire type, not a pure utility |
| 5 | `ModelConfig` in scaffolding traits | Strip params/fields outright | Inline a minimal stub model type; keep `core/model_router` types only | Founder ruling: prune; scaffolding has zero implementations, so the parameters carry no information; recoverable from `headless-final` |
| 6 | Controller `state`/`SessionState` | Delete entirely | Keep with a reduced enum (`idle`/`previewed`) | Every meaningful state transition was execution-driven; preview status is already observable via `previewLoaded`; ADR-014 amendment re-scopes controllers, and pty-terminal-core will introduce pane-status state of its own |
| 7 | Todo tracker live watcher | Remove; file-restore only | Repoint watcher at preview transcripts | Watcher keyed items by `toolId` while `restoreFromFiles` keys by file id; against static previews the watcher only creates duplicate/competing entries; task files are the canonical feed per founder ruling |
| 8 | `AnalyzedTool.streaming` | Rename to `incomplete`, neutral row in ToolOneliner | Keep field name; delete the branch and render incomplete as failed | `result === null` in a historical transcript means interrupted, not live; rename satisfies the no-stale-execution-language rule (R-004.8) with small churn; rendering as FAIL would misreport history |
| 9 | `useContentPanel` ACTIVE/RECENT machinery | Keep, with status pinned `'idle'` | Strip sections down to a flat recency list | R-004.3 only requires dropping the running check; the section machinery is the panel's layout contract and pty/JSONL-tailing milestones will re-light real statuses into the same shape |
| 10 | `ImageLightbox` input type | New slim `LightboxImage` exported from the component | Move `Attachment` type out of deleted `useImagePaste`; reuse `ImageRef` directly | Lightbox reads only path/name/broken; `Attachment` drags the whole `PasteCacheEntry` shape along; `ImageRef` alone cannot carry per-thumbnail broken state |
| 11 | `ClaudiusConfig` managed state | Drop `.manage(config)` | Keep managed for future commands | Its only command consumer was `get_model_config`; dead managed state violates R-003.6's spirit; trivially re-added when a real consumer appears |
| 12 | specta bindings | No regeneration; update the ignored export test's command list only | Run full bindings regeneration | `src/types/generated/` contains only the hand-maintained `CommandError`; provider TS types were always hand-written in `src/ipc/`, so there is nothing to regenerate (R-003.5 satisfied by inspection) |
| 13 | `ChatEmptyState.vue` | Delete | Leave dormant | Zero consumers found by grep; it is live-execution copy ("Send a message to get started"); leaving it violates the no-orphans gate (R-006.6) |
| 14 | Fork surfaces (`forkMode`, fork menu/palette action) | Delete across controller, sidebar, palette | Keep as dormant UI | Fork only exists as a send-path variant (`--fork-session`); with send gone it is unreachable; pane-based resume/fork semantics are roadmap Open Question 1, owned by terminal-grid |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Hidden compile-time coupling to deleted modules surfaces late (deep import not caught in this inventory) | Med | Med | Delete bottom-up per section with `cargo check` / `vitest --run` after each; grep gates in Section 6 are run before the final commit, not only at the end |
| Launch env extraction drifts from the deleted original (e.g. missed strip) and pty-terminal-core inherits the bug | High | Low | Extraction is a verbatim lift of process.rs lines ~109-139/252-267 with tests asserting the exact var names; the extraction commit lands while process.rs still exists, so reviewers can diff side by side (R-001.4) |
| Historical previews regress for sessions with interrupted tools once StreamingPill is gone | Med | Med | ToolOneliner incomplete-row rendering is explicitly specified and tested; manual launch gate includes opening a session with a result-less tool call |
| Image thumbnail regression from the dual `ImageRef` relocation (Rust + TS) | Med | Low | Shape kept byte-identical on both sides; existing jsonl_parser tests and MessageImageGallery specs act as the contract; manual gate opens a session with `[Image: ...]` markers |
| Large test churn masks a real failure (hundreds of assertions touched) | Med | Med | `SessionController.transform.spec.ts` is the designated must-stay-green anchor (R-004.4); suites are pruned, never skipped; Biome and clippy run with warnings denied |
| Parallel session conflict with pty-terminal-core on `lib.rs` and barrels (roadmap Open Question 4) | Med | Med | This spec lands first per the roadmap dependency graph; the launch module living in `shared/` removes the `features/mod.rs` touchpoint; remaining overlap (`lib.rs`) is sequenced, not merged |
| Removing `.manage(config)` or the exit hook breaks startup in a non-obvious way | Low | Low | R-003.6 gate: `cargo tauri dev` boots with no managed-state errors; the exit hook removal is safe because no persistent processes exist after teardown |
| `config.toml` files in the wild contain `[models]`/`[provider]` sections | Low | High | Serde ignores unknown fields by design (standards section 8: `deny_unknown_fields` is never used), so stale user config files keep loading |

## Review

_Not yet reviewed. Run `/spec-review headless-teardown` to analyze this document against the codebase._

---

**Note for CLAUDE.md Documentation Reference table:** the following sources used by this design are not yet cataloged there and are recommended additions: `docs/adr/016-embedded-terminal-architecture.md` (Architecture), `docs/roadmaps/terminal-pivot/roadmap.md`, `docs/roadmaps/terminal-pivot/domain-analysis.md`, and `docs/roadmaps/terminal-pivot/platform-inventory.md` (Architecture).
