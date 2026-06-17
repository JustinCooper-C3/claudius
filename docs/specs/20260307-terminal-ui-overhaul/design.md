# Design: Terminal UI Overhaul

## Technical Overview

This feature replaces the POC/skeleton UI with a production-quality dark-themed chat interface. The current `App.vue` is a vertically centered white page with test sections (greet, SQLite), a raw `ProviderEventLog`, and an underused xterm.js terminal. The overhaul transforms it into a full-viewport dark-themed conversation interface where the flat `ProviderEvent[]` array is aggregated into grouped chat messages, assistant text renders as markdown with syntax-highlighted code blocks, thinking and tool-use events appear as collapsible detail blocks, and the input area supports multi-line editing with keyboard shortcuts. The xterm.js terminal shifts to a toggleable bottom panel.

This is a **frontend-only change** -- no Rust backend modifications. The existing `useProviderStore`, `ProviderEvent` discriminated union, and IPC wrappers are consumed as-is.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| `specs/20260307-core-agent-loop/` | Complete (11/11) | Provider store, events, and IPC wrappers this UI consumes |
| `specs/20260306-runnable-skeleton/` | Complete (10/10) | Base component structure and terminal integration |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Product Vision | `CLAUDIUS.md` | Defines "no GUI option" as a problem -- this feature addresses it |
| Web Portability | `docs/adr/009-web-portability.md` | UI must remain browser-deployable; no Tauri-only UI patterns |
| Coding Standards | `docs/standards.md` | Vue/TS conventions (Section 5), CSS BEM naming, component prefixes, Pinia store patterns |
| Reference Patterns | `docs/patterns/vue-component.vue` | Component template: script setup ordering, BEM CSS, scoped styles |
| Reference Patterns | `docs/patterns/vue-composable.ts` | Composable template: naming, return objects, cleanup |
| Reference Patterns | `docs/patterns/vue-store.ts` | Store template: setup syntax, IPC wrapper usage |
| Provider IPC Types | `src/ipc/provider.ts` | The `ProviderEvent` discriminated union and command wrappers |
| Provider Store | `src/stores/useProviderStore.ts` | State management layer: events array, isExecuting, lastSessionId, error |
| Current App Shell | `src/App.vue` | The POC layout being replaced |
| Current Event Log | `src/components/ProviderEventLog.vue` | The raw event renderer being superseded |
| Current Terminal | `src/components/base/BaseTerminal.vue` | The xterm.js component being repositioned |
| Global Styles | `src/assets/styles/main.css` | Current light-theme reset; converted to dark theme |

## Technical Approach

### Section 1: Dark Theme & Global Styles

Replace the current light-theme `main.css` with a dark-theme foundation using CSS custom properties. All color values are defined as variables on `:root` so future theming is straightforward (though a theming system is out of scope).

The color palette is derived from the existing `ProviderEventLog.vue` dark palette (GitHub-dark-inspired), which already looks good and is battle-tested in the POC:

```css
:root {
  /* Backgrounds */
  --color-bg-primary: #0d1117;       /* Main app background */
  --color-bg-secondary: #161b22;     /* Cards, code blocks, inputs */
  --color-bg-tertiary: #21262d;      /* Borders, separators, hover states */

  /* Text */
  --color-text-primary: #c9d1d9;     /* Main text */
  --color-text-secondary: #8b949e;   /* Muted text, metadata */
  --color-text-muted: #484f58;       /* Placeholder text, disabled */

  /* Accent colors */
  --color-accent-blue: #58a6ff;      /* Links, session indicators */
  --color-accent-green: #7ee787;     /* Success, text output */
  --color-accent-purple: #b388ff;    /* Thinking blocks */
  --color-accent-orange: #ffa657;    /* Tool use */
  --color-accent-red: #f85149;       /* Errors */
  --color-accent-yellow: #d2a34e;    /* Tool results, warnings */
  --color-accent-teal: #56d364;      /* Completed status */

  /* Semantic */
  --color-border: #30363d;           /* Default border color */
  --color-user-bubble: #1f3a5f;      /* User message background */
  --color-assistant-bubble: transparent; /* Assistant messages use bg-primary */

  /* Typography */
  --font-sans: system-ui, -apple-system, 'Segoe UI', sans-serif;
  --font-mono: 'JetBrains Mono', 'Cascadia Code', 'Fira Code', monospace;
  --font-size-base: 0.9rem;
  --font-size-sm: 0.8rem;
  --font-size-xs: 0.75rem;
  --font-size-code: 0.85rem;
  --line-height-base: 1.5;
  --line-height-code: 1.4;

  /* Layout */
  --content-max-width: 900px;
  --header-height: 48px;
  --session-bar-height: 32px;
  --input-min-height: 80px;
  --input-max-height: 200px;

  /* Transitions */
  --transition-fast: 150ms ease;
  --transition-normal: 250ms ease;
}
```

