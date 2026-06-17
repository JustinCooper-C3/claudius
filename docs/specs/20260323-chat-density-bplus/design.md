# Design: Chat Density B+ (Smart Collapse)

## Technical Overview

This feature replaces the verbose firehose rendering of assistant messages with a progressive-disclosure UI. The current implementation renders every `ToolUseBlock` as a full `<details>` element (`DetailBlockToolUse.vue`) and every `ThinkingBlock` as a collapsible panel (`DetailBlockThinking.vue`). B+ Smart Collapse introduces tool grouping, thinking pills, result truncation, streaming indicators, failed-tool prominence inversion, turn summaries, and per-turn expand/collapse — all driven by a pure-function grouping/analysis layer that transforms the existing `ContentBlock[]` into a richer render model consumed by new Vue components.

This is a frontend-only change. No Rust, IPC, or type changes. The existing `ContentBlock` discriminated union in `src/types/chat.ts` is consumed as-is.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| Session Controllers (ADR-014) | Complete | `ChatMessageAssistant` receives `message.blocks` from the controller. No controller changes needed — this is purely a rendering refactor. |
| Paginated Preview | Complete | ChatThread pagination is unaffected; B+ rendering applies identically to paginated and streamed messages. |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Chat type system | `src/types/chat.ts` | `ContentBlock` union, `ToolUseBlock`, `ThinkingBlock` — the data model this feature renders |
| Current assistant rendering | `src/components/ChatMessageAssistant.vue` | Primary component being refactored — block iteration, `shouldRender` filter |
| Current thinking block | `src/components/DetailBlockThinking.vue` | Being replaced by `ThinkingPill.vue` |
| Current tool block | `src/components/DetailBlockToolUse.vue` | Being replaced by `ToolGroup.vue` + `ToolOneliner.vue` |
| Todo badge | `src/components/TodoBadge.vue` | Excluded from tool grouping — task tools continue using this renderer |
| Todo types | `src/types/todo.ts` | `TASK_TOOL_NAMES` set used to route task tools to `TodoBadge` |
| Accessibility standards | `docs/standards/accessibility.md` | ARIA roles, focus management, keyboard navigation, screen reader rules |
| Coding standards | `docs/standards.md` | Component naming, module boundaries, testing conventions |
| Approved prototype | `docs/playground/chat-density.html` | Visual design reference — exact CSS classes, layout, interaction patterns |
| Vue component patterns | `docs/patterns/` | Focus management, ARIA patterns, keyboard navigation composables |

## Technical Approach

### Section 1: Render Model — Block Grouping and Analysis

The core of B+ is a pure-function layer that transforms a flat `ContentBlock[]` into a structured render model. This layer lives in a new utility module (`src/utils/chatDensity.ts`) — no component logic, no reactivity, just data transformation. This makes the grouping algorithm unit-testable in isolation.

**Input:** `ContentBlock[]` (the `message.blocks` array from `ChatMessage`).

**Output:** `RenderBlock[]` — a discriminated union of render-ready elements:

```
type RenderBlock =
  | RenderTextBlock        // pass-through from TextBlock
  | RenderThinkingBlock    // wraps ThinkingBlock with char count
  | RenderToolGroup        // 2+ consecutive tool-use blocks grouped
  | RenderToolSingle       // 1 tool-use block (not part of a consecutive run)
  | RenderErrorBlock       // pass-through from ErrorBlock
  | RenderCompletedBlock   // pass-through from CompletedBlock
  | RenderTodoBlock        // task tool routed to TodoBadge
```

**Grouping algorithm** (`groupBlocks(blocks: ContentBlock[]): RenderBlock[]`):

Single-pass O(n) iteration over `blocks`:

```
for each block:
  if block.type === 'session' -> skip (existing shouldRender filter)
  if block.type === 'text' -> flush any pending tool accumulator, emit RenderTextBlock
  if block.type === 'thinking' -> flush tool accumulator, emit RenderThinkingBlock
  if block.type === 'error' -> flush tool accumulator, emit RenderErrorBlock
  if block.type === 'completed' -> flush tool accumulator, emit RenderCompletedBlock
  if block.type === 'tool-use' AND TASK_TOOL_NAMES.has(block.toolName) -> flush tool accumulator, emit RenderTodoBlock
  if block.type === 'tool-use' (non-task) -> push to tool accumulator

flush tool accumulator at end of loop

flush logic:
  if accumulator.length === 0 -> no-op
  if accumulator.length === 1 -> emit RenderToolSingle
  if accumulator.length >= 2 -> emit RenderToolGroup
```

