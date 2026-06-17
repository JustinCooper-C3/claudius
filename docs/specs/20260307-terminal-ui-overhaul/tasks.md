# Tasks: Terminal UI Overhaul

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Install dependencies and dark theme CSS custom properties
- **Status:** [x]
- **SP:** 2
- **Covers:** R-001.1, R-001.2, R-001.5, R-003.4, R-008.1
- **Files:** `package.json`, `src/assets/styles/main.css`
- **Details:**
  - Add `markdown-it` and `shiki` to `package.json` dependencies. Add `@types/markdown-it` to devDependencies. Run `bun install`.
  - Replace the current light-theme `main.css` with the dark-theme foundation from design Section 1: CSS custom properties on `:root` for colors, typography, layout, and transitions.
  - Update `html, body` to use `--color-bg-primary` and `--color-text-primary`. Set `height: 100%` on `html`, `body`, and `#app`. Apply `--font-sans` as the default font-family.
  - Add `--content-max-width: 900px` and layout dimension variables (`--header-height`, `--session-bar-height`, `--input-min-height`, `--input-max-height`).
- **Done when:**
  - `bun install` succeeds with `markdown-it` and `shiki` in `node_modules`
  - `main.css` contains all CSS custom properties from design Section 1
  - App background is dark (`#0d1117`), text is light (`#c9d1d9`), no white/light-theme remnants
- **Depends on:** None

