# Tasks: Session Controllers

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Rust backend — propagate `session_id` on all provider events
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/provider/types.rs`, `crates/claudius-core/src/features/provider/cli_types.rs`
- **Requirements:** R-002.1, R-002.2
- **Effort:** S
- **Details:**
  - Add `session_id: Option<String>` with `#[serde(default)]` to `TextOutput`, `ThinkingOutput`, `ToolUseStarted`, and `ToolResult` variants in the `ProviderEvent` enum
  - Update the `From<CliEvent> for Vec<ProviderEvent>` conversion in `cli_types.rs` to propagate `session_id` from `CliAssistantEvent` and `CliUserEvent` into the four new fields
  - Update existing deserialization roundtrip tests to include the new field
  - Add backwards-compat test: deserialize without `session_id` field yields `None`
  - Run `cargo test -p claudius-core` to verify
  - Ref: Design Section 1
- **Done when:** All four event variants carry `session_id`, existing tests pass, new roundtrip tests pass, `cargo test -p claudius-core` green
- **Depends on:** None

### T-002: Frontend types — `session_id` on provider event interfaces + new session types
- **Status:** [x]
- **Files:** `src/ipc/provider.ts`, `src/types/session.ts`, `src/types/workspace.ts`
- **Requirements:** R-002.1, R-005.1, R-001.1
- **Effort:** S
- **Details:**
  - Add `session_id?: string | null` to `TextOutputEvent`, `ThinkingOutputEvent`, `ToolUseStartedEvent`, `ToolResultEvent` in `src/ipc/provider.ts`
  - Create `src/types/session.ts` exporting: `SessionState` type (`'idle' | 'connecting' | 'running' | 'completed' | 'failed'`), `ControllerOptions` interface (`{ projectId, configDir, workingDirectory, sessionId?, sessionMeta? }`), and `SessionControllerInterface` type (public API surface of the controller class)
  - Update `TabEntry` in `src/types/workspace.ts`: add `tabId: string`, add `pinned: boolean`, change `sessionId` to `string | null`, change `sessionMeta` to `SessionMeta | null`
  - Export new types from barrel files
  - Ref: Design Sections 1, 2, data model changes
- **Done when:** TypeScript compiles (ignoring downstream consumers that will break — those are fixed in later tasks), new types are exported, `session_id` fields present on all four event interfaces
- **Depends on:** None

### T-003: Refactor `useWorkspace` for `tabId` and pinned tabs
- **Status:** [x]
- **Files:** `src/composables/useWorkspace.ts`, `src/composables/useWorkspace.spec.ts`
- **Requirements:** R-006.1, R-006.4, R-006.6
- **Effort:** M
- **Details:**
  - Re-key all internal maps on `tabId` instead of `sessionId`
  - Change `openTab(contextId, tabId, options)` to accept a `tabId` and optional `{ sessionMeta?, pinned?, sessionId? }` instead of `SessionMeta`
  - Change `closeTab(contextId, tabId)`, `focusTab(contextId, tabId)` — parameter is `tabId`
  - `getActiveTab()` returns `TabEntry | null` with new shape
  - Add `findTabBySessionId(contextId, sessionId)` — lookup by session ID across tabs
  - Add `getUnpinnedTab(contextId)` — returns the single unpinned preview tab or null
  - Add `replaceUnpinnedTab(contextId, tabId, options)` — replaces existing unpinned tab in-place
  - Update `reorderTabs`, `reopenLastClosed`, `isSessionOpenInContext` to use `tabId` internally
  - Update existing tests to use new API; add tests for `findTabBySessionId`, `getUnpinnedTab`, `replaceUnpinnedTab`, pinned vs unpinned behavior
  - Ref: Design Section 2
- **Done when:** All workspace operations use `tabId`, new lookup methods work, pinned/unpinned semantics enforced, existing + new tests pass
- **Depends on:** T-002

## Core Implementation