The `main.css` global reset is updated to apply `--color-bg-primary` and `--color-text-primary` to `html, body`, set `height: 100%`, and ensure `#app` fills the viewport.

### Section 2: Message Aggregation (`useChatMessages` Composable)

The provider store holds a flat `ProviderEvent[]` array. The chat UI needs grouped "message" objects representing logical turns. A `useChatMessages` composable transforms the flat event stream into a computed array of `ChatMessage` objects.

**Type definitions** (in `src/types/chat.ts`):

```typescript
/** A single chat message in the conversation thread. */
export interface ChatMessage {
  /** Unique key for Vue v-for rendering. */
  id: string
  /** Who sent this message. */
  role: 'user' | 'assistant' | 'system'
  /** Content blocks within this message, in chronological order. */
  blocks: ContentBlock[]
  /** Timestamp of the first event in this message (if available). */
  timestamp: number | null
}

/** Discriminated union of content block types within a message. */
export type ContentBlock =
  | TextBlock
  | ThinkingBlock
  | ToolUseBlock
  | ErrorBlock
  | SessionBlock
  | CompletedBlock

export interface TextBlock {
  type: 'text'
  /** Accumulated text content (may be built from multiple TextOutput events). */
  content: string
}

export interface ThinkingBlock {
  type: 'thinking'
  /** Accumulated thinking content. */
  content: string
}

export interface ToolUseBlock {
  type: 'tool-use'
  toolName: string
  toolId: string
  input: unknown
  /** Null until the ToolResult event arrives. */
  result: unknown | null
}

export interface ErrorBlock {
  type: 'error'
  /** 'failed' for execution failures, 'stream' for stream errors. */
  severity: 'failed' | 'stream'
  message: string
}

export interface SessionBlock {
  type: 'session'
  sessionId: string
  model: string | null
  tools: string[]
}

export interface CompletedBlock {
  type: 'completed'
  result: string | null
  costUsd: number | null
  durationMs: number | null
  numTurns: number | null
  usage: { inputTokens: number; outputTokens: number } | null
}
```

**Aggregation algorithm** (in `useChatMessages`):

The composable uses an **incremental watch-and-copy** strategy. It watches `providerStore.events` and copies new events into a local accumulator as they arrive. This is critical because the store clears `events.value = []` at the start of every new execution — a computed over store events would lose all previous messages when the store clears.

Implementation:
1. Maintain a local `processedCount` tracking how many events have been consumed.
2. Watch `providerStore.events.length`. When it increases, process events from `processedCount` to the new length.
3. When it decreases (store cleared for new execution), reset `processedCount` to 0 but do NOT clear the local message accumulator.
4. For each new event, apply the grouping rules:
   - `SessionStarted` -> Create a new `system` message with a `SessionBlock`.
   - `TextOutput` / `ThinkingOutput` / `ToolUseStarted` -> Append to the current `assistant` message. If no current assistant message exists, create one. Consecutive `TextOutput` events merge into a single `TextBlock` (string concatenation). `ThinkingOutput` creates a separate `ThinkingBlock`. `ToolUseStarted` creates a `ToolUseBlock`.
   - `ToolResult` -> Find the matching `ToolUseBlock` by `tool_id` and set its `result`.
   - `Completed` -> Append a `CompletedBlock` to the current assistant message.
   - `Failed` / `StreamError` -> Append an `ErrorBlock` to the current assistant message, or create a standalone `system` message if no assistant message is active.

**User messages** are injected separately. Since the provider store does not emit user prompt events, the composable accepts the prompt text from the `ChatInput` component and creates a `user` message at the start of each execution via `addUserMessage(text)`.

The composable returns:

```typescript
{
  messages: ComputedRef<ChatMessage[]>
  addUserMessage: (text: string) => void
  clearMessages: () => void
}
```

### Section 3: Markdown Rendering

Assistant `TextBlock` content is rendered as markdown with syntax-highlighted code blocks. This requires two libraries.

