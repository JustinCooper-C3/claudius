# Feature: Session Controllers

## Overview

Claudius's frontend session management has reached its complexity ceiling. State that should be per-session (execution flags, error messages, event buffers, lifecycle state, fork mode, scroll position) is scattered across four modules with global scope: `useProviderStore`, `useTabMessages`, `useSessionLifecycle`, and `useBrowserStore`. This causes ten documented problems including cross-session spinner bleed, misrouted events, global error display, and a 5-branch `handleSend()` router that grows with every new session type.

This feature introduces a **SessionController** — a per-tab reactive object that owns all state for a single Claude Code session — and a controller registry that routes provider events by session ID. The result: `useTabMessages`, `useSessionLifecycle`, and `useSessionPreview` are deleted; `useProviderStore` becomes a thin IPC wrapper; `App.vue` becomes a layout shell delegating to a new `SessionView` component; and concurrent multi-session execution works by design rather than by accident.

This is a clean-slate implementation of ADR-014, merging all four ADR phases into a single spec. No backwards compatibility, no phased migration.

## Glossary

| Term | Definition |
|------|------------|
| **SessionController** | Per-tab reactive object owning a session's identity, execution state, messages, lifecycle, scroll position, and send/cancel/dispose methods |
| **Controller registry** | Module-level singleton (`useSessionControllers`) maintaining a `Map<tabId, SessionController>` with event routing |
| **Tab ID** | Stable local key (UUID) identifying a workspace tab. The controller is keyed on tab ID, not session ID |
| **Session ID** | Real Claude Code CLI session UUID, received from the backend via `SessionStarted` events. Unknown at tab creation time |
| **Execution ID** | Backend-assigned UUID for a single prompt execution (one session may have many executions) |
| **Preview messages** | Historical `ChatMessage[]` loaded from JSONL files via `invokeLoadSession` |
| **Live messages** | `ChatMessage[]` built from streaming `ProviderEvent`s during active execution |
| **SessionView** | Vue component receiving a controller prop, composing ChatThread + SessionBar + ChatInput |

## User Stories

### US-001: Per-session execution state
**As a** developer using multiple Claude sessions simultaneously,
**I want** each session's execution state (spinner, error, execution ID) to be independent,
**So that** starting, completing, or failing one session does not affect the display of any other session.

**Acceptance Criteria:**
- [ ] R-001.1: Each `SessionController` owns its own `isExecuting: Ref<boolean>`, `error: Ref<string | null>`, and `executionId: Ref<string | null>` — none of these exist on `useProviderStore`
- [ ] R-001.2: Starting execution in tab A does not change `isExecuting` on tab B's controller
- [ ] R-001.3: An error from session A's execution is only visible on session A's tab — session B shows no error
- [ ] R-001.4: Cancelling execution targets the specific controller's `executionId`, not a global `currentExecutionId`
- [ ] R-001.5: `useProviderStore` no longer exposes `isExecuting`, `error`, `currentExecutionId`, `lastSessionId`, or `events[]` — these are fully removed

### US-002: Event routing by session ID
**As a** developer with concurrent sessions,
**I want** provider events to route to the correct session by matching `session_id`,
**So that** text output, tool results, and completion events never appear in the wrong tab.

**Acceptance Criteria:**
- [ ] R-002.1: The controller registry listens for provider events globally (single listener set) and routes each event to the controller whose `sessionId` matches `event.session_id`
- [ ] R-002.2: Events without a `session_id` field are logged at `warn` level and dropped — no implicit `activeStreamSessionId` fallback
- [ ] R-002.3: `SessionStarted` events set the controller's `sessionId` ref (the real CLI UUID), transitioning the controller from "pending" to "active"
- [ ] R-002.4: `Completed` and `Failed` events update the controller's lifecycle state and `isExecuting` flag
- [ ] R-002.5: Provider completion/error Tauri events (`claudius:provider:completed`, `claudius:provider:error`) route to the correct controller by matching `execution_id`
- [ ] R-002.6: No module-level `activeStreamSessionId` variable exists anywhere in the codebase after this feature

### US-003: Unified send routing
**As a** developer,
**I want** sending a prompt to be a single call (`controller.send(text)`),
**So that** the 5-branch `handleSend()` routing logic in App.vue is eliminated.