### T-002: Create chat type definitions and useChatMessages composable
- **Status:** [x]
- **SP:** 5
- **Covers:** R-002.1, R-002.2, R-004.1, R-004.2, R-004.3, R-004.6, R-009.1, R-009.2, R-010.1
- **Files:** `src/types/chat.ts`, `src/composables/useChatMessages.ts`
- **Details:**
  - Create `src/types/chat.ts` with the full type system from design Section 2: `ChatMessage`, `ContentBlock` discriminated union (`TextBlock`, `ThinkingBlock`, `ToolUseBlock`, `ErrorBlock`, `SessionBlock`, `CompletedBlock`).
  - Create `src/composables/useChatMessages.ts` implementing the **incremental watch-and-copy** aggregation from design Section 2:
    - Watch `providerStore.events.length`. When it increases, process new events from a `processedCount` cursor.
    - When it decreases (store cleared for new execution), reset `processedCount` to 0 but do NOT clear the local message accumulator. This avoids the snapshot race (F-001): the composable captures events as they arrive, so the store clear is harmless.
    - Grouping rules per event type:
      - `SessionStarted` -> system message with `SessionBlock`.
      - Consecutive `TextOutput` events merge into a single `TextBlock` on the current assistant message.
      - `ThinkingOutput` -> separate `ThinkingBlock` on the current assistant message.
      - `ToolUseStarted` -> `ToolUseBlock` on the current assistant message.
      - `ToolResult` -> match by `tool_id` and set `result` on the corresponding `ToolUseBlock`.
      - `Completed` -> `CompletedBlock` on the current assistant message.
      - `Failed` / `StreamError` -> `ErrorBlock` (on current assistant message or standalone system message).
  - Maintain a local `messages` ref that accumulates across execution cycles (not cleared per execution like the store's events).
  - Create `src/composables/index.ts` barrel re-exporting all composables.
  - Update `src/types/index.ts` to also export from `./chat`.
  - Expose `addUserMessage(text: string)` for the input component to inject user prompts.
  - Expose `clearMessages()` for the "New Session" action.
  - Return `{ messages: ComputedRef<ChatMessage[]>, addUserMessage, clearMessages }`.
- **Done when:**
  - Types compile with no errors
  - Composable correctly aggregates a sequence of provider events into grouped chat messages
  - Multiple `TextOutput` events within a turn produce a single `TextBlock` with concatenated content
  - `ToolResult` events attach to their matching `ToolUseBlock` by `tool_id`
  - User messages persist across execution cycles
  - `clearMessages()` resets the accumulated message history
- **Depends on:** T-001

---

## Core Components

### T-003: Create useMarkdown composable (markdown-it + shiki)
- **Status:** [x]
- **SP:** 3
- **Covers:** R-003.1, R-003.2, R-003.3, R-003.4, R-003.5
- **Files:** `src/composables/useMarkdown.ts`
- **Details:**
  - Create `src/composables/useMarkdown.ts` per design Section 3.
  - Use a **module-level singleton** pattern: the markdown-it instance and shiki highlighter are initialized once and shared across all `useMarkdown()` calls. This avoids re-initializing shiki WASM for every `ChatMessageAssistant` component instance (F-007).
  - Initialize `markdown-it` with: `html: false`, `linkify: true`, `typographer: true`.
  - Override the default link renderer to add `target="_blank" rel="noopener"` to all links.
  - Initialize `shiki` asynchronously via `shiki/bundle/web` with `github-dark` theme. Use lazy-loaded grammars.
  - Set up a custom fence renderer on `markdown-it` that delegates to `shiki`'s `codeToHtml()` for syntax-highlighted code blocks.
  - Before shiki loads, fence renderer falls back to plain `<pre><code>` with `--color-bg-secondary` background.
  - Return `{ renderMarkdown: (source: string) => string, isReady: Ref<boolean> }`.
  - `isReady` becomes `true` once shiki initialization completes. The shared `isReady` ref triggers reactivity across all consumers.
- **Done when:**
  - `renderMarkdown('# Hello')` returns HTML with an `<h1>` tag
  - Fenced code blocks with a language tag produce syntax-highlighted HTML after shiki loads
  - Before shiki loads, code blocks render as plain `<pre><code>` (graceful degradation)
  - Links include `target="_blank" rel="noopener"` attributes
  - No XSS vector: raw HTML input is escaped by markdown-it (`html: false`)
- **Depends on:** T-001

### T-004: Create ChatInput component
- **Status:** [x]
- **SP:** 3
- **Covers:** R-005.1, R-005.2, R-005.3, R-005.4, R-005.5, R-005.6, R-005.7, R-010.1
- **Files:** `src/components/ChatInput.vue`
- **Details:**
  - Create `src/components/ChatInput.vue` per design Section 4.
  - Multi-line `<textarea>` that auto-grows vertically from `--input-min-height` up to `--input-max-height`, then scrolls internally. Use a hidden shadow element or `scrollHeight` measurement for auto-grow.
  - Keyboard shortcuts: Enter inserts a newline (default behavior). Ctrl+Enter (Cmd+Enter on macOS) sends the prompt.
  - Visible Send button for mouse users. Cancel button replaces Send during execution.
  - Input disabled with visual indicator (`opacity`, `cursor: not-allowed`) when `isExecuting` is true.
  - Auto-focus on mount and when `isExecuting` transitions from `true` to `false`.
  - Subtle hint text showing the send shortcut (e.g., "Ctrl+Enter to send").
  - Props: `isExecuting: boolean`, `disabled?: boolean`.
  - Emits: `send(text: string)`, `cancel()`.
  - Follows BEM CSS naming (`chat-input__*`), scoped styles.
- **Done when:**
  - Textarea grows vertically as content is typed, caps at `--input-max-height`
  - Ctrl+Enter sends (emits `send` with trimmed text), Enter inserts newline
  - Send button visible; Cancel button appears during execution
  - Input is disabled during execution with visual indicator
  - Auto-focus works on mount and after execution completes
  - Send shortcut hint is visible near the input
- **Depends on:** T-001

### T-005: Create ChatMessageUser, ChatMessageAssistant, and ChatMessageSystem components
- **Status:** [x]
- **SP:** 5
- **Covers:** R-002.1, R-002.2, R-003.1, R-003.2, R-003.3, R-003.5, R-004.6, R-006.2, R-006.3, R-006.4, R-009.1, R-009.2, R-009.4
- **Files:** `src/components/ChatMessageUser.vue`, `src/components/ChatMessageAssistant.vue`, `src/components/ChatMessageSystem.vue`
- **Details:**
  - **ChatMessageUser.vue**: Renders user prompt text (no markdown). Styled with `--color-user-bubble` background, left border accent. Displays raw prompt text. Props: `message: ChatMessage`.
  - **ChatMessageAssistant.vue**: Iterates over `message.blocks` and renders the appropriate content per block type:
    - `TextBlock`: Render content as markdown HTML via `useMarkdown`, wrapped in a `<div class="markdown-body">` with `v-html`.
    - `ThinkingBlock`: Render via `DetailBlockThinking` child component.
    - `ToolUseBlock`: Render via `DetailBlockToolUse` child component.
    - `ErrorBlock`: Render with `--color-accent-red` styling, selectable/copyable text.
    - `CompletedBlock`: Render a subtle summary (tokens, cost, duration) -- data sourced from the block.
    - `SessionBlock`: Skip (handled by `ChatMessageSystem`).
    - Blocks render in chronological order per R-004.6.
  - **ChatMessageSystem.vue**: Renders system-level messages: `SessionBlock` (session info), standalone `ErrorBlock`, and `CompletedBlock` summaries. Subdued styling with `--color-text-secondary`.
  - All components use scoped styles and BEM naming.
- **Done when:**
  - User messages display with distinct blue-tinted background styling
  - Assistant text blocks render as formatted markdown with syntax highlighting
  - Error blocks render with red/warning styling and are selectable/copyable
  - Completed blocks show token usage, cost, and duration
  - System messages show session info in subdued styling
  - Multiple block types within an assistant message render in order
- **Depends on:** T-002, T-003

### T-006: Create DetailBlockThinking and DetailBlockToolUse components
- **Status:** [x]
- **SP:** 3
- **Covers:** R-004.1, R-004.2, R-004.3, R-004.4, R-004.5, R-004.6
- **Files:** `src/components/DetailBlockThinking.vue`, `src/components/DetailBlockToolUse.vue`
- **Details:**
  - **DetailBlockThinking.vue**: Collapsible section using native `<details>` / `<summary>` per design decision D-005.
    - Header: "Thinking..." with `--color-accent-purple` accents.
    - Closed by default (no `open` attribute on `<details>`).
    - Content: plain preformatted text (not markdown) in italic style.
    - Clear visual expand/collapse indicator (chevron or +/- via CSS on `<summary>`).
    - Props: `block: ThinkingBlock`.
  - **DetailBlockToolUse.vue**: Collapsible section using `<details>` / `<summary>`.
    - Header: tool name displayed prominently (e.g., "Read file", "Bash") even when collapsed, styled with `--color-accent-orange`.
    - Closed by default.
    - When expanded: tool input as formatted JSON in a code block, tool result below (also formatted JSON) if available.
    - Props: `block: ToolUseBlock`.
  - Both use scoped styles with BEM naming.
- **Done when:**
  - Thinking block renders collapsed by default with "Thinking..." header and purple accents
  - Thinking content shows as plain preformatted text when expanded
  - Tool use block renders collapsed with tool name visible (e.g., "Bash") and orange accents
  - Tool input displays as formatted JSON when expanded
  - Tool result displays below input when available, absent when `result` is null
  - `<details>` / `<summary>` provides accessible expand/collapse without JavaScript
- **Depends on:** T-002

### T-007: Create ChatThread component with auto-scroll
- **Status:** [x]
- **SP:** 3
- **Covers:** R-002.3, R-002.4, R-002.5, R-008.1, R-008.5
- **Files:** `src/components/ChatThread.vue`, `src/composables/useAutoScroll.ts`
- **Details:**
  - Create `src/composables/useAutoScroll.ts` per design Section 6:
    - Accept a template ref to the scroll container element.
    - Track whether user is "at the bottom" (within 50px threshold).
    - Auto-scroll on new content when at bottom: `scrollTo({ top: scrollHeight, behavior: 'smooth' })`.
    - Pause auto-scroll when user scrolls up beyond threshold.
    - Return `{ isAtBottom: Ref<boolean>, scrollToBottom: () => void }`.
  - Create `src/components/ChatThread.vue`:
    - Scrollable container (`overflow-y: auto`, `flex: 1`).
    - Receives `messages: ChatMessage[]` as prop.
    - Renders message components based on `message.role`: `ChatMessageUser`, `ChatMessageAssistant`, `ChatMessageSystem`.
    - "Scroll to bottom" floating button appears when `!isAtBottom` and new content has arrived. Clicking it calls `scrollToBottom()`.
    - Content width capped at `--content-max-width` and centered on wider viewports.
- **Done when:**
  - Messages render in the scrollable thread based on role
  - Auto-scroll follows new content when user is at bottom
  - Auto-scroll pauses when user scrolls up
  - "Scroll to bottom" button appears when scrolled up with new content
  - Clicking the button scrolls to bottom and re-enables auto-scroll
  - Content width is capped at 900px and centered on wider viewports
- **Depends on:** T-005, T-006

### T-008: Create ChatEmptyState component
- **Status:** [x]
- **SP:** 1
- **Covers:** R-002.6
- **Files:** `src/components/ChatEmptyState.vue`
- **Details:**
  - Create `src/components/ChatEmptyState.vue` per design Section 4.
  - Displays when `messages` array is empty.
  - Shows a welcome message with the Claudius name and a prompt suggestion (e.g., "Send a message to get started").
  - Centered vertically and horizontally in the thread area.
  - Uses `--color-text-secondary` for subdued, inviting styling.
  - No props needed (purely presentational).
- **Done when:**
  - Empty state is centered vertically in the chat thread area
  - Shows welcoming text with Claudius name and prompt suggestion
  - Uses appropriate dark-theme secondary text colors
- **Depends on:** T-001

### T-009: Create TheHeader component
- **Status:** [x]
- **SP:** 3
- **Covers:** R-001.3, R-001.4, R-006.5, R-007.1, R-010.2, R-010.3
- **Files:** `src/components/layout/TheHeader.vue`
- **Details:**
  - Create `src/components/layout/TheHeader.vue` per design Section 4.
  - Fixed height (`--header-height: 48px`).
  - Contents:
    - "Claudius" app name (left side).
    - Status dot indicator: green (idle), pulsing green (running), red (error). Derived from `providerStore.isExecuting` and `providerStore.error`.
    - Session ID displayed truncated (first 8 chars) with full ID on `title` attribute hover.
    - "New Session" button that emits `new-session` event.
    - Terminal toggle button (icon or text) that emits `toggle-terminal` event.
  - Props: `isTerminalVisible: boolean`.
  - Emits: `new-session`, `toggle-terminal`.
  - Uses `useProviderStore` directly for status dot and session ID.
  - Scoped styles, BEM naming (`the-header__*`).
- **Done when:**
  - Header displays at fixed 48px height with "Claudius" app name
  - Status dot reflects idle/running/error state from provider store
  - Session ID shows truncated with full ID on hover
  - "New Session" button emits correctly
  - Terminal toggle button emits correctly and reflects current visibility state
- **Depends on:** T-001

### T-010: Create SessionBar component
- **Status:** [x]
- **SP:** 3
- **Covers:** R-006.1, R-006.2, R-006.3, R-006.4, R-006.5, R-006.6, R-010.3
- **Files:** `src/components/SessionBar.vue`
- **Details:**
  - Create `src/components/SessionBar.vue` per design Section 4.
  - Fixed height (`--session-bar-height: 32px`), compact horizontal layout.
  - Displays:
    - Active model name (from the most recent `SessionStarted` event in provider store events).
    - Cumulative input/output tokens (summed from all `Completed` events in the store).
    - Cumulative cost in USD (summed from all `Completed` events).
    - Execution duration for the current/last execution (from the most recent `Completed` event).
    - Running/idle/error status indicator.
  - Data sourced from the `useChatMessages` composable's accumulated messages (not the store's `events` array, which clears per execution — see F-005). The composable's `messages` preserves `CompletedBlock`s and `SessionBlock`s across executions, enabling correct cumulative sums.
  - Visible at all times (not scrollable), positioned between chat thread and input area.
  - Scoped styles, BEM naming (`session-bar__*`).
