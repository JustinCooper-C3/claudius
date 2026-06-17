# Feature: Workspace Tabs

## Overview

Claudius currently displays a single session at a time in the main content area -- either a preview or an active chat. The workspace tabs feature introduces a VS Code-style tabbed interface so users can keep multiple sessions open simultaneously, switch between them instantly, and maintain per-context tab state. Each context (group) in the sidebar rail gets its own set of open tabs, so switching contexts swaps the entire tab bar. This eliminates the single-session bottleneck and lets power users (Persona C) manage parallel work across codebases without losing context.

## Glossary

| Term | Definition |
|------|------------|
| Context | A group selected in the sidebar rail. Each context has its own independent set of open tabs. |
| Tab | A reference to an open session displayed in the tab bar. Contains session metadata and can be active, background, or closed. |
| Active tab | The single tab whose content is rendered in the main content area. One active tab per context. |
| Tab bar | The horizontal strip between the header and the chat area that displays all open tabs for the current context. |
| Lens tag | A small label on a tab showing the non-default config dir slug (e.g., `experimental`, `ui-guy`). Only visible for sessions from non-default config dirs. |
| Workspace | The main content area to the right of the sidebar, comprising the tab bar, chat thread, and input area. |

## User Stories

### US-001: Tab bar rendering and interaction
**As a** Claudius user,
**I want** a tab bar showing my open sessions with status indicators,
**So that** I can see all my active work at a glance and switch between sessions with a single click.

**Acceptance Criteria:**
- [ ] R-001.1: A horizontal tab bar renders below the header and above the chat area. Each tab displays: status dot (running/done/error/idle), session title (truncated with ellipsis), codebase name, and lens tag (if non-default config dir).
- [ ] R-001.2: The active tab has a distinct visual treatment: `--base` background and a 2px `--accent` bottom border. Inactive tabs use `--sunken` background and lighten on hover.
- [ ] R-001.3: Each tab has a close button (x) that appears on hover or when the tab is active. Clicking close removes the tab from the open set.
- [ ] R-001.4: Tab width is constrained between 160px minimum and 240px maximum. When tabs overflow the available width, the tab bar scrolls horizontally with a 2px scrollbar.
- [ ] R-001.5: When no tabs are open, the workspace shows an empty state with the message "No open sessions" and keyboard shortcut hints (Ctrl+N, Ctrl+P, Ctrl+B).
- [ ] R-001.6: Tab status dots match the sidebar status system: running (amber pulse), done (green), error (red), idle (no dot).
- [ ] R-001.7: The tab bar height is fixed at 38px and does not grow or shrink.

### US-002: Tab lifecycle (open, close, focus)
**As a** Claudius user,
**I want** clicking a session in the sidebar to open it as a tab (or focus it if already open),
**So that** the sidebar and tab bar stay in sync and I never have duplicate tabs.

**Acceptance Criteria:**
- [ ] R-002.1: Clicking a session row in the `SidebarContentPanel` opens a new tab for that session if one does not already exist, and makes it the active tab.
- [ ] R-002.2: If a tab for the clicked session already exists, it becomes the active tab without creating a duplicate.
- [ ] R-002.3: Closing the active tab activates the nearest neighbor (prefer right, fallback left). If no tabs remain, the workspace shows the empty state.
- [ ] R-002.4: Closing a non-active tab removes it from the tab bar without changing the active tab.
- [ ] R-002.5: Sessions that are open as tabs are visually indicated in the sidebar content panel with a small dot marker on the right side of the session row.
- [ ] R-002.6: The `useBrowserStore.selectSession()` call that currently triggers a full-page session preview is replaced by the tab-open behavior. Session preview content loads into the active tab's content area.

### US-003: Per-context tab state
**As a** user who works across multiple contexts (groups),
**I want** each context to maintain its own set of open tabs and active tab selection,
**So that** switching contexts via the rail swaps the tab bar without losing my open sessions in other contexts.

**Acceptance Criteria:**
- [ ] R-003.1: Each context (group ID from the rail) maintains an independent ordered list of open tabs and an active tab pointer.
- [ ] R-003.2: Switching contexts in the rail swaps the tab bar to show the target context's tabs. The previously active context's tab state is preserved in memory.
- [ ] R-003.3: If the target context has no open tabs, the workspace shows the empty state.
- [ ] R-003.4: Opening a session from the sidebar automatically associates the tab with the current context.

