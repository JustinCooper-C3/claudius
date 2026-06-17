# Session Lifecycle Fix — Tasks

> Implementation tasks for fixing the browse → preview → resume flow.

**Date:** 2026-03-10
**Status:** Draft
**Requirements:** `requirements.md`
**Design:** `design.md`

---

## Summary

| Status | Count | SP |
|--------|-------|----|
| Pending | 1 | 5 |
| In Progress | 0 | 0 |
| Complete | 10 | 27 |
| Skipped | 0 | 0 |
| **Total** | **11** | **32** |

---

## Tasks

### Task 1: Restructure App.vue Layout — ChatInput Outside v-if/v-else [3 SP] [x]

**What:** Move ChatInput, SessionBar, and error banner outside the `v-if="browserStore.selectedSessionId"` / `v-else` branch in App.vue. The branch should only toggle between SessionPreview and ChatThread/ChatEmptyState. ChatInput renders unconditionally.

**Files:** `src/App.vue`

**Details:**
- Move `<SessionBar>`, error banner `<div>`, and `<ChatInput>` below the `</template>` that closes the v-if/v-else block
- Ensure ChatInput receives correct props (`isExecuting`, events)
- Verify SessionPreview still takes `flex: 1` to fill available space above ChatInput
- Remove placeholder text from ChatInput entirely — the input field renders with no placeholder
- Test: preview mode shows ChatInput at bottom, active chat mode unchanged

**Depends on:** None

---

### Task 2: Fix handleSend to Route to resumeSession, Add Computed displayMessages [3 SP] [x]

**What:** Fix handleSend to route to resumeSession when a preview session is selected, and add a computed `displayMessages` that merges preview + active message arrays.

**Files:** `src/App.vue`

**Details:**
- In `handleSend`: if `browserStore.selectedSessionId` is truthy:
  1. Capture `sessionId = browserStore.selectedSessionId`
  2. Call `addUserMessage(text)` to append user's new message to activeMessages
  3. Call `await providerStore.resumeSession(sessionId, text)` — backend handles `--resume`
  4. Preview cleared by watcher when streaming starts (watch `providerStore.events.length`)
- If NOT in preview mode, keep existing logic (continueSession / executePrompt)
- Add computed `displayMessages` in App.vue that merges preview + active arrays:
  - When `browserStore.selectedSessionId` and preview messages exist: `[...previewMessages, ...messages]`
  - Otherwise: just `messages`
- Pass `displayMessages` to ChatThread instead of raw `messages`
- No changes to `useChatMessages` — existing `addUserMessage` + event pipeline is sufficient

**Depends on:** Task 1

---

### Task 3: Fix toggleProject to Always Reload Sessions on Expand [2 SP] [x]

**What:** Remove the `if (!sessions.value.has(projectId))` guard in `toggleProject` so sessions always reload when a project is expanded.

**Files:** `src/stores/useBrowserStore.ts`

