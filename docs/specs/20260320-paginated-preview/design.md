# Design: Paginated Preview

## Technical Overview

This feature introduces paginated JSONL session loading across the full stack: Rust parser, Tauri command, IPC wrapper, SessionController, and ChatThread. The current `load_session` pipeline reads an entire JSONL file, parses all lines, deduplicates, and returns every displayable message in a single shot. For large sessions (500-1000+ messages, 10MB+), this means the user stares at a blank chat thread until the whole file is processed.

The approach: parse-once, serve-many. The Rust layer gains an in-memory cache of parsed+deduplicated messages, keyed by file path. The first request parses the full file and caches the result. Subsequent pagination requests (offset/limit) slice from the cache with zero I/O. The frontend loads the last 50 messages immediately on tab open, then auto-loads older chunks as the user scrolls toward the top via an IntersectionObserver sentinel.

The pagination API (offset/limit/total_count) is intentionally generic — when the backend migrates from JSONL to SQLite, only the cache layer changes. The frontend contract stays identical.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| Session Controllers (ADR-014) | Complete | Controller owns `messages`, `previewLoaded`, and `loadPreview()`. Pagination state (`hasMoreMessages`, `isLoadingOlder`, `totalMessageCount`, `loadOlderMessages`) extends the controller. |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Session Controller ADR | `docs/adr/014-session-controller-architecture.md` | Controller owns messages, preview loading, per-session state. Pagination state is a natural extension. |
| Claude Data Integration ADR | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for JSONL files. Pagination reads the same files, just returns slices. |
| Persistent Process ADR | `docs/adr/012-persistent-process-architecture.md` | Live streaming messages are separate from preview pagination. No conflict. |
| Web Portability ADR | `docs/adr/009-web-portability.md` | IntersectionObserver and overflow-anchor are web-standard APIs. No Tauri-specific dependencies in the pagination UI. |
| Coding Standards | `docs/standards.md` | Barrel exports, trait-based DI, error handling, test co-location, IPC wrapper patterns. |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL line format, deduplication rules, sidechain filtering. |
| Accessibility Standards | `docs/standards/accessibility.md` | Skeleton placeholders need `aria-busy`, loading sentinel needs `role="status"`. |
| Session Controller Spec | `docs/specs/20260320-session-controllers/` | Implementation details for the controller this spec extends. |
| Browser Error Types | `crates/claudius-core/src/core/browser/error.rs` | `BrowserError` enum — no new variants needed. |

## Technical Approach

### Section 1: Rust JSONL Parser — Paginated Return Type and Cache

**Current state:** `jsonl_parser::load_session(file_path: &str) -> Result<Vec<SessionMessage>>` reads the entire file, filters, deduplicates, and returns all messages. `FsProjectSource::load_session()` delegates directly. The Tauri command returns the bare `Vec<SessionMessage>`.

**Changes:**

1. **New return type `SessionPage`** in `core/browser/types.rs`:
   ```
   SessionPage {
     messages: Vec<SessionMessage>  // The requested slice
     total_count: u32               // Total displayable messages after dedup
     offset: u32                    // Starting index of this slice
     has_more: bool                 // true if offset > 0 (more older messages exist)
   }
   ```
   Derives `Serialize`, `Deserialize`, `Type` (specta) for IPC boundary crossing.

2. **New function `load_session_page()`** in `jsonl_parser.rs` alongside the existing `load_session()`:
   - Signature: `pub fn load_session_page(file_path: &str, offset: Option<u32>, limit: Option<u32>) -> Result<SessionPage>`
   - When both `offset` and `limit` are `None`, delegates to the existing `load_session()` and wraps the result in a `SessionPage` with `offset: 0`, `has_more: false` — this preserves backward compatibility.
   - When `limit` is `Some(n)`, performs tail-based pagination: `offset` counts from the **end** (offset=0 means "last N messages"). This matches the UX of showing newest messages first.
   - Internally calls the cache (see below) to avoid re-parsing.