### T-004a: Implement `SessionController` class — state model, lifecycle, and send routing
- **Status:** [x]
- **Files:** `src/composables/SessionController.ts`
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4, R-003.1, R-003.3, R-003.4, R-003.5, R-003.6, R-005.1, R-005.2, R-008.1, R-008.4
- **Effort:** L
- **Details:**
  Class skeleton with identity, all reactive state, and the core lifecycle/routing methods.
  - Create `SessionController` class (plain TS class, not a composable) with:
    - **Identity:** `readonly tabId`, `readonly projectId`, `readonly configDir`, `readonly workingDirectory`, `readonly sessionId: Ref<string | null>`
    - **Execution state:** `readonly isExecuting: Ref<boolean>`, `readonly error: Ref<string | null>`, `readonly executionId: Ref<string | null>`
    - **Messages:** `readonly messages: Ref<ChatMessage[]>`, `readonly previewLoaded: Ref<boolean>` — merged preview + live messages
    - **Lifecycle:** `readonly state: Ref<SessionState>`, `readonly forkMode: Ref<boolean>`
    - **Scroll:** `readonly scrollPosition: Ref<number>` — initialized to `Infinity`
    - **Message ID counter:** internal auto-incrementing, format `ctrl-{tabId.slice(0,8)}-{n}`
  - Implement `send(text)`:
    1. Append user `ChatMessage` to `messages`
    2. Set `state` to `connecting`, `isExecuting` to `true`, `error` to `null`
    3. Route: `forkMode` + `sessionId` → `invokeForkSession()` (clear forkMode); `sessionId` set → `invokeResumeSession()`; otherwise → `invokeExecutePrompt()`
    4. Store returned execution ID in `executionId`
    5. On IPC error: set `state` to `failed`, `isExecuting` to `false`, `error` to message
  - Implement `cancel()` — delegates to `invokeCancelExecution(executionId)`
  - Implement `handleCompleted(data)` and `handleError(data)` for envelope events
  - Implement `clearError()`, `pin()`, `dispose()`
  - Stub `handleEvent(event)` and `loadPreview(sessionMeta)` as no-ops (implemented in T-004b)
  - Ref: Design Section 3
- **Done when:** Class instantiates, `send()` routes correctly (3 branches), state transitions on send/cancel/complete/error work, `dispose()` resets all refs, IPC calls are made (mocked at test time)
- **Depends on:** T-002

### T-004b: Implement `SessionController` — event handling and preview loading
- **Status:** [x]
- **Files:** `src/composables/SessionController.ts`
- **Requirements:** R-004.1, R-004.2, R-004.3, R-004.4, R-004.7
- **Effort:** L
- **Details:**
  Fill in `handleEvent()` and `loadPreview()` — the message accumulation and transform logic absorbed from `useTabMessages` and `useSessionPreview`.
  - Implement `handleEvent(event)` — absorb entire `processEvent()` logic from `useTabMessages`:
    - `SessionStarted`: set `sessionId`, transition to `running`, create system ChatMessage
    - `TextOutput`: get-or-create assistant message, append/concatenate text block
    - `ThinkingOutput`: get-or-create assistant message, append/concatenate thinking block
    - `ToolUseStarted`: get-or-create assistant message, append tool-use block
    - `ToolResult`: find matching tool-use block by `tool_id`, set result
    - `Completed`: append completed block, transition to `completed`, set `isExecuting` false
    - `Failed`: append error block, transition to `failed`, set `isExecuting` false
    - `StreamError`: append stream-error block
    - `PermissionRequest`: store on controller for future permission UI
  - Implement `loadPreview(sessionMeta)` — call `invokeLoadSession`, transform via existing logic from `useSessionPreview`, set `messages`, set `previewLoaded`
  - Ref: Design Section 3, absorb logic from `src/composables/useTabMessages.ts` and `src/composables/useSessionPreview.ts`
- **Done when:** All 9 event types handled correctly, message accumulation works (text concatenation, tool result matching by `tool_id`, sessionId capture from `SessionStarted`), `loadPreview()` fetches and transforms historical messages
- **Depends on:** T-004a

