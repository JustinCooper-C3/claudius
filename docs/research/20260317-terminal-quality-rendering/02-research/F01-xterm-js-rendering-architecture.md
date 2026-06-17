# F01: xterm.js Rendering Architecture

> **Status:** unclaimed
> **Scout:** GUI Terminal Implementations
> **Relevance:** G1 (pixel-perfect alignment), G3 (WebView2 compatible), G4 (streaming performance)

## Summary

xterm.js supports three rendering backends — DOM, Canvas, and WebGL — all behind a common `IRenderer` interface. The project has progressively moved GPU-ward: DOM is now the default for compatibility, Canvas is a fallback addon, and WebGL is the recommended high-performance option. VS Code uses xterm.js with WebGL as the default terminal renderer.

## Key Findings

### Three Renderer Tiers

| Renderer | Mechanism | Performance | Box Drawing |
|----------|-----------|-------------|-------------|
| DOM | HTML elements per row | Slowest, GC pressure | Font-dependent (broken) |
| Canvas | Canvas 2D API + texture atlas | 5-45x faster than DOM | Custom glyphs supported |
| WebGL | GPU shaders + texture atlas | Up to 900% faster than Canvas | Custom glyphs supported |

### Texture Atlas System

Both Canvas and WebGL renderers share a texture atlas implementation:
- Glyphs are rasterized once and cached in GPU-resident `ImageBitmap` textures
- Atlas uses multiple 512x512 pages, merging up to 4096x4096 maximum
- Packing strategy uses multiple active rows, placing glyphs by pixel height
- Clipping prevents glyph pixels from overflowing into adjacent cells

### Custom Box-Drawing Glyphs (Critical for G1)

xterm.js **manually draws pixel-perfect box-drawing characters** rather than relying on fonts (issue #2409, merged PR #3416):
- Covers U+2500..257F (Box Drawing) and U+2580..259F (Block Elements)
- ~800 characters rendered programmatically using vector paths
- Powerline symbols (E0B0-E0BF) also custom-rendered
- Uses SVG-like path definitions with STROKE/FILL rendering types
- Characters stretch to fill cell dimensions including lineHeight/letterSpacing adjustments

### WebGL Rendering Pipeline

The WebGL renderer:
1. Builds a `Float32Array` with all cell rendering data
2. Uploads to GPU as a single buffer
3. Vertex + fragment shaders draw from the array
4. Character data pulled from texture atlas during rendering
5. Single upload per frame, GPU parallelism handles the rest

### VS Code Integration

VS Code's terminal uses xterm.js with:
- **Four render layers**: text, selection, links, cursor (independent canvases)
- **Differential rendering**: internal model tracks per-cell state, only changed cells redraw
- WebGL as default renderer since ~2020

## Relevance to Claudius

**High relevance.** xterm.js is web-native and runs in any Chromium-based environment including Tauri WebView2. Its custom box-drawing glyph system directly solves G1. However:

- We don't need full terminal emulation (PTY, ANSI escape processing)
- xterm.js is designed for terminal streams, not rendered markdown
- Using it for just code blocks/ASCII art would mean embedding a terminal widget within the chat view — possible but heavy
- The texture atlas + custom glyph approach is the key insight we could borrow even without using xterm.js itself

## Caution: Tauri WebGL Performance

There's a known unresolved issue (tauri-apps/tauri#8020) where WebGL renders significantly slower in Tauri-built apps vs the same code in a browser. The issue was closed without resolution. This affects both Windows (WebView2) and macOS (WKWebView). Canvas 2D rendering may be a safer bet inside Tauri.

## Sources

- [xterm.js DeepWiki Overview](https://deepwiki.com/xtermjs/xterm.js/1-overview)
- [VS Code Terminal Performance Blog](https://code.visualstudio.com/blogs/2017/10/03/terminal-renderer)
- [xterm.js Box Drawing Issue #2409](https://github.com/xtermjs/xterm.js/issues/2409)
- [xterm.js WebGL Renderer PR #1790](https://github.com/xtermjs/xterm.js/pull/1790)
- [xterm.js Texture Atlas Consolidation #4065](https://github.com/xtermjs/xterm.js/issues/4065)
- [VS Code WebGL Default Transition #106202](https://github.com/microsoft/vscode/issues/106202)
- [Tauri WebGL Lag Issue #8020](https://github.com/tauri-apps/tauri/issues/8020)