3. **In-memory parsed session cache** as a new file `features/browser/session_cache.rs`:
   - Module-level `static` using `std::sync::Mutex<HashMap<PathBuf, CachedSession>>`.
   - `CachedSession` holds `{ messages: Vec<SessionMessage>, file_mtime: SystemTime, cached_at: Instant }`.
   - `get_or_parse(file_path) -> Result<Arc<Vec<SessionMessage>>>`: checks cache hit (path match + mtime match + TTL < 60s). On miss, reads and parses the full file, stores in cache, returns a clone.
   - `evict(file_path)`: manual eviction for tests.
   - `clear()`: flush entire cache (app shutdown / test cleanup).
   - The cache is intentionally simple — no async, no LRU, no size limit. Sessions are small enough in memory (a 10MB JSONL file produces ~2-5MB of `SessionMessage` structs) and the 60-second TTL bounds growth.

4. **Offset semantics (tail-based):**
   - The frontend always wants "the last N messages" first, then "the N before that."
   - `offset=0, limit=50` on a 200-message session returns messages `[150..200]` and `has_more=true`.
   - `offset=50, limit=50` returns messages `[100..150]` and `has_more=true`.
   - `offset=150, limit=50` returns messages `[0..50]` and `has_more=false`.
   - Formula: `start_idx = max(0, total - offset - limit)`, `end_idx = total - offset`.
   - Edge case: if offset >= total, return empty slice with `has_more=false`.

**Key details:**
- The existing `load_session()` function is kept as-is for backward compatibility. `load_session_page()` is the new entry point.
- Deduplication still runs on the full file (dedup-then-slice). The cache makes this a one-time cost per file.
- Cache key is the canonical file path. Mtime comparison detects file changes (Claude Code appends to JSONL during active sessions).

### Section 2: ProjectSource Trait and FsProjectSource

**Current state:** `ProjectSource::load_session(&self, session_id: &str, file_path: &str) -> Result<Vec<SessionMessage>>`.

**Changes:**

1. **New trait method** `load_session_page()` added to `ProjectSource`:
   ```
   async fn load_session_page(
     &self,
     session_id: &str,
     file_path: &str,
     offset: Option<u32>,
     limit: Option<u32>,
   ) -> Result<SessionPage>;
   ```

2. **Existing `load_session` method preserved** with a default implementation that delegates to `load_session_page` with `None`/`None` and extracts the messages vec. This avoids breaking existing callers.

3. **`FsProjectSource` implementation**: existence check, then delegates to `jsonl_parser::load_session_page()`.

**Key details:**
- The trait gains a method rather than changing the existing signature. This is a non-breaking evolution.
- The barrel re-export in `core/browser/mod.rs` adds `SessionPage` to the public API.

### Section 3: Tauri Command and IPC Wrapper

**Current state:** `load_session` command takes `session_id` + `file_path`, returns `Vec<SessionMessage>`.

**Changes to `src-tauri/src/commands/browser.rs`:**

1. **New command `load_session_page`** alongside the existing `load_session`:
   ```rust
   pub async fn load_session_page(
     session_id: String,
     file_path: String,
     offset: Option<u32>,
     limit: Option<u32>,
     source: State<'_, Arc<dyn ProjectSource>>,
   ) -> Result<SessionPage, CommandError>
   ```
   The existing `load_session` command stays for any callers that don't need pagination.

2. **Register** `load_session_page` in `src-tauri/src/lib.rs` handler registration (same pattern as existing commands).

**Changes to `src/ipc/browser.ts`:**

1. **New function `invokeLoadSessionPage()`**:
   ```typescript
   export async function invokeLoadSessionPage(
     sessionId: string,
     filePath: string,
     offset?: number,
     limit?: number,
   ): Promise<SessionPage>
   ```

2. **New type `SessionPage`** in `src/types/browser.ts`:
   ```typescript
   export interface SessionPage {
     messages: SessionMessage[]
     total_count: number
     offset: number
     has_more: boolean
   }
   ```

**Key details:**
- The existing `invokeLoadSession` and `load_session` command are not modified — backward compatible. The controller switches to the new `invokeLoadSessionPage` function.
- Specta auto-generates the `SessionPage` TypeScript type from the Rust struct. The hand-written type in `src/types/browser.ts` is a mirror for type safety until the specta pipeline is fully stable (per existing codebase pattern).

### Section 4: SessionController — Pagination State and Methods

**Current state:** `SessionController.loadPreview(sessionMeta)` calls `invokeLoadSession()` to get all messages, transforms them, and sets `this.messages.value`. No pagination awareness.

