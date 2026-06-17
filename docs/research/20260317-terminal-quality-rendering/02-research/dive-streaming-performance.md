# Deep Dive: Streaming Performance and Real-Time Rendering

> **Research Project:** `20260317-terminal-quality-rendering`
> **Phase:** 2 — Deep Dive
> **Topic Cluster:** Streaming Performance and Real-Time Rendering
> **Goals:** G1 (pixel-perfect alignment), G2 (code block quality), G3 (WebView2 compatible), G4 (streaming perf)
> **Date:** 2026-03-17

---

## Executive Summary

Streaming markdown with embedded code blocks and box-drawing characters requires solving three interleaved problems: (1) incremental markdown parsing that doesn't re-parse the entire document on each token, (2) a rendering pipeline that stays within the ~16ms frame budget, and (3) special handling for box-drawing characters that arrive mid-stream inside code blocks.

**Key conclusions:**

- **Incremental markdown parsing is solved.** Libraries like Incremark (6x faster than Streamdown, 28x faster than Markstream) achieve O(n) streaming by only processing new content. The streaming-markdown library takes an append-only DOM approach that never modifies already-rendered nodes.
- **The 16ms frame budget is achievable.** xterm.js WebGL renders a full 300x80 terminal in 2-3ms. Canvas 2D with texture atlas caching renders in 0.7-7ms. DOM rendering of static text is near-zero cost. Our hybrid approach (DOM text + canvas overlay for box-drawing) has ample budget.
- **xterm.js's fixed viewport is a dealbreaker for inline use.** Auto-growing height triggers resize cascades that the maintainers call "incredibly laggy." The terminal's row/column model is architecturally incompatible with variable-height content blocks.
- **OffscreenCanvas is viable but unnecessary.** WebView2 supports it (Chrome 69+), and it can move text rasterization off-thread, but our rendering workload is light enough that main-thread Canvas 2D suffices.
- **The hybrid DOM+Canvas approach is the winner for streaming.** DOM handles text (selection, accessibility, shiki highlighting), Canvas 2D overlay handles only box-drawing/block element characters where fonts fail. This limits canvas work to a small subset of content, keeping frame costs low.

---

## 1. xterm.js WriteBuffer + RenderService Architecture

### How Data Flows

```
terminal.write(data)
    |
    v
WriteBuffer (async queue, prevents UI blocking)
    |
    v
InputHandler -> EscapeSequenceParser (state machine)
    |
    v
BufferService + Cursor updates (model changes)
    |
    v
RenderService (debounces via RenderDebouncer)
    |
    v
requestAnimationFrame callback
    |
    v
IRenderer (DOM | Canvas | WebGL)
```

### Debouncing Mechanism

The `RenderService` coordinates all visual updates through a `RenderDebouncer` that coalesces multiple state changes into a single frame. When data arrives via `terminal.write()`:

1. **WriteBuffer** queues incoming data asynchronously — multiple `write()` calls within a single event loop tick are batched before any parsing occurs.
2. **InputHandler** processes the batch through the `EscapeSequenceParser` state machine, updating buffer and cursor state.
3. **RenderService** is notified of dirty regions but defers actual rendering.
4. **RenderDebouncer** schedules a single `requestAnimationFrame` callback that processes all accumulated state changes in one render pass.

This means 100 rapid `write()` calls during a streaming burst produce at most one render per frame (16ms at 60Hz).

### DEC Mode 2026 — Synchronized Output

Applications can bracket output with DEC private mode 2026 to explicitly batch updates:

```
ESC[?2026h  // begin synchronized update
...bulk writes...
ESC[?2026l  // end synchronized update, trigger single render
```

This prevents intermediate visual states during multi-line updates. For our streaming use case, we don't control the escape sequences (Claude's output is markdown, not VT100), but the architectural principle is the same: batch writes, render once per frame.

### IntersectionObserver Optimization

xterm.js uses `IntersectionObserver` to completely pause rendering when the terminal element is off-screen or hidden (e.g., inactive tabs). This was implemented via PR #1144 and means tabbed terminals have zero rendering cost when hidden.

**Relevance to Claudius:** Messages scrolled out of view in our chat should similarly skip rendering. Virtual scrolling / intersection-based rendering is a natural fit.

### Performance Numbers (WebGL Renderer)

From the original WebGL renderer PR benchmarks:

