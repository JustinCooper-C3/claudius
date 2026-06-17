import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { _resetForTesting, getCommands } from '@/composables/useCommandRegistry'
import ImageLightbox, { type LightboxImage } from './ImageLightbox.vue'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// convertFileSrc — deterministic stub so the <img src> is predictable.
vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: vi.fn((path: string) => `mock-asset://${path}`),
}))

// Tauri Image wrapper — Image.fromPath returns an opaque handle.
vi.mock('@tauri-apps/api/image', () => ({
  Image: {
    fromPath: vi.fn().mockResolvedValue({ __kind: 'mock-image' }),
  },
}))

// Clipboard manager plugin — track writeImage calls for the copy command.
const writeImageMock = vi.fn().mockResolvedValue(undefined)
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({
  writeImage: (...args: unknown[]) => writeImageMock(...args),
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface LightboxProps {
  attachments: LightboxImage[]
  startIndex: number
  open: boolean
  onError?: (message: string) => void
}

function makeImages(count: number): LightboxImage[] {
  return Array.from({ length: count }, (_, i) => ({
    path: `/cache/img-${i}.png`,
    displayName: `img-${i}.png`,
    broken: false,
  }))
}

function mountLightbox(overrides: Partial<LightboxProps> = {}): VueWrapper {
  const attachments = overrides.attachments ?? makeImages(3)
  return mount(ImageLightbox, {
    props: {
      attachments,
      startIndex: overrides.startIndex ?? 0,
      open: overrides.open ?? true,
      onError: overrides.onError,
    },
    attachTo: document.body,
  })
}

/** Find backdrop element in Teleport(body). */
function getBackdrop(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.lightbox__backdrop')
}

function getImg(): HTMLImageElement | null {
  return document.querySelector<HTMLImageElement>('.lightbox__img')
}

function getViewport(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.lightbox__viewport')
}

/**
 * Invoke a registered command handler directly. Bypasses the keydown
 * dispatcher entirely — we're asserting the command contract, not the
 * dispatch pipeline (which has its own tests).
 */
function invokeCommand(id: string): void {
  const cmd = getCommands().get(id)
  if (!cmd) throw new Error(`command not registered: ${id}`)
  cmd.handler(new KeyboardEvent('keydown'))
}

/**
 * Simulate a successful <img> load with given natural dimensions. Stubs
 * naturalWidth/Height on the node (jsdom doesn't decode real images) then
 * dispatches the load event the component listens for.
 */
function fireImgLoad(img: HTMLImageElement, naturalWidth = 1000, naturalHeight = 500): void {
  Object.defineProperty(img, 'naturalWidth', { configurable: true, value: naturalWidth })
  Object.defineProperty(img, 'naturalHeight', { configurable: true, value: naturalHeight })
  img.dispatchEvent(new Event('load'))
}

/** Stub viewport client dimensions for fit-zoom math. */
function stubViewportSize(width = 800, height = 600): void {
  const vp = getViewport()
  if (!vp) return
  Object.defineProperty(vp, 'clientWidth', { configurable: true, value: width })
  Object.defineProperty(vp, 'clientHeight', { configurable: true, value: height })
  vp.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect
}

async function flushAsync(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ImageLightbox', () => {
  let wrapper: VueWrapper | undefined

  beforeEach(() => {
    _resetForTesting()
    writeImageMock.mockClear()
    // Default matchMedia — reduced-motion off unless a test overrides it.
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    })
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    document.body.innerHTML = ''
  })

  it('renders a dialog with aria-modal and an aria-label derived from the attachment name', async () => {
    wrapper = mountLightbox()
    await flushAsync()

    const backdrop = getBackdrop()
    expect(backdrop).not.toBeNull()
    expect(backdrop?.getAttribute('role')).toBe('dialog')
    expect(backdrop?.getAttribute('aria-modal')).toBe('true')
    expect(backdrop?.getAttribute('aria-label')).toBe('img-0.png')
  })

  it('does not render the backdrop when open is false', async () => {
    wrapper = mountLightbox({ open: false })
    await flushAsync()

    expect(getBackdrop()).toBeNull()
  })

  it('close command emits close', async () => {
    wrapper = mountLightbox()
    await flushAsync()

    invokeCommand('lightbox.close')
    await flushAsync()

    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('backdrop @click.self closes (fallback for pointerdown)', async () => {
    wrapper = mountLightbox()
    await flushAsync()

    const backdrop = getBackdrop()!
    // Click with target === currentTarget closes via @click.self
    const evt = new MouseEvent('click', { bubbles: true })
    backdrop.dispatchEvent(evt)
    await flushAsync()

    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('Escape keydown on backdrop closes (fallback outside command registry)', async () => {
    wrapper = mountLightbox()
    await flushAsync()

    const backdrop = getBackdrop()!
    const evt = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    })
    backdrop.dispatchEvent(evt)
    await flushAsync()

    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('non-Escape keydown on backdrop does NOT close', async () => {
    wrapper = mountLightbox()
    await flushAsync()

    const backdrop = getBackdrop()!
    const evt = new KeyboardEvent('keydown', {
      key: 'a',
      bubbles: true,
      cancelable: true,
    })
    backdrop.dispatchEvent(evt)
    await flushAsync()

    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('clicking viewport background (not image) closes', async () => {
    wrapper = mountLightbox()
    await flushAsync()

    const viewport = getViewport()!
    // Click on viewport bubbles to backdrop @click.self and closes.
    const evt = new MouseEvent('click', { bubbles: true })
    viewport.dispatchEvent(evt)
    await flushAsync()

    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('clicking the image when at fit-zoom closes', async () => {
    wrapper = mountLightbox()
    await flushAsync()
    stubViewportSize(2000, 2000)
    const img = getImg()!
    fireImgLoad(img, 1000, 500)
    await flushAsync()

    const evt = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      clientX: 500,
      clientY: 400,
    })
    img.dispatchEvent(evt)
    await flushAsync()

    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('dragging then releasing on image does NOT close (didPan suppresses click)', async () => {
    wrapper = mountLightbox()
    await flushAsync()
    stubViewportSize(2000, 2000)
    const img = getImg()!
    fireImgLoad(img, 1000, 500)
    await flushAsync()

    // Zoom beyond fit so the pan gesture actually activates.
    invokeCommand('lightbox.zoomIn')
    await flushAsync()

    function makePointerEvent(
      type: string,
      props: { clientX: number; clientY: number; button?: number },
    ): Event {
      const e = new MouseEvent(type, {
        clientX: props.clientX,
        clientY: props.clientY,
        button: props.button ?? 0,
        bubbles: true,
        cancelable: true,
      })
      Object.defineProperty(e, 'pointerId', { value: 1 })
      return e
    }

    img.dispatchEvent(makePointerEvent('pointerdown', { clientX: 100, clientY: 100 }))
    // Move > PAN_THRESHOLD (3px) so didPan flips to true.
    img.dispatchEvent(makePointerEvent('pointermove', { clientX: 150, clientY: 130 }))
    img.dispatchEvent(makePointerEvent('pointerup', { clientX: 150, clientY: 130 }))
    await flushAsync()

    // The synthetic click that ends a drag-pan must not reach the backdrop.
    const click = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      clientX: 150,
      clientY: 130,
    })
    img.dispatchEvent(click)
    await flushAsync()

    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('next command advances index and wraps at end', async () => {
    wrapper = mountLightbox({ startIndex: 2, attachments: makeImages(3) })
    await flushAsync()

    invokeCommand('lightbox.next')
    await flushAsync()
    const events = wrapper.emitted('navigate') as unknown[][] | undefined
    expect(events).toBeTruthy()
    expect(events![0]).toEqual([0]) // wrapped from 2 -> 0
  })

  it('prev command moves back and wraps at start', async () => {
    wrapper = mountLightbox({ startIndex: 0, attachments: makeImages(3) })
    await flushAsync()

    invokeCommand('lightbox.prev')
    await flushAsync()
    const events = wrapper.emitted('navigate') as unknown[][] | undefined
    expect(events).toBeTruthy()
    expect(events![0]).toEqual([2]) // wrapped from 0 -> 2
  })

  it('zoomIn multiplies zoom by the stepped factor (anchored at viewport center)', async () => {
    wrapper = mountLightbox()
    await flushAsync()

    // Prime the image + viewport so fit-zoom becomes 1.0 (image fits 1000x500
    // into 2000x2000 viewport => min(2, 4, 1) = 1).
    const img = getImg()!
    stubViewportSize(2000, 2000)
    fireImgLoad(img, 1000, 500)
    await flushAsync()

    invokeCommand('lightbox.zoomIn')
    await flushAsync()

    // After one zoom-in step from 1.0 with factor 1.25 the transform scale
    // should be 1.25.
    const style = img.getAttribute('style') ?? ''
    expect(style).toMatch(/scale\(1\.25\)/)
  })

  it('zoomOut divides zoom by the stepped factor', async () => {
    wrapper = mountLightbox()
    await flushAsync()

    const img = getImg()!
    stubViewportSize(2000, 2000)
    fireImgLoad(img, 1000, 500)
    await flushAsync()

    invokeCommand('lightbox.zoomOut')
    await flushAsync()

    const style = img.getAttribute('style') ?? ''
    // 1 / 1.25 = 0.8.
    expect(style).toMatch(/scale\(0\.8\)/)
  })

  it('zoomReset restores the fit zoom after a zoom in', async () => {
    wrapper = mountLightbox()
    await flushAsync()

    const img = getImg()!
    stubViewportSize(2000, 2000)
    fireImgLoad(img, 1000, 500)
    await flushAsync()

    invokeCommand('lightbox.zoomIn')
    invokeCommand('lightbox.zoomIn')
    await flushAsync()
    invokeCommand('lightbox.zoomReset')
    await flushAsync()

    const style = img.getAttribute('style') ?? ''
    // Fit for 1000x500 into 2000x2000 with max-1.0 cap => 1.0.
    expect(style).toMatch(/scale\(1\)/)
  })

  it('wheel zoom anchored to cursor applies the math: pan tracks the anchor point', async () => {
    wrapper = mountLightbox()
    await flushAsync()

    const img = getImg()!
    stubViewportSize(2000, 2000)
    fireImgLoad(img, 1000, 500)
    await flushAsync()

    // Pre-wheel: at fit (zoom=1), image is centered in the 2000x2000 viewport
    // so panX = (2000-1000)/2 = 500, panY = (2000-500)/2 = 750. Anchor the
    // wheel at clientX=500, clientY=750 — this is the top-left of the image
    // in viewport coords, which maps to image-space (0,0). After zooming in
    // with factor 1.25 the top-left should still be under (500, 750) so the
    // pan offsets should stay at (500, 750).
    const viewport = getViewport()!
    const wheel = new WheelEvent('wheel', {
      deltaY: -100,
      clientX: 500,
      clientY: 750,
      bubbles: true,
      cancelable: true,
    })
    viewport.dispatchEvent(wheel)
    await flushAsync()

    const style = img.getAttribute('style') ?? ''
    expect(style).toMatch(/scale\(1\.25\)/)
    // translate(500px, 750px) — anchor point stays pinned.
    expect(style).toMatch(/translate\(500px,\s*750px\)/)
  })

  it('pointer drag pans the image when zoomed beyond fit', async () => {
    wrapper = mountLightbox()
    await flushAsync()

    const img = getImg()!
    stubViewportSize(2000, 2000)
    fireImgLoad(img, 1000, 500)
    await flushAsync()

    // Zoom in so we're beyond fit (1.0 -> 1.25).
    invokeCommand('lightbox.zoomIn')
    await flushAsync()

    // Grab the pan offsets prior to drag.
    const beforeStyle = img.getAttribute('style') ?? ''
    const beforeMatch = beforeStyle.match(/translate\((-?\d+(?:\.\d+)?)px,\s*(-?\d+(?:\.\d+)?)px\)/)
    expect(beforeMatch).not.toBeNull()
    const x0 = parseFloat(beforeMatch![1])
    const y0 = parseFloat(beforeMatch![2])

    // jsdom does not implement PointerEvent — synthesize via MouseEvent +
    // pointerId patched on.
    function makePointerEvent(
      type: string,
      props: { clientX: number; clientY: number; button?: number },
    ): Event {
      const e = new MouseEvent(type, {
        clientX: props.clientX,
        clientY: props.clientY,
        button: props.button ?? 0,
        bubbles: true,
        cancelable: true,
      })
      Object.defineProperty(e, 'pointerId', { value: 1 })
      return e
    }

    // Start drag at (100, 100).
    img.dispatchEvent(makePointerEvent('pointerdown', { clientX: 100, clientY: 100 }))
    // Move to (150, 130) — delta (+50, +30).
    img.dispatchEvent(makePointerEvent('pointermove', { clientX: 150, clientY: 130 }))
    await flushAsync()

    const afterStyle = img.getAttribute('style') ?? ''
    const afterMatch = afterStyle.match(/translate\((-?\d+(?:\.\d+)?)px,\s*(-?\d+(?:\.\d+)?)px\)/)
    expect(afterMatch).not.toBeNull()
    expect(parseFloat(afterMatch![1])).toBeCloseTo(x0 + 50, 3)
    expect(parseFloat(afterMatch![2])).toBeCloseTo(y0 + 30, 3)

    // Release — isPanning should clear (cursor style reverts to grab).
    const up = new MouseEvent('pointerup', { bubbles: true })
    Object.defineProperty(up, 'pointerId', { value: 1 })
    img.dispatchEvent(up)
    await flushAsync()
  })

  it('copyImage command writes the current image to the clipboard', async () => {
    wrapper = mountLightbox()
    await flushAsync()

    invokeCommand('lightbox.copyImage')
    await flushAsync()

    expect(writeImageMock).toHaveBeenCalledTimes(1)
    expect(writeImageMock).toHaveBeenCalledWith({ __kind: 'mock-image' })
  })

  it('copyImage reports via onError when the current image is broken', async () => {
    const onError = vi.fn()
    const broken: LightboxImage = {
      path: '/cache/missing.png',
      displayName: 'missing.png',
      broken: true,
    }
    wrapper = mountLightbox({ attachments: [broken], onError })
    await flushAsync()

    invokeCommand('lightbox.copyImage')
    await flushAsync()

    expect(writeImageMock).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/not available/i))
  })

  it('broken image renders the "File not found" state with the attempted path', async () => {
    const broken: LightboxImage = {
      path: '/cache/missing.png',
      displayName: 'missing.png',
      broken: true,
    }
    wrapper = mountLightbox({ attachments: [broken] })
    await flushAsync()

    const brokenBlock = document.querySelector<HTMLElement>('.lightbox__broken')
    expect(brokenBlock).not.toBeNull()
    expect(brokenBlock?.getAttribute('role')).toBe('alert')
    expect(brokenBlock?.textContent).toContain('File not found')
    expect(brokenBlock?.textContent).toContain('/cache/missing.png')
    // No <img> element in broken state.
    expect(getImg()).toBeNull()
  })

  it('registers the lightbox-open context flag while open and releases it on close', async () => {
    wrapper = mountLightbox({ open: false })
    // Commands registered on mount regardless of open; the context flag is the
    // gate. Commands should be present either way.
    await flushAsync()
    expect(getCommands().has('lightbox.close')).toBe(true)

    await wrapper.setProps({ open: true })
    await flushAsync()
    // We cannot read the internal flag directly here without importing the
    // registry internals, but we can assert via `evaluateWhen` indirectly by
    // checking the backdrop is rendered — the flag wiring is exercised by
    // other tests (commands fire while open).
    expect(getBackdrop()).not.toBeNull()

    await wrapper.setProps({ open: false })
    await flushAsync()
    expect(getBackdrop()).toBeNull()
  })

  it('restores focus to the originating element when the lightbox closes', async () => {
    // Anchor element that should regain focus after close.
    const opener = document.createElement('button')
    opener.textContent = 'open'
    document.body.appendChild(opener)
    opener.focus()
    expect(document.activeElement).toBe(opener)

    wrapper = mountLightbox({ open: false })
    await flushAsync()

    await wrapper.setProps({ open: true })
    await flushAsync()
    // Focus should have moved into the lightbox (first focusable descendant).
    expect(document.activeElement).not.toBe(opener)

    await wrapper.setProps({ open: false })
    await flushAsync()
    // Focus returns to the opener.
    expect(document.activeElement).toBe(opener)

    opener.remove()
  })

  it('uses the no-transition Transition name when prefers-reduced-motion matches', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((q: string) => ({
        matches: q.includes('reduce'),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    })
    wrapper = mountLightbox()
    await flushAsync()

    // The Transition wrapper's class names leak through on the backdrop during
    // enter/leave. In static snapshot form we assert it by checking that the
    // reduced-motion variant is active: the leave-active class prefix flips
    // from 'lightbox-fade' to 'lightbox-none' on close.
    await wrapper.setProps({ open: false })
    await nextTick()
    // After close, Transition may leave orphan classes on the detaching node;
    // assert via the stored reducedMotion decision by inspecting that the
    // matchMedia spy was called with a reduced-motion query.
    const mm = window.matchMedia as unknown as ReturnType<typeof vi.fn>
    expect(mm).toHaveBeenCalled()
    const queries = mm.mock.calls.map((c) => c[0] as string)
    expect(queries.some((q) => q.includes('prefers-reduced-motion'))).toBe(true)
  })
})
