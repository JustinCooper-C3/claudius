# Feature: Chat Density B+ (Smart Collapse)

## Overview

Transform the chat thread from a verbose firehose into a progressive-disclosure UI with smart collapsing, tool grouping, and context-aware density. The current rendering shows every tool block as a full-size expandable `<details>` element and thinking blocks as always-visible panels -- this wastes vertical space and buries the actual conversation. B+ Smart Collapse introduces an information hierarchy where text and errors stay prominent, consecutive tools collapse into counted group summaries, thinking compresses to character-count pills, failed tools auto-expand with danger styling, and streaming tools show animated progress pills. An approved HTML prototype validates the visual design.

## Glossary

| Term | Definition |
|------|------------|
| Tool group | A run of 2+ consecutive `ToolUseBlock`s within a single assistant message, uninterrupted by `TextBlock`s |
| One-liner | A single-line summary of a tool invocation showing verb + target (e.g., "Read src/foo.ts") |
| Thinking pill | A compact inline element showing "Thought for N chars" that expands on click |
| Streaming pill | An animated inline element shown while a tool is actively executing (result not yet arrived) |
| Turn summary | An auto-generated one-line summary at the top of a multi-tool assistant message (e.g., "Modified 2 files, read 4 files") |
| Verb map | A mapping from `toolName` to a human-readable verb (e.g., `Read` -> "Read", `Bash` -> "Ran", `Edit` -> "Edited") |
| Result truncation | Capping tool result display at 8 lines with a gradient fade and "Show all" button |
| Failed tool prominence inversion | Auto-expanding tools with error results while keeping successes collapsed |

## User Stories

### US-001: Tool group collapse

**As a** developer reviewing a chat session,
**I want** consecutive tool invocations to collapse into a single summary line,
**So that** I can see the conversation flow without scrolling through walls of tool JSON.

**Acceptance Criteria:**
- [ ] R-001.1: A run of 2+ consecutive `ToolUseBlock`s (uninterrupted by `TextBlock`s) within a single assistant message renders as a single collapsed tool group
- [ ] R-001.2: The group header displays a counted verb summary auto-generated from tool names (e.g., "Read 3 files, edited 1 file, ran 2 commands")
- [ ] R-001.3: Clicking the group header expands to show individual tool one-liners (verb + target per tool)
- [ ] R-001.4: Clicking an individual one-liner expands to show the full tool input/result JSON
- [ ] R-001.5: A single tool block (not part of a consecutive run) renders as an individual one-liner with expand-to-detail behavior
- [ ] R-001.6: Task tool blocks (`TodoBadge`) remain rendered as-is and are excluded from tool grouping
- [ ] R-001.7: The verb map covers at minimum: Read, Write, Edit, Bash, Glob, Grep, and falls back to the raw `toolName` for unknown tools

### US-002: Thinking pill collapse

**As a** developer reviewing a chat session,
**I want** thinking blocks to collapse into a small pill showing character count,
**So that** internal reasoning doesn't dominate the visual space.

**Acceptance Criteria:**
- [ ] R-002.1: `ThinkingBlock` renders as an inline pill displaying "Thought for N chars" (where N is `block.content.length`, formatted with locale separators)
- [ ] R-002.2: Clicking the pill expands to show the full thinking content below it
- [ ] R-002.3: Clicking the expanded pill collapses it back
- [ ] R-002.4: The pill uses `--accent` color and `--surface` background consistent with the prototype

### US-003: Failed tool prominence inversion

**As a** developer debugging an error,
**I want** failed tool results to auto-expand with danger styling,
**So that** failures are immediately visible without clicking.

**Acceptance Criteria:**
- [ ] R-003.1: When a tool result indicates failure (non-zero exit code in Bash results, error/exception content), the tool one-liner auto-expands its detail panel
- [ ] R-003.2: Failed tools display with a red danger border (`--danger` left border) and `--danger-bg` background
- [ ] R-003.3: Failed tool result text renders in `--danger` color
- [ ] R-003.4: Within a tool group, failed tools are expanded while successful siblings remain collapsed
- [ ] R-003.5: The failure detection heuristic is configurable/extensible (not hardcoded to a single pattern)

### US-004: Result truncation

**As a** developer scanning tool results,
**I want** long results to truncate with a "Show all" action,
**So that** a single verbose result doesn't consume the entire viewport.

