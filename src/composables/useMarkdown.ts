import { ref } from 'vue'
import type { Ref } from 'vue'
import MarkdownIt from 'markdown-it'
import type Token from 'markdown-it/lib/token.mjs'
import { createHighlighter, bundledLanguages } from 'shiki/bundle/web'
import type { Highlighter, BundledLanguage } from 'shiki/bundle/web'
import { hasBoxDrawing } from '@/utils/hasBoxDrawing'

// Module-level singletons (F-007): initialized once, shared across all useMarkdown() calls.
// This avoids re-initializing shiki WASM for every ChatMessageAssistant component instance.

let md: MarkdownIt | null = null
let highlighter: Highlighter | null = null
const isReady: Ref<boolean> = ref(false)

// Track languages currently being loaded to avoid duplicate async loads
const loadingLanguages = new Set<string>()

/** Escape HTML entities for use in fallback <pre><code> blocks. */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Check if a language string is a valid bundled language key.
 */
function isBundledLanguage(lang: string): lang is BundledLanguage {
  return lang in bundledLanguages
}

/**
 * Attempt to load a language asynchronously. On success, the isReady ref
 * is toggled to trigger Vue reactivity so consumers re-render with
 * syntax highlighting for the newly loaded language.
 */
function loadLanguageAsync(lang: string): void {
  if (!highlighter || !isBundledLanguage(lang) || loadingLanguages.has(lang)) {
    return
  }

  loadingLanguages.add(lang)

  highlighter.loadLanguage(lang).then(
    () => {
      loadingLanguages.delete(lang)
      // Toggle isReady to trigger reactivity for re-render
      isReady.value = false
      isReady.value = true
    },
    () => {
      loadingLanguages.delete(lang)
      // Language failed to load -- fence renderer will continue using fallback
    },
  )
}

/**
 * Convert code text into a CSS Grid of character cells.
 * Each character gets `display:inline-block; width:1ch; text-align:center`
 * which forces every glyph (including symbols like ★) into exactly one
 * monospace cell — the same behavior a terminal enforces.
 */
function wrapInCharGrid(code: string): { html: string; maxCols: number } {
  const lines = code.replace(/\n$/, '').split('\n')
  const maxCols = Math.max(...lines.map((l) => [...l].length))

  let html = ''
  for (let row = 0; row < lines.length; row++) {
    const chars = [...lines[row]]
    for (const ch of chars) {
      const escaped = escapeHtml(ch)
      html += `<span class="cg">${escaped}</span>`
    }
    // Pad short lines so the grid stays rectangular
    for (let pad = chars.length; pad < maxCols; pad++) {
      html += '<span class="cg"> </span>'
    }
  }
  return { html, maxCols }
}

/** Render a fenced code block, delegating to shiki when available. */
function fenceRenderer(tokens: Token[], idx: number): string {
  const token = tokens[idx]
  const code = token.content
  const lang = (token.info || '').trim().split(/\s+/)[0] || ''
  const isBoxDrawing = hasBoxDrawing(code)

  // Box-drawing blocks use CSS Grid character cells for pixel-perfect alignment
  if (isBoxDrawing) {
    const { html: gridHtml, maxCols } = wrapInCharGrid(code)
    const gridStyle = `display:grid;grid-template-columns:repeat(${maxCols},1ch);white-space:normal;`
    return `<pre class="code-block--box-drawing" style="background: var(--surface); padding: 1em; border-radius: 6px; overflow-x: auto;"><code style="${gridStyle}">${gridHtml}</code></pre>`
  }

  if (highlighter && lang) {
    const loadedLangs = highlighter.getLoadedLanguages()

    if (loadedLangs.includes(lang)) {
      try {
        return highlighter.codeToHtml(code, {
          lang,
          theme: 'github-dark',
        })
      } catch {
        // Unexpected error -- fall through to plain rendering
      }
    } else {
      // Language not yet loaded -- trigger async load for next render
      loadLanguageAsync(lang)
    }
  }

  // Fallback: plain <pre><code> with dark background
  const langClass = lang ? ` class="language-${escapeHtml(lang)}"` : ''
  return `<pre style="background: var(--surface); padding: 1em; border-radius: 6px; overflow-x: auto;"><code${langClass}>${escapeHtml(code)}</code></pre>`
}

/** Override default link renderer to add target="_blank" rel="noopener". */
function configureLinkRenderer(mdInstance: MarkdownIt): void {
  // Capture the existing link_open rule or fall back to the default token renderer.
  // Using permissive types here because markdown-it's internal renderer types
  // use a namespace that doesn't resolve cleanly via ESM default import.
  const defaultLinkOpen =
    mdInstance.renderer.rules.link_open ??
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ((tokens: Token[], idx: number, options: any, _env: any, self: any): string =>
      self.renderToken(tokens, idx, options) as string)

  mdInstance.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx]

    // Add target="_blank"
    const targetIdx = token.attrIndex('target')
    if (targetIdx < 0) {
      token.attrPush(['target', '_blank'])
    } else if (token.attrs) {
      token.attrs[targetIdx][1] = '_blank'
    }

    // Add rel="noopener"
    const relIdx = token.attrIndex('rel')
    if (relIdx < 0) {
      token.attrPush(['rel', 'noopener'])
    } else if (token.attrs) {
      token.attrs[relIdx][1] = 'noopener'
    }

    return defaultLinkOpen(tokens, idx, options, env, self)
  }
}

/** Initialize the markdown-it instance (synchronous). */
function initMarkdownIt(): MarkdownIt {
  const instance = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: true,
  })

  // Custom fence renderer for syntax highlighting
  instance.renderer.rules.fence = fenceRenderer

  // Override link renderer for external link safety
  configureLinkRenderer(instance)

  return instance
}

/** Initialize shiki highlighter asynchronously. */
async function initShiki(): Promise<void> {
  try {
    highlighter = await createHighlighter({
      themes: ['github-dark'],
      langs: [],
    })
    isReady.value = true
  } catch (err: unknown) {
    console.warn(
      '[useMarkdown] shiki initialization failed, falling back to plain code blocks:',
      err instanceof Error ? err.message : String(err),
    )
    // isReady stays false -- code blocks will use the plain fallback
  }
}

// Kick off initialization immediately on module load
md = initMarkdownIt()
initShiki()

/**
 * Composable for rendering markdown with syntax-highlighted code blocks.
 *
 * Uses a module-level singleton pattern: the markdown-it instance and shiki
 * highlighter are initialized once and shared across all consumers.
 *
 * Before shiki finishes loading, code blocks render as plain `<pre><code>`
 * with a dark background (graceful degradation). Once shiki is ready,
 * `isReady` becomes true and consumers can re-render for highlighted output.
 *
 * Languages are loaded on-demand: the first render of an unknown language
 * falls back to plain code, triggers an async load, and subsequent renders
 * will include syntax highlighting.
 *
 * @returns Reactive markdown rendering state and function
 */
export function useMarkdown(): {
  renderMarkdown: (source: string) => string
  isReady: Ref<boolean>
} {
  function renderMarkdown(source: string): string {
    if (!md) {
      return escapeHtml(source)
    }
    return md.render(source)
  }

  return {
    renderMarkdown,
    isReady,
  }
}
