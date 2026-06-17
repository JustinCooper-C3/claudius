# F03: Alacritty — OpenGL Terminal Rendering

> **Status:** unclaimed
> **Scout:** GUI Terminal Implementations
> **Relevance:** G1 (pixel-perfect), G4 (performance)

## Summary

Alacritty is a Rust-based terminal using OpenGL ES 2.0 for GPU-accelerated text rendering. Glyphs are rasterized once via `crossfont`, cached in texture atlases, and drawn in just two draw calls per frame. Damage tracking minimizes redraws. Achieves ~500 FPS on a full screen of text.

## Key Findings

### Rendering Pipeline

1. **Glyph rasterization**: `crossfont` library rasterizes glyphs on-demand
2. **Texture atlas caching**: Rasterized glyphs stored in GPU texture atlas (`GlyphCache`)
3. **Instance data upload**: Per-frame, instance data for visible glyphs uploaded once
4. **Two draw calls**: Entire screen rendered in just 2 draw calls per frame
5. **Damage tracking**: `DamageTracker` identifies changed regions, avoiding full redraws

### Architecture Components

| Component | Role |
|-----------|------|
| `display::Display` | Main coordinator — window, GL context, renderer |
| `GlyphCache` | Rasterize + cache glyphs in texture atlas |
| `RectRenderer` | Backgrounds, underlines, cursor (batched rects) |
| `RenderableContent` | Iterator over drawable cells from Grid<Cell> |
| `DamageTracker` | Track changed screen regions |

### Grid/Cell Model

Terminal content stored as `Grid<Cell>` where each cell contains:
- Character data (Unicode code point)
- Text attributes (bold, italic, underline flags)
- Foreground/background colors
- Optional hyperlink references

### Dual Shader Support

- **GLES2**: Older hardware compatibility
- **GLSL3**: Modern systems with full OpenGL 3+
- Runtime detection selects the appropriate shader set

### Box Drawing

Alacritty uses a `RectRenderer` for geometric primitives (underlines, undercurl, dotted, dashed). Box-drawing characters appear to use a combination of font glyphs and geometric rendering, though the exact split isn't documented in the DeepWiki overview.

## Relevance to Claudius

**Low-medium relevance — pattern inspiration.** Alacritty is a native OpenGL app, not web-based. But key patterns are transferable:

- **Two draw calls per frame** — shows that batching is the key to performance, not individual character rendering
- **Damage tracking** — only redraw changed regions. Critical for streaming content (G4)
- **Texture atlas pattern** — universal across all high-performance renderers
- **Grid<Cell> model** — clean abstraction we could use for our character cell grid

The damage tracking concept is particularly relevant: when streaming content arrives, we only need to render the new/changed cells, not the entire block.

## Sources

- [Alacritty DeepWiki](https://deepwiki.com/alacritty/alacritty)
- [Announcing Alacritty (Original Blog)](https://jwilm.io/blog/announcing-alacritty/)
- [Alacritty GitHub](https://github.com/alacritty/alacritty)
