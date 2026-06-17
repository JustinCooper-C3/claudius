# Design: Session Controllers

## Technical Overview

This is the largest architectural refactor in the Claudius frontend. It replaces four modules of scattered global state (`useProviderStore`, `useTabMessages`, `useSessionLifecycle`, `useBrowserStore`) with a single cohesive abstraction: a **SessionController** per tab. The controller owns all state for a session — execution flags, messages, lifecycle, scroll position, fork mode — and exposes a unified `send()/cancel()/dispose()` API. A singleton registry routes provider events by explicit `session_id` to the correct controller.

This is a **clean-slate implementation** of ADR-014, merging all four ADR phases into one spec. No backwards compatibility, no migration wrappers. Modules are deleted and replaced, not wrapped.

**Scope includes a small Rust backend change** (resolved OQ-2): propagate `session_id` from CLI events through the `CliEvent -> Vec<ProviderEvent>` conversion so that `TextOutput`, `ThinkingOutput`, `ToolUseStarted`, and `ToolResult` all carry `session_id`. The CLI already emits `session_id` on every event — the conversion layer just drops it. This eliminates the need for any `activeStreamSessionId` fallback.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| None | - | Clean-slate; no prior spec dependencies |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| ADR-014: Session Controller Architecture | `docs/adr/014-session-controller-architecture.md` | Primary architectural blueprint — defines controller interface, registry, event routing, send routing |
| ADR-012: Persistent Process Architecture | `docs/adr/012-persistent-process-architecture.md` | Backend process model; `SessionProcess` is the Rust counterpart to `SessionController` |
| ADR-008: LLM Execution Architecture | `docs/adr/008-llm-execution-architecture.md` | CLI headless mode, provider wrapping, event streaming protocol |
| Coding Standards | `docs/standards.md` | Module boundaries, composable patterns, barrel exports, naming conventions |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA requirements for SessionView, focus management on tab switch |
| Vue Modal Pattern | `docs/patterns/vue-modal.vue` | Focus trap and teleport patterns (informational — SessionView is not a modal) |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Arrow key navigation (informational for future tab bar enhancement) |
| Project & Session UX | `docs/ux/project-session-ux.md` | Tab interaction model, session open/close flows, preview behavior |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL session format consumed by `loadPreview()` |
| Search Scoring | `docs/reference/search-scoring.md` | Command palette session search (unchanged but validates no regression) |
| Session Sorting | `docs/reference/session-sorting.md` | Sort options for sidebar (unchanged) |

## Technical Approach

### Section 1: Rust Backend — `session_id` on All Provider Events

**Problem:** The `From<CliEvent> for Vec<ProviderEvent>` conversion in `cli_types.rs` only propagates `session_id` for `SessionStarted`, `Completed`, and `Failed` events. `TextOutput`, `ThinkingOutput`, `ToolUseStarted`, and `ToolResult` lose the `session_id` even though the raw CLI JSON carries it on every event (`CliAssistantEvent.session_id`, `CliUserEvent.session_id`).

**Solution:** Add an optional `session_id: Option<String>` field to the four event variants that lack it, then propagate it through the conversion.

The Rust `ProviderEvent` enum changes:

```
TextOutput      { text, message_id, parent_tool_use_id }
              → { text, message_id, parent_tool_use_id, session_id }

ThinkingOutput  { thinking, message_id, parent_tool_use_id }
              → { thinking, message_id, parent_tool_use_id, session_id }

ToolUseStarted  { tool_name, tool_id, input, parent_tool_use_id }
              → { tool_name, tool_id, input, parent_tool_use_id, session_id }

ToolResult      { tool_id, content, parent_tool_use_id }
              → { tool_id, content, parent_tool_use_id, session_id }
```

All four new fields are `Option<String>` with `#[serde(default)]` for forward compatibility. The `From<CliEvent>` implementation passes `assistant.session_id` / `user.session_id` through.

The `StreamError` and `PermissionRequest` variants do NOT gain `session_id` — `StreamError` is a parse failure (no session context) and `PermissionRequest` routes by `request_id` in persistent mode.

**Frontend TypeScript mirror:** The four interfaces in `src/ipc/provider.ts` gain an optional `session_id?: string | null` field.

**Key details:**
- The `spawn_event_forwarder` in `src-tauri/src/commands/provider.rs` already captures `last_session_id` from `SessionStarted` — no changes needed there
- Existing tests in `cli_types.rs` that check deserialization roundtrips need updating for the new field
- `specta` type generation will pick up the new field automatically since `ProviderEvent` derives `Type`

### Section 2: `TabEntry` and `useWorkspace` Refactor

**Problem:** `TabEntry` only has `sessionId` (which doubles as both tab key and session identity) and `sessionMeta`. The controller needs a stable `tabId` (UUID generated at tab creation) separate from `sessionId` (which arrives later from the CLI). Additionally, preview/unpinned tab semantics need a `pinned` flag.

