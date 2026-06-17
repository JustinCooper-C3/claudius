# ADR-014: Session Controller Architecture

**Status:** Accepted (Amended by ADR-016, 2026-06-10)
**Date:** 2026-03-20
**Supersedes:** Portions of ADR-008 (frontend execution model), ADR-012 (frontend session lifecycle)

**Amendment note (2026-06-10):** [ADR-016: Embedded Terminal Architecture](016-embedded-terminal-architecture.md) removed the headless provider and its structured event stream. The per-session controller pattern stands, but its scope shrinks: controllers own pane/terminal lifecycle (PTY handle, focus, layout position) rather than message-stream state (`messages`, `isExecuting`, event routing). The message-stream responsibilities go dormant until structured data returns via JSONL tailing.

## Context

Claudius's frontend session management has evolved organically across seven development sessions. State that should be per-session is scattered across four modules with global scope:

| Module | Global State That Should Be Per-Session |
|--------|----------------------------------------|
| `useProviderStore` | `isExecuting`, `error`, `currentExecutionId`, `lastSessionId`, `events[]` |
| `useTabMessages` | `activeStreamSessionId` (implicit event routing) |
| `useSessionLifecycle` | Entire lifecycle state machine (one instance for the app) |
| `useBrowserStore` | `forkMode`, `selectedSession*` |

This creates ten documented problems:

1. **Global execution flag.** `isExecuting` is a single boolean. Two concurrent sessions cannot both show spinners. Session B's spinner disappears when session A completes.

2. **Global error state.** `error` is a single string. An error from session A displays on session B's tab.

3. **Implicit event routing.** Provider events without explicit `session_id` (TextOutput, ThinkingOutput, ToolUseStarted, ToolResult) route via `activeStreamSessionId` — a module-level variable set by the most recent `SessionStarted` event. If sessions start concurrently, events route to the wrong session.

4. **Global event buffer.** `events[]` is cleared on each new execution (`events.value = []`). Starting execution in tab B erases tab A's event history.

5. **Singleton lifecycle.** `useSessionLifecycle` is instantiated once in App.vue. Only one session can be in the "running" state at a time.

6. **Missing cancellation routing.** `cancelExecution()` targets `currentExecutionId`, not a session ID. If the user switches tabs, cancellation may target the wrong session.

7. **Global fork mode.** `forkMode` is a single boolean. Enabling fork, switching tabs, and sending forks the wrong session.

8. **Send routing complexity.** `handleSend()` has 5 conditional branches (pending → fork → resume → continue → bare execute), each calling different store methods. Every new session type adds another branch.

9. **No scroll position preservation.** `ChatThread` re-renders from scratch on tab switch. Scroll position is lost.

10. **Stub ID mismatch.** Tabs are keyed on `crypto.randomUUID()` stubs. CLI events carry real session UUIDs. Message routing works by accident (provider events set `lastSessionId` which tabMessages uses), not by design.

### What triggered this decision

The new session modal flow exposed the fragility directly: `handleSend()` consumed a pending session, called `executePrompt()`, but never opened a tab — leaving the CLI response with nowhere to display. The fix (create a stub tab at send time) works but adds a sixth branch to the routing logic. The architecture has reached its complexity ceiling.

### Prior art

ADR-008 (LLM Execution) and ADR-012 (Persistent Process) define the backend architecture — CLI headless mode, persistent process per session, bidirectional stream-json. These are sound. The problem is entirely on the frontend: there is no abstraction that bundles a session's state into a coherent unit.

## Decision

Introduce a **SessionController** — a per-session reactive object that owns all state for a single Claude Code session. The controller is the single source of truth for a session's execution state, messages, lifecycle, and process connection.

### SessionController interface

```
SessionController {
  // Identity
  sessionId: Ref<string>              // Real CLI session UUID (set on SessionStarted)
  tabId: string                       // Stable local key for workspace tab
  projectId: string                   // Codebase this session belongs to
  configDir: string                   // Config dir (lens) for this session
  workingDirectory: string            // Codebase path

  // Execution state (per-session, not global)
  isExecuting: Ref<boolean>
  error: Ref<string | null>
  executionId: Ref<string | null>

  // Messages
  messages: Ref<ChatMessage[]>        // Merged preview + live
  previewLoaded: Ref<boolean>

  // Lifecycle
  state: Ref<SessionState>            // idle | connecting | running | completed | failed
  processAlive: Ref<boolean>          // Persistent process health

  // Methods
  send(text: string): Promise<void>   // Send prompt (handles new vs resume internally)
  cancel(): Promise<void>             // Cancel this session's execution
  loadPreview(): Promise<void>        // Load historical messages from JSONL
  dispose(): void                     // Cleanup (kill process, remove listeners)
}
```

### Controller registry

A `useSessionControllers` composable (module-level singleton, same pattern as `useWorkspace`) maintains a `Map<tabId, SessionController>`. Controllers are created when tabs open and disposed when tabs close.

```
useSessionControllers {
  getController(tabId: string): SessionController | undefined
  createController(tabId: string, options: SessionOptions): SessionController
  disposeController(tabId: string): void
  disposeAll(): void
}
```

### Event routing

Provider events carry `session_id`. The controller registry routes events by matching `session_id` against registered controllers:

```
onProviderEvent(event) →
  controllers.values()
    .find(c => c.sessionId.value === event.session_id)
    ?.handleEvent(event)
```

No implicit `activeStreamSessionId`. No global event buffer. Events without `session_id` are logged and dropped — the persistent process protocol (ADR-012) guarantees `session_id` on all events.