- **Done when:**
  - Session bar renders at fixed 32px height
  - Model name, cumulative tokens, cumulative cost, and duration display correctly
  - Values update in real time as new `Completed` events arrive
  - Running/idle/error status indicator is visible
  - Bar does not scroll with the chat thread (fixed position in layout)
- **Depends on:** T-001

---

## Integration

### T-011: Rewrite App.vue (layout shell, wire all components, terminal panel)
- **Status:** [x]
- **SP:** 5
- **Covers:** R-001.2, R-001.3, R-007.1, R-007.2, R-007.4, R-007.5, R-007.6, R-008.1, R-008.2, R-008.3, R-008.4, R-009.3, R-010.1, R-010.2, R-010.4
- **Files:** `src/App.vue`, `src/composables/useResizePanel.ts`
- **Details:**
  - **Create `src/composables/useResizePanel.ts`** per design Section 5:
    - Drag handle for terminal panel height adjustment.
    - `mousedown` -> `mousemove` -> `mouseup` drag handler.
    - Min height: 100px, max height: 60% of viewport.
    - Panel height stored in a ref (persists across toggle cycles, not across reloads).
    - Return `{ panelHeight: Ref<number>, onDragStart: (event: MouseEvent) => void }`.
  - **Complete rewrite of `App.vue`:**
    - Remove ALL POC/skeleton sections: greet input, SQLite button, "Claudius Skeleton" heading, raw session ID input, ProviderEventLog usage.
    - New layout: flexbox column filling 100vh.
      - `TheHeader` (fixed `--header-height`)
      - `ChatThread` (flex: 1, scrollable) -- show `ChatEmptyState` when no messages
      - `SessionBar` (fixed `--session-bar-height`)
      - Error banner above `ChatInput` (dismissible, from `providerStore.error`)
      - `ChatInput` (auto-height)
      - Terminal drag handle + `BaseTerminal` wrapper (CSS-toggled via `display: none`)
    - Terminal visibility: `ref<boolean>` toggled by TheHeader's `toggle-terminal` emit and Ctrl+` keyboard shortcut (registered via `keydown` listener).
    - Terminal uses CSS-based hiding (`display: none` on wrapper) per design decision D-004 to preserve xterm.js state.
    - After toggling terminal visible, call an explicit `fitAddon.fit()` via an exposed method on `BaseTerminal.vue` (using `defineExpose`) on `nextTick`, rather than relying solely on `ResizeObserver` (F-002).
    - Default terminal height: 250px, adjustable via drag handle.
    - Wire `useChatMessages` composable:
      - On `ChatInput` `send` event: call `addUserMessage(text)`, then `providerStore.continueSession(text)` if `lastSessionId` is set, else `providerStore.executePrompt(text)`.
      - On `ChatInput` `cancel` event: call `providerStore.cancelExecution()`.
      - On `TheHeader` `new-session` event: call `clearMessages()` and `providerStore.resetSession()`.
    - Remove import of `invokeGreet`, `invokeTestSqlite` from `@/ipc`.