**New `TabEntry` type:**

```ts
interface TabEntry {
  tabId: string           // Stable local UUID, created at tab open
  sessionId: string | null  // Real CLI session UUID, set later (null for new sessions)
  sessionMeta: SessionMeta | null  // Metadata, null for brand-new sessions
  pinned: boolean         // false = preview tab (italic title, replaceable)
}
```

**`useWorkspace` changes:**

- All internal maps (`tabsByContext`, `activeTabByContext`) re-keyed on `tabId` instead of `sessionId`
- `openTab(contextId, tabId, options)` accepts a `tabId` and optional `{ sessionMeta?, pinned? }` instead of a `SessionMeta`
- `closeTab(contextId, tabId)` — parameter is `tabId`
- `focusTab(contextId, tabId)` — parameter is `tabId`
- `getActiveTab()` returns `TabEntry | null` (now includes `tabId`)
- New: `findTabBySessionId(contextId, sessionId)` — lookup helper for event routing
- New: `getUnpinnedTab(contextId)` — returns the single unpinned preview tab if it exists
- New: `replaceUnpinnedTab(contextId, tabId, options)` — replaces existing unpinned tab, used by sidebar session click
- `reorderTabs`, `reopenLastClosed`, `isSessionOpenInContext` — updated to use `tabId` internally

**Preview tab replacement (OQ-4):**

When a session is clicked in the sidebar:
1. Check `getUnpinnedTab(contextId)` — if one exists, call `replaceUnpinnedTab()` which disposes the old controller, replaces the tab entry in-place, and creates a new controller
2. If no unpinned tab exists, open a new unpinned tab
3. Double-clicking or sending a message to an unpinned tab pins it (sets `pinned: true`)

The `WorkspaceTabBar` renders unpinned tabs with italic titles (CSS `font-style: italic`) following VS Code's preview tab pattern.

### Section 3: `SessionController` Class

The core abstraction. A plain TypeScript class with reactive Vue refs as properties. NOT a composable — it's a class instantiated by the registry.

```ts
class SessionController {
  // Identity (readonly after construction)
  readonly tabId: string
  readonly projectId: string
  readonly configDir: string
  readonly workingDirectory: string

  // Session identity (set on SessionStarted event)
  readonly sessionId: Ref<string | null>

  // Execution state
  readonly isExecuting: Ref<boolean>
  readonly error: Ref<string | null>
  readonly executionId: Ref<string | null>

  // Messages
  readonly messages: Ref<ChatMessage[]>       // Merged preview + live
  readonly previewLoaded: Ref<boolean>

  // Lifecycle
  readonly state: Ref<SessionState>           // idle | connecting | running | completed | failed
  readonly forkMode: Ref<boolean>

  // Scroll
  readonly scrollPosition: Ref<number>        // Infinity = scroll to bottom

  // Methods
  send(text: string): Promise<void>
  cancel(): Promise<void>
  loadPreview(sessionMeta: SessionMeta): Promise<void>
  handleEvent(event: ProviderEvent): void
  handleCompleted(data: ProviderCompletedPayload): void
  handleError(data: ProviderErrorPayload): void
  clearError(): void
  pin(): void
  dispose(): void
}
```

**Constructor:** `new SessionController(tabId, options)` where options is `{ projectId, configDir, workingDirectory, sessionId?, sessionMeta? }`.

**`send(text)` routing:**
1. Append a user `ChatMessage` to `messages`
2. Set `state` to `connecting`, `isExecuting` to `true`, `error` to `null`
3. Determine which IPC call to make:
   - If `forkMode.value` is true AND `sessionId.value` is set: call `invokeForkSession()`, clear `forkMode`
   - If `sessionId.value` is set: call `invokeResumeSession()`
   - Otherwise: call `invokeExecutePrompt()`
4. Store the returned execution ID in `executionId`
5. On IPC error: set `state` to `failed`, `isExecuting` to `false`, `error` to the message

**`handleEvent(event)` processing:**

This absorbs the entire `processEvent()` logic from `useTabMessages`, operating on the controller's own `messages` ref:
- `SessionStarted`: set `sessionId`, transition `state` to `running`, create a system ChatMessage with SessionBlock
- `TextOutput`: get-or-create assistant message, append/concatenate text block
- `ThinkingOutput`: get-or-create assistant message, append/concatenate thinking block
- `ToolUseStarted`: get-or-create assistant message, append tool-use block
- `ToolResult`: find matching tool-use block by `tool_id`, set its result
- `Completed`: append completed block, transition `state` to `completed`, set `isExecuting` to `false`
- `Failed`: append error block, transition `state` to `failed`, set `isExecuting` to `false`
- `StreamError`: append stream-error block to current message
- `PermissionRequest`: forward (store on controller for future permission UI)

