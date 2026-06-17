# Terminal-Quality Rendering — Phase 2: Scout Index

> Research Project: `20260317-terminal-quality-rendering`
> Phase: 2 — Scout Research
> Date: 2026-03-17
> Status: Scouting in progress

---

## Index

Scouts catalog findings here. Deep-dive agents claim entries by changing status to `claimed`.

**Status key:** `unclaimed` | `claimed` | `completed` | `skip`

---

<!-- Scout: Production Chat/Code Apps -->

## Scout: Production Chat/Code Apps

> Scouted: 2026-03-17

---

### Finding: Discord Uses Custom "gg mono" Font for Code Blocks
- **Source:** https://x.com/DiscordPreviews/status/1777736370900844822
- **Relevance:** medium to G1, G2
- **Key insight (1-2 sentences):** Discord replaced Source Code Pro with their proprietary "gg mono" font. Historic fallback stack: Consolas, Andale Mono, Lucida Console, DejaVu Sans Mono, etc. Mobile Android broke monospace entirely (fell back to sans-serif), showing platform-specific font rendering is a real hazard.
- **Worth deep dive:** no — proprietary font, pattern noted
- **Status:** skip

---

### Finding: GitHub Monaspace v1.2 Has Full Box-Drawing Glyph Support
- **Source:** https://github.com/githubnext/monaspace, https://monaspace.githubnext.com/
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** GitHub Next's Monaspace superfamily (5 fonts) includes a complete suite of box-drawing glyphs that obey the font's width axis — box-drawing works even with wide variants. GitHub's own code blocks use `ui-monospace, SFMono-Regular, SF Mono, Menlo, Consolas, Liberation Mono, monospace` but Monaspace is positioned as the next-gen replacement. Available as web fonts.
- **Worth deep dive:** yes — evaluate box-drawing quality + web font perf in WebView2
- **Status:** unclaimed

---

### Finding: "The Monospace Web" Proves Pixel-Perfect Box-Drawing in Chromium
- **Source:** https://wickstrom.tech/2024-09-26-how-i-built-the-monospace-web.html
- **Relevance:** critical to G1, G3
- **Key insight (1-2 sentences):** Oskar Wickstrom achieved pixel-perfect box-drawing alignment using JetBrains Mono + CSS `ch`-unit grid + `font-variant-numeric: tabular-nums lining-nums` + `round(down, 100%, 1ch)` for grid-snapped responsive sizing + `--line-height: 1.2rem` as a universal vertical rhythm variable. JetBrains Mono was chosen because it supports box-drawing characters at line-heights up to ~120% where most monospace fonts break.
- **Worth deep dive:** yes — primary reference implementation for CSS-based approach
- **Status:** unclaimed

---

### Finding: JetBrains Mono Box-Drawing Gaps Fixed in v1.0.4
- **Source:** https://github.com/JetBrains/JetBrainsMono/issues/165
- **Relevance:** high to G1
- **Key insight (1-2 sentences):** Box-drawing characters had visible gaps between vertically adjacent glyphs because they didn't span the full line height. Fixed in v1.0.4 (March 2020) by adjusting glyph metrics to fill available vertical space at line-spacing 1.0. Consolas was cited as the reference for correct behavior. Confirms font choice is critical — the font's glyphs must be designed to fill the line height.
- **Worth deep dive:** no — fix shipped, confirms JetBrains Mono is solid
- **Status:** unclaimed

---

### Finding: Cascadia Code Has DWrite-Aligned Box-Drawing Variants
- **Source:** https://github.com/microsoft/cascadia-code/releases
- **Relevance:** medium to G1
- **Key insight (1-2 sentences):** Microsoft's Cascadia Code adjusted box-drawing characters for GDI metrics and added DWrite-specific variants via `rclt` (required contextual alternates). Box-drawing line heights shifted to align with block glyphs. WebView2 uses DirectWrite, so DWrite variants should work — but JetBrains Mono and Monaspace are stronger candidates overall.
- **Worth deep dive:** no — secondary option
- **Status:** skip

---

### Finding: Slack and Notion Don't Solve Box-Drawing Alignment
- **Source:** Slack SDK issue #164, Notion help center
- **Relevance:** low to G1
- **Key insight (1-2 sentences):** Slack uses `Consolas, monaco, "Ubuntu Mono", courier, monospace` with no special ASCII art handling — users report broken alignment. Notion uses `SFMono-Regular, Roboto Mono, monospace` with syntax highlighting for 60+ languages but no box-drawing consideration. Both are negative examples proving standard font stacks alone don't solve G1.
- **Worth deep dive:** no
- **Status:** skip

---

### Finding: VS Code / Cursor Chat Use Editor Font + Monaco Tokenizer
- **Source:** https://github.com/microsoft/vscode/issues/244920
- **Relevance:** medium to G2, G3
- **Key insight (1-2 sentences):** VS Code Copilot Chat uses CSS variable `--vscode-copilot-chat-font-family: Consolas, monospace` and renders code blocks via Monaco tokenizer (`.monaco-tokenized-source`). Cursor inherits this, requiring APC extension with `!important` overrides for customization. Approach is IDE-specific — they leverage existing editor infrastructure rather than solving rendering independently.
- **Worth deep dive:** no — IDE-specific, not transferable to Tauri webview
- **Status:** skip

---

