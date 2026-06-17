# Tasks: Chat Density B+ (Smart Collapse)

Progress: 12/12 tasks complete (46 SP / 46 SP)

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Foundation

### T-001: Create `chatDensity.ts` — grouping logic, verb map, failure detection, result analysis
- **Status:** [x]
- **Files:** `src/utils/chatDensity.ts` (create)
- **Requirements:** R-001.1, R-001.2, R-001.5, R-001.6, R-001.7, R-003.1, R-003.5, R-004.1, R-004.4, R-004.5, R-005.1, R-005.2, R-005.3, R-005.4, R-NFR-002.1, R-NFR-002.5
- **Effort:** 8 (complex)
- **Details:**
  Create `src/utils/chatDensity.ts` — a pure-function utility module with zero Vue/component dependencies. This is the brain of the entire feature and must be testable in isolation.

  Implement the following:

  1. **Types** — `RenderBlock` discriminated union (`RenderTextBlock`, `RenderThinkingBlock`, `RenderToolGroup`, `RenderToolSingle`, `RenderErrorBlock`, `RenderCompletedBlock`, `RenderTodoBlock`), `AnalyzedTool` interface (block, verb, target, failed, streaming, result), `ResultAnalysis` interface (lineCount, needsTruncation, isSingleLine, displayText)
  2. **`TRUNCATION_THRESHOLD = 8`** — named constant, not a magic number (R-004.5)
  3. **`VERB_MAP`** — `Record<string, { header: string; summary: string }>` covering Read, Write, Edit, Bash, Grep, Glob, WebSearch, WebFetch (R-001.7). Unknown tools fall back to raw `toolName`
  4. **`getToolVerb(toolName: string): { header: string; summary: string }`** — looks up verb map with fallback
  5. **`getToolTarget(block: ToolUseBlock): string`** — extracts human-readable target from tool input. Read/Write/Edit → `input.file_path`, Bash → `input.command` (truncated to 60 chars), Grep/Glob → `input.pattern`, unknown → first string value from input or raw toolName. Safe property access throughout
  6. **`FAILURE_PREDICATES: Array<(result: unknown) => boolean>`** — extensible array of heuristics: error keyword in first 200 chars (case-insensitive), Bash exit code non-zero, "FAILED", "error[E", "Error:", "ENOENT", "Permission denied", object with `error`/`is_error` property. Returns `false` for `result === null` (R-003.1, R-003.5)
  7. **`isToolFailed(block: ToolUseBlock): boolean`** — runs predicates
  8. **`analyzeResult(block: ToolUseBlock): ResultAnalysis`** — stringifies result, counts lines, determines needsTruncation and isSingleLine
  9. **`analyzeTool(block: ToolUseBlock): AnalyzedTool`** — composes verb, target, failed, streaming, result analysis into a single object. All expensive computation happens here, once
  10. **`groupBlocks(blocks: ContentBlock[]): RenderBlock[]`** — single-pass O(n) grouping algorithm per design Section 1. Skips `session` blocks, flushes tool accumulator on non-tool blocks, emits `RenderToolGroup` for 2+ consecutive tools and `RenderToolSingle` for isolated tools. Routes task tools (via `TASK_TOOL_NAMES`) to `RenderTodoBlock`. Each `RenderToolGroup`/`RenderToolSingle` contains pre-analyzed `AnalyzedTool` objects
  11. **`generateGroupSummary(tools: AnalyzedTool[]): string`** — counts by verb, produces "Read 3 files, edited 1 file, ran 2 commands". Noun is "file(s)" except Bash → "command(s)", Grep/Glob → "pattern(s)"
  12. **`generateTurnSummary(blocks: ContentBlock[]): string | null`** — counts all non-task `ToolUseBlock`s, returns `null` if < 2, uses same verb/noun logic as group summary

  Import `TASK_TOOL_NAMES` from `@/types/todo`. Import `ContentBlock`, `ToolUseBlock`, `ThinkingBlock` etc. from `@/types/chat`.

  All functions are pure (no side effects, no reactivity) and suitable for memoization (R-NFR-002.5).
