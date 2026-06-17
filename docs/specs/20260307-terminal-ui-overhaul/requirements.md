# Feature: Terminal UI Overhaul

## Overview

Replace the current POC/skeleton UI with a polished, dark-themed chat interface suitable for daily use. The existing layout is a vertically centered white-background page with test sections (greet, SQLite), raw event log, and an underused xterm.js terminal bolted on the bottom. This overhaul transforms it into a full-window dark-themed conversation interface where assistant responses render as readable chat messages (with markdown), tool use and thinking are collapsible detail blocks, user prompts display as distinct user messages, and the input area supports multi-line editing with keyboard shortcuts. The xterm.js terminal remains accessible but shifts from center stage to a secondary panel. This is the single-session experience -- multi-session tabs, sidebar navigation, and settings belong to Phase 2 (Workspace & Session Model).

## Glossary

| Term | Definition |
|------|------------|
| Conversation thread | The chronological sequence of user prompts and assistant responses displayed as a scrollable chat log |
| Message bubble | A visually distinct container for a single user prompt or assistant response within the conversation thread |
| Detail block | A collapsible section within an assistant message showing thinking output, tool use, or tool results |
| Provider event | A typed event emitted by the Rust backend during Claude Code CLI execution (SessionStarted, TextOutput, ThinkingOutput, ToolUseStarted, ToolResult, Completed, Failed, StreamError) |
| Session bar | A compact status area displaying session metadata: model name, token usage, cost, and execution duration |
| Input area | The multi-line text entry region at the bottom of the conversation view with send/cancel controls |

## User Stories

### US-001: Dark theme full-window layout
**As a** developer using Claudius daily,
**I want** a dark-themed, full-window layout that fills the entire viewport,
**So that** the app looks professional, reduces eye strain, and doesn't waste screen real estate.

**Acceptance Criteria:**
- [ ] R-001.1: The entire application uses a dark color palette (dark backgrounds, light text) applied globally via `main.css`
- [ ] R-001.2: The layout fills 100% of the viewport height and width with no centered column or white gutters
- [ ] R-001.3: All POC/skeleton test sections are removed (greet input, SQLite button, "Claudius Skeleton" heading)
- [ ] R-001.4: The app has a clean header/toolbar area showing the application name and session status
- [ ] R-001.5: Font choices are consistent -- monospace for code/terminal content, system sans-serif for UI text

### US-002: Chat-style conversation thread
**As a** developer interacting with Claude,
**I want** my prompts and Claude's responses displayed as a chat-style conversation thread,
**So that** I can follow the exchange naturally instead of parsing a raw event log.

**Acceptance Criteria:**
- [ ] R-002.1: User prompts display as visually distinct "user" message bubbles aligned or styled differently from assistant messages
- [ ] R-002.2: Assistant TextOutput events are aggregated into coherent assistant message bubbles (multiple TextOutput events within a single turn merge into one message)
- [ ] R-002.3: The conversation thread auto-scrolls to the latest message as new content streams in
- [ ] R-002.4: The conversation thread is scrollable so the user can review earlier messages
- [ ] R-002.5: A "scroll to bottom" affordance appears when the user has scrolled up and new content arrives
- [ ] R-002.6: Empty state displays a welcoming message or prompt suggestion instead of a blank screen

### US-003: Markdown rendering for assistant responses
**As a** developer reading Claude's code suggestions and explanations,
**I want** assistant text rendered as markdown with syntax-highlighted code blocks,
**So that** code snippets, lists, headings, and inline formatting are readable instead of raw text.

**Acceptance Criteria:**
- [ ] R-003.1: Assistant TextOutput is rendered as markdown (headings, bold, italic, lists, links, tables)
- [ ] R-003.2: Fenced code blocks render with syntax highlighting appropriate to the declared language
- [ ] R-003.3: Inline code renders with a distinct monospace background style
- [ ] R-003.4: Markdown rendering does not break the dark theme (code block backgrounds, link colors, etc. are theme-appropriate)
- [ ] R-003.5: Long code blocks are horizontally scrollable rather than wrapping or overflowing the container

### US-004: Collapsible thinking and tool-use detail blocks
**As a** developer who wants to understand what Claude is doing under the hood,
**I want** thinking output and tool use displayed as collapsible detail blocks within assistant messages,
**So that** I can inspect them when needed without cluttering the main conversation flow.