**Changes to `src/composables/SessionController.ts`:**

1. **New reactive state** on the controller:
   - `hasMoreMessages: Ref<boolean>` — true when loaded count < total count. Initialized to `false`.
   - `isLoadingOlder: Ref<boolean>` — true while a chunk request is in flight. Initialized to `false`.
   - `totalMessageCount: Ref<number>` — total displayable messages in the session. Initialized to `0`.

2. **New private state:**
   - `currentOffset: number` — tracks how many messages from the tail have been loaded. Starts at 0. After loading the first chunk of 50 from a 200-message session, this becomes 50. After the next chunk, 100, etc.
   - `sessionFilePath: string | null` — stored from the `SessionMeta` on first `loadPreview` call, needed for subsequent `loadOlderMessages` calls.

3. **Modified `loadPreview(sessionMeta)`:**
   - Calls `invokeLoadSessionPage(sessionId, filePath, 0, PAGE_SIZE)` instead of `invokeLoadSession()`.
   - Sets `totalMessageCount`, `hasMoreMessages`, `currentOffset`.
   - Stores `sessionFilePath` for older-message loading.
   - Transforms and sets `messages` as before.

4. **New method `loadOlderMessages(): Promise<void>`:**
   - Guard: no-op if `!hasMoreMessages.value || isLoadingOlder.value`.
   - Sets `isLoadingOlder.value = true`.
   - Calls `invokeLoadSessionPage(sessionId, filePath, currentOffset, PAGE_SIZE)`.
   - Transforms the returned messages.
   - Prepends to `this.messages.value` (older messages go before current messages).
   - Updates `currentOffset`, `hasMoreMessages`.
   - Sets `isLoadingOlder.value = false`.
   - Error handling: logs error, sets `isLoadingOlder.value = false`, does not throw (the chat thread stays usable).

5. **Constant:** `const PAGE_SIZE = 50` at module level. Not user-configurable.

6. **Updated `SessionControllerInterface`** in `src/types/session.ts`:
   - Adds `hasMoreMessages`, `isLoadingOlder`, `totalMessageCount` as readonly `Ref` properties.
   - Adds `loadOlderMessages(): Promise<void>` method.

7. **Updated `dispose()`:** Resets new refs (`hasMoreMessages`, `isLoadingOlder`, `totalMessageCount`), clears `currentOffset` and `sessionFilePath`.

**Key details:**
- `currentOffset` is not reactive — it's internal bookkeeping. Only the derived `hasMoreMessages` (computed from offset vs total) is exposed.
- The `transformSessionMessages()` method is reused without modification for both initial and older chunks.
- When prepending older messages, the tool-use cross-referencing in `transformSessionMessages` only links tools within the same chunk. This is acceptable because tool-use/tool-result pairs are always adjacent in the JSONL and will be in the same chunk.

### Section 5: usePrependScroll Composable

**New file:** `src/composables/usePrependScroll.ts`

ChatThread uses `flex-direction: column-reverse`. In column-reverse:
- `scrollTop = 0` is the bottom (newest messages).
- Scrolling up increases `scrollTop`.
- Appending to the DOM (at the visual bottom) is handled natively — no jump.
- **Prepending** (adding at the visual top, which is the DOM start) causes the viewport to jump because the browser inserts content above the current scroll position.

The composable encapsulates prepend-without-jump:

```
usePrependScroll(containerRef: Ref<HTMLElement | null>) {
  beforePrepend(): void
    - Captures scrollTop and scrollHeight from the container.

  afterPrepend(): Promise<void>
    - Awaits nextTick() (Vue has applied DOM changes).
    - Reads new scrollHeight.
    - Computes delta = newScrollHeight - oldScrollHeight.
    - Sets scrollTop = oldScrollTop + delta.
    - In column-reverse, prepended content shifts everything down,
      so adding the delta to scrollTop restores the viewport.
}
```

The container also gets `overflow-anchor: auto` as a CSS safety net. Empirical testing will determine whether overflow-anchor handles column-reverse prepends natively (in which case the delta compensation is redundant but harmless) or whether manual compensation is needed.