- **Done when:** Module exports all types and functions listed above, `bun run type-check` passes, all functions are pure with no Vue/component imports
- **Depends on:** None

### T-002: Unit tests for `chatDensity.ts`
- **Status:** [x]
- **Files:** `src/utils/chatDensity.spec.ts` (create)
- **Requirements:** (testing — covers all R-001, R-003, R-004, R-005 logic)
- **Effort:** 5 (large)
- **Details:**
  Create `src/utils/chatDensity.spec.ts` — co-located unit tests for the pure-function grouping layer.

  Test suites:

  1. **`groupBlocks`:**
     - Empty blocks → empty result
     - Single text block → `RenderTextBlock`
     - Single thinking block → `RenderThinkingBlock` with char count
     - Single tool block → `RenderToolSingle` (not grouped)
     - 2 consecutive tool blocks → `RenderToolGroup` with 2 analyzed tools
     - 5 consecutive tool blocks → single `RenderToolGroup`
     - Tool blocks separated by text → 2 separate groups/singles
     - Task tool (`TASK_TOOL_NAMES`) → `RenderTodoBlock`, not included in adjacent tool group
     - Session blocks filtered out
     - Error block → `RenderErrorBlock` pass-through
     - Completed block → `RenderCompletedBlock` pass-through
     - Mixed block sequence preserves order (R-008.5)
     - Tool accumulator flushed at end of blocks array

  2. **`getToolVerb`:**
     - All 8 known tool names map to correct header/summary verbs
     - Unknown tool name falls back to raw name

  3. **`getToolTarget`:**
     - Read/Write/Edit → extracts `file_path`
     - Bash → extracts `command`, truncates at 60 chars
     - Grep/Glob → extracts `pattern`
     - Unknown tool → first string value from input
     - Missing input fields → falls back gracefully

  4. **`isToolFailed` / failure predicates:**
     - Result with "error" in first 200 chars → true
     - Result with non-zero exit code → true
     - Result with "FAILED", "ENOENT", "Permission denied" → true
     - Result with "error[E" (Rust compiler) → true
     - Clean result → false
     - `null` result (streaming) → false
     - Object with `is_error: true` → true
     - Object with `error` property → true

  5. **`analyzeResult`:**
     - Single line result → `isSingleLine: true`, `needsTruncation: false`
     - 8-line result → `needsTruncation: false` (threshold is >8)
     - 9-line result → `needsTruncation: true`
     - Null result (streaming) → empty displayText, lineCount 0

  6. **`generateGroupSummary`:**
     - 3 Read tools → "Read 3 files"
     - Mixed Read + Edit + Bash → "Read 2 files, edited 1 file, ran 1 command"
     - Single tool → "Read 1 file"
     - Pluralization: "1 file" vs "2 files", "1 command" vs "3 commands"

  7. **`generateTurnSummary`:**
     - 0 tools → `null`
     - 1 tool → `null`
     - 2+ tools → summary string
     - Task tools excluded from count
     - Mixed tool types counted correctly

  Add `makeToolUseBlock()`, `makeTextBlock()`, `makeThinkingBlock()`, `makeErrorBlock()`, `makeCompletedBlock()` factories to `src/test/factories.ts` for reuse across T-002, T-011, and T-012.

  Estimated: 35-45 test cases.
- **Done when:** All test cases pass, `bun run test -- chatDensity` green
- **Depends on:** T-001

## Leaf Components

### T-003: Create `StreamingPill.vue`
- **Status:** [x]
- **Files:** `src/components/StreamingPill.vue` (create)
- **Requirements:** R-007.1, R-007.2, R-007.5, R-NFR-001.4, R-NFR-003.1, R-NFR-003.3
- **Effort:** 2 (small)
- **Details:**
  Create `src/components/StreamingPill.vue` — the simplest new component, an animated indicator for in-progress tool invocations.

  - **Props:** `tool: AnalyzedTool` (must have `streaming === true`)
  - **Template:** `<div class="streaming-pill" aria-live="polite">` containing a pulsing dot span (`.streaming-pill__dot`) and text `{{ tool.verb }} {{ tool.target }}...`
  - **CSS:** `--warning-bg` background, `--warning` text color, `hsl(38, 40%, 25%)` border. `@keyframes pulse` on the dot (opacity 0.4→1.0→0.4 over 1.2s). `@media (prefers-reduced-motion: reduce)` disables animation (R-NFR-003.3). Match prototype styles from `docs/playground/chat-density.html`
  - **Accessibility:** `aria-live="polite"` on container so screen readers announce tool completion when the pill transitions to a one-liner (R-NFR-001.4)
  - Import `AnalyzedTool` type from `@/utils/chatDensity`