**Verb map** (`getToolVerb(toolName: string): string`):

A pure function with a static lookup table:

| `toolName` | Verb (header) | Verb (summary) |
|------------|--------------|----------------|
| `Read` | Read | read |
| `Write` | Wrote | wrote |
| `Edit` | Edited | edited |
| `Bash` | Ran | ran |
| `Grep` | Searched | searched |
| `Glob` | Globbed | globbed |
| `WebSearch` | Searched web | searched web |
| `WebFetch` | Fetched | fetched |
| _unknown_ | `toolName` (raw) | `toolName.toLowerCase()` |

The verb map is a plain `Record<string, { header: string; summary: string }>` constant.

**Tool target extraction** (`getToolTarget(block: ToolUseBlock): string`):

Extracts the human-readable target from the tool's input payload:

| `toolName` | Target extraction |
|------------|-------------------|
| `Read` | `input.file_path` |
| `Write` | `input.file_path` |
| `Edit` | `input.file_path` |
| `Bash` | `input.command` (truncated to 60 chars) |
| `Grep` | `input.pattern` |
| `Glob` | `input.pattern` |
| _unknown_ | First string value from `input`, or `toolName` |

All extraction uses safe property access with fallback to the raw `toolName`.

**Group summary generation** (`generateGroupSummary(tools: AnalyzedTool[]): string`):

Counts tools by verb, produces "Read 3 files, edited 1 file, ran 2 commands". Uses the verb map's summary form. The noun is always "file(s)" except for `Bash` which uses "command(s)" and `Grep`/`Glob` which use "pattern(s)".

**Turn summary generation** (`generateTurnSummary(blocks: ContentBlock[]): string | null`):

Counts all non-task `ToolUseBlock`s in the message. Returns `null` if count < 2. Uses the same verb map and noun logic as group summaries.

**Failure detection** (`isToolFailed(block: ToolUseBlock): boolean`):

A pure function with extensible heuristics:

1. If `block.result` is a string containing `"error"` (case-insensitive) in the first 200 chars — potentially failed
2. If result contains patterns matching Bash failures: `"exit code"` followed by a non-zero number, `"FAILED"`, `"error[E"` (Rust compiler), `"Error:"`, `"ENOENT"`, `"Permission denied"`
3. If result is an object with an `error` or `is_error` property
4. Returns `false` for `result === null` (still streaming, not failed)

The heuristics are implemented as an array of predicate functions, making it easy to add new patterns without modifying the core logic:

```
const FAILURE_PREDICATES: Array<(result: unknown) => boolean> = [
  // Each predicate checks one pattern
]
```

**Result analysis** (`analyzeResult(block: ToolUseBlock): ResultAnalysis`):

```
interface ResultAnalysis {
  lineCount: number
  needsTruncation: boolean  // lineCount > TRUNCATION_THRESHOLD
  isSingleLine: boolean     // lineCount <= 1
  displayText: string       // stringified result
}
```

`TRUNCATION_THRESHOLD = 8` (named constant).

**Analyzed tool type** (intermediate, used by components):

```
interface AnalyzedTool {
  block: ToolUseBlock
  verb: string
  target: string
  failed: boolean
  streaming: boolean        // block.result === null
  result: ResultAnalysis
}
```

The `groupBlocks` function returns `RenderBlock[]` where `RenderToolGroup` and `RenderToolSingle` contain pre-analyzed `AnalyzedTool` objects. All expensive computation (verb mapping, target extraction, failure detection, result analysis) happens once during grouping, not during render.

### Section 2: ToolGroup Component

**File:** `src/components/ToolGroup.vue`

Renders a group of 2+ consecutive tool-use blocks as a collapsed summary with expandable one-liners.

**Props:**
- `tools: AnalyzedTool[]` — pre-analyzed tool data from the grouping layer
- `expanded: boolean` — controlled by parent (ChatMessageAssistant manages per-turn expand state)