### Finding: Unicode Fixed-Width Chars via CSS `ch` Unit Inline-Block Trick
- **Source:** https://www.w3tutorials.net/blog/how-to-display-special-unicode-characters-using-monospace-font-in-html-with-preserved-character-width/
- **Relevance:** medium to G1, G3
- **Key insight (1-2 sentences):** For variable-width Unicode chars in monospace contexts, use `display: inline-block; width: 1ch; text-align: center; overflow: hidden` (or `2ch` for CJK/emoji). Apply NFC normalization to prevent combining characters from adding width. Font stack `"Noto Mono", "Roboto Mono", "Source Code Pro", monospace` for broadest Unicode coverage.
- **Worth deep dive:** no — technique documented, apply as-needed for edge cases
- **Status:** unclaimed

---

### Finding: Streamdown Memoized Streaming Markdown with Shiki Code Highlighting
- **Source:** https://github.com/vercel/streamdown
- **Relevance:** high to G4
- **Key insight (1-2 sentences):** Vercel's Streamdown uses memoized block rendering (prevents re-parse on each token), unterminated block parsing via `remend` for graceful streaming, and Shiki for syntax highlighting. Known issue: Shiki's async initialization causes flickering in virtual lists (components render empty before highlighting completes) — pre-initialize highlighter and cache output to avoid. React-specific but architecture patterns apply to Vue.
- **Worth deep dive:** yes — memoization + streaming patterns for G4
- **Status:** unclaimed

---

<!-- Scout: xterm.js Architecture -->

## Scout: xterm.js Architecture

> Scouted: 2026-03-17

---

### Finding: xterm.js Four-Layer Architecture Separates Core from Rendering
- **Source:** https://deepwiki.com/xtermjs/xterm.js/1-overview
- **Relevance:** high to G1, G3, G4
- **Key insight (1-2 sentences):** xterm.js uses a strict four-layer architecture: (1) Foundation (parser state machine, buffer structures, DI), (2) Core Terminal Logic (platform-agnostic — CoreTerminal, InputHandler, BufferService), (3) Browser Integration (DOM, rendering coordination, viewport, input), (4) Public API surface. The core is portable to Node.js via `@xterm/headless`, and the IRenderer abstraction allows swapping DOM/Canvas/WebGL backends without touching terminal logic.
- **Worth deep dive:** yes
- **Status:** unclaimed

---

### Finding: Three Rendering Backends — DOM (Default), Canvas (Fallback), WebGL (GPU-Accelerated)
- **Source:** https://github.com/xtermjs/xterm.js/pull/1790, https://deepwiki.com/xtermjs/xterm.js/1-overview
- **Relevance:** high to G1, G3, G4
- **Key insight (1-2 sentences):** The DOM renderer creates HTML elements per row (default, broadest compatibility). The Canvas renderer uses Canvas 2D API (better perf than DOM). The WebGL renderer builds a Float32Array uploaded to GPU via vertex/fragment shaders — benchmarked at 300-900% faster than canvas, with frame times dropping from 4-27ms to 0.69-19ms. WebGL requires WebGL2, which Chromium (and therefore Tauri WebView2) fully supports.
- **Worth deep dive:** yes
- **Status:** unclaimed

---

### Finding: WebGL Renderer Uses Dynamic Texture Atlas for Character Caching
- **Source:** https://github.com/xtermjs/xterm.js/pull/1790, https://github.com/xtermjs/xterm.js/discussions/4334
- **Relevance:** high to G1, G4
- **Key insight (1-2 sentences):** The WebGL renderer caches all glyphs (including Unicode, emoji, combined characters) in a texture atlas, trimming each glyph to its minimal bounding rectangle for space efficiency. Recent versions support multiple 512x512 texture pages that merge up to 4096x4096, with smart row-packing that assigns glyphs to rows based on pixel height. This makes streaming content performant since repeated characters are drawn from GPU cache, not re-rasterized.
- **Worth deep dive:** no (implementation detail, well-understood)
- **Status:** unclaimed

---

### Finding: Pixel-Perfect Custom Glyph Rendering for Box Drawing and Block Elements
- **Source:** https://github.com/xtermjs/xterm.js/issues/2409, https://github.com/xtermjs/xterm.js/issues/4258
- **Relevance:** critical to G1
- **Key insight (1-2 sentences):** xterm.js (since v4.14.0) manually draws ~800 glyphs across Box Drawing (U+2500-257F), Block Elements (U+2580-259F), and Powerline symbols (U+E0B0-E0BF) as vector paths instead of using font glyphs. This eliminates anti-aliasing gaps between adjacent box-drawing characters — line variants intentionally draw beyond cell boundaries and get clipped, ensuring seamless connections. Enabled by default via `customGlyphs: true` option, but incompatible with the DOM renderer (canvas/WebGL only).
- **Worth deep dive:** yes — this is THE mechanism for pixel-perfect box drawing
- **Status:** unclaimed

---

### Finding: Custom Glyph Vector Rendering System — Canvas Path-Based
- **Source:** https://github.com/xtermjs/xterm.js/issues/4258, https://www.npmjs.com/package/@xterm/addon-webgl
- **Relevance:** high to G1, G2
- **Key insight (1-2 sentences):** Custom glyphs are defined as vector shapes in `src/browser/renderer/shared/CustomGlyphs.ts` with SVG-like path data, fill/stroke types, and padding specs. The system uses a "5x5 bitmap with uneven pixel sizes computed at runtime based on font size" approach (borrowed from gnome-terminal/vte and konsole). Powerline symbols use FILL/STROKE vector types with left/right padding for precise alignment. The `rescaleOverlappingGlyphs` option handles ambiguous-width characters by scaling them to fit cells.
- **Worth deep dive:** yes — understanding this system is key to evaluating if it covers our needs
- **Status:** unclaimed

