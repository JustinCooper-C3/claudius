# F02: Warp Terminal — Custom GPU UI Framework

> **Status:** unclaimed
> **Scout:** GUI Terminal Implementations
> **Relevance:** G1 (pixel-perfect), G4 (streaming performance)

## Summary

Warp built a custom Rust UI framework with GPU-accelerated rendering, achieving <2ms redraw times and >144 FPS consistently. Their architecture decomposes all UI into three GPU primitives (rect, image, glyph) rendered via platform-specific shader code (<250 lines). Cross-platform via WGPU (Metal/Vulkan/OpenGL/DirectX).

## Key Findings

### Three-Tier Rendering Stack

```
┌─────────────────────────────────┐
│  Application Features           │  (blocks, menus, AI panels)
├─────────────────────────────────┤
│  UI Elements                    │  (snackbar, context menu, block)
├─────────────────────────────────┤
│  GPU Primitives                 │  rect, image, glyph
│  ~250 lines of shader code      │
└─────────────────────────────────┘
```

### Glyph Rendering

- Glyphs rasterized once, stored in texture atlases
- Texture atlas lookup during rendering avoids redundant work
- Minimized GPU state changes between frames
- Combined with rect primitives for backgrounds, underlines, cursors

### Performance Numbers

| Metric | Value |
|--------|-------|
| Average redraw time | 1.9ms |
| Sustained FPS | >144 FPS at 4K |
| GPU-only FPS capability | >400 FPS |
| Shader code per platform | ~250 lines |

### Custom UI Framework

Built in collaboration with Nathan Sobo (Atom/Zed co-founder). Architecture inspired by Flutter:
- Element tree with layout/paint separation
- Compose complex UI from primitive elements
- Platform GPU backend is swappable — only primitives need reimplementation

### Cross-Platform Strategy

Started with Metal (macOS), expanding via WGPU:
- Metal (macOS)
- Vulkan (Linux)
- DirectX 12 (Windows)
- OpenGL (fallback)
- WebGL/WASM planned

## Relevance to Claudius

**Medium relevance — architectural inspiration only.** Warp's approach is native GPU rendering, not web-based. We can't use their framework inside WebView2. However, the conceptual architecture is valuable:

- The "three primitives" decomposition (rect, image, glyph) is clean and could inform a Canvas 2D renderer design
- Texture atlas approach for glyph caching is universal — works in Canvas, WebGL, and native
- The element tree / primitive separation is a good mental model for our own rendering layer

We can't port this to Tauri WebView2 directly, but the performance numbers show what's possible when you own the rendering pipeline end-to-end.

## Sources

- [How Warp Works (Official Blog)](https://www.warp.dev/blog/how-warp-works)
- [Inside Warp AI Agentic Terminal (Medium)](https://medium.com/@XPII/inside-warp-ai-agentic-terminal-7ac9861dbfbe)
- [Warp GPU Rendering Deep Dive (Medium)](https://medium.com/@jasmine.mauge/warp-delving-into-the-world-of-gpu-rendering-and-ai-in-the-future-of-terminal-applications-59274930982f)
