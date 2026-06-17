# Terminal-Quality Rendering — Research Purpose

> **Project:** `20260317-terminal-quality-rendering`
> **Created:** 2026-03-17
> **Status:** Research Complete

---

## Problem Statement

Box-drawing characters, ASCII art, and code blocks don't align properly in Claudius's WebView2 GUI. Browsers don't enforce a character cell grid like terminals do — they use font glyph metrics, which means box-drawing characters can render at slightly different widths than regular characters, breaking alignment.

Claude Code achieves perfect alignment because it renders in a real terminal where every character occupies exactly one cell. We need to match that quality in our Tauri WebView2 GUI.

Specific symptoms:
- Dashed box-drawing chars (`╌` `╎`) misalign with solid ones (`─` `│`)
- Vertical bars don't line up across lines
- ASCII art wireframes look broken despite using a monospace font
- Font substitution for missing glyphs introduces width inconsistencies

## Goals

- **G1:** Achieve pixel-perfect alignment for box-drawing characters and ASCII art in the chat view
- **G2:** Maintain readable, attractive code block rendering with syntax highlighting
- **G3:** Find a solution that works within Tauri WebView2 (Chromium-based) constraints
- **G4:** Keep the solution performant for streaming content (messages arriving in real-time)

## Scope

### In Scope
- Font selection and glyph coverage for Unicode box-drawing block (U+2500–U+257F)
- CSS techniques for enforcing character cell grids in browsers
- Canvas-based rendering approaches (xterm.js, custom)
- How VS Code, Warp, Hyper, Alacritty solve this in their GUI terminals
- WebGL/canvas vs DOM rendering tradeoffs
- Impact on our existing markdown-it + shiki pipeline
- Streaming rendering compatibility

### Out of Scope
- Full terminal emulation (we don't need PTY, ANSI escape processing)
- Mobile rendering (desktop only for now)
- Print/PDF rendering

## Design Principles

- Don't break the existing chat experience for regular text — this should enhance code/ASCII blocks only
- The solution should be theme-aware (inherit Ink-Pixel Dark colors)
- Performance matters — streaming messages can't lag
- Prefer standards-compliant CSS over hacks where possible

## Success Criteria

- [ ] Box-drawing wireframes render with perfect alignment (visual parity with Claude Code terminal)
- [ ] Code blocks maintain syntax highlighting quality
- [ ] Solution works with streaming content (no layout jumps)
- [ ] No regression in regular markdown text rendering
- [ ] Recommendation is implementable within our existing stack

## Open Questions

- Is this a font problem, a CSS problem, or a rendering engine problem?
- Should code blocks and ASCII art use a different rendering approach than regular chat text?
- Is xterm.js viable for just the code/ASCII portions (not full terminal)?
- What font has the best glyph coverage for box-drawing + regular code?
- Does VS Code's terminal use DOM or canvas? What about their editor view?
