# Design: Workspace Tabs

## Technical Overview

Workspace tabs introduces a VS Code-style tabbed interface between the sidebar and chat area. The feature sits entirely in the frontend layer -- no Rust/backend changes required. The core addition is a `useWorkspace` composable that manages per-context tab state (open tabs, active tab, ordering, recently closed), a `WorkspaceTabBar.vue` component for rendering tabs, and a refactoring of `App.vue` to route content rendering through the active tab rather than the current single-session model.

The key architectural shift: `App.vue` currently owns a single `useChatMessages()` instance and a single `useSessionPreview()` binding. With workspace tabs, message state becomes session-keyed -- a `Map<sessionId, ChatMessage[]>` inside a `useTabMessages` composable -- and the active tab's session ID selects which message array to render. The provider store's event stream continues to be global; consumers filter by session ID.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| Sidebar V2 Layer 1 (Content Panel) | In progress (`docs/specs/20260314-sidebar-v2-layer1-content-panel/`) | `SidebarContentPanel.vue` session click integration; `useContentPanel` provides `SessionRowData` used for tab opening |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Workspace Tabs Playground | `docs/playground/workspace-tabs.html` | Visual reference for tab bar layout, drag feedback, empty state, and data model |
| Coding Standards | `docs/standards.md` | Vue composable conventions, BEM CSS, component naming, testing patterns |
| Accessibility Standards | `docs/standards/accessibility.md` | Tab bar ARIA: `role="tablist"`, `role="tab"`, `aria-selected`, focus management |
| Persistent Process Architecture | `docs/adr/012-persistent-process-architecture.md` | One process per active session; streaming events carry session ID for routing |
| Project & Session UX | `docs/ux/project-session-ux.md` | P2-01 tab requirements, keyboard shortcuts (Ctrl+Tab, Ctrl+1-9, Ctrl+W, Ctrl+Shift+T) |
| Sidebar V2 Roadmap | `docs/roadmaps/sidebar-v2/roadmap.md` | Layer dependency chain; workspace tabs builds on Layer 1 |
| Sidebar V2 Layer 1 Spec | `docs/specs/20260314-sidebar-v2-layer1-content-panel/` | Content panel click handler that currently calls `store.selectSession()` |
| Drag-Drop Pattern | `docs/patterns/vue-drag-drop.ts` | Reference for HTML5 DnD composable structure |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Reference for keyboard nav composable structure |
| Vue Composable Pattern | `docs/patterns/vue-composable.ts` | Composable conventions: `use` prefix, named object return, `onUnmounted` cleanup |
| Vue Component Pattern | `docs/patterns/vue-component.vue` | Script section ordering, BEM CSS |
| Pinia Store Pattern | `docs/patterns/vue-store.ts` | Store conventions: setup syntax, IPC wrapper calls |

## Technical Approach

### Section 1: `useWorkspace` Composable (Core Tab State)

A new composable at `src/composables/useWorkspace.ts` encapsulates all tab state management. It is pure frontend logic -- no IPC, no store dependencies. Components and other composables consume it to open, close, focus, reorder, and query tabs.

**Data model:**

```
TabEntry {
  sessionId: string      // unique key
  sessionMeta: SessionMeta  // snapshot for tab rendering (title, config_dir, project_id)
}

State:
  tabsByContext: Map<contextId, TabEntry[]>  // ordered tab arrays per context
  activeTabByContext: Map<contextId, string | null>  // active sessionId per context
  lastClosedByContext: Map<contextId, TabEntry | null>  // single-level undo
```

**Key behaviors:**

- `openTab(contextId, sessionMeta)` -- Appends tab if not present, sets as active. If already present, focuses it (R-002.1, R-002.2).
- `closeTab(contextId, sessionId)` -- Removes tab. If active, activates right neighbor, fallback left (R-002.3). Stores in `lastClosed` for undo. If non-active, no active tab change (R-002.4).
- `focusTab(contextId, sessionId)` -- Sets as active tab (R-002.1).
- `reorderTabs(contextId, fromIndex, toIndex)` -- Moves tab within array, preserves active selection (R-004.3).
- `reopenLastClosed(contextId)` -- Restores from `lastClosed`, appends and activates (R-005.4). Single-level undo only.
- `getTabsForContext(contextId)` -- Returns reactive tab array for the context.
- `getActiveTab(contextId)` -- Returns active tab's `TabEntry` or null.
- `isSessionOpenInContext(contextId, sessionId)` -- Boolean check for sidebar indicator (R-002.5).