| Scenario | Canvas 2D | WebGL | Speedup |
|----------|-----------|-------|---------|
| 87x26 viewport (Mac) | 4.8ms | 0.69ms | 7x |
| 87x26 viewport (Win) | 7.31ms | 0.73ms | 10x |
| 300x80 viewport (Mac) | 15.28ms | 3.69ms | 4x |
| 300x80 viewport (Win) | 19.34ms | 2.06ms | 9x |

**Key insight:** Even Canvas 2D at 7ms for a standard terminal viewport is well within the 16ms frame budget. WebGL is overkill for our use case — we're rendering code blocks (typically 20-80 lines), not full terminal viewports.

---

## 2. WebGL Texture Atlas — Glyph Caching Deep Dive

### Atlas Architecture (xterm.js 5.1+)

The texture atlas caches rasterized glyphs for GPU-side reuse:

1. **Initial allocation:** Multiple 512x512 texture pages (small for fast GPU upload).
2. **Row packing:** Glyphs are assigned to rows based on pixel height — a 12px-tall glyph goes in a row sized for 12px glyphs, not a row sized for 24px emoji. This maximizes space utilization.
3. **Merging:** As pages fill, they merge into larger textures up to 4096x4096 maximum.
4. **Cache invalidation:** When the atlas is full and a new glyph is needed, the entire atlas clears and rebuilds. This is rare in practice (ASCII + common Unicode fits easily).
5. **Trim optimization:** Each glyph is trimmed to its minimal bounding rectangle, with offset metadata to position it correctly in the cell. No wasted transparent pixels.

### Rendering Pipeline

```
Per frame:
1. Walk dirty cells in the buffer
2. For each cell, look up glyph in atlas (or rasterize via fillText + cache)
3. Build Float32Array: [x, y, atlasU, atlasV, width, height, fgColor, bgColor, ...] per cell
4. Upload Float32Array to GPU
5. Single drawElementsInstanced call renders all characters
```

The Float32Array approach means the CPU does no drawing — it just assembles coordinate and UV data. The GPU handles all pixel output.

### Cost Per Glyph

- **First encounter:** ~0.1-0.5ms (Canvas 2D `fillText` + atlas insertion + GPU texture upload)
- **Cached hit:** Near zero — just 6 floats appended to the vertex buffer
- **Full frame of cached glyphs:** The entire 87x26 terminal (2,262 cells) renders in 0.69ms on WebGL

### Relevance to Claudius

We don't need a full texture atlas. Our box-drawing character set is ~128 glyphs (U+2500-257F) + ~32 block elements (U+2580-259F). These can be pre-rasterized as vector paths (not font glyphs) into a small atlas at startup. The VS Code approach of caching ~4096 character+color combos covers our entire needs with room to spare.

---

## 3. OffscreenCanvas Worker-Thread Rendering

### What It Does

`OffscreenCanvas` decouples canvas rendering from the DOM thread:

```javascript
// Main thread
const offscreen = canvas.transferControlToOffscreen();
worker.postMessage({ canvas: offscreen }, [offscreen]);

// Worker thread
const ctx = offscreen.getContext('2d');
ctx.fillText('code here', x, y); // runs off main thread
```

### Browser Support

| Browser | Version | Status |
|---------|---------|--------|
| Chrome | 69+ | Full support |
| Edge | 79+ | Full support |
| Firefox | 105+ | Full support |
| Safari | 16.4+ | Full support |
| WebView2 | All versions | Full support (inherits Chrome) |

### Performance Characteristics

- **Main thread relief:** All `fillText()`, `measureText()`, and drawing operations run in the worker. Main thread stays free for user interaction and DOM updates.
- **Transfer overhead:** The canvas control transfer is a one-time operation (zero-copy via transferable). Subsequent rendering has no cross-thread communication cost — the worker draws directly to the GPU-backed surface.
- **Limitation:** OffscreenCanvas is "fully detached from DOM" — no access to computed styles, no `window.getComputedStyle()`, no CSS custom properties. Font metrics must be passed explicitly.
- **Backend differences:** Chrome uses Skia GPU backend (Vulkan/Metal/D3D12), Firefox uses WebRender. Performance varies but both are fast for our scale.

### Assessment for Claudius

**Verdict: Not needed initially, useful optimization if streaming causes jank.**

Our rendering workload is small: a canvas overlay drawing box-drawing characters in visible code blocks. Even at 100 visible box-drawing characters, Canvas 2D `fillText()` or path drawing takes <1ms. The main thread can handle this alongside DOM updates.

OffscreenCanvas becomes valuable if we ever render entire code blocks via canvas (e.g., for a full terminal-quality renderer), where rasterizing hundreds of characters per frame during streaming could compete with DOM layout work.