### T-005: Implement `useSessionControllers` registry
- **Status:** [x]
- **Files:** `src/composables/useSessionControllers.ts`
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-002.6, R-006.1, R-006.2, R-006.3, R-006.5, R-006.7
- **Effort:** L
- **Details:**
  Module-level singleton composable managing `Map<tabId, SessionController>` and global Tauri event routing.
  - Module-level state: `controllers = reactive(new Map<string, SessionController>())`, `executionIdToTabId: Map<string, string>`, `listenersInitialized: boolean`
  - Lazy-init global event listeners on first call to `useSessionControllers()`
  - Implement CRUD: `createController(tabId, options)`, `getController(tabId)`, `getControllerBySessionId(sessionId)`, `getControllerByExecutionId(executionId)`, `disposeController(tabId)`, `disposeAll()`
  - `createController` instantiates `SessionController`, registers in map, returns it
  - `disposeController` calls `controller.dispose()`, cleans up `executionIdToTabId` entries, removes from map
  - Register three global Tauri event listeners (once):
    1. `claudius:provider:event` — extract `session_id`, route to controller via `getControllerBySessionId()`. For `SessionStarted`: fallback to finding controller in `connecting` state. Log warn and drop unroutable events.
    2. `claudius:provider:completed` — route by `execution_id` via `getControllerByExecutionId()`, call `controller.handleCompleted(data)`
    3. `claudius:provider:error` — route by `execution_id` via `getControllerByExecutionId()`, call `controller.handleError(data)`
  - Execution ID index: populated when controller's `send()` returns execution ID (controller calls a registry callback or the registry wraps `send`). Cleaned up on dispose.
  - Export from composables barrel
  - Ref: Design Section 4
- **Done when:** Registry creates/disposes controllers, event routing dispatches to correct controller by `session_id` and `execution_id`, unroutable events logged and dropped, no `activeStreamSessionId` anywhere
- **Depends on:** T-004b

### T-006: Reduce `useProviderStore` to thin IPC wrapper
- **Status:** [x]
- **Files:** `src/stores/useProviderStore.ts`
- **Requirements:** R-001.5, R-009.1, R-009.2, R-009.3, R-009.4, R-009.5
- **Effort:** M
- **Details:**
  Strip all execution state and event listeners from the store. What remains is a thin pass-through to IPC.
  - **Remove:** `isExecuting`, `error`, `events`, `currentExecutionId`, `lastSessionId`, `clearEvents()`, `resetSession()`, all event listener setup/teardown (`setupListeners`, `teardownListeners`, `unlistenEvent`, etc.), `continueSession()` (dead code — every execution now requires a controller/tab per OQ-3 resolution)
  - **Keep (modified):**
    - `executePrompt(prompt, options)` → returns `Promise<string>` (execution ID), no state mutation, throws on error
    - `resumeSession(sessionId, prompt, options)` → returns `Promise<string>`, no state mutation, remove "already running" check
    - `cancelExecution(executionId)` → accepts `executionId` param instead of reading from `currentExecutionId`, no state mutation
    - `forkSession(sessionId, prompt, options)` → returns `Promise<string>`, no state mutation
    - `loadRunningSessions()`, `runningSessions`, `activeConfigDir`, `setActiveConfigDir()` — kept as-is
  - Ref: Design Section 5
- **Done when:** Store has zero execution state refs, zero event listeners, IPC methods return execution IDs and throw on failure, `runningSessions` and `activeConfigDir` still work, TypeScript compiles
- **Depends on:** T-005

## Integration

### T-007: Create `SessionView` component
- **Status:** [x]
- **Files:** `src/components/SessionView.vue`
- **Requirements:** R-007.1, R-007.2, R-007.5, R-007.6, R-007.7, R-008.2, R-008.3
- **Effort:** M
- **Details:**
  New Vue SFC receiving `SessionController` as a prop, composing the session UI.
  - Props: `controller: SessionController`
  - Template: `ChatThread` (bound to `controller.messages`), `SessionBar` (bound to `controller.isExecuting`, `controller.error`), error banner (`controller.error` with `role="alert"`), `ChatInput` (emitting to `controller.send()`, `controller.cancel()`)
  - Wire `handleSend(text)` → `controller.send(text)`, `handleCancel()` → `controller.cancel()`, `handleDismissError()` → `controller.clearError()`
  - Scroll position: watch tab activation/deactivation via controller's `tabId` vs workspace active tab. On deactivation save scroll via `ChatThread.getScrollPosition()` → `controller.scrollPosition`. On activation restore via `ChatThread.setScrollPosition()`.
  - Move `useTodoTracker` wiring here (accept session ID + config dir from controller instead of reading from provider store)
  - Accessibility: root has `role="region"` with `aria-label`, error banner has `role="alert"`, focus `ChatInput` on tab activation
  - Ref: Design Section 6, `docs/standards/accessibility.md`