The composable is instantiated once (singleton pattern via module-level state or Pinia-managed) and shared across components. It uses `reactive()` Maps internally so Vue tracks mutations.

**Context isolation (R-003):** Each context (group ID from the sidebar rail) gets an independent entry in the Maps. Switching contexts in the rail does not modify other contexts' state -- the UI simply reads from the new context's entry. If a context has no tabs, the workspace shows empty state.

### Section 2: `useTabMessages` Composable (Per-Tab Message State)

Per OQ-1 resolution: a session-keyed `Map<sessionId, ChatMessage[]>` in a single composable instance replaces the current single-instance `useChatMessages`.

A new composable `useTabMessages` at `src/composables/useTabMessages.ts`:

**Data model:**

```
State:
  messagesBySession: Map<sessionId, ChatMessage[]>
  previewBySession: Map<sessionId, ChatMessage[]>  // JSONL preview messages
  cursorBySession: Map<sessionId, number>  // event processing cursor per session
```

**Key behaviors:**

- `getMessages(sessionId)` -- Returns the merged array (preview + live) for rendering. Computed ref that combines `previewBySession.get(id)` and `messagesBySession.get(id)`.
- `loadPreview(sessionId, sessionMessages, sessionMeta)` -- Converts `SessionMessage[]` via the same logic as current `useSessionPreview`, stores in `previewBySession`.
- `processEvents(sessionId, events, startIdx)` -- Processes provider events for a specific session, appending to `messagesBySession`. Same logic as current `useChatMessages.processNewEvents`.
- `addUserMessage(sessionId, text)` -- Injects a user message into a specific session's array.
- `clearSession(sessionId)` -- Removes all state for a session (called on tab close).

**Event routing (per OQ-2 resolution):** The provider store continues to push events into a single global `events` array. `useTabMessages` watches `providerStore.events.length` and routes each new event to the correct session's message buffer by reading `event.session_id`. Background tab events accumulate silently; they render when the tab is activated and the computed ref fires.

The existing `useChatMessages` and `useSessionPreview` composables become unused after migration and will be removed.

### Section 3: `WorkspaceTabBar.vue` Component

A new component at `src/components/workspace/WorkspaceTabBar.vue` renders the horizontal tab strip.

**Visual specs (from playground):**

- Fixed height: 38px, `--sunken` background, `--stroke` bottom border
- Tab width: min 160px, max 240px, flex-shrink: 0
- Active tab: `--base` background, 2px `--accent` bottom border
- Inactive tab: `--sunken` background, lighten on hover to `--surface-hover`
- Close button: 16x16, visible on hover or active tab
- Status dot: 6x6, left side of tab content (running=amber pulse, done=green, error=red, idle=hidden)
- Tab content: title (truncated ellipsis), meta line (codebase name + optional lens tag)
- Horizontal scroll with 2px scrollbar when overflow

**ARIA (from accessibility standards):**

- Tab bar container: `role="tablist"`, `aria-label="Open sessions"`
- Each tab: `role="tab"`, `aria-selected="true|false"`, `tabindex="0|-1"`
- Close button: `aria-label="Close tab: {title}"`
- Status dot: `aria-hidden="true"` (status communicated via `aria-label` on the tab itself, e.g. "Running: Sidebar V2 layer 1")

**Props:**

- `tabs: TabEntry[]` -- ordered tab array for current context
- `activeSessionId: string | null` -- currently active tab

**Emits:**

- `@select(sessionId)` -- tab clicked
- `@close(sessionId)` -- close button clicked
- `@reorder(fromIndex, toIndex)` -- drag-and-drop reorder completed

### Section 4: Tab Drag-to-Reorder

Drag-and-drop reordering is handled inline in `WorkspaceTabBar.vue` using native HTML5 DnD (consistent with the existing codebase pattern in `SidebarContentPanel.vue`).

**Key details:**