---

### Finding: xterm.js Can Be Used Without a PTY for Display-Only Rendering
- **Source:** https://xtermjs.org/docs/api/terminal/classes/terminal/, https://github.com/xtermjs/xterm.js/discussions/4923
- **Relevance:** high to G2, G3
- **Key insight (1-2 sentences):** `terminal.write()` accepts raw bytes (Uint8Array) or UTF-16 strings and processes them through the full VT100 parser — no PTY or backend process required. For read-only display, you simply call `write()` without listening to `onData`. However, xterm.js has a fixed-size viewport model (rows x cols) deeply woven into its architecture, making auto-growing height "incredibly laggy" per maintainers. This means it works well for fixed-size terminal output blocks but poorly for inline flowing content.
- **Worth deep dive:** yes — the fixed-size constraint is a critical design consideration
- **Status:** unclaimed

---

### Finding: @xterm/headless — Server-Side Terminal Emulation Without DOM
- **Source:** https://www.npmjs.com/package/@xterm/headless, https://deepwiki.com/xtermjs/xterm.js/1-overview
- **Relevance:** medium to G2, G4
- **Key insight (1-2 sentences):** `@xterm/headless` provides the full parser and buffer logic without any rendering or DOM dependency — usable in Node.js for state tracking, serialization, and terminal recording. It exposes `input()` instead of keyboard handling, lacks `open()`/selection/focus, but supports addons that don't use DOM APIs. Relevant if we wanted to parse ANSI output server-side (in Rust/Tauri) and project it into a custom renderer.
- **Worth deep dive:** no — interesting but our rendering needs are browser-side
- **Status:** unclaimed

---

### Finding: Character Measurement via CharSizeService and getBoundingClientRect
- **Source:** https://github.com/xtermjs/xterm.js/issues/2630, https://github.com/xtermjs/xterm.js/issues/2488
- **Relevance:** medium to G1, G3
- **Key insight (1-2 sentences):** xterm.js measures cell dimensions using a hidden `.xterm-char-measure-element` DOM element, setting font properties and calling `getBoundingClientRect()`. Known issues: CSS transforms (scale/rotate) on parent elements corrupt measurements, font height can be inaccurate without explicit lineHeight, and flooring rounding errors in cell width cause canvas-width drift. The width cache per character can be thrown off by ligatures.
- **Worth deep dive:** no — known gotchas but well-documented workarounds
- **Status:** unclaimed

---

### Finding: 13 Official Addons Cover Rendering, Unicode, Fonts, and Serialization
- **Source:** https://xtermjs.org/docs/guides/using-addons/, https://github.com/xtermjs/xterm.js
- **Relevance:** medium to G1, G2, G3
- **Key insight (1-2 sentences):** Official addon roster: Attach, Clipboard, Fit, Image, Ligatures, Progress, Search, Serialize, Unicode-graphemes (experimental), Unicode11, Web-fonts, Web-links, WebGL. The addon API is simple (`activate(terminal)` / `dispose()`), and addons can replace entire subsystems like renderers. Notable for our goals: WebGL (GPU rendering), Fit (auto-resize to container), Web-fonts (custom font loading), Unicode-graphemes (grapheme clustering), and Serialize (state capture).
- **Worth deep dive:** no — addon list is well-documented, specific addons can be explored as needed
- **Status:** unclaimed

---

### Finding: RenderService Debouncing and Synchronized Output for Streaming
- **Source:** https://deepwiki.com/xtermjs/xterm.js/1-overview
- **Relevance:** medium to G4
- **Key insight (1-2 sentences):** The rendering pipeline uses WriteBuffer for async data queuing (prevents UI blocking), then RenderService debounces state changes to batch multiple writes into a single frame. DEC mode 2026 (synchronized output) provides flicker-free rendering for bulk updates. The browser layer uses IntersectionObserver to skip rendering when the terminal is fully hidden. This architecture handles streaming content well — writes are buffered and coalesced before hitting the GPU.
- **Worth deep dive:** no — good architecture confirmation, no unknowns
- **Status:** unclaimed

---

<!-- Scout: Font Glyph Coverage -->

## Scout: Font Glyph Coverage

> Scouted: 2026-03-17

---

### Finding: xterm.js Bypasses Fonts Entirely for Box Drawing — Custom Vector Glyphs Are the Gold Standard
- **Source:** https://github.com/xtermjs/xterm.js/issues/2409, https://github.com/xtermjs/xterm.js/issues/4258
- **Relevance:** critical to G1, G3
- **Key insight (1-2 sentences):** The most reliable approach for pixel-perfect box-drawing is NOT font-based at all. xterm.js draws ~800 box-drawing (U+2500-257F), block element (U+2580-259F), and Powerline (U+E0B0-E0BF) glyphs as vector paths on canvas, intentionally extending lines beyond cell boundaries (clipped by the cell rect) to eliminate anti-aliasing gaps between adjacent characters. This technique, borrowed from gnome-terminal/vte and konsole, is why terminal emulators achieve seamless box art while browsers with font-only rendering cannot.
- **Worth deep dive:** yes — if we use xterm.js this is solved; if we build custom rendering we need to replicate this approach
- **Status:** unclaimed

---

