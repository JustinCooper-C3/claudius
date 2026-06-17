# Design: Terminal-Quality Code Rendering

## Technical Overview

Close the visual quality gap between Claudius's WebView2 code blocks and Claude Code's native terminal by: (1) bundling JetBrains Mono WOFF2 locally and updating the `--font-mono` CSS custom property, (2) applying a composite CSS recipe to all code blocks that enforces strict monospace grid alignment, and (3) detecting code blocks containing box-drawing/block element Unicode and applying tighter line-height. This is Phase 1 — a CSS-only approach targeting ~90% quality improvement with zero architectural changes to the existing markdown-it + shiki pipeline. Phase 2 (Canvas 2D overlay for the remaining ~10%) is included in the design but tasks are deferred pending Phase 1 evaluation.

All changes are frontend TypeScript/CSS — no Rust backend changes, no IPC commands, no Tauri-specific APIs. The feature works identically in Tauri's WebView2 and a standalone browser (ADR-009 compliance).

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| Design System — Ink-Pixel | Complete | Theme engine must exist so `--font-mono` is set via `applyTheme()`. Font stack update targets the theme object. |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Research Synthesis | `docs/research/20260317-terminal-quality-rendering/02-synthesis.md` | Primary research: two-phase architecture, font evaluation, risk assessment |
| Font+CSS Deep Dive | `docs/research/20260317-terminal-quality-rendering/02-research/dive-font-css-solutions.md` | Composite CSS recipe, font comparison, fallback strategy |
| Streaming Perf Deep Dive | `docs/research/20260317-terminal-quality-rendering/02-research/dive-streaming-performance.md` | Frame budget analysis, canvas overlay lifecycle, streaming pipeline |
| Coding Standards | `docs/standards.md` | File placement, composable naming, test conventions, barrel exports |
| Current Markdown CSS | `src/assets/styles/markdown.css` | Existing code block styles being enhanced |
| Current Markdown Renderer | `src/composables/useMarkdown.ts` | `fenceRenderer` where box-drawing detection is added |
| Theme Definition | `src/core/theme/themes/ink-pixel/theme.ts` | Current `fonts.mono` value being updated |
| Theme Types | `src/core/theme/types.ts` | `ThemeFonts` interface (no changes needed — `mono` field accepts any CSS font-family string) |
| Theme Applier | `src/core/theme/apply-theme.ts` | How `--font-mono` is set on the document — no changes needed |
| Typography CSS | `src/assets/styles/typography.css` | `.type-mono` class referencing `--font-mono` — inherits new font stack automatically |
| Web Portability ADR | `docs/adr/009-web-portability.md` | Constraint: no Tauri-only APIs in rendering path |
| Design System Spec | `docs/specs/20260313-design-system-ink-pixel/design.md` | Font loading strategy, theme architecture, `--font-mono` context |

## Technical Approach

### Section 1: Font Bundling — JetBrains Mono WOFF2

Bundle JetBrains Mono Regular 400 weight as a local WOFF2 asset. This eliminates the dependency on Google Fonts for monospace rendering and guarantees the font we've optimized for is always available — critical for the Tauri desktop app which may run offline.

