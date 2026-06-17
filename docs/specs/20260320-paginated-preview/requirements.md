# Feature: Paginated Preview

## Overview

Large Claude Code sessions (500-1000+ messages, 10MB+ JSONL) currently require a full file read, parse, and transform before any messages appear in the chat thread. Users with active projects experience a blank loading period that scales linearly with session size. This feature introduces paginated session preview loading: show the last N messages immediately on tab open, then auto-load earlier message chunks as the user scrolls toward the top. The pagination API (offset/limit) is designed to survive a future backend swap from JSONL to SQLite with no frontend changes.

## Glossary

| Term | Definition |
|------|------------|
| Chunk | A contiguous slice of messages returned by a single `load_session` call, identified by offset and limit |
| Sentinel | An invisible DOM element placed at the top of the message list that triggers older-chunk loading via IntersectionObserver |
| Scroll preservation | The technique of adjusting `scrollTop` after prepending content so the user's viewport does not jump |
| Preview messages | Historical messages loaded from JSONL, as opposed to live-streamed messages from an active execution |

## User Stories

### US-001: Fast initial preview for large sessions
**As a** Claudius user,
**I want** session previews to show the most recent messages within 200ms (perceived),
**So that** I can start reading and interacting without waiting for a full parse of large sessions.

**Acceptance Criteria:**
- [ ] R-001.1: When a session tab is opened, the last 50 displayable messages are loaded and rendered before any earlier messages
- [ ] R-001.2: The Rust `load_session` function accepts `offset` and `limit` parameters alongside the existing `file_path`
- [ ] R-001.3: The Rust `load_session` function returns a `total_count` (total displayable messages after filtering/dedup) alongside the message slice, so the frontend knows whether more messages exist
- [ ] R-001.4: When `offset` and `limit` are both `None`/zero, the function returns all messages (backward-compatible behavior for callers that don't need pagination)
- [ ] R-001.5: `SessionController.loadPreview()` uses the paginated API to request only the tail of the session

### US-002: Seamless scroll-to-load for older messages
**As a** Claudius user,
**I want** older messages to load automatically as I scroll up,
**So that** I can browse the full session history without clicking "load more" buttons or waiting for a full reload.

**Acceptance Criteria:**
- [ ] R-002.1: A sentinel element at the top of the chat thread triggers loading when it enters the viewport (via IntersectionObserver with >=100px rootMargin)
- [ ] R-002.2: Each scroll-to-top triggers a request for the next 50 older messages (the chunk immediately before the currently loaded range)
- [ ] R-002.3: After older messages are prepended, the user's scroll position does not jump (scroll preservation via delta compensation)
- [ ] R-002.4: The sentinel is hidden when all messages have been loaded (`hasMoreMessages` is false)
- [ ] R-002.5: Concurrent load requests for the same session are prevented (debounce/guard)

### US-003: Loading feedback during chunk retrieval
**As a** Claudius user,
**I want** visual feedback while older messages are being loaded,
**So that** I know the app is working and not frozen.

**Acceptance Criteria:**
- [ ] R-003.1: While a chunk is loading, skeleton placeholder elements (shimmer animation) are shown at the top of the message list where the new messages will appear
- [ ] R-003.2: Skeleton placeholders match the approximate height and layout of real chat messages (variable height, left-aligned for user, full-width for assistant) to minimize layout shift
- [ ] R-003.3: Skeleton placeholders are removed and replaced with real messages once the chunk arrives
- [ ] R-003.4: If the chunk load fails, an inline error message replaces the skeletons with a retry affordance

### US-004: Controller state tracking for pagination
**As a** developer,
**I want** `SessionController` to track pagination state,
**So that** the chat thread can determine whether more messages exist and the controller can request the correct chunk.

**Acceptance Criteria:**
- [ ] R-004.1: `SessionController` exposes reactive `hasMoreMessages: Ref<boolean>` (true when loaded count < total count)
- [ ] R-004.2: `SessionController` exposes reactive `isLoadingOlder: Ref<boolean>` (true while a chunk request is in flight)
- [ ] R-004.3: `SessionController` exposes reactive `totalMessageCount: Ref<number>` (total displayable messages in the session)
- [ ] R-004.4: `SessionController` provides a `loadOlderMessages(): Promise<void>` method that requests the next chunk and prepends it to `messages`
- [ ] R-004.5: Calling `loadOlderMessages()` when `hasMoreMessages` is false is a no-op
- [ ] R-004.6: Calling `loadOlderMessages()` while `isLoadingOlder` is true is a no-op (concurrent guard)

### US-005: Scroll preservation on message prepend
**As a** developer,
**I want** a reusable `usePrependScroll` composable,
**So that** prepending messages to the chat thread does not cause the viewport to jump.

**Acceptance Criteria:**
- [ ] R-005.1: `usePrependScroll` provides `beforePrepend()` and `afterPrepend()` methods that bracket a DOM mutation
- [ ] R-005.2: `beforePrepend()` captures `scrollTop` and `scrollHeight` from the container
- [ ] R-005.3: `afterPrepend()` waits for `nextTick()` then applies `scrollTop += (newScrollHeight - oldScrollHeight)` to compensate for the added content
- [ ] R-005.4: The composable works correctly with the existing `column-reverse` layout used by `ChatThread`
- [ ] R-005.5: The scroll container has `overflow-anchor: auto` set as a CSS safety net

### US-006: IPC and command layer updates
**As a** developer,
**I want** the Tauri command and IPC wrapper to support pagination parameters,
**So that** the frontend can request specific message slices.

**Acceptance Criteria:**
- [ ] R-006.1: The `load_session` Tauri command accepts optional `offset: Option<u32>` and `limit: Option<u32>` parameters
- [ ] R-006.2: The command returns a response struct containing `messages: Vec<SessionMessage>` and `total_count: u32` instead of a bare `Vec<SessionMessage>`
- [ ] R-006.3: The `invokeLoadSession` TypeScript IPC wrapper accepts optional `offset` and `limit` parameters and returns the new response type
- [ ] R-006.4: The `ProjectSource` trait's `load_session` method signature is updated to accept offset/limit and return the enriched response type
- [ ] R-006.5: Specta type generation produces the correct TypeScript types for the new response struct

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| `jsonl_parser::load_session` | Unit | Pagination slicing: offset=0 limit=50 on a 200-message file returns last 50 + total_count=200. Offset past end returns empty slice. Zero/None params return all messages. |
| `jsonl_parser::load_session` | Unit | Deduplication still works with pagination (dedup happens before slicing) |
| `jsonl_parser::load_session` | Unit | Edge cases: empty file, file with fewer messages than limit, offset exactly at boundary |
| `FsProjectSource::load_session` | Unit | Delegates correctly with new params, file-not-found still returns SessionNotFound |
| `load_session` Tauri command | Unit | Passes offset/limit through to trait, returns enriched response |
| `SessionController` | Unit | `loadPreview` calls IPC with limit=50, sets `hasMoreMessages` and `totalMessageCount` correctly |
| `SessionController` | Unit | `loadOlderMessages` requests correct offset, prepends to messages, updates `hasMoreMessages` |
| `SessionController` | Unit | Concurrent guard: second `loadOlderMessages` call while first is in flight is a no-op |
| `usePrependScroll` | Unit | Delta compensation: mock scrollTop/scrollHeight, verify scrollTop adjustment after mutation |
| `usePrependScroll` | Unit | Works with column-reverse layout (scrollTop semantics are inverted) |
| `ChatThread` sentinel | Integration | Sentinel visible when `hasMoreMessages` is true, hidden when false |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- **SQLite message cache** -- future optimization; this spec is JSONL-only. The offset/limit contract is designed to survive the swap.
- **Persistent process streaming** -- separate concern (ADR-012). Live messages append normally; pagination only affects historical preview loading.
- **Message search within session** -- separate feature; no search UI or filtering in this spec.
- **Virtual scrolling / windowed rendering** -- may be needed for 10K+ message sessions but not now. DOM contains all loaded messages.
- **Changing the page size** -- hardcoded at 50 messages per chunk. Configurable page size is unnecessary complexity for now.
- **Skeleton component library** -- the skeleton placeholders are scoped to this feature's ChatThread, not a generic component.
- **Backward-scrolling pagination** -- only top-of-list (older messages) loading. No "load newer" needed since newest messages are loaded first.

## Dependencies

- **SessionController (ADR-014)** -- pagination state (`hasMoreMessages`, `isLoadingOlder`, `totalMessageCount`, `loadOlderMessages`) lives on the controller. The controller spec must be implemented first.
- **IntersectionObserver API** -- available in WebView2 (Chromium). No polyfill needed.
- **Vue 3 `nextTick()`** -- required for scroll preservation after reactive DOM updates.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Session Controller ADR | `docs/adr/014-session-controller-architecture.md` | Controller owns messages, preview loading, and per-session state. Pagination state is a natural extension. |
| Claude Data Integration ADR | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for JSONL files. Pagination reads the same files, just returns slices. |
| Persistent Process ADR | `docs/adr/012-persistent-process-architecture.md` | Live streaming messages are separate from preview pagination. No conflict. |
| Web Portability ADR | `docs/adr/009-web-portability.md` | IntersectionObserver and overflow-anchor are web-standard APIs. No Tauri-specific dependencies in the pagination UI. |
| Coding Standards | `docs/standards.md` | Barrel exports, trait-based DI, error handling, test co-location, IPC wrapper patterns. |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL line format, deduplication rules, sidechain filtering. |
| Accessibility Standards | `docs/standards/accessibility.md` | Skeleton placeholders need appropriate ARIA attributes (`aria-busy`, `role="status"`). |
| Loading Activity Pattern | `docs/patterns/loading-activity.md` | May inform skeleton placeholder animation patterns. |
| Session Controller Spec | `docs/specs/20260320-session-controllers/` | Implementation details for the controller that this spec extends. |

## Open Questions

- [ ] **OQ-1: Column-reverse scroll math.** ChatThread uses `flex-direction: column-reverse`, where `scrollTop=0` is the bottom. The delta compensation formula in `usePrependScroll` needs to account for this inversion. Research question: does `overflow-anchor: auto` handle prepend correctly in column-reverse, or do we need manual compensation only? If `overflow-anchor` handles it, `usePrependScroll` can be simpler.
- [ ] **OQ-2: Dedup-then-slice ordering.** The current `load_session` reads the full file and deduplicates assistant streaming artifacts. With pagination, we must still read+dedup the full file, then slice. This means the "offset" is an index into the deduplicated message array, not a line number. For a 10MB file this still reads the whole file on every chunk request. Acceptable for now (JSONL-only), but worth noting the performance ceiling. Is there a concern about repeated full-file reads, or is the "parse once, slice multiple times" approach (caching the parsed result) worth the added complexity in this first pass?

## Review

_Not yet reviewed. Run `/spec-review paginated-preview` to analyze this document against the codebase._