- **Done when:**
  - App fills 100% viewport, dark theme, no white gutters
  - All POC test sections removed (greet, SQLite, raw session ID input)
  - Layout: header -> chat thread -> session bar -> input -> optional terminal
  - Terminal toggles via header button and Ctrl+` shortcut
  - Terminal uses CSS hiding (xterm.js state preserved across toggles)
  - Terminal panel is resizable via drag handle (100px min, 60% viewport max)
  - Sending a prompt creates a user message and triggers provider execution
  - Session continuity works: prompts auto-continue if `lastSessionId` is set
  - "New Session" clears messages and resets session
  - Error banner appears above input for store-level errors
  - Layout remains functional at 800x600 minimum viewport
- **Depends on:** T-004, T-007, T-008, T-009, T-010

### T-012: Update useProviderStore and BaseTerminal styling
- **Status:** [x]
- **SP:** 2
- **Covers:** R-007.4, R-007.6, R-010.2, R-010.4
- **Files:** `src/stores/useProviderStore.ts`, `src/components/base/BaseTerminal.vue`
- **Details:**
  - **useProviderStore.ts**: Add a `resetSession()` action that clears `lastSessionId` to `null`, clears `events` to `[]`, clears `error` to `null`, and clears `currentExecutionId` to `null`. This supports the "New Session" button. Export it in the return object.
  - **BaseTerminal.vue**: Modify styling and expose a `fit()` method via `defineExpose` so the parent can trigger `fitAddon.fit()` after toggling visibility (F-002):
    - Remove `max-width: 960px` constraint so the terminal fills the panel width.
    - Remove `padding: 1rem` (padding now managed by the parent layout).
    - Update terminal theme colors to match the dark palette: background `#0d1117` (or `--color-bg-primary`), foreground `--color-text-primary`.
    - Ensure the terminal border/background is consistent with the overall app dark theme.
