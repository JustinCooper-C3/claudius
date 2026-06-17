# Session Lifecycle Fix — Design

> Technical design for fixing the browse → preview → resume flow and wiring missing session lifecycle features.

**Date:** 2026-03-10
**Status:** Draft
**Requirements:** `requirements.md` (same directory)
**Dependency:** Execute AFTER `20260310-sidebar-cleanup` — that spec restructures the sidebar event architecture from emit relay to provide/inject. This spec's sidebar wiring (Tasks 6, 8, 9) must use the post-cleanup architecture.

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Project & Session UX | `docs/ux/project-session-ux.md` | Journey 3, OQ-UX-4 (preview+input coexistence) |
| Coding Standards | `docs/standards.md` | Vue/TS conventions |
| Loading Activity Pattern | `docs/patterns/loading-activity.md` | Startup registration |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA, focus management |

---

## Design Decisions

### DD-1: App.vue Layout Restructure

**Problem:** `App.vue` uses a `v-if/v-else` that renders either `SessionPreview` OR `ChatInput` — never both. This makes it impossible to type during preview.

**Solution:** Remove the exclusive branch. Both preview and active-chat modes share the same ChatInput at the bottom. The layout becomes:

```
app__main
  ├── TheHeader
  ├── [Content Area]  ← preview OR active chat (v-if/v-else)
  │   ├── SessionPreview (when selectedSessionId)
  │   └── ChatThread/ChatEmptyState (when no selection)
  ├── SessionBar       ← always visible
  ├── ErrorBanner      ← always visible (when error)
  └── ChatInput        ← always visible
```

The `v-if/v-else` moves ONLY around the content area (SessionPreview vs ChatThread). SessionBar, error banner, and ChatInput render unconditionally outside the branch.

### DD-2: handleSend Preview-Aware Routing

**Problem:** `handleSend` calls `clearSelection()` first, then starts a new session. It never routes to `resumeSession`.

**Solution:** Instead of transforming and injecting preview messages into useChatMessages, leverage Claude Code's native `--resume` flag which loads conversation history internally. The frontend just merges the display arrays.

When `browserStore.selectedSessionId` is set:
1. Capture `sessionId` before any state changes
2. Don't clear preview immediately
3. Add user message to `activeMessages` via `addUserMessage(text)`
4. Call `providerStore.resumeSession(sessionId, text)` — backend handles `claude --resume <id>`
5. App.vue computes merged display: `[...previewMessages, ...activeMessages]`
6. Clear preview state once streaming starts

```
handleSend(text):
  if browserStore.selectedSessionId:
    sessionId = browserStore.selectedSessionId
    if browserStore.forkMode:
      browserStore.clearSelection()
      addUserMessage(text)
      await providerStore.forkSession(sessionId, text)
      browserStore.setForkMode(false)  // Reset: flag consumed after dispatch
    else:
      addUserMessage(text)  // appends to activeMessages
      await providerStore.resumeSession(sessionId, text)
      // Preview cleared by watcher when streaming starts
  else if providerStore.lastSessionId:
    addUserMessage(text)
    await providerStore.continueSession(text)
  else:
    addUserMessage(text)
    await providerStore.executePrompt(text)
```

Key insight: Both `useSessionPreview` and `useChatMessages` produce identical `ChatMessage[]` types. App.vue merges them in a computed:

```ts
const displayMessages = computed(() => {
  if (browserStore.selectedSessionId && previewMessages.value.length) {
    return [...previewMessages.value, ...messages.value]
  }
  return messages.value
})
```

This eliminates the need for:
- `setMessages()` method on useChatMessages
- Message transformation/extraction utilities
- Complex preview→active data migration

### DD-3: Session Cache Invalidation

**Problem:** `toggleProject` skips `loadSessions` if sessions were previously cached (`sessions.value.has(projectId)`).

**Solution:** Always call `loadSessions` on expand. Remove the `has()` guard.

```
toggleProject(projectId):
  if expandedProjects.has(projectId):
    expandedProjects.delete(projectId)
    // Do NOT clear sessions cache — avoids flicker
  else:
    expandedProjects.add(projectId)
    loadSessions(projectId)  // Always reload
```

### DD-4: Post-Execution Session Refresh

**Problem:** After a provider execution completes, the browser store is never told to refresh. New sessions are invisible.

**Solution:** In the `onProviderCompleted` listener (already in `useProviderStore`), emit a Tauri event or directly call `browserStore.loadSessions()` for all expanded projects. Since we don't have a clean way to know WHICH project the session belongs to from the completion event alone, we refresh all expanded projects. This is cheap (each is a single IPC call listing files).

