# F07: Browser Monospace Grid Rendering Challenges

> **Status:** unclaimed
> **Scout:** GUI Terminal Implementations
> **Relevance:** G1 (pixel-perfect alignment), G3 (WebView2 constraints)

## Summary

Web browsers are fundamentally hostile to character-cell grids. Font hinting, variable-width Unicode, subpixel rendering, and CSS layout engines all conspire against pixel-perfect alignment. This finding catalogs the specific problems and known CSS-level mitigations.

## Key Findings

### Why Browsers Break Box Drawing

1. **Font metrics inconsistency**: Even monospace fonts don't render all Unicode characters at identical widths. Box-drawing chars often fall back to a different font with different metrics.
2. **Subpixel rendering**: Browsers apply subpixel anti-aliasing that can shift glyph edges by fractional pixels, creating visible gaps between "connected" lines.
3. **Line-height gaps**: Any `line-height` above 100% creates vertical gaps between block elements and box-drawing lines. JetBrains Mono tolerates up to ~120% before breaking; most fonts break above 110%.
4. **Font substitution**: If the primary font lacks a glyph, the browser silently substitutes from a fallback — potentially a proportional font with different advance widths.
5. **CSS layout overhead**: Even with `display: grid` or `white-space: pre`, the browser's layout engine adds complexity that native terminals avoid.

### CSS-Level Mitigations

| Technique | Effect | Limitation |
|-----------|--------|------------|
| `ch` unit grid | Cells sized to character width | Only measures European alphanumerics, not box-drawing |
| `white-space: pre` | Preserve whitespace and prevent wrapping | Doesn't enforce cell grid |
| Fixed-width spans per char | Force each character to exact width | Massive DOM overhead, defeats performance |
| `font-variant-ligatures: none` | Prevent ligature substitution | Doesn't help with width inconsistency |
| `text-rendering: geometricPrecision` | Disable hinting | Can make regular text look worse |

### Font Recommendations for Box Drawing

| Font | Box Drawing Quality | Notes |
|------|-------------------|-------|
| JetBrains Mono | Good | Tolerates up to 120% line-height |
| DejaVu Sans Mono | Good | Box drawing chars align correctly |
| Liberation Mono | Good | Almost perfect line drawing |
| Terminus | Good | Bitmap-style, very consistent |
| Cascadia Code | Moderate | Some gaps at certain sizes |
| Fira Code | Moderate | Ligatures can interfere |

### The Monospace Web Approach

The "Monospace Web" project demonstrates a CSS grid approach where:
- Everything sized in `ch` units (1ch = character width)
- Cell height = line-height
- Page responsive in character-sized steps
- JavaScript calculates padding for non-text elements

This works for layout but doesn't solve the glyph rendering problem within cells.

## Relevance to Claudius

**High relevance — defines the problem we're solving.** These findings confirm that:

1. **Pure CSS cannot solve G1** — no combination of CSS properties achieves pixel-perfect box-drawing in a browser
2. **Font selection helps but doesn't fix the problem** — even the best fonts have edge cases
3. **The only reliable solution is programmatic rendering** — bypass the browser's text rendering for special characters (as Kitty and xterm.js do)
4. **Regular text should stay in DOM** — CSS is fine for normal monospace code text with syntax highlighting
5. **Hybrid approach is optimal** — DOM for regular text, Canvas/programmatic for box-drawing and block elements

This directly answers the open question from the purpose doc: "Is this a font problem, a CSS problem, or a rendering engine problem?" — **it's all three**, and the answer is to not fight the browser at all for the characters that need pixel-perfect alignment.

## Sources

- [How I Built "The Monospace Web"](https://wickstrom.tech/2024-09-26-how-i-built-the-monospace-web.html)
- [CSS Font Metrics Deep Dive](https://iamvdo.me/en/blog/css-font-metrics-line-height-and-vertical-align)
- [Unicode Chars in HTML Monospace Fonts](https://www.w3tutorials.net/blog/how-to-display-special-unicode-characters-using-monospace-font-in-html-with-preserved-character-width/)
- [Vim Box Drawing Issue #11477](https://github.com/vim/vim/issues/11477)
