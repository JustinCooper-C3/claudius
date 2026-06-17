# Feature: Terminal-Quality Code Rendering

## Overview

Code blocks containing box-drawing characters (U+2500-257F) and block elements (U+2580-259F) render with visible misalignment in Claudius's WebView2 GUI -- dashed lines don't connect to solid ones, vertical bars drift across rows, and ASCII art wireframes look broken. This happens because browsers use font glyph metrics instead of a fixed character cell grid, and anti-aliasing introduces subpixel gaps between adjacent geometric characters. Claude Code achieves pixel-perfect alignment because it renders in a real terminal. This feature closes that quality gap through a two-phase approach: CSS hardening with a bundled monospace font (Phase 1, ~90% improvement), followed by a Canvas 2D overlay that programmatically draws box-drawing glyphs as vector paths for the remaining 10% (Phase 2, 100% parity).

## Glossary

| Term | Definition |
|------|------------|
| Box-drawing characters | Unicode range U+2500-U+257F: line-drawing glyphs like `─`, `│`, `┌`, `┘`, `├`, `┼` used to construct wireframes and tables |
| Block elements | Unicode range U+2580-U+259F: rectangular fill glyphs like `▀`, `▄`, `█`, `▌` used for progress bars and shading |
| Character cell grid | A layout where every character occupies exactly one fixed-width cell, as in terminal emulators |
| FOUT | Flash of Unstyled Text -- visible font swap when a web font finishes loading after initial render |
| Texture atlas | A pre-rendered image containing all needed glyphs, enabling fast batch drawing via `drawImage()` |
| Hybrid DOM+Canvas | Architecture where DOM handles text (selection, accessibility, highlighting) and a Canvas 2D overlay handles only box-drawing/block element characters |

## User Stories

### US-001: Bundled monospace font with correct glyph coverage
**As a** Claudius user viewing code blocks,
**I want** code to render in a high-quality monospace font with complete box-drawing glyph coverage,
**So that** box-drawing characters don't trigger font fallback to a proportional font, breaking alignment.

**Acceptance Criteria:**
- [ ] R-001.1: JetBrains Mono WOFF2 (regular 400 weight) is bundled as a local asset under `src/assets/fonts/` and loaded via `@font-face` in CSS
- [ ] R-001.2: The `--font-mono` CSS custom property in the Ink-Pixel Dark theme is updated to `"JetBrains Mono", "Cascadia Mono", "Consolas", monospace, monospace` (double-monospace for the browser sizing bug fix)
- [ ] R-001.3: `font-display: swap` is used on the `@font-face` declaration to prevent render blocking
- [ ] R-001.4: The Google Fonts `<link>` for Source Code Pro in `index.html` is removed (replaced by local bundle)
- [ ] R-001.5: All existing `--font-mono` consumers (code blocks, inline code, sidebar, workspace, etc.) inherit the new font stack without individual changes

### US-002: CSS hardening for monospace grid alignment
**As a** Claudius user viewing code blocks with box-drawing characters,
**I want** CSS properties that enforce strict character cell alignment,
**So that** simple box-drawing compositions render correctly without gaps or misalignment.

**Acceptance Criteria:**
- [ ] R-002.1: All code blocks (`pre code` and `pre.shiki code`) apply `font-variant-ligatures: none` to prevent ligature-induced width changes
- [ ] R-002.2: All code blocks apply `text-rendering: optimizeSpeed` to prevent `optimizeLegibility` (common in CSS resets) from re-enabling ligatures
- [ ] R-002.3: All code blocks apply `font-variant-numeric: tabular-nums lining-nums` for uniform number widths
- [ ] R-002.4: Code block containers apply `max-width: round(down, 100%, 1ch)` to snap container width to whole character cells
- [ ] R-002.5: No regression in existing code block rendering -- syntax highlighting, horizontal scroll, padding, border-radius, and theme colors remain unchanged

### US-003: Box-drawing content detection and classification
**As a** Claudius user viewing a code block that contains box-drawing characters,
**I want** that block to automatically receive tighter line-height and spacing,
**So that** vertical box-drawing connections (like `│` across lines) don't have gaps.

**Acceptance Criteria:**
- [ ] R-003.1: During markdown rendering, code block content is scanned for characters in the U+2500-U+257F (box-drawing) and U+2580-U+259F (block element) Unicode ranges
- [ ] R-003.2: Code blocks containing 3 or more box-drawing/block element characters receive a CSS class (e.g., `code-block--box-drawing`)
- [ ] R-003.3: The box-drawing CSS class sets `line-height: 1` and `letter-spacing: 0` on the code element
- [ ] R-003.4: The threshold of 3 characters prevents false positives from incidental single-character usage
- [ ] R-003.5: Detection runs within the existing `fenceRenderer` in `useMarkdown.ts` -- no new markdown-it plugin required

