import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useBoxDrawingCanvas, invalidateGlyphCache } from './useBoxDrawingCanvas'

// Mock Tauri event API (used by logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Mock boxDrawingGlyphs — provide a renderer for a known code point
// Plain function (not vi.fn) because vi.mock factory is hoisted above variables
vi.mock('@/utils/boxDrawingGlyphs', () => ({
  boxDrawingGlyphs: new Map([[0x2500, () => {}]]), // ─ (horizontal line)
}))

// ---------------------------------------------------------------------------
// DOM / Canvas mocking helpers
// ---------------------------------------------------------------------------

let resizeObserverCallback: ResizeObserverCallback
let intersectionObserverCallback: IntersectionObserverCallback
const mockResizeDisconnect = vi.fn()
const mockResizeObserve = vi.fn()
const mockIntersectionDisconnect = vi.fn()
const mockIntersectionObserve = vi.fn()

class MockResizeObserver {
  constructor(cb: ResizeObserverCallback) {
    resizeObserverCallback = cb
  }
  observe = mockResizeObserve
  unobserve = vi.fn()
  disconnect = mockResizeDisconnect
}

class MockIntersectionObserver {
  constructor(cb: IntersectionObserverCallback) {
    intersectionObserverCallback = cb
  }
  observe = mockIntersectionObserve
  unobserve = vi.fn()
  disconnect = mockIntersectionDisconnect
}

const mockCtx = {
  scale: vi.fn(),
  save: vi.fn(),
  restore: vi.fn(),
  beginPath: vi.fn(),
  rect: vi.fn(),
  clip: vi.fn(),
  strokeStyle: '',
  fillStyle: '',
}

function createMockPre(textContent: string = '\u2500'): HTMLPreElement {
  const pre = document.createElement('pre')
  const code = document.createElement('code')
  code.textContent = textContent
  pre.appendChild(code)

  // Stub clientWidth/clientHeight
  Object.defineProperty(pre, 'clientWidth', { value: 400, configurable: true })
  Object.defineProperty(pre, 'clientHeight', { value: 200, configurable: true })

  return pre
}

// ---------------------------------------------------------------------------
// Setup / Teardown
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', MockResizeObserver)
  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
  vi.stubGlobal('devicePixelRatio', 2)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0)
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())

  // Mock getComputedStyle to return reasonable defaults
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({
    position: 'static',
    fontFamily: 'monospace',
    fontSize: '14px',
    lineHeight: '20px',
    letterSpacing: 'normal',
    color: 'rgb(255, 255, 255)',
    paddingLeft: '16px',
    paddingTop: '16px',
  } as unknown as CSSStyleDeclaration)

  // Mock canvas getContext
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    mockCtx as unknown as CanvasRenderingContext2D,
  )

  // Reset mocks
  mockResizeDisconnect.mockClear()
  mockResizeObserve.mockClear()
  mockIntersectionDisconnect.mockClear()
  mockIntersectionObserve.mockClear()
  mockCtx.scale.mockClear()

  invalidateGlyphCache()
})

afterEach(() => {
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useBoxDrawingCanvas', () => {
  it('attachToCodeBlock creates a canvas element inside the pre', () => {
    const pre = createMockPre()
    const { attachToCodeBlock, cleanup } = useBoxDrawingCanvas()

    attachToCodeBlock(pre)

    const canvas = pre.querySelector('canvas')
    expect(canvas).not.toBeNull()
    expect(canvas).toBeInstanceOf(HTMLCanvasElement)

    cleanup()
  })

  it('canvas has pointer-events: none', () => {
    const pre = createMockPre()
    const { attachToCodeBlock, cleanup } = useBoxDrawingCanvas()

    attachToCodeBlock(pre)

    const canvas = pre.querySelector('canvas') as HTMLCanvasElement
    expect(canvas.style.pointerEvents).toBe('none')

    cleanup()
  })

  it('canvas has aria-hidden="true"', () => {
    const pre = createMockPre()
    const { attachToCodeBlock, cleanup } = useBoxDrawingCanvas()

    attachToCodeBlock(pre)

    const canvas = pre.querySelector('canvas') as HTMLCanvasElement
    expect(canvas.getAttribute('aria-hidden')).toBe('true')

    cleanup()
  })

  it('detachFromCodeBlock removes the canvas from the DOM', () => {
    const pre = createMockPre()
    const { attachToCodeBlock, detachFromCodeBlock } = useBoxDrawingCanvas()

    attachToCodeBlock(pre)
    expect(pre.querySelector('canvas')).not.toBeNull()

    detachFromCodeBlock(pre)
    expect(pre.querySelector('canvas')).toBeNull()
  })

  it('cleanup disconnects all tracked blocks', () => {
    const pre1 = createMockPre()
    const pre2 = createMockPre()
    const { attachToCodeBlock, cleanup } = useBoxDrawingCanvas()

    attachToCodeBlock(pre1)
    attachToCodeBlock(pre2)

    expect(pre1.querySelector('canvas')).not.toBeNull()
    expect(pre2.querySelector('canvas')).not.toBeNull()

    cleanup()

    // Canvases removed
    expect(pre1.querySelector('canvas')).toBeNull()
    expect(pre2.querySelector('canvas')).toBeNull()

    // Observers disconnected (2 per pre: resize + intersection)
    expect(mockResizeDisconnect).toHaveBeenCalledTimes(2)
    expect(mockIntersectionDisconnect).toHaveBeenCalledTimes(2)
  })

  it('canvas dimensions account for devicePixelRatio', () => {
    const pre = createMockPre()
    const { attachToCodeBlock, cleanup } = useBoxDrawingCanvas()

    attachToCodeBlock(pre)

    const canvas = pre.querySelector('canvas') as HTMLCanvasElement
    const dpr = window.devicePixelRatio // 2

    // Internal resolution should be scaled by dpr
    expect(canvas.width).toBe(Math.round(400 * dpr))
    expect(canvas.height).toBe(Math.round(200 * dpr))

    // CSS dimensions should match logical size
    expect(canvas.style.width).toBe('400px')
    expect(canvas.style.height).toBe('200px')

    // Context should have been scaled
    expect(mockCtx.scale).toHaveBeenCalledWith(dpr, dpr)

    cleanup()
  })

  it('does not create duplicate canvas when attaching the same pre twice', () => {
    const pre = createMockPre()
    const { attachToCodeBlock, cleanup } = useBoxDrawingCanvas()

    attachToCodeBlock(pre)
    attachToCodeBlock(pre)

    const canvases = pre.querySelectorAll('canvas')
    expect(canvases.length).toBe(1)

    cleanup()
  })

  it('detachFromCodeBlock is a no-op for an untracked pre', () => {
    const pre = createMockPre()
    const { detachFromCodeBlock } = useBoxDrawingCanvas()

    // Should not throw
    expect(() => detachFromCodeBlock(pre)).not.toThrow()
  })

  it('sets pre to position: relative when computed position is static', () => {
    const pre = createMockPre()
    const { attachToCodeBlock, cleanup } = useBoxDrawingCanvas()

    attachToCodeBlock(pre)

    expect(pre.style.position).toBe('relative')

    cleanup()
  })
})