**Acceptance Criteria:**
- [ ] R-003.1: `SessionController.send(text)` handles new-session vs resume vs fork internally based on the controller's own state (has `sessionId` been set? is `forkMode` enabled?)
- [ ] R-003.2: App.vue's `handleSend` reduces to: get active controller, call `controller.send(text)` — no conditional branches for fork/resume/continue/bare-execute
- [ ] R-003.3: New session flow: consuming a pending session creates a controller, opens a tab, and calls `controller.send(text)` — the controller calls `providerStore.executePrompt()` internally
- [ ] R-003.4: Resume flow: controller detects it has a `sessionId` and calls `providerStore.resumeSession()` internally
- [ ] R-003.5: Fork flow: controller detects `forkMode` is set and calls `providerStore.forkSession()` internally, then clears `forkMode`
- [ ] R-003.6: `forkMode` is a per-controller flag (`Ref<boolean>`), not a global on `useBrowserStore` — `useBrowserStore.forkMode` is removed

### US-004: Message ownership in controllers
**As a** developer switching between tabs,
**I want** each controller to own its session's messages (both preview and live),
**So that** starting a new execution in one tab does not clear another tab's message history.

**Acceptance Criteria:**
- [ ] R-004.1: `SessionController` owns `messages: Ref<ChatMessage[]>` — a merged view of preview + live messages
- [ ] R-004.2: `SessionController` owns `previewLoaded: Ref<boolean>` tracking whether JSONL preview has been fetched
- [ ] R-004.3: `controller.loadPreview()` fetches historical messages via `invokeLoadSession` and populates the preview portion of `messages`
- [ ] R-004.4: Live streaming events append to the live portion of `messages` — the merged computed updates reactively
- [ ] R-004.5: `useTabMessages` composable is deleted — no module-level `messagesBySession`, `previewBySession`, or `cursorBySession` Maps exist
- [ ] R-004.6: `useSessionPreview` composable is deleted — its transform logic is absorbed into the controller
- [ ] R-004.7: User messages are added to the controller's message buffer via `controller.send()` (which appends a user ChatMessage before calling IPC)

### US-005: Session lifecycle in controllers
**As a** developer,
**I want** each controller to own its session's lifecycle state machine,
**So that** `useSessionLifecycle` (a singleton) is eliminated and multiple sessions can be in different states simultaneously.

**Acceptance Criteria:**
- [ ] R-005.1: `SessionController` owns `state: Ref<SessionState>` with values: `idle`, `connecting`, `running`, `completed`, `failed`
- [ ] R-005.2: State transitions happen automatically: `idle` -> `connecting` on `send()`, `connecting` -> `running` on `SessionStarted` event, `running` -> `completed` on `Completed` event, `running` -> `failed` on `Failed` event
- [ ] R-005.3: `useSessionLifecycle` composable is deleted — no standalone lifecycle module exists
- [ ] R-005.4: Multiple controllers can be in `running` state simultaneously without interference

### US-006: Controller lifecycle management
**As a** developer,
**I want** controllers to be created when tabs open and disposed when tabs close,
**So that** resources (event listeners, process handles) are cleaned up and never leaked.

**Acceptance Criteria:**
- [ ] R-006.1: `useSessionControllers` composable provides `createController(tabId, options)`, `getController(tabId)`, `disposeController(tabId)`, and `disposeAll()`
- [ ] R-006.2: `createController` returns a new `SessionController` and registers it in the `Map<tabId, SessionController>`
- [ ] R-006.3: `disposeController` calls `controller.dispose()` (which cleans up messages, resets state, and will kill persistent process when ADR-012 is implemented) then removes from the map
- [ ] R-006.4: Tab close in `useWorkspace` triggers `disposeController(tabId)` — the controller and its state are garbage collected
- [ ] R-006.5: `disposeAll()` is called on app shutdown to clean up all controllers
- [ ] R-006.6: Opening an existing session as a tab creates a controller and immediately calls `controller.loadPreview()` to fetch historical messages
- [ ] R-006.7: The registry routes provider events using a single set of global Tauri event listeners (registered once), not per-controller listeners

