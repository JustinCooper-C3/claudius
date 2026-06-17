# F10: Rendering Approach Comparison Matrix

> **Status:** unclaimed
> **Scout:** GUI Terminal Implementations
> **Relevance:** G1, G2, G3, G4 (all goals)

## Summary

A synthesized comparison of all rendering approaches discovered across the research, evaluated against Claudius's specific constraints: Tauri WebView2, streaming content, code blocks within chat (not full terminal), and the existing markdown-it + shiki pipeline.

## Approach Comparison

### Full Rendering Approaches

| Approach | Box Drawing (G1) | Syntax Highlighting (G2) | WebView2 (G3) | Streaming (G4) | Complexity |
|----------|-----------------|------------------------|---------------|----------------|------------|
| DOM + CSS only | Poor | Excellent (shiki) | Native | Good | Low |
| Canvas 2D + texture atlas | Excellent | Custom needed | Yes | Good (diff render) | Medium |
| WebGL + texture atlas | Excellent | Custom needed | Risky (F09) | Excellent | High |
| xterm.js (full) | Excellent | N/A (terminal only) | Yes | Built-in | Medium |
| Hybrid: DOM text + Canvas box-drawing | Excellent | Excellent (shiki) | Yes | Good | Medium |

### The Hybrid Approach (Recommended for Deep Dive)

The most promising approach for Claudius combines findings from all research:

```
Regular text/code    -> DOM rendering (markdown-it + shiki, existing pipeline)
Box-drawing chars    -> Canvas 2D overlay (programmatic, like Kitty/xterm.js)
Block elements       -> Canvas 2D overlay (geometric primitives)
ASCII art blocks     -> Canvas 2D grid renderer (full cell grid)
```

**How it works:**
1. Detect content type during markdown parsing (code fence with box-drawing? ASCII art?)
2. Regular code blocks: render with shiki as today (DOM)
3. Blocks containing box-drawing/block elements: render in a Canvas 2D element
4. The Canvas renderer uses a cell grid model (inspired by Zutty/Alacritty)
5. Common ASCII glyphs cached in texture atlas (inspired by VS Code)
6. Box-drawing and block elements drawn as geometric primitives (inspired by Kitty/xterm.js)
7. Differential rendering for streaming (inspired by VS Code)

### Key Architecture Decisions Needed

| Decision | Options | Recommendation |
|----------|---------|----------------|
| When to use Canvas vs DOM | Per-block detection | Detect box-drawing Unicode in content |
| Canvas 2D vs WebGL | Canvas 2D safer | Canvas 2D (Tauri WebGL risk, F09) |
| Full xterm.js vs custom | Custom lighter | Custom — we don't need PTY/ANSI |
| Font for Canvas rendering | JetBrains Mono, DejaVu | JetBrains Mono (best line-height tolerance) |
| Glyph caching strategy | Texture atlas | Yes, for ASCII; programmatic for box-drawing |

## Cross-Cutting Patterns

Every high-performance terminal renderer shares these patterns:

1. **Texture atlas glyph caching** — rasterize once, reuse everywhere
2. **Programmatic box-drawing** — never trust fonts for geometric characters
3. **Cell grid model** — flat array of cells, not a tree of DOM nodes
4. **Differential/damage-based rendering** — only redraw what changed
5. **Batched draw calls** — minimize GPU/canvas state changes

## Relevance to Claudius

**This is the synthesis finding.** It combines all prior findings into actionable options. The hybrid DOM+Canvas approach threads the needle between:
- Preserving our existing markdown/shiki pipeline (G2)
- Achieving pixel-perfect box-drawing (G1)
- Working in Tauri WebView2 (G3)
- Supporting streaming content (G4)

The deep-dive phase should focus on: (a) prototyping the Canvas 2D cell grid renderer, (b) benchmarking Canvas 2D in Tauri production builds, and (c) determining the detection heuristic for routing content to Canvas vs DOM.

## Sources

All prior findings (F01-F09) synthesized.