- **Done when:**
  - `resetSession()` action exists on the provider store and clears all session state
  - BaseTerminal fills available width (no `max-width` constraint)
  - Terminal theme colors match the app's dark palette
  - Existing terminal functionality (copy handler, FitAddon, ResizeObserver) is unchanged
- **Depends on:** T-001

---

## Polish

### T-013: Create markdown.css for rendered markdown dark-theme styles
- **Status:** [x]
- **SP:** 3
- **Covers:** R-003.1, R-003.2, R-003.3, R-003.4, R-003.5, R-008.5
- **Files:** `src/assets/styles/markdown.css`, `src/main.ts` (import)
- **Details:**
  - Create `src/assets/styles/markdown.css` per design decision D-008.
  - All styles scoped under `.markdown-body` class (the wrapper used by `ChatMessageAssistant`).
  - Style all markdown elements for dark theme using CSS custom properties:
    - Headings (`h1`-`h6`): `--color-text-primary`, appropriate sizes, bottom borders for `h1`/`h2`.
    - Paragraphs: `--color-text-primary`, `--line-height-base`.
    - Code blocks (`pre > code`): `--color-bg-secondary` background, `--font-mono`, `--font-size-code`, rounded corners, horizontal scroll (`overflow-x: auto`) per R-003.5.
    - Inline code: `--color-bg-tertiary` background, `--font-mono`, `--font-size-code`, slight padding.
    - Lists (`ul`, `ol`): proper indentation, list markers.
    - Tables: `--color-border` borders, `--color-bg-secondary` header background, striped rows.
    - Blockquotes: left border with `--color-accent-blue`, `--color-text-secondary` text.
    - Links: `--color-accent-blue`, underline on hover.
    - Strong/em: appropriate weight/style.
    - Images: `max-width: 100%` to prevent overflow.
  - Import `markdown.css` in `src/main.ts` alongside `main.css`.
- **Done when:**
  - `.markdown-body` styles cover headings, paragraphs, code blocks, inline code, lists, tables, blockquotes, links
  - Code blocks have dark background, monospace font, and horizontal scroll for long lines
  - Inline code has a distinct background that reads well on dark theme
  - Tables render with visible borders and alternating row colors
  - Links use accent blue color
  - No style leakage outside `.markdown-body` scope
  - `markdown.css` is imported globally in `main.ts`
- **Depends on:** T-001

### T-014: Delete ProviderEventLog.vue and final cleanup
- **Status:** [x]
- **SP:** 1
- **Covers:** R-001.3, R-010.4
- **Files:** `src/components/ProviderEventLog.vue` (delete), `src/App.vue` (verify)
- **Details:**
  - Delete `src/components/ProviderEventLog.vue` -- fully superseded by the chat thread and message components.
  - Verify no remaining imports of `ProviderEventLog` anywhere in the codebase.
  - Verify no remaining imports of `invokeGreet` or `invokeTestSqlite` in `App.vue` (should already be removed in T-011).
  - Verify the app builds cleanly with `bun run build` (or `vue-tsc --noEmit`).
  - Spot-check all requirements are covered (see coverage matrix below).