**Emits:**
- `update:expanded` — toggle group expansion

**Structure:**

```
<div role="group" :aria-label="`Used ${tools.length} tools`">
  <button>  <!-- group header, toggles expanded -->
    <chevron-icon :rotated="expanded" />
    <span>{{ summaryText }}</span>   <!-- "Read 3 files, edited 1 file" -->
    <span>{{ countText }}</span>     <!-- "(5 tools)" or "(5 tools, 1 failed)" -->
  </button>
  <div v-if="expanded">             <!-- v-if, not v-show per NFR-002.2 -->
    <ToolOneliner
      v-for="tool in tools"
      :tool="tool"
      :force-expanded="tool.failed"  <!-- failed tools auto-expand -->
    />
  </div>
</div>
```

**Streaming state:** When any tool in the group has `streaming === true`, the header displays "Using tools... (N so far)" instead of the verb summary. The summary transitions to the static form once all tools have results.

**CSS:** Matches `tool-group` styles from the prototype. Border, surface background, chevron rotation transition.

### Section 3: ToolOneliner Component

**File:** `src/components/ToolOneliner.vue`

Renders a single tool as a one-line summary with expandable detail.

**Props:**
- `tool: AnalyzedTool` — pre-analyzed tool data
- `forceExpanded: boolean` — if true, detail panel is open on mount (for failed tools)
- `standalone: boolean` — if true, applies no left-indent (renders outside a group)

**Internal state:**
- `detailExpanded: Ref<boolean>` — initialized from `forceExpanded`

**Structure:**

```
<div :class="{ 'tool-oneliner--failed': tool.failed }">
  <!-- One-liner row (always visible) -->
  <button role="button" :aria-expanded="detailExpanded" @click="toggle">
    <span class="verb">{{ tool.verb }}</span>
    <span class="target">{{ tool.target }}</span>
    <span v-if="tool.result.isSingleLine" class="inline-result">{{ singleLinePreview }}</span>
    <span class="status">{{ tool.failed ? 'FAIL' : checkmark }}</span>
  </button>

  <!-- Detail panel (conditionally rendered) -->
  <div v-if="detailExpanded">
    <ResultTruncated
      v-if="tool.result.needsTruncation && !tool.failed"
      :text="tool.result.displayText"
      :line-count="tool.result.lineCount"
    />
    <pre v-else>{{ tool.result.displayText }}</pre>
  </div>
</div>
```

**Streaming state:** When `tool.streaming === true`, the one-liner row is replaced by a `StreamingPill` component. When the result arrives (reactive prop change), the pill transitions to the one-liner.

**Failed tool behavior:** `forceExpanded` defaults the detail panel open. The `--failed` modifier adds `--danger-bg` background, `--danger` left border, and red verb/result text. Failed tools auto-expand their detail even within a group (R-003.4).

**Single-line inline result** (R-004.4): When `tool.result.isSingleLine`, the result text is shown inline on the one-liner row after the target, eliminating the need to expand. The detail panel is still expandable for the full input JSON.

**Keyboard:** The one-liner button is natively focusable. Enter/Space toggles detail. Focus-visible outline per accessibility standards.

### Section 4: ThinkingPill Component

**File:** `src/components/ThinkingPill.vue`

Replaces `DetailBlockThinking.vue`. Renders a `ThinkingBlock` as a compact inline pill.

**Props:**
- `block: ThinkingBlock`
- `expanded: boolean` — controlled by parent for per-turn expand/collapse

**Emits:**
- `update:expanded`

**Structure:**

```
<div>
  <button
    class="thinking-pill"
    :aria-expanded="expanded"
    :aria-controls="contentId"
    @click="emit('update:expanded', !expanded)"
  >
    <span class="icon">triangleRight</span>
    Thinking
    <span class="chars">({{ formattedChars }} chars)</span>
  </button>
  <div v-if="expanded" :id="contentId" role="region">
    <pre>{{ block.content }}</pre>
  </div>
</div>
```

**Character count formatting:** `block.content.length.toLocaleString()` — locale-aware separators (e.g., "2,847").

**CSS:** Matches `thinking-pill` styles from the prototype. Inline-flex, `--accent` color, `--surface` background, hover darkens.

### Section 5: StreamingPill Component