### Finding: Browser Font Fallback Is Per-Character and Breaks Monospace Width Consistency
- **Source:** https://developer.mozilla.org/en-US/docs/Web/CSS/font-family, Chromium font_fallback_list.cc
- **Relevance:** high to G1, G3
- **Key insight (1-2 sentences):** Browsers perform font selection character-by-character: if the primary font lacks a glyph, the browser silently falls back to the next font in the stack, then system fonts, then a "last resort" font. For monospace text, this is dangerous — fallback fonts may have different character widths (e.g., a box-drawing character rendered from DejaVu Sans while the rest uses Fira Code), causing column misalignment. The browser has no mechanism to enforce width consistency across fallback substitutions.
- **Worth deep dive:** yes — this is a core problem that makes pure-CSS box drawing unreliable
- **Status:** unclaimed

---

### Finding: CSS unicode-range Enables Targeted Font Loading for Specific Unicode Blocks
- **Source:** https://developer.mozilla.org/en-US/docs/Web/CSS/@font-face/unicode-range
- **Relevance:** high to G1, G2
- **Key insight (1-2 sentences):** The CSS `unicode-range` descriptor in `@font-face` allows loading a specific font only for a targeted character range (e.g., `unicode-range: U+2500-257F` for box-drawing). The browser only downloads the font file if the page uses at least one character in that range. This enables using one font for code text and a different font (with guaranteed box-drawing coverage) for U+2500-257F, but does NOT solve the width-consistency problem — the box-drawing font's glyph widths must exactly match the primary font's character cell width.
- **Worth deep dive:** no — well-documented CSS feature, straightforward to implement
- **Status:** unclaimed

---

### Finding: Fira Code Has Explicit Box-Drawing and ASCII Art Support
- **Source:** https://github.com/tonsky/FiraCode
- **Relevance:** high to G1, G2
- **Key insight (1-2 sentences):** Fira Code explicitly advertises "fantastic support for ASCII/box drawing, powerline, and other forms of console UIs" including dedicated progress bar glyphs. Available in OTF, TTF, WOFF, WOFF2, and variable font formats. The variable font (`Fira Code VF`) supports `font-variation-settings` for fine-tuning weight. However, "support" is self-reported — actual glyph completeness for the full U+2500-257F range (128 characters including all double-line and rounded corner variants) needs verification by inspection.
- **Worth deep dive:** no — good candidate, verify glyph coverage by rendering test
- **Status:** unclaimed

---

### Finding: Cascadia Code Is Purpose-Built for Terminal Rendering with Block Element Support
- **Source:** https://github.com/microsoft/cascadia-code, https://learn.microsoft.com/en-us/windows/terminal/cascadia-code
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** Cascadia Code was developed alongside Windows Terminal and is its default font. It includes "Symbols for Legacy Computing and other block elements" (encompassing box-drawing), Powerline glyphs (PL variant), and Nerd Font glyphs (NF variant). Available in TTF, OTF, WOFF2 (variable and static). The Mono variant (no ligatures) is preferred for terminal use where ligatures could break column alignment. Being the Windows Terminal default makes it the most battle-tested font for box-drawing on Windows/Chromium.
- **Worth deep dive:** no — strong candidate, already proven in Windows Terminal ecosystem
- **Status:** unclaimed

---

### Finding: Nerd Fonts Patches 68+ Programming Fonts with 10,390+ Glyphs Including Powerline
- **Source:** https://www.nerdfonts.com/
- **Relevance:** medium to G1, G2
- **Key insight (1-2 sentences):** Nerd Fonts patches existing monospace fonts (Hack, Fira Code, JetBrains Mono, Iosevka, etc.) to add 10,390+ icons from Font Awesome, Devicons, Octicons, Material Design, Powerline, and more. This is how most terminal emulators (kitty, Alacritty, WezTerm) get comprehensive glyph coverage — they recommend Nerd Font variants. However, Nerd Font patching can alter glyph metrics and produces large files not optimized for web delivery (no WOFF2 subsetting by default).
- **Worth deep dive:** no — useful fallback option but not ideal for web delivery
- **Status:** unclaimed

---

### Finding: Kitty Terminal Proves Font-Only Box Drawing Is Unreliable — Rescaling and Truncation Occur
- **Source:** https://sw.kovidgoyal.net/kitty/faq/
- **Relevance:** medium to G1, G3
- **Key insight (1-2 sentences):** Kitty is "strictly character cell based" and caches font glyph alpha masks on the GPU. When glyphs don't fit within their cell width, kitty will "rescale to be smaller or truncated" — meaning even a dedicated terminal emulator with full rendering control cannot guarantee pixel-perfect box-drawing from font glyphs alone. Bold variants must match normal width or the grid breaks. This validates that vector/programmatic drawing (as xterm.js does) is superior for alignment-critical content.
- **Worth deep dive:** no — confirms the problem, validates the vector approach
- **Status:** unclaimed

---

### Finding: Chrome Font Metric Overrides Can Reduce but Not Eliminate Fallback Width Mismatches
- **Source:** https://developer.chrome.com/blog/font-fallbacks
- **Relevance:** medium to G1, G3
- **Key insight (1-2 sentences):** Chrome supports CSS `@font-face` descriptors `ascent-override`, `descent-override`, `line-gap-override`, and `size-adjust` to align fallback font metrics with the primary font. While designed for CLS reduction during web font loading, these could theoretically force a box-drawing fallback font to match the primary monospace font's cell dimensions. However, `size-adjust` scales uniformly (won't fix width-only mismatches), and these overrides only apply to explicitly declared `@font-face` entries, not the browser's automatic per-character fallback path.
- **Worth deep dive:** no — interesting technique but not reliable for box-drawing alignment
- **Status:** unclaimed

---