### US-004: Tab drag-to-reorder
**As a** user with multiple open tabs,
**I want** to drag tabs to reorder them in the tab bar,
**So that** I can organize my workspace to match my workflow.

**Acceptance Criteria:**
- [ ] R-004.1: Tabs are draggable via HTML5 drag-and-drop. Dragging a tab shows a ghost at reduced opacity (0.4).
- [ ] R-004.2: Drop targets are indicated by a 3px accent-colored inset shadow on the left or right edge of the target tab, depending on drop position relative to the source.
- [ ] R-004.3: Dropping a tab at a new position reorders the context's tab array. The active tab selection is preserved.
- [ ] R-004.4: Dragging is constrained to tabs within the same context. Cross-context tab dragging is not supported.

### US-005: Keyboard shortcuts for tab navigation
**As a** keyboard-driven user,
**I want** shortcuts to switch, close, and cycle tabs,
**So that** I can navigate my workspace without touching the mouse.

**Acceptance Criteria:**
- [ ] R-005.1: `Ctrl+1` through `Ctrl+9` switch to the Nth open tab in the current context. If N exceeds the tab count, the shortcut is a no-op.
- [ ] R-005.2: `Ctrl+W` closes the active tab. If no tabs are open, it is a no-op.
- [ ] R-005.3: `Ctrl+Tab` cycles forward through tabs. `Ctrl+Shift+Tab` cycles backward. Wraps around at the ends.
- [ ] R-005.4: `Ctrl+Shift+T` reopens the last closed tab (single-level undo). If no tab was recently closed, it is a no-op.
- [ ] R-005.5: All tab keyboard shortcuts are suppressed when a modal or overlay (command palette, context menu) is open.

### US-006: Main content area per tab
**As a** Claudius user,
**I want** each tab to display its session's chat history and accept input,
**So that** I can resume, preview, or interact with any open session.

**Acceptance Criteria:**
- [ ] R-006.1: The active tab's content area displays the session's chat messages using the existing `ChatThread` component. Preview messages (from JSONL) and live messages (from streaming) are merged seamlessly, consistent with the current `displayMessages` computed in `App.vue`.
- [ ] R-006.2: The `ChatInput` component appears below the chat thread for the active tab. Sending a message resumes/forks/continues the session associated with the active tab.
- [ ] R-006.3: Only the active tab's content is rendered in the DOM. Background tabs do not render their chat thread but preserve their message state in memory.
- [ ] R-006.4: When switching tabs, the chat thread scrolls to the bottom of the new active tab's messages (matching the existing auto-scroll behavior).
- [ ] R-006.5: The `SessionBar` reflects the active tab's session metadata (execution state, session ID, config dir).
- [ ] R-006.6: Streaming events from the provider store are routed to the correct tab based on session ID. Events for a background tab accumulate in its message state and render when the tab is activated.

### US-007: useWorkspace composable
**As a** developer maintaining Claudius,
**I want** tab state management encapsulated in a `useWorkspace` composable,
**So that** tab logic is reusable, testable, and decoupled from UI components.

**Acceptance Criteria:**
- [ ] R-007.1: A `useWorkspace` composable at `src/composables/useWorkspace.ts` manages all tab state: open tabs per context, active tab per context, tab ordering, and recently closed tab (for Ctrl+Shift+T).
- [ ] R-007.2: The composable exposes: `openTab(contextId, session)`, `closeTab(contextId, sessionId)`, `focusTab(contextId, sessionId)`, `reorderTabs(contextId, fromIndex, toIndex)`, `reopenLastClosed(contextId)`, `getTabsForContext(contextId)`, `getActiveTab(contextId)`.
- [ ] R-007.3: The composable emits no IPC calls. It is pure frontend state management.
- [ ] R-007.4: The composable is covered by unit tests at `src/composables/useWorkspace.spec.ts` verifying: open/close/focus lifecycle, per-context isolation, reorder, reopen-last-closed, duplicate prevention, and neighbor activation on close.

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| `useWorkspace` composable | Unit | Open/close/focus lifecycle, per-context tab isolation, reorder, reopen-last-closed, duplicate prevention, neighbor activation on close |
| Tab bar component | Unit | Renders correct tabs, active tab styling, close button behavior, empty state |
| Sidebar integration | Unit | Clicking session opens/focuses tab, open-in-tab indicator renders |
| Keyboard shortcuts | Unit | Ctrl+1-9, Ctrl+W, Ctrl+Tab, Ctrl+Shift+T fire correct composable methods |
| Message routing | Unit | Streaming events route to correct tab's message state |
| Drag-to-reorder | Integration | Drag source/target visual states, drop reorders array |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- **New Session modal** -- separate spec (Layer 2 in sidebar-v2 roadmap)
- **Split panes / side-by-side sessions** -- deferred to Phase 2+
- **Terminal emulation** -- sessions are chat-based, not xterm
- **Session search/filter within tabs** -- handled by sidebar search (Layer 3 polish)
- **Tab persistence across app restart** -- deferred; tabs are in-memory only for now
- **Cross-context tab dragging** -- tabs stay within their context
- **Tab pinning** -- not in initial implementation
- **Tab overflow dropdown menu** -- horizontal scroll is sufficient for v1

