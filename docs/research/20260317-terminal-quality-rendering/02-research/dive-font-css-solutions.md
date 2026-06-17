# Deep Dive: Font and CSS Solutions for Monospace Alignment

> **Dived:** 2026-03-17
> **Topic cluster:** Font and CSS Solutions for Monospace Alignment
> **Goals:** G1 (pixel-perfect alignment), G2 (code block quality), G3 (WebView2 compatible), G4 (streaming perf)

---

## Executive Summary

Pure CSS + the right font can get us to **~90% quality** for code blocks and simple box-drawing, but **cannot achieve pixel-perfect alignment** (G1) for complex box-drawing compositions. The remaining 10% — subpixel gaps between adjacent box-drawing characters, font fallback width mismatches, and line-height vertical gaps — requires programmatic rendering. However, the CSS approach is the right **default** for all content, with canvas as a targeted fallback for blocks containing box-drawing/block element Unicode.

**Bottom line:** CSS-first with canvas escalation. Not CSS-only, not canvas-only.

---

## Finding 1: "The Monospace Web" — Proven CSS Grid Recipe

### Source
- [The Monospace Web](https://owickstrom.github.io/the-monospace-web/) by Oskar Wickstrom
- [How I Built "The Monospace Web"](https://wickstrom.tech/2024-09-26-how-i-built-the-monospace-web.html)

### What It Proves

A complete website built on a character cell grid using pure CSS + JetBrains Mono. Every element — text, tables, images, navigation — aligns to a grid measured in `ch` units horizontally and `line-height` units vertically. Box-drawing characters render correctly within `<pre>` blocks.

### The Complete CSS Recipe

```css
:root {
  --line-height: 1.2rem;
  --border-thickness: 2px;
  font-variant-numeric: tabular-nums lining-nums;
  font-weight: 500;
}

body {
  font-family: "JetBrains Mono", monospace;
  padding: var(--line-height) 2ch;
  max-width: calc(min(80ch, round(down, 100%, 1ch)));
}
```

Key techniques:
- **`round(down, 100%, 1ch)`** — snaps container width to whole character cells, preventing partial-character columns
- **`ch` units everywhere** — all horizontal measurements in character widths
- **`--line-height` var** — all vertical measurements in line-height multiples
- **`font-variant-numeric: tabular-nums lining-nums`** — forces uniform number widths
- **JetBrains Mono at 120% line-height** — the highest line-height before box-drawing characters develop vertical gaps

### What It Doesn't Solve

- **Subpixel gaps** between adjacent box-drawing characters at certain zoom levels
- **Font fallback** — if a glyph isn't in JetBrains Mono, the browser silently substitutes from a different font with potentially different advance widths
- **Non-text content** — images and media require JavaScript for grid alignment (not relevant to us)
- The project author acknowledges this is an aesthetic/layout solution, not a pixel-perfect terminal emulator

### Relevance to Claudius

**High.** This recipe is directly applicable to our code blocks. The `round()` + `ch` unit technique should be adopted for all `<pre>` and `<code>` container sizing. The recipe is zero-cost — pure CSS, no JavaScript, no architectural changes to our markdown-it + shiki pipeline.

---

## Finding 2: Font Comparison — JetBrains Mono vs Monaspace vs Cascadia

### JetBrains Mono

- **Box-drawing:** Fixed in v1.0.4 — gaps between adjacent box-drawing characters eliminated. Characters span full cell height.
- **Line-height tolerance:** Works up to ~120% before vertical gaps appear — the best of any tested font.
- **Glyph coverage:** Good for Latin, Cyrillic, Greek. Full box-drawing block (U+2500–U+257F). Missing some exotic Unicode that triggers fallback.
- **Web font size:** ~100KB woff2 for regular weight.
- **Gotcha:** JetBrains Mono includes programming ligatures by default. Must disable with `font-variant-ligatures: none` or ligatures will break character grid alignment.
- **Proven in production:** Used by "The Monospace Web" project specifically for its box-drawing quality.

Sources: [JetBrains Mono releases](https://github.com/JetBrains/JetBrainsMono/releases/tag/v1.0.4), [Issue #165](https://github.com/JetBrains/JetBrainsMono/issues/165)

### GitHub Monaspace

- **Box-drawing:** Full suite added in v1.200, width-axis compliant (box-drawing respects the font's width axis setting).
- **Texture healing:** Novel feature that adjusts glyph drawings within fixed-width cells for visual balance. **Does NOT break monospace grid** — alternate glyphs never change advance width, only the drawing within the cell boundary. Controlled via `calt` OpenType feature, disableable with `font-feature-settings: "calt" 0`.
- **Five variants:** Neon, Argon, Xenon, Radon, Krypton — all metrics-compatible, mixable.
- **Variable font:** Weight, width, and italic axes. Single file per family.
- **Glyph coverage:** 850+ glyphs added in v1.200. Nerd Fonts support adds ~10,000 more.
- **Risk:** Texture healing may confuse users who expect strict monospace character alignment in code blocks. For code display (not editing), this is likely a non-issue — but it should be disabled for ASCII art / box-drawing blocks where visual density tricks would be counterproductive.

Sources: [Monaspace v1.200 release](https://github.com/githubnext/monaspace/releases/tag/v1.200), [Texture Healing docs](https://github.com/githubnext/monaspace/blob/main/docs/Texture%20Healing.md)

### Cascadia Code / Cascadia Mono

- **Box-drawing:** Full support for U+2500–U+257F (box-drawing) and U+2580–U+259F (block elements). Recent versions add quadrants, sextants, octants, and legacy computing symbols.
- **Variants:** Cascadia Code (with ligatures) vs Cascadia Mono (without ligatures). **Use Cascadia Mono** for grid alignment — avoids the ligature footgun entirely.
- **Platform integration:** Ships with Windows, so it's guaranteed available in WebView2 without any web font loading.
- **Glyph coverage:** Comprehensive BMP coverage including Latin, Greek, Cyrillic, math symbols.
- **Line-height tolerance:** Moderate — some reports of gaps at certain sizes, not as robust as JetBrains Mono.

Sources: [Cascadia Code repo](https://github.com/microsoft/cascadia-code), [Issue #11](https://github.com/microsoft/cascadia-code/issues/11)

### Font Recommendation

| Criterion | JetBrains Mono | Monaspace | Cascadia Mono |
|-----------|---------------|-----------|---------------|
| Box-drawing quality | Best | Very good | Good |
| Line-height tolerance | 120% | Untested | ~110% |
| Ligature safety | Needs disabling | Needs disabling | Mono variant = no ligatures |
| Web font required | Yes | Yes | No (ships with Windows) |
| Variable font | No | Yes (3 axes) | Yes (weight) |
| Exotic glyph coverage | Good | Excellent (with Nerd Fonts) | Excellent |
| Proven for CSS grids | Yes (Monospace Web) | No | No |

**Primary recommendation:** JetBrains Mono — best box-drawing quality at elevated line-heights, proven in CSS grid projects, and widely adopted.

**Fallback strategy:** `font-family: "JetBrains Mono", "Cascadia Mono", monospace, monospace` — the double-`monospace` declaration fixes the [well-known browser sizing bug](https://meyerweb.com/eric/thoughts/2010/02/12/fixed-monospace-sizing/) where monospace fonts render smaller than surrounding text.

---

## Finding 3: Browser Font Fallback — The Silent Grid Breaker

### The Problem

Browsers perform font selection **per-character**. When the primary font lacks a glyph, the browser silently substitutes from the next font in the stack — potentially a proportional font with completely different advance widths. This breaks monospace alignment for any line containing the substituted character.

This is the single biggest threat to CSS-based monospace grids. You can get every CSS property right and still have alignment break because of a single Unicode character that triggers fallback.

### Where It Happens

- Emoji in code comments
- Non-Latin scripts (CJK characters are double-width)
- Mathematical symbols not in the primary font
- Obscure Unicode box-drawing variants (U+2580–U+259F block elements are less consistently covered than U+2500–U+257F box-drawing)
- Nerd Font / powerline symbols

### CSS Mitigations

1. **`@font-face` with `size-adjust`** — scale fallback fonts to match primary font metrics:
   ```css
   @font-face {
     font-family: "Mono Fallback";
     src: local("Courier New");
     size-adjust: 105%;  /* tweak to match JetBrains Mono */
     ascent-override: 95%;
     descent-override: 22%;
   }
   ```
   For monospace fonts, `size-adjust` can be calculated exactly (not approximated) because all characters share identical widths.

2. **Forced character width via `display: inline-block; width: 1ch`** — wrapping each character in a span forces consistent width. Massive DOM overhead, but effective for specific problem characters.

3. **Choose a primary font with maximum glyph coverage** — reduces fallback frequency. Monaspace + Nerd Fonts has the widest coverage.

### What Can't Be Fixed

- CJK characters are inherently double-width — no CSS trick makes them single-width
- Emoji are variable-width by design
- If the fallback font has different vertical metrics, line height shifts on lines containing fallback glyphs

### Relevance to Claudius

**Medium-high.** For regular code blocks (G2), font fallback rarely matters — code is predominantly ASCII. For box-drawing content (G1), the risk is real but manageable by choosing a font with complete U+2500–U+257F coverage (all three recommended fonts have this). The real danger is AI-generated content containing unexpected Unicode — which is exactly the kind of content Claude produces.

---

## Finding 4: The Composite CSS Recipe

Synthesizing all findings into a single actionable CSS recipe for Claudius code blocks:

```css
/* === Font Stack === */
@font-face {
  font-family: "JetBrains Mono";
  src: url("/fonts/JetBrainsMono-Regular.woff2") format("woff2");
  font-weight: 400;
  font-display: swap;
}

/* === Code Block Container === */
.code-block {
  /* Font */
  font-family: "JetBrains Mono", "Cascadia Mono", monospace, monospace;
  font-size: 14px;

  /* Kill ligatures and ensure grid-safe rendering */
  font-variant-ligatures: none;
  font-variant-numeric: tabular-nums lining-nums;
  text-rendering: optimizeSpeed;  /* prevents optimizeLegibility from re-enabling ligatures */
  -webkit-font-smoothing: antialiased;

  /* Whitespace: pre for box-drawing, pre-wrap for regular code */
  white-space: pre;
  overflow-x: auto;

  /* Grid-snapped container width */
  max-width: calc(min(80ch, round(down, 100%, 1ch)));

  /* Line height: 1.0 for box-drawing, 1.4 for regular code */
  line-height: 1.4;
}

/* === Box-Drawing / ASCII Art Blocks === */
.code-block--ascii-art {
  line-height: 1.0;  /* no vertical gaps between box-drawing chars */
  white-space: pre;   /* never wrap */
  overflow-x: auto;
}
```

### What This Gets Us

| Goal | CSS Recipe Score | Notes |
|------|-----------------|-------|
| G1 (pixel-perfect alignment) | ~85-90% | Works for simple box-drawing; fails at subpixel level for complex compositions |
| G2 (code block quality) | 95%+ | Excellent — shiki syntax highlighting untouched, font rendering improved |
| G3 (WebView2 compatible) | 100% | All CSS properties supported in Chromium/WebView2 |
| G4 (streaming perf) | 100% | Zero overhead — pure CSS, no JavaScript in render path |

### The Remaining ~10% Gap (CSS vs Canvas)

| Problem | CSS Can Fix? | Canvas Fixes? |
|---------|-------------|---------------|
| Subpixel gaps between adjacent box-drawing chars | No — browser anti-aliasing | Yes — exact pixel coordinates |
| Font fallback width mismatch | Partially (size-adjust) | Yes — programmatic drawing |
| Line-height vertical gaps in box-drawing | Yes (line-height: 1.0) | Yes — cell grid |
| Zoom-level dependent misalignment | No — browser rounding | Yes — scale-aware rendering |
| Complex Unicode block elements (U+2580–U+259F) | Font-dependent | Yes — geometric primitives |

---

## Finding 5: ASTA Framework — Validation of the CSS Grid Approach

The [ASTA framework](https://github.com/anton-io/asta) is a monospace CSS framework that builds entire UIs on character grids. It validates that the `ch`-unit approach works for layout but — like The Monospace Web — uses JetBrains Mono and relies on the font for glyph-level rendering quality. ASTA doesn't attempt box-drawing alignment; it's a layout framework, not a rendering solution.

**Takeaway:** CSS character grids are a proven pattern for layout. The unsolved problem is always at the glyph rendering level within cells.

---

## Answers to Key Questions

### Can pure CSS + the right font get us to "good enough" without canvas?

**Yes, for ~90% of content.** Regular code blocks, simple tables drawn with `|` and `-`, and basic box-drawing will look good. Complex box-drawing compositions (nested boxes, dashed lines mixed with solid, block elements for progress bars) will have visible artifacts at some zoom levels. Whether "good enough" depends on how much box-drawing content Claude actually produces — if it's rare, CSS-only may be pragmatically sufficient.

### What's the gap between the CSS approach and the canvas approach?

The gap is **subpixel precision**. CSS relies on the browser's font rasterizer, which makes independent decisions per glyph about anti-aliasing, hinting, and subpixel positioning. Canvas draws at exact pixel coordinates, guaranteeing that adjacent lines connect. The gap is most visible at:
- Line junctions (where `─` meets `│` to form `┼`)
- Dashed/dotted line characters (where gaps must be consistent)
- Block elements (where fill must be exact to the cell boundary)
- Non-100% zoom levels (where browser rounding introduces inconsistency)

For regular code text, there is **zero gap** — CSS rendering is actually superior because it provides native text selection, accessibility, and syntax highlighting via HTML/CSS.

### Which font has the best glyph coverage for our needs?

**JetBrains Mono** for primary rendering — best box-drawing at elevated line-heights, proven in CSS grid projects. **Cascadia Mono** as fallback — ships with Windows (no web font load), excellent glyph coverage including modern block elements. **Monaspace** is the most technically advanced but unproven for CSS grid work and texture healing adds complexity.

### Is there a CSS-only solution for 95% of cases with canvas as fallback for 5%?

**Yes, and this is the recommended approach.** The detection heuristic is straightforward:

1. During markdown parsing, scan code fence content for Unicode in ranges U+2500–U+257F (box-drawing) and U+2580–U+259F (block elements)
2. If none found: render with DOM + CSS (the 95% path)
3. If found: render with Canvas 2D cell grid (the 5% path)

This preserves our entire markdown-it + shiki pipeline for the common case while providing pixel-perfect rendering for the content that actually needs it. The CSS recipe above should be applied to ALL code blocks regardless — it improves rendering quality even for blocks that don't need canvas.

---

## Recommendation for Claudius

### Phase 1: CSS Recipe (Immediate, Zero-Risk)

Apply the composite CSS recipe to all code blocks. This is pure CSS, no architectural changes, and improves rendering quality for everything. Estimated effort: 1-2 SP.

### Phase 2: Font Bundling (Low Risk)

Bundle JetBrains Mono woff2 files with the Tauri app. Fall back to Cascadia Mono (system font on Windows). This eliminates font loading latency and guarantees the font we've optimized for. Estimated effort: 1-2 SP.

### Phase 3: Canvas Escalation (Medium Risk, Deferred)

Build a Canvas 2D renderer for code blocks containing box-drawing/block element Unicode. This is the "last mile" for G1 pixel-perfect alignment. Only needed if box-drawing quality with the CSS recipe alone is insufficient in practice. Estimated effort: 8-13 SP.

**The CSS recipe should be shipped first and evaluated in real use before investing in canvas rendering.**

---

## Sources

- [The Monospace Web](https://owickstrom.github.io/the-monospace-web/)
- [How I Built "The Monospace Web"](https://wickstrom.tech/2024-09-26-how-i-built-the-monospace-web.html)
- [JetBrains Mono v1.0.4 Release](https://github.com/JetBrains/JetBrainsMono/releases/tag/v1.0.4)
- [JetBrains Mono Box-Drawing Issue #165](https://github.com/JetBrains/JetBrainsMono/issues/165)
- [Monaspace v1.200 Release](https://github.com/githubnext/monaspace/releases/tag/v1.200)
- [Monaspace Texture Healing](https://github.com/githubnext/monaspace/blob/main/docs/Texture%20Healing.md)
- [Cascadia Code](https://github.com/microsoft/cascadia-code)
- [Chrome Font Fallbacks](https://developer.chrome.com/blog/font-fallbacks)
- [CSS round() Function](https://developer.mozilla.org/en-US/docs/Web/CSS/round)
- [Fixed Monospace Sizing Bug](https://meyerweb.com/eric/thoughts/2010/02/12/fixed-monospace-sizing/)
- [Unicode Characters in Monospace Fonts](https://www.w3tutorials.net/blog/how-to-display-special-unicode-characters-using-monospace-font-in-html-with-preserved-character-width/)
- [ASTA Monospace Framework](https://github.com/anton-io/asta)