- **Done when:**
  - `ProviderEventLog.vue` is deleted
  - No orphaned imports remain
  - `bun run build` succeeds with no TypeScript errors
  - Visual inspection confirms: dark theme, full viewport, chat thread, markdown rendering, collapsible detail blocks, multi-line input, session bar, terminal toggle -- all functional
- **Depends on:** T-011, T-012, T-013

---

## Summary

**Total:** 14/14 complete | **In Progress:** 0 | **Skipped:** 0

**Estimated total effort:** 42 SP

| Phase | Tasks | SP |
|-------|-------|----|
| Setup | T-001, T-002 | 7 |
| Core Components | T-003 -- T-010 | 24 |
| Integration | T-011, T-012 | 7 |
| Polish | T-013, T-014 | 4 |

---

## Dependency Graph

```
T-001 (deps + dark CSS)
  |
  +-> T-002 (types + composable)
  |     |
  |     +-> T-005 (message components) --+
  |     |                                |
  |     +-> T-006 (detail blocks) -------+
  |                                      |
  +-> T-003 (useMarkdown) -----> T-005   |
  |                                      |
  +-> T-004 (ChatInput) --------+        |
  |                              |       |
  +-> T-008 (ChatEmptyState) ---+        |
  |                              |       |
  +-> T-009 (TheHeader) --------+       |
  |                              |       |
  +-> T-010 (SessionBar) ------+        |
  |                             |        |
  +-> T-012 (store + terminal) |   T-007 (ChatThread + auto-scroll)
  |                             |    |
  +-> T-013 (markdown.css)     |    |
       |                        |    |
       +------- T-011 (App.vue rewrite) <---+
                  |
                  v
               T-014 (cleanup + verify)
```

---

## Requirement Coverage Matrix

| Requirement | Description | Task(s) |
|-------------|-------------|---------|
| R-001.1 | Dark color palette via `main.css` | T-001 |
| R-001.2 | Full viewport layout, no gutters | T-001, T-011 |
| R-001.3 | Remove all POC test sections | T-009, T-011, T-014 |
| R-001.4 | Header with app name and status | T-009 |
| R-001.5 | Consistent font choices | T-001 |
| R-002.1 | Distinct user message bubbles | T-002, T-005 |
| R-002.2 | Aggregated assistant message bubbles | T-002, T-005 |
| R-002.3 | Auto-scroll to latest message | T-007 |
| R-002.4 | Scrollable conversation thread | T-007 |
| R-002.5 | "Scroll to bottom" affordance | T-007 |
| R-002.6 | Empty state welcome message | T-008 |
| R-003.1 | Markdown rendering (headings, bold, lists, etc.) | T-003, T-005, T-013 |
| R-003.2 | Syntax-highlighted code blocks | T-003, T-005, T-013 |
| R-003.3 | Inline code styling | T-005, T-013 |
| R-003.4 | Dark-theme-compatible markdown | T-001, T-003, T-013 |
| R-003.5 | Horizontally scrollable code blocks | T-005, T-013 |
| R-004.1 | Collapsible thinking block, collapsed by default | T-002, T-006 |
| R-004.2 | Collapsible tool use block, collapsed by default | T-002, T-006 |
| R-004.3 | ToolResult associated with ToolUseStarted | T-002, T-006 |
| R-004.4 | Expand/collapse toggle with visual indicator | T-006 |
| R-004.5 | Tool name visible when collapsed | T-006 |
| R-004.6 | Chronological order of detail blocks | T-002, T-005, T-006 |
| R-005.1 | Multi-line auto-growing textarea | T-004 |
| R-005.2 | Enter = newline, Ctrl+Enter = send | T-004 |
| R-005.3 | Visible Send button | T-004 |
| R-005.4 | Input disabled during execution | T-004 |
| R-005.5 | Cancel button during execution | T-004 |
| R-005.6 | Auto-focus on load and after execution | T-004 |
| R-005.7 | Discoverable send shortcut | T-004 |
| R-006.1 | Model name display | T-010 |
| R-006.2 | Cumulative token usage | T-005, T-010 |
| R-006.3 | Cumulative cost (USD) | T-005, T-010 |
| R-006.4 | Execution duration | T-005, T-010 |
| R-006.5 | Running/idle/error status indicator | T-009, T-010 |
| R-006.6 | Session bar always visible (no scroll) | T-010 |
| R-007.1 | Terminal toggle button/shortcut | T-009, T-011 |
| R-007.2 | Terminal as resizable bottom panel | T-011 |
| R-007.3 | Terminal drag handle for resize | T-011 |
| R-007.4 | Terminal retains existing functionality | T-011, T-012 |
| R-007.5 | Terminal collapsible without destroying state | T-011 |
| R-007.6 | Terminal dark theme consistent with app | T-011, T-012 |
| R-008.1 | Content width capped at readable max, centered | T-007, T-011 |
| R-008.2 | Input spans full content column width | T-011 |
| R-008.3 | Functional at 800x600 minimum | T-011 |
| R-008.4 | No overlap/clipping at reasonable sizes | T-011 |
| R-008.5 | Code blocks handle narrow viewports | T-007, T-013 |
| R-009.1 | Failed events as distinct error messages | T-002, T-005 |
| R-009.2 | StreamError events with clear labeling | T-002, T-005 |
| R-009.3 | Store error banner near input area | T-011 |
| R-009.4 | Error messages selectable/copyable | T-005 |
| R-010.1 | Auto-continue session via lastSessionId | T-002, T-004, T-011 |
| R-010.2 | "New Session" action available | T-009, T-011, T-012 |
| R-010.3 | Session ID visible in session bar | T-009, T-010 |
| R-010.4 | Raw session ID input removed | T-011, T-012, T-014 |

