# Scout: Production Chat/Code App Code Block Rendering

> Scout Domain: Production Chat/Code Apps
> Date: 2026-03-17

---

## Finding 1: Discord — Custom "gg mono" Font

**Source:** Discord Previews (Twitter/X), Discord support forums
**Relevance:** G1, G2

Discord replaced Source Code Pro with their own custom "gg mono" monospaced font for code blocks. Source Code Pro remains as fallback for non-Latin characters. The historic font stack was: `Consolas, "Andale Mono WT", "Andale Mono", "Lucida Console", "Lucida Sans Typewriter", "DejaVu Sans Mono", "Bitstream Vera Sans Mono", "Liberation Mono", "Nimbus Mono L", Monaco, "Courier New", Courier, monospace`.

**Key insight:** Discord invested in a custom font specifically for their code rendering, suggesting off-the-shelf fonts didn't meet their quality bar. Mobile Android still had issues with falling back to sans-serif in code blocks — a known pain point.

**Dive-worthy:** No — the font itself is proprietary. The pattern (custom font) is noted.

---

## Finding 2: GitHub — ui-monospace First, Monaspace for the Future

**Source:** GitHub community discussions, Monaspace repository
**Relevance:** G1, G2, G3

GitHub's current code block font stack: `ui-monospace, SFMono-Regular, SF Mono, Menlo, Consolas, Liberation Mono, monospace`. They shifted from `SFMono-Regular` first to `ui-monospace` first for better cross-platform system font matching.

GitHub Next developed **Monaspace** — a superfamily of 5 monospace fonts. Monaspace v1.2 includes a **full suite of box-drawing glyphs** that obey the width axis, so box drawing works even with wide variants. This is the strongest candidate for G1.

**Dive-worthy:** YES — Monaspace's box-drawing support and web font availability make it a top candidate.

---

## Finding 3: Slack — Consolas/Monaco Stack, No Special Treatment

**Source:** Slack help docs, Electron inspection, GitHub SDK issue #164
**Relevance:** G2