**Key details:**
- `beforePrepend` + `afterPrepend` are called synchronously around the reactive array mutation in `SessionController.loadOlderMessages()`, with `afterPrepend` awaiting the next tick.
- The composable does NOT manage the IntersectionObserver or loading state — it only handles scroll math.
- If overflow-anchor handles it natively, the composable's `afterPrepend` becomes a no-op. The abstraction survives either way.

### Section 6: ChatThread — Sentinel, Skeleton Placeholders, and Integration

**Changes to `src/components/ChatThread.vue`:**

1. **New props:**
   - `hasMoreMessages: boolean` — controls sentinel visibility.
   - `isLoadingOlder: boolean` — controls skeleton visibility.

2. **Sentinel element:** A `<div>` at the top of `.chat-thread__content` (before the message loop). Invisible, zero-height. An `IntersectionObserver` (root = scroll container, `rootMargin: '100px 0px 0px 0px'`) watches this element and emits a `@load-older` event when it enters the viewport.

3. **Skeleton placeholders:** When `isLoadingOlder` is true, show 3 skeleton message elements above the sentinel. These are simple `<div>` elements with shimmer animation CSS, matching approximate message height/width patterns:
   - User skeleton: left-aligned, shorter width (~60%).
   - Assistant skeleton: full-width, taller (2 lines).
   - Alternating user/assistant pattern.
   - Uses `aria-busy="true"` on the skeleton container and `role="status"` with screen-reader-only text "Loading older messages".

4. **Error state:** If loading fails, replace skeletons with an inline error message and a "Retry" button that re-emits `@load-older`.

5. **Sentinel visibility:** `v-if="hasMoreMessages"` hides the sentinel and skeletons once all messages are loaded.

6. **`overflow-anchor: auto`** added to `.chat-thread` CSS.

7. **Scroll preservation integration:** ChatThread gains a `ref` to its scroll container (already exists as `scrollContainer`) and exposes `getScrollContainer()` so the parent (SessionView) can pass it to `usePrependScroll`. Alternatively, the `usePrependScroll` composable is initialized inside ChatThread directly, with `beforePrepend`/`afterPrepend` exposed.

**Changes to `src/components/SessionView.vue`:**

1. Pass new props to ChatThread: `:has-more-messages`, `:is-loading-older`.
2. Handle `@load-older` event by calling `controller.loadOlderMessages()`.
3. Wire `usePrependScroll`: call `beforePrepend()` before the controller mutates messages, `afterPrepend()` after. This requires a small coordination pattern — SessionView watches `controller.isLoadingOlder` transitioning from `true` to `false` and calls `afterPrepend()`.

**Key details:**
- The IntersectionObserver is created in `onMounted` and disconnected in `onBeforeUnmount`.
- The sentinel uses a template ref, not a reactive dependency, to avoid re-creating the observer on renders.
- Skeleton count is fixed at 3 (not dynamic based on remaining messages).

### Section 7: Scroll Preservation Coordination

The tricky part is coordinating the scroll-save/restore bracket around an async operation. The flow:

```
1. IntersectionObserver fires -> ChatThread emits @load-older
2. SessionView handles @load-older:
   a. Calls beforePrepend() on usePrependScroll
   b. Calls controller.loadOlderMessages()
3. loadOlderMessages() is async:
   a. Sets isLoadingOlder = true (skeletons appear)
   b. Fetches data via IPC
   c. Prepends to messages array
   d. Sets isLoadingOlder = false
4. SessionView watches isLoadingOlder transition false:
   a. Calls afterPrepend() on usePrependScroll
```

The `beforePrepend()` captures scroll state *before* skeletons appear. The `afterPrepend()` runs *after* real messages have replaced skeletons and the DOM has settled (nextTick). The delta between the two captures compensates for the added content.

