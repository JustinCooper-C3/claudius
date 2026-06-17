# Terminal-Quality Rendering — Research Synthesis

> **Project:** `20260317-terminal-quality-rendering`
> **Date:** 2026-03-17
> **Status:** Complete
> **Input:** 12 scout reports, 43+ findings across 4 scout domains

---

## Executive Summary

Box-drawing misalignment in browsers is a **triple-layered problem**: font glyph coverage, CSS layout behavior, and the browser rendering engine itself. No single fix addresses all three. The universal solution across every modern terminal emulator (Kitty, xterm.js, Alacritty, gnome-terminal, Konsole) is the same: **bypass font rendering entirely for geometric characters and draw them programmatically.**

For Claudius, the recommended approach is a **two-phase strategy**: ship a CSS-only "80% solution" immediately (zero architecture changes), then build a targeted Canvas 2D overlay for the remaining 20% — programmatic box-drawing and block element rendering — in a follow-up spec.

---

## Answers to Open Questions

| Question | Answer |
|----------|--------|
| Font problem, CSS problem, or rendering engine problem? | All three. Fonts lack complete glyphs, CSS can't enforce cell grids, and browsers anti-alias gaps between adjacent box-drawing chars. |
| Should code blocks and ASCII art use different rendering? | Yes. Regular code: DOM + shiki (current pipeline). Box-drawing/ASCII art: CSS hardening first, Canvas overlay later. |
| Is xterm.js viable for just code/ASCII portions? | No. Its fixed viewport model (rows x cols) is "incredibly laggy" for auto-growing height. Too heavy for inline code blocks in chat. |
| Best font for box-drawing + regular code? | JetBrains Mono (tolerates line-height up to 120%, box-drawing fixed in v1.0.4). Cascadia Mono as secondary. Monaspace as future option. |
| Does VS Code terminal use DOM or canvas? | Terminal: Canvas/WebGL (via xterm.js). Editor: DOM with fonts. Two different approaches for two different needs. |

---

## Key Findings

### 1. Font Rendering Cannot Achieve Pixel-Perfect Box Drawing

Every terminal emulator that tried font-based box-drawing eventually abandoned it:

- **Kitty** (pioneer): Called font-based box-drawing "a lost cause." Generates U+2500-259F as geometric primitives.
- **xterm.js**: Draws ~800 box-drawing, block element, and Powerline glyphs as canvas vector paths since v4.14.0.
- **Browser-specific problems**: Per-character font fallback breaks width consistency. Anti-aliasing creates sub-pixel gaps between adjacent chars. Any `line-height > 100%` introduces vertical gaps.

**Conclusion:** Fonts get you 80% of the way. The last 20% requires programmatic rendering.

### 2. CSS Can Get Surprisingly Close

The "Monospace Web" project by Oskar Wickstrom proved that careful CSS gets close to pixel-perfect in Chromium:

- JetBrains Mono + `ch`-unit grid
- `font-variant-ligatures: none; text-rendering: optimizeSpeed; font-variant-numeric: tabular-nums lining-nums`
- `round(down, 100%, 1ch)` for grid-snapped container sizing
- `line-height: 1` for box-drawing blocks (critical — any extra line-height breaks vertical connections)
- `white-space: pre; overflow-x: auto` (never `pre-wrap` for ASCII art)

**Gotcha:** `text-rendering: optimizeLegibility` (common in CSS resets) silently re-enables ligatures, undoing explicit ligature disabling.

### 3. Canvas 2D Is the Right Rendering Target (Not WebGL)