**File:** `src/components/StreamingPill.vue`

Renders an in-progress tool invocation as an animated pill.

**Props:**
- `tool: AnalyzedTool` — must have `streaming === true`

**Structure:**

```
<div class="streaming-pill" aria-live="polite">
  <span class="streaming-pill__dot" />
  {{ tool.verb }} {{ tool.target }}...
</div>
```

**Animation:** CSS `@keyframes pulse` — opacity oscillation on the dot (0.4 to 1.0 over 1.2s). No JS animation loops. Respects `prefers-reduced-motion: reduce` by disabling the animation.

```css
@keyframes pulse {
  0%, 100% { opacity: 0.4; }
  50% { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .streaming-pill__dot { animation: none; opacity: 1; }
}
```

**CSS:** Matches prototype. `--warning-bg` background, `--warning` text, `hsl(38, 40%, 25%)` border.

### Section 6: TurnSummary Component

**File:** `src/components/TurnSummary.vue`

Renders a one-line "what changed" summary for multi-tool assistant turns, plus the per-turn expand/collapse toggle.

**Props:**
- `summary: string` — pre-generated by `generateTurnSummary()`
- `hasFailures: boolean` — if true, adds a failure count indicator
- `failureCount: number`
- `allExpanded: boolean` — controls the toggle button label

**Emits:**
- `toggle-all` — parent handles expand-all / collapse-all

**Structure:**

```
<div class="turn-summary">
  <span v-for="(stat, i) in stats">
    <span v-if="i > 0" class="dot" />
    {{ stat }}
  </span>
  <span v-if="hasFailures" class="danger">
    warningIcon {{ failureCount }} failed
  </span>
  <button
    class="expand-btn"
    :aria-label="allExpanded ? 'Collapse all details' : 'Expand all details'"
    @click="emit('toggle-all')"
  >
    {{ allExpanded ? 'Collapse all' : 'Expand all' }}
  </button>
</div>
```

**CSS:** Matches `turn-summary` styles from the prototype. Muted color, flex layout, dot separators.

### Section 7: ResultTruncated Component

**File:** `src/components/ResultTruncated.vue`

Renders a long tool result with gradient fade and "Show all" expansion.

**Props:**
- `text: string` — the full result text
- `lineCount: number`

**Internal state:**
- `expanded: Ref<boolean>` — local, defaults `false`

**Structure:**

```
<div>
  <div :class="['result-truncated', { expanded }]">
    <pre>{{ text }}</pre>
    <div v-if="!expanded" class="result-truncated__fade" />
  </div>
  <button
    v-if="!expanded"
    class="result-truncated__toggle"
    @click.stop="expanded = true"
  >
    Show all ({{ lineCount }} lines)
  </button>
</div>
```

**Truncation mechanism** (NFR-002.3): CSS `max-height: calc(1.5em * 8 + 1rem)` with `overflow: hidden`. No JS line counting on render — line count was pre-computed in the analysis layer. The gradient fade is an absolutely-positioned `linear-gradient(transparent, var(--base))` overlay.

When `expanded`, `max-height: none` removes the constraint. The "Show all" button disappears. There is no "collapse" action on truncated results — once expanded, they stay expanded (matching the prototype behavior). The per-turn "Collapse all" toggle resets this state.

### Section 8: ChatMessageAssistant Refactor

**File:** `src/components/ChatMessageAssistant.vue` (modify)

The existing component iterates over `message.blocks` with a `v-for` and routes each block to its renderer. The refactored version:

1. Computes `renderBlocks` from `groupBlocks(message.blocks)` using a computed property
2. Computes `turnSummary` from `generateTurnSummary(message.blocks)` using a computed property
3. Manages per-turn expand/collapse state (`allExpanded: Ref<boolean>`)
4. Manages individual expansion state for tool groups and thinking pills via a `Map<number, boolean>` keyed by render block index

**Per-turn expand/collapse logic:**

- `allExpanded` defaults to `false`
- Toggle sets `allExpanded = !allExpanded`
- When `allExpanded` becomes `true`: every tool group, thinking pill, and truncated result in the message expands
- When `allExpanded` becomes `false`: everything collapses to default density (failed tools remain auto-expanded per R-003)
- Individual expand/collapse actions on child components update the local map but do NOT affect `allExpanded` — the toggle is a "set all" operation, not a "track all" synchronization

