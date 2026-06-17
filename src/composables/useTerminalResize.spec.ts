import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref } from 'vue'

import { RESIZE_DEBOUNCE_MS, useTerminalResize } from './useTerminalResize'
import { stubResizeObserver } from '@/test/factories'

import type { ResizeObserverStub } from '@/test/factories'

// Mock Tauri event API (used by the logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

describe('useTerminalResize', () => {
  let stub: ResizeObserverStub

  beforeEach(() => {
    vi.useFakeTimers()
    stub = stubResizeObserver()
  })

  afterEach(() => {
    stub.restore()
    vi.useRealTimers()
  })

  function setup(opts: { cols?: number; rows?: number; debounceMs?: number } = {}) {
    const containerRef = ref<HTMLElement | null>(document.createElement('div'))
    const measure = vi.fn(() => ({ cols: opts.cols ?? 100, rows: opts.rows ?? 40 }))
    const onResize = vi.fn()
    const pipeline = useTerminalResize(containerRef, {
      measure,
      onResize,
      debounceMs: opts.debounceMs,
      leafId: 'leaf-test',
    })
    return { containerRef, measure, onResize, pipeline }
  }

  it('observes the container element with one ResizeObserver', () => {
    const { containerRef } = setup()

    expect(stub.observers).toHaveLength(1)
    expect(stub.observers[0].observed).toContain(containerRef.value)
  })

  it('dispatches once after the 75 ms debounce window (R-001.7)', () => {
    const { onResize } = setup()

    stub.fire({ width: 800, height: 600 })
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS - 1)
    expect(onResize).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(onResize).toHaveBeenCalledTimes(1)
    expect(onResize).toHaveBeenCalledWith(100, 40)
  })

  it('coalesces rapid observations into a single dispatch per window', () => {
    const { onResize, measure } = setup()

    // A continuous splitter drag: each observation resets the timer.
    stub.fire({ width: 700, height: 600 })
    vi.advanceTimersByTime(50)
    stub.fire({ width: 750, height: 600 })
    vi.advanceTimersByTime(50)
    stub.fire({ width: 800, height: 600 })

    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS - 1)
    expect(onResize).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)

    expect(measure).toHaveBeenCalledTimes(1)
    expect(onResize).toHaveBeenCalledTimes(1)
  })

  it('skips measurement and dispatch while the container has zero size', () => {
    const { onResize, measure } = setup()

    stub.fire({ width: 0, height: 600 })
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS)
    stub.fire({ width: 800, height: 0 })
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS)

    expect(measure).not.toHaveBeenCalled()
    expect(onResize).not.toHaveBeenCalled()
  })

  it('refits once when the grid becomes visible again (size change from zero)', () => {
    const { onResize } = setup()

    stub.fire({ width: 0, height: 0 }) // v-show hidden
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS)
    expect(onResize).not.toHaveBeenCalled()

    stub.fire({ width: 800, height: 600 }) // shown again
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS)
    expect(onResize).toHaveBeenCalledTimes(1)
  })

  it('dispatches only when the measured cell grid changed since the last dispatch', () => {
    const containerRef = ref<HTMLElement | null>(document.createElement('div'))
    const onResize = vi.fn()
    let cols = 100
    useTerminalResize(containerRef, {
      measure: () => ({ cols, rows: 40 }),
      onResize,
    })

    stub.fire({ width: 800, height: 600 })
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS)
    expect(onResize).toHaveBeenCalledTimes(1)

    // Same grid measured again: no dispatch.
    stub.fire({ width: 801, height: 600 })
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS)
    expect(onResize).toHaveBeenCalledTimes(1)

    // Changed grid: dispatches again.
    cols = 120
    stub.fire({ width: 900, height: 600 })
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS)
    expect(onResize).toHaveBeenCalledTimes(2)
    expect(onResize).toHaveBeenLastCalledWith(120, 40)
  })

  it('clamps degenerate measurements to >= 2 cells and floors fractions', () => {
    const { onResize } = setup({ cols: 0.5, rows: 5.9 })

    stub.fire({ width: 10, height: 600 })
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS)

    expect(onResize).toHaveBeenCalledWith(2, 5)
  })

  it('does not dispatch when measure returns null (no terminal yet)', () => {
    const containerRef = ref<HTMLElement | null>(document.createElement('div'))
    const onResize = vi.fn()
    useTerminalResize(containerRef, { measure: () => null, onResize })

    stub.fire({ width: 800, height: 600 })
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS)

    expect(onResize).not.toHaveBeenCalled()
  })

  it('disconnect cancels the pending dispatch and stops the observer', () => {
    const { onResize, pipeline } = setup()

    stub.fire({ width: 800, height: 600 })
    pipeline.disconnect()
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS)

    expect(onResize).not.toHaveBeenCalled()
    expect(stub.observers[0].disconnected).toBe(true)
  })

  it('refit bypasses the debounce and runs the pipeline immediately', () => {
    const { onResize, pipeline } = setup()

    stub.fire({ width: 800, height: 600 })
    pipeline.refit()
    expect(onResize).toHaveBeenCalledTimes(1)

    // The pending debounced timer was consumed by the immediate run.
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS)
    expect(onResize).toHaveBeenCalledTimes(1)
  })

  it('honors a custom debounce window', () => {
    const { onResize } = setup({ debounceMs: 200 })

    stub.fire({ width: 800, height: 600 })
    vi.advanceTimersByTime(RESIZE_DEBOUNCE_MS)
    expect(onResize).not.toHaveBeenCalled()

    vi.advanceTimersByTime(125)
    expect(onResize).toHaveBeenCalledTimes(1)
  })
})