### Finding: Practical Font Stack Recommendation and the Fundamental CSS Limitation
- **Source:** Synthesis of all font glyph coverage findings
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** For pure CSS/font-based rendering, the best achievable stack is: `"Cascadia Mono", "Fira Code", "JetBrains Mono", "Consolas", "DejaVu Sans Mono", monospace` — all have strong box-drawing coverage and are designed for terminal/code use. Pair with `@font-face` using `unicode-range: U+2500-257F, U+2580-259F` to guarantee a complete font loads for those blocks. The fundamental conclusion: font-based rendering CANNOT achieve pixel-perfect box-drawing alignment due to anti-aliasing gaps between adjacent characters — only programmatic vector drawing (canvas/WebGL) solves this completely.
- **Worth deep dive:** no — actionable synthesis, not a research question
- **Status:** unclaimed

---

<!-- Scout: Canvas Text Rendering -->

## Scout: Canvas Text Rendering

> Scouted: 2026-03-17

---

### Finding: Canvas 2D fillText Provides Full Monospace Grid Rendering with Rich Text Metrics
- **Source:** https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/fillText, https://developer.mozilla.org/en-US/docs/Web/API/TextMetrics, https://html.spec.whatwg.org/multipage/canvas.html#text-styles
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** Canvas 2D `fillText()` renders text at pixel-precise coordinates with configurable `textBaseline` (alphabetic/top/middle/bottom/hanging/ideographic) and `textAlign` (start/end/left/right/center). `measureText()` returns a comprehensive `TextMetrics` object including `width`, `actualBoundingBoxLeft/Right`, `fontBoundingBoxAscent/Descent`, `actualBoundingBoxAscent/Descent`, and baseline offsets — all needed to compute monospace character cell dimensions and position glyphs precisely within a grid. Chrome has also added CSS-mirrored properties: `letterSpacing`, `wordSpacing`, `fontVariant`, `fontKerning`, `fontStretch`, `textDecoration`, `textRendering`.
- **Worth deep dive:** no — well-documented API, no unknowns
- **Status:** unclaimed

---

### Finding: VS Code Terminal Canvas Renderer Uses Layered Canvases + Texture Atlas for 5-45x Speedup
- **Source:** https://code.visualstudio.com/blogs/2017/10/03/terminal-renderer
- **Relevance:** critical to G1, G3, G4
- **Key insight (1-2 sentences):** VS Code's integrated terminal (xterm.js) moved from DOM to canvas rendering and achieved 5-45x speedup depending on scenario, hitting consistent 60 FPS instead of sub-10 FPS. The architecture uses multiple stacked canvas "render layers" (text, selection, link, cursor), maintains a slim internal model for targeted per-character redraws (not full-line repaints), and caches pre-rendered ASCII characters in common styles as an `ImageBitmap` texture atlas. During rendering, `drawImage()` blits from the atlas instead of calling `fillText()` — leveraging GPU co-location for the atlas bitmap gives massive perf gains. This is the same architecture Claudius would use in Tauri WebView2.
- **Worth deep dive:** yes — canonical reference for layered canvas + atlas in a shipping product
- **Status:** unclaimed

---

### Finding: WebGL Glyph Texture Atlas — Single-Draw-Call Text Rendering via Textured Quads
- **Source:** https://webglfundamentals.org/webgl/lessons/webgl-text-glyphs.html, https://webglfundamentals.org/webgl/lessons/webgl-text-texture.html
- **Relevance:** high to G1, G4
- **Key insight (1-2 sentences):** The glyph texture atlas approach pre-renders all character glyphs into a single texture image, then renders each character as a textured quad with UV coordinates selecting the right glyph region. A full string renders in a single draw call rather than per-character `fillText()`, eliminating per-character overhead and GPU state changes. For dynamic text (streaming), this dramatically outperforms the "render entire string to canvas, upload as texture" approach which requires re-uploading on every change. The workflow: (1) rasterize glyphs via Canvas 2D `fillText()` onto an offscreen canvas, (2) upload atlas to GPU once, (3) for each character, emit 6 vertices (2 triangles) referencing atlas UV coords, (4) single `drawArrays` call renders all text.
- **Worth deep dive:** yes — foundational technique underlying xterm.js WebGL renderer
- **Status:** unclaimed

---

### Finding: OffscreenCanvas Enables Worker-Thread Text Rendering for Non-Blocking Streaming
- **Source:** https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas
- **Relevance:** high to G3, G4
- **Key insight (1-2 sentences):** `OffscreenCanvas` decouples canvas rendering from the DOM and main thread, allowing all `fillText()`, `measureText()`, and drawing operations to run in a Web Worker. Two modes: (1) transfer a visible canvas's control to a worker via `transferControlToOffscreen()` — worker draws directly, or (2) create standalone offscreen canvas in worker, render, then `transferToImageBitmap()` back to main thread. Baseline-widely-available since March 2023, fully supported in Chromium/WebView2. For streaming content, text rasterization and atlas building can happen off-thread while the main thread handles user interaction.
- **Worth deep dive:** yes — important for streaming architecture, implementation details straightforward
- **Status:** unclaimed

---

### Finding: Canvas Text Has Accessibility and Scalability Limitations — Not Vector-Based
- **Source:** https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Drawing_text
- **Relevance:** medium to G2, G3
- **Key insight (1-2 sentences):** Canvas-rendered text is rasterized as pixels, not vector paths — it blurs when zoomed/magnified and is invisible to screen readers, find-in-page (Ctrl+F), and text selection. MDN explicitly warns: "Canvas content is not accessible to accessibility tools; use HTML elements or SVG instead." A pure canvas approach for code blocks would break text selection, browser search, and assistive technology. The xterm.js mitigation is maintaining an invisible DOM "accessibility buffer" with the same text content synced to the canvas — doubling memory footprint but preserving accessibility.
- **Worth deep dive:** yes — this constraint shapes whether we use canvas for everything or only for specific renderings (box drawing, block elements)
- **Status:** unclaimed