**Markdown parsing: `markdown-it`** -- Parses markdown strings to HTML. Configured with:
- HTML disabled (security)
- Linkify enabled (auto-link URLs)
- Typographer enabled (smart quotes, dashes)
- Custom fence renderer that delegates to shiki for syntax highlighting

**Syntax highlighting: `shiki`** -- Provides VS Code-quality TextMate grammar highlighting. Configured with:
- A single dark theme (`github-dark` -- matches our palette)
- Lazy-loaded language grammars (only load languages as encountered)
- Bundled via `shiki/bundle/web` for tree-shaking (avoids shipping all grammars)

**Integration: `useMarkdown` composable** (in `src/composables/useMarkdown.ts`):

Initializes markdown-it with a custom fence renderer that calls shiki's `codeToHtml()`. Since shiki initialization is async (loading WASM), the composable handles the loading state:

```typescript
{
  renderMarkdown: (source: string) => string  // returns HTML string
  isReady: Ref<boolean>                       // false until shiki loads
}
```

Before shiki loads, code blocks render as plain `<pre><code>` with the `--color-bg-secondary` background (graceful degradation). Once shiki is ready, the fence renderer switches to highlighted output. The component re-renders automatically via Vue's reactivity.

**Rendered HTML is inserted via `v-html`.** This is safe because:
1. markdown-it has HTML parsing disabled -- user-supplied HTML tags are escaped.
2. The input is assistant-generated text, not arbitrary user HTML.
3. Link targets are rewritten to `target="_blank" rel="noopener"` via markdown-it's link rule override.

**CSS for rendered markdown** is defined in a dedicated `src/assets/styles/markdown.css` file, imported globally. It targets `.markdown-body` as the wrapper class and styles headings, paragraphs, code blocks, inline code, lists, tables, blockquotes, and links with dark-theme-appropriate colors derived from the CSS custom properties.

### Section 4: Component Architecture

The component hierarchy follows the naming conventions in `docs/standards.md` Section 5:
- `The` prefix for layout singletons
- `Base` prefix for reusable base components
- No prefix for feature components

```
App.vue (layout shell -- flexbox column, 100vh)
  TheHeader.vue (app name, session status indicator, terminal toggle button)
  ChatThread.vue (scrollable message list, the main content area, flex: 1)
    ChatMessageUser.vue (user prompt bubble)
    ChatMessageAssistant.vue (assistant response with markdown rendering)
      DetailBlockThinking.vue (collapsible thinking section)
      DetailBlockToolUse.vue (collapsible tool use + result section)
    ChatMessageSystem.vue (session started, completed info, errors)
    ChatEmptyState.vue (welcome/empty state when no messages)
  SessionBar.vue (model, tokens, cost, duration -- fixed bottom strip)
  ChatInput.vue (multi-line textarea with send/cancel)
  BaseTerminal.vue (existing, repositioned as toggleable bottom panel)
```

**Component responsibilities:**

- **`App.vue`**: Layout shell. Owns the terminal panel visibility state. Flexbox column: `TheHeader` (fixed height) -> `ChatThread` (flex: 1, scrollable) -> `SessionBar` (fixed height) -> `ChatInput` (auto-height) -> `BaseTerminal` (conditional, CSS-toggled). All POC test sections (greet, SQLite) removed.

- **`TheHeader.vue`**: Displays "Claudius" app name, a status dot (idle/running/error derived from `providerStore.isExecuting` and `providerStore.error`), session ID (truncated), "New Session" button, and terminal toggle button. Fixed height (`--header-height`).

- **`ChatThread.vue`**: The scrollable conversation area. Receives `messages` from `useChatMessages` via the parent. Implements auto-scroll-to-bottom on new content with a "scroll to bottom" floating button when the user has scrolled up. Scroll detection uses `scrollHeight - scrollTop - clientHeight > threshold`.

- **`ChatMessageUser.vue`**: Renders a user prompt. Styled with `--color-user-bubble` background, right-aligned or left-aligned with a distinct visual treatment (subtle blue-tinted background, left border accent). Displays the raw prompt text (no markdown rendering for user messages).

- **`ChatMessageAssistant.vue`**: Renders an assistant turn. Iterates over `message.blocks` and renders the appropriate sub-component per block type. Text blocks are rendered as markdown HTML via `useMarkdown`. Thinking and tool-use blocks are rendered as collapsible `<details>` elements via `DetailBlockThinking` and `DetailBlockToolUse`.