### Send routing

`handleSend` collapses from 5 branches to 1:

```
const controller = getActiveController()
if (controller) {
  await controller.send(text)
}
```

The controller internally handles new-session vs resume vs fork based on its own state (has it received a `SessionStarted` event yet? is `forkMode` set on this controller?).

### Tab-controller binding

```
App.vue
├── WorkspaceTabBar
├── SessionView (receives activeController)
│   ├── ChatThread (:messages="controller.messages")
│   ├── SessionBar (:is-executing="controller.isExecuting" :error="controller.error")
│   └── ChatInput (@send="controller.send")
└── EmptyState (no controller = no ChatInput)
```

ChatInput is only visible when a controller exists. No more "input with no target" state.

### Provider store changes

`useProviderStore` becomes a thin IPC wrapper:

| Before (global state) | After (pass-through) |
|------------------------|----------------------|
| `isExecuting: boolean` | Removed — per-controller |
| `error: string` | Removed — per-controller |
| `events: ProviderEvent[]` | Removed — routed to controllers |
| `lastSessionId: string` | Removed — per-controller |
| `currentExecutionId: string` | Removed — per-controller |
| `executePrompt()` | Kept — thin IPC call |
| `resumeSession()` | Kept — thin IPC call |
| `cancelExecution()` | Kept — thin IPC call, takes executionId param |
| `runningSessions` | Kept — used by tab bar for status dots |

### New session flow

```
1. Modal confirms → stores pendingSession (context, codebase, configDir)
2. User types in ChatInput → handleSend:
   a. consumePending()
   b. controller = createController(tabId, { projectId, configDir, workingDir })
   c. workspace.openTab(contextId, tabId)
   d. controller.send(text)
3. Controller internally:
   a. Calls providerStore.executePrompt(text, options)
   b. Transitions state: idle → connecting
   c. On SessionStarted event: captures real sessionId, transitions to running
   d. On TextOutput/etc: appends to messages
   e. On Completed: transitions to idle
```

No stub SessionMeta. No 5-branch router. The controller owns the lifecycle.

### Scroll position

Each controller holds a `scrollPosition: Ref<number>`. `ChatThread` saves scroll position when deactivated, restores when reactivated. Tab switching preserves position.

### Migration strategy

This is a phased refactor, not a big bang:

**Phase 1: Controller skeleton + send routing**
- Create `SessionController` class and `useSessionControllers` registry
- Controllers wrap existing store calls (no behavior change)
- `handleSend` routes through controller
- Provider event routing via controller registry
- `isExecuting` and `error` move to controllers

**Phase 2: Message ownership**
- Messages move from `useTabMessages` to controllers
- Preview loading moves to controller
- `useTabMessages` deprecated

**Phase 3: Lifecycle and cleanup**
- `useSessionLifecycle` absorbed into controller state machine
- Tab close calls `controller.dispose()` (kills persistent process)
- `forkMode` moves to per-controller flag

**Phase 4: SessionView component**
- Extract `ChatThread` + `SessionBar` + `ChatInput` into `SessionView`
- `SessionView` receives controller prop
- App.vue becomes a shell: sidebar + tab bar + `<SessionView :controller="activeController" />`

## Consequences

### Positive

- **Multi-session execution.** Each controller owns its execution state. Two sessions can run concurrently with independent spinners, errors, and cancellation.
- **Event routing by design.** No implicit `activeStreamSessionId`. Events route to the correct controller by matching session IDs.
- **Send routing collapses.** One call: `controller.send(text)`. The controller knows its own state.
- **Scroll preservation.** Per-controller scroll position survives tab switching.
- **Clean lifecycle.** Controller `dispose()` cleans up process, messages, listeners — one call, complete cleanup.
- **Persistent process ready.** ADR-012's "one persistent process per session" maps directly to "one controller per session." The controller owns the process handle.
- **Testable.** Controllers are plain objects with reactive state. Unit-testable without component mounting.

### Negative

- **Migration effort.** Four phases touching most of the frontend. Can be done incrementally but requires discipline.
- **Indirection.** Components access state through controllers instead of stores directly. One more layer.
- **Controller lifecycle management.** Must ensure controllers are disposed on tab close. Leaked controllers = leaked processes.

### Neutral

- **Backend unchanged.** No Rust changes. The provider IPC layer stays the same. Controllers call the same Tauri commands.
- **ADR-012 enhanced, not contradicted.** Persistent process architecture maps cleanly to controllers. The backend's `SessionProcess` (one per session) is the Rust counterpart to the frontend's `SessionController`.
- **`useProviderStore` shrinks but survives.** It remains as a thin IPC wrapper + `runningSessions` registry. It no longer owns execution state.

## Alternatives Considered

### 1. Fix the global state piecemeal

Change `isExecuting` to a Map, add per-session error tracking, etc. Rejected: this spreads session state across even more modules. The fundamental problem is missing cohesion, not missing Maps.

### 2. Move everything into Pinia

Create a `useSessionStore` with per-session state maps. Rejected: Pinia adds serialization overhead and devtools complexity for state that is inherently transient (live message streams, execution flags). Module-level reactive state is the established Claudius pattern.

### 3. Per-tab Vue component state

Each tab mounts its own `SessionView` with local refs. Rejected: tab switching would destroy and recreate component trees, losing state. The controller pattern preserves state across tab switches without component lifecycle gymnastics.

### 4. Keep global state, add guards

Add `if (sessionId !== activeSessionId) return` checks everywhere. Rejected: this is the current approach and it's failing. Guards don't compose — every new feature needs its own guards.