### US-007: SessionView component and App.vue simplification
**As a** developer maintaining the codebase,
**I want** session rendering extracted into a `SessionView` component that receives a controller prop,
**So that** App.vue becomes a thin layout shell and session rendering is encapsulated.

**Acceptance Criteria:**
- [ ] R-007.1: `SessionView.vue` receives a `SessionController` prop and renders: `ChatThread` (bound to `controller.messages`), `SessionBar` (bound to `controller.isExecuting`, `controller.error`), and `ChatInput` (emitting to `controller.send()`)
- [ ] R-007.2: `ChatInput` is only rendered when a controller exists — no "input with no target" state (the empty state shows `WorkspaceEmptyState` without input)
- [ ] R-007.3: App.vue template reduces to: sidebar + tab bar + `<SessionView v-if="activeController" :controller="activeController" />` + `<WorkspaceEmptyState v-else />`
- [ ] R-007.4: App.vue no longer imports or uses `useTabMessages`, `useSessionLifecycle`, or `useSessionPreview`
- [ ] R-007.5: `handleSend` in App.vue is deleted — `SessionView` calls `controller.send()` directly
- [ ] R-007.6: The error banner renders per-controller (`controller.error`), not from `providerStore.error`
- [ ] R-007.7: `handleCancel` in App.vue is deleted — `SessionView` calls `controller.cancel()` directly

### US-008: Scroll position preservation
**As a** developer switching between tabs,
**I want** each tab to remember its scroll position,
**So that** switching away and back does not reset to the top or bottom.

**Acceptance Criteria:**
- [ ] R-008.1: `SessionController` owns `scrollPosition: Ref<number>` (pixel offset from top)
- [ ] R-008.2: `ChatThread` saves the current scroll position to the controller when the tab is deactivated (switched away from)
- [ ] R-008.3: `ChatThread` restores the saved scroll position from the controller when the tab is reactivated (switched back to)
- [ ] R-008.4: New controllers initialize `scrollPosition` to `Infinity` (scroll to bottom) so new sessions start at the latest message

### US-009: Provider store reduction
**As a** developer,
**I want** `useProviderStore` to be a thin IPC pass-through,
**So that** it has no execution state and controllers are the single source of truth.

**Acceptance Criteria:**
- [ ] R-009.1: `useProviderStore` retains: `executePrompt()`, `resumeSession()`, `cancelExecution(executionId)`, `forkSession()`, `loadRunningSessions()`, `runningSessions`, `activeConfigDir`, `setActiveConfigDir()` — `continueSession()` is removed (superseded by OQ-3: every execution requires a controller/tab)
- [ ] R-009.2: `useProviderStore` removes: `isExecuting`, `error`, `events`, `currentExecutionId`, `lastSessionId`, `clearEvents()`, `resetSession()`
- [ ] R-009.3: `cancelExecution()` accepts an `executionId` parameter (passed by the controller) instead of reading from `currentExecutionId`
- [ ] R-009.4: `useProviderStore` no longer registers its own provider event listeners — the controller registry owns all event subscriptions
- [ ] R-009.5: IPC action methods (`executePrompt`, `resumeSession`, etc.) return the execution ID and throw on failure — they do not mutate any store state

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| `SessionController` | Unit | Construction, state transitions (idle->connecting->running->completed/failed), `send()` routing (new vs resume vs fork), `cancel()`, `dispose()`, message accumulation from events, scroll position |
| `useSessionControllers` | Unit | Registry CRUD (create, get, dispose, disposeAll), event routing to correct controller by session_id, handling events with no matching controller, handling events without session_id |
| `SessionView` | Unit | Renders ChatThread/SessionBar/ChatInput from controller props, no-render when controller absent, send/cancel delegation |
| `useProviderStore` (refactored) | Unit | IPC pass-through returns execution ID, no state mutation on execute/resume/fork/cancel, runningSessions still works |
| Event routing integration | Integration | Two controllers registered, events with different session_ids route to correct controllers, completion events update correct controller's state |
| App.vue integration | Integration | Tab open creates controller + loads preview, tab close disposes controller, send routes through controller, active controller switches on tab change |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- **Backend/Rust changes** — provider IPC layer stays the same, no new Tauri commands
- **Persistent process implementation** — ADR-012 execution (bidirectional stream-json, process spawn/kill) is a separate spec; controllers prepare for it but do not implement it
- **New UI features** — this is architectural refactoring, not feature work
- **Settings UI for keybindings** — no changes to the command system
- **Search/multi-select** — Layer 3 sidebar features are unrelated
- **Permission interception UI** — `PermissionRequest` events are forwarded to controllers but no permission dialog is built
- **Todo tracker integration** — the existing `useTodoTracker` wiring in App.vue will be moved to SessionView as part of the App.vue simplification, but no new todo features are added
- **`continueSession` flow** — the "no active tab, continue last session" branch is removed; every execution requires a controller (and therefore a tab)