- **`DetailBlockThinking.vue`**: A collapsible section with a "Thinking..." header. Uses the native `<details>` / `<summary>` HTML elements for accessibility and zero-JS collapse behavior. Closed by default. Thinking content rendered as plain preformatted text (not markdown -- thinking output is internal monologue, not structured content). Styled with `--color-accent-purple` accents.

- **`DetailBlockToolUse.vue`**: A collapsible section showing tool name (prominent), tool input (as formatted JSON in a code block), and tool result (if available, also formatted JSON). Closed by default. Uses `<details>` / `<summary>`. Styled with `--color-accent-orange` accents. Tool result appears below the input when expanded.

- **`ChatMessageSystem.vue`**: Renders system-level messages: session started info, completed summaries, and standalone errors. Subdued styling with `--color-text-secondary`.

- **`ChatEmptyState.vue`**: Shown when `messages` is empty. Displays a welcome message with the Claudius name and a prompt suggestion (e.g., "Send a message to get started"). Centered vertically in the thread area.

- **`SessionBar.vue`**: A compact fixed-height bar between the chat thread and input area. Displays: model name, cumulative input/output tokens, cumulative cost (USD), execution duration, and running/idle/error status. Data sourced from the most recent `Completed` event in the provider store plus `isExecuting` state. Tokens and cost are cumulative across the session (summed from all `Completed` events).

- **`ChatInput.vue`**: Multi-line `<textarea>` that auto-grows vertically (up to `--input-max-height`, then scrolls internally). Enter inserts a newline. Ctrl+Enter (Cmd+Enter on macOS) sends. Send button visible for mouse users. Cancel button replaces Send during execution. Input disabled during execution. Auto-focuses on mount and after execution completes. Hint text shows the send shortcut. Emits `send` (with prompt text) and `cancel` events.

- **`BaseTerminal.vue`**: Existing component, modified only for styling (remove `max-width`, apply theme-consistent border/background). Positioned at the bottom of the layout, toggled via CSS (see Section 5).

### Section 5: Terminal Panel Toggle

The terminal panel uses **CSS-based hiding** (`display: none` on the wrapper) rather than `v-if`. This preserves the xterm.js `Terminal` instance, `FitAddon`, and `ResizeObserver` across toggles without expensive re-initialization.

When toggled visible, the terminal wrapper transitions from `display: none` to `display: block`. An explicit `fitAddon.fit()` call is triggered after the toggle (via an exposed method on `BaseTerminal.vue` called from the parent on `nextTick`), rather than relying solely on `ResizeObserver` which may not fire reliably across all browsers when a parent transitions from `display: none`. The terminal panel has a fixed default height of 250px.

**Resize handle**: A horizontal drag bar above the terminal panel allows height adjustment. This is implemented as a simple `mousedown` -> `mousemove` -> `mouseup` drag handler in a `useResizePanel` composable. The drag bar is a thin styled `<div>` with a `cursor: row-resize` style. Min height: 100px. Max height: 60% of viewport. The panel height is stored in a ref so it persists across toggle cycles (though not across page reloads -- persistence is out of scope).