**Details:**
- In `toggleProject`, when expanding: always call `loadSessions(projectId)` regardless of cache state
- Keep the collapse path unchanged (don't clear cache)
- `loadSessions` already handles the loading indicator via `isLoadingSessions`

**Depends on:** None

---

### Task 4: Refresh Sessions After Provider Execution Completes [3 SP] [x]

**What:** When a provider execution completes, refresh session lists for all expanded projects so new sessions appear immediately.

**Files:** `src/stores/useBrowserStore.ts`, `src/App.vue`

**Details:**
- Add `refreshExpandedSessions()` action to `useBrowserStore`:
  ```
  function refreshExpandedSessions() {
    for (const projectId of expandedProjects.value) {
      loadSessions(projectId)
    }
  }
  ```
- In App.vue's existing `watch(() => providerStore.isExecuting)`, when execution completes (transitions to false), call `browserStore.refreshExpandedSessions()`
- This handles both success and error cases (the session file exists either way)

**Depends on:** Task 3

---

### Task 5: Scroll-to-Bottom on Preview Load [3 SP] [x]

**What:** When a session preview finishes loading, scroll the conversation to the bottom so the user sees the most recent messages.

**Files:** `src/components/ChatThread.vue`, `src/components/SessionPreview.vue`

**Details:**
- In ChatThread: add `defineExpose({ scrollToBottom })` to expose the scroll method
- In SessionPreview: add a template ref to ChatThread (`ref="chatThreadRef"`)
- Watch `browserStore.isLoadingPreview` — when it transitions from true to false, call `nextTick(() => chatThreadRef.value?.scrollToBottom())`
- Also watch `browserStore.selectedSessionId` changes to reset scroll on preview switch (US-9)

**Depends on:** None

---

### Task 6: Running Session Indicators in Sidebar [3 SP] [x]

**What:** Show a green pulsing dot on session items that are currently running.

**Files:** `src/components/SessionItem.vue`, `src/components/layout/TheSidebar.vue`, `src/App.vue`

**Details:**
- Add `isRunning` boolean prop to SessionItem
- Render a green pulsing dot (8px, `--color-accent-green`, CSS pulse animation) when `isRunning` is true, with `aria-label="Running"` for screen readers
- In TheSidebar (or ProjectItem if it passes props): compute `isRunning` by checking `providerStore.runningSessions.has(session.id)`
- In App.vue `onMounted`: call `providerStore.loadRunningSessions()` to hydrate the initial map
- Also call `loadRunningSessions()` after execution completes (in the existing watcher)

**Depends on:** None

---

### Task 7: Preview Mode Orange Badge [2 SP] [x]

**What:** Add an orange "Preview" badge to the SessionPreview header to visually distinguish preview from active session.

**Files:** `src/components/SessionPreview.vue`

**Details:**
- Add a `<span class="session-preview__badge">Preview</span>` in the header, after the Back button
- Style: `background: var(--color-accent-orange)`, `color: #0d1117`, `padding: 0.1rem 0.5rem`, `border-radius: var(--radius-md)`, `font-size: var(--font-size-xs)`, `font-weight: 600` (use cleanup spec's CSS token)
- Position between Back button and metadata
- Badge should not render when `isLoadingPreview` is true
- Remove `costDisplay` from SessionPreview header metadata, keep token counts (in/out/cached)

**Depends on:** None

---

### Task 8: Resume and Fork Buttons in Preview Header [3 SP] [x]

**What:** Add [Resume] and [Fork] action buttons to the SessionPreview header alongside the existing [Back] button.

**Files:** `src/components/SessionPreview.vue`, `src/App.vue`

**Details:**
- Add Resume and Fork buttons to SessionPreview header (right side or after Back)
- Resume button: emits `resume` event — App.vue handles by focusing ChatInput
- Fork button: emits `fork` event — App.vue sets `forkMode = true` and focuses ChatInput
- Both buttons disabled when `isLoadingPreview` or `browserStore.error`
- Add `forkMode` state to `useBrowserStore` (not App.vue ref — post-cleanup amendment): `forkMode: ref(false)`, `setForkMode(v: boolean)`
- Reset `forkMode` in three places: (1) in `handleSend` immediately after `forkSession` dispatch, (2) in `clearSelection()`, (3) in `handleNewSession()`
- Update `handleSend` in App.vue to check `browserStore.forkMode`: if true, call `providerStore.forkSession(sessionId, text)` then `browserStore.setForkMode(false)`
- Style: same button style as Back button, Resume gets blue accent, Fork gets purple accent

**Depends on:** Task 2

---

### Task 9: Wire Fork Context Menu in TheSidebar [2 SP] [x]

**What:** Make the "Fork session" context menu action actually initiate a fork flow instead of just selecting the session.

**Files:** `src/components/layout/TheSidebar.vue`, `src/App.vue`

**Details:**
- TheSidebar's fork handler currently does: `browserStore.selectSession(session)` — change to also call `browserStore.setForkMode(true)` (store-based, not emit — post-cleanup amendment)
- App.vue reads `browserStore.forkMode` in `handleSend` — no event listener needed
- When the user types and sends from the preview, handleSend detects forkMode and calls forkSession
- No upward emit required since forkMode lives in the Pinia store, accessible from both TheSidebar and App.vue

**Depends on:** Task 8

---

### Task 10: Window Focus Project/Session Refresh [3 SP] [x]

**What:** Refresh projects and expanded session lists when the Claudius window receives focus.

**Files:** `src/App.vue`

**Details:**
- Import `getCurrentWindow` from `@tauri-apps/api/window`
- In `onMounted`, register a focus listener with debounce (5 second minimum interval)
- On focus: call `browserStore.loadProjects()` and `browserStore.refreshExpandedSessions()`
- Also call `providerStore.loadRunningSessions()` to update running indicators
- Clean up the listener in `onUnmounted`
- No visual disruption if data hasn't changed (Vue's reactivity handles this)

**Depends on:** Task 4

---

### Task 11: Integration Test — Full Browse → Preview → Resume Flow [5 SP] [ ]

**What:** Manual integration test checklist and any automated test updates needed.

**Files:** Test files as needed

**Details:**
- Verify the complete flow: expand project → click session → see preview with ChatInput → type message → session resumes → new messages stream in → session appears in sidebar
- Verify fork flow: right-click → Fork → preview loads → type message → fork executes
- Verify cache invalidation: collapse/expand project → sessions refresh
- Verify post-execution refresh: complete a session → new session appears in sidebar
- Verify scroll: preview loads at bottom, switching previews resets scroll
- Verify running indicators: start execution → green dot appears → completes → dot disappears
- Verify window focus: switch away, create session in CLI, switch back → session appears
- Update any existing unit tests broken by the changes (toggleProject behavior change, displayMessages computed)

**Depends on:** Tasks 1–10