- **Done when:** Component renders ChatThread/SessionBar/ChatInput from controller, send/cancel delegate correctly, error banner shows per-controller errors, scroll position saved/restored on tab switch, accessibility attributes present
- **Depends on:** T-004b, T-005

### T-008: Expose scroll position API on `ChatThread`
- **Status:** [x]
- **Files:** `src/components/ChatThread.vue`
- **Requirements:** R-008.2, R-008.3
- **Effort:** S
- **Details:**
  - Add `defineExpose({ getScrollPosition, setScrollPosition })` to `ChatThread.vue`
  - `getScrollPosition()` returns current `scrollTop` of the scrollable container
  - `setScrollPosition(pos: number)` sets `scrollTop` on the scrollable container (use `nextTick` for reliability after render)
  - Handle `Infinity` as "scroll to bottom" for new sessions
  - Ref: Design Section 6
- **Done when:** `SessionView` can save/restore scroll position via exposed methods, `Infinity` scrolls to bottom
- **Depends on:** None

### T-009: Refactor `useTodoTracker` for per-controller usage
- **Status:** [x]
- **Files:** `src/composables/useTodoTracker.ts`, `src/composables/useTodoTracker.spec.ts`
- **Requirements:** R-007.1
- **Effort:** S
- **Details:**
  - Change `useTodoTracker` to accept `sessionId` and `configDir` as parameters (or reactive refs) instead of reading from `useProviderStore`
  - Remove any direct dependency on `providerStore.events` — currently watches `providerStore.events` via a `processedCount` cursor pattern, which is being deleted
  - **Event feeding mechanism:** Change to accept a reactive `messages: Ref<ChatMessage[]>` (from the controller) and watch that instead. Alternatively, expose a `feedEvent(event)` method that `SessionView` calls when the controller receives events. The watch approach is simpler since the controller already owns `messages`.
  - Update `useTodoTracker.spec.ts` to test with the new parameter-based API instead of mocking `useProviderStore`
  - Keep the core todo parsing logic unchanged
  - Ref: Design Section 6, Risks table (useTodoTracker coupling)
- **Done when:** `useTodoTracker` works when called from `SessionView` with controller-provided params, no import of `useProviderStore`
- **Depends on:** None

### T-010: Restructure `App.vue` — delegate to `SessionView` and controllers
- **Status:** [x]
- **Files:** `src/App.vue`, `src/App.spec.ts`
- **Requirements:** R-003.2, R-007.2, R-007.3, R-007.4, R-007.5, R-007.7
- **Effort:** L
- **Details:**
  This is the big integration — App.vue becomes a layout shell.
  - **Remove:** `useTabMessages()` import + all calls, `useSessionLifecycle()` import + all calls, `handleSend()`, `handleCancel()`, `displayMessages` computed, `isActiveTabExecuting` computed, error banner template, `watch(providerStore.isExecuting)`, `dismissError()`, direct imports of `ChatThread`/`SessionBar`/`ChatInput`, todo tracker wiring
  - **Add:**
    - `useSessionControllers()` import
    - `activeController` computed: derive from workspace active tab → `controllerRegistry.getController(tab.tabId)`
    - `useContextFlag('isExecuting', computed(() => activeController.value?.isExecuting.value ?? false))` — ref Design Section 12
    - Template: `<SessionView v-if="activeController" :controller="activeController" />` + `<WorkspaceEmptyState v-else />`
  - **Keep thin pending-session handler:** `handleSendFromEmpty(text)` — creates tabId, opens pinned tab, creates controller, calls `controller.send(text)`. Only invoked from empty-state input.
  - **Update:** `WorkspaceTabBar` usage to pass `tabId` for select/close
  - **Wire tab lifecycle:** tab close → `disposeController(tabId)`, tab open from sidebar → `createController(tabId, options)` + `controller.loadPreview()`
  - Ref: Design Sections 7, 8, 9