Slack code blocks use: `Consolas, monaco, "Ubuntu Mono", courier, monospace`. The main UI uses Lato (sans-serif). No special handling for ASCII art or box-drawing characters — users have reported alignment issues with fixed-width column content in Slack (GitHub issue #164 on python-slack-sdk).

**Key insight:** Slack does NOT solve the box-drawing problem. ASCII art breaks in Slack.

**Dive-worthy:** No — Slack is a negative example for G1.

---

## Finding 4: VS Code / Copilot Chat — Editor Font Inheritance

**Source:** VS Code docs, GitHub issues #244920, #233937
**Relevance:** G2, G3

VS Code Copilot Chat uses CSS variable `--vscode-copilot-chat-font-family` defaulting to `Consolas, monospace`. Code blocks within chat use Monaco tokenizer styling (`.monaco-tokenized-source`). The `chat.editor.fontSize` setting controls code block size separately from prose text.

Cursor (VS Code fork) inherits the same system — code blocks in chat use the editor's font family. Custom styling requires the APC Customize UI++ extension with `!important` overrides.

**Key insight:** Both VS Code and Cursor lean on the editor's existing font/tokenizer infrastructure for code blocks in chat. They don't solve ASCII art alignment — they solve syntax highlighting.

**Dive-worthy:** No — approach is IDE-specific, not transferable to Tauri webview.

---

## Finding 5: Notion — SFMono / Roboto Mono Stack

**Source:** Notion help center, CSS inspection reports
**Relevance:** G2

Notion code blocks use a font stack likely including `SFMono-Regular, Roboto Mono, monospace`. They support syntax highlighting for 60+ languages. No special treatment for box-drawing characters. Monospace option is one of three built-in typography choices (Default, Serif, Mono).

**Dive-worthy:** No — standard approach, nothing novel for our goals.

---

## Finding 6: "The Monospace Web" — CSS Grid Alignment Masterclass

**Source:** https://wickstrom.tech/2024-09-26-how-i-built-the-monospace-web.html
**Relevance:** G1, G3 (CRITICAL)

Oskar Wickstrom built an entire website using monospace grid alignment. Key techniques:

- **Font choice: JetBrains Mono** — chosen specifically because it supports box-drawing characters at line-heights up to 120%, where most fonts break
- **Grid unit: `1ch` width, `line-height` height** — every element snaps to this grid
- **CSS `round(down, 100%, 1ch)`** — ensures responsive resizing in grid-aligned steps
- **`font-variant-numeric: tabular-nums lining-nums`** — prevents alternate glyph widths from breaking alignment
- **Line-height as CSS variable** `--line-height: 1.2rem` — used everywhere for vertical rhythm
- **Font-weight: 500** — slightly heavier for readability

This is the most directly applicable finding. It proves pixel-perfect box-drawing is achievable in web/Chromium contexts with the right font + CSS combination.

**Dive-worthy:** YES — this is the primary reference implementation for our goals.

---

## Finding 7: JetBrains Mono Box-Drawing Fix (Issue #165)

**Source:** https://github.com/JetBrains/JetBrainsMono/issues/165
**Relevance:** G1

JetBrains Mono had gaps between vertically adjacent box-drawing characters. Fixed in v1.0.4 (March 2020). The issue was that box-drawing glyphs didn't span the full line height. Consolas was cited as a reference for correct behavior. The fix adjusted glyph metrics so box-drawing characters fill their full vertical space at line-spacing 1.0.

**Key insight:** Box-drawing alignment is a font metrics issue, not just a CSS issue. Font choice is critical — the font's glyphs must be designed to fill the line height. JetBrains Mono (post-1.0.4) and Consolas both handle this correctly.

**Dive-worthy:** No — the fix is already shipped. Just confirms JetBrains Mono is a good choice.

---

## Finding 8: Unicode Fixed-Width Workaround via CSS `ch` Units

**Source:** https://www.w3tutorials.net/blog/how-to-display-special-unicode-characters-using-monospace-font-in-html-with-preserved-character-width/
**Relevance:** G1, G3

For characters that render at variable widths even in monospace fonts (emojis, CJK, math symbols), the workaround is:

```css
.fixed-char {
  display: inline-block;
  width: 1ch;
  text-align: center;
  overflow: hidden;
}
```

Font stack recommendation: `"Noto Mono", "Roboto Mono", "Source Code Pro", monospace` for broadest Unicode coverage. Use `2ch` for known double-width characters. Apply NFC normalization to prevent combining characters from adding extra width.

**Dive-worthy:** No — technique is documented, applies as-needed for edge cases.

---

## Finding 9: Cascadia Code Box-Drawing Alignment (Microsoft)

**Source:** GitHub releases, font comparison blogs
**Relevance:** G1

Cascadia Code (Microsoft's monospace font for Windows Terminal) adjusted box-drawing characters to align with GDI metrics and added DWrite-specific variants using `rclt` (required contextual alternates). Box-drawing line heights were shifted to better align with block glyphs. However, some alignment issues remain under certain rendering conditions.

**Key insight:** Even Microsoft's dedicated terminal font required multiple iterations to get box-drawing right. The DWrite vs GDI metrics split means behavior can differ between rendering engines. In WebView2 (Chromium/Skia), DirectWrite is used — so the DWrite-aligned variants should work.

**Dive-worthy:** No — confirms Cascadia Code works in DirectWrite (our runtime) but has edge cases. JetBrains Mono and Monaspace are stronger candidates.

---

## Finding 10: Streamdown — Streaming Markdown Rendering Performance

**Source:** https://github.com/vercel/streamdown, Vercel changelog
**Relevance:** G4

Streamdown (by Vercel) is purpose-built for AI streaming markdown. Key techniques:

- **Memoized block rendering** — parsed Markdown blocks are memoized to prevent re-parse/re-render on each token
- **Unterminated block parsing** via `remend` — handles incomplete code fences gracefully during streaming
- **Shiki for syntax highlighting** — but with a known issue: async Shiki initialization causes flickering in virtual lists (issue #186)
- **Plugin architecture** — code highlighting is opt-in via `@streamdown/code`

The Shiki flickering issue is important: when code blocks are in virtual/recycled DOM, the async highlighter initialization causes blank flashes. Solution is to pre-initialize the highlighter and cache highlighted output.

**Dive-worthy:** YES — the memoization and streaming patterns directly apply to G4. The Shiki virtual-list issue is a known trap to avoid.

---

## Summary of Font Stacks Across Apps

| App | Code Block Font Stack | Custom Font? | Box-Drawing? |
|-----|----------------------|--------------|--------------|
| Discord | gg mono, Source Code Pro, Consolas, ... | Yes (gg mono) | Unknown |
| GitHub | ui-monospace, SFMono-Regular, Menlo, Consolas, ... | Developing (Monaspace) | Yes (Monaspace v1.2) |
| Slack | Consolas, monaco, Ubuntu Mono, courier | No | Broken |
| VS Code Chat | Consolas, monospace (via CSS var) | No (uses editor font) | Depends on editor font |
| Cursor Chat | Inherits VS Code | No | Depends on editor font |
| Notion | SFMono-Regular, Roboto Mono, monospace | No | Not addressed |

## Recommended Dive Topics

1. **Monaspace font evaluation** — Test box-drawing characters, measure glyph metrics, evaluate web font loading perf in WebView2
2. **"The Monospace Web" CSS techniques** — Extract and adapt the `ch`-grid, `round()`, and line-height patterns for our code block renderer
3. **Streaming markdown memoization** — Adapt Streamdown's memoization pattern for Vue 3 with our existing markdown-it + shiki pipeline