## Dependencies

- **ADR-014** (`docs/adr/014-session-controller-architecture.md`) — the architectural decision this spec implements
- **ADR-012** (`docs/adr/012-persistent-process-architecture.md`) — backend process model that controllers will eventually own; `dispose()` is the hook point
- **`useWorkspace` composable** — tab open/close/focus events trigger controller creation/disposal; the workspace composable is not modified but its consumers change
- **`useProviderStore`** — refactored to thin IPC wrapper; controllers call its action methods
- **`src/ipc/provider.ts`** — IPC invoke wrappers and Tauri event listeners; event listener registration moves from the store to the controller registry
- **`src/ipc/browser.ts`** — `invokeLoadSession` for preview loading, consumed by controllers
- **`src/types/chat.ts`** — `ChatMessage`, `ContentBlock`, block types; unchanged but consumed by controllers
- **`src/types/browser.ts`** — `SessionMeta`, `SessionMessage`; unchanged but consumed by controllers

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| ADR-014: Session Controller Architecture | `docs/adr/014-session-controller-architecture.md` | Primary source — defines the full architecture this spec implements |
| ADR-012: Persistent Process Architecture | `docs/adr/012-persistent-process-architecture.md` | Backend process model; controllers are the frontend counterpart to `SessionProcess` |
| ADR-008: LLM Execution Architecture | `docs/adr/008-llm-execution-architecture.md` | CLI execution model; provider IPC wrappers consumed by controllers |
| Coding Standards | `docs/standards.md` | Module boundaries, naming, barrel exports, composable patterns |
| Reference Patterns | `docs/patterns/` | Composable patterns, Vue component patterns |
| Project & Session UX | `docs/ux/project-session-ux.md` | Tab interaction model, session open/close flows |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL session format consumed by preview loading |
| Accessibility Standards | `docs/standards/accessibility.md` | Focus management, keyboard nav for SessionView |

## Open Questions

- [ ] **OQ-1: Tab ID vs session ID for workspace integration.** `useWorkspace` currently keys tabs on `sessionId` (`TabEntry.sessionId`). Controllers are keyed on `tabId`. Should `TabEntry` gain a `tabId` field (decoupling tab identity from session identity), or should controllers use the existing `sessionId` as their key? The ADR says "per-tab, not per-session-ID" which implies `TabEntry` needs a `tabId`. Impact: changes to `useWorkspace`, `WorkspaceTabBar`, and all tab consumers.
- [ ] **OQ-2: Event routing for events that lack session_id today.** `TextOutput`, `ThinkingOutput`, `ToolUseStarted`, and `ToolResult` currently lack `session_id` in the Tauri event payload (they rely on `activeStreamSessionId`). ADR-014 says "persistent process protocol guarantees session_id on all events" but the current one-shot model does not. Should controllers fall back to "most recently created controller in `connecting` state" for the interim, or should the Rust layer be patched to tag all events with the execution's session_id? Impact: determines whether a small backend change is needed despite "no Rust changes" scope.
- [ ] **OQ-3: `useBrowserStore` selected session state.** `useBrowserStore` has `selectedSessionId`, `selectedSessionMeta`, `selectedSessionMessages`, `selectedSessionFilePath` — these are used by the sidebar session preview panel (click a session in the sidebar to preview without opening a tab). Are these deleted (sidebar preview becomes "open as tab"), or do they survive as a separate concern from controllers?

## Review

_Not yet reviewed. Run `/spec-review session-controllers` to analyze this document against the codebase._
