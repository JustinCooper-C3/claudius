import { describe, expect, it, vi } from 'vitest'
import { boxDrawingGlyphs } from './boxDrawingGlyphs'

/** Create a mock CanvasRenderingContext2D with spied methods */
function createMockCtx() {
  return {
    lineWidth: 0,
    lineCap: 'butt' as CanvasLineCap,
    globalAlpha: 1,
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    arcTo: vi.fn(),
    setLineDash: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
  } as unknown as CanvasRenderingContext2D
}

describe('boxDrawingGlyphs', () => {
  it('has entry for U+2500 (─ light horizontal)', () => {
    expect(boxDrawingGlyphs.has(0x2500)).toBe(true)
  })

  it('has entry for U+2502 (│ light vertical)', () => {
    expect(boxDrawingGlyphs.has(0x2502)).toBe(true)
  })

  it('has entry for U+250C (┌ light down and right)', () => {
    expect(boxDrawingGlyphs.has(0x250c)).toBe(true)
  })

  it('has entry for U+2518 (┘ light up and left)', () => {
    expect(boxDrawingGlyphs.has(0x2518)).toBe(true)
  })

  it('has entry for U+253C (┼ light vertical and horizontal)', () => {
    expect(boxDrawingGlyphs.has(0x253c)).toBe(true)
  })

  it('has entry for U+2588 (█ full block)', () => {
    expect(boxDrawingGlyphs.has(0x2588)).toBe(true)
  })

  it('every entry is a callable function', () => {
    for (const [codepoint, renderer] of boxDrawingGlyphs) {
      expect(typeof renderer, `codepoint 0x${codepoint.toString(16)}`).toBe('function')
    }
  })

  it('calling a line glyph invokes moveTo and lineTo on the context', () => {
    const ctx = createMockCtx()
    const renderer = boxDrawingGlyphs.get(0x2500)!
    renderer(ctx, 10, 20, 0, 0)

    expect(ctx.beginPath).toHaveBeenCalled()
    expect(ctx.moveTo).toHaveBeenCalled()
    expect(ctx.lineTo).toHaveBeenCalled()
    expect(ctx.stroke).toHaveBeenCalled()
  })

  it('calling a block glyph invokes fillRect on the context', () => {
    const ctx = createMockCtx()
    const renderer = boxDrawingGlyphs.get(0x2588)!
    renderer(ctx, 10, 20, 0, 0)

    expect(ctx.fillRect).toHaveBeenCalled()
  })

  it('has at least 40 entries (coverage threshold)', () => {
    expect(boxDrawingGlyphs.size).toBeGreaterThanOrEqual(40)
  })

  it('does not have entry for non-box-drawing codepoint 0x0041 (A)', () => {
    expect(boxDrawingGlyphs.has(0x0041)).toBe(false)
  })
})