- Each tab gets `draggable="true"`
- `dragstart`: store source index, set ghost opacity to 0.4 via `.tab--dragging` class
- `dragover`: determine drop position (left/right of midpoint), apply `.tab--drag-over-left` or `.tab--drag-over-right` class for 3px accent inset shadow
- `drop`: emit `@reorder(fromIndex, toIndex)` which calls `useWorkspace.reorderTabs()`
- Constrained to same context (cross-context drag not supported per spec)
- Tauri `dragDropEnabled: false` is already set in `tauri.conf.json` (gotcha documented in standards)

### Section 5: `WorkspaceEmptyState.vue` Component

A small component at `src/components/workspace/WorkspaceEmptyState.vue` shown when no tabs are open in the current context.

**Content (R-001.5):**

- Icon (decorative, `aria-hidden="true"`)
- "No open sessions" heading
- Keyboard shortcut hints: `Ctrl+N` New session, `Ctrl+P` Command palette, `Ctrl+B` Toggle sidebar

### Section 6: Keyboard Shortcuts

Global keyboard shortcuts are registered in `App.vue` alongside the existing `handleKeydown` handler.

**New shortcuts:**

| Shortcut | Action | Composable call |
|----------|--------|----------------|
| `Ctrl+1` through `Ctrl+9` | Switch to Nth tab | `useWorkspace.focusTab(contextId, tabs[n-1].sessionId)` |
| `Ctrl+W` | Close active tab | `useWorkspace.closeTab(contextId, activeSessionId)` |
| `Ctrl+Tab` | Cycle forward | Focus next tab (wrap) |
| `Ctrl+Shift+Tab` | Cycle backward | Focus previous tab (wrap) |
| `Ctrl+Shift+T` | Reopen last closed | `useWorkspace.reopenLastClosed(contextId)` |

**Suppression (R-005.5):** All tab shortcuts check for open modals/overlays before firing. The existing `useCommandPalette().isOpen` ref and any future modal refs gate the handlers. A helper function `isOverlayActive()` centralizes this check.

### Section 7: `App.vue` Refactoring

`App.vue` is the primary integration point. Current structure:

```
App.vue
  +-- TheSidebar
  +-- TheHeader
  +-- SessionPreview | ChatThread | ChatEmptyState  (single session)
  +-- SessionBar
  +-- ChatInput
```

New structure:

```
App.vue
  +-- TheSidebar
  +-- TheHeader
  +-- WorkspaceTabBar  (new)
  +-- ChatThread | WorkspaceEmptyState  (active tab content)
  +-- SessionBar  (reflects active tab)
  +-- ChatInput  (sends to active tab's session)
```

**Key changes:**

1. **Remove** single-instance `useChatMessages()` and `useSessionPreview()` calls from App.vue.
2. **Add** `useWorkspace()` and `useTabMessages()` composable usage.
3. **Replace** `displayMessages` computed with `useTabMessages().getMessages(activeTab.sessionId)`.
4. **Route** `handleSend()` through the active tab's session ID/metadata. Resume, fork, and continue logic keyed to active tab.
5. **Remove** `SessionPreview` component usage -- preview messages now load into tab message state via `useTabMessages.loadPreview()`.
6. **SessionBar** binds to active tab's execution state (isExecuting derived from `providerStore.runningSessions.has(activeTab.sessionId)`).
7. **handleNewSession()** clears selection, but tabs remain open. A new session without a tab opens a fresh tab (future: New Session modal).

### Section 8: Sidebar Integration

**`SidebarContentPanel.vue` changes:**

The `handleSessionClick()` function currently calls `store.selectSession(session.sessionMeta)` which triggers full session preview loading and sets `selectedSessionId`. With workspace tabs:

1. Replace `store.selectSession()` call with a workspace tab open: call `useWorkspace().openTab(contextId, sessionMeta)`.
2. Trigger JSONL preview loading into the tab's message state: `useTabMessages().loadPreview(sessionId, ...)` -- this requires the `invokeLoadSession` IPC call currently buried in `useBrowserStore.selectSession()`.
3. Extract the session loading logic from `useBrowserStore.selectSession()` into a standalone function or move it to `useTabMessages` so it can be called independently of the store's selection state.

**Open-in-tab indicator (R-002.5):** `ContentSessionRow.vue` gets a small dot marker on the right side when the session is open as a tab. Derived from `useWorkspace().isSessionOpenInContext(contextId, sessionId)`.