Alternative approach (simpler): `loadOlderMessages()` itself calls `beforePrepend()` and `afterPrepend()` by accepting the composable's methods as parameters. This keeps the coordination inside the controller rather than in SessionView. However, this couples the controller to a DOM concept. The SessionView coordination approach is cleaner per separation of concerns.

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `crates/claudius-core/src/core/browser/types.rs` | Modify | Add `SessionPage` struct with `messages`, `total_count`, `offset`, `has_more` fields |
| `crates/claudius-core/src/core/browser/mod.rs` | Modify | Add `SessionPage` to barrel re-exports |
| `crates/claudius-core/src/core/browser/traits.rs` | Modify | Add `load_session_page()` method to `ProjectSource` trait |
| `crates/claudius-core/src/features/browser/session_cache.rs` | Create | In-memory parsed session cache with TTL, mtime validation, eviction |
| `crates/claudius-core/src/features/browser/jsonl_parser.rs` | Modify | Add `load_session_page()` function using cache, tail-based offset slicing |
| `crates/claudius-core/src/features/browser/mod.rs` | Modify | Register `session_cache` module |
| `crates/claudius-core/src/features/browser/scanner.rs` | Modify | Implement `load_session_page()` on `FsProjectSource` |
| `src-tauri/src/commands/browser.rs` | Modify | Add `load_session_page` Tauri command with offset/limit params |
| `src-tauri/src/lib.rs` | Modify | Register `load_session_page` command in handler builder |
| `src/types/browser.ts` | Modify | Add `SessionPage` interface |
| `src/types/session.ts` | Modify | Add `hasMoreMessages`, `isLoadingOlder`, `totalMessageCount` to `SessionControllerInterface`; add `loadOlderMessages()` method |
| `src/ipc/browser.ts` | Modify | Add `invokeLoadSessionPage()` wrapper function |
| `src/composables/SessionController.ts` | Modify | Add pagination state/methods, refactor `loadPreview()` to use paginated API |
| `src/composables/usePrependScroll.ts` | Create | Scroll preservation composable (beforePrepend/afterPrepend bracket) |
| `src/components/ChatThread.vue` | Modify | Add sentinel, IntersectionObserver, skeleton placeholders, new props/events |
| `src/components/SessionView.vue` | Modify | Wire pagination props/events, integrate usePrependScroll |

## Data Model Changes

**New Rust type** in `core/browser/types.rs`:

```rust
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SessionPage {
    pub messages: Vec<SessionMessage>,
    pub total_count: u32,
    pub offset: u32,
    pub has_more: bool,
}
```

**New internal type** in `features/browser/session_cache.rs`:

```rust
struct CachedSession {
    messages: Vec<SessionMessage>,
    file_mtime: SystemTime,
    cached_at: Instant,
}
```

This is internal to the cache module and not exposed through the barrel.

No database schema changes. No changes to existing types (all additive).

## API Changes

**New Tauri command: `load_session_page`**

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `session_id` | `String` | Yes | Session UUID |
| `file_path` | `String` | Yes | Full path to JSONL file |
| `offset` | `Option<u32>` | No | How many messages from the tail to skip (0 = newest) |
| `limit` | `Option<u32>` | No | Max messages to return (None = all) |

**Response:** `SessionPage`

| Field | Type | Description |
|-------|------|-------------|
| `messages` | `Vec<SessionMessage>` | The requested message slice, in chronological order |
| `total_count` | `u32` | Total displayable messages after dedup/filter |
| `offset` | `u32` | Echo of the requested offset |
| `has_more` | `bool` | `true` if there are older messages beyond this slice |

**Backward compatibility:** The existing `load_session` command and `invokeLoadSession()` function remain unchanged and continue to return all messages.

## Test Strategy

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `features/browser/jsonl_parser.rs` (`load_session_page`) | `features/browser/jsonl_parser.rs` (co-located `#[cfg(test)]`) | Tail-based pagination: offset=0 limit=50 on 200 messages returns last 50; offset past end returns empty; None/None returns all; dedup before slice; edge cases (empty file, fewer messages than limit, offset at exact boundary) |
| `features/browser/session_cache.rs` | `features/browser/session_cache.rs` (co-located `#[cfg(test)]`) | Cache hit returns same data; mtime change triggers re-parse; TTL expiry triggers re-parse; evict removes entry; clear flushes all; concurrent access does not panic |
| `features/browser/scanner.rs` (`FsProjectSource`) | `features/browser/scanner.rs` (co-located `#[cfg(test)]`) | `load_session_page` delegates with params; file-not-found returns `SessionNotFound` |
| `src/composables/SessionController.ts` | `src/composables/SessionController.spec.ts` | `loadPreview` calls IPC with limit=50, sets `hasMoreMessages` and `totalMessageCount`; `loadOlderMessages` requests correct offset, prepends to messages, updates `hasMoreMessages`; concurrent guard (second call while first is in-flight is no-op); no-op when `hasMoreMessages` is false |
| `src/composables/usePrependScroll.ts` | `src/composables/usePrependScroll.spec.ts` | Delta compensation: mock scrollTop/scrollHeight, verify scrollTop adjustment after mutation; column-reverse scrollTop semantics (scrollTop increases upward, delta is added); no-op when container ref is null |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `makeSessionPage()` | `src/test/factories.ts` | Factory for `SessionPage` with sensible defaults (messages=[], total_count=0, offset=0, has_more=false) |
| `makeSessionMessages(count)` | `src/test/factories.ts` | Generate `count` `SessionMessage` objects with sequential UUIDs, alternating user/assistant types |