### US-004: Canvas overlay for pixel-perfect box-drawing (Phase 2)
**As a** Claudius user viewing complex box-drawing compositions,
**I want** box-drawing and block element characters rendered as vector paths on a Canvas 2D overlay,
**So that** subpixel gaps, anti-aliasing artifacts, and zoom-level misalignment are eliminated entirely.

**Acceptance Criteria:**
- [ ] R-004.1: A Canvas 2D element is positioned absolutely over code blocks that contain box-drawing characters
- [ ] R-004.2: Box-drawing characters (U+2500-U+257F) and block elements (U+2580-U+259F) are drawn as geometric vector paths on the canvas, not as font glyphs
- [ ] R-004.3: The DOM text for canvas-drawn characters is set to `color: transparent` so the font glyph is hidden but the character remains selectable and searchable (Ctrl+F)
- [ ] R-004.4: Vector path definitions are derived from xterm.js `CustomGlyphs.ts` (MIT licensed) covering ~160 box-drawing and block element glyphs
- [ ] R-004.5: Canvas foreground color is read from CSS custom properties (`--text-default` or the shiki token color) to remain theme-aware
- [ ] R-004.6: Canvas dimensions match the code block's pixel dimensions; a `ResizeObserver` keeps them synchronized on container resize, font size change, or zoom

### US-005: Canvas overlay performance during streaming
**As a** Claudius user receiving a streaming response containing box-drawing code blocks,
**I want** the canvas overlay to update incrementally without jank,
**So that** streaming performance is not degraded by the overlay rendering.

**Acceptance Criteria:**
- [ ] R-005.1: Canvas redraws are batched via `requestAnimationFrame` -- multiple streaming token arrivals within a single frame produce at most one canvas update
- [ ] R-005.2: Only new or changed cells are drawn on each update (differential rendering), not the entire canvas
- [ ] R-005.3: Common box-drawing glyphs are pre-rendered at the current font size into a glyph cache (offscreen canvas or ImageData) at initialization, avoiding per-character path recalculation
- [ ] R-005.4: A streaming update for a code block with 50 box-drawing characters completes within 4ms (well under the 16ms frame budget at 60Hz)
- [ ] R-005.5: Code blocks scrolled out of view skip canvas rendering entirely (via `IntersectionObserver`)

### US-006: Accessibility and text interaction preservation
**As a** Claudius user who relies on text selection, copy/paste, Ctrl+F search, or screen readers,
**I want** the canvas overlay to not break any text interaction capabilities,
**So that** the visual enhancement doesn't come at the cost of usability.

