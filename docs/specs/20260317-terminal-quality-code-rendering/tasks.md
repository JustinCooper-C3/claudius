# Tasks: Terminal-Quality Code Rendering

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Bundle JetBrains Mono WOFF2 and create fonts.css
- **Status:** [x]
- **Files:** `src/assets/fonts/JetBrainsMono-Regular.woff2`, `src/assets/styles/fonts.css`
- **Requirements:** R-001.1, R-001.3
- **Effort:** S
- **Details:** Download JetBrains Mono Regular 400 WOFF2 from the GitHub releases page (OFL licensed, ~100KB). Place at `src/assets/fonts/JetBrainsMono-Regular.woff2`. Create `src/assets/styles/fonts.css` with a single `@font-face` declaration: family `"JetBrains Mono"`, src pointing to `../fonts/JetBrainsMono-Regular.woff2` with `format("woff2")`, weight 400, style normal, `font-display: swap`.
- **Done when:** Font file exists at the expected path; `fonts.css` contains the `@font-face` declaration with `font-display: swap`; file can be imported without build errors.
- **Depends on:** None

### T-002: Update theme font stack and import chain
- **Status:** [x]
- **Files:** `src/core/theme/themes/ink-pixel/theme.ts`, `src/main.ts`, `index.html`
- **Requirements:** R-001.2, R-001.4, R-001.5
- **Effort:** S
- **Details:** Three changes: (1) In `src/core/theme/themes/ink-pixel/theme.ts`, update `fonts.mono` and `fonts.chat` to `"'JetBrains Mono', 'Cascadia Mono', 'Consolas', monospace, monospace"` (double monospace for browser sizing bug fix, Cascadia Mono instead of Cascadia Code to avoid ligatures). (2) In `src/main.ts`, add `import './assets/styles/fonts.css'` as the first style import (before `main.css`). (3) In `index.html`, remove `Source+Code+Pro:wght@400;500;700` from the Google Fonts URL, keeping Press Start 2P and Silkscreen. Updated URL: `https://fonts.googleapis.com/css2?family=Press+Start+2P&family=Silkscreen:wght@400;700&display=swap`. All existing `--font-mono` consumers inherit the new stack automatically through the CSS custom property.
- **Done when:** Theme `fonts.mono` and `fonts.chat` values start with `'JetBrains Mono'` and end with double `monospace`; `fonts.css` is imported before other styles in `main.ts`; `index.html` Google Fonts URL no longer references Source Code Pro; app builds and renders without errors.
- **Depends on:** T-001

## Core Implementation

### T-003: Add CSS hardening properties to all code blocks
- **Status:** [x]
- **Files:** `src/assets/styles/markdown.css`
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4, R-002.5
- **Effort:** S
- **Details:** Add three properties to `.markdown-body pre code` and `.markdown-body pre.shiki code` selectors: `font-variant-ligatures: none`, `text-rendering: optimizeSpeed`, `font-variant-numeric: tabular-nums lining-nums`. Add `max-width: round(down, 100%, 1ch)` to `.markdown-body pre` and `.markdown-body pre.shiki` selectors. These are purely additive — do NOT modify existing padding, border-radius, background-color, overflow-x, or syntax highlighting styles. Reference: design Section 2 and `docs/research/20260317-terminal-quality-rendering/02-research/dive-font-css-solutions.md`.
- **Done when:** All four CSS properties are present in the correct selectors; existing code block styles are unchanged; code blocks render without visual regression (padding, colors, scrolling intact).
- **Depends on:** None

### T-004: Create box-drawing detection utility
- **Status:** [x]
- **Files:** `src/utils/hasBoxDrawing.ts`
- **Requirements:** R-003.1, R-003.4
- **Effort:** S
- **Details:** Create `src/utils/hasBoxDrawing.ts` exporting a single function: `hasBoxDrawing(text: string, threshold = 3): boolean`. Uses a regex `/[\u2500-\u257F\u2580-\u259F]/g` to match box-drawing (U+2500-U+257F) and block element (U+2580-U+259F) characters. Returns `true` if the number of matches meets or exceeds the threshold. The default threshold of 3 prevents false positives from incidental single-character usage.
- **Done when:** Function is exported, handles empty strings, null-like inputs gracefully, and applies the threshold correctly.
- **Depends on:** None

