# Tasks: Paginated Preview

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Add `SessionPage` type and barrel export
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/browser/types.rs`, `crates/claudius-core/src/core/browser/mod.rs`
- **Requirements:** R-001.2, R-001.3, R-006.2, R-006.5
- **Effort:** S
- **Details:** Add the `SessionPage` struct to `core/browser/types.rs` with fields: `messages: Vec<SessionMessage>`, `total_count: u32`, `offset: u32`, `has_more: bool`. Derive `Debug`, `Clone`, `Serialize`, `Deserialize`, `Type` (specta). Add `SessionPage` to the barrel re-export in `core/browser/mod.rs`. Reference: `docs/standards.md` (barrel export pattern), design Section 1.
- **Done when:** `SessionPage` is importable via `claudius_core::core::browser::SessionPage` and `cargo check -p claudius-core` passes.
- **Depends on:** None

### T-002: Add `load_session_page` to `ProjectSource` trait
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/browser/traits.rs`
- **Requirements:** R-006.4, R-001.2
- **Effort:** S
- **Details:** Add `async fn load_session_page(&self, session_id: &str, file_path: &str, offset: Option<u32>, limit: Option<u32>) -> Result<SessionPage>` method to the `ProjectSource` trait. The method must be `async fn` to match the trait's `#[async_trait]` attribute — all existing methods on `ProjectSource` are `async fn`. Import `SessionPage` from `super::types`. The existing `load_session` method stays unchanged. Reference: design Section 2, `docs/standards.md` (async_trait policy — core traits use `#[async_trait]`).
- **Done when:** Trait compiles with the new method. `FsProjectSource` will not compile until T-005 — that's expected.
- **Depends on:** T-001

## Core Implementation

### T-003: Implement in-memory session cache
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/session_cache.rs` (create), `crates/claudius-core/src/features/browser/mod.rs`
- **Requirements:** R-001.2 (supports fast pagination by avoiding re-parse)
- **Effort:** M
- **Details:** Create `session_cache.rs` in `features/browser/`. Implement:
  - `CachedSession` struct: `messages: Arc<Vec<SessionMessage>>`, `file_mtime: SystemTime`, `cached_at: Instant`. The messages are stored as `Arc<Vec<SessionMessage>>` internally so that `get_or_parse` returns a cheap `Arc::clone()` rather than cloning the entire message vector on every page request.
  - Module-level `static SESSION_CACHE: Mutex<HashMap<PathBuf, CachedSession>>` using `std::sync::Mutex` (sync-only, no `.await` crossing).
  - `pub fn get_or_parse(file_path: &str) -> Result<Arc<Vec<SessionMessage>>>`: cache hit = path match + mtime match + TTL < 60s. On miss, call `super::jsonl_parser::load_session(file_path)`, wrap result in `Arc::new(messages)`, store in cache, return `Arc::clone()`. On hit, return `Arc::clone(&cached.messages)` — this is O(1), no data copying.
  - `pub fn evict(file_path: &str)`: remove entry by path.
  - `pub fn clear()`: flush all entries.
  - Register `pub mod session_cache;` in `features/browser/mod.rs`.
  - Use `std::sync::LazyLock` for the static (Rust 1.80+). Reference: design Section 1 (cache details), `docs/standards.md` (cancellation safety — `std::sync::Mutex` for sync-only).
- **Done when:** `cargo check -p claudius-core` passes. Cache is usable from `jsonl_parser.rs`.
- **Depends on:** T-001

### T-004: Implement `load_session_page` in JSONL parser
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/jsonl_parser.rs`
- **Requirements:** R-001.2, R-001.3, R-001.4
- **Effort:** M
- **Details:** Add `pub fn load_session_page(file_path: &str, offset: Option<u32>, limit: Option<u32>) -> Result<SessionPage>` alongside existing `load_session()`. Implementation:
  - Call `session_cache::get_or_parse(file_path)` to get the full deduplicated message vec.
  - When both `offset` and `limit` are `None`, return all messages wrapped in `SessionPage { messages: all, total_count, offset: 0, has_more: false }`.
  - When `limit` is `Some(n)`, apply tail-based slicing: `start_idx = max(0, total - offset - limit)`, `end_idx = total - offset`. Clamp to bounds.
  - Set `has_more = start_idx > 0`.
  - Edge case: if offset >= total, return empty slice with `has_more = false`.
  - The existing `load_session()` function is NOT modified. Reference: design Section 1 (offset semantics).