---

## 4. Streaming Markdown Rendering

### The Problem

When streaming markdown from an LLM, content arrives token-by-token. A code block might arrive as:

```
Token 1: "Here's the code:\n\n```py"
Token 2: "thon\ndef hello"
Token 3: "():\n    print"
Token 4: '("world")\n```'
```

Traditional markdown parsers re-parse the entire document on each token — O(n²) complexity. At 1000 tokens, this means 500,000 parse operations.

### Library Comparison

| Library | Approach | Complexity | Benchmark (38 files, 6484 lines) |
|---------|----------|------------|----------------------------------|
| **Incremark** | Incremental block-level parsing, state machine | O(n) | 519ms |
| **Streamdown** (Vercel) | Memoized block rendering + remend repair | O(n) amortized | 3190ms (6.1x slower) |
| **streaming-markdown** | Append-only DOM, optimistic styling | O(n) | Not benchmarked (3kB gzipped) |
| **Markstream** | Full re-parse per update | O(n²) | 14684ms (28x slower) |
| **semidown** | Semi-incremental, block-level state | O(n) amortized | Not benchmarked |

### Streamdown Architecture (Vercel)

Streamdown is React-specific but its architecture patterns are transferable:

- **Memoized block rendering:** Completed blocks are cached and not re-rendered when new tokens arrive. Only the active (currently-streaming) block is re-parsed.
- **Unterminated block parsing via `remend`:** When a code fence is opened but not closed, `remend` repairs the markdown by inferring closure points. This means a partial ` ```python\ndef foo(): ` renders as a properly-highlighted Python code block even before the closing fence arrives.
- **Plugin architecture:** Syntax highlighting (`@streamdown/code` via Shiki), math (`@streamdown/math` via KaTeX), and diagrams (`@streamdown/mermaid`) are optional plugins that process completed blocks.
- **Known issue:** Shiki's async initialization causes flickering in virtual lists — components render empty before highlighting completes. Mitigation: pre-initialize the highlighter instance at app startup and cache output.

### streaming-markdown (thetarnav) — Append-Only DOM

This 3kB library takes a fundamentally different approach:

