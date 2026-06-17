# Scout Findings: CSS Character Grid Techniques

> Scouted: 2026-03-17
> Domain: CSS Character Grid Techniques

---

## Finding: Disabling Ligatures and `text-rendering` Gotcha Silently Breaks Grid Alignment
- **Source:** https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/font-feature-settings, https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/font-variant-ligatures, https://www.dumka.io/blog/removing-font-ligatures
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** Programming font ligatures break character grid alignment because combined glyphs may have different advance widths than individual characters. Disable with `font-variant-ligatures: none` (preferred) or `font-feature-settings: "liga" 0, "clig" 0` (granular). Critical gotcha: `text-rendering: optimizeLegibility` — commonly set in CSS resets — silently ENABLES ligatures, which can undo explicit ligature disabling. Code blocks must explicitly set `text-rendering: optimizeSpeed` or `geometricPrecision` to prevent this. Additional setting: `font-variant-numeric: tabular-nums` ensures uniform number widths.
- **Worth deep dive:** no — clear actionable CSS properties, no unknowns
- **Status:** unclaimed

---

## Finding: `white-space: pre` Behavior and the Monospace Double-Declaration Browser Bug
- **Source:** https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/white-space, https://alexmansfield.com/css/font-size-line-height-pre-code-monospace/, http://meyerweb.com/eric/thoughts/2010/02/12/fixed-monospace-sizing/
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** Browsers have a long-standing quirk where monospace fonts render smaller than surrounding text at the same `font-size` — the fix is the double declaration `font-family: monospace, monospace`. In Chrome, this double declaration can throw off `line-height`, requiring `vertical-align: top` as a corrective. For ASCII art and box-drawing, line wrapping MUST be disabled (`white-space: pre; overflow-x: auto`) because a wrapped line destroys 2D grid alignment — `pre-wrap` is only safe for regular code blocks where column alignment isn't critical.
- **Worth deep dive:** no — well-documented browser quirk with known fix
- **Status:** unclaimed

---

## Finding: CSS `round()` Function Enables Grid-Snapped Containers Without JavaScript
- **Source:** https://developer.mozilla.org/en-US/docs/Web/CSS/round, https://css-tricks.com/almanac/functions/r/round/
- **Relevance:** medium to G1, G3
- **Key insight (1-2 sentences):** The CSS `round()` function (now in all major browsers) snaps dimensions to character cell boundaries: `round(down, 100%, 1ch)` rounds container width to the nearest whole `ch` unit, preventing partial-character columns that break right-edge alignment. Before `round()`, JavaScript was needed for this. Browser support: Chrome 125+, Edge 125+, Firefox 118+, Safari 17.4+ — WebView2 (Chromium-based) supports it. Combined with `max-width: 80ch` and padding in `ch` units, this creates a perfectly grid-aligned code block container.
- **Worth deep dive:** no — straightforward modern CSS function
- **Status:** unclaimed

---

## Finding: VS Code Terminal Canvas Rendering — 5-45x Faster Than DOM With Texture Atlas
- **Source:** https://gist.github.com/weihanglo/8b5efd2dbc4302d123af089e510f5326, https://blog.logrocket.com/when-to-use-html5s-canvas-ce992b100ee8/
- **Relevance:** medium to G1, G3, G4
- **Key insight (1-2 sentences):** VS Code terminal switched from DOM to canvas, using a texture atlas (~4096 character+color combos), four layered canvases (text, selection, links, cursor), and dirty-region tracking via GridCache for 5-45x faster rendering. Canvas gives perfect grid alignment by definition (each cell drawn at exact pixel coords) but sacrifices DOM benefits: no native text selection, no CSS styling, no accessibility tree, no searchability, no syntax highlighting via HTML/CSS. For our code-blocks-inside-markdown use case, canvas would require reimplementing shiki's highlighting as canvas draw calls — massive scope increase. Note: VS Code's EDITOR view uses DOM rendering with fonts, not canvas — proving CSS-based code rendering works for non-terminal content.
- **Worth deep dive:** no — CSS solutions should be tried first; canvas is last resort
- **Status:** unclaimed

---

## Finding: WebView2/Chromium DirectWrite Font Rendering — No Special Config Needed
- **Source:** https://developer.chrome.com/blog/better-text-rendering-in-chromium-based-browsers-on-windows, https://github.com/MicrosoftEdge/WebView2Feedback/issues/1701
- **Relevance:** medium to G2, G3
- **Key insight (1-2 sentences):** WebView2 inherits Chromium's DirectWrite rendering with ClearType Tuner integration — user-level Windows text rendering preferences are respected automatically. DirectWrite's subpixel positioning actually helps character grid alignment by placing each glyph at fractional pixel positions. One known gotcha: WebView2 may not apply custom fonts to `<pre>` blocks if the `@font-face` declaration uses incorrect format hints (WebView2 issue #1701). The `-webkit-font-smoothing` property is a no-op on Windows; don't bother setting it.
- **Worth deep dive:** no — no blockers, just a font-face format hint to get right
- **Status:** unclaimed

---

## Finding: Composite CSS Recipe — The "80% Solution" for Code Block Grid Alignment
- **Source:** Synthesis of CSS Character Grid Techniques research
- **Relevance:** critical to G1, G2, G3, G4
- **Key insight (1-2 sentences):** Combining all CSS techniques into a single recipe that can be applied to existing markdown-it + shiki pipeline with zero architectural changes: (1) JetBrains Mono or Cascadia Mono with double-monospace fallback, (2) `font-variant-ligatures: none; text-rendering: optimizeSpeed; font-variant-numeric: tabular-nums lining-nums`, (3) `white-space: pre; overflow-x: auto` for ASCII art blocks vs `pre-wrap` for regular code, (4) container sizing via `max-width: calc(min(80ch, round(down, 100%, 1ch)))`, (5) `line-height: 1` for box-drawing blocks vs `line-height: 1.4` for regular code. This addresses the question "is this a font, CSS, or rendering engine problem?" — it's all three, but CSS is the primary lever with the lowest implementation cost.
- **Worth deep dive:** yes — needs a prototype/playground to validate against real box-drawing content in WebView2
- **Status:** unclaimed

---