**Coverage:** 47/47 requirements covered. All R-xxx.x requirements are mapped to at least one task.

---

## Review

**Status:** PASS WITH FINDINGS

**Reviewed:** 2026-03-07
**Reviewer:** spec-reviewer agent
**Scope:** Full spec (requirements + design + tasks)

### Findings

#### F-001: [BLOCKER] Store clears events on every execution -- composable snapshot race

**Location:** design.md Section 2 (Message Aggregation), tasks.md T-002
**Issue:** The `useProviderStore` clears `events.value = []` at the start of every `executePrompt()`, `resumeSession()`, and `continueSession()` call (lines 101, 125, 147). The `useChatMessages` composable is described as reading `providerStore.events` via a computed and "accumulating across the session lifetime." However, if the composable relies on a `computed` over `providerStore.events`, the moment the store clears events for a new execution, the computed will recalculate with an empty array -- losing all previous assistant messages before they can be snapshotted. The design mentions watching `isExecuting` transitions and maintaining a local `messages` ref, but the exact mechanism for capturing events before they are cleared is not specified. If the composable watches `isExecuting` going `true` to snapshot, there is a race: the store clears events in the same synchronous call that sets `isExecuting = true`, so by the time the watcher fires, events are already gone.
**Fix:** The design must specify one of: (a) the composable watches `events` array deeply and copies new events into its local accumulator as they arrive (not just on execution boundaries), or (b) the store is modified to not clear events (and the composable handles the full stream), or (c) the composable uses a `watch` on `events` length/content to incrementally append to its local history before the store clears. Option (a) is the cleanest -- watch `providerStore.events` and incrementally append new entries to the local accumulator as they arrive, then the store clear is harmless because the composable already captured them.
**Impact:** T-002 (primary), T-011 (wiring)

#### F-002: [WARNING] `display: none` terminal toggle needs explicit `fitAddon.fit()` call

**Location:** design.md Section 5, tasks.md T-011
**Issue:** The design states that when the terminal panel transitions from `display: none` to `display: block`, the existing `ResizeObserver` will fire and call `fitAddon.fit()`. While `ResizeObserver` does fire when an element transitions from zero to non-zero size in most browsers, the behavior can be unreliable depending on timing and the observed element. The current `BaseTerminal.vue` observes `terminalRef.value` (the inner div), and the `display: none` is on a *wrapper* parent. When the parent becomes `display: block`, the inner div's size change may or may not trigger the observer synchronously. Additionally, xterm.js can render incorrectly if `fit()` is called while the element has zero dimensions.
**Fix:** Add an explicit `fitAddon.fit()` call (via a prop or exposed method on `BaseTerminal.vue`, or a `nextTick` callback in the parent) after toggling the terminal panel visible, rather than relying solely on `ResizeObserver`. This is a one-liner safety net. Mention this in T-011 or T-012 details.
**Impact:** T-011, T-012

#### F-003: [WARNING] Missing barrel exports for new directories

**Location:** design.md File Inventory, tasks.md (all tasks creating composables/types)
**Issue:** The spec creates `src/composables/` (4 files) and `src/types/chat.ts` but does not mention creating barrel `index.ts` files for these directories. The project standards (`docs/standards.md` Section 5, CLAUDE.md "Barrel Exports") mandate that every module re-exports its public API via a barrel. The existing `src/types/index.ts` only re-exports from `./generated`. The new `chat.ts` types should be added to that barrel. A new `src/composables/index.ts` barrel should be created.
**Fix:** Add to T-002 (or a new subtask): create `src/composables/index.ts` barrel exporting all composables, and update `src/types/index.ts` to also export from `./chat`. Alternatively, note this in T-014 (cleanup).
**Impact:** T-002, T-003, T-007, T-011, T-014

