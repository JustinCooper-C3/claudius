import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Mock shiki BEFORE importing the module under test.
// The fenceRenderer uses a module-level `highlighter` singleton initialized at
// import time.  By mocking shiki/bundle/web we control whether the highlighter
// is "available" (returns HTML) or absent (null → fallback path).
// ---------------------------------------------------------------------------

// Track mock state so individual tests can toggle highlighter behaviour.
let mockHighlighter: {
  codeToHtml: ReturnType<typeof vi.fn>
  getLoadedLanguages: ReturnType<typeof vi.fn>
  loadLanguage: ReturnType<typeof vi.fn>
} | null = null

vi.mock('shiki/bundle/web', () => ({
  createHighlighter: vi.fn(async () => mockHighlighter),
  bundledLanguages: { typescript: true, javascript: true },
}))

// Also need to ensure hasBoxDrawing is the real implementation
// (no mock needed — it's a pure function).

describe('useMarkdown – fenceRenderer box-drawing integration', () => {
  // We re-import useMarkdown for each describe block so we can control the
  // module-level singleton state.  `vi.resetModules()` clears the module cache.

  describe('fallback path (no shiki)', () => {
    beforeEach(() => {
      vi.resetModules()
      // Ensure shiki createHighlighter resolves to null → fallback code path
      mockHighlighter = null
    })

    it('adds code-block--box-drawing class when code has 3+ box-drawing chars', async () => {
      const { useMarkdown } = await import('./useMarkdown')
      const { renderMarkdown } = useMarkdown()

      // ┌──┐ has 4 box-drawing chars → above threshold
      const md = '```\n┌──┐\n│hi│\n└──┘\n```'
      const html = renderMarkdown(md)

      expect(html).toContain('code-block--box-drawing')
    })

    it('does NOT add box-drawing class for regular code', async () => {
      const { useMarkdown } = await import('./useMarkdown')
      const { renderMarkdown } = useMarkdown()

      const md = '```js\nconst x = 42;\nconsole.log(x);\n```'
      const html = renderMarkdown(md)

      expect(html).not.toContain('code-block--box-drawing')
    })

    it('class is absent when box-drawing chars are below threshold', async () => {
      const { useMarkdown } = await import('./useMarkdown')
      const { renderMarkdown } = useMarkdown()

      // Only 2 box-drawing chars → below default threshold of 3
      const md = '```\nhello ─│ world\n```'
      const html = renderMarkdown(md)

      expect(html).not.toContain('code-block--box-drawing')
    })

    it('fallback renders <pre><code> with escaped content', async () => {
      const { useMarkdown } = await import('./useMarkdown')
      const { renderMarkdown } = useMarkdown()

      const md = '```\n<script>alert("xss")</script>\n```'
      const html = renderMarkdown(md)

      expect(html).toContain('&lt;script&gt;')
      expect(html).toContain('<pre')
      expect(html).toContain('<code')
    })
  })

  describe('shiki path (highlighter available)', () => {
    beforeEach(() => {
      vi.resetModules()
      mockHighlighter = {
        codeToHtml: vi.fn(
          (code: string, opts: { lang: string; theme: string }) =>
            `<pre class="shiki github-dark"><code><span>${code}</span></code></pre>`,
        ),
        getLoadedLanguages: vi.fn(() => ['typescript', 'javascript']),
        loadLanguage: vi.fn(async () => {}),
      }
    })

    it('box-drawing blocks bypass shiki and use char grid even with language hint', async () => {
      const { useMarkdown } = await import('./useMarkdown')

      await vi.waitFor(() => {
        const { isReady } = useMarkdown()
        expect(isReady.value).toBe(true)
      })

      const { renderMarkdown } = useMarkdown()
      // typescript fence with box-drawing content — should bypass shiki
      const md = '```typescript\n┌──┐\n│hi│\n└──┘\n```'
      const html = renderMarkdown(md)

      expect(html).toContain('code-block--box-drawing')
      expect(html).toContain('class="cg"')
      expect(html).toContain('display:grid')
      // Should NOT have gone through shiki
      expect(html).not.toContain('class="shiki')
    })

    it('shiki path does NOT include box-drawing class for regular code', async () => {
      const { useMarkdown } = await import('./useMarkdown')

      await vi.waitFor(() => {
        const { isReady } = useMarkdown()
        expect(isReady.value).toBe(true)
      })

      const { renderMarkdown } = useMarkdown()
      const md = '```typescript\nconst x = 42;\n```'
      const html = renderMarkdown(md)

      expect(html).not.toContain('code-block--box-drawing')
      expect(html).toContain('class="shiki')
    })
  })
})