- **Done when:** `cargo check -p claudius-core` passes. Function is callable with all offset/limit combinations described in design.
- **Depends on:** T-003

### T-005: Implement `load_session_page` on `FsProjectSource`
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/scanner.rs`
- **Requirements:** R-006.4
- **Effort:** S
- **Details:** Implement the `load_session_page` trait method on `FsProjectSource`. Pattern matches the existing `load_session`: check file existence (return `BrowserError::SessionNotFound` if missing), then delegate to `jsonl_parser::load_session_page(file_path, offset, limit)`. Reference: design Section 2.
- **Done when:** `cargo check -p claudius-core` passes. The full trait is satisfied.
- **Depends on:** T-002, T-004

### T-006: Add `load_session_page` Tauri command and register it
- **Status:** [x]
- **Files:** `src-tauri/src/commands/browser.rs`, `src-tauri/src/lib.rs`
- **Requirements:** R-006.1, R-006.2
- **Effort:** S
- **Details:** Add a new `load_session_page` command in `src-tauri/src/commands/browser.rs` following the same pattern as the existing `load_session` command. Parameters: `session_id: String`, `file_path: String`, `offset: Option<u32>`, `limit: Option<u32>`, `source: State<'_, Arc<dyn ProjectSource>>`. Returns `Result<SessionPage, CommandError>`. Add `#[instrument]`, `#[tauri::command]`, `#[specta::specta]` attributes. Import `SessionPage` from `claudius_core::core::browser`. Register in `src-tauri/src/lib.rs` handler builder alongside existing browser commands. Reference: design Section 3, `docs/standards.md` (thin handler pattern).
- **Done when:** `cargo check -p claudius` passes. Command is registered in the Tauri handler.
- **Depends on:** T-005

### T-007: Add `SessionPage` TypeScript type and IPC wrapper
- **Status:** [x]
- **Files:** `src/types/browser.ts`, `src/ipc/browser.ts`
- **Requirements:** R-006.3, R-006.5
- **Effort:** S
- **Details:** Add `SessionPage` interface to `src/types/browser.ts` matching the Rust struct: `messages: SessionMessage[]`, `total_count: number`, `offset: number`, `has_more: boolean`. Add `invokeLoadSessionPage(sessionId, filePath, offset?, limit?): Promise<SessionPage>` to `src/ipc/browser.ts` using `typedInvoke`. Follow existing IPC wrapper conventions — JSDoc, snake_case params to Tauri. Reference: design Section 3, existing `invokeLoadSession` as template.
- **Done when:** `bun run typecheck` passes. IPC wrapper is importable.
- **Depends on:** T-006

### T-008: Add pagination state and `loadOlderMessages` to SessionController
- **Status:** [x]
- **Files:** `src/composables/SessionController.ts`, `src/types/session.ts`
- **Requirements:** R-001.5, R-004.1, R-004.2, R-004.3, R-004.4, R-004.5, R-004.6
- **Effort:** M
- **Details:** Update `SessionControllerInterface` in `src/types/session.ts` to add: `hasMoreMessages: Ref<boolean>`, `isLoadingOlder: Ref<boolean>`, `totalMessageCount: Ref<number>`, `loadOlderError: Ref<string | null>`, `loadOlderMessages(): Promise<void>`. In `SessionController.ts`:
  - Add `PAGE_SIZE = 50` constant.
  - Add reactive refs: `hasMoreMessages`, `isLoadingOlder`, `totalMessageCount`, `loadOlderError: Ref<string | null>` (initially `null`).
  - Add private state: `currentOffset: number`, `sessionFilePath: string | null`.
  - Refactor `loadPreview()` to call `invokeLoadSessionPage(sessionId, filePath, 0, PAGE_SIZE)` instead of `invokeLoadSession()`. Set `totalMessageCount`, `hasMoreMessages`, `currentOffset` from the response.
  - Implement `loadOlderMessages()`: guard on `!hasMoreMessages || isLoadingOlder`, set `isLoadingOlder = true`, reset `loadOlderError = null`, call IPC with `currentOffset` and `PAGE_SIZE`, transform messages, prepend to `messages.value`, update `currentOffset` and `hasMoreMessages`, set `isLoadingOlder = false`. Wrap in try/catch — on error, set `loadOlderError` to the error message string, log error, reset `isLoadingOlder`, do not throw. On success, reset `loadOlderError = null`.
  - Update `dispose()` to reset all new state.
  - Reference: design Section 4, `docs/adr/014-session-controller-architecture.md`.