**Acceptance Criteria:**
- [ ] R-004.1: Tool results exceeding 8 lines display truncated with a CSS gradient fade-out at the bottom
- [ ] R-004.2: A "Show all (N lines)" button appears below the truncated content
- [ ] R-004.3: Clicking "Show all" expands to display the full result
- [ ] R-004.4: Single-line results display inline on the tool one-liner summary (no expand step needed)
- [ ] R-004.5: The truncation threshold (8 lines) is defined as a constant, not a magic number

### US-005: Turn summary

**As a** developer scrolling through a long session,
**I want** multi-tool assistant turns to show a one-line "what changed" summary,
**So that** I can quickly scan what each turn accomplished.

**Acceptance Criteria:**
- [ ] R-005.1: Assistant messages containing 2+ tool blocks display a turn summary line at the top of the message
- [ ] R-005.2: The summary aggregates tool actions by verb (e.g., "Modified 2 files, read 4 files, ran 1 command")
- [ ] R-005.3: The summary uses the same verb map as tool group headers
- [ ] R-005.4: Messages with only text blocks (no tools) do not show a turn summary

### US-006: Per-turn expand/collapse toggle

**As a** developer investigating a specific turn,
**I want** a toggle that expands all collapsed blocks in a single assistant message,
**So that** I can see full detail for one turn without expanding everything globally.

**Acceptance Criteria:**
- [ ] R-006.1: Each assistant message with collapsed content shows a small expand/collapse toggle button
- [ ] R-006.2: Clicking the toggle expands all tool groups, thinking pills, and truncated results within that single message
- [ ] R-006.3: Clicking again collapses everything back to the default density
- [ ] R-006.4: The toggle is keyboard-accessible (focusable, activatable with Enter/Space)
- [ ] R-006.5: The toggle state is per-message and independent of other messages

### US-007: Streaming tool pills

**As a** developer watching a live session,
**I want** in-progress tools to show as animated pills,
**So that** I can see what the agent is actively doing.

**Acceptance Criteria:**
- [ ] R-007.1: A `ToolUseBlock` with `result === null` (no result yet) renders as a streaming pill: "Reading src/foo.ts..." with a pulsing dot animation
- [ ] R-007.2: The streaming pill uses `--warning-bg` background and `--warning` text, matching the prototype
- [ ] R-007.3: When the result arrives, the streaming pill transitions to the appropriate static representation (one-liner or expanded-if-failed)
- [ ] R-007.4: Within an active tool group, the group header displays "Using tools... (N so far)" while any tool in the group is still streaming
- [ ] R-007.5: The pulse animation uses CSS `@keyframes` (no JS animation loops)

### US-008: Information hierarchy preservation

**As a** developer reading a conversation,
**I want** text and error blocks to remain fully visible regardless of density mode,
**So that** the actual conversation and failures are never hidden.

**Acceptance Criteria:**
- [ ] R-008.1: `TextBlock`s render identically to current behavior (full markdown, always visible)
- [ ] R-008.2: `ErrorBlock`s render identically to current behavior (full render, danger styling, always visible)
- [ ] R-008.3: `CompletedBlock`s render identically to current behavior (inline summary pill)
- [ ] R-008.4: `SessionBlock`s remain filtered out of assistant messages (existing behavior)
- [ ] R-008.5: Block ordering within a message is preserved exactly as received

## Non-Functional Requirements

### NFR-001: Accessibility

- [ ] R-NFR-001.1: All expand/collapse toggles are keyboard-accessible (Tab focusable, Enter/Space activatable)
- [ ] R-NFR-001.2: Expand/collapse state changes announced to screen readers via `aria-expanded` attributes
- [ ] R-NFR-001.3: Tool group containers use appropriate ARIA roles (`role="group"` with `aria-label`)
- [ ] R-NFR-001.4: Streaming pills use `aria-live="polite"` to announce tool completion
- [ ] R-NFR-001.5: Focus-visible outlines on all interactive elements (`:focus-visible` styling)
- [ ] R-NFR-001.6: Color is never the sole indicator of state -- failed tools use border + color + auto-expand
- [ ] R-NFR-001.7: Turn summary expand toggle has an accessible label ("Expand all blocks" / "Collapse all blocks")

### NFR-002: Performance

- [ ] R-NFR-002.1: Tool grouping computation runs in O(n) over blocks -- single pass, no nested iteration
- [ ] R-NFR-002.2: Collapsed content is not rendered to the DOM until expanded (v-if, not v-show for detail panels)
- [ ] R-NFR-002.3: Result truncation uses CSS `max-height` + `overflow: hidden` (no JS line counting on every render)
- [ ] R-NFR-002.4: Sessions with 500+ tool blocks render without perceptible jank (< 16ms per frame)
- [ ] R-NFR-002.5: The verb map and failure detection are pure functions suitable for memoization

