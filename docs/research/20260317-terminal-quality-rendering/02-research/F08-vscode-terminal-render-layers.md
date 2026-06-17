# F08: VS Code Terminal — Render Layer Architecture

> **Status:** unclaimed
> **Scout:** GUI Terminal Implementations
> **Relevance:** G1 (alignment), G2 (code rendering), G3 (Chromium), G4 (streaming)

## Summary

VS Code's integrated terminal uses xterm.js with a layered Canvas/WebGL architecture. The key innovation is differential rendering with an internal cell model — only changed cells are redrawn. Four independent render layers (text, selection, links, cursor) simplify drawing logic and enable targeted updates.

## Key Findings

### Render Layer Architecture

```
┌─────────────────────┐
│  Cursor Layer        │  (Canvas — blinking cursor only)
├─────────────────────┤
│  Link Layer          │  (Canvas — underlined links)
├─────────────────────┤
│  Selection Layer     │  (Canvas — selection highlight)
├─────────────────────┤
│  Text Layer          │  (Canvas/WebGL — character glyphs)
└─────────────────────┘
```

Each layer is an independent canvas element stacked via CSS. Only the affected layer redraws when state changes (e.g., cursor blink doesn't redraw text).

### Differential Rendering

The renderer maintains a "slim internal model" tracking each cell's state:
- Character content
- Foreground/background colors
- Style attributes (bold, italic, underline)

On each frame, the renderer diffs the new terminal state against the model and only redraws cells that changed. This is critical for streaming performance — appending a line of text only draws that line, not the entire viewport.

### Texture Atlas for Common Characters

- ASCII characters (0x20-0x7E) in common styles pre-rendered into an `ImageBitmap`
- GPU-resident texture is faster than repeated `fillText()` calls
- Less common characters rendered on-demand and cached

### Performance Results

| Metric | DOM Renderer | Canvas Renderer | Improvement |
|--------|-------------|-----------------|-------------|
| Frame time | >16.6ms (skipped frames) | <16.6ms (consistent 60fps) | 5-45x |
| GC pressure | High (DOM nodes) | Low (reused canvas) | Significant |
| Layout cost | Expensive (reflow) | None (direct draw) | Eliminated |

### WebGL as Default

VS Code transitioned to WebGL as the default terminal renderer (~2020), with Canvas as automatic fallback. The WebGL renderer further reduces CPU load by offloading composition to GPU cores.

## Relevance to Claudius

**High relevance — most applicable architecture for our use case.** VS Code proves this stack works in a Chromium-based environment:

1. **Layered canvases** — we could use this for code blocks: text layer + selection layer + line numbers
2. **Differential rendering** — essential for streaming content (G4). When new tokens arrive, only render the delta
3. **Texture atlas for common chars** — pre-render ASCII at common sizes, custom-draw box-drawing
4. **The internal cell model** — a simple 2D array tracking per-cell state enables efficient diffing

The key question for Claudius: VS Code renders a full terminal viewport. We need to render code blocks within a scrolling chat. The render layer concept still applies, but we need to instantiate it per code block rather than per terminal.

## Sources

- [VS Code Terminal Performance Blog Post](https://code.visualstudio.com/blogs/2017/10/03/terminal-renderer)
- [VS Code WebGL Terminal PR #84440](https://github.com/microsoft/vscode/pull/84440)
- [VS Code WebGL Default Transition #106202](https://github.com/microsoft/vscode/issues/106202)
- [Tyriar (Daniel Imms) HN Comment on Terminal Renderers](https://news.ycombinator.com/item?id=27131659)