Implementation location: `App.vue`'s existing `watch(() => providerStore.isExecuting)` — when execution completes, trigger a refresh of expanded projects.

### DD-5: Scroll-to-Bottom on Preview Load

**Problem:** `SessionPreview` uses `ChatThread` which has `useAutoScroll`, but `useAutoScroll` only scrolls on message count changes when already at the bottom. On initial load, the scroll position is at the top.

**Solution:** Add a `scrollToBottom` call after preview messages finish loading. Two approaches:

1. **SessionPreview watches `isLoadingPreview`** — when it transitions from `true` to `false`, call `scrollToBottom()` on the ChatThread's scroll container.
2. **Expose `scrollToBottom` from ChatThread** via `defineExpose` so the parent can trigger it.

Approach 1 is cleaner. SessionPreview can use `nextTick` after the loading flag clears to scroll. ChatThread needs to expose its `scrollToBottom` via a template ref, or SessionPreview can hold its own scroll container ref that wraps ChatThread.

Chosen approach: ChatThread exposes `scrollToBottom` via `defineExpose`. SessionPreview gets a template ref to ChatThread and calls it after loading completes. This is the minimal-change path.

### DD-6: Running Session Indicators

**Problem:** `providerStore.runningSessions` exists but is never displayed in the sidebar.

**Solution:** `SessionItem.vue` receives a `isRunning` prop. The parent (`ProjectItem.vue` or `TheSidebar.vue`) computes this by checking `providerStore.runningSessions.has(session.id)`. SessionItem renders a green pulsing dot when `isRunning` is true.

CSS for the pulsing dot:

```css
.session-item__running-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: var(--color-accent-green);
  animation: pulse 2s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}
```

Additionally, `loadRunningSessions()` needs to be called on mount (it exists but is never invoked). Add it to App.vue's `onMounted`.

**Post-cleanup amendment:** `isRunning` remains a prop on SessionItem (valid — provide/inject replaces action callbacks only, not render data props). After cleanup, SessionItem will have `role="treeitem"` and ARIA attributes; the running dot should include `aria-label="Running"` for screen readers.

### DD-7: Preview Badge

**Problem:** No visual distinction between preview and active session.

**Solution:** Add an orange "Preview" badge to the SessionPreview header, next to the existing metadata. Uses `--color-accent-orange`.

```html
<span class="session-preview__badge session-preview__badge--preview">
  Preview
</span>
```

Also remove `costDisplay` from SessionPreview header metadata. Keep token counts (input/output/cached). This aligns with the locked user preference of no cost in UI.

### DD-8: Resume/Fork Buttons

**Problem:** SessionPreview only has a Back button.