- **Done when:** Component renders verb + target with animated dot, uses warning palette, reduced-motion disables animation, `aria-live` attribute present
- **Depends on:** T-001 (for `AnalyzedTool` type)

### T-004: Create `ThinkingPill.vue`
- **Status:** [x]
- **Files:** `src/components/ThinkingPill.vue` (create)
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4, R-NFR-001.1, R-NFR-001.2, R-NFR-001.5, R-NFR-003.2
- **Effort:** 3 (medium)
- **Details:**
  Create `src/components/ThinkingPill.vue` — replaces `DetailBlockThinking.vue` with a compact pill.

  - **Props:** `block: ThinkingBlock`, `expanded: boolean` (v-model pattern via `update:expanded` emit)
  - **Emits:** `update:expanded`
  - **Template:** Button pill showing "Thinking (N chars)" where N = `block.content.length.toLocaleString()` for locale-aware formatting. Chevron icon that rotates when expanded (R-NFR-003.2, use `var(--transition-fast)`). `v-if="expanded"` renders content region below pill (v-if, not v-show per NFR-002.2)
  - **Accessibility:** `aria-expanded` on button (R-NFR-001.2), `aria-controls` pointing to content region ID, content div has `role="region"`. Button is native `<button>` for keyboard access (R-NFR-001.1). `:focus-visible` outline (R-NFR-001.5)
  - **CSS:** Inline-flex, `--accent` color, `--surface` background, hover darkens. Match `thinking-pill` styles from prototype. Chevron rotation transition respects `prefers-reduced-motion`
  - Import `ThinkingBlock` from `@/types/chat`
- **Done when:** Pill renders with formatted char count, click toggles expanded content, ARIA attributes present, keyboard accessible, chevron animates
- **Depends on:** None

### T-005: Create `ResultTruncated.vue`
- **Status:** [x]
- **Files:** `src/components/ResultTruncated.vue` (create)
- **Requirements:** R-004.1, R-004.2, R-004.3, R-NFR-002.3
- **Effort:** 2 (small)
- **Details:**
  Create `src/components/ResultTruncated.vue` — gradient-fade truncation with "Show all" expansion.

  - **Props:** `text: string`, `lineCount: number`
  - **Internal state:** `expanded: Ref<boolean>` (local, defaults `false`)
  - **Template:** Pre-formatted text inside a container with conditional CSS class. When not expanded: `max-height: calc(1.5em * 8 + 1rem)` with `overflow: hidden` (R-NFR-002.3 — CSS-based, no JS line counting on render). Gradient fade overlay (absolutely-positioned `linear-gradient(transparent, var(--base))`). "Show all (N lines)" button below truncated content. When expanded: `max-height: none`, no fade, no button
  - **Behavior:** Once expanded, stays expanded (no collapse action). The per-turn "Collapse all" toggle in the parent resets this state by remounting the component
  - **CSS:** Match `result-truncated` prototype styles. "Show all" button is a native `<button>` with `:focus-visible` outline
  - **Click handling:** `@click.stop` on "Show all" to prevent bubbling to parent one-liner toggle
- **Done when:** Long text truncates at 8 lines with gradient, "Show all" button expands fully, button shows line count, no JS line measurement on render
- **Depends on:** None