- **Never modifies existing DOM nodes.** New content is appended via `add_token`, `end_token`, `add_text`, and `set_attr` callbacks.
- **Optimistic code block styling:** When ` ``` ` is detected, the code block element is immediately styled — no waiting for the closing fence.
- **State maintained across `write()` calls.** Parser state persists between token arrivals. `parser_end()` flushes remaining content.
- **Text selection preserved.** Because existing nodes are never replaced, user text selection survives streaming updates.

### Incremark — Fastest Benchmarked Option

Incremark (Vue, React, Svelte, Solid) achieves O(n) by:

- Only processing new content (not re-parsing completed blocks)
- Maintaining a block-level state machine with intelligent boundary detection
- Supporting character, line, and block update granularity
- Using an `isFinished` flag to distinguish streaming from complete states
- Framework-agnostic core with dedicated Vue implementation

Performance advantage grows with document size: 16x faster than Streamdown on a 916-line file.

### Chrome's Best Practices (developer.chrome.com)

Google's official guidance for rendering streamed LLM responses:

1. **Never use `innerHTML` repeatedly** — forces full re-parse and re-render of all previous content plus syntax highlighting.
2. **Use `append()` or `insertAdjacentText('beforeend', chunk)`** for sequential additions.
3. **Streaming markdown parsers** (streaming-markdown recommended) handle partial blocks by holding output until ambiguous syntax resolves.
4. **DevTools Paint Flashing** confirms incremental parsers only repaint new content, not the entire message.
5. **Sanitize before render** — DOMPurify or rehype-harden to prevent prompt injection via model-generated HTML.

### How Box-Drawing Survives Streaming

The critical question: what happens when a code block containing box-drawing characters arrives mid-stream?

**Scenario:**
```
Token 1: "```\n┌──────"
Token 2: "──┐\n│ Hello"
Token 3: "  │\n└────"
Token 4: "────┘\n```"
```

**With append-only DOM approach:**
1. Token 1: Code block opened, `┌──────` rendered in `<pre><code>` element
2. Token 2: `──┐\n│ Hello` appended to existing text node
3. Token 3: `  │\n└────` appended
4. Token 4: `────┘` appended, code fence closed

**Canvas overlay for box-drawing:**
- After each append, scan the visible code block content for box-drawing characters (U+2500-257F, U+2580-259F)
- Position a canvas overlay (or update an existing one) aligned to the `<pre>` element
- Draw detected box-drawing characters as vector paths at exact cell positions
- Hide the DOM-rendered font glyphs for those characters (CSS `color: transparent` on spans, or character-level replacement)

**Key constraint:** The canvas overlay must be repositioned/resized as content streams in and the code block grows. This is a layout operation, but it's bounded: only the active (streaming) code block needs overlay updates. Completed code blocks have stable dimensions.

---

## 5. xterm.js Fixed Viewport Constraint

### The Problem

xterm.js uses a fixed rows × columns model:

```javascript
const term = new Terminal({ rows: 24, cols: 80 });
```

The entire architecture — buffer management, cursor positioning, scrollback, rendering — is built around this fixed grid. Changing dimensions requires `term.resize()`, which:

1. Reallocates internal buffers
2. Reflows wrapped lines
3. Notifies the backend process (if connected)
4. Triggers a full re-render

### Why Auto-Growing Is "Incredibly Laggy"

From xterm.js maintainer (jerch) in Discussion #4923:

> "The size concept is so crucial & deeply woven into terminals, that you always would have to go with `term.resize`."

Resize was designed as an exceptional event (user drags window edge), not a continuous operation (content grows line by line). Calling `resize()` on every new line of streaming output causes:

- **O(n) reflow** per resize (all lines re-wrapped)
- **Full re-render** per resize (entire viewport redrawn)
- **Memory pressure** — maintainer asked "what happens with 10,000+ lines?" An unbounded canvas height causes browser OOM

### Can We Work Around It?

**Option A: Pre-allocate large viewport, clip with CSS**
- Set `rows: 500` and use CSS `overflow: hidden` + `max-height` to show only filled lines
- Problems: wastes memory, still need to adjust `max-height` as content grows, no reflow

**Option B: One xterm.js instance per code block, fixed size**
- Measure expected content size, create terminal at that size
- Problems: don't know final size during streaming, multiple instances = memory overhead (~2MB each for WebGL renderer)

**Option C: Use xterm.js only for post-render static blocks**
- Stream via DOM (markdown parser), then replace completed code blocks with xterm.js instances
- Problems: flash of unstyled content during replacement, double-rendering cost

### Verdict: xterm.js Is Not Suitable for Inline Streaming Code Blocks

The fixed viewport is a fundamental architectural constraint, not a bug to be fixed. For Claudius's use case (variable-height code blocks inside scrolling chat messages), xterm.js adds complexity without solving the core problem.

**What xterm.js IS good for:** A dedicated full-screen terminal view (if we ever add one). Its WriteBuffer + RenderService architecture is a reference for building our own streaming pipeline.

---

## 6. Rendering Budget Analysis

### Frame Budget

At 60Hz: **16.67ms** per frame
At 120Hz: **8.33ms** per frame (high-refresh monitors)

Within that budget, the browser must:
- Execute JavaScript (~2-4ms for our streaming update)
- Run style/layout calculations (~1-2ms)
- Paint changed regions (~1-3ms)
- Composite layers (~0.5-1ms)

**Available JS budget:** ~8-10ms at 60Hz, ~4-5ms at 120Hz

### Cost Breakdown for Streaming Update

| Operation | Estimated Cost | Notes |
|-----------|---------------|-------|
| Parse new markdown token | <0.1ms | Incremental parser, single token |
| Create/append DOM node | <0.1ms | `append()` or `insertAdjacentText()` |
| Shiki syntax highlight (cached) | 0.5-2ms | Only for changed lines in active block |
| Canvas overlay scan for box-drawing | <0.5ms | Regex scan of visible text content |
| Canvas path drawing (box-drawing chars) | <1ms | ~128 possible glyphs, pre-defined paths |
| **Total per streaming token** | **~1-4ms** | Well within 16ms budget |

### Worst Case: Large Code Block Streaming

A 200-line code block with 50 box-drawing characters streaming at maximum speed (tokens arriving every frame):

- Incremental parse: 0.1ms
- DOM append: 0.1ms
- Shiki re-highlight of active block: 2-5ms (the bottleneck)
- Canvas overlay update: 0.5ms
- **Total: ~3-6ms** — safe at 60Hz, tight at 120Hz

**Mitigation for Shiki bottleneck:** Debounce syntax highlighting to every 3-5 frames during active streaming, apply final highlighting when streaming completes. Users won't notice a 50-80ms delay in syntax color application during rapid streaming.

### Comparison to Full Canvas Rendering

If we rendered entire code blocks via canvas (no DOM):

| Operation | Cost |
|-----------|------|
| Full canvas text render (80x25) | 4.8-7.3ms (Canvas 2D) |
| Full canvas text render (80x25) | 0.7ms (WebGL) |
| Accessibility DOM shadow sync | ~1ms |
| Text selection overlay management | ~1ms |
| Syntax highlighting (manual color application) | ~2ms |

Full canvas is feasible but requires reimplementing text selection, accessibility, and syntax highlighting. The hybrid DOM+Canvas approach avoids this entirely by using canvas only where fonts fail (box-drawing characters).

---

## 7. Recommended Streaming Architecture for Claudius

### Pipeline

```
LLM Token Stream
    |
    v