**Solution:** Add Resume and Fork buttons to the header bar. Resume focuses ChatInput (since it's now always visible). Fork sets a `forkMode` flag and focuses ChatInput — when the user sends, `handleSend` checks `forkMode` and routes to `forkSession` instead of `resumeSession`.

State flow:
```
Preview loaded → user clicks [Resume] → ChatInput focuses
Preview loaded → user clicks [Fork] → forkMode=true, ChatInput focuses
User sends → handleSend checks forkMode → routes to forkSession or resumeSession
```

**Post-cleanup amendment:** The `forkMode` flag lives in `useBrowserStore` (not App.vue ref), since the sidebar cleanup replaces emit relay with provide/inject. Store-based state is accessible from both App.vue and TheSidebar without needing upward event propagation. Add `forkMode: ref(false)`, `setForkMode(v: boolean)`.

**forkMode reset points (three locations):**
1. In `handleSend`, immediately after dispatching to `forkSession` — flag consumed = flag cleared
2. In `clearSelection()` — defensive cleanup when preview is dismissed
3. In `handleNewSession()` — defensive cleanup when starting a fresh session

ChatInput placeholder text is removed entirely as part of this spec. The input field renders with no placeholder.

### DD-9: Fork Context Menu Wiring

**Problem:** TheSidebar's fork handler just calls `selectSession()` — no actual fork.

**Solution:** When fork is selected from the context menu, set `forkMode=true` via `browserStore.setForkMode(true)` and call `selectSession()`. The user sees the preview with ChatInput ready. When they type and send, `handleSend` checks `browserStore.forkMode` and routes to `forkSession`.

**Post-cleanup amendment:** After sidebar cleanup, TheSidebar uses provide/inject for action callbacks (downward flow). The fork action in the context menu handler calls `browserStore.setForkMode(true)` directly (store access, not emit). No upward event needed — App.vue reads `browserStore.forkMode` in `handleSend`. This is cleaner than the original emit approach.

### DD-10: Window Focus Refresh

**Problem:** Background migration only runs on launch.

**Solution:** Listen for the Tauri window focus event and trigger `browserStore.loadProjects()` + refresh expanded sessions. Debounce to prevent rapid-fire.

```ts
// In App.vue onMounted
import { getCurrentWindow } from '@tauri-apps/api/window'

const appWindow = getCurrentWindow()
let lastFocusRefresh = 0
const FOCUS_DEBOUNCE_MS = 5000

appWindow.onFocusChanged(({ payload: focused }) => {
  if (focused && Date.now() - lastFocusRefresh > FOCUS_DEBOUNCE_MS) {
    lastFocusRefresh = Date.now()
    browserStore.loadProjects()
    // Refresh expanded projects
    for (const projectId of browserStore.expandedProjects) {
      browserStore.loadSessions(projectId)
    }
  }
})
```

---

## File Inventory

### Modified Files

| File | Changes |
|------|---------|
| `src/App.vue` | Restructure template (ChatInput outside v-if/v-else), fix handleSend for preview routing, computed displayMessages merging preview + active, add post-execution session refresh, add window focus listener, add loadRunningSessions on mount |
| `src/stores/useBrowserStore.ts` | Fix `toggleProject` to always reload on expand, add `refreshExpandedSessions()` action, add `forkMode` state + `setForkMode()` (post-cleanup amendment) |
| `src/components/SessionPreview.vue` | Add orange Preview badge, add Resume/Fork buttons, emit events for resume/fork actions, add scroll-to-bottom on load |
| `src/components/ChatThread.vue` | Expose `scrollToBottom` via `defineExpose` |
| `src/components/layout/TheSidebar.vue` | Wire fork context menu to call `browserStore.setForkMode(true)` + selectSession (store-based, not emit), pass isRunning to SessionItem |
| `src/components/SessionItem.vue` | Add `isRunning` prop, render green pulsing dot |

### New Files

None. All changes are modifications to existing files.

### Files Read But Not Changed

| File | Reason |
|------|--------|
| `src/stores/useProviderStore.ts` | Already has `resumeSession`, `forkSession`, `runningSessions`, `loadRunningSessions` — no changes needed |
| `src/composables/useChatMessages.ts` | Existing API sufficient — addUserMessage + event-driven pipeline handles resume without modification |
| `src/composables/useSessionPreview.ts` | No changes needed (already transforms messages correctly) |
| `src/composables/useSessionLifecycle.ts` | Already has `startSession`, `forkSession` wrappers — no changes needed |
| `src/composables/useAutoScroll.ts` | Already has `scrollToBottom` — no changes needed |
| `src/components/ChatInput.vue` | No changes needed — it already accepts `disabled` and `isExecuting` props |

---

## Message Continuity Strategy

The transition from preview to active session is simplified by leveraging Claude Code's native `--resume` flag. Claude Code loads the full conversation history internally — the frontend doesn't need to feed it back.

**Approach:** When handleSend detects preview mode:
1. Keep preview messages visible (don't clear `selectedSessionId` yet)
2. Add the user's new message to `activeMessages` via `addUserMessage(text)`
3. Call `resumeSession(sessionId, text)` — Claude Code handles history via `--resume`
4. App.vue renders merged display: `[...previewMessages, ...activeMessages]`
5. Streaming events append to `activeMessages` naturally
6. Clear preview state when first streaming event arrives (watcher on `providerStore.events.length`)

This means `useChatMessages` does NOT need a `setMessages` method. The existing `addUserMessage` and event-watching pipeline work unchanged.

---

## Scroll Behavior Matrix

| Scenario | Scroll Behavior |
|----------|----------------|
| Preview loads | Scroll to bottom (after messages render) |
| Switch between previews | Scroll to bottom (after new messages render) |
| Resume from preview | Stay at bottom (auto-scroll active) |
| New streaming message | Auto-scroll if at bottom (existing behavior) |
| User scrolls up | Stay where user scrolled (existing behavior) |

---

## Risk Assessment

| Risk | Mitigation |
|------|------------|
| Preview-to-active transition flickers | Keep preview visible during transition, computed merge avoids clearing + rebuilding |
| Window focus refresh causes UI jank | Debounce 5s, don't re-render if data unchanged |
| Running session dots stale after disconnect | `loadRunningSessions` on focus + on provider events |
| Fork mode flag leaks across sessions | Reset forkMode in three places: after `forkSession` dispatch, in `clearSelection()`, and in `handleNewSession()` |
