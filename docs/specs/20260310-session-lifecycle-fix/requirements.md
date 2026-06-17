# Session Lifecycle Fix — Requirements

> Fix the broken browse → preview → resume flow and wire up missing session lifecycle features.

**Date:** 2026-03-10
**Status:** Draft
**Priority:** P0 (core workflow is broken)
**Phase:** Post-1.4 hotfix
**Dependency:** Must execute AFTER `20260310-sidebar-cleanup` (provides provide/inject architecture, CSS tokens)

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Project & Session UX | `docs/ux/project-session-ux.md` | Locked UX requirements, journey 3 (browse/resume), OQ-UX-4 (preview+input) |
| Coding Standards | `docs/standards.md` | Vue/TS conventions, composable patterns |
| UI Patterns | `docs/patterns/` | Modal, overlay, keyboard nav patterns |
| Session Lifecycle Spec | `docs/specs/20260308-session-lifecycle/` | Original Phase 1.4 design |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | Session ID format, JSONL contract |

---

## Problem Statement

The browse → preview → resume flow — the single most important user journey in Claudius — is broken in multiple places. A user cannot click a session in the sidebar, read the conversation, type a follow-up, and have the session resume. Instead, the input box is invisible during preview, sending a message starts a *new* session, and the session list goes stale. This spec fixes all of it.

---

## User Stories

### US-1: Resume a Previewed Session (P0 — Broken)

**As** a developer browsing past sessions,
**I want** to type a message while previewing a session and have it resume that session,
**So that** I can continue where I left off without extra clicks.

**Acceptance Criteria:**

1. When a session preview is active, ChatInput is visible below the conversation thread.
2. Typing a message and sending it calls `providerStore.resumeSession(selectedSessionId, text)` — NOT `executePrompt`.
3. After sending, the preview transitions seamlessly to an active session (new streaming messages append below historical ones).
4. The session ID from the preview becomes `providerStore.lastSessionId`.
5. `browserStore.clearSelection()` is called only AFTER the resume succeeds, not before.

### US-2: Session Cache Always Refreshes on Expand (P0 — Broken)

**As** a user expanding a project in the sidebar,
**I want** the session list to always reflect the latest sessions on disk,
**So that** I see sessions created from CLI or other Claudius sessions.

**Acceptance Criteria:**

1. `toggleProject` always calls `loadSessions(projectId)` when expanding — even if sessions were previously loaded.
2. Collapsing a project does NOT clear the cache (avoids flicker on re-expand while fetch is in-flight).
3. A loading indicator shows during the refresh.

### US-3: New Sessions Appear After Execution (P0 — Broken)

**As** a user who just completed a prompt execution,
**I want** the newly created session to appear in the sidebar immediately,
**So that** I don't have to restart the app to see my work.

**Acceptance Criteria:**

1. When `onProviderCompleted` fires, the browser store refreshes sessions for the relevant project.
2. The new session appears in the correct project's session list within 1 second of completion.
3. If the project is expanded in the sidebar, the new session is visible without user action.

### US-4: Scroll to Bottom on Preview Load (P1 — Missing)

**As** a user previewing a session,
**I want** the conversation to start scrolled to the bottom (most recent messages),
**So that** I see the latest context immediately.

**Acceptance Criteria:**

1. When a session preview finishes loading, the scroll position is set to the bottom of the conversation.
2. The scroll-to-bottom button still works if the user scrolls up.
3. Switching between previews resets scroll to the bottom of the new session.

### US-5: Running Session Indicators in Sidebar (P1 — Missing)

**As** a user with concurrent sessions,
**I want** to see which sessions are currently running in the sidebar,
**So that** I can monitor active work at a glance.

**Acceptance Criteria:**

1. Sessions with an entry in `providerStore.runningSessions` show a green pulsing dot in the sidebar.
2. The indicator updates in real-time (appears when execution starts, disappears when it completes).
3. Per the UX spec: only Running and Error states get visual indicators. Idle sessions show nothing.