Incremental Markdown Parser (Incremark or streaming-markdown)
    |
    +---> Regular text: DOM append (existing markdown-it + shiki pipeline)
    |
    +---> Code block content: DOM append + box-drawing detection
              |
              +---> Box-drawing chars detected?
                      |
                      YES --> Canvas overlay positioned over <pre> element
                      |       Draw vector paths for U+2500-257F, U+2580-259F
                      |       Hide font glyphs via CSS (color: transparent per char)
                      |
                      NO  --> Pure DOM rendering (standard code block)
```

### Key Design Decisions

1. **Parser choice:** Incremark for Vue integration and best benchmarks, or streaming-markdown for minimal footprint (3kB). Evaluate both in prototype.

2. **Shiki integration:** Continue using shiki for syntax highlighting but debounce during active streaming (re-highlight every 100ms or on stream pause, not every token).

3. **Box-drawing detection:** After each DOM append to a code block, scan for characters in U+2500-257F and U+2580-259F ranges. Maintain a Set of code blocks that need canvas overlays.

4. **Canvas overlay lifecycle:**
   - Created when first box-drawing character detected in a code block
   - Resized on each streaming append (ResizeObserver on the `<pre>` element)
   - Finalized when code block is completed (closing fence received)
   - Disposed when message scrolls out of view (IntersectionObserver)

5. **Vector glyph rendering:** Port xterm.js's `CustomGlyphs.ts` approach — define ~160 box-drawing and block element glyphs as Canvas 2D path operations. Pre-compute at startup based on measured cell dimensions.

6. **Frame budget strategy:**
   - Streaming tokens: process immediately (DOM append is cheap)
   - Syntax highlighting: debounce to every 100ms during streaming
   - Canvas overlay: update on `requestAnimationFrame` after DOM mutations settle
   - Off-screen content: skip all rendering (IntersectionObserver)

---

## Sources

- [xterm.js Overview (DeepWiki)](https://deepwiki.com/xtermjs/xterm.js/1-overview)
- [xterm.js WebGL Renderer PR #1790](https://github.com/xtermjs/xterm.js/pull/1790)
- [xterm.js Auto-Growing Discussion #4923](https://github.com/xtermjs/xterm.js/discussions/4923)
- [xterm.js Pause/Resume Rendering #880](https://github.com/xtermjs/xterm.js/issues/880)
- [xterm.js 5.1.0 Release (Texture Atlas Improvements)](https://github.com/xtermjs/xterm.js/discussions/4334)
- [Streamdown (Vercel)](https://github.com/vercel/streamdown)
- [streaming-markdown (thetarnav)](https://github.com/thetarnav/streaming-markdown)
- [semidown (chuanqisun)](https://github.com/chuanqisun/semidown)
- [Incremark](https://www.incremark.com/)
- [Chrome Best Practices for LLM Rendering](https://developer.chrome.com/docs/ai/render-llm-responses)
- [OffscreenCanvas (web.dev)](https://web.dev/articles/offscreen-canvas)
- [OffscreenCanvas (MDN)](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas)
- [VS Code Terminal Canvas Renderer](https://code.visualstudio.com/blogs/2017/10/03/terminal-renderer)
- [WebGL Text Glyphs (WebGL Fundamentals)](https://webglfundamentals.org/webgl/lessons/webgl-text-glyphs.html)
- [Canvas fillText Performance Optimization](https://www.mirkosertic.de/blog/2015/03/tuning-html5-canvas-filltext/)
- [DOM vs Canvas (kirupa)](https://www.kirupa.com/html5/dom_vs_canvas.htm)
- [Tauri WebGL Performance Issue #8020](https://github.com/tauri-apps/tauri/issues/8020)