- **Done when:** App.vue has no `handleSend`/`handleCancel`/`displayMessages`/lifecycle watches, template uses `SessionView`, active controller derives from workspace, tab open creates controller, tab close disposes controller, pending session flow works
- **Depends on:** T-005, T-006, T-007

### T-011: Update `WorkspaceTabBar` for `tabId` and unpinned tab styling
- **Status:** [x]
- **Files:** `src/components/workspace/WorkspaceTabBar.vue`
- **Requirements:** R-006.4, R-007.3
- **Effort:** S
- **Details:**
  - Update all `sessionId` references to use `tabId` for key, select, and close operations
  - Render unpinned tabs (where `pinned === false`) with italic title (`font-style: italic`) following VS Code's preview tab pattern
  - Ensure tab close emits `tabId` so App.vue can dispatch `disposeController(tabId)`
  - **Add null guards for `tab.sessionMeta` access** — after T-002 changes `sessionMeta` to `SessionMeta | null`, all accesses like `tab.sessionMeta.last_prompt` (e.g., `getTabTitle`) will throw without null checks. Guard with optional chaining or fallback values.
  - Ref: Design Section 2
- **Done when:** Tab bar uses `tabId` for all operations, unpinned tabs render with italic title, tab close dispatches correctly
- **Depends on:** T-003

### T-012: Clean up `useBrowserStore` and sidebar consumers — remove session selection and fork state
- **Status:** [x]
- **Files:** `src/stores/useBrowserStore.ts`, `src/components/sidebar/SidebarContentPanel.vue`
- **Requirements:** R-003.6, R-002.6
- **Effort:** M
- **Details:**
  - **Remove from `useBrowserStore`:** `selectedSessionId`, `selectedSessionFilePath`, `selectedSessionMessages`, `selectedSessionMeta`, `selectedProject` computed, `forkMode`, `selectSession()`, `setForkMode()`, `clearSelection()`
  - **Keep:** All project/group management, session lists per project, group CRUD, sort preferences
  - **Update `SidebarContentPanel.vue`:**
    - Remove `useTabMessages` import and all `tabMessages.loadPreview()` calls (lines 71, 122, 127) — preview loading is now handled by controllers when opening a tab
    - Remove `store.setForkMode(true)` call (line 128) — fork mode is now per-controller (`controller.forkMode`), not global on the browser store
    - Replace session selection/preview behavior with tab-opening flow (via App.vue or a shared composable)
  - Update any other sidebar components that called `selectSession()` to instead call the new tab-opening flow
  - Ref: Design Section 10
- **Done when:** No `selectedSession*` or `forkMode` state in browser store, `SidebarContentPanel.vue` has no `useTabMessages` or `setForkMode` references, sidebar session clicks open tabs instead of selecting, TypeScript compiles
- **Depends on:** T-010

### T-013: Delete old composables and dead components — `useTabMessages`, `useSessionLifecycle`, `useSessionPreview`, `SessionPreview.vue`
- **Status:** [x]
- **Files:** `src/composables/useTabMessages.ts`, `src/composables/useTabMessages.spec.ts`, `src/composables/useSessionLifecycle.ts`, `src/composables/useSessionPreview.ts`, `src/composables/useChatMessages.ts`, `src/composables/index.ts`, `src/components/SessionPreview.vue`
- **Requirements:** R-004.5, R-004.6, R-005.3, R-002.6
- **Effort:** S
- **Details:**
  - Delete `src/composables/useTabMessages.ts`
  - Delete `src/composables/useTabMessages.spec.ts` (co-located test file)
  - Delete `src/composables/useSessionLifecycle.ts`
  - Delete `src/composables/useSessionPreview.ts`
  - Delete `src/composables/useChatMessages.ts` (confirmed present in codebase)
  - Delete `src/components/SessionPreview.vue` — imports `useSessionPreview` and reads `browserStore.selectedSessionMessages`/`selectedSessionMeta`, all of which are being deleted. Per OQ-3 resolution ("everything becomes a tab"), there is no more preview state; clicking a session opens a tab instead.
  - Remove exports from `src/composables/index.ts`
  - Grep for any remaining imports of these modules and remove them
  - Verify no `activeStreamSessionId` variable exists anywhere
  - Ref: Design Section 11