### US-6: Preview Mode Visual Badge (P1 — Missing)

**As** a user,
**I want** a clear visual indicator that I'm in preview mode (not an active session),
**So that** I know my typing will resume the session, not continue an existing live one.

**Acceptance Criteria:**

1. The SessionPreview header shows an orange "Preview" status badge.
2. The badge is visually distinct from the "Running" (green) and "Error" (red) indicators.
3. When the session transitions from preview to active, the badge changes accordingly.

### US-7: Resume and Fork Action Buttons in Preview (P1 — Missing)

**As** a user previewing a session,
**I want** Resume and Fork buttons in the preview header,
**So that** I have explicit actions beyond just typing.

**Acceptance Criteria:**

1. SessionPreview header shows [Resume] and [Fork] buttons alongside the existing [Back] button.
2. [Resume] focuses the ChatInput and scrolls to the bottom.
3. [Fork] opens a fork confirmation flow (prompt for initial message, then calls `providerStore.forkSession`).
4. Both buttons are disabled during loading.

### US-8: Fork Context Menu Wired Up (P1 — Missing)

**As** a user right-clicking a session in the sidebar,
**I want** "Fork session" to actually fork the session,
**So that** I can branch a conversation without opening a preview first.

**Acceptance Criteria:**

1. Clicking "Fork session" in the context menu transitions to the main area with the forked session's conversation loaded.
2. ChatInput is visible and focused.
3. The user's first message triggers `providerStore.forkSession(sessionId, text)`.
4. The fork context menu works for both expanded and previewed sessions.

### US-9: Scroll Reset on Preview Switch (P1 — Missing)

**As** a user switching between session previews,
**I want** each new preview to start scrolled to the bottom,
**So that** I don't see stale scroll positions from the previous preview.

**Acceptance Criteria:**

1. When `selectedSessionId` changes, the scroll container resets to the bottom after messages load.
2. No flash of the old scroll position during the transition.

### US-10: Project Refresh on Window Focus (P1 — Missing)

**As** a user switching between Claudius and a terminal,
**I want** new projects and sessions created in the CLI to appear when I return to Claudius,
**So that** the sidebar stays in sync with reality.

**Acceptance Criteria:**

1. When the Claudius window receives focus, background migration runs (same as on launch).
2. Expanded projects have their session lists refreshed.
3. The refresh is debounced (no rapid-fire on repeated focus/blur).
4. No visual disruption if nothing changed.

---

## Scope

### In Scope

- Fix App.vue layout so ChatInput coexists with SessionPreview
- Fix `handleSend` to route to `resumeSession` when in preview mode
- Fix `toggleProject` to always reload sessions on expand
- Wire `onProviderCompleted` to refresh the relevant project's session list
- Scroll-to-bottom on preview load and preview switch
- Running session indicator dots in sidebar
- Preview mode orange badge
- Resume/Fork buttons in SessionPreview header
- Wire fork context menu action in TheSidebar
- Window focus → background migration refresh
- Scroll reset on preview switch

### Out of Scope

- Tabbed sessions (Phase 2)
- Sidebar search/filter improvements
- Drag-and-drop project reordering
- Config dir picker changes
- Fork confirmation dialog (using inline ChatInput approach instead)
- Multi-select session operations
- Cost display (explicitly removed per user preference)

---

## Dependencies

- `useProviderStore` — `resumeSession`, `forkSession`, `runningSessions`, `onProviderCompleted`
- `useBrowserStore` — `selectSession`, `clearSelection`, `toggleProject`, `loadSessions`
- `useSessionLifecycle` — `startSession`, `forkSession` composable wrappers
- `useAutoScroll` — scroll-to-bottom behavior
- `useSessionPreview` — message transformation
- Tauri window focus event API

---

## User Preferences (Locked)

- Preview shows conversation + ChatInput at bottom
- Session doesn't resume until user types something and sends
- Session preview should start at the bottom of the conversation (most recent messages)
- No cost display in UI (explicitly removed)