## Dependencies

- **Sidebar V2 Layer 1 (content panel)** -- `SidebarContentPanel.vue` and `useContentPanel` must be functional for sidebar-to-tab integration. Currently in progress (`docs/specs/20260314-sidebar-v2-layer1-content-panel/`).
- **`useBrowserStore`** -- session selection, session loading, and session metadata. Already exists and is stable.
- **`useProviderStore`** -- execution state, running sessions map, streaming events. Already exists and is stable.
- **`useChatMessages`** -- transforms provider events into `ChatMessage[]`. Must be adapted to support per-tab message state (currently a single global instance).
- **`useSessionPreview`** -- converts JSONL `SessionMessage[]` into displayable format. Must be adapted for per-tab usage.
- **Existing components** -- `ChatThread`, `ChatInput`, `SessionBar`, `ChatEmptyState` are reused as-is inside the workspace.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Workspace Tabs Playground | `docs/playground/workspace-tabs.html` | Interactive mockup defining visual design, layout, interactions, and data model for the tab system |
| Project & Session UX | `docs/ux/project-session-ux.md` | Defines P2 tab requirements (P2-01, P2-05), keyboard shortcuts (Ctrl+Tab, Ctrl+1-9, Ctrl+W, Ctrl+Shift+T), and main content area modes |
| Sidebar V2 Roadmap | `docs/roadmaps/sidebar-v2/roadmap.md` | Dependency chain for sidebar layers; workspace tabs builds on Layer 1 content panel |
| Sidebar V2 Layer 1 Spec | `docs/specs/20260314-sidebar-v2-layer1-content-panel/` | Content panel that drives sidebar-to-tab click integration |
| Persistent Process Architecture | `docs/adr/012-persistent-process-architecture.md` | One persistent process per active session; affects how streaming events route to tabs |
| Accessibility Standards | `docs/standards/accessibility.md` | Tab bar ARIA requirements: `role="tablist"`, `role="tab"`, `aria-selected`, focus management |
| Coding Standards | `docs/standards.md` | Vue composable conventions, Pinia store patterns, BEM CSS naming, component naming |
| Drag-Drop Pattern | `docs/patterns/vue-drag-drop.ts` | Reference pattern for HTML5 DnD composable |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Reference pattern for keyboard navigation composable |

## Open Questions

- [ ] **OQ-1: Per-tab message state vs global.** The current `useChatMessages` composable maintains a single global message array. Workspace tabs require per-tab message state. Option A: instantiate `useChatMessages` per tab (multiple instances). Option B: refactor to a map keyed by session ID. Option C: move message state into `useWorkspace`. Recommendation: Option B -- a `Map<sessionId, ChatMessage[]>` in the composable, with the active tab's session ID selecting which array to render.
- [ ] **OQ-2: Provider store event routing.** `useProviderStore` currently tracks a single `currentExecutionId` and a single `events` array. With multiple tabs, events from different sessions need routing to the correct tab's message buffer. This may require the provider store to support multiple concurrent execution contexts, or the workspace composable to filter events by session ID.
- [ ] **OQ-3: Memory budget for background tabs.** Each open tab holds its full message history in memory. With many tabs open across contexts, this could accumulate significant memory. Should we cap the number of open tabs per context (e.g., 20) or implement LRU eviction for the oldest background tabs? Recommendation: No cap for v1 -- monitor in practice. Add a cap later if memory becomes an issue.

## Review

_Not yet reviewed. Run `/spec-review workspace-tabs` to analyze this document against the codebase._