**`useBrowserStore` changes:**

- `selectSession()` becomes a thin wrapper or is deprecated. The preview loading (JSONL fetch) moves to `useTabMessages`.
- `selectedSessionId`, `selectedSessionMessages`, `selectedSessionMeta`, `selectedSessionFilePath`, `isLoadingPreview`, `forkMode` -- these fields are candidates for removal after migration, as tab state replaces them. However, to minimize blast radius, they can remain temporarily as stubs.

### Section 9: Status Dot Resolution

Tab status dots match the sidebar status system (R-001.6). The existing `useContentPanel.getSessionStatus()` logic (checks `providerStore.runningSessions`) is extracted to a shared utility so both the sidebar and tab bar can use it:

- `running`: `providerStore.runningSessions.has(sessionId)` -- amber pulsing dot
- `done`/`error`: Not yet persisted (per content panel OQ-2). Shows as idle for now.
- `idle`: No dot visible

This is the same limitation as the sidebar -- when done/error state tracking is added, both sidebar and tab bar will benefit.

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `src/composables/useWorkspace.ts` | Create | Core tab state: per-context open tabs, active tab, ordering, reopen-last-closed |
| `src/composables/useWorkspace.spec.ts` | Create | Unit tests: open/close/focus lifecycle, per-context isolation, reorder, reopen, duplicate prevention, neighbor activation |
| `src/composables/useTabMessages.ts` | Create | Per-session message state: session-keyed ChatMessage maps, preview loading, event routing by session ID |
| `src/composables/useTabMessages.spec.ts` | Create | Unit tests: per-session message accumulation, event routing, preview merge, clearSession |
| `src/components/workspace/WorkspaceTabBar.vue` | Create | Tab bar component: tab rendering, active styling, close button, status dots, drag reorder, ARIA |
| `src/components/workspace/WorkspaceTabBar.spec.ts` | Create | Unit tests: renders tabs, active styling, close emit, empty state not shown |
| `src/components/workspace/WorkspaceEmptyState.vue` | Create | Empty state when no tabs open: icon, message, keyboard hints |
| `src/components/workspace/index.ts` | Create | Barrel export for workspace components |
| `src/composables/index.ts` | Modify | Add exports for `useWorkspace` and `useTabMessages` |
| `src/App.vue` | Modify | Replace single-session model with tab-based routing: add useWorkspace/useTabMessages, wire WorkspaceTabBar, route content to active tab, update handleSend/handleNewSession, add keyboard shortcuts |
| `src/components/sidebar/SidebarContentPanel.vue` | Modify | Replace `store.selectSession()` with `useWorkspace().openTab()` + `useTabMessages().loadPreview()`, pass open-in-tab state to session rows |
| `src/components/sidebar/ContentSessionRow.vue` | Modify | Add open-in-tab dot indicator (small `--primary` dot on right side when session is open as a tab) |
| `src/types/workspace.ts` | Create | Type definitions: `TabEntry`, `WorkspaceState` (exported from types barrel) |
| `src/types/index.ts` | Modify | Add `workspace.ts` exports to barrel |
| `src/test/factories.ts` | Modify | Add `makeTabEntry()` factory |

## Data Model Changes

No database or backend changes. All new state is in-memory frontend only.

**New TypeScript types (in `src/types/workspace.ts`):**

```typescript
/** A single open tab referencing a session. */
export interface TabEntry {
  sessionId: string
  sessionMeta: SessionMeta
}
```

The `useWorkspace` composable internally uses `Map<string, TabEntry[]>` for per-context tab arrays and `Map<string, string | null>` for per-context active tab tracking. These are implementation details, not exported types.

## API Changes

None. This feature is entirely frontend. No new Tauri commands, no IPC changes. The existing `invokeLoadSession()` IPC call is reused for loading session JSONL into tab message state.