### T-006: Create `TurnSummary.vue`
- **Status:** [x]
- **Files:** `src/components/TurnSummary.vue` (create)
- **Requirements:** R-005.1, R-005.2, R-005.3, R-005.4, R-006.1, R-006.2, R-006.3, R-006.4, R-NFR-001.5, R-NFR-001.7
- **Effort:** 3 (medium)
- **Details:**
  Create `src/components/TurnSummary.vue` — one-line "what changed" summary + per-turn expand/collapse toggle.

  - **Props:** `summary: string` (pre-generated by `generateTurnSummary()`), `hasFailures: boolean`, `failureCount: number`, `allExpanded: boolean`
  - **Emits:** `toggle-all`
  - **Template:** Flex row with: stat segments separated by dot dividers (split summary on ", "), optional failure count badge in `--danger` color (warning icon + "N failed"), and an expand/collapse toggle button
  - **Toggle button:** Text "Expand all" / "Collapse all" based on `allExpanded` prop. `aria-label` = "Expand all details" / "Collapse all details" (R-NFR-001.7). Native `<button>` for keyboard access (R-006.4). `:focus-visible` outline
  - **Conditional rendering:** Only rendered when `summary` is non-null (messages with <2 tools don't show it, per R-005.4)
  - **CSS:** Match `turn-summary` prototype styles. Muted text color, flex layout, dot separators between stats
- **Done when:** Summary line renders with dot-separated stats, failure badge shows when applicable, toggle button emits correctly, accessible labels present
- **Depends on:** None

## Composite Components

### T-007: Create `ToolOneliner.vue`
- **Status:** [x]
- **Files:** `src/components/ToolOneliner.vue` (create)
- **Requirements:** R-001.3, R-001.4, R-003.1, R-003.2, R-003.3, R-003.4, R-004.1, R-004.4, R-007.1, R-007.3, R-NFR-001.1, R-NFR-001.2, R-NFR-001.5, R-NFR-002.2
- **Effort:** 5 (large)
- **Details:**
  Create `src/components/ToolOneliner.vue` — a single tool rendered as a one-line summary with expandable detail.

  - **Props:** `tool: AnalyzedTool`, `forceExpanded: boolean` (for failed tools), `standalone: boolean` (no indent when outside a group)
  - **Internal state:** `detailExpanded: Ref<boolean>` initialized from `forceExpanded`
  - **One-liner row (always visible):** Native `<button>` with `aria-expanded`, showing verb, target, optional single-line inline result (R-004.4 — when `tool.result.isSingleLine`, show result text inline, no expand needed), and status indicator (checkmark for success, "FAIL" text for failure)
  - **Streaming state:** When `tool.streaming === true`, replace the one-liner row with `<StreamingPill :tool="tool" />`. When result arrives (reactive prop change), pill transitions to one-liner (R-007.3)
  - **Detail panel (`v-if`, not `v-show` per NFR-002.2):** When expanded, shows:
    - `<ResultTruncated>` for long non-failed results (R-004.1)
    - `<pre>` with full result text for failed tools or short results
  - **Failed tool styling (R-003.2, R-003.3):** `--failed` CSS modifier adds `--danger-bg` background, `--danger` left border, red verb/result text. `forceExpanded` defaults detail panel open (R-003.4)
  - **Keyboard:** Native button is focusable, Enter/Space toggles detail. `:focus-visible` outline (R-NFR-001.5)
  - Import `StreamingPill` and `ResultTruncated` components, `AnalyzedTool` type from `@/utils/chatDensity`
- **Done when:** One-liner shows verb + target, click expands detail, failed tools auto-expand with danger styling, streaming tools show pill, single-line results inline, keyboard accessible
- **Depends on:** T-001, T-003, T-005

### T-008: Create `ToolGroup.vue`
- **Status:** [x]
- **Files:** `src/components/ToolGroup.vue` (create)
- **Requirements:** R-001.1, R-001.2, R-001.3, R-003.4, R-007.4, R-NFR-001.3, R-NFR-002.2
- **Effort:** 5 (large)
- **Details:**
  Create `src/components/ToolGroup.vue` — renders 2+ consecutive tool-use blocks as a collapsed group.

  - **Props:** `tools: AnalyzedTool[]`, `expanded: boolean` (v-model via `update:expanded`)
  - **Emits:** `update:expanded`
  - **Group header (always visible):** Native `<button>` with `aria-expanded`. Shows chevron icon (rotates on expand, `var(--transition-fast)`), verb summary text from `generateGroupSummary(tools)`, and tool count badge "(N tools)" or "(N tools, M failed)" when failures present
  - **Streaming header:** When any tool has `streaming === true`, header shows "Using tools... (N so far)" instead of verb summary (R-007.4). Transitions to static summary when all tools have results
  - **Expanded content (`v-if` per NFR-002.2):** `<ToolOneliner>` for each tool. Failed tools get `:force-expanded="true"` so they auto-expand within the group while successful siblings stay collapsed (R-003.4)
  - **Accessibility:** Container has `role="group"` with `aria-label="Used N tools"` (R-NFR-001.3). Header button has `aria-expanded`
  - **CSS:** Match `tool-group` prototype styles. Border, `--surface` background, chevron rotation transition. Reduced-motion: instant transition
  - Import `ToolOneliner`, `generateGroupSummary` from `@/utils/chatDensity`, `AnalyzedTool` type
- **Done when:** Group renders with verb summary header, click expands to show one-liners, failed tools auto-expand, streaming state shows active header, ARIA roles present
- **Depends on:** T-001, T-007

## Orchestrator Rewrite

### T-009: Rewrite `ChatMessageAssistant.vue` to use density components
- **Status:** [x]
- **Files:** `src/components/ChatMessageAssistant.vue` (modify — full rewrite)
- **Requirements:** R-006.1, R-006.2, R-006.3, R-006.4, R-006.5, R-008.1, R-008.2, R-008.3, R-008.4, R-008.5, R-NFR-002.4
- **Effort:** 5 (large)
- **Details:**
  Rewrite `ChatMessageAssistant.vue` to use the new render model and density components. The existing block-by-block `v-for` with inline type checks is replaced by a computed `renderBlocks` array and clean component routing.

  1. **Computed properties:**
     - `renderBlocks = computed(() => groupBlocks(message.blocks))` — transforms flat blocks into render model
     - `turnSummary = computed(() => generateTurnSummary(message.blocks))` — generates summary line, null if <2 tools
     - `failureCount = computed(() => ...)` — count of failed tools across all render blocks
  2. **Per-turn expand/collapse state:**
     - `allExpanded: Ref<boolean>` defaults `false`
     - `expansionMap: Ref<Map<number, boolean>>` keyed by render block index — tracks individual expand/collapse state for tool groups and thinking pills
     - `toggleAll()`: flips `allExpanded`, resets `expansionMap` to match
     - Individual toggles update `expansionMap` only, do NOT sync back to `allExpanded` (R-006.5)
  3. **Template routing (v-for over renderBlocks):**
     - `RenderTextBlock` → `<div class="markdown-body" v-html="renderTextBlock(block.block)">` (R-008.1, unchanged)
     - `RenderThinkingBlock` → `<ThinkingPill :block :expanded @update:expanded>`
     - `RenderToolGroup` → `<ToolGroup :tools :expanded @update:expanded>`
     - `RenderToolSingle` → `<ToolOneliner :tool standalone>`
     - `RenderErrorBlock` → existing error div (R-008.2, unchanged)
     - `RenderCompletedBlock` → existing completed div (R-008.3, unchanged)
     - `RenderTodoBlock` → `<TodoBadge :block>` (unchanged)
  4. **Turn summary:** `<TurnSummary v-if="turnSummary" :summary :hasFailures :failureCount :allExpanded @toggle-all="toggleAll" />`
  5. **Remove:** `shouldRender` function (filtering now inside `groupBlocks`), imports of `DetailBlockThinking` and `DetailBlockToolUse`
  6. **Keep:** `renderTextBlock`, `formatTokens`, `formatDuration` helper functions, existing error/completed block markup and styles
  7. **ResultTruncated reset:** When `toggleAll()` collapses, force remount of ResultTruncated instances (e.g., via `:key` bound to a reset counter) or pass expanded state as a prop. Without this, ResultTruncated's local state won't reset on "Collapse all."

  Import new components: `ThinkingPill`, `ToolGroup`, `ToolOneliner`, `TurnSummary`, `TodoBadge`. Import `groupBlocks`, `generateTurnSummary` from `@/utils/chatDensity`.
- **Done when:** Assistant messages render using new density components, turn summary appears for multi-tool messages, per-turn expand/collapse works, text/error/completed blocks render identically to before, `shouldRender` removed, old detail block imports removed
- **Depends on:** T-001, T-004, T-005, T-006, T-007, T-008

## Cleanup

### T-010: Delete old detail block components
- **Status:** [x]
- **Files:** `src/components/DetailBlockThinking.vue` (delete), `src/components/DetailBlockToolUse.vue` (delete)
- **Requirements:** (cleanup — no other component imports these after T-009)
- **Effort:** 1 (trivial)
- **Details:**
  Delete the two replaced components:
  - `src/components/DetailBlockThinking.vue` (~77 lines) — replaced by `ThinkingPill.vue`
  - `src/components/DetailBlockToolUse.vue` (~121 lines) — replaced by `ToolGroup.vue` + `ToolOneliner.vue`

  Verify no remaining imports exist:
  - Grep for `DetailBlockThinking` across entire `src/` — must return zero results
  - Grep for `DetailBlockToolUse` across entire `src/` — must return zero results

  These files are only imported by `ChatMessageAssistant.vue`, which was rewritten in T-009 to use the new components.
- **Done when:** Both files deleted, zero imports remain in codebase, `bun run type-check` passes
- **Depends on:** T-009

## Testing

### T-011: Component tests for all new components
- **Status:** [x]
- **Files:** `src/components/StreamingPill.spec.ts` (create), `src/components/ThinkingPill.spec.ts` (create), `src/components/ResultTruncated.spec.ts` (create), `src/components/TurnSummary.spec.ts` (create), `src/components/ToolOneliner.spec.ts` (create), `src/components/ToolGroup.spec.ts` (create)
- **Requirements:** (testing — covers all component-level acceptance criteria)
- **Effort:** 5 (large)
- **Details:**
  Create co-located component tests for each new Vue component using Vitest + Vue Test Utils.

  **StreamingPill.spec.ts** (~40 lines):
  - Renders verb + target text from AnalyzedTool
  - Contains pulsing dot element (`.streaming-pill__dot`)
  - Has `aria-live="polite"` attribute

  **ThinkingPill.spec.ts** (~60 lines):
  - Renders "Thinking" with formatted char count (locale separators)
  - Click toggles expanded content (emits `update:expanded`)
  - Content hidden when `expanded=false` (not in DOM — v-if)
  - `aria-expanded` attribute updates with state
  - `aria-controls` points to content region ID

  **ResultTruncated.spec.ts** (~50 lines):
  - Renders truncated view with gradient fade when text exceeds threshold
  - "Show all (N lines)" button shows correct line count
  - Click "Show all" expands full text, button disappears
  - Expanded state is one-way (no collapse button)

  **TurnSummary.spec.ts** (~60 lines):
  - Renders summary text with dot separators
  - Shows failure badge when `hasFailures=true`
  - Toggle button shows "Expand all" / "Collapse all" based on `allExpanded`
  - Toggle button emits `toggle-all` on click
  - `aria-label` updates dynamically

  **ToolOneliner.spec.ts** (~120 lines):
  - Renders verb + target for a completed tool
  - Click toggles detail panel
  - `forceExpanded=true` opens detail on mount
  - Failed tool has danger styling classes
  - Single-line result shown inline (no expand needed)
  - Streaming tool renders StreamingPill instead of one-liner
  - `aria-expanded` attribute present and updates
  - Keyboard: Enter/Space toggles detail

  **ToolGroup.spec.ts** (~100 lines):
  - Renders group header with verb summary
  - Click header toggles expanded state (emits `update:expanded`)
  - Expanded state shows ToolOneliner for each tool
  - Failed tools within group are force-expanded
  - Streaming state shows "Using tools..." header
  - `role="group"` and `aria-label` attributes present
  - Collapsed content not in DOM (v-if)

  Create test factory helpers (or extend `src/test/factories.ts`) for `AnalyzedTool` objects with sensible defaults for completed, failed, and streaming states.

  Estimated: ~430 lines across all test files.
- **Done when:** All component test files created, all tests pass, `bun run test` green
- **Depends on:** T-003, T-004, T-005, T-006, T-007, T-008

### T-012: Integration test for ChatMessageAssistant density rendering
- **Status:** [x]
- **Files:** `src/components/ChatMessageAssistant.spec.ts` (create or modify if exists)
- **Requirements:** R-001.1, R-003.4, R-006.2, R-006.3, R-008.1, R-008.2, R-008.3, R-008.5
- **Effort:** 2 (small)
- **Details:**
  Create or update `src/components/ChatMessageAssistant.spec.ts` — integration-level tests verifying the full assistant message renders correctly with the new density system.

  Test cases:

  1. **Mixed block message:** Message with text + 3 tool blocks + text — renders text blocks as markdown, tool blocks as a ToolGroup
  2. **Tool group formation:** 4 consecutive tools → single ToolGroup, not 4 individual ToolOneliners
  3. **Single tool:** 1 tool block (not consecutive) → ToolOneliner in standalone mode
  4. **Failed tool prominence:** Message with 3 tools (1 failed) → group renders, failed tool auto-expanded with danger styling (R-003.4)
  5. **Turn summary shown:** Message with 3+ tools shows TurnSummary component
  6. **Turn summary hidden:** Message with only text blocks does NOT show TurnSummary
  7. **Expand all toggle:** Click "Expand all" → all tool groups and thinking pills expand (R-006.2). Click again → collapse (R-006.3)
  8. **Block order preserved:** Output order matches input block order exactly (R-008.5)
  9. **Error/Completed pass-through:** Error and completed blocks render unchanged (R-008.2, R-008.3)
  10. **Task tool exclusion:** Task tool renders as TodoBadge, not grouped with adjacent tools

  Mock `useMarkdown` composable for text block rendering. Use test factories for ChatMessage construction.

  Estimated: 10-12 test cases, ~150 lines.
- **Done when:** All integration tests pass, density rendering verified end-to-end for mixed block scenarios, `bun run test` green
- **Depends on:** T-009

---

## Summary

**Total:** 0/12 complete | **In Progress:** 0 | **Skipped:** 0

| ID | Title | Effort | Status |
|----|-------|--------|--------|
| T-001 | `chatDensity.ts` — grouping logic, verb map, failure detection | 8 | [ ] |
| T-002 | Unit tests for `chatDensity.ts` | 5 | [ ] |
| T-003 | `StreamingPill.vue` | 2 | [ ] |
| T-004 | `ThinkingPill.vue` | 3 | [ ] |
| T-005 | `ResultTruncated.vue` | 2 | [ ] |
| T-006 | `TurnSummary.vue` | 3 | [ ] |
| T-007 | `ToolOneliner.vue` | 5 | [ ] |
| T-008 | `ToolGroup.vue` | 5 | [ ] |
| T-009 | Rewrite `ChatMessageAssistant.vue` | 5 | [ ] |
| T-010 | Delete old detail block components | 1 | [ ] |
| T-011 | Component tests for all new components | 5 | [ ] |
| T-012 | Integration test for ChatMessageAssistant | 2 | [ ] |

## Review

**Status:** PASS WITH FINDINGS
**Reviewed:** 2026-03-23
**Phase:** tasks

### Findings

#### Blockers

_None._

#### Warnings

1. **CSS class naming mismatch: new components use kebab-case, not BEM-scoped to parent.**
   The existing codebase convention uses BEM scoped to the component name (e.g., `chat-message-assistant__error`, `detail-block-thinking__summary`). The design and prototype use shorter kebab-case names like `tool-oneliner`, `thinking-pill`, `streaming-pill__dot`. Since all new components use `<style scoped>`, this is not a correctness issue, but it is a mild inconsistency with the existing naming pattern where the component name IS the BEM block. The prototype names are fine -- just note the style is "short BEM" rather than "full PascalCase-to-kebab BEM." No action required unless the team wants strict naming alignment.

2. **`ResultTruncated` state reset relies on remounting, not prop-driven reset.**
   The design says "The per-turn 'Collapse all' toggle resets this state by remounting the component." This means `toggleAll()` in ChatMessageAssistant must cause ResultTruncated instances to remount (e.g., by toggling a `:key` attribute), not just flip a prop. T-009 does not explicitly call this out. The implementor of T-009 should be aware that `allExpanded` toggling to `false` needs to force remounts of ResultTruncated, or alternatively refactor ResultTruncated to accept an `expanded` prop from the parent instead of managing its own state.

   **Recommendation:** Add a note to T-009 details: "When `toggleAll()` collapses, force remount of ResultTruncated instances (e.g., via `:key` bound to a reset counter) or pass expanded state as a prop."

3. **`formatTokens` and `formatDuration` also used by `SessionBar.vue` and `ChatMessageSystem.vue`.**
   T-009 says to keep these helper functions in ChatMessageAssistant. They are also independently defined in `SessionBar.vue` and `ChatMessageSystem.vue` (same logic, duplicated). This spec is not the place to fix that duplication, but the implementor should avoid accidentally removing them from ChatMessageAssistant or moving them to `chatDensity.ts` without checking the other consumers. These helpers are NOT consumed cross-component (each file has its own copy), so no action needed.

4. **Test factories for `ContentBlock`/`ToolUseBlock` not in shared factories file.**
   T-002 says "Use test factory helpers for creating ContentBlock and ToolUseBlock instances with sensible defaults." The existing `src/test/factories.ts` does not have `ContentBlock` or `ToolUseBlock` factories. T-002 or T-011 should create `makeToolUseBlock()`, `makeTextBlock()`, `makeThinkingBlock()`, etc. and add them to the shared factories file rather than defining ad-hoc helpers in each test file.

   **Recommendation:** Add to T-002: "Add `makeToolUseBlock()`, `makeTextBlock()`, `makeThinkingBlock()`, `makeErrorBlock()`, `makeCompletedBlock()` factories to `src/test/factories.ts` for reuse across T-002, T-011, and T-012."

5. **T-012 depends on T-010 but could depend on T-009 only.**
   T-012 (integration test) lists T-010 (delete old components) as a dependency. The integration test does not need the old files deleted to run -- it only needs T-009 (the rewrite) to be done. Deleting the old files is a cleanup step that could happen after testing. This is minor but slightly constrains task ordering unnecessarily.

   **Recommendation:** Change T-012 depends-on from "T-009, T-010" to "T-009" only.

#### Notes

1. **No file conflicts detected.** None of the "Create" target files exist in the codebase. Both "Delete" targets (`DetailBlockThinking.vue`, `DetailBlockToolUse.vue`) are only imported by `ChatMessageAssistant.vue` -- no orphaned references after T-009.

2. **No existing tests for deleted components.** Neither `DetailBlockThinking` nor `DetailBlockToolUse` have co-located test files, so no test cleanup is needed beyond what T-010 covers.

3. **No barrel export updates needed.** There is no `src/components/index.ts` or `src/utils/index.ts` barrel file. Components are imported directly by path, matching existing project convention.

4. **Theme tokens verified.** `--danger-bg`, `--warning-bg`, `--surface`, `--transition-fast`, `--accent`, `--danger`, `--warning` all exist in the theme system (`src/core/theme/apply-theme.ts`). No missing CSS custom properties.

5. **Prototype file exists.** `docs/playground/chat-density.html` is present and uses matching class names and structure.

6. **Requirement coverage is complete.** All R-xxx IDs from requirements.md appear in at least one task's Requirements field. R-006.5 (per-message independence) is covered in T-009. R-008.x (information hierarchy preservation) is covered in T-009. R-NFR-002.x (performance) is distributed across T-001 and component tasks. R-NFR-003.x (animation) is covered in T-003, T-004.

7. **Parallelization opportunity.** T-003, T-004, T-005, T-006 are all leaf components with no interdependencies (T-003 depends on T-001 for the type only, T-004/T-005/T-006 have no deps). These four can be built in parallel after T-001 completes.

### Recommendations

1. Add a note to T-009 about the ResultTruncated remount/reset strategy (Warning #2).
2. Add ContentBlock factory helpers to `src/test/factories.ts` as part of T-002 (Warning #4).
3. Relax T-012's dependency from "T-009, T-010" to "T-009" only (Warning #5).