**Acceptance Criteria:**
- [ ] R-006.1: Text selection in code blocks with canvas overlays works identically to code blocks without overlays -- users can click-drag to select text including box-drawing characters
- [ ] R-006.2: Ctrl+C copies the correct Unicode characters (including box-drawing chars), not blank text or canvas pixels
- [ ] R-006.3: Ctrl+F (browser find) locates box-drawing characters in overlaid code blocks
- [ ] R-006.4: The canvas element has `pointer-events: none` so mouse interactions pass through to the underlying DOM text
- [ ] R-006.5: Screen readers read the DOM text layer -- the canvas is decorative only (`aria-hidden="true"` on the canvas element)

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| Font `@font-face` declaration | Unit | Verify WOFF2 file exists at expected path and `@font-face` CSS is syntactically correct |
| `--font-mono` theme value | Unit | Verify `applyTheme()` sets the updated font stack including JetBrains Mono |
| Box-drawing detection | Unit | Test detection regex/function against: no box-drawing (returns false), 1-2 chars (returns false), 3+ chars (returns true), mixed content, empty string |
| `fenceRenderer` classification | Unit | Test that `fenceRenderer` adds the box-drawing CSS class when content matches, and omits it when it doesn't |
| CSS properties on code blocks | Unit | Verify `markdown.css` includes `font-variant-ligatures`, `text-rendering`, `font-variant-numeric`, `max-width: round()` |
| Canvas overlay positioning | Integration | Verify canvas dimensions match code block dimensions after render |
| Canvas glyph rendering | Unit | Test that vector path functions produce correct canvas draw calls for representative box-drawing chars (`─`, `│`, `┌`, `┘`, `┼`) |
| Streaming canvas update | Integration | Test that multiple rapid content appends produce a single canvas redraw per frame |
| IntersectionObserver skip | Unit | Test that off-screen code blocks do not trigger canvas rendering |
| Theme reactivity | Integration | Test that changing the theme updates canvas foreground color without manual refresh |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- Full terminal emulation (PTY, ANSI escape processing, cursor management)
- Streaming markdown parser replacement (the existing markdown-it + shiki pipeline is retained; incremental parsing is a separate future enhancement)
- WebGL rendering (excluded due to Tauri WebGL performance bug #8020)
- Mobile or touch device rendering
- CJK double-width character handling (inherently 2-cell; no CSS trick fixes this)
- Emoji width normalization in code blocks
- Phase 3 optimizations (texture atlas, damage tracking, OffscreenCanvas in Worker) -- deferred until Phase 2 performance is evaluated
- Font bundling for weights beyond regular 400 (bold/italic can be added later if needed)
- Monaspace font evaluation (deferred as future upgrade candidate)

## Dependencies

- **JetBrains Mono WOFF2**: Download from [JetBrains Mono releases](https://github.com/JetBrains/JetBrainsMono/releases) -- OFL licensed, free to bundle
- **xterm.js CustomGlyphs.ts**: Vector path definitions for box-drawing glyphs -- MIT licensed, used as reference/ported code (not a runtime dependency)
- **Existing markdown pipeline**: `useMarkdown.ts` (markdown-it + shiki) -- Phase 1 modifies the fence renderer; Phase 2 adds a post-render hook
- **Ink-Pixel Dark theme**: `src/core/theme/themes/ink-pixel/theme.ts` -- font stack updated in the theme definition
- **Canvas 2D API**: Available in all WebView2 versions, no polyfill needed
- **ResizeObserver / IntersectionObserver**: Available in all WebView2 versions
- **CSS `round()` function**: Supported in Chromium 125+ (WebView2 inherits Chrome; current minimum is well above this)

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Research Synthesis | `docs/research/20260317-terminal-quality-rendering/02-synthesis.md` | Primary research driving this spec -- architecture recommendation, risk assessment, effort estimates |
| Font+CSS Deep Dive | `docs/research/20260317-terminal-quality-rendering/02-research/dive-font-css-solutions.md` | Composite CSS recipe, font comparison, fallback strategy |
| Streaming Perf Dive | `docs/research/20260317-terminal-quality-rendering/02-research/dive-streaming-performance.md` | Frame budget analysis, streaming pipeline, canvas overlay lifecycle |
| Research Purpose | `docs/research/20260317-terminal-quality-rendering/01-purpose.md` | Problem statement, goals, success criteria |
| Coding Standards | `docs/standards.md` | Module boundaries, naming, testing conventions |
| Current Markdown CSS | `src/assets/styles/markdown.css` | Existing code block styles to be enhanced |
| Current Markdown Renderer | `src/composables/useMarkdown.ts` | `fenceRenderer` where box-drawing detection will be added |
| Theme Definition | `src/core/theme/themes/ink-pixel/theme.ts` | Current `--font-mono` value to be updated |
| Theme Applier | `src/core/theme/apply-theme.ts` | How `--font-mono` is set on the document |
| Typography System | `src/assets/styles/typography.css` | `.type-mono` class definition |
| Web Portability ADR | `docs/adr/009-web-portability.md` | Constraint: UI must remain web-deployable (no Tauri-only APIs in rendering) |
| Design System Spec | `docs/specs/20260313-design-system-ink-pixel/` | Font decisions, CSS custom property naming, theme architecture |

## Open Questions

- [ ] OQ-1: Should the box-drawing CSS class also apply `-webkit-font-smoothing: none` (disables anti-aliasing entirely) for sharper box-drawing rendering, or does that make regular text in the same block look worse?
- [ ] OQ-2: For Phase 2 canvas overlay, should the glyph cache be invalidated on browser zoom change (detectable via `window.visualViewport.scale` or `matchMedia` for `resolution`), or is `ResizeObserver` sufficient to catch dimension changes?
- [ ] OQ-3: The existing Google Fonts link in `index.html` loads Press Start 2P and Silkscreen alongside Source Code Pro. Removing Source Code Pro from that link while keeping the other two requires modifying the URL -- should we also bundle those pixel fonts locally, or keep them on Google Fonts?
- [ ] OQ-4: Should Phase 1 (CSS hardening) and Phase 2 (canvas overlay) be separate specs with separate task lists, or a single spec with phased tasks? The research recommends shipping Phase 1 first and evaluating before committing to Phase 2.

## Review

_Not yet reviewed. Run `/spec-review terminal-quality-code-rendering` to analyze this document against the codebase._