- **Done when:** All files deleted (composables + spec + component), no imports remain, no `activeStreamSessionId` in codebase, TypeScript compiles
- **Depends on:** T-010

### T-014: Update `useNewSession` for controller-based flow
- **Status:** [x]
- **Files:** `src/composables/useNewSession.ts`
- **Requirements:** R-003.3, R-006.6
- **Effort:** S
- **Details:**
  - Remove `createSession()` method that creates stub tabs (controllers handle this now via App.vue's `handleSendFromEmpty`)
  - Simplify `consumePending()` — it just clears the pending session state, tab/controller creation is the caller's responsibility
  - Ensure `pendingSession` ref shape still has `contextId`, `codebaseId`, `configDirPath`, `workingDirectory`
  - Ref: Design Section 8
- **Done when:** `useNewSession` has no tab creation logic, `consumePending` just clears state, App.vue `handleSendFromEmpty` handles the full flow
- **Depends on:** T-010

## Testing

### T-015: Test factories — add controller and event helpers
- **Status:** [x]
- **Files:** `src/test/factories.ts`
- **Requirements:** (testing infrastructure)
- **Effort:** S
- **Details:**
  - Add `makeSessionController(overrides?)` — factory creating a `SessionController` with mocked IPC; accepts partial overrides for identity fields (`tabId`, `projectId`, `configDir`, `workingDirectory`, `sessionId`)
  - Add `makeProviderEvent(type, overrides?)` — factory for `ProviderEvent` variants with sensible defaults per type (includes `session_id` on all content events)
  - Update `makeTabEntry(overrides?)` for new `TabEntry` shape with `tabId`, `pinned`, nullable `sessionId`/`sessionMeta`
  - Add `mockProviderStore()` — returns mock of reduced provider store (IPC methods return dummy execution IDs)
  - Ref: Design Test Helpers table
- **Done when:** All four factories/mocks exported and usable, TypeScript compiles
- **Depends on:** T-002, T-004a

### T-016: Unit tests for `SessionController`
- **Status:** [x]
- **Files:** `src/composables/SessionController.spec.ts`
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4, R-003.1, R-003.3, R-003.4, R-003.5, R-003.6, R-004.1, R-004.4, R-004.7, R-005.1, R-005.2, R-008.1, R-008.4
- **Effort:** L
- **Details:**
  Comprehensive unit tests for the controller class. Mock IPC layer (`invokeExecutePrompt`, `invokeResumeSession`, `invokeForkSession`, `invokeCancelExecution`, `invokeLoadSession`).
  - Construction: defaults (idle state, empty messages, scrollPosition=Infinity, no sessionId)
  - State transitions: `idle→connecting→running→completed`, `idle→connecting→running→failed`, `idle→connecting` (IPC error → `failed`)
  - `send()` routing: new session → `executePrompt`; existing sessionId → `resumeSession`; forkMode + sessionId → `forkSession` then clears forkMode
  - `send()` appends user ChatMessage before IPC call
  - `cancel()` passes `executionId` to IPC
  - `handleEvent()`: all ProviderEvent types — message accumulation, text block concatenation, tool result matching by `tool_id`, sessionId capture from `SessionStarted`
  - `loadPreview()`: calls IPC, transforms messages, sets previewLoaded
  - `dispose()`: resets all refs to initial values
  - Message ID uniqueness across multiple messages
  - Estimated: 25-35 test cases
  - Ref: Design Test Strategy, `src/composables/SessionController.ts`
- **Done when:** All test cases pass, coverage for every public method, state transitions verified, IPC calls verified with correct arguments
- **Depends on:** T-004b, T-015

### T-017: Unit tests for `useSessionControllers` registry
- **Status:** [x]
- **Files:** `src/composables/useSessionControllers.spec.ts`
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-006.1, R-006.2, R-006.3, R-006.5, R-006.7
- **Effort:** L
- **Details:**
  Test the registry CRUD and event routing. Mock Tauri event listeners.
  - `createController()` returns controller and registers in map
  - `getController()` retrieves by tabId, returns undefined for unknown
  - `getControllerBySessionId()` finds correct controller after sessionId is set
  - `getControllerByExecutionId()` finds by execution ID
  - `disposeController()` calls dispose, removes from map, cleans up execution ID index
  - `disposeAll()` disposes all controllers
  - Event routing: two controllers with different session_ids, interleaved events route to correct controller
  - `SessionStarted` routing: routes to connecting controller when no sessionId match yet
  - Completion events (`claudius:provider:completed`) route by execution_id
  - Error events (`claudius:provider:error`) route by execution_id
  - Unroutable events (no matching controller) → logged, dropped
  - Events without session_id → logged, dropped
  - Integration: two concurrent sessions, interleaved events, each controller has correct messages at end
  - Estimated: 15-25 test cases
  - Ref: Design Test Strategy, `src/composables/useSessionControllers.ts`
- **Done when:** All test cases pass, event routing verified for both session_id and execution_id paths, edge cases (unroutable, missing session_id) covered
- **Depends on:** T-005, T-015

### T-018: Unit tests for `SessionView` component
- **Status:** [x]
- **Files:** `src/components/SessionView.spec.ts`
- **Requirements:** R-007.1, R-007.5, R-007.6, R-007.7
- **Effort:** M
- **Details:**
  Component tests using Vitest + Vue Test Utils.
  - Renders `ChatThread` when `controller.messages` has items
  - Does not render `ChatThread` when messages empty
  - Renders `ChatInput` bound to controller
  - Send event calls `controller.send()` with text
  - Cancel event calls `controller.cancel()`
  - Error banner shows when `controller.error` is set, `role="alert"` attribute present
  - Dismiss error calls `controller.clearError()`
  - Accessibility: `role="region"` on root
  - Estimated: 8-12 test cases
  - Ref: Design Test Strategy
- **Done when:** All component behaviors verified, accessibility attributes confirmed, send/cancel delegation tested
- **Depends on:** T-007, T-015

### T-019: Create `useProviderStore` tests for reduced API
- **Status:** [x]
- **Files:** `src/stores/useProviderStore.spec.ts` (CREATE — file does not exist)
- **Requirements:** R-009.1, R-009.2, R-009.3, R-009.4, R-009.5
- **Effort:** M
- **Details:**
  **Note:** This is a new test file — `useProviderStore.spec.ts` does not currently exist. All tests are written from scratch.
  - Test `executePrompt`: verify returns execution ID string, no state mutation
  - Test `resumeSession`: verify returns execution ID, no "already running" guard
  - Test `cancelExecution`: verify accepts `executionId` param
  - Test `forkSession`: verify returns execution ID, no state mutation
  - Test: no event listeners registered (store has no listen calls)
  - Test `runningSessions` and `loadRunningSessions`
  - Test `activeConfigDir` / `setActiveConfigDir`
  - Estimated: 8-12 test cases
  - Ref: Design Test Strategy
- **Done when:** Tests cover the reduced store API, all tests pass
- **Depends on:** T-006, T-015

### T-020: Update `useWorkspace` tests for `tabId` API
- **Status:** [x]
- **Files:** `src/composables/useWorkspace.spec.ts`
- **Requirements:** R-006.1, R-006.4
- **Effort:** M
- **Details:**
  - Update all existing tests to use `tabId`-based API
  - Add tests for `findTabBySessionId()`: returns matching tab, returns null when not found
  - Add tests for `getUnpinnedTab()`: returns unpinned tab, returns null when all pinned
  - Add tests for `replaceUnpinnedTab()`: swaps entry in-place, disposes old correctly
  - Add tests for pinned behavior: pinned tabs not replaced by preview opens, `openTab` with `pinned: false` creates replaceable tab
  - Estimated: 10-15 test cases
  - Ref: Design Test Strategy
- **Done when:** All workspace tests use new `tabId` API, new lookup methods tested, pinned/unpinned semantics verified
- **Depends on:** T-003, T-015

## Verification

### T-021: Final verification — full build, type-check, test suite, and codebase audit
- **Status:** [x]
- **Files:** (all)
- **Requirements:** R-001.5, R-002.6, R-004.5, R-004.6, R-005.3
- **Effort:** M
- **Details:**
  - Run `cargo test -p claudius-core` — all Rust tests pass
  - Run `bun run type-check` — zero TypeScript errors
  - Run `bun run test` — all Vitest tests pass
  - Run `bun run build` — frontend builds cleanly
  - Grep for `activeStreamSessionId` — must not exist anywhere
  - Grep for `useTabMessages` — must not exist anywhere (except possibly in git history)
  - Grep for `useSessionLifecycle` — must not exist anywhere
  - Grep for `useSessionPreview` — must not exist anywhere
  - Grep for `providerStore.isExecuting` — must not exist anywhere
  - Grep for `providerStore.error` — must not exist (except maybe in test mocks for the reduced store)
  - Verify no `continueSession` calls remain in non-IPC code
  - Spot-check: open App.vue, confirm it's a layout shell with `SessionView`
- **Done when:** All builds green, all tests pass, all deleted modules fully removed, no leaked global state references, codebase audit clean
- **Depends on:** T-010, T-013, T-016, T-017, T-018, T-019, T-020

---

## Summary

**Total:** 22/22 complete | **In Progress:** 0 | **Skipped:** 0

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
- [ ] Tasks include standard enforcement steps (linting, type-checking) if project uses them
- [x] Standard project practices are represented (ADR creation, migrations, changelog updates)

### Findings Addressed (2026-03-20)

All blockers, warnings, and notes from the initial review have been resolved:

1. **BLOCKER: `SessionPreview.vue` added to T-013 deletion list** — component is dead code after OQ-3 ("everything becomes a tab"). Deleted alongside the composables it depends on.
2. **BLOCKER: `SidebarContentPanel.vue` added to T-012** — file added to T-012's Files list with explicit details for removing `useTabMessages` imports, `loadPreview()` calls, and `setForkMode()` calls. T-012 bumped from S to M effort.
3. **CONFLICT: `continueSession()` alignment fixed** — R-009.1 in requirements.md updated to remove `continueSession()` from the "retains" list. T-006 explicitly notes it as dead code per OQ-3 resolution.
4. **WARNING: T-019 changed from "Modify" to "Create"** — `useProviderStore.spec.ts` does not exist; task now correctly says CREATE with all test cases written from scratch.
5. **WARNING: Test files added to task file lists** — `useTabMessages.spec.ts` added to T-013, `App.spec.ts` added to T-010, `useTodoTracker.spec.ts` added to T-009.
6. **NOTE: T-004 split into T-004a + T-004b** — T-004a covers state model, lifecycle, and send routing (L effort). T-004b covers event handling and preview loading (L effort). All downstream dependency references updated.
7. **NOTE: `WorkspaceTabBar` null guards added to T-011** — explicit detail about guarding `tab.sessionMeta` access with optional chaining after T-002 makes it nullable.
8. **NOTE: Todo tracker event feeding mechanism detailed in T-009** — explicit guidance to watch `controller.messages` ref or expose a `feedEvent()` method. `useTodoTracker.spec.ts` included in file list.

### Remaining Minor (non-blocking, tracked for implementer awareness)

- **`App.vue` `handleNewSession()` cleanup** — calls `browserStore.clearSelection()` and `providerStore.resetSession()` which are both being removed. T-010 implementer should simplify this as part of the App.vue restructuring.
- **R-005.4 coverage** — "Multiple controllers in `running` state simultaneously" is implicitly tested by T-017's interleaved-events integration test but not explicitly referenced. Implementer should add an explicit assertion.
- **`useChatMessages.ts` confirmed present** — T-013 details updated to be definitive about deletion (no longer "if still present").
