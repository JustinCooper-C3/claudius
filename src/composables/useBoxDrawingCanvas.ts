/**
 * Canvas overlay composable for rendering box-drawing characters as vector paths.
 *
 * Creates a Canvas 2D element positioned over code blocks containing box-drawing
 * characters, drawing geometric primitives instead of font glyphs. The DOM text
 * remains intact (but made transparent) for selection, copy, and Ctrl+F.
 *
 * Lifecycle: attach -> measure cells -> scan chars -> draw glyphs -> observe resize/visibility
 */

import { boxDrawingGlyphs, type GlyphRenderer } from '@/utils/boxDrawingGlyphs'

// Unicode range for box-drawing and block element characters
const BOX_DRAWING_MIN = 0x2500
const BOX_DRAWING_MAX = 0x257f
const BLOCK_ELEMENT_MIN = 0x2580
const BLOCK_ELEMENT_MAX = 0x259f

function isBoxDrawingCodePoint(cp: number): boolean {
  return (
    (cp >= BOX_DRAWING_MIN && cp <= BOX_DRAWING_MAX) ||
    (cp >= BLOCK_ELEMENT_MIN && cp <= BLOCK_ELEMENT_MAX)
  )
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface CellMetrics {
  width: number
  height: number
}

interface BoxDrawingCell {
  row: number
  col: number
  codePoint: number
  renderer: GlyphRenderer
}

interface CanvasState {
  canvas: HTMLCanvasElement
  resizeObserver: ResizeObserver
  intersectionObserver: IntersectionObserver
  isVisible: boolean
  rafId: number | null
  /** Tracks which cells have been drawn (key: "row,col", value: codePoint) */
  drawnCells: Map<string, number>
}

// ---------------------------------------------------------------------------
// Cell measurement
// ---------------------------------------------------------------------------

/**
 * Measure monospace cell dimensions from the code block's font.
 * Creates a hidden measurement span, reads its bounding rect, then removes it.
 */
function measureCellMetrics(pre: HTMLPreElement): CellMetrics {
  const code = pre.querySelector('code')
  const target = code ?? pre

  const span = document.createElement('span')
  span.textContent = 'X'
  span.style.visibility = 'hidden'
  span.style.position = 'absolute'
  span.style.whiteSpace = 'pre'

  // Inherit the code block's font
  const computed = window.getComputedStyle(target)
  span.style.fontFamily = computed.fontFamily
  span.style.fontSize = computed.fontSize
  span.style.lineHeight = computed.lineHeight
  span.style.letterSpacing = computed.letterSpacing

  target.appendChild(span)
  const rect = span.getBoundingClientRect()
  target.removeChild(span)

  return {
    width: rect.width,
    height: rect.height,
  }
}

// ---------------------------------------------------------------------------
// Content scanning
// ---------------------------------------------------------------------------

/**
 * Scan the text content of a code element for box-drawing characters.
 * Returns an array of cells with their row/col positions and glyph renderers.
 */
function scanBoxDrawingCells(codeElement: HTMLElement): BoxDrawingCell[] {
  const text = codeElement.textContent ?? ''
  const lines = text.split('\n')
  const cells: BoxDrawingCell[] = []

  for (let row = 0; row < lines.length; row++) {
    const line = lines[row]
    let col = 0
    for (const char of line) {
      const cp = char.codePointAt(0)!
      if (isBoxDrawingCodePoint(cp)) {
        const renderer = boxDrawingGlyphs.get(cp)
        if (renderer) {
          cells.push({ row, col, codePoint: cp, renderer })
        }
      }
      col++
    }
  }

  return cells
}

// ---------------------------------------------------------------------------
// DOM transparency — hide font glyphs for canvas-drawn chars
// ---------------------------------------------------------------------------

const TRANSPARENT_CLASS = 'box-drawing-transparent'

/**
 * Walk the code element's text nodes and wrap box-drawing characters in
 * transparent spans so the font glyph is hidden but the char remains
 * selectable and searchable.
 */
function makeBoxDrawingCharsTransparent(codeElement: HTMLElement): void {
  const walker = document.createTreeWalker(codeElement, NodeFilter.SHOW_TEXT)
  const textNodes: Text[] = []

  let node: Text | null
  while ((node = walker.nextNode() as Text | null)) {
    textNodes.push(node)
  }

  for (const textNode of textNodes) {
    const text = textNode.nodeValue
    if (!text) continue

    // Check if this text node contains any box-drawing chars
    let hasMatch = false
    for (const char of text) {
      const cp = char.codePointAt(0)!
      if (isBoxDrawingCodePoint(cp)) {
        hasMatch = true
        break
      }
    }
    if (!hasMatch) continue

    // Split text node into segments: regular text and box-drawing chars
    const frag = document.createDocumentFragment()
    let buffer = ''

    for (const char of text) {
      const cp = char.codePointAt(0)!
      if (isBoxDrawingCodePoint(cp)) {
        // Flush any buffered regular text
        if (buffer) {
          frag.appendChild(document.createTextNode(buffer))
          buffer = ''
        }
        // Wrap box-drawing char in a transparent span
        const span = document.createElement('span')
        span.className = TRANSPARENT_CLASS
        span.style.color = 'transparent'
        span.textContent = char
        frag.appendChild(span)
      } else {
        buffer += char
      }
    }

    // Flush remaining buffer
    if (buffer) {
      frag.appendChild(document.createTextNode(buffer))
    }

    textNode.parentNode?.replaceChild(frag, textNode)
  }
}

/**
 * Restore box-drawing chars to visible by removing transparent wrapper spans.
 */
function restoreBoxDrawingCharsVisibility(codeElement: HTMLElement): void {
  const spans = codeElement.querySelectorAll(`.${TRANSPARENT_CLASS}`)
  for (const span of spans) {
    const textNode = document.createTextNode(span.textContent ?? '')
    span.parentNode?.replaceChild(textNode, span)
  }
  // Normalize adjacent text nodes
  codeElement.normalize()
}

// ---------------------------------------------------------------------------
// Canvas setup and drawing
// ---------------------------------------------------------------------------

/**
 * Create and position a canvas element over a pre element.
 */
function createCanvasOverlay(pre: HTMLPreElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.style.position = 'absolute'
  canvas.style.top = '0'
  canvas.style.left = '0'
  canvas.style.pointerEvents = 'none'
  canvas.setAttribute('aria-hidden', 'true')

  // Ensure the pre has relative positioning for the canvas overlay
  const prePosition = window.getComputedStyle(pre).position
  if (prePosition === 'static') {
    pre.style.position = 'relative'
  }

  pre.appendChild(canvas)
  return canvas
}

/**
 * Size the canvas to match the code block, accounting for devicePixelRatio.
 */
function sizeCanvas(canvas: HTMLCanvasElement, pre: HTMLPreElement): void {
  const dpr = window.devicePixelRatio || 1
  const width = pre.clientWidth
  const height = pre.clientHeight

  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`

  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.scale(dpr, dpr)
  }
}

/**
 * Draw all box-drawing glyphs on the canvas.
 * Reads foreground color from the pre's computed style.
 */
function drawGlyphs(
  canvas: HTMLCanvasElement,
  pre: HTMLPreElement,
  cells: BoxDrawingCell[],
  metrics: CellMetrics,
): Map<string, number> {
  const ctx = canvas.getContext('2d')
  if (!ctx) return new Map()

  // Read foreground color from the code element
  const code = pre.querySelector('code')
  const target = code ?? pre
  const fgColor = window.getComputedStyle(target).color

  // Get padding offset — canvas covers the full pre, but text starts at padding
  const preStyle = window.getComputedStyle(pre)
  const paddingLeft = parseFloat(preStyle.paddingLeft) || 0
  const paddingTop = parseFloat(preStyle.paddingTop) || 0

  ctx.strokeStyle = fgColor
  ctx.fillStyle = fgColor

  const drawnCells = new Map<string, number>()

  for (const cell of cells) {
    const cellX = paddingLeft + cell.col * metrics.width
    const cellY = paddingTop + cell.row * metrics.height

    ctx.save()
    // Clip to cell boundaries to prevent bleed
    ctx.beginPath()
    ctx.rect(cellX, cellY, metrics.width, metrics.height)
    ctx.clip()

    cell.renderer(ctx, metrics.width, metrics.height, cellX, cellY)

    ctx.restore()

    drawnCells.set(`${cell.row},${cell.col}`, cell.codePoint)
  }

  return drawnCells
}

/**
 * Full redraw: clear canvas, re-measure, re-scan, re-draw.
 */
function fullRedraw(canvas: HTMLCanvasElement, pre: HTMLPreElement): Map<string, number> {
  sizeCanvas(canvas, pre)

  const code = pre.querySelector('code')
  if (!code) return new Map()

  const metrics = measureCellMetrics(pre)
  const cells = scanBoxDrawingCells(code as HTMLElement)

  return drawGlyphs(canvas, pre, cells, metrics)
}

// ---------------------------------------------------------------------------
// Glyph cache (offscreen canvas for common glyphs)
// ---------------------------------------------------------------------------

// The glyph cache stores pre-rendered glyphs at specific cell dimensions.
// This avoids re-executing path operations per character on each draw.

interface GlyphCache {
  cellWidth: number
  cellHeight: number
  canvases: Map<number, HTMLCanvasElement>
}

let glyphCache: GlyphCache | null = null

function getOrCreateCachedGlyph(
  codePoint: number,
  renderer: GlyphRenderer,
  cellWidth: number,
  cellHeight: number,
  fgColor: string,
): HTMLCanvasElement | null {
  // Invalidate cache if cell dimensions changed
  if (glyphCache && (glyphCache.cellWidth !== cellWidth || glyphCache.cellHeight !== cellHeight)) {
    glyphCache = null
  }

  if (!glyphCache) {
    glyphCache = { cellWidth, cellHeight, canvases: new Map() }
  }

  const existing = glyphCache.canvases.get(codePoint)
  if (existing) return existing

  // Pre-render the glyph to an offscreen canvas
  const dpr = window.devicePixelRatio || 1
  const offscreen = document.createElement('canvas')
  offscreen.width = Math.round(cellWidth * dpr)
  offscreen.height = Math.round(cellHeight * dpr)

  const ctx = offscreen.getContext('2d')
  if (!ctx) return null

  ctx.scale(dpr, dpr)
  ctx.strokeStyle = fgColor
  ctx.fillStyle = fgColor

  renderer(ctx, cellWidth, cellHeight, 0, 0)

  glyphCache.canvases.set(codePoint, offscreen)
  return offscreen
}

/** Invalidate the glyph cache (e.g., on theme change or zoom). */
export function invalidateGlyphCache(): void {
  glyphCache = null
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

/**
 * Composable for managing Canvas 2D overlays on code blocks containing
 * box-drawing characters.
 *
 * Automatically reacts to theme changes by observing style attribute mutations
 * on `<html>`, invalidating the glyph cache, and redrawing all visible canvases.
 *
 * Usage:
 * ```ts
 * const { attachToCodeBlock, detachFromCodeBlock, cleanup } = useBoxDrawingCanvas()
 *
 * // After DOM render, for each .code-block--box-drawing <pre>:
 * attachToCodeBlock(preElement)
 *
 * // On component unmount:
 * cleanup()
 * ```
 */
export function useBoxDrawingCanvas(): {
  attachToCodeBlock: (preElement: HTMLPreElement) => void
  detachFromCodeBlock: (preElement: HTMLPreElement) => void
  redrawAll: () => void
  cleanup: () => void
} {
  const stateMap = new WeakMap<HTMLPreElement, CanvasState>()
  const trackedElements = new Set<HTMLPreElement>()

  function attachToCodeBlock(pre: HTMLPreElement): void {
    // Skip if already attached
    if (stateMap.has(pre)) return

    const code = pre.querySelector('code') as HTMLElement | null
    if (!code) return

    // Make box-drawing chars transparent in the DOM
    makeBoxDrawingCharsTransparent(code)

    // Create canvas overlay
    const canvas = createCanvasOverlay(pre)

    // Initial draw
    const drawnCells = fullRedraw(canvas, pre)

    // Pending RAF for batched redraws
    let rafId: number | null = null

    function scheduleRedraw(): void {
      if (rafId !== null) return
      const state = stateMap.get(pre)
      if (state && !state.isVisible) return

      rafId = requestAnimationFrame(() => {
        rafId = null
        const currentState = stateMap.get(pre)
        if (!currentState) return

        currentState.drawnCells = fullRedraw(canvas, pre)
      })
    }

    // ResizeObserver — redraw on dimension changes (also catches zoom)
    const resizeObserver = new ResizeObserver(() => {
      scheduleRedraw()
    })
    resizeObserver.observe(pre)

    // IntersectionObserver — skip rendering when off-screen
    const isVisible = true
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const state = stateMap.get(pre)
          if (state) {
            state.isVisible = entry.isIntersecting
            if (entry.isIntersecting) {
              scheduleRedraw()
            }
          }
        }
      },
      { threshold: 0 },
    )
    intersectionObserver.observe(pre)

    const state: CanvasState = {
      canvas,
      resizeObserver,
      intersectionObserver,
      isVisible,
      rafId,
      drawnCells,
    }

    stateMap.set(pre, state)
    trackedElements.add(pre)
  }

  function detachFromCodeBlock(pre: HTMLPreElement): void {
    const state = stateMap.get(pre)
    if (!state) return

    // Cancel pending RAF
    if (state.rafId !== null) {
      cancelAnimationFrame(state.rafId)
    }

    // Disconnect observers
    state.resizeObserver.disconnect()
    state.intersectionObserver.disconnect()

    // Remove canvas
    if (state.canvas.parentNode) {
      state.canvas.parentNode.removeChild(state.canvas)
    }

    // Restore char visibility
    const code = pre.querySelector('code') as HTMLElement | null
    if (code) {
      restoreBoxDrawingCharsVisibility(code)
    }

    stateMap.delete(pre)
    trackedElements.delete(pre)
  }

  /**
   * Invalidate the glyph cache and redraw all tracked canvases.
   * Called automatically on theme changes; can also be called manually.
   */
  function redrawAll(): void {
    invalidateGlyphCache()
    for (const pre of trackedElements) {
      const state = stateMap.get(pre)
      if (!state) continue
      state.drawnCells = fullRedraw(state.canvas, pre)
    }
  }

  // ---------------------------------------------------------------------------
  // Theme change detection via MutationObserver on <html> style attribute.
  // applyTheme() sets CSS custom properties on document.documentElement.style,
  // so observing attribute changes on that element catches all theme switches.
  // ---------------------------------------------------------------------------

  let themeObserver: MutationObserver | null = null
  let themeRedrawRafId: number | null = null

  if (typeof document !== 'undefined') {
    themeObserver = new MutationObserver(() => {
      // Debounce via rAF — applyTheme sets ~55 properties in a single synchronous
      // batch, but the MutationObserver may fire once or multiple times.
      if (themeRedrawRafId !== null) return
      themeRedrawRafId = requestAnimationFrame(() => {
        themeRedrawRafId = null
        redrawAll()
      })
    })

    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style'],
    })
  }

  function cleanup(): void {
    // Disconnect theme observer
    if (themeObserver) {
      themeObserver.disconnect()
      themeObserver = null
    }
    if (themeRedrawRafId !== null) {
      cancelAnimationFrame(themeRedrawRafId)
      themeRedrawRafId = null
    }

    for (const pre of trackedElements) {
      detachFromCodeBlock(pre)
    }
    trackedElements.clear()
  }

  return {
    attachToCodeBlock,
    detachFromCodeBlock,
    redrawAll,
    cleanup,
  }
}