- **Done when:** `bun run typecheck` passes. Controller exposes new reactive state and methods.
- **Depends on:** T-007

### T-009: Create `usePrependScroll` composable
- **Status:** [x]
- **Files:** `src/composables/usePrependScroll.ts` (create)
- **Requirements:** R-005.1, R-005.2, R-005.3, R-005.4
- **Effort:** S
- **Details:** Create `usePrependScroll(containerRef: Ref<HTMLElement | null>)` composable returning `{ beforePrepend, afterPrepend }`. `beforePrepend()`: capture `scrollTop` and `scrollHeight` from container. `afterPrepend()`: await `nextTick()`, read new `scrollHeight`, compute `delta = newScrollHeight - oldScrollHeight`, set `scrollTop = oldScrollTop + delta`. In column-reverse layout, prepended content shifts the visual viewport — the delta addition compensates. No-op if `containerRef.value` is null. Reference: design Section 5 (column-reverse scroll math).
- **Done when:** `bun run typecheck` passes. Composable is importable.
- **Depends on:** None (can run in parallel with T-003–T-008)

### T-010: Add sentinel, skeletons, and IntersectionObserver to ChatThread
- **Status:** [x]
- **Files:** `src/components/ChatThread.vue`, `src/components/SessionView.vue`
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-003.1, R-003.2, R-003.3, R-003.4, R-005.5
- **Effort:** M
- **Details:** In `ChatThread.vue`:
  - Add props: `hasMoreMessages: boolean`, `isLoadingOlder: boolean`.
  - Add emit: `@load-older`.
  - Add sentinel `<div>` with template ref AFTER the message `v-for` loop in DOM order, inside `v-if="hasMoreMessages"`. **Important:** ChatThread uses `flex-direction: column-reverse`, which means the first DOM child renders at the visual BOTTOM. Placing the sentinel after the messages in DOM order puts it at the visual TOP — which is the correct position for "scroll to top to load older" detection. Test this visually, as column-reverse inverts all DOM-order intuition.
  - Create `IntersectionObserver` in `onMounted` (root = scroll container, `rootMargin: '0px 0px 100px 0px'` — bottom margin in CSS terms maps to visual top in column-reverse). Observe the sentinel. On intersection, emit `load-older`. Disconnect in `onBeforeUnmount`.
  - Add 3 skeleton placeholder `<div>` elements visible when `isLoadingOlder` is true. Alternate user/assistant layout (user: 60% width, assistant: full-width 2 lines). CSS shimmer animation via `@keyframes`. Add `aria-busy="true"` on skeleton container, `role="status"` with sr-only text "Loading older messages".
  - Add error state slot: if loading fails, show inline error with retry button emitting `@load-older`.
  - Add `overflow-anchor: auto` to `.chat-thread` CSS.
  In `SessionView.vue`:
  - Pass `:has-more-messages` and `:is-loading-older` from controller refs to ChatThread.
  - Handle `@load-older`: call `beforePrepend()`, then `controller.loadOlderMessages()`, then `afterPrepend()`.
  - Initialize `usePrependScroll` with the ChatThread scroll container ref.
  - Reference: design Sections 6 and 7, `docs/standards/accessibility.md` (ARIA attributes).
- **Done when:** `bun run typecheck` passes. Sentinel, skeletons, and observer are wired. Props/events flow correctly.
- **Depends on:** T-008, T-009

## Testing

### T-011: Tests for session cache
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/session_cache.rs` (co-located `#[cfg(test)]`)
- **Requirements:** R-001.2
- **Effort:** M
- **Details:** Add co-located test module. Tests:
  - Cache hit returns same data on second call (write temp JSONL file, call `get_or_parse` twice, assert second call returns without re-reading file).
  - Mtime change triggers re-parse (write file, cache it, modify file content + touch mtime, assert re-parsed).
  - TTL expiry triggers re-parse (may need to mock `Instant` or use a short TTL for testing — consider a `#[cfg(test)]` TTL override).
  - `evict()` removes entry and next call re-parses.
  - `clear()` flushes all entries.
  - Concurrent access does not panic (spawn multiple threads calling `get_or_parse` simultaneously).
  - Call `clear()` in each test's setup to avoid cross-test cache pollution from the static. Reference: design test strategy.
- **Done when:** `cargo test -p claudius-core session_cache` passes with 5+ tests.
- **Depends on:** T-003