- **Tauri WebGL performance bug** (issue #8020): WebGL runs significantly slower in Tauri production builds vs standalone browser. Affects both Windows and macOS. Closed "not planned" with no fix. This is a critical risk.
- **Canvas 2D is unaffected** and delivers 5-45x improvement over DOM (per VS Code measurements).
- **WebGL's additional speedup** (300-900% over Canvas) is unnecessary for our use case — we're rendering static code blocks, not streaming terminal output at 144 FPS.

### 4. The Hybrid DOM+Canvas Architecture Is the Consensus

Every rendering comparison converged on the same recommendation:

```
Regular code text  -->  DOM (markdown-it + shiki, existing pipeline)
Box-drawing chars  -->  Canvas 2D overlay (programmatic vector paths)
Block elements     -->  Canvas 2D overlay (geometric rectangles)
```

This preserves: text selection, Ctrl+F search, accessibility, syntax highlighting, theme integration. Canvas only handles the ~800 characters that fonts can't render correctly.

### 5. Streaming Performance Is Manageable

- **Streamdown** (Vercel): Memoized block rendering prevents re-parse on each token. `remend` handles incomplete code fences during streaming.
- **Shiki gotcha**: Async initialization causes flickering in virtual/recycled DOM. Pre-initialize highlighter and cache output.
- **Differential rendering** (VS Code pattern): Track per-cell state, only redraw changed cells. For streaming, append-only updates are cheap.
- **OffscreenCanvas**: Available in WebView2, enables off-main-thread rendering for the Canvas overlay if needed.

### 6. xterm.js Is Not Suitable for Our Use Case

Despite being the gold standard for web terminal rendering, xterm.js doesn't fit:

- **Fixed viewport model**: Rows x cols deeply embedded. Auto-growing height is "incredibly laggy" per maintainers.
- **Full terminal overhead**: We don't need PTY, ANSI escape processing, cursor management, input handling.
- **Per-block instantiation**: Creating a terminal widget per code block in the chat is heavyweight and would fight the scroll model.

However, xterm.js's **custom glyph system** (vector path definitions for box-drawing) is the blueprint for our own Canvas 2D renderer.

---

## Recommended Architecture

### Phase 1: CSS Hardening (Zero Architecture Changes)

Apply the composite CSS recipe to the existing markdown-it + shiki pipeline. This is an afternoon of work and gets 80% of the visual quality improvement.

**Font stack:**
```css
font-family: "JetBrains Mono", "Cascadia Mono", "Fira Code", "Consolas", monospace, monospace;
```

**Code block CSS:**
```css
.code-block {
  font-variant-ligatures: none;
  font-variant-numeric: tabular-nums lining-nums;
  text-rendering: optimizeSpeed;
  white-space: pre;
  overflow-x: auto;
  max-width: round(down, 100%, 1ch);
}
```

**Box-drawing blocks (detected by content):**
```css
.code-block--box-drawing {
  line-height: 1;
  letter-spacing: 0;
}
```

**Detection heuristic:** During markdown rendering, scan code block content for characters in U+2500-259F. If present, apply the box-drawing CSS class.

**Deliverables:**
- JetBrains Mono WOFF2 bundled as web font
- CSS class for code blocks with box-drawing content
- markdown-it plugin or post-processor to detect and classify blocks
- Playground HTML to validate rendering

### Phase 2: Canvas Box-Drawing Overlay (Targeted Enhancement)

For content where CSS alone still shows gaps (adjacent box-drawing characters with anti-aliasing artifacts), add a Canvas 2D overlay that programmatically draws the geometric characters.

**Architecture:**

```
Code Block Component
  |
  +-- DOM Layer (text, syntax highlighting, selection)
  |     rendered by shiki, user can select/copy/search
  |
  +-- Canvas Overlay (box-drawing + block elements only)
        positioned absolutely over DOM layer
        draws ~800 geometric glyphs as vector paths
        DOM text for those chars made transparent (color: transparent)
```

**How it works:**
1. Code block renders normally via shiki (DOM)
2. Post-render scan identifies box-drawing character positions (row, col)
3. Canvas element sized to match the code block's pixel dimensions
4. Cell dimensions calculated from font metrics (`measureText()` or hidden element `getBoundingClientRect()`)
5. For each box-drawing char: draw the geometric primitive at the calculated cell position
6. DOM chars at those positions set to `color: transparent` (preserves selection/copy)

**Key implementation details:**
- Vector path definitions borrowed from xterm.js `CustomGlyphs.ts` (MIT licensed)
- Lines extend slightly beyond cell boundaries and get clipped — eliminates anti-aliasing gaps
- Glyph cache: pre-render common box-drawing chars at current font size into an offscreen canvas
- Resize: recalculate cell dimensions and redraw on font size or container change
- Theme-aware: read foreground color from CSS custom properties

**Streaming considerations:**
- Differential update: only draw new/changed cells when content appends
- Debounce canvas redraws to batch streaming token arrivals
- OffscreenCanvas available if main-thread rendering becomes a bottleneck

### Phase 3: Advanced Optimizations (If Needed)

Only pursue if Phase 2 performance is insufficient:

- **Texture atlas**: Pre-rasterize all box-drawing glyphs at the current font size into a single offscreen canvas. `drawImage()` from atlas instead of re-drawing paths per character.
- **Damage tracking**: Maintain a cell state model, only redraw cells that changed between frames.
- **WebGL upgrade**: If Tauri resolves issue #8020, migrate Canvas 2D to WebGL for GPU-accelerated rendering.
- **OffscreenCanvas in Worker**: Move all canvas rendering to a Web Worker for zero main-thread impact.

---

## Font Evaluation Summary

| Font | Box-Drawing Coverage | Line-Height Tolerance | Web Font | Recommendation |
|------|---------------------|----------------------|----------|----------------|
| JetBrains Mono | Full (fixed v1.0.4) | Up to 120% | WOFF2 available | **Primary choice** |
| Cascadia Mono | Full (DWrite-aligned) | Good at 100% | WOFF2 available | Secondary choice |
| Monaspace (GitHub) | Full (v1.2) | Width-axis aware | WOFF2 available | Future upgrade |
| Fira Code | Claimed full | Good | WOFF2 + variable | Avoid (ligature complexity) |
| Consolas | Full (reference impl) | Standard | System font only | Fallback only |

**Recommendation:** JetBrains Mono as primary, Cascadia Mono as first fallback. Both have proven box-drawing support and are available as WOFF2 web fonts. Monaspace is worth evaluating once it matures further.

---

## Risk Assessment

| Risk | Severity | Mitigation |
|------|----------|------------|
| Tauri WebGL perf degradation (#8020) | High | Use Canvas 2D, not WebGL. Reassess if Tauri fixes the issue. |
| Canvas overlay z-index / positioning drift | Medium | Use ResizeObserver to keep canvas aligned with DOM layer. |
| Font loading flash (FOUT) | Low | Bundle JetBrains Mono WOFF2, use `font-display: block`. |
| Box-drawing detection false positives | Low | Only classify blocks with >3 box-drawing chars as box-drawing blocks. |
| Canvas breaks text selection for box-drawing chars | Low | `color: transparent` on DOM text preserves selection; canvas is visual-only. |
| Shiki async initialization flickering | Medium | Pre-initialize highlighter at app startup, cache output per language. |

---

## Implementation Effort Estimate

| Phase | Scope | Effort (SP) | Dependencies |
|-------|-------|-------------|--------------|
| Phase 1: CSS Hardening | Font bundle, CSS classes, detection heuristic | 5-8 | None |
| Phase 2: Canvas Overlay | Canvas renderer, vector glyphs, DOM integration | 13-21 | Phase 1 |
| Phase 3: Optimizations | Texture atlas, damage tracking, worker thread | 8-13 | Phase 2, only if needed |

**Recommendation:** Spec and execute Phase 1 immediately. Evaluate results visually. Only proceed to Phase 2 if box-drawing quality is still insufficient after CSS hardening.

---

## Sources (Top References)

| Source | Relevance |
|--------|-----------|
| [The Monospace Web](https://wickstrom.tech/2024-09-26-how-i-built-the-monospace-web.html) | CSS grid alignment reference implementation |
| [xterm.js Custom Glyphs #2409](https://github.com/xtermjs/xterm.js/issues/2409) | Vector box-drawing glyph system |
| [VS Code Terminal Performance](https://code.visualstudio.com/blogs/2017/10/03/terminal-renderer) | Canvas + texture atlas architecture |
| [Kitty Box Drawing Discussion](https://github.com/kovidgoyal/kitty/discussions/7680) | Industry consensus on programmatic rendering |
| [Tauri WebGL Issue #8020](https://github.com/tauri-apps/tauri/issues/8020) | WebGL risk in Tauri |
| [Streamdown (Vercel)](https://github.com/vercel/streamdown) | Streaming markdown memoization patterns |
| [JetBrains Mono #165](https://github.com/JetBrains/JetBrainsMono/issues/165) | Font box-drawing gap fix |
| [Canvas Text Accessibility (MDN)](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Drawing_text) | Canvas accessibility limitations |