Terminal visibility is managed by a `ref<boolean>` in `App.vue`, toggled by the header button and an optional keyboard shortcut (Ctrl+`). The shortcut is registered via a `keydown` event listener in `App.vue`.

### Section 6: Auto-Scroll & Scroll-to-Bottom

`ChatThread.vue` implements smart auto-scrolling:

1. **Auto-scroll on new content**: When the user is "at the bottom" (within 50px threshold), new messages auto-scroll to bottom via `scrollTo({ top: scrollHeight, behavior: 'smooth' })`.
2. **Pause auto-scroll when user scrolls up**: If the user scrolls up beyond the threshold, auto-scroll stops.
3. **"Scroll to bottom" button**: When auto-scroll is paused and new content has arrived, a floating button appears at the bottom-right of the thread. Clicking it scrolls to bottom and re-enables auto-scroll.

This logic lives in a `useAutoScroll` composable that accepts a template ref to the scroll container and returns `{ isAtBottom: Ref<boolean>, scrollToBottom: () => void }`.

### Section 7: Session Continuity

The session resume flow is simplified per US-010:

1. The raw session ID input field is removed.
2. If `providerStore.lastSessionId` is set, the `ChatInput` send handler calls `providerStore.continueSession(prompt)` instead of `providerStore.executePrompt(prompt)`. This automatically continues the previous session.
3. A "New Session" button in `TheHeader` calls `providerStore.clearEvents()`, resets `lastSessionId` to null, and clears the `useChatMessages` message history. The next prompt starts a fresh session.
4. The current session ID is visible in the `SessionBar` (truncated to first 8 chars with full ID on hover/title attribute).

### Section 8: Error Display

Errors are displayed in two locations:

1. **In-thread errors**: `Failed` and `StreamError` events appear as `ErrorBlock` content blocks within assistant messages (or standalone system messages). Styled with `--color-accent-red` background tint and red text. Selectable/copyable.

2. **Input-area error banner**: The `providerStore.error` (store-level error, e.g., "execution failed to start") displays as a dismissible banner above the `ChatInput` component. Red-tinted background, with a close button to dismiss.

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `src/assets/styles/main.css` | Modify | Replace light theme with dark theme, add CSS custom properties |
| `src/assets/styles/markdown.css` | Create | Markdown-rendered content styles (`.markdown-body` scope) |
| `src/types/chat.ts` | Create | `ChatMessage`, `ContentBlock`, and related type definitions |
| `src/composables/useChatMessages.ts` | Create | Transforms flat `ProviderEvent[]` into grouped `ChatMessage[]` |
| `src/composables/useMarkdown.ts` | Create | markdown-it + shiki integration, returns `renderMarkdown` function |
| `src/composables/useAutoScroll.ts` | Create | Smart auto-scroll logic for the chat thread |
| `src/composables/useResizePanel.ts` | Create | Drag-to-resize logic for the terminal panel |
| `src/components/layout/TheHeader.vue` | Create | App header with title, status, terminal toggle, new session |
| `src/components/ChatThread.vue` | Create | Scrollable message list with auto-scroll |
| `src/components/ChatMessageUser.vue` | Create | User prompt bubble |
| `src/components/ChatMessageAssistant.vue` | Create | Assistant response with markdown + detail blocks |
| `src/components/ChatMessageSystem.vue` | Create | System messages (session info, completion, standalone errors) |
| `src/components/ChatEmptyState.vue` | Create | Welcome/empty state display |
| `src/components/DetailBlockThinking.vue` | Create | Collapsible thinking block using `<details>` |
| `src/components/DetailBlockToolUse.vue` | Create | Collapsible tool use + result block using `<details>` |
| `src/components/SessionBar.vue` | Create | Session metadata bar (model, tokens, cost, duration) |
| `src/components/ChatInput.vue` | Create | Multi-line textarea with send/cancel and keyboard shortcuts |
| `src/App.vue` | Modify | Complete rewrite: new layout shell, remove POC sections |
| `src/components/base/BaseTerminal.vue` | Modify | Remove `max-width`, update theme colors to match palette |
| `src/components/ProviderEventLog.vue` | Delete | Superseded by `ChatThread` + message components |
| `src/stores/useProviderStore.ts` | Modify | Add `resetSession()` action to clear `lastSessionId` for "New Session" |
| `package.json` | Modify | Add `markdown-it` and `shiki` dependencies |

## Data Model Changes

None. This is a frontend-only change. The `ProviderEvent` types and store state are consumed as-is.

A new `ChatMessage` type system is introduced on the frontend (in `src/types/chat.ts`), but these are derived view-layer types -- not persisted or sent over IPC.

## API Changes

None. No new Tauri commands or IPC changes. The existing provider commands and event listeners are consumed as-is.

One minor store modification: `useProviderStore` gains a `resetSession()` action that clears `lastSessionId`, `events`, `error`, and `currentExecutionId`. This supports the "New Session" button without requiring a backend call.

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| D-001 | Markdown library | `markdown-it` | `marked` (simpler, no plugin system), `remark/unified` (AST-based, heavier, React-oriented) | markdown-it has the richest plugin ecosystem, supports custom renderers (needed for shiki integration), is well-maintained, and is the de facto standard for Vue markdown rendering. ~12KB gzipped. |
| D-002 | Syntax highlighter | `shiki` | `highlight.js` (regex-based, lighter but lower quality), Prism (similar to hljs) | shiki uses TextMate grammars (same as VS Code), producing accurate highlighting for all languages. Tree-shakeable via `shiki/bundle/web`. The async initialization is handled gracefully with a loading state. Worth the extra ~50KB for VS Code-grade quality. |
| D-003 | Message aggregation | `useChatMessages` composable returning `computed` | Computed getter on `useProviderStore`, reactive transformer in a utility function | Composable keeps the store as a pure state container (per standards). The aggregation is view-layer logic -- it transforms events into a UI-specific shape. A composable can also hold local state (user messages, accumulated history). |
| D-004 | Terminal panel toggle | CSS-based hide (`display: none`) | `v-if` (destroy/recreate), `v-show` (similar to CSS but less control) | xterm.js Terminal has expensive initialization (DOM manipulation, canvas rendering, WebGL). CSS hiding preserves the instance across toggles. `display: none` is chosen over `visibility: hidden` because it removes the element from layout flow entirely. The existing `ResizeObserver` in `BaseTerminal.vue` handles re-fitting when shown. |
| D-005 | Collapse mechanism for detail blocks | Native `<details>` / `<summary>` HTML elements | Custom Vue collapse with `v-if`/`v-show` + transition, third-party accordion library | Native `<details>` is accessible by default (keyboard navigable, screen reader compatible), requires zero JavaScript for basic behavior, and is supported by all modern browsers. Styling is straightforward with CSS. No dependency added. |
| D-006 | Color palette | GitHub-dark-inspired palette from existing `ProviderEventLog` | Dracula, One Dark Pro, custom design | The existing palette is already in the codebase, proven to look good in the event log, and has semantic colors for all event types (green for text, purple for thinking, orange for tools, red for errors). Extending it to the full app ensures visual consistency with zero design risk. |
| D-007 | User message injection | Composable captures prompt text via `addUserMessage()` called by `ChatInput` | Store the prompt in `ProviderEvent[]`, backend emits a `UserPrompt` event | The backend does not currently emit user prompt events -- adding one would require a Rust change (out of scope). The composable approach is frontend-only and sufficient. When session persistence arrives (Phase 1.3), user messages can be persisted alongside events. |
| D-008 | Markdown CSS scope | Global `.markdown-body` class in `src/assets/styles/markdown.css` | Scoped styles in `ChatMessageAssistant.vue`, CSS modules | Markdown-it generates HTML that is inserted via `v-html`, so scoped styles cannot target its child elements (Vue's scoped attribute is not applied to `v-html` content). A global class-scoped stylesheet is the standard solution. The `.markdown-body` wrapper class prevents style leakage. |
| D-009 | Input send shortcut | Ctrl+Enter (Cmd+Enter on macOS) to send, Enter for newline | Enter to send with Shift+Enter for newline (Discord/Slack style) | Multi-line prompts are the primary use case for a coding assistant. Making Enter insert a newline reduces friction for writing code blocks and detailed prompts. Ctrl+Enter is the convention in VS Code's integrated terminal and GitHub comment boxes. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Shiki WASM loading adds noticeable delay on first render | Med | Med | Graceful degradation: code blocks render as plain `<pre><code>` until shiki loads. Pre-load shiki in `App.vue` `onMounted` so it is ready before the user sends their first prompt. |
| `v-html` XSS surface from markdown rendering | High | Low | markdown-it has HTML parsing disabled (`html: false`). Input is assistant-generated text, not user-submitted HTML. Link targets rewritten with `rel="noopener"`. |
| Large assistant responses (10K+ lines) cause scroll performance issues | Med | Low | The `ChatThread` uses native browser scrolling (not virtual scroll). For Phase 1, this is acceptable -- virtual scrolling is a Phase 2 optimization if needed. Markdown rendering is the bottleneck; memoizing rendered HTML per `TextBlock` content hash prevents re-rendering on scroll. |
| Terminal ResizeObserver fires on `display: none` -> `display: block` transition with stale dimensions | Low | Med | The existing `ResizeObserver` in `BaseTerminal.vue` already calls `fitAddon.fit()` on any size change. When the panel becomes visible, the observer fires with the correct new dimensions. Tested in the POC. |
| Bundle size increase from markdown-it + shiki | Med | Low | markdown-it is ~12KB gzipped. shiki/bundle/web with one theme and lazy grammars is ~50-80KB. Total ~90KB added -- acceptable for a desktop app. Tree-shaking via Vite removes unused grammars. |
| User messages not persisted (lost on page reload) | Low | High (by design) | Acceptable for Phase 1. Session persistence (Phase 1.3) will address this. The composable's `clearMessages()` makes the behavior explicit. |

## Review

_Not yet reviewed. Run `/spec-review terminal-ui-overhaul` to analyze this document against the codebase._
