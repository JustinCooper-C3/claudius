# F04: Hyper Terminal — DOM to Canvas to WebGL Evolution

> **Status:** unclaimed
> **Scout:** GUI Terminal Implementations
> **Relevance:** G3 (WebView2/Chromium), G4 (streaming performance)

## Summary

Hyper is an Electron-based terminal that evolved through three rendering backends: DOM (Hyper 1), Canvas via xterm.js (Hyper 2), and WebGL (Hyper 3). This evolution is the most directly relevant case study for Claudius because Hyper runs in a Chromium webview — the same engine as Tauri's WebView2.

## Key Findings

### Rendering Evolution

| Version | Renderer | Mechanism | Performance |
|---------|----------|-----------|-------------|
| Hyper 1 | DOM (hterm) | HTML elements per cell | Slow, heavy DOM manipulation |
| Hyper 2 | Canvas (xterm.js) | Canvas 2D API | 5-45x faster than DOM |
| Hyper 3 | WebGL (xterm.js) | GPU-accelerated shaders | Fastest, lowest CPU usage |

### Why DOM Failed

- Creating HTML elements for every character cell caused GC pressure
- Layout engine recalculation on every frame was too expensive
- Selection handling fought against browser's native text selection
- Unicode characters with variable widths broke monospace alignment

### Electron IPC Overhead

Electron's multi-process architecture introduces IPC overhead:
- Terminal data flows: PTY process -> main process -> renderer process
- Data serialization/deserialization at each boundary
- Not a problem for Tauri (single process for commands)

### Current State

Hyper uses xterm.js with the WebGL addon, inheriting all of xterm.js's rendering capabilities including custom box-drawing glyphs. The progression validates that for Chromium webviews, WebGL > Canvas > DOM for terminal rendering.

## Relevance to Claudius

**High relevance — closest architectural match.** Hyper proves that Chromium webview + xterm.js WebGL/Canvas works for terminal-quality rendering. Key lessons:

1. **DOM rendering of terminal content is a dead end** — every major project abandoned it
2. **Canvas 2D is a viable middle ground** — 5-45x faster than DOM, no WebGL compatibility concerns
3. **The Chromium webview constraint doesn't block GPU-accelerated rendering** — both Canvas and WebGL work
4. **xterm.js is the de facto standard** for web-based terminal rendering

However, Hyper is a full terminal emulator. We only need terminal-quality rendering for code blocks and ASCII art within a chat view. The question is whether we can extract just the rendering layer.

## Sources

- [Hyper Official Site](https://hyper.is/)
- [Hyper GitHub](https://github.com/vercel/hyper)
- [Hyper 2 Hacker News Discussion](https://news.ycombinator.com/item?id=16900941)
