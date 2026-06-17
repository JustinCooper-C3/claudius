# Tasks: Workspace Tabs

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Create workspace types and test factory
- **Status:** [x]
- **Files:** `src/types/workspace.ts`, `src/types/index.ts`, `src/test/factories.ts`
- **Requirements:** R-007.1
- **Effort:** S
- **Details:** Create `src/types/workspace.ts` with the `TabEntry` interface (`sessionId: string`, `sessionMeta: SessionMeta`). Add the export to `src/types/index.ts`. Add `makeTabEntry()` factory to `src/test/factories.ts` that delegates to `makeSession()` for `sessionMeta` and generates a unique `sessionId` from the session's ID.
- **Done when:** `TabEntry` type is importable from `@/types`, `makeTabEntry()` factory exists and produces valid `TabEntry` objects with sensible defaults.
- **Depends on:** None

### T-002: Create workspace component directory and barrel
- **Status:** [x]
- **Files:** `src/components/workspace/index.ts`
- **Requirements:** R-001.1
- **Effort:** S
- **Details:** Create `src/components/workspace/` directory and `index.ts` barrel export file. Initially empty exports -- will be populated as components are added.
- **Done when:** `src/components/workspace/index.ts` exists and is importable.
- **Depends on:** None

## Core Implementation

### T-003: Implement `useWorkspace` composable
- **Status:** [x]
- **Files:** `src/composables/useWorkspace.ts`, `src/composables/index.ts`
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-002.6, R-003.1, R-003.2, R-003.3, R-003.4, R-004.3, R-005.4, R-007.1, R-007.2, R-007.3
- **Effort:** L
- **Details:** Create `src/composables/useWorkspace.ts` implementing the core tab state machine. Use module-level `reactive()` Maps for singleton behavior (per design decision #5). Implement all methods from the design: `openTab(contextId, sessionMeta)` -- appends if not present, sets active; `closeTab(contextId, sessionId)` -- removes, activates right neighbor then left fallback; `focusTab(contextId, sessionId)` -- sets active; `reorderTabs(contextId, fromIndex, toIndex)` -- array splice reorder; `reopenLastClosed(contextId)` -- single-level undo; `getTabsForContext(contextId)` -- returns reactive array; `getActiveTab(contextId)` -- returns `TabEntry | null`; `isSessionOpenInContext(contextId, sessionId)` -- boolean check. Internal state: `tabsByContext: Map<string, TabEntry[]>`, `activeTabByContext: Map<string, string | null>`, `lastClosedByContext: Map<string, TabEntry | null>`. No IPC calls -- pure frontend state. Add export to `src/composables/index.ts`. Reference: `docs/patterns/vue-composable.ts` for conventions.
- **Done when:** All methods work correctly, composable is exported from barrel, no IPC dependencies.
- **Depends on:** T-001

### T-004: Implement `useTabMessages` composable
- **Status:** [x]
- **Files:** `src/composables/useTabMessages.ts`, `src/composables/index.ts`
- **Requirements:** R-006.1, R-006.3, R-006.6
- **Effort:** L
- **Details:** Create `src/composables/useTabMessages.ts` implementing per-session message state. Internal state: `messagesBySession: Map<sessionId, ChatMessage[]>`, `previewBySession: Map<sessionId, ChatMessage[]>`, `cursorBySession: Map<sessionId, number>`. Implement: `getMessages(sessionId)` -- computed ref merging preview + live messages; `loadPreview(sessionId, sessionMessages, sessionMeta)` -- converts `SessionMessage[]` to `ChatMessage[]` using the same logic as existing `useSessionPreview` (copy the transform, not import the composable); `processEvents(sessionId, events, startIdx)` -- processes provider events for a specific session using the same logic as `useChatMessages.processNewEvents`; `addUserMessage(sessionId, text)` -- injects user message into session's array; `clearSession(sessionId)` -- removes all state for a session. Watch `providerStore.events.length` and route new events by `event.session_id` to the correct session's buffer. Add export to `src/composables/index.ts`. Reference: existing `src/composables/useChatMessages.ts` and `src/composables/useSessionPreview.ts` for event processing and preview transform logic.
- **Done when:** Per-session message state works, events route by session ID, preview + live messages merge correctly.
- **Depends on:** T-001

### T-005: Implement `WorkspaceEmptyState.vue` component
- **Status:** [x]
- **Files:** `src/components/workspace/WorkspaceEmptyState.vue`, `src/components/workspace/index.ts`
- **Requirements:** R-001.5
- **Effort:** S
- **Details:** Create `src/components/workspace/WorkspaceEmptyState.vue` -- a simple presentational component. Content: decorative icon (`aria-hidden="true"`), "No open sessions" heading, keyboard shortcut hints (`Ctrl+N` New session, `Ctrl+P` Command palette, `Ctrl+B` Toggle sidebar). Style with BEM: `.workspace-empty-state`, centered in parent, muted text. Add to workspace barrel export. Reference: `docs/standards/accessibility.md` for ARIA patterns.
- **Done when:** Component renders the empty state with all three shortcut hints, icon is aria-hidden, exported from barrel.
- **Depends on:** T-002

### T-006: Implement `WorkspaceTabBar.vue` component
- **Status:** [x]
- **Files:** `src/components/workspace/WorkspaceTabBar.vue`, `src/components/workspace/index.ts`
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4, R-001.6, R-001.7, R-004.1, R-004.2, R-004.3, R-004.4
- **Effort:** L
- **Details:** Create `src/components/workspace/WorkspaceTabBar.vue`. Props: `tabs: TabEntry[]`, `activeSessionId: string | null`, `runningSessions: Set<string>` (for status dots). Emits: `@select(sessionId)`, `@close(sessionId)`, `@reorder(fromIndex, toIndex)`. Visual specs: fixed 38px height, `--sunken` background, `--stroke` bottom border. Tab width: min 160px, max 240px, flex-shrink 0. Active tab: `--base` background, 2px `--accent` bottom border. Inactive: `--sunken`, lighten on hover. Close button: 16x16, visible on hover or active. Status dot: 6px, running=amber pulse, done=green, error=red, idle=hidden. Horizontal scroll with 2px scrollbar on overflow. ARIA: container `role="tablist"` `aria-label="Open sessions"`, each tab `role="tab"` `aria-selected` `tabindex`, close button `aria-label="Close tab: {title}"`, status dot `aria-hidden="true"`. Drag-and-drop: each tab `draggable="true"`, `dragstart` stores source index + 0.4 opacity ghost via `.tab-bar__tab--dragging`, `dragover` shows 3px accent inset shadow on left/right edge, `drop` emits `@reorder`. Add to workspace barrel export. Reference: `docs/patterns/vue-drag-drop.ts`, `docs/standards/accessibility.md`.
- **Done when:** Tab bar renders with correct styling, ARIA attributes, drag reorder, status dots, close buttons, and horizontal scroll overflow.
- **Depends on:** T-001, T-002

## Integration

### T-007: Refactor `App.vue` -- wire workspace composables and tab bar
- **Status:** [x]
- **Files:** `src/App.vue`
- **Requirements:** R-001.5, R-006.1, R-006.2, R-006.3, R-006.4, R-006.5, R-006.6
- **Effort:** L
- **Details:** Major refactoring of `src/App.vue`. (1) Remove single-instance `useChatMessages()` and `useSessionPreview()` calls. (2) Add `useWorkspace()` and `useTabMessages()` composable usage. Derive `activeContextId` from the sidebar rail's selected group. (3) Compute `currentTabs` from `useWorkspace().getTabsForContext(activeContextId)` and `activeTab` from `getActiveTab(activeContextId)`. (4) Replace `displayMessages` computed with `useTabMessages().getMessages(activeTab.sessionId)`. (5) Insert `WorkspaceTabBar` between `TheHeader` and the content area, passing `tabs`, `activeSessionId`, `runningSessions`. Wire `@select` to `focusTab`, `@close` to `closeTab`, `@reorder` to `reorderTabs`. (6) Replace `SessionPreview` usage -- when a tab is active, show `ChatThread` with tab messages; when no tabs, show `WorkspaceEmptyState`. (7) Update `SessionBar` to bind to active tab's execution state. (8) Route `handleSend()` through active tab's session ID/metadata for resume/fork/continue. (9) Update `handleNewSession()` to clear selection but keep tabs open. (10) Update the `providerStore.events.length` watcher to use `useTabMessages` for event routing instead of the old preview merge logic. (11) Ensure auto-scroll triggers on tab switch (R-006.4). Reference: design Section 7 for the complete new structure.
- **Done when:** App renders tab bar, content routes through active tab, send/resume/fork use active tab's session, old single-session composables removed from App.vue.
- **Depends on:** T-003, T-004, T-005, T-006

### T-008: Integrate sidebar content panel with workspace tabs
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarContentPanel.vue`, `src/components/sidebar/ContentSessionRow.vue`
- **Requirements:** R-002.1, R-002.2, R-002.5, R-002.6
- **Effort:** M
- **Details:** (1) In `SidebarContentPanel.vue`, replace the `store.selectSession(session.sessionMeta)` call in `handleSessionClick()` with `useWorkspace().openTab(contextId, session.sessionMeta)` + `useTabMessages().loadPreview(sessionId, ...)`. The JSONL loading currently in `useBrowserStore.selectSession()` needs to be called directly via `invokeLoadSession()` and the result passed to `useTabMessages().loadPreview()`. (2) Update context menu resume/fork actions similarly. (3) Pass `useWorkspace().isSessionOpenInContext(contextId, sessionId)` as a prop or computed to `ContentSessionRow.vue`. (4) In `ContentSessionRow.vue`, add a small `--primary` colored dot on the right side of the row when the session has an open tab (R-002.5). (5) Update `isSessionSelected()` to check active tab instead of `store.selectedSessionId`.
- **Done when:** Clicking a session in sidebar opens a tab (or focuses existing), open-in-tab indicator shows on session rows, no more calls to `store.selectSession()` from the content panel.
- **Depends on:** T-003, T-004, T-007

### T-009: Add keyboard shortcuts for tab navigation
- **Status:** [x]
- **Files:** `src/App.vue`
- **Requirements:** R-005.1, R-005.2, R-005.3, R-005.4, R-005.5
- **Effort:** M
- **Details:** Extend the `handleKeydown` function in `App.vue`. Add: `Ctrl+1` through `Ctrl+9` -- switch to Nth tab via `focusTab(contextId, tabs[n-1].sessionId)`, no-op if N exceeds count. `Ctrl+W` -- close active tab via `closeTab()`, no-op if no tabs open, add `e.preventDefault()` to prevent WebView2 interception. `Ctrl+Tab` -- cycle forward through tabs (wrap at end). `Ctrl+Shift+Tab` -- cycle backward (wrap at start). `Ctrl+Shift+T` -- reopen last closed via `reopenLastClosed()`, no-op if none. All shortcuts gated by `isOverlayActive()` helper that checks `isPaletteOpen` and any future modal refs (R-005.5). Reference: `docs/ux/project-session-ux.md` for shortcut definitions.
- **Done when:** All 5 shortcut families work, all are suppressed when overlays are open, `Ctrl+W` does not close the window.
- **Depends on:** T-007

### T-010: Extract shared session status utility
- **Status:** [x]
- **Files:** `src/composables/useContentPanel.ts`
- **Requirements:** R-001.6
- **Effort:** S
- **Details:** The `getSessionStatus()` function in `useContentPanel.ts` resolves running/idle status from `providerStore.runningSessions`. Both the sidebar and the tab bar need this logic. Extract it to a standalone exported function (either in `useContentPanel.ts` as a named export, or in a new `src/utils/sessionStatus.ts`). The `WorkspaceTabBar` already receives `runningSessions` as a prop and resolves status inline, but if the design evolves, this shared utility prevents duplication. For now, ensure `getSessionStatus` is exported from `useContentPanel` and available to other consumers.
- **Done when:** `getSessionStatus` is exported and importable by both sidebar and workspace components.
- **Depends on:** None

## Testing

### T-011: Unit tests for `useWorkspace` composable
- **Status:** [x]
- **Files:** `src/composables/useWorkspace.spec.ts`
- **Requirements:** R-007.4
- **Effort:** L
- **Details:** Create comprehensive unit tests for `useWorkspace`. Test groups: (1) **Open/close/focus lifecycle** -- open tab adds to array and sets active, opening existing tab focuses without duplicate, close removes tab, close active activates right neighbor, close active with no right neighbor activates left, close last tab returns null active, close non-active tab preserves active. (2) **Per-context isolation** -- tabs in context A are independent of context B, switching context reads correct tabs. (3) **Reorder** -- reorder within bounds works, active tab preserved after reorder. (4) **Reopen last closed** -- reopen restores tab and activates it, reopen with nothing closed is no-op, closing a second tab overwrites lastClosed (single-level). (5) **Duplicate prevention** -- opening same session twice does not create duplicate. (6) **Edge cases** -- closing tab not in context is no-op, focusing tab not in context is no-op. Use `makeTabEntry()` and `makeSession()` factories. Target: 15-20 test cases.
- **Done when:** All test cases pass, covering the full composable API surface.
- **Depends on:** T-003

### T-012: Unit tests for `useTabMessages` composable
- **Status:** [x]
- **Files:** `src/composables/useTabMessages.spec.ts`
- **Requirements:** R-006.1, R-006.6
- **Effort:** M
- **Details:** Create unit tests for `useTabMessages`. Mock `useProviderStore` to control the events array. Test groups: (1) **Per-session message accumulation** -- events with different session IDs go to different message arrays. (2) **Event routing** -- events without session_id fall back gracefully. (3) **Preview + live merge** -- `loadPreview()` populates preview map, `getMessages()` returns preview + live combined. (4) **addUserMessage** -- adds to correct session's array. (5) **clearSession** -- removes all maps for that session ID. (6) **Cursor management** -- cursor tracks per session, resets when store clears. Mock `invokeLoadSession` IPC call. Target: 10-15 test cases.
- **Done when:** All test cases pass, event routing and message merging verified.
- **Depends on:** T-004

### T-013: Unit tests for `WorkspaceTabBar.vue` component
- **Status:** [x]
- **Files:** `src/components/workspace/WorkspaceTabBar.spec.ts`
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.6, R-001.7
- **Effort:** M
- **Details:** Create unit tests for `WorkspaceTabBar`. Use `@vue/test-utils` mount. Test groups: (1) **Rendering** -- renders correct number of tab elements matching `tabs` prop length. (2) **Active tab styling** -- active tab has `--active` modifier class, inactive tabs do not. (3) **Close button** -- clicking close emits `close` event with session ID. (4) **Tab click** -- clicking tab emits `select` event with session ID. (5) **Status dots** -- running session shows amber dot class, idle session has no dot. (6) **ARIA** -- container has `role="tablist"`, tabs have `role="tab"`, active tab has `aria-selected="true"`. (7) **Empty state** -- no tabs renders nothing (empty state handled by parent). Use `makeTabEntry()` factory. Target: 8-12 test cases.
- **Done when:** All test cases pass, component rendering and event emission verified.
- **Depends on:** T-006

### T-014: Final verification -- type-check, tests, build
- **Status:** [x]
- **Files:** (all)
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4, R-001.5, R-001.6, R-001.7, R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-002.6, R-003.1, R-003.2, R-003.3, R-003.4, R-004.1, R-004.2, R-004.3, R-004.4, R-005.1, R-005.2, R-005.3, R-005.4, R-005.5, R-006.1, R-006.2, R-006.3, R-006.4, R-006.5, R-006.6, R-007.1, R-007.2, R-007.3, R-007.4
- **Effort:** M
- **Details:** Run the full verification suite: (1) `bun run typecheck` -- zero TypeScript errors. (2) `bun run test` -- all existing + new tests pass. (3) `bun run build` -- production build succeeds. (4) Verify no regressions in existing sidebar, chat, and provider functionality. (5) Verify old `useChatMessages` and `useSessionPreview` composables are either removed or have no remaining consumers in production code (test files may still reference them during migration). (6) Confirm `useBrowserStore.selectSession()` is no longer called from `SidebarContentPanel` or `App.vue`.
- **Done when:** Type-check clean, all tests green, build succeeds, no regressions identified.
- **Depends on:** T-007, T-008, T-009, T-011, T-012, T-013

---

## Summary

**Total:** 14/14 complete | **In Progress:** 0 | **Skipped:** 0

## Requirements Coverage

| Requirement | Task(s) |
|-------------|---------|
| R-001.1 | T-006, T-007 |
| R-001.2 | T-006, T-013 |
| R-001.3 | T-006, T-013 |
| R-001.4 | T-006 |
| R-001.5 | T-005, T-007 |
| R-001.6 | T-006, T-010, T-013 |
| R-001.7 | T-006, T-013 |
| R-002.1 | T-003, T-008 |
| R-002.2 | T-003, T-008 |
| R-002.3 | T-003 |
| R-002.4 | T-003 |
| R-002.5 | T-003, T-008 |
| R-002.6 | T-008 |
| R-003.1 | T-003 |
| R-003.2 | T-003 |
| R-003.3 | T-003 |
| R-003.4 | T-003 |
| R-004.1 | T-006 |
| R-004.2 | T-006 |
| R-004.3 | T-003, T-006 |
| R-004.4 | T-006 |
| R-005.1 | T-009 |
| R-005.2 | T-009 |
| R-005.3 | T-009 |
| R-005.4 | T-003, T-009 |
| R-005.5 | T-009 |
| R-006.1 | T-004, T-007, T-012 |
| R-006.2 | T-007 |
| R-006.3 | T-004, T-007 |
| R-006.4 | T-007 |
| R-006.5 | T-007 |
| R-006.6 | T-004, T-007, T-012 |
| R-007.1 | T-001, T-003 |
| R-007.2 | T-003 |
| R-007.3 | T-003 |
| R-007.4 | T-011 |

## Review

_Not yet reviewed. Run `/spec-review workspace-tabs` to analyze this document against the codebase._