**Font asset:**
- Download `JetBrainsMono-Regular.woff2` from the [JetBrains Mono releases](https://github.com/JetBrains/JetBrainsMono/releases) (OFL licensed)
- Place at `src/assets/fonts/JetBrainsMono-Regular.woff2`

**`@font-face` declaration** in a new `src/assets/styles/fonts.css`:

```css
@font-face {
  font-family: "JetBrains Mono";
  src: url("../fonts/JetBrainsMono-Regular.woff2") format("woff2");
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
```

Key details:
- `font-display: swap` prevents render blocking — text renders immediately in the fallback font, then swaps when JetBrains Mono loads (typically <50ms for a local asset)
- Only regular 400 weight is bundled (requirements scope). Bold/italic can be added later if needed
- The file is ~100KB — negligible for a desktop app, reasonable for web

**Theme font stack update** in `src/core/theme/themes/ink-pixel/theme.ts`:

```
fonts.mono: "'JetBrains Mono', 'Cascadia Mono', 'Consolas', monospace, monospace"
```

Changes from current value (`'Source Code Pro', 'Cascadia Code', 'Consolas', monospace`):
- JetBrains Mono replaces Source Code Pro as primary (superior box-drawing support, proven in CSS grid projects)
- Cascadia Mono replaces Cascadia Code (the "Mono" variant has no ligatures — avoids the ligature footgun entirely)
- Double `monospace` at the end fixes the [well-known browser sizing bug](https://meyerweb.com/eric/thoughts/2010/02/12/fixed-monospace-sizing/)
- Fira Code dropped from fallback chain (ligature complexity, not worth the risk)

The `fonts.chat` property also updates to the same stack since chat messages use monospace rendering.

**Google Fonts cleanup** in `index.html`:

Remove `Source+Code+Pro:wght@400;500;700` from the Google Fonts URL. The remaining fonts (Press Start 2P, Silkscreen) stay on Google Fonts per OQ-3 resolution. The updated URL:

```
https://fonts.googleapis.com/css2?family=Press+Start+2P&family=Silkscreen:wght@400;700&display=swap
```

**Import chain** in `src/main.ts`:

Add `import './assets/styles/fonts.css'` before the existing stylesheet imports so the `@font-face` declaration is available when other styles reference the font.

### Section 2: CSS Hardening for All Code Blocks

Apply the composite CSS recipe from the research to all code blocks in `markdown.css`. These properties enforce strict monospace grid alignment regardless of whether box-drawing characters are present.

**New properties added to `.markdown-body pre code` and `.markdown-body pre.shiki code`:**

```css
font-variant-ligatures: none;
text-rendering: optimizeSpeed;
font-variant-numeric: tabular-nums lining-nums;
```

**New property added to `.markdown-body pre` and `.markdown-body pre.shiki`:**

```css
max-width: round(down, 100%, 1ch);
```

Rationale for each:
- `font-variant-ligatures: none` — JetBrains Mono includes programming ligatures by default. Ligatures change advance widths, breaking the character cell grid
- `text-rendering: optimizeSpeed` — prevents `optimizeLegibility` (common in CSS resets) from silently re-enabling ligatures. This is a known gotcha documented in the Monospace Web research
- `font-variant-numeric: tabular-nums lining-nums` — forces uniform number widths so columns of numbers align
- `max-width: round(down, 100%, 1ch)` — snaps container width to whole character cells, preventing partial-character columns that cause alignment drift. `round()` is supported in Chromium 125+ (WebView2 exceeds this)

These properties are additive — they don't change existing padding, border-radius, background-color, overflow-x, or syntax highlighting behavior.

### Section 3: Box-Drawing Content Detection

During markdown rendering, scan each fenced code block for box-drawing (U+2500-U+257F) and block element (U+2580-U+259F) characters. Blocks with 3+ such characters receive a CSS class that applies tighter line-height and letter-spacing.

**Detection function** — a new exported utility at `src/utils/hasBoxDrawing.ts`:

```typescript
const BOX_DRAWING_RE = /[\u2500-\u257F\u2580-\u259F]/g

export function hasBoxDrawing(text: string, threshold = 3): boolean {
  const matches = text.match(BOX_DRAWING_RE)
  return matches !== null && matches.length >= threshold
}
```

The threshold of 3 prevents false positives from incidental single-character usage (e.g., a lone `│` in a comment).

**Integration point** — the existing `fenceRenderer` function in `src/composables/useMarkdown.ts`:

The fence renderer currently returns either shiki-highlighted HTML or a plain `<pre><code>` fallback. Both paths need modification:

1. After extracting `code` from `token.content`, call `hasBoxDrawing(code)`
2. If true, add class `code-block--box-drawing` to the wrapping `<pre>` element
3. For the shiki path: shiki's `codeToHtml()` generates `<pre class="shiki ...">`. Append the class via string replacement on the output
4. For the fallback path: add the class directly to the `<pre>` tag in the template literal

**CSS class** in `markdown.css`:

```css
.markdown-body pre.code-block--box-drawing code {
  line-height: 1;
  letter-spacing: 0;
}
```

`line-height: 1` is the critical property — any extra line-height (the default is 1.4) introduces vertical gaps between box-drawing characters across lines. `letter-spacing: 0` ensures no horizontal gaps are introduced between adjacent characters.

### Section 4: Canvas 2D Overlay (Phase 2 — Deferred)

Phase 2 adds a Canvas 2D overlay to code blocks containing box-drawing characters, rendering those specific characters as geometric vector paths instead of font glyphs. This eliminates the remaining ~10% of alignment issues (subpixel gaps, anti-aliasing artifacts, zoom-level misalignment).

**Architecture overview:**

```
Code Block (<pre>)
  |
  +-- DOM Layer (text, syntax highlighting, selection)
  |     Rendered by shiki, fully interactive (select, copy, Ctrl+F)
  |
  +-- Canvas Overlay (box-drawing + block elements only)
        Positioned absolutely over DOM layer
        pointer-events: none; aria-hidden: true
        Draws ~160 geometric glyphs as Canvas 2D vector paths
        DOM text for those chars made transparent (color: transparent)
```

**New composable** — `src/composables/useBoxDrawingCanvas.ts`:

Manages the lifecycle of canvas overlays for code blocks:

1. **Initialization**: When a code block with `code-block--box-drawing` class is rendered, create a `<canvas>` element and position it absolutely over the `<pre>` element
2. **Cell measurement**: Calculate cell width/height from the code block's font metrics using a hidden measurement element with `getBoundingClientRect()`. Cache the measurement per font-size
3. **Content scan**: Walk the code block text content, identify box-drawing/block element characters and their (row, col) positions
4. **Glyph rendering**: For each identified character, draw the corresponding geometric primitive at the calculated cell position using Canvas 2D path operations
5. **DOM transparency**: Set `color: transparent` on spans containing canvas-drawn characters so the font glyph is hidden but the character remains selectable and searchable
6. **Resize handling**: `ResizeObserver` on the `<pre>` element keeps canvas dimensions synchronized. On resize, recalculate cell dimensions, invalidate the glyph cache, and redraw. This also handles zoom changes — `ResizeObserver` fires when zoom changes container dimensions (per OQ-2 resolution)
7. **Visibility**: `IntersectionObserver` pauses rendering for off-screen code blocks (zero cost when scrolled out of view)
8. **Cleanup**: On component unmount, disconnect observers and remove the canvas element

**Vector glyph definitions** — `src/utils/boxDrawingGlyphs.ts`:

Port of xterm.js's `CustomGlyphs.ts` (MIT licensed) covering ~160 box-drawing (U+2500-U+257F) and block element (U+2580-U+259F) glyphs. Each glyph is a function that takes `(ctx: CanvasRenderingContext2D, cellWidth: number, cellHeight: number)` and draws the geometric primitive.

Key implementation details:
- Lines extend slightly beyond cell boundaries and get clipped — eliminates anti-aliasing gaps between adjacent box-drawing characters
- `ctx.lineWidth` is set to at least 1 device pixel to prevent subpixel rendering artifacts
- Block elements are drawn as filled rectangles at exact cell fractions

**Glyph cache** — pre-render common box-drawing characters at the current cell dimensions into an offscreen canvas at initialization. On redraw, use `drawImage()` from the cache instead of re-executing path operations per character.

**Streaming support:**

- Canvas redraws are batched via `requestAnimationFrame` — multiple streaming token arrivals within a single frame produce at most one canvas update
- Differential rendering: maintain a cell state map tracking which characters have been drawn. On content append, only draw new/changed cells
- The canvas grows with the code block during streaming (ResizeObserver handles this)

**Theme awareness:**

Canvas foreground color is read from the computed style of the code block element (either `--text-default` for plain code or the specific shiki token color for syntax-highlighted characters). On theme change, the glyph cache is invalidated and all visible canvases are redrawn.

### Section 5: Import and Load Order

The feature integrates into the existing frontend load chain:

```
index.html
  |-- Google Fonts <link> (Press Start 2P, Silkscreen — Source Code Pro removed)
  |
main.ts
  |-- import './assets/styles/fonts.css'      (NEW — @font-face for JetBrains Mono)
  |-- import './assets/styles/main.css'
  |-- import './assets/styles/typography.css'
  |-- import './assets/styles/markdown.css'    (MODIFIED — CSS hardening + box-drawing class)
  |-- applyTheme(getInitialTheme())            (theme.fonts.mono now includes JetBrains Mono)
  |-- createApp() + mount
```

All existing `--font-mono` consumers (code blocks, inline code, sidebar monospace text, `.type-mono` class) inherit the updated font stack automatically through the CSS custom property — no individual component changes needed.

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `src/assets/fonts/JetBrainsMono-Regular.woff2` | Create | Bundled font file (~100KB), OFL licensed |
| `src/assets/styles/fonts.css` | Create | `@font-face` declaration for JetBrains Mono with `font-display: swap` |
| `src/utils/hasBoxDrawing.ts` | Create | Detection function: returns true if text contains 3+ box-drawing/block element chars |
| `src/utils/hasBoxDrawing.spec.ts` | Create | Unit tests for detection function |
| `src/utils/boxDrawingGlyphs.ts` | Create | (Phase 2) Vector path definitions for ~160 box-drawing and block element glyphs, ported from xterm.js CustomGlyphs.ts |
| `src/composables/useBoxDrawingCanvas.ts` | Create | (Phase 2) Composable managing canvas overlay lifecycle: creation, measurement, rendering, resize, visibility, cleanup |
| `src/composables/useBoxDrawingCanvas.spec.ts` | Create | (Phase 2) Tests for canvas composable: overlay creation, resize handling, visibility skip, theme reactivity |
| `src/core/theme/themes/ink-pixel/theme.ts` | Modify | Update `fonts.mono` and `fonts.chat` to JetBrains Mono-first stack with double-monospace fix |
| `src/assets/styles/markdown.css` | Modify | Add CSS hardening properties to all code blocks; add `.code-block--box-drawing` class for tight line-height |
| `src/assets/styles/fonts.css` | Create | `@font-face` for JetBrains Mono |
| `src/composables/useMarkdown.ts` | Modify | Import `hasBoxDrawing`; update `fenceRenderer` to add `code-block--box-drawing` class when detected |
| `src/main.ts` | Modify | Add `import './assets/styles/fonts.css'` before other style imports |
| `index.html` | Modify | Remove `Source+Code+Pro:wght@400;500;700` from Google Fonts URL |

## Data Model Changes

None. This feature is entirely frontend CSS/TypeScript.

## API Changes

None. No Rust backend changes, no IPC commands, no Tauri events.

## Test Strategy

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `src/utils/hasBoxDrawing.ts` | `src/utils/hasBoxDrawing.spec.ts` | Empty string returns false; text with 0 box-drawing chars returns false; text with 1-2 chars returns false (below threshold); text with 3+ chars returns true; mixed content (code + box-drawing) returns true; block elements (U+2580-259F) counted; custom threshold parameter works |
| `src/composables/useMarkdown.ts` | `src/composables/useMarkdown.spec.ts` | (New tests added to existing file) `fenceRenderer` adds `code-block--box-drawing` class to `<pre>` when code contains box-drawing chars; `fenceRenderer` omits the class when code has no box-drawing chars; class applied in both shiki and fallback render paths; threshold behavior (2 chars = no class, 3 chars = class) |
| `src/core/theme/themes/ink-pixel/theme.ts` | Existing theme tests | Verify `fonts.mono` value includes "JetBrains Mono" as first entry and ends with double monospace |
| `src/utils/boxDrawingGlyphs.ts` | `src/utils/boxDrawingGlyphs.spec.ts` | (Phase 2) Verify glyph map contains entries for representative chars: `─` (U+2500), `│` (U+2502), `┌` (U+250C), `┘` (U+2518), `┼` (U+253C), `█` (U+2588); each entry is a callable function |
| `src/composables/useBoxDrawingCanvas.ts` | `src/composables/useBoxDrawingCanvas.spec.ts` | (Phase 2) Canvas element created with correct dimensions matching code block; `pointer-events: none` and `aria-hidden: true` set on canvas; ResizeObserver callback updates canvas dimensions; IntersectionObserver skips rendering for off-screen blocks; cleanup disconnects observers |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `makeCodeBlockToken()` | `src/test/factories.ts` | Factory for markdown-it `Token` objects with configurable `content` and `info` fields, for testing `fenceRenderer` |

### What NOT to Test

- CSS property values in `markdown.css` (verified visually + by CSS lint, not unit-tested)
- `@font-face` declaration syntax (verified by browser loading behavior)
- Actual Canvas 2D rendering output (requires screenshot comparison, deferred to visual regression testing)
- Font file integrity (build-time validation, not runtime)
- `index.html` Google Fonts URL modification (verified by visual inspection)

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Primary monospace font | JetBrains Mono | Monaspace, Cascadia Mono, Fira Code | Best box-drawing quality at elevated line-heights, proven in CSS grid projects (Monospace Web), OFL licensed. Monaspace unproven for CSS grids; Fira Code has ligature complexity. |
| 2 | Font bundling strategy | Local WOFF2 for JetBrains Mono, Google Fonts for pixel fonts | Bundle all fonts locally; all on Google Fonts | JetBrains Mono must be guaranteed available (it's the rendering-critical font). Pixel fonts are decorative — Google Fonts is acceptable (OQ-3 resolution). |
| 3 | Anti-aliasing disabling | Do not disable (`-webkit-font-smoothing: none`) | Disable for box-drawing blocks | Canvas overlay handles the subpixel problem in Phase 2. Disabling anti-aliasing makes regular text in the same block look jagged (OQ-1 resolution). |
| 4 | Detection location | Pure utility function in `src/utils/` | markdown-it plugin; inline in fenceRenderer | Utility is independently testable, reusable by Phase 2 canvas composable. A markdown-it plugin is heavier than needed — detection is a simple regex scan. |
| 5 | Phase structure | Single spec, phased tasks | Two separate specs | Reduces overhead. Phase 2 tasks are clearly marked as deferred. Evaluate Phase 1 results before committing Phase 2 effort (OQ-4 resolution). |
| 6 | Zoom/cache invalidation | ResizeObserver only | ResizeObserver + `window.visualViewport.scale` | ResizeObserver fires when zoom changes container dimensions, which is the trigger we care about. Viewport scale adds complexity without benefit (OQ-2 resolution). |
| 7 | CSS `round()` usage | `max-width: round(down, 100%, 1ch)` on pre containers | Skip container snapping | Proven technique from Monospace Web. Prevents partial-character columns. Supported in all Chromium 125+ (WebView2 inherits). |
| 8 | Box-drawing CSS class strategy | Class on `<pre>` element via fenceRenderer | Global CSS targeting Unicode ranges; data attribute | Class is the standard approach — simple, debuggable, no performance overhead. Markdown-it's fence renderer is the natural integration point. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| JetBrains Mono WOFF2 increases bundle size | Low | Certain | ~100KB is negligible for a desktop app. WOFF2 compression is efficient. Only one weight bundled. |
| `text-rendering: optimizeSpeed` degrades text quality | Low | Low | Research shows no visible quality difference in monospace code blocks. Only affects font glyph rendering hints, which monospace fonts don't rely on heavily. |
| `max-width: round()` causes layout shift in narrow containers | Med | Low | Only applied to `pre` elements which already have `overflow-x: auto`. Rounding down by at most 1ch is imperceptible. |
| Box-drawing detection false positives | Low | Low | Threshold of 3 characters prevents triggering on incidental usage. `line-height: 1` on a false positive makes regular code slightly tighter but still readable. |
| Shiki output format changes break class injection | Med | Low | Pin shiki version. The class injection is a simple string operation on the `<pre>` tag — resilient to minor output changes. Add a test that verifies the class appears in fenceRenderer output. |
| Source Code Pro removal breaks other consumers | Low | Low | Source Code Pro was only referenced via `--font-mono` CSS property. All consumers use the property, not the font name directly. The new stack provides equivalent or better coverage. |
| Phase 2 canvas overlay complicates component tree | Med | Med | Canvas composable is opt-in and self-contained. It observes existing DOM elements rather than modifying the component hierarchy. Cleanup is handled via `onUnmounted`. |
| FOUT (flash of unstyled text) during font load | Low | Med | `font-display: swap` means text renders immediately in fallback (Cascadia Mono on Windows, system monospace elsewhere). Swap occurs within ~50ms for a local WOFF2 asset — imperceptible in practice. |

## Review

_Not yet reviewed. Run `/spec-review terminal-quality-code-rendering` to analyze this document against the codebase._