### NFR-003: Animation

- [ ] R-NFR-003.1: Streaming pill pulse uses CSS `@keyframes` animation (no requestAnimationFrame)
- [ ] R-NFR-003.2: Expand/collapse transitions use `var(--transition-fast)` (150ms ease) for icon rotation
- [ ] R-NFR-003.3: All animations respect `prefers-reduced-motion: reduce` (disable pulse, instant transitions)

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| Tool grouping logic | Unit | Verify consecutive tool runs are grouped, text blocks break groups, single tools stay ungrouped, task tools excluded |
| Verb map | Unit | Verify known tool names map to correct verbs, unknown tools fall back to raw name |
| Turn summary generation | Unit | Verify counted verb summaries from block arrays, edge cases (0 tools, 1 tool, mixed types) |
| Failure detection | Unit | Verify Bash exit code detection, error content heuristics, edge cases |
| Result line counting | Unit | Verify truncation threshold, single-line inline detection |
| Tool group component | Component | Verify collapse/expand toggle, nested one-liner expansion, keyboard interaction |
| Thinking pill component | Component | Verify pill render with char count, expand/collapse, ARIA attributes |
| Streaming pill component | Component | Verify animated state for null result, transition to static on result arrival |
| Failed tool rendering | Component | Verify auto-expand, danger styling, mixed success/fail within a group |
| Turn expand/collapse | Component | Verify per-message toggle expands all collapsed blocks, re-collapses on second click |
| ChatMessageAssistant integration | Integration | Verify full message rendering with mixed block types uses new density components |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- **Diff-aware edit blocks** -- when `toolName === 'Edit'` or `'Write'`, showing a mini diff view instead of raw JSON. Noted by UX expert as "single highest-value rendering improvement" but deferred to a dedicated future spec
- **Sticky turn header** -- pinning a small header at top of scroll area showing which message you're in. Deferred
- **Global expand/collapse toggle** -- a top-level button to expand/collapse ALL messages. Per-turn toggle is sufficient for now
- **Density mode selector** -- no user-configurable density levels (verbose/compact/minimal). B+ is the single mode, replacing the current verbose rendering
- **Rust/backend changes** -- this is purely frontend rendering logic
- **New IPC commands** -- no new Tauri commands needed
- **ChatMessage type changes** -- works with existing `ContentBlock` discriminated union as-is
- **Cost display** -- removed per project decision, not re-added

## Dependencies

- Existing `ChatMessage` / `ContentBlock` type system (`src/types/chat.ts`)
- Existing `ChatMessageAssistant.vue` component (will be refactored)
- Existing `DetailBlockThinking.vue` and `DetailBlockToolUse.vue` (will be replaced/heavily modified)
- Existing `TodoBadge.vue` (unchanged, excluded from grouping)
- Existing CSS design tokens (Ink Pixel theme variables)
- `useMarkdown` composable for text block rendering
- Approved prototype: `docs/playground/chat-density.html`

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Chat type system | `src/types/chat.ts` | Defines `ContentBlock` union, `ToolUseBlock`, `ThinkingBlock` -- the data model this feature renders |
| Current assistant rendering | `src/components/ChatMessageAssistant.vue` | Primary component being refactored -- block iteration, shouldRender filter, current layout |
| Current thinking block | `src/components/DetailBlockThinking.vue` | Being replaced by thinking pill component |
| Current tool block | `src/components/DetailBlockToolUse.vue` | Being replaced by tool group / one-liner components |
| Todo badge | `src/components/TodoBadge.vue` | Excluded from grouping -- task tools continue using this renderer |
| Todo types | `src/types/todo.ts` | Defines `TASK_TOOL_NAMES` set used to route task tools to TodoBadge |
| Accessibility standards | `docs/standards/accessibility.md` | ARIA requirements, focus management, keyboard nav, screen reader rules |
| Coding standards | `docs/standards.md` | Component naming, module boundaries, testing conventions |
| Approved prototype | `docs/playground/chat-density.html` | Visual design reference -- exact CSS classes, layout, interaction patterns |
| Project/session UX | `docs/ux/project-session-ux.md` | Broader UX patterns and interaction conventions |
| Vue component pattern | `docs/patterns/vue-modal.vue` | Reference for focus management, ARIA patterns in Vue components |

## Open Questions

_None -- all decisions were resolved during the UX expert review session. The B+ approach, grouping rules, hierarchy, streaming behavior, and deferral list were explicitly approved._

## Review

_Not yet reviewed. Run `/spec-review chat-density-bplus` to analyze this document against the codebase._