### T-012: Tests for `load_session_page` pagination slicing
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/jsonl_parser.rs` (co-located `#[cfg(test)]`)
- **Requirements:** R-001.2, R-001.3, R-001.4
- **Effort:** M
- **Details:** Add tests to the existing `#[cfg(test)]` module in `jsonl_parser.rs`. Tests:
  - Tail pagination: 200-message file, `offset=0, limit=50` returns messages `[150..200]`, `total_count=200`, `has_more=true`.
  - Second page: `offset=50, limit=50` returns `[100..150]`, `has_more=true`.
  - Last page: `offset=150, limit=50` returns `[0..50]`, `has_more=false`.
  - Past end: `offset=200, limit=50` returns empty, `has_more=false`.
  - Full load: `offset=None, limit=None` returns all 200 messages, `has_more=false`.
  - Small file: 10-message file, `offset=0, limit=50` returns all 10, `has_more=false`.
  - Empty file: returns 0 messages, `total_count=0`, `has_more=false`.
  - Boundary: `offset=0, limit=200` on 200 messages returns all, `has_more=false`.
  - Dedup before slice: file with streaming dupes, verify `total_count` reflects post-dedup count and slicing operates on deduped array.
  - Create temp JSONL files with helper function for message generation. Clear cache between tests. Reference: design test strategy, design Section 1 (offset semantics).
- **Done when:** `cargo test -p claudius-core load_session_page` passes with 8+ tests.
- **Depends on:** T-004

### T-013: Tests for SessionController pagination
- **Status:** [x]
- **Files:** `src/composables/SessionController.spec.ts`
- **Requirements:** R-004.1, R-004.2, R-004.3, R-004.4, R-004.5, R-004.6, R-001.5
- **Effort:** M
- **Details:** Add tests to the existing `SessionController.spec.ts`. Mock `invokeLoadSessionPage` from `@/ipc/browser`. Tests:
  - `loadPreview` calls `invokeLoadSessionPage` with `offset=0, limit=50`.
  - `loadPreview` sets `totalMessageCount`, `hasMoreMessages=true` (when total > page size), `messages` populated.
  - `loadPreview` sets `hasMoreMessages=false` when total <= page size.
  - `loadOlderMessages` calls IPC with correct offset (e.g., 50 after first load), prepends messages to `messages.value`.
  - `loadOlderMessages` updates `hasMoreMessages` after loading final chunk.
  - Concurrent guard: call `loadOlderMessages` twice concurrently, assert only one IPC call is made.
  - No-op when `hasMoreMessages` is false.
  - Error handling: IPC rejects, `isLoadingOlder` resets to false, `messages` unchanged.
  - Use `makeSessionPage()` and `makeSessionMessages()` factories (add to `src/test/factories.ts`). Reference: design test strategy, `src/test/factories.ts` (existing factory pattern).
  - **Breaking change:** Existing tests in `src/composables/SessionController.spec.ts` that mock `invokeLoadSession` (from `@/ipc/browser`) will break after T-008 changes `loadPreview` to call `invokeLoadSessionPage` instead. Update all existing `loadPreview` tests to mock `invokeLoadSessionPage` and return `SessionPage` objects. The affected file is `src/composables/SessionController.spec.ts` — search for `invokeLoadSession` mock setup (currently around lines 31-46) and replace with `invokeLoadSessionPage` mocks.
- **Done when:** `bun run test -- SessionController` passes with 6+ new tests AND all pre-existing tests still pass with updated mocks.
- **Depends on:** T-008

### T-014: Tests for `usePrependScroll` composable
- **Status:** [x]
- **Files:** `src/composables/usePrependScroll.spec.ts` (create)
- **Requirements:** R-005.1, R-005.2, R-005.3, R-005.4
- **Effort:** S
- **Details:** Create co-located test file. Tests:
  - Delta compensation: mock container element with `scrollTop=100`, `scrollHeight=500`. After "prepend" (scrollHeight becomes 700), verify `scrollTop` set to `100 + 200 = 300`.
  - No-op when container ref is null — no errors thrown.
  - Column-reverse semantics: verify the composable's delta calculation holds for the column-reverse case (scrollTop increases when scrolling up, delta is additive).
  - Use `document.createElement('div')` with mocked `scrollTop`/`scrollHeight` getters via `Object.defineProperty`. Reference: design test strategy, design Section 5.
- **Done when:** `bun run test -- usePrependScroll` passes with 3+ tests.
- **Depends on:** T-009