### T-005: Integrate box-drawing detection into fenceRenderer
- **Status:** [x]
- **Files:** `src/composables/useMarkdown.ts`, `src/assets/styles/markdown.css`
- **Requirements:** R-003.2, R-003.3, R-003.5
- **Effort:** M
- **Details:** Two changes: (1) In `useMarkdown.ts`, import `hasBoxDrawing` from `@/utils/hasBoxDrawing`. In `fenceRenderer`, after extracting `code` from `token.content`, call `hasBoxDrawing(code)`. If true, add the class `code-block--box-drawing` to the `<pre>` element in both render paths — for the shiki path, inject the class into shiki's output `<pre class="shiki ...">` via string replacement (e.g., `.replace('class="shiki', 'class="shiki code-block--box-drawing')`); for the fallback path, add the class directly to the `<pre>` tag in the template literal. (2) In `markdown.css`, add the rule `.markdown-body pre.code-block--box-drawing code { line-height: 1; letter-spacing: 0; }`.
- **Done when:** Code blocks with 3+ box-drawing characters get the `code-block--box-drawing` class on `<pre>`; blocks below the threshold do not; the CSS class sets `line-height: 1` and `letter-spacing: 0`; both shiki and fallback paths are covered.
- **Depends on:** T-004

## Testing

### T-006: Add test factory for markdown-it Token
- **Status:** [x]
- **Files:** `src/test/factories.ts`
- **Requirements:** R-003.5
- **Effort:** S
- **Details:** Add a `makeCodeBlockToken(overrides?)` factory to `src/test/factories.ts`. Should produce an object shaped like a markdown-it `Token` with configurable `content` (the code block text) and `info` (the language hint). Minimum fields needed: `{ type: 'fence', tag: 'code', content, info, nesting: 0, attrs: null, map: null, meta: null, block: true, hidden: false, markup: '```', children: null, level: 0 }`. This enables testing `fenceRenderer` without constructing full Token objects manually. Reference: `markdown-it/lib/token.mjs` for the Token shape.
- **Done when:** Factory is exported from `src/test/factories.ts`; produces valid Token-like objects that `fenceRenderer` can consume.
- **Depends on:** None

### T-007: Unit tests for hasBoxDrawing utility
- **Status:** [x]
- **Files:** `src/utils/hasBoxDrawing.spec.ts`
- **Requirements:** R-003.1, R-003.4
- **Effort:** S
- **Details:** Create `src/utils/hasBoxDrawing.spec.ts` with tests covering: (1) empty string returns false, (2) plain text with zero box-drawing chars returns false, (3) text with 1-2 box-drawing chars returns false (below default threshold), (4) text with 3+ box-drawing chars returns true, (5) mixed content (regular code + box-drawing) returns true when threshold met, (6) block elements U+2580-U+259F are counted, (7) custom threshold parameter overrides default, (8) threshold of 0 returns true for any box-drawing content. Reference: design Test Strategy section. Expected: ~8-10 tests.
- **Done when:** All tests pass via `bun run test`; covers all edge cases listed above.
- **Depends on:** T-004

### T-008: Unit tests for fenceRenderer box-drawing integration
- **Status:** [x]
- **Files:** `src/composables/useMarkdown.spec.ts`
- **Requirements:** R-003.2, R-003.3, R-003.5
- **Effort:** M
- **Details:** Add tests to `src/composables/useMarkdown.spec.ts` (create if it doesn't exist) covering `fenceRenderer` box-drawing classification: (1) `fenceRenderer` output contains `code-block--box-drawing` class when code has 3+ box-drawing chars, (2) class is absent when code has 0-2 box-drawing chars, (3) both the shiki render path and fallback render path apply the class correctly (test fallback path by ensuring shiki highlighter doesn't have the requested language loaded), (4) threshold boundary test (exactly 2 chars = no class, exactly 3 = class). Use `makeCodeBlockToken` factory from T-006. Note: `fenceRenderer` is module-internal — test it indirectly via `renderMarkdown()` by passing fenced code blocks in markdown source. Expected: ~5-7 tests.
- **Done when:** All tests pass; both render paths verified; threshold boundary confirmed.
- **Depends on:** T-005, T-006