#### F-004: [WARNING] `@types/markdown-it` is a devDependency, not a dependency

**Location:** tasks.md T-001
**Issue:** T-001 says "Add `markdown-it` and `shiki` (plus `@types/markdown-it`) to `package.json` dependencies." The `@types/markdown-it` package is a type declaration and should be added to `devDependencies`, not `dependencies`. `shiki` ships its own types and does not need a separate `@types` package.
**Fix:** Clarify in T-001: `markdown-it` and `shiki` go in `dependencies`, `@types/markdown-it` goes in `devDependencies`.
**Impact:** T-001

#### F-005: [WARNING] Session bar data sourcing from store events may break across executions

**Location:** design.md Section 4 (SessionBar), tasks.md T-010
**Issue:** The `SessionBar` design says "Data sourced from `useProviderStore` -- iterate `events` to find `SessionStarted` and sum `Completed` values." But as noted in F-001, the store clears `events` on every new execution. This means the SessionBar would lose cumulative token/cost data after the second prompt. The requirement R-006.2 says "cumulative token usage updated in real time" and R-006.3 says "cumulative cost (USD) updated from Completed events" -- implying these accumulate across the session.
**Fix:** The `SessionBar` should source cumulative data from the `useChatMessages` composable's accumulated messages (which preserves `CompletedBlock`s across executions), not from the store's `events` array. Alternatively, the composable could expose computed `totalTokens` and `totalCost` getters. Update T-010 to clarify the data source.
**Impact:** T-010, T-011

#### F-006: [SUGGESTION] Feature components in `src/components/` -- consider a subdirectory

**Location:** design.md File Inventory
**Issue:** The spec places 8 new feature-specific components directly in `src/components/` (`ChatThread.vue`, `ChatInput.vue`, `ChatMessageUser.vue`, `ChatMessageAssistant.vue`, `ChatMessageSystem.vue`, `ChatEmptyState.vue`, `DetailBlockThinking.vue`, `DetailBlockToolUse.vue`, `SessionBar.vue`). The standards say feature components go in `src/views/` or feature directories, while `src/components/` is for shared/base components. As the app grows, 9+ feature components in the flat `components/` directory will get cluttered.
**Fix:** Consider grouping under `src/components/chat/` (for Chat* and DetailBlock* components) and keeping `SessionBar.vue` in `src/components/`. This is not a blocker -- the current placement is workable for Phase 1 -- but worth noting for future organization.
**Impact:** T-004 through T-008, T-010

#### F-007: [SUGGESTION] `useMarkdown` composable singleton pattern

**Location:** design.md Section 3, tasks.md T-003
**Issue:** The `useMarkdown` composable initializes markdown-it and shiki (including async WASM loading) each time it is called. If `ChatMessageAssistant.vue` calls `useMarkdown()` in its setup, and there are 20 assistant messages, shiki will be initialized 20 times. The composable should use a module-level singleton for the markdown-it instance and shiki highlighter, shared across all component instances.
**Fix:** Note in T-003 that the markdown-it instance and shiki highlighter should be module-level singletons (initialized once, shared across all `useMarkdown()` calls). The `isReady` ref can be shared too.
**Impact:** T-003, T-005

#### F-008: [SUGGESTION] Keyboard shortcut `Ctrl+backtick` conflicts on some layouts

**Location:** design.md Section 5, tasks.md T-011
**Issue:** The Ctrl+` shortcut for terminal toggle may conflict with OS-level shortcuts on some configurations (e.g., Windows input language switching). This is a minor UX concern, not a code issue.
**Fix:** No action required for Phase 1. Consider making the shortcut configurable in Phase 2 (settings panel). The design already says "optional keyboard shortcut" which is fine.
**Impact:** None (informational)

### Summary

The spec is thorough, well-structured, and comprehensive. Requirements coverage is 47/47 with every R-xxx.x mapped to tasks. The component architecture follows project conventions (BEM, scoped styles, script setup, composable patterns). The design makes sound choices -- `markdown-it` + `shiki`, native `<details>` for collapse, CSS-based terminal hiding, `useChatMessages` composable over store pollution.

**One blocker (F-001)** needs resolution before implementation: the event snapshot race between the store's event clearing and the composable's accumulation strategy. The fix is straightforward (incremental watch-and-copy instead of computed-over-store-events) but must be specified to avoid a broken implementation.

**Two warnings are functional (F-002, F-005)**: the terminal fit call safety net and the SessionBar data source. Both are easy fixes during implementation but should be acknowledged in the design.

**One warning is procedural (F-003, F-004)**: barrel exports and devDependency placement. Standard compliance, easy to fix.

**Two suggestions (F-006, F-007)** are quality-of-life improvements that can be addressed during implementation without spec changes.

Overall: solid spec, ship it after addressing F-001.