**`handleCompleted(data)` and `handleError(data)`:**

Handle the `claudius:provider:completed` and `claudius:provider:error` Tauri events (the "envelope" events separate from the stream). These match by `execution_id` and serve as the definitive execution-end signal:
- `handleCompleted`: if `isExecuting` is still true, set it to `false`, set `state` to `completed`
- `handleError`: set `isExecuting` to `false`, set `error`, set `state` to `failed`

**`loadPreview(sessionMeta)`:**

Fetches historical messages via `invokeLoadSession(sessionId, filePath)`, transforms via `transformSessionMessages()` (same logic currently in `useTabMessages`), and sets `messages` to the result. Sets `previewLoaded` to `true`.

**`dispose()`:**

Resets all refs. In the future (ADR-012), this will also kill the persistent process via `invokeShutdownSession()`.

**Message ID generation:**

The controller maintains its own auto-incrementing counter (like `useTabMessages`'s `nextId`), scoped to the controller instance. Format: `ctrl-{tabId.slice(0,8)}-{n}`.

### Section 4: `useSessionControllers` Registry

Module-level singleton composable (same pattern as `useWorkspace`). Manages a `Map<tabId, SessionController>` and owns all global Tauri event listeners.

```ts
// Module-level state
const controllers = reactive(new Map<string, SessionController>())
let listenersInitialized = false

function useSessionControllers() {
  // Lazy-init global event listeners on first call
  if (!listenersInitialized) {
    initListeners()
    listenersInitialized = true
  }

  function createController(tabId: string, options: ControllerOptions): SessionController
  function getController(tabId: string): SessionController | undefined
  function getControllerBySessionId(sessionId: string): SessionController | undefined
  function getControllerByExecutionId(executionId: string): SessionController | undefined
  function disposeController(tabId: string): void
  function disposeAll(): void

  return { controllers, createController, getController, getControllerBySessionId, getControllerByExecutionId, disposeController, disposeAll }
}
```

**Event routing (single global listener set):**

The registry registers three global Tauri event listeners once:

1. **`claudius:provider:event`** — receives `ProviderEvent`:
   - Extract `session_id` from the event (now present on all event types per Section 1)
   - For `SessionStarted`: also update the tab's `sessionId` in `useWorkspace` via `findTabBySessionId` helper
   - Find controller: `getControllerBySessionId(session_id)`, OR for `SessionStarted` specifically, find by `executionId` correlation (since `sessionId` hasn't been set on the controller yet at that point — see below)
   - If found: call `controller.handleEvent(event)`
   - If not found: log `warn` and drop

   **SessionStarted correlation problem:** When `executePrompt()` is called, the controller sets its `executionId` but doesn't yet know the `sessionId`. The first `SessionStarted` event carries the `session_id` but the controller has no `sessionId` to match on yet. Solution: for `SessionStarted` events, the registry also checks `getControllerByExecutionId()` — the `spawn_event_forwarder` always emits `SessionStarted` first, and the execution_id is correlated because the controller received it from the IPC return value. But wait — the Tauri `claudius:provider:event` doesn't carry `execution_id`. So the actual routing for `SessionStarted` is: find controller where `state === 'connecting'` AND `executionId` matches. Since the `ProviderCompleted` payload carries `execution_id`, the initial `SessionStarted` needs a different approach.

   **Revised `SessionStarted` routing:** The controller, upon calling `invokeExecutePrompt()` (or `invokeResumeSession()`, etc.), is in state `connecting` with a known `executionId`. We add an **internal reverse lookup**: `Map<executionId, tabId>` maintained by `createController` when `send()` is called. When `SessionStarted` arrives, if no controller has a matching `sessionId`, fall back to finding the controller that is in `connecting` state with a matching execution. The `ProviderCompleted`/`ProviderError` events already carry `execution_id`, providing reliable routing.

   **Actually, simplification:** Since the `spawn_event_forwarder` in Rust already knows the `execution_id`, we can tag every emitted Tauri event with it. BUT that requires a Rust change to wrap the payload. Simpler approach: maintain a `Map<executionId, tabId>` in the registry. When `controller.send()` gets back the execution_id from IPC, it registers `executionIdToTabId.set(executionId, tabId)`. For `SessionStarted`, the registry checks `controllers` by iterating to find one in `connecting` state — and since concurrent new sessions are rare and `SessionStarted` arrives quickly, this is reliable. Once `sessionId` is set on the controller, subsequent events route by `session_id` directly.

   **Final routing algorithm:**
   ```
   onProviderEvent(event):
     sessionId = extractSessionId(event)
     if sessionId:
       controller = getControllerBySessionId(sessionId)
       if controller:
         controller.handleEvent(event)
         return
     // Fallback for SessionStarted before sessionId is set
     if event.type === 'SessionStarted':
       // Find connecting controller — most recently created one
       controller = findConnectingController()
       if controller:
         controller.handleEvent(event)  // This sets controller.sessionId
         return
     log.warn('unroutable event', { type: event.type, sessionId })
   ```

2. **`claudius:provider:completed`** — receives `ProviderCompletedPayload`:
   - Find controller by `getControllerByExecutionId(data.execution_id)`
   - If found: call `controller.handleCompleted(data)`

3. **`claudius:provider:error`** — receives `ProviderErrorPayload`:
   - Find controller by `getControllerByExecutionId(data.execution_id)`
   - If found: call `controller.handleError(data)`

**Execution ID index:**

The registry maintains a secondary index `executionIdToTabId: Map<string, string>` for routing completion/error events. This map is populated when `controller.send()` returns an execution ID, and cleaned up on `disposeController()`.

### Section 5: `useProviderStore` Reduction

The store becomes a thin IPC pass-through. All event listeners and execution state are removed.

**Removed:**
- `events: Ref<ProviderEvent[]>` — per-controller now
- `isExecuting: Ref<boolean>` — per-controller now
- `currentExecutionId: Ref<string | null>` — per-controller now
- `lastSessionId: Ref<string | null>` — per-controller now
- `error: Ref<string | null>` — per-controller now
- `clearEvents()` — deleted
- `resetSession()` — deleted
- All event listener setup/teardown (`setupListeners`, `teardownListeners`, `unlistenEvent`, etc.) — moved to controller registry
- The `watch` on `providerStore.events.length` in `useTabMessages` — deleted with the file

**Kept (modified):**
- `executePrompt(prompt, options)` — returns `Promise<string>` (execution ID). No state mutation. Throws on error.
- `resumeSession(sessionId, prompt, options)` — returns `Promise<string>`. No state mutation. Removes the "already running" check (that's the controller's job now).
- `continueSession(prompt, options)` — REMOVED. The `continueSession` flow is deleted per requirements (every execution requires a controller/tab).
- `cancelExecution(executionId)` — accepts `executionId` parameter (previously read from `currentExecutionId`). No state mutation.
- `forkSession(sessionId, prompt, options)` — returns `Promise<string>`. No state mutation.
- `loadRunningSessions()` — kept as-is
- `runningSessions` — kept as-is
- `activeConfigDir` / `setActiveConfigDir()` — kept as-is

**`mergeConfigDir` helper** — kept but simplified. Controllers pass `config_dir` explicitly in options; the helper merges `activeConfigDir` as fallback.

### Section 6: `SessionView` Component

New Vue SFC that receives a `SessionController` as a prop and composes the session UI.

```vue
<script setup lang="ts">
import type { SessionController } from '@/composables/useSessionControllers'

const props = defineProps<{
  controller: SessionController
}>()

// Delegate events
function handleSend(text: string) {
  props.controller.send(text)
}

function handleCancel() {
  props.controller.cancel()
}

function handleDismissError() {
  props.controller.clearError()
}
</script>

<template>
  <div class="session-view">
    <div class="session-view__content">
      <ChatThread
        v-if="controller.messages.value.length > 0"
        :messages="controller.messages.value"
      />
    </div>

    <SessionBar
      :messages="controller.messages.value"
      :is-executing="controller.isExecuting.value"
      :error="controller.error.value"
      :todo-items="..."
      :todo-done-count="..."
      ...
    />

    <!-- Error banner -->
    <div v-if="controller.error.value" class="session-view__error-banner" @click="handleDismissError">
      <span>{{ controller.error.value }}</span>
      <button type="button">&times;</button>
    </div>

    <ChatInput
      :is-executing="controller.isExecuting.value"
      @send="handleSend"
      @cancel="handleCancel"
    />
  </div>
</template>
```

**Todo tracker integration:** The `useTodoTracker` composable is currently called once in App.vue. In the new design, `SessionView` instantiates its own todo tracker per controller. The todo tracker needs the session ID and config dir, which come from the controller. The existing `useTodoTracker` will need a minor refactor to accept parameters instead of reading from the provider store — but this is scoped as "move wiring, not new features" per requirements.

**Scroll position:** `SessionView` watches for tab activation/deactivation via the controller's `tabId` matching the workspace's active tab. On deactivation, it reads `ChatThread`'s scroll position (via `ref` or exposed method) and saves to `controller.scrollPosition`. On activation, it restores the scroll position. `ChatThread` gains an `expose({ getScrollPosition, setScrollPosition })` for this purpose.

**Accessibility:**
- `SessionView` root has `role="region"` with `aria-label="Session: [title]"`
- Error banner has `role="alert"` for screen reader announcements
- Focus returns to ChatInput when a controller is activated (tab switch)

### Section 7: `App.vue` Simplification

App.vue becomes a thin layout shell. The massive `handleSend()` function, lifecycle watches, and error banner are all gone.

**Removed from App.vue:**
- `useTabMessages()` import and all `tabMessages.*` calls
- `useSessionLifecycle()` import and all lifecycle state
- `handleSend()` — replaced by `controller.send()` inside `SessionView`
- `handleCancel()` — replaced by `controller.cancel()` inside `SessionView`
- `handleNewSession()` — simplified: just opens the modal (no `resetSession()` calls)
- `displayMessages` computed — replaced by `controller.messages` in `SessionView`
- `isActiveTabExecuting` computed — replaced by `controller.isExecuting` in `SessionView`
- Error banner template — moved into `SessionView`
- `watch(providerStore.isExecuting, ...)` — deleted
- `dismissError()` — deleted
- `ChatThread`, `SessionBar`, `ChatInput` imports — moved to `SessionView`
- Todo tracker wiring — moved to `SessionView`

**Kept/modified in App.vue:**
- Sidebar, Header, LoadingScreen, CommandPalette, NewSessionModal, ShortcutCheatSheet — unchanged
- `WorkspaceTabBar` — updated to use `tabId` for active/select/close
- Active context computation — unchanged
- Tab commands (`tab.close`, `tab.next`, etc.) — updated to use `tabId`
- `ConfigDirPicker` — stays in App.vue or moves to SessionView (it's per-session context now, so moving to SessionView makes more sense)

**New App.vue template structure:**
```html
<div class="app" v-show="!isLoading">
  <!-- Overlays -->
  <CommandPalette ... />
  <ShortcutCheatSheet ... />
  <NewSessionModal />

  <div class="app__layout">
    <TheSidebar ... />

    <main class="app__workspace">
      <TheHeader ... />
      <WorkspaceTabBar v-if="currentTabs.length > 0" ... />

      <SessionView v-if="activeController" :controller="activeController" />
      <WorkspaceEmptyState v-else />
    </main>
  </div>
</div>
```

**`activeController` computed:** Derives from workspace's active tab:
```ts
const activeController = computed(() => {
  const tab = workspace.getActiveTab(activeContextId.value)
  if (!tab) return null
  return controllerRegistry.getController(tab.tabId) ?? null
})
```

### Section 8: New Session Flow (Revised)

The pending session flow in `useNewSession` is mostly unchanged, but consumption moves to the registry/controller level.

**Flow:**
1. Modal confirms → `pendingSession` is set (contextId, codebaseId, configDirPath, workingDirectory)
2. User types in `ChatInput` → `SessionView` calls `controller.send(text)`:
   - BUT wait — if there's a pending session and no active tab, there's no controller yet. This is the one place App.vue still has routing logic.

**Revised:** App.vue keeps a thin handler for the pending session case only:
```ts
function handleSendFromEmpty(text: string) {
  const pending = newSession.pendingSession.value
  if (!pending) return
  newSession.consumePending()

  const tabId = crypto.randomUUID()
  workspace.openTab(pending.contextId, tabId, { pinned: true })
  const controller = controllerRegistry.createController(tabId, {
    projectId: pending.codebaseId,
    configDir: pending.configDirPath,
    workingDirectory: pending.workingDirectory,
  })
  controller.send(text)
}
```

This handler is only called when there's no active controller (the `WorkspaceEmptyState` shows a ChatInput that emits to this). Alternatively, the ChatInput in the empty state could be a separate lightweight component. Decision: keep a single `ChatInput` in App.vue that only renders when there's a pending session and no active tab — the moment a controller is created, `SessionView` takes over.

Actually, simpler: **`ChatInput` only exists inside `SessionView`**. The empty state shows a prompt-like input that triggers `handleSendFromEmpty`. This is cleaner — no ChatInput when there's no target.

### Section 9: Sidebar Session Click → Tab Opening

Currently, clicking a session in the sidebar calls `useBrowserStore.selectSession()` which loads preview state into global refs. With controllers, clicking opens a tab.

**Flow:**
1. Sidebar session click → `openSessionAsTab(contextId, sessionMeta)`
2. Check for existing tab with this session: `workspace.findTabBySessionId(contextId, sessionMeta.id)`
   - If found: focus it → `workspace.focusTab(contextId, existingTab.tabId)`
   - If not found: check for unpinned tab → `workspace.getUnpinnedTab(contextId)`
     - If unpinned exists: replace it → dispose old controller, replace tab, create new controller, load preview
     - If no unpinned: create new unpinned tab → create controller, load preview

This replaces `useBrowserStore.selectSession()`, `selectedSessionId`, `selectedSessionMeta`, `selectedSessionMessages`, `selectedSessionFilePath`.

### Section 10: `useBrowserStore` Cleanup

**Removed:**
- `selectedSessionId` — tabs are the selection mechanism now
- `selectedSessionFilePath` — per-controller
- `selectedSessionMessages` — per-controller
- `selectedSessionMeta` — per-controller
- `selectedProject` computed (derived from `selectedSessionMeta`) — replaced by looking up from active controller
- `forkMode` — per-controller
- `selectSession()` — replaced by tab opening
- `setForkMode()` — per-controller
- `clearSelection()` — not needed

**Kept:**
- All project/group management (projects, sortedGroups, loadProjects, toggleProject, etc.)
- Session lists per project (`sessions` Map, `loadSessions`, `refreshExpandedSessions`)
- Group CRUD operations
- Sort preferences

### Section 11: Deleted Modules

| Module | Replacement |
|--------|-------------|
| `src/composables/useTabMessages.ts` | `SessionController.handleEvent()` + `SessionController.messages` |
| `src/composables/useSessionLifecycle.ts` | `SessionController.state` + `SessionController.send()` |
| `src/composables/useSessionPreview.ts` | `SessionController.loadPreview()` (transform logic absorbed) |
| `src/composables/useChatMessages.ts` | Was already unused (replaced by useTabMessages in session 7); delete if still present |

### Section 12: `useContextFlag` Updates

The `isExecuting` context flag in App.vue currently reads from `providerStore.isExecuting`. It needs to read from the active controller instead:
```ts
useContextFlag('isExecuting', computed(() => activeController.value?.isExecuting.value ?? false))
```

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| **Rust backend** | | |
| `crates/claudius-core/src/core/provider/types.rs` | Modify | Add `session_id: Option<String>` with `#[serde(default)]` to `TextOutput`, `ThinkingOutput`, `ToolUseStarted`, `ToolResult` variants |
| `crates/claudius-core/src/features/provider/cli_types.rs` | Modify | Propagate `session_id` from `CliAssistantEvent`/`CliUserEvent` through the `From<CliEvent>` conversion for all content-block events |
| **Frontend types** | | |
| `src/types/workspace.ts` | Modify | Add `tabId: string`, `pinned: boolean`; change `sessionId` to `string \| null`, `sessionMeta` to `SessionMeta \| null` |
| `src/types/session.ts` | Create | Export `SessionState` type, `ControllerOptions` interface, `SessionControllerInterface` type |
| `src/ipc/provider.ts` | Modify | Add `session_id?: string \| null` to `TextOutputEvent`, `ThinkingOutputEvent`, `ToolUseStartedEvent`, `ToolResultEvent` |
| **Core new modules** | | |
| `src/composables/useSessionControllers.ts` | Create | Registry composable: `Map<tabId, SessionController>`, global event listeners, routing, `createController()`, `getController()`, `disposeController()`, `disposeAll()` |
| `src/composables/SessionController.ts` | Create | `SessionController` class: identity, execution state, messages, lifecycle, scroll, send/cancel/loadPreview/handleEvent/dispose |
| `src/components/SessionView.vue` | Create | Session rendering component: receives controller prop, composes ChatThread + SessionBar + ChatInput + error banner + todo tracker |
| **Refactored modules** | | |
| `src/stores/useProviderStore.ts` | Modify | Remove all execution state, event listeners, event buffer; keep IPC pass-through actions, `runningSessions`, `activeConfigDir` |
| `src/composables/useWorkspace.ts` | Modify | Re-key on `tabId`, add `pinned` support, `findTabBySessionId()`, `getUnpinnedTab()`, `replaceUnpinnedTab()`, update `openTab`/`closeTab`/`focusTab` signatures |
| `src/App.vue` | Modify | Remove handleSend/handleCancel/displayMessages/isActiveTabExecuting/error banner/lifecycle watch/tabMessages/sessionLifecycle; add activeController computed, delegate to SessionView, keep thin pending-session handler |
| `src/stores/useBrowserStore.ts` | Modify | Remove `selectedSession*`, `forkMode`, `selectSession()`, `setForkMode()`, `clearSelection()` |
| `src/composables/useNewSession.ts` | Modify | Remove `createSession()` method that creates stub tabs (controllers handle this now); simplify `consumePending()` |
| `src/composables/index.ts` | Modify | Remove exports for deleted modules; add exports for new modules |
| `src/components/ChatThread.vue` | Modify | Expose `getScrollPosition()` and `setScrollPosition(pos)` methods for scroll preservation |
| `src/components/workspace/WorkspaceTabBar.vue` | Modify | Use `tabId` for key/select/close instead of `sessionId`; render italic title for unpinned tabs |
| `src/components/workspace/WorkspaceEmptyState.vue` | Modify | Add simplified input for pending session sends (or keep as-is with App.vue handling) |
| `src/composables/useTodoTracker.ts` | Modify | Accept session ID and config dir as parameters instead of reading from provider store; minor refactor for per-controller usage |
| **Deleted modules** | | |
| `src/composables/useTabMessages.ts` | Delete | Replaced by SessionController message handling |
| `src/composables/useSessionLifecycle.ts` | Delete | Replaced by SessionController state machine |
| `src/composables/useSessionPreview.ts` | Delete | Replaced by SessionController.loadPreview() |
| **Test files** | | |
| `src/composables/SessionController.spec.ts` | Create | Unit tests for controller class |
| `src/composables/useSessionControllers.spec.ts` | Create | Unit tests for registry and event routing |
| `src/components/SessionView.spec.ts` | Create | Component tests for SessionView |
| `src/stores/useProviderStore.spec.ts` | Modify | Update for reduced API surface |
| `src/composables/useWorkspace.spec.ts` | Modify | Update for new tabId-based API and pinned/unpinned behavior |
| `src/test/factories.ts` | Modify | Add `makeSessionController()`, `makeProviderEvent()`, `makeTabEntry()` (updated) factories |

## Data Model Changes

### Rust: `ProviderEvent` enum (IPC boundary)

Four variants gain `session_id: Option<String>`:
- `TextOutput`
- `ThinkingOutput`
- `ToolUseStarted`
- `ToolResult`

All with `#[serde(default)]` for backwards compatibility — existing serialized events without the field will deserialize to `None`.

### Frontend: `TabEntry` type

```ts
// Before
interface TabEntry {
  sessionId: string
  sessionMeta: SessionMeta
}

// After
interface TabEntry {
  tabId: string
  sessionId: string | null
  sessionMeta: SessionMeta | null
  pinned: boolean
}
```

### Frontend: `SessionState` type (moved)

```ts
// Before: defined in useSessionLifecycle.ts
type SessionState = 'idle' | 'connecting' | 'running' | 'completed' | 'failed'

// After: defined in src/types/session.ts, exported from barrel
type SessionState = 'idle' | 'connecting' | 'running' | 'completed' | 'failed'
```

## API Changes

### Rust Tauri Commands

No new commands. No changed command signatures. The only change is the shape of `ProviderEvent` payloads emitted via `claudius:provider:event` — four variants gain an optional `session_id` field.

### Frontend IPC

No new IPC wrappers. The `PromptOptions` type gains no new fields. The existing IPC functions (`invokeExecutePrompt`, `invokeResumeSession`, etc.) are called by controllers instead of the store.

`continueSession` IPC wrapper is retained in the file but no longer called by any module (the "continue last session" flow is removed per requirements).

## Test Strategy

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `src/composables/SessionController.ts` | `src/composables/SessionController.spec.ts` | Construction with defaults; state transitions (idle→connecting→running→completed, idle→connecting→failed); `send()` routing (new session calls executePrompt, existing calls resumeSession, fork mode calls forkSession then clears flag); `cancel()` delegates to IPC with executionId; `handleEvent()` for all ProviderEvent types (message accumulation, text block concatenation, tool result matching, session ID capture); `loadPreview()` calls IPC and transforms messages; `dispose()` resets all refs; message ID uniqueness; scroll position default (Infinity) |
| `src/composables/useSessionControllers.ts` | `src/composables/useSessionControllers.spec.ts` | `createController()` returns controller and registers in map; `getController()` retrieves by tabId; `getControllerBySessionId()` finds correct controller; `getControllerByExecutionId()` finds by execution ID; `disposeController()` calls dispose and removes from map; `disposeAll()` disposes all; event routing: two controllers, events with different session_ids route correctly; completion events route by execution_id; `SessionStarted` routes to connecting controller; unroutable events logged and dropped; events without session_id logged and dropped |
| `src/components/SessionView.vue` | `src/components/SessionView.spec.ts` | Renders ChatThread when messages exist; renders ChatInput bound to controller; send event calls controller.send(); cancel event calls controller.cancel(); error banner shows controller.error; no ChatThread when messages empty |
| `src/stores/useProviderStore.ts` | `src/stores/useProviderStore.spec.ts` | `executePrompt()` returns execution ID string; `resumeSession()` returns execution ID; `cancelExecution(id)` calls IPC; no event listeners registered; no `isExecuting`/`error`/`events` state exists; `runningSessions` still works; `loadRunningSessions()` populates map |
| `src/composables/useWorkspace.ts` | `src/composables/useWorkspace.spec.ts` | `openTab()` with tabId creates entry; duplicate tabId focuses existing; `closeTab()` by tabId removes and activates neighbor; `findTabBySessionId()` returns matching tab; `getUnpinnedTab()` returns unpinned tab or null; `replaceUnpinnedTab()` swaps in-place; pinned tabs not replaced by preview opens; reorder and reopen work with tabId |
| `crates/claudius-core/src/core/provider/types.rs` | (existing test module) | Serialization roundtrip for TextOutput/ThinkingOutput/ToolUseStarted/ToolResult with session_id; backwards compat: deserialize without session_id field → None |
| `crates/claudius-core/src/features/provider/cli_types.rs` | (existing test module) | Conversion test: CliAssistantEvent with session_id propagates to TextOutput.session_id; CliUserEvent with session_id propagates to ToolResult.session_id |

### Integration Tests

| Scenario | Test File | What to Test |
|----------|-----------|-------------|
| Two concurrent sessions | `src/composables/useSessionControllers.spec.ts` | Create two controllers; simulate interleaved events with different session_ids; verify each controller has correct messages; verify completion updates correct controller |
| Tab lifecycle | `src/composables/useSessionControllers.spec.ts` | Open tab → create controller → load preview → send → receive events → close tab → verify dispose called and controller removed |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `makeSessionController()` | `src/test/factories.ts` | Factory for `SessionController` with mocked IPC; accepts partial overrides for identity fields |
| `makeProviderEvent(type, overrides)` | `src/test/factories.ts` | Factory for `ProviderEvent` with sensible defaults per type |
| `makeTabEntry(overrides)` | `src/test/factories.ts` | Updated factory for new `TabEntry` shape with `tabId`, `pinned` |
| `mockProviderStore()` | `src/test/factories.ts` | Returns a mock of the reduced provider store (IPC methods return dummy execution IDs) |

### What NOT to Test

- `SessionView.vue` CSS layout and styling — visual only
- `ChatThread.vue` scroll behavior internals — tested via existing tests
- `WorkspaceTabBar.vue` italic rendering — visual only
- Tauri event listening setup (mocked at the IPC layer)
- `useNewSession` modal flow — unchanged, existing tests sufficient

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Controller as class vs composable | Plain TS class with reactive refs | Vue composable function; Pinia store per session | Class is simpler to instantiate, test, and dispose. Composables can't be "disposed" explicitly. Pinia adds serialization overhead for transient state. |
| 2 | Event routing for `SessionStarted` | Find controller in `connecting` state when no `sessionId` match | Wrap Tauri events with execution_id (Rust change); maintain pending-session correlation map | Connecting-state fallback is simplest. Concurrent new sessions are rare; if two are connecting simultaneously, the most-recently-created takes priority. Rust wrapper adds complexity for a rare case. |
| 3 | `session_id` on all events | Add to Rust `ProviderEvent` variants + propagate from CLI | Frontend fallback using `activeStreamSessionId` | Rust fix is ~20 lines changed. Eliminates an entire class of routing bugs permanently. The CLI already provides session_id on every raw event. |
| 4 | Tab identity | `tabId` (UUID) separate from `sessionId` | Use `sessionId` as tab key (current approach) | New sessions don't have a `sessionId` at creation time. Using `tabId` decouples tab lifecycle from CLI session lifecycle. |
| 5 | Preview tab replacement | Unpinned tab with `pinned: boolean` flag | Dedicated preview panel in sidebar; separate preview tab type | VS Code's pattern is well-understood. Single flag on TabEntry is simpler than a parallel data structure. |
| 6 | `continueSession` removal | Deleted — every execution requires a tab/controller | Keep as fallback for edge cases | The "no tab, continue last session" flow was a stopgap. With controllers, every execution has an owner. No orphaned executions. |
| 7 | Todo tracker scope | Move wiring to SessionView, accept params | Rewrite todo tracker; leave in App.vue | Minimal change. Todo tracker just needs session ID and config dir passed explicitly instead of reading from global store. |
| 8 | Controller registry event listeners | Single global listener set in registry | Per-controller listeners via `onProviderEvent` | One set of listeners for all controllers. Per-controller would mean N listeners doing the same session_id check — wasteful and requires coordination. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Concurrent `SessionStarted` routing ambiguity | Two new sessions started simultaneously could route `SessionStarted` to the wrong controller | Low | The `connecting` state + most-recently-created heuristic works for typical usage. If needed, add Rust-side `execution_id` tagging to `SessionStarted` in a follow-up. |
| Regression in sidebar session list behavior | Removing `selectedSession*` from `useBrowserStore` breaks sidebar highlighting or preview | Medium | Sidebar highlighting switches to checking `workspace.findTabBySessionId()` — highlight sessions that have open tabs. Preview is replaced by tab opening. |
| Scroll position off-by-one on tab switch | `column-reverse` CSS makes scroll math non-trivial | Medium | Use `scrollTop` save/restore with `nextTick` delay. Test manually across multiple tab switches. |
| `useTodoTracker` coupling to provider store | Todo tracker watches `providerStore.events` directly | High | Refactor todo tracker to accept events via explicit method call from the controller, rather than watching a global store. |
| Large diff size causes merge conflicts | This touches ~20 files with significant changes | Medium | Implement in sequential tasks with clear boundaries. Each task is independently testable. Run full test suite after each task. |

## Review

_Not yet reviewed. Run `/spec-review session-controllers` to analyze this document against the codebase._
