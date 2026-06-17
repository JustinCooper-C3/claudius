# F06: Zutty — OpenGL Compute Shader Terminal Rendering

> **Status:** unclaimed
> **Scout:** GUI Terminal Implementations
> **Relevance:** G1 (cell alignment), G4 (performance)

## Summary

Zutty uses an OpenGL compute shader to render terminal content, where each shader instance independently handles one character cell. The approach eliminates CPU-side vertex calculation entirely — the GPU reads cell data from a buffer and composites glyphs from a texture atlas directly to the output image.

## Key Findings

### Compute Shader Architecture

Unlike traditional vertex/fragment shader pipelines (used by Alacritty, xterm.js), Zutty uses a compute shader:

1. Terminal state stored as a flat array: `cells[nCols * row + col]`
2. Each cell contains: Unicode code point, attribute flags, color data
3. Compute shader instances indexed by `gl_GlobalInvocationID` (maps to grid position)
4. Each instance independently reads its cell, looks up the glyph in the atlas, and writes pixels to the output image

### Two-Tier Texture Atlas

| Texture | Purpose | Size |
|---------|---------|------|
| Atlas position map | Maps Unicode code points to glyph locations | 256x256 |
| Glyph texture | Contains rasterized glyph bitmaps | Variable |

Font variants (bold, italic) stored as separate layers within the atlas texture.

### Character Cell Alignment

Perfect alignment is achieved because:
- The screen IS a grid — `cells[nCols * row + col]` — no layout engine involved
- Cell dimensions derived directly from font metrics
- Every cell is identically sized by construction
- No CSS, no flexbox, no browser rendering pipeline

### Performance Model

- Massively parallel: one compute shader per cell
- No CPU-side vertex coordinate calculation
- Single buffer upload per frame
- GPU handles all pixel-level composition

## Relevance to Claudius

**Low-medium relevance — conceptual inspiration.** Compute shaders aren't available in WebView2/WebGL2 (they require WebGPU). But the mental model is valuable:

- **Flat cell array** — the simplest possible data structure for terminal content. We could use a flat `Uint32Array` or similar for our cell grid
- **Per-cell independence** — each cell renders without knowledge of neighbors (except for wide characters). This maps well to Canvas 2D where we draw cell by cell
- **Separation of data and rendering** — terminal state is just data; rendering is a pure function of that data. Clean architecture regardless of the rendering backend

The "screen as flat array of cells" concept is the simplest mental model and could inform our Canvas 2D implementation.

## Sources

- [How Zutty Works: Rendering a Terminal with an OpenGL Compute Shader](https://tomscii.sig7.se/2020/11/How-Zutty-works)