---

### Finding: Canvas 2D vs DOM Performance Crossover — Canvas Wins for High-Frequency Updates, DOM Wins for Static Text
- **Source:** https://code.visualstudio.com/blogs/2017/10/03/terminal-renderer (empirical), https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Drawing_text (limitations)
- **Relevance:** high to G2, G4
- **Key insight (1-2 sentences):** DOM rendering (HTML elements with CSS) excels for static or infrequently-updated text: native text selection, find-in-page, accessibility, CSS styling, subpixel anti-aliasing, and automatic reflow/resize. Canvas wins when text changes frequently (streaming terminal output, animations) because it bypasses the DOM layout engine entirely — VS Code measured 5-45x improvement. For Claudius, this suggests a hybrid: DOM for code block containers (selection, accessibility), canvas overlay or custom vector rendering only for box-drawing/block characters that fonts can't handle.
- **Worth deep dive:** yes — the hybrid DOM+canvas approach is likely the actual solution
- **Status:** unclaimed

---

### Finding: Alacritty — Native GPU Terminal Using OpenGL Text Atlas (Validates GPU Text at Scale)
- **Source:** https://alacritty.org/, https://github.com/alacritty/alacritty
- **Relevance:** medium to G1, G4
- **Key insight (1-2 sentences):** Alacritty is a cross-platform OpenGL terminal emulator written in Rust that proves GPU-accelerated text rendering works at terminal scale. It uses the same fundamental approach as xterm.js WebGL: rasterize glyphs into a texture atlas, render each character as a textured quad via shaders. Validates the texture-atlas-per-character-cell approach for full terminal workloads (scrolling, streaming, Unicode) with minimal latency. Relevant as existence proof, but not directly applicable since Claudius renders in a WebView.
- **Worth deep dive:** no — validates the approach but not transferable to browser context
- **Status:** unclaimed

---

### Finding: cosmic-text Rust Library — Over-Engineered for WebView Architecture
- **Source:** https://docs.rs/cosmic-text/latest/cosmic_text/
- **Relevance:** low to G1, G2
- **Key insight (1-2 sentences):** cosmic-text is a Rust library providing text shaping (harfrust), font discovery (fontdb), layout, rasterization (swash), and editing. Could theoretically power a custom Rust-side renderer projecting pre-rasterized glyphs to the frontend, but this reinvents what Canvas 2D and WebGL already do well in the browser.
- **Worth deep dive:** no — over-engineered for our WebView-based architecture
- **Status:** skip

---

### Finding: WebGPU Available in Chromium But Overkill — WebGL2 Is the Sweet Spot
- **Source:** https://gpuweb.github.io/gpuweb/
- **Relevance:** low to G3, G4
- **Key insight (1-2 sentences):** WebGPU is available in Chromium (and Tauri WebView2) as of 2024, offering compute shaders and modern GPU pipeline access. However, for character-cell text rendering, WebGL2 is the proven sweet spot — xterm.js achieves sub-millisecond frame times with it. WebGPU adds complexity (WGSL shader language, different pipeline model) without meaningful rendering benefits for 2D text grids.
- **Worth deep dive:** no — WebGL2 covers all needs, WebGPU is future-proofing
- **Status:** skip

---

<!-- Scout: CSS Character Grid Techniques -->

## Scout: CSS Character Grid Techniques

> Scouted: 2026-03-17

---

### Finding: Disabling Ligatures and `text-rendering` Gotcha Silently Breaks Grid Alignment
- **Source:** https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/font-feature-settings, https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/font-variant-ligatures, https://www.dumka.io/blog/removing-font-ligatures
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** Programming font ligatures break character grid alignment because combined glyphs may have different advance widths than individual characters. Disable with `font-variant-ligatures: none` (preferred) or `font-feature-settings: "liga" 0, "clig" 0` (granular). Critical gotcha: `text-rendering: optimizeLegibility` — commonly set in CSS resets — silently ENABLES ligatures, which can undo explicit ligature disabling. Code blocks must explicitly set `text-rendering: optimizeSpeed` or `geometricPrecision` to prevent this. Additional setting: `font-variant-numeric: tabular-nums` ensures uniform number widths.
- **Worth deep dive:** no — clear actionable CSS properties, no unknowns
- **Status:** unclaimed

---

### Finding: `white-space: pre` Behavior and the Monospace Double-Declaration Browser Bug
- **Source:** https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/white-space, https://alexmansfield.com/css/font-size-line-height-pre-code-monospace/, http://meyerweb.com/eric/thoughts/2010/02/12/fixed-monospace-sizing/
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** Browsers have a long-standing quirk where monospace fonts render smaller than surrounding text at the same `font-size` — the fix is the double declaration `font-family: monospace, monospace`. In Chrome, this double declaration can throw off `line-height`, requiring `vertical-align: top` as a corrective. For ASCII art and box-drawing, line wrapping MUST be disabled (`white-space: pre; overflow-x: auto`) because a wrapped line destroys 2D grid alignment — `pre-wrap` is only safe for regular code blocks where column alignment isn't critical.
- **Worth deep dive:** no — well-documented browser quirk with known fix
- **Status:** unclaimed