**Acceptance Criteria:**
- [ ] R-004.1: ThinkingOutput events display as a collapsible "Thinking" block within the relevant assistant message, collapsed by default
- [ ] R-004.2: ToolUseStarted events display as collapsible blocks showing the tool name and a summary, collapsed by default
- [ ] R-004.3: ToolResult events are associated with their corresponding ToolUseStarted block and displayed within it when expanded
- [ ] R-004.4: Each detail block has a clear expand/collapse toggle with a visual indicator of current state (chevron, +/-, or similar)
- [ ] R-004.5: Tool use blocks show the tool name prominently (e.g., "Read file", "Bash", "Write") even when collapsed
- [ ] R-004.6: Multiple thinking and tool-use blocks within a single assistant turn render in chronological order

### US-005: Multi-line input area with keyboard shortcuts
**As a** developer composing prompts that may span multiple lines,
**I want** a multi-line text input area with intuitive keyboard shortcuts,
**So that** I can write detailed prompts without fighting a single-line input.

**Acceptance Criteria:**
- [ ] R-005.1: The prompt input is a multi-line textarea that grows vertically as the user types (up to a reasonable maximum height, then scrolls internally)
- [ ] R-005.2: Enter inserts a newline; Ctrl+Enter (or Cmd+Enter on macOS) sends the prompt
- [ ] R-005.3: A visible Send button is available for mouse-driven users
- [ ] R-005.4: The input area is disabled with a visual indicator while an execution is in progress
- [ ] R-005.5: A Cancel button appears during execution, replacing or supplementing the Send button
- [ ] R-005.6: The input area auto-focuses on app load and after an execution completes
- [ ] R-005.7: The send keyboard shortcut is discoverable (tooltip or subtle hint text near the input area)

### US-006: Session info display
**As a** developer monitoring cost and performance,
**I want** session metadata (model, cost, tokens, duration) displayed in a persistent status area,
**So that** I can track resource usage without digging through event details.

**Acceptance Criteria:**
- [ ] R-006.1: The session bar displays the active model name when a session is running
- [ ] R-006.2: The session bar displays cumulative token usage (input/output tokens) updated in real time from Completed events
- [ ] R-006.3: The session bar displays cumulative cost (USD) updated from Completed events
- [ ] R-006.4: The session bar displays execution duration for the current/last execution
- [ ] R-006.5: The session bar shows a clear running/idle/error status indicator
- [ ] R-006.6: The session bar is visible at all times without scrolling (fixed position in the layout)

### US-007: xterm.js terminal as secondary panel
**As a** developer who needs terminal access alongside the chat,
**I want** the xterm.js terminal available as a toggleable bottom panel,
**So that** I can use it when needed without it dominating the interface.

**Acceptance Criteria:**
- [ ] R-007.1: The xterm.js terminal is accessible via a toggle button or keyboard shortcut (not always visible)
- [ ] R-007.2: When visible, the terminal appears as a resizable bottom panel below the conversation thread
- [ ] R-007.3: The terminal panel has a drag handle or resize affordance for adjusting its height
- [ ] R-007.4: The terminal retains all existing functionality (custom copy handler for soft-wrap newlines, responsive resize, FitAddon)
- [ ] R-007.5: The terminal panel can be fully collapsed/hidden without destroying its state
- [ ] R-007.6: The terminal's dark theme is consistent with the overall application dark theme

### US-008: Responsive layout
**As a** developer who resizes windows and uses different monitor sizes,
**I want** the UI to respond gracefully to viewport changes,
**So that** the interface remains usable at various window sizes.

**Acceptance Criteria:**
- [ ] R-008.1: The conversation thread uses available width up to a readable maximum (e.g., 900px content width) and centers on wider viewports
- [ ] R-008.2: The input area spans the full width of the conversation thread column
- [ ] R-008.3: The layout remains functional at a minimum viewport of 800x600 pixels
- [ ] R-008.4: The header/toolbar, session bar, and input area never overlap or clip at reasonable viewport sizes
- [ ] R-008.5: Code blocks in assistant messages handle narrow viewports without breaking the overall layout

### US-009: Error and stream error display
**As a** developer encountering errors during execution,
**I want** errors displayed clearly and distinctly within the conversation thread,
**So that** I can see what went wrong without hunting through logs.

**Acceptance Criteria:**
- [ ] R-009.1: Failed events display as a visually distinct error message in the conversation thread (red/warning styling)
- [ ] R-009.2: StreamError events display inline with clear "stream error" labeling
- [ ] R-009.3: The store-level error state (e.g., execution failed to start) displays as a banner or inline message near the input area
- [ ] R-009.4: Error messages are selectable/copyable for bug reporting or debugging

### US-010: Session continuity UX
**As a** developer who wants to continue a previous Claude session,
**I want** a clean way to resume or continue a session without a raw session ID input field,
**So that** the resume flow is intuitive rather than requiring me to paste UUIDs.