### T-009: Verify theme font stack in existing theme tests
- **Status:** [x]
- **Files:** `src/core/theme/themes/ink-pixel/theme.ts` (verify via existing test infrastructure)
- **Requirements:** R-001.2
- **Effort:** S
- **Details:** Add or update tests verifying the ink-pixel-dark theme's `fonts.mono` value includes `"JetBrains Mono"` as the first font in the stack and ends with double `monospace, monospace`. Also verify `fonts.chat` matches the same updated stack. If no theme-specific test file exists yet, add assertions to the most relevant existing test file or create `src/core/theme/themes/ink-pixel/theme.spec.ts`.
- **Done when:** Tests pass confirming the updated font stack values for both `fonts.mono` and `fonts.chat`.
- **Depends on:** T-002

## Verification

### T-010: Full build verification and visual spot check
- **Status:** [x]
- **Files:** (none — verification task)
- **Requirements:** R-001.5, R-002.5
- **Effort:** S
- **Details:** Run the full verification suite: (1) `bun run typecheck` — zero type errors, (2) `bun run test` — all tests pass including new ones, (3) `bun run build` — production build succeeds, (4) `bun run lint` — no lint errors. Verify no regressions: confirm the `--font-mono` CSS property resolves correctly in the browser, existing code blocks retain their styling (padding, colors, scroll), and the Source Code Pro Google Fonts reference is gone from the built output.
- **Done when:** All four commands pass with zero errors; no visual regressions in code block rendering.
- **Depends on:** T-001, T-002, T-003, T-004, T-005, T-006, T-007, T-008, T-009

---

## Phase 2 — Canvas Overlay (Deferred)

_Phase 2 tasks are deferred pending Phase 1 evaluation. They are listed here for completeness and traceability but should NOT be started until Phase 1 is shipped and its results assessed._

### T-011: Port xterm.js vector glyph definitions
- **Status:** [x]
- **Files:** `src/utils/boxDrawingGlyphs.ts`
- **Requirements:** R-004.2, R-004.4
- **Effort:** L
- **Details:** (DEFERRED) Port xterm.js `CustomGlyphs.ts` (MIT licensed) to `src/utils/boxDrawingGlyphs.ts`. Create a `Map<number, GlyphRenderer>` where each key is a Unicode code point (U+2500-U+257F, U+2580-U+259F) and each value is a function `(ctx: CanvasRenderingContext2D, cellWidth: number, cellHeight: number) => void` that draws the geometric primitive. Cover ~160 glyphs. Lines should extend slightly beyond cell boundaries for clipping (eliminates anti-aliasing gaps). `ctx.lineWidth` must be at least 1 device pixel.
- **Done when:** Glyph map exported; representative chars (`─`, `│`, `┌`, `┘`, `┼`, `█`) have entries; each entry is callable.
- **Depends on:** None

### T-012: Create useBoxDrawingCanvas composable
- **Status:** [x]
- **Files:** `src/composables/useBoxDrawingCanvas.ts`
- **Requirements:** R-004.1, R-004.3, R-004.5, R-004.6, R-005.1, R-005.2, R-005.3, R-005.5, R-006.4, R-006.5
- **Effort:** L
- **Details:** (DEFERRED) Create `src/composables/useBoxDrawingCanvas.ts` managing the full canvas overlay lifecycle: (1) Create `<canvas>` positioned absolutely over `<pre>` elements with `code-block--box-drawing` class, (2) set `pointer-events: none` and `aria-hidden="true"` on canvas, (3) measure cell width/height from font metrics via hidden measurement element, (4) scan text content for box-drawing chars and their (row, col) positions, (5) render glyphs from T-011's map, (6) set `color: transparent` on spans containing canvas-drawn chars, (7) `ResizeObserver` for dimension sync and zoom handling, (8) `IntersectionObserver` to skip off-screen blocks, (9) `requestAnimationFrame` batching for streaming updates, (10) differential rendering via cell state map, (11) glyph cache using offscreen canvas at current cell dimensions, (12) cleanup on unmount (disconnect observers, remove canvas).
- **Done when:** Canvas overlays appear on box-drawing code blocks; box-drawing chars are visually drawn by canvas; text remains selectable; observers handle resize and visibility.
- **Depends on:** T-005, T-011