## Test Strategy

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `src/composables/useWorkspace.ts` | `src/composables/useWorkspace.spec.ts` | Open/close/focus lifecycle, per-context tab isolation, reorder, reopen-last-closed, duplicate prevention, neighbor activation on close (prefer right, fallback left), empty state transitions, no-op on missing tab |
| `src/composables/useTabMessages.ts` | `src/composables/useTabMessages.spec.ts` | Session-keyed message accumulation, event routing by session ID, preview + live message merging, addUserMessage per session, clearSession removes state, cursor reset on store clear |
| `src/components/workspace/WorkspaceTabBar.vue` | `src/components/workspace/WorkspaceTabBar.spec.ts` | Renders correct number of tabs, active tab has accent border class, close button emits close event, status dots render correct classes, tab click emits select, ARIA attributes present |
| `src/components/sidebar/SidebarContentPanel.vue` | (existing spec or manual) | Clicking session calls openTab instead of selectSession, open-in-tab indicator renders |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `makeTabEntry()` | `src/test/factories.ts` | Factory for `TabEntry` with sensible defaults, delegates to `makeSession()` for `sessionMeta` |

### What NOT to Test

- `WorkspaceEmptyState.vue` -- pure template, no logic
- `src/components/workspace/index.ts` -- barrel export, no logic
- `src/types/workspace.ts` -- type definitions only
- HTML5 drag-and-drop event sequences in tab reorder -- integration/manual testing only (consistent with existing DnD in sidebar)
- `Ctrl+Tab` / `Ctrl+Shift+Tab` browser-level key capture edge cases -- manual verification only

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Per-tab message state architecture | Session-keyed `Map<sessionId, ChatMessage[]>` in `useTabMessages` composable (OQ-1 resolution) | (A) Multiple `useChatMessages` instances per tab; (C) Message state inside `useWorkspace` | Option B (Map) is simplest: single composable, single watcher on provider events, routes by session ID. Option A creates N watchers and N cursors. Option C violates separation of concerns (workspace = tabs, not messages). |
| 2 | Provider event routing | Global event array + consumer-side filter by session ID (OQ-2 resolution) | Refactor provider store to per-session event arrays | The provider store is well-tested and stable. Adding per-session arrays requires significant store refactoring. Filtering in `useTabMessages` is a 3-line change and keeps the store simple. |
| 3 | Memory budget for background tabs | No cap for v1 (OQ-3 resolution) | LRU eviction, max-tabs-per-context limit | Sessions are text messages -- even 50 open tabs with 100 messages each is under 10MB. Add a cap later if monitoring shows issues. |
| 4 | Component location | `src/components/workspace/` directory | Directly in `src/components/` | Workspace is a logical grouping (tab bar + empty state + future split panes). Directory keeps workspace components cohesive and avoids cluttering the flat components directory. |
| 5 | Singleton composable vs Pinia store for workspace state | Composable with module-level reactive state | Pinia store `useWorkspaceStore` | Tab state is ephemeral (no persistence, no IPC). Pinia stores are for state containers that interact with backends. `useWorkspace` is pure frontend logic -- composable is the right abstraction per standards. Module-level reactive Maps give singleton behavior without Pinia overhead. |
| 6 | Sidebar integration approach | Replace `store.selectSession()` call site in SidebarContentPanel | Add event bus or custom event between sidebar and workspace | Direct composable call is simpler, more explicit, and testable. No need for indirection when both components can import the same composable. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| `App.vue` refactoring is large and touches the main integration point | High | Medium | Incremental migration: first add tab bar alongside existing single-session mode, then swap content rendering, then remove old code. Each step is independently testable. |
| Provider events missing `session_id` field on some event types | High | Low | Audit all `ProviderEvent` variants to confirm `session_id` is present. Fall back to `currentExecutionId` for routing if session_id is absent on any event type. |
| `Ctrl+W` conflicts with browser/Tauri window close | Medium | Medium | Tauri on Windows: `Ctrl+W` is not a default window-close shortcut (that's `Alt+F4`). Still, add `e.preventDefault()` to ensure Tauri doesn't intercept it. Test on Windows specifically. |
| `Ctrl+Tab` may be captured by Tauri/WebView2 before reaching the app | Medium | Medium | Test early. If WebView2 intercepts `Ctrl+Tab`, explore Tauri's `on_webview_event` hook or global shortcut registration as fallback. |
| Stale session metadata in tabs after background refresh | Low | Medium | When `browserStore.loadSessions()` refreshes session data, tab entries should update their `sessionMeta` snapshot. Add a watcher in `useWorkspace` that syncs tab metadata from the store when sessions reload. |

## Review

_Not yet reviewed. Run `/spec-review workspace-tabs` to analyze this document against the codebase._