**Data flow:**

```
message.blocks (ContentBlock[])
  |
  v
groupBlocks() -- pure function, computed
  |
  v
RenderBlock[] -- render model
  |
  +-- RenderTextBlock --> markdown-body div (unchanged)
  +-- RenderThinkingBlock --> ThinkingPill
  +-- RenderToolGroup --> ToolGroup (contains ToolOneliners)
  +-- RenderToolSingle --> ToolOneliner (standalone)
  +-- RenderErrorBlock --> error div (unchanged)
  +-- RenderCompletedBlock --> completed div (unchanged)
  +-- RenderTodoBlock --> TodoBadge (unchanged)
```

The existing `renderTextBlock`, `formatTokens`, `formatDuration` functions remain. The `shouldRender` function is removed (filtering now happens inside `groupBlocks`).

### Section 9: Streaming Integration

Streaming tools arrive as `ToolUseBlock` with `result === null`. The grouping layer marks these as `streaming: true` in `AnalyzedTool`. Components react to this:

**ToolOneliner:** When `tool.streaming`, renders `StreamingPill` instead of the one-liner row. When `result` becomes non-null (reactive prop change from parent re-computing `groupBlocks`), the `StreamingPill` is replaced by the static one-liner. This is a natural Vue reactivity transition — `groupBlocks` is a computed property that re-runs when `message.blocks` changes.

**ToolGroup header:** When any tool in the group has `streaming === true`:
- Header text: "Using tools... (N so far)" where N = `tools.length`
- When all tools complete, header transitions to the verb summary

**No special transition animation** between streaming and completed states — the reactivity swap is instant. The streaming pill's pulse animation provides the visual cue during the active phase.

### Section 10: Accessibility

**ToolGroup:**
- Container: `role="group"`, `aria-label="Used N tools"`
- Header button: `aria-expanded` tracks group open/close state
- Keyboard: native `<button>` for header, Tab navigates between header and child one-liners

**ToolOneliner:**
- Row: `role="button"`, `tabindex="0"`, `aria-expanded` tracks detail open/close
- Keyboard: Enter/Space toggles detail panel
- Focus-visible: `outline: 2px solid var(--info); outline-offset: 2px`

**ThinkingPill:**
- Button: `aria-expanded`, `aria-controls` pointing to content region ID
- Content: `role="region"` when expanded
- Keyboard: native `<button>`, Enter/Space toggles

**StreamingPill:**
- Container: `aria-live="polite"` announces tool completion to screen readers
- When result arrives and the pill transitions to a one-liner, the screen reader announces the new content

**TurnSummary expand toggle:**
- `aria-label`: "Expand all details" / "Collapse all details" (dynamic)
- Keyboard: native `<button>`, Enter/Space

**ResultTruncated:**
- "Show all" button: native `<button>`, keyboard accessible
- Focus-visible outline

**Reduced motion:**
- `@media (prefers-reduced-motion: reduce)`: streaming pill dot animation disabled, chevron rotation instant
- All transitions use `var(--transition-fast)` which should be set to `0ms` under reduced motion (or the components explicitly override)

**Color independence** (NFR-001.6):
- Failed tools: red border + red text + auto-expand (3 signals, not color alone)
- Streaming tools: pulsing dot + "..." suffix + warning background (animation + text + color)
- Status indicators: checkmark/FAIL text + color

### Section 11: Removed Components

`DetailBlockThinking.vue` and `DetailBlockToolUse.vue` are no longer imported by any component after this change. They should be deleted to avoid dead code. No other component in the codebase imports them (verified by checking the existing imports — only `ChatMessageAssistant.vue` uses them).

## File Inventory