### T-013: Canvas theme reactivity
- **Status:** [x]
- **Files:** `src/composables/useBoxDrawingCanvas.ts`
- **Requirements:** R-004.5
- **Effort:** S
- **Details:** (DEFERRED) Add theme change handling to the canvas composable: read foreground color from computed style of the code block element (either `--text-default` or shiki token color). On theme change, invalidate the glyph cache and redraw all visible canvases.
- **Done when:** Changing the theme updates canvas foreground color without manual refresh.
- **Depends on:** T-012

### T-014: Unit tests for boxDrawingGlyphs
- **Status:** [x]
- **Files:** `src/utils/boxDrawingGlyphs.spec.ts`
- **Requirements:** R-004.2, R-004.4
- **Effort:** S
- **Details:** (DEFERRED) Test the glyph map: verify entries exist for representative chars (`─` U+2500, `│` U+2502, `┌` U+250C, `┘` U+2518, `┼` U+253C, `█` U+2588); each entry is a callable function; calling a glyph function with a mock CanvasRenderingContext2D produces expected draw calls (lineTo, fillRect, etc.). Expected: ~8-10 tests.
- **Done when:** All tests pass; glyph coverage verified for representative characters.
- **Depends on:** T-011

### T-015: Unit tests for useBoxDrawingCanvas composable
- **Status:** [x]
- **Files:** `src/composables/useBoxDrawingCanvas.spec.ts`
- **Requirements:** R-004.1, R-004.6, R-005.5, R-006.4, R-006.5
- **Effort:** M
- **Details:** (DEFERRED) Test the canvas composable: (1) canvas element created with correct dimensions matching code block, (2) `pointer-events: none` and `aria-hidden: true` set, (3) ResizeObserver callback updates canvas dimensions, (4) IntersectionObserver skips rendering for off-screen blocks, (5) cleanup disconnects observers and removes canvas. Mock `ResizeObserver`, `IntersectionObserver`, and `CanvasRenderingContext2D`. Expected: ~6-8 tests.
- **Done when:** All tests pass; observer lifecycle verified; accessibility attributes confirmed.
- **Depends on:** T-012

---

## Summary

**Total:** 10/15 complete | **In Progress:** 0 | **Skipped:** 0 | **Pending:** 5 (Phase 2 deferred)

### Requirements Coverage

| Requirement | Task(s) |
|-------------|---------|
| R-001.1 | T-001 |
| R-001.2 | T-002, T-009 |
| R-001.3 | T-001 |
| R-001.4 | T-002 |
| R-001.5 | T-002, T-010 |
| R-002.1 | T-003 |
| R-002.2 | T-003 |
| R-002.3 | T-003 |
| R-002.4 | T-003 |
| R-002.5 | T-003, T-010 |
| R-003.1 | T-004, T-007 |
| R-003.2 | T-005, T-008 |
| R-003.3 | T-005, T-008 |
| R-003.4 | T-004, T-007 |
| R-003.5 | T-005, T-006, T-008 |
| R-004.1 | T-012, T-015 |
| R-004.2 | T-011, T-014 |
| R-004.3 | T-012 |
| R-004.4 | T-011, T-014 |
| R-004.5 | T-012, T-013 |
| R-004.6 | T-012, T-015 |
| R-005.1 | T-012 |
| R-005.2 | T-012 |
| R-005.3 | T-012 |
| R-005.4 | (Performance target — verified during Phase 2 integration testing) |
| R-005.5 | T-012, T-015 |
| R-006.1 | T-012 |
| R-006.2 | T-012 |
| R-006.3 | T-012 |
| R-006.4 | T-012, T-015 |
| R-006.5 | T-012, T-015 |

## Review

_Not yet reviewed. Run `/spec-review terminal-quality-code-rendering` to analyze this document against the codebase._