---

### Finding: CSS `round()` Function Enables Grid-Snapped Containers Without JavaScript
- **Source:** https://developer.mozilla.org/en-US/docs/Web/CSS/round, https://css-tricks.com/almanac/functions/r/round/
- **Relevance:** medium to G1, G3
- **Key insight (1-2 sentences):** The CSS `round()` function (now in all major browsers) snaps dimensions to character cell boundaries: `round(down, 100%, 1ch)` rounds container width to the nearest whole `ch` unit, preventing partial-character columns that break right-edge alignment. Before `round()`, JavaScript was needed for this. Browser support: Chrome 125+, Edge 125+, Firefox 118+, Safari 17.4+ — WebView2 (Chromium-based) supports it. Combined with `max-width: 80ch` and padding in `ch` units, this creates a perfectly grid-aligned code block container.
- **Worth deep dive:** no — straightforward modern CSS function
- **Status:** unclaimed

---

### Finding: VS Code Terminal Canvas Rendering — 5-45x Faster Than DOM With Texture Atlas
- **Source:** https://gist.github.com/weihanglo/8b5efd2dbc4302d123af089e510f5326, https://blog.logrocket.com/when-to-use-html5s-canvas-ce992b100ee8/
- **Relevance:** medium to G1, G3, G4
- **Key insight (1-2 sentences):** VS Code terminal switched from DOM to canvas, using a texture atlas (~4096 character+color combos), four layered canvases (text, selection, links, cursor), and dirty-region tracking via GridCache for 5-45x faster rendering. Canvas gives perfect grid alignment by definition (each cell drawn at exact pixel coords) but sacrifices DOM benefits: no native text selection, no CSS styling, no accessibility tree, no searchability, no syntax highlighting via HTML/CSS. For our code-blocks-inside-markdown use case, canvas would require reimplementing shiki's highlighting as canvas draw calls — massive scope increase. Note: VS Code's EDITOR view uses DOM rendering with fonts, not canvas — proving CSS-based code rendering works for non-terminal content.
- **Worth deep dive:** no — CSS solutions should be tried first; canvas is last resort
- **Status:** unclaimed

---