### T-015: Add test factories for `SessionPage` and bulk `SessionMessage`
- **Status:** [x]
- **Files:** `src/test/factories.ts`
- **Requirements:** (supports T-013, T-014)
- **Effort:** S
- **Details:** Add to `src/test/factories.ts`:
  - `makeSessionPage(overrides?)`: returns `SessionPage` with defaults `{ messages: [], total_count: 0, offset: 0, has_more: false }`. Import `SessionPage` from `@/types/browser`.
  - `makeSessionMessages(count, overrides?)`: generate `count` `SessionMessage` objects with sequential UUIDs (`msg-1`, `msg-2`, ...), alternating `message_type` (user/assistant), `TextContent` for user messages, `Blocks` with a single text block for assistant messages. Follow the existing `SessionMessage` interface in `src/types/browser.ts`.
- **Done when:** Both factories are importable and produce valid typed objects.
- **Depends on:** T-007

## Verification

### T-016: Full build and test verification
- **Status:** [x]
- **Files:** (all)
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4, R-001.5, R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-003.1, R-003.2, R-003.3, R-003.4, R-004.1, R-004.2, R-004.3, R-004.4, R-004.5, R-004.6, R-005.1, R-005.2, R-005.3, R-005.4, R-005.5, R-006.1, R-006.2, R-006.3, R-006.4, R-006.5
- **Effort:** S
- **Details:** Run the full verification suite:
  - `cargo check -p claudius-core` — no warnings
  - `cargo test -p claudius-core` — all existing + new tests pass
  - `cargo check -p claudius` — Tauri shell compiles with new command
  - `bun run typecheck` — no TypeScript errors
  - `bun run test` — all frontend tests pass
  - `bun run lint` — Biome finds no issues
  - Verify `SessionPage` type is used end-to-end: Rust struct -> Tauri command -> IPC wrapper -> SessionController
  - Verify backward compatibility: existing `load_session` command and `invokeLoadSession` still work unchanged
- **Done when:** All commands pass with zero errors. No regressions in existing test suite.
- **Depends on:** T-011, T-012, T-013, T-014, T-015

---

## Summary

**Total:** 16/16 complete | **In Progress:** 0 | **Skipped:** 0

## Review

**Status:** PASS — findings addressed
**Reviewed:** 2026-03-20
**Phase:** Tasks

### Review Checklist
- [x] All file paths in Files fields match actual or to-be-created files
- [x] R-number cross-references are valid
- [x] No task creates a test that duplicates an existing test file
- [x] Dependency chain is consistent and non-circular
- [x] Effort estimates are reasonable for the actual scope
- [x] Library/tool references exist in dependency manifests
- [x] Every R-number from requirements.md appears in at least one task
- [x] Tasks include standard enforcement steps (linting, type-checking) if project uses them
- [x] Standard project practices are represented (ADR creation, migrations, changelog updates)

### Codebase Findings

_All 5 actionable findings from the initial review have been addressed in the task descriptions above. See summary below._

#### Resolved

- **[CONFLICT] T-010 column-reverse sentinel placement** -- Fixed. Sentinel now specified as AFTER the message `v-for` loop in DOM order (visual top in column-reverse). rootMargin adjusted. Visual testing note added.
- **[CONFLICT] T-008 missing `loadOlderError` ref** -- Fixed. Added `loadOlderError: Ref<string | null>` to controller interface and reactive state. Error set on catch, reset on success. ChatThread error/retry UI reads from this ref.
- **[STANDARDS] T-002 missing `async` keyword** -- Fixed. Method signature now explicitly `async fn load_session_page(...)` matching the trait's `#[async_trait]` pattern.
- **[WARNING] T-003 cache Arc ownership** -- Fixed. `CachedSession` now stores `Arc<Vec<SessionMessage>>` internally. `get_or_parse` returns `Arc::clone()` (O(1), no data copying).
- **[WARNING] T-013 existing test breakage** -- Fixed. Added explicit note about breaking change to existing `loadPreview` tests and the mock migration from `invokeLoadSession` to `invokeLoadSessionPage`.

#### Unresolved (non-blocking)

- **T-015 dependency note** -- Listing T-007 is technically correct; `SessionMessage` already exists. No task change needed.
- **T-010 scroll coordination approach** -- Design leaves two options; task implementer should pick one definitively during execution. Recommend ChatThread owns `usePrependScroll` internally.
- **T-003 `LazyLock` version note** -- Redundant but harmless. Left as-is.
- **T-011 `clear()` test isolation** -- Fragile with parallel tests. Implementer should consider `#[serial]` from `serial_test` crate.
- **T-016 missing T-010 dependency** -- Should also depend on T-010. Minor; won't block execution order in practice.