**Acceptance Criteria:**
- [ ] R-010.1: If a session was previously active (lastSessionId is set), new prompts automatically continue that session via `continueSession`
- [ ] R-010.2: A "New Session" action is available (button or shortcut) to explicitly start a fresh session instead of continuing
- [ ] R-010.3: The current session ID is visible in the session bar but does not require manual input to use
- [ ] R-010.4: The raw session ID resume input field from the POC is removed

## Out of Scope

- Multiple sessions / tabs / session switching (Phase 2: Workspace & Session Model)
- Session persistence to disk / session history (Phase 1.3: Session Persistence & Crash Recovery)
- Sidebar navigation or file tree
- Settings panel or preferences UI
- Theming system / theme customization / light mode
- Drag-to-detach windows
- Custom prompt templates or slash commands
- File upload or image paste in the input area
- Vim-style keybindings (Phase 2)
- Vue Router or multi-page navigation

## Dependencies

- **markdown-it** (or equivalent): Markdown parsing library for rendering assistant text. Must support fenced code blocks, tables, and GFM extensions. Needs to be compatible with the web portability constraint (no Tauri-specific dependency).
- **highlight.js** or **shiki** (or equivalent): Syntax highlighting for code blocks within rendered markdown. Library choice deferred to design phase.
- **Existing provider infrastructure**: The `useProviderStore`, `ProviderEvent` discriminated union, and IPC wrappers are the data source. This feature consumes them as-is with no backend changes required.
- **xterm.js (@xterm/xterm v6)**: Already installed and working in `BaseTerminal.vue`. Retained as-is.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Product Vision | `CLAUDIUS.md` | Defines "no GUI option" as a problem -- this feature addresses it |
| Web Portability | `docs/adr/009-web-portability.md` | UI must remain deployable as web app; no Tauri-only UI patterns |
| Coding Standards | `docs/standards.md` | Vue/TS conventions (Section 5), CSS BEM naming, component prefixes, Pinia store patterns |
| Reference Patterns | `docs/patterns/` | Component template (`vue-component.vue`), store template (`vue-store.ts`), composable template (`vue-composable.ts`) |
| Full System Roadmap | `docs/roadmaps/claudius-full-system/roadmap.md` | Feature 3 (Workspace & Session Model) defines what this spec must NOT build -- tabs, split views, detach |
| Provider IPC Types | `src/ipc/provider.ts` | The `ProviderEvent` discriminated union and command wrappers this UI consumes |
| Provider Store | `src/stores/useProviderStore.ts` | State management layer this UI reads from -- events array, isExecuting, lastSessionId, error |
| Current App Shell | `src/App.vue` | The POC layout being replaced |
| Current Event Log | `src/components/ProviderEventLog.vue` | The raw event renderer being superseded by the chat thread |
| Current Terminal | `src/components/base/BaseTerminal.vue` | The xterm.js component being repositioned as a secondary panel |
| Global Styles | `src/assets/styles/main.css` | Current light-theme reset; must be converted to dark theme |

## Open Questions

- [ ] OQ-1: **Markdown library choice** -- `markdown-it` (fast, plugin-rich, widely used) vs `marked` (simpler, faster) vs `remark/unified` (AST-based, heavier). Recommendation: `markdown-it` with `markdown-it-highlightjs` plugin for code highlighting. Decision deferred to design phase.
- [ ] OQ-2: **Syntax highlighter choice** -- `highlight.js` (lighter, broader language support) vs `shiki` (TextMate grammars, VS Code-quality highlighting, slightly heavier). Recommendation: `shiki` for VS Code-grade quality, with lazy-loading of grammars. Decision deferred to design phase.
- [ ] OQ-3: **Message aggregation strategy** -- How to group sequential `TextOutput`, `ThinkingOutput`, and `ToolUse*` events into coherent "assistant turns." The provider store currently stores a flat event array. Should the store be enhanced with a computed `messages` view, or should a new composable handle the transformation? Recommendation: computed getter on the store or a `useChatMessages` composable. Decision deferred to design phase.
- [ ] OQ-4: **Terminal panel implementation** -- Should the terminal toggle use a CSS-based show/hide (keep terminal mounted) or a `v-if` conditional (destroy/recreate)? The terminal has a ResizeObserver and FitAddon that need to survive toggling. Recommendation: CSS-based hide (`visibility: hidden` + `height: 0`) to avoid re-initialization. Decision deferred to design phase.

## Review

_Not yet reviewed. Run `/spec-review terminal-ui-overhaul` to analyze this document against the codebase._