### Finding: WebView2/Chromium DirectWrite Font Rendering — No Special Config Needed
- **Source:** https://developer.chrome.com/blog/better-text-rendering-in-chromium-based-browsers-on-windows, https://github.com/MicrosoftEdge/WebView2Feedback/issues/1701
- **Relevance:** medium to G2, G3
- **Key insight (1-2 sentences):** WebView2 inherits Chromium's DirectWrite rendering with ClearType Tuner integration — user-level Windows text rendering preferences are respected automatically. DirectWrite's subpixel positioning actually helps character grid alignment by placing each glyph at fractional pixel positions. One known gotcha: WebView2 may not apply custom fonts to `<pre>` blocks if the `@font-face` declaration uses incorrect format hints (WebView2 issue #1701). The `-webkit-font-smoothing` property is a no-op on Windows; don't bother setting it.
- **Worth deep dive:** no — no blockers, just a font-face format hint to get right
- **Status:** unclaimed

---

### Finding: Composite CSS Recipe — The "80% Solution" for Code Block Grid Alignment
- **Source:** Synthesis of CSS Character Grid Techniques research
- **Relevance:** critical to G1, G2, G3, G4
- **Key insight (1-2 sentences):** Combining all CSS techniques into a single recipe that can be applied to existing markdown-it + shiki pipeline with zero architectural changes: (1) JetBrains Mono or Cascadia Mono with double-monospace fallback, (2) `font-variant-ligatures: none; text-rendering: optimizeSpeed; font-variant-numeric: tabular-nums lining-nums`, (3) `white-space: pre; overflow-x: auto` for ASCII art blocks vs `pre-wrap` for regular code, (4) container sizing via `max-width: calc(min(80ch, round(down, 100%, 1ch)))`, (5) `line-height: 1` for box-drawing blocks vs `line-height: 1.4` for regular code. This addresses the open question "is this a font, CSS, or rendering engine problem?" — it's all three, but CSS is the primary lever with the lowest implementation cost.
- **Worth deep dive:** yes — needs a prototype/playground to validate against real box-drawing content in WebView2
- **Status:** unclaimed

---

<!-- Scout: GUI Terminal Implementations -->

## Scout: GUI Terminal Implementations

> Scouted: 2026-03-17

---

### Finding: Warp Terminal Uses Custom Rust GPU Framework with Three-Primitive Architecture
- **Source:** https://www.warp.dev/blog/how-warp-works
- **Relevance:** medium to G1, G4
- **Key insight (1-2 sentences):** Warp decomposes all UI into three GPU primitives (rect, image, glyph) rendered via ~250 lines of platform shader code, achieving <2ms redraws and >144 FPS at 4K. Built with Nathan Sobo (Atom/Zed co-founder) using a Flutter-inspired element tree. Cross-platform via WGPU (Metal/Vulkan/DirectX/OpenGL). Not web-compatible but the "three primitives" decomposition is a clean mental model for any renderer.
- **Worth deep dive:** no — native GPU, not applicable to WebView2
- **Status:** skip
- **Detail file:** `02-research/F02-warp-gpu-rendering.md`

---

### Finding: Alacritty Achieves ~500 FPS with Only Two Draw Calls Per Frame
- **Source:** https://deepwiki.com/alacritty/alacritty, https://jwilm.io/blog/announcing-alacritty/
- **Relevance:** medium to G1, G4
- **Key insight (1-2 sentences):** Alacritty's OpenGL renderer rasterizes glyphs via `crossfont`, caches in texture atlases, and renders the entire screen in just 2 draw calls per frame. A `DamageTracker` component minimizes redraws by tracking changed regions — critical for streaming performance. The `Grid<Cell>` model (flat 2D array with character, attributes, colors per cell) is the simplest clean abstraction for terminal content. Supports GLES2 and GLSL3 with runtime detection.
- **Worth deep dive:** no — validates patterns (damage tracking, batched draws) already covered by xterm.js findings
- **Status:** skip
- **Detail file:** `02-research/F03-alacritty-opengl-rendering.md`

---

### Finding: Hyper Terminal Proves DOM->Canvas->WebGL Progression in Chromium Webview
- **Source:** https://github.com/vercel/hyper, https://news.ycombinator.com/item?id=16900941
- **Relevance:** high to G3, G4
- **Key insight (1-2 sentences):** Hyper (Electron-based) evolved through all three rendering backends: DOM with hterm (Hyper 1, slow), Canvas via xterm.js (Hyper 2, 5-45x faster), WebGL via xterm.js addon (Hyper 3, fastest). This is the closest architectural precedent to Claudius — a Chromium webview wrapping xterm.js rendering. Validates that Canvas/WebGL terminal rendering works in embedded Chromium. Electron's multi-process IPC overhead for terminal data is not an issue in Tauri (single process for commands).
- **Worth deep dive:** no — validates approach, no new unknowns
- **Status:** unclaimed
- **Detail file:** `02-research/F04-hyper-electron-rendering-evolution.md`

---

### Finding: Kitty Pioneered Programmatic Box-Drawing — All Modern Terminals Followed
- **Source:** https://github.com/kovidgoyal/kitty/discussions/7680, https://sw.kovidgoyal.net/kitty/conf/
- **Relevance:** critical to G1
- **Key insight (1-2 sentences):** Kitty was the first terminal to generate box-drawing characters (U+2500-257F) and block elements (U+2580-259F) as geometric primitives instead of font glyphs, proving font rendering is "a lost cause" for geometric alignment. Line thickness is configurable in DPI-scaled points (thin/normal/thick/very thick). Every modern terminal (xterm.js, Alacritty, gnome-terminal, Konsole) now follows this approach. The universal industry consensus is: bypass font rendering entirely for box-drawing characters and draw them as geometry.
- **Worth deep dive:** no — the principle is clear, xterm.js findings cover the web implementation
- **Status:** unclaimed
- **Detail file:** `02-research/F05-kitty-programmatic-box-drawing.md`

---

### Finding: Zutty Compute Shader Renders Terminal via Flat Cell Array — Simplest Data Model
- **Source:** https://tomscii.sig7.se/2020/11/How-Zutty-works
- **Relevance:** medium to G1, G4
- **Key insight (1-2 sentences):** Zutty uses an OpenGL compute shader where each shader instance handles one cell independently, reading from a flat array `cells[nCols * row + col]` containing Unicode code point + attribute flags + colors. A two-tier texture atlas (256x256 position map + glyph texture with bold/italic layers) eliminates CPU-side vertex calculation. The "screen as flat typed array" model is the simplest possible data structure for terminal content and maps directly to a JavaScript `Uint32Array` or `ArrayBuffer` for a Canvas 2D implementation.
- **Worth deep dive:** no — conceptual inspiration, compute shaders not available in WebGL2
- **Status:** skip
- **Detail file:** `02-research/F06-zutty-compute-shader-rendering.md`

---

### Finding: Tauri WebGL Performance Degradation — Unresolved, Affects Production Builds
- **Source:** https://github.com/tauri-apps/tauri/issues/8020
- **Relevance:** critical to G3, G4
- **Key insight (1-2 sentences):** WebGL content that runs smoothly in standalone browsers becomes laggy when wrapped in Tauri production builds. Affects both Windows (WebView2) and macOS (WKWebView), suggesting a framework-level issue — possibly related to Tauri's custom protocol file serving (`tauri://`) vs HTTP. Issue closed "not planned" in Dec 2024 with no fix or workaround. This is a critical risk factor: Canvas 2D does not appear affected and should be the primary target over WebGL for Claudius.
- **Worth deep dive:** yes — needs benchmarking in actual Tauri production builds to assess severity
- **Status:** unclaimed
- **Detail file:** `02-research/F09-tauri-webgl-performance-concerns.md`

---

### Finding: Cross-Terminal Rendering Pattern Synthesis — Five Universal Principles
- **Source:** Synthesis of Warp, Alacritty, Kitty, Hyper, xterm.js, Zutty, VS Code findings
- **Relevance:** critical to G1, G2, G3, G4
- **Key insight (1-2 sentences):** Every high-performance terminal renderer shares five patterns: (1) texture atlas glyph caching (rasterize once, reuse), (2) programmatic box-drawing (never trust fonts for geometric chars), (3) cell grid model (flat array, not DOM tree), (4) differential/damage-based rendering (only redraw changed cells), (5) batched draw calls (minimize GPU/canvas state changes). For Claudius in Tauri WebView2, the recommended approach is hybrid: DOM for regular text (preserving shiki + accessibility), Canvas 2D overlay for box-drawing/block elements using programmatic geometric rendering, with a flat cell model and differential updates for streaming.
- **Worth deep dive:** yes — the hybrid DOM+Canvas architecture needs prototyping
- **Status:** unclaimed
- **Detail file:** `02-research/F10-rendering-approach-comparison.md`

---