### What NOT to Test

- Skeleton placeholder CSS animations (visual-only, no logic)
- IntersectionObserver trigger timing (browser-native, mock at the observer level)
- `overflow-anchor` CSS behavior (browser-native, verified empirically)
- Specta type generation (build-time, not runtime)
- The existing `load_session` / `invokeLoadSession` functions (unchanged)

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Pagination direction | Tail-based (offset=0 is newest) | Head-based (offset=0 is oldest), cursor-based | Chat UIs always show newest first. Tail-based offset maps directly to the UX. Cursor-based adds complexity for no benefit with JSONL. |
| 2 | Cache location | Module-level `Mutex<HashMap>` in Rust | Tauri managed state, per-request parsing, SQLite cache | Module-level is simpler than wiring through DI for an internal optimization. Tauri state would work but adds lifetime complexity. Per-request parsing defeats the purpose. SQLite is out of scope. |
| 3 | Cache TTL | 60 seconds + mtime validation | No TTL (permanent), LRU eviction, file watcher | 60s bounds memory growth. Mtime catches active-session appends. File watchers add platform complexity. LRU is premature — session count is bounded by tab count. |
| 4 | New command vs modify existing | New `load_session_page` command alongside existing `load_session` | Modify `load_session` to accept optional params | Adding optional params to existing command risks breaking callers and muddies the return type. A new command is cleaner and backward-compatible. |
| 5 | Scroll preservation approach | `usePrependScroll` composable with manual delta | Pure `overflow-anchor: auto`, virtual scroll, re-render from scratch | `overflow-anchor` is the CSS safety net, but its behavior with column-reverse prepends is empirically uncertain. The composable provides deterministic compensation. Virtual scroll is out of scope (requirements explicitly exclude it). |
| 6 | Skeleton placeholder count | Fixed at 3 | Dynamic based on remaining messages, full-page skeleton | Fixed count is simpler and provides enough visual feedback. Dynamic count adds complexity for minimal UX gain. |
| 7 | Page size | 50 messages, hardcoded constant | User-configurable, adaptive based on viewport | 50 is a sensible default that balances initial load speed with scroll frequency. Configurability is explicitly out of scope per requirements. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Column-reverse scroll math is wrong | Med | Med | `usePrependScroll` abstracts the math behind `beforePrepend`/`afterPrepend`. If the initial formula is wrong, fix in one place. `overflow-anchor: auto` as CSS fallback. |
| Cache memory usage on many open sessions | Low | Low | 60s TTL auto-evicts. A 10MB JSONL produces ~2-5MB of cached structs. With 10 concurrent sessions, that is 20-50MB — acceptable. |
| Mtime check race with active Claude Code session | Low | Med | A session being actively written to by Claude Code may have its JSONL appended between cache reads. The 60s TTL ensures stale data is short-lived. Preview is a point-in-time snapshot, not a live feed. |
| IntersectionObserver fires too eagerly on small viewports | Low | Low | The 100px rootMargin is conservative. The concurrent guard in `loadOlderMessages()` prevents duplicate requests. |
| Tool-use/tool-result pair split across chunk boundaries | Med | Low | Tool-use and tool-result are always adjacent in JSONL (same turn). With 50-message chunks, a split would require a tool-use to be the very last message of one chunk and the result to be the first of the next. The `transformSessionMessages` tool map is per-chunk, so the result would show as an orphan. Acceptable trade-off — the user can scroll to load the adjacent chunk. |

## Review

_Not yet reviewed. Run `/spec-review paginated-preview` to analyze this document against the codebase._