| File | Action | Est. Lines | Description |
|------|--------|-----------|-------------|
| `src/utils/chatDensity.ts` | Create | ~220 | Pure-function grouping layer: `groupBlocks`, verb map, target extraction, failure detection, result analysis, turn summary generation |
| `src/utils/chatDensity.spec.ts` | Create | ~350 | Unit tests for all pure functions: grouping, verb map, failure detection, result analysis, turn summary |
| `src/components/ToolGroup.vue` | Create | ~120 | Grouped tools with collapsed summary header, expandable one-liners |
| `src/components/ToolGroup.spec.ts` | Create | ~100 | Component tests: collapse/expand, nested one-liner expansion, keyboard, streaming header |
| `src/components/ToolOneliner.vue` | Create | ~130 | Single tool one-liner with expandable detail, failure styling, streaming pill swap |
| `src/components/ToolOneliner.spec.ts` | Create | ~120 | Component tests: expand/collapse, failed auto-expand, inline single-line result, streaming state |
| `src/components/ThinkingPill.vue` | Create | ~80 | Compact thinking indicator with char count, expandable content |
| `src/components/ThinkingPill.spec.ts` | Create | ~60 | Component tests: pill render, char count formatting, expand/collapse, ARIA |
| `src/components/StreamingPill.vue` | Create | ~50 | Animated in-progress tool indicator |
| `src/components/StreamingPill.spec.ts` | Create | ~40 | Component tests: renders verb+target, has pulse dot, aria-live |
| `src/components/TurnSummary.vue` | Create | ~70 | Turn stat line with expand-all toggle |
| `src/components/TurnSummary.spec.ts` | Create | ~60 | Component tests: stat rendering, failure indicator, toggle emit |
| `src/components/ResultTruncated.vue` | Create | ~70 | Gradient-fade truncation with "Show all" expand |
| `src/components/ResultTruncated.spec.ts` | Create | ~50 | Component tests: truncation, expand, line count display |
| `src/components/ChatMessageAssistant.vue` | Modify | ~160 (rewrite) | Orchestrate new render model: computed groupBlocks, turn summary, per-turn expand state, route to new components |
| `src/components/DetailBlockThinking.vue` | Delete | -77 | Replaced by ThinkingPill |
| `src/components/DetailBlockToolUse.vue` | Delete | -121 | Replaced by ToolGroup + ToolOneliner |

**Total new:** ~1,680 lines (including tests)
**Total removed:** ~198 lines
**Net delta:** ~+1,482 lines

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Grouping layer location | `src/utils/chatDensity.ts` (pure functions) | Inside component, composable, store | Pure functions are trivially testable, memoizable, and have zero coupling to Vue reactivity. A composable would add unnecessary reactive overhead for what is a stateless transformation. |
| 2 | Render model approach | Discriminated union `RenderBlock[]` | Annotate `ContentBlock` in-place, parallel metadata array | A separate render model keeps the source type clean and makes the component template straightforward — one `v-for` with type discrimination. Annotating in-place would require augmenting the shared type. |
| 3 | Per-turn state management | Local `Ref` + `Map` in ChatMessageAssistant | Pinia store, provide/inject, event bus | Expand/collapse state is ephemeral, per-message, and UI-only. A store would be overkill. Local state in the message component is the simplest correct approach. |
| 4 | Failure detection approach | Array of predicate functions | Single regex, config file, backend analysis | Predicate array is extensible without modifying core logic. Backend analysis would require IPC changes (out of scope). A single regex is too fragile for diverse tool outputs. |
| 5 | Result truncation mechanism | CSS `max-height` + gradient overlay | JS line clamping, virtual scroll, `<details>` | CSS truncation is zero-JS-cost on render (NFR-002.3). Line count is pre-computed once in the analysis layer, not on every render. JS clamping would require layout measurement. |
| 6 | Streaming pill as separate component | Dedicated `StreamingPill.vue` | Conditional render inside ToolOneliner | Separation of concerns — streaming has distinct ARIA needs (`aria-live`), distinct styling (warning palette), and a distinct animation. A separate component keeps ToolOneliner focused on completed tools. |
| 7 | Delete vs deprecate old components | Delete `DetailBlockThinking.vue` and `DetailBlockToolUse.vue` | Keep with deprecation notice, extract shared styles | No other component imports them. Dead code has zero value and creates confusion. Clean delete. |
| 8 | Expand-all behavior | "Set all" operation, not synchronized tracking | Track individual states and compute `allExpanded` | Tracking every child's state to derive a synchronized toggle creates complexity (what if 4/5 are expanded — is toggle "expand" or "collapse"?). Set-all is simpler and matches user intent: "show me everything" or "collapse everything." |

## Open Questions

_None — all decisions were resolved during the UX expert review session._
