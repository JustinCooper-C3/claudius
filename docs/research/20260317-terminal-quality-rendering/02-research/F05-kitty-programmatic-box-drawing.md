# F05: Kitty — Programmatic Box-Drawing Characters

> **Status:** unclaimed
> **Scout:** GUI Terminal Implementations
> **Relevance:** G1 (pixel-perfect alignment)

## Summary

Kitty was a pioneer in programmatically generating box-drawing characters instead of relying on font glyphs. The approach has since been adopted by virtually all modern terminals (xterm.js, Alacritty, etc.). Kitty uses OpenGL for GPU-accelerated rendering and provides configurable line thickness for box-drawing characters.

## Key Findings

### Why Programmatic Rendering

Font renderers are fundamentally unsuitable for pixel-perfect box drawing because:
- Hinting algorithms adjust glyph outlines to align with pixel boundaries, but optimized for letter readability, not geometric precision
- Different font sizes produce different sub-pixel rounding, causing gaps
- Fallback font substitution can change character widths
- Line-height > 100% creates vertical gaps between "continuous" lines

As Kitty's author put it: font rendering for box-drawing is "a lost cause."

### Kitty's Implementation

- Box-drawing characters (U+2500-257F) and block elements (U+2580-259F) are **not loaded from fonts**
- Characters are generated as geometric primitives at runtime
- Line thickness is configurable in points, scaled by monitor DPI:
  - Four configurable thicknesses: thin, normal, thick, very thick
- Characters fill their cell exactly — no gaps, no overflow
- Works correctly at any font size and DPI

### GPU Rendering Stack

- OpenGL-based rendering for all content
- Supports a graphics protocol for inline images (raster graphics in terminal)
- Sixel and PNG image display within the terminal grid

### Industry Adoption

This approach has been adopted by:
- **xterm.js** — ~800 custom-drawn characters including box drawing, block elements, powerline symbols
- **Alacritty** — geometric primitives for special characters
- **gnome-terminal (VTE)** — custom drawing for U+2500-259F
- **Konsole** — similar approach

## Relevance to Claudius

**High relevance — this is THE solution to G1.** The universal consensus across all modern terminal emulators is clear: **do not rely on fonts for box-drawing characters. Draw them programmatically.**

For Claudius, this means:
- We need a rendering layer that can detect box-drawing Unicode ranges
- For those characters, bypass font rendering entirely
- Draw geometric lines/rectangles/arcs calculated from the cell dimensions
- This works in Canvas 2D, WebGL, or even SVG
- The cell grid must be calculated from the monospace font metrics first, then box-drawing fills exactly to cell boundaries

This is the single most important finding for achieving G1.

## Sources

- [Kitty Box Drawing Discussion #7680](https://github.com/kovidgoyal/kitty/discussions/7680)
- [Kitty Configuration Docs](https://sw.kovidgoyal.net/kitty/conf/)
- [Kitty Terminal Official Site](https://sw.kovidgoyal.net/kitty/)
