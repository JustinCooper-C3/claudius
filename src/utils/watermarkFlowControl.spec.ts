import { describe, it, expect, vi } from 'vitest'

import {
  FLOW_HIGH_WATERMARK,
  FLOW_LOW_WATERMARK,
  createWatermarkController,
} from './watermarkFlowControl'

// Mock Tauri event API (used by the logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

/** One backend Channel message at its contract maximum (64 KB). */
const MESSAGE_BYTES = 64 * 1024

function makeController(opts: { high?: number; low?: number } = {}) {
  const onPause = vi.fn().mockResolvedValue(undefined)
  const onResume = vi.fn().mockResolvedValue(undefined)
  const flow = createWatermarkController({ ...opts, onPause, onResume })
  return { flow, onPause, onResume }
}

describe('createWatermarkController', () => {
  it('exports the pinned watermark constants', () => {
    expect(FLOW_HIGH_WATERMARK).toBe(500 * 1024)
    expect(FLOW_LOW_WATERMARK).toBe(64 * 1024)
  })

  it('does not pause while pending stays at or below the high watermark', () => {
    const { flow, onPause } = makeController({ high: 1000, low: 100 })
    flow.enqueue(600)
    flow.enqueue(400) // exactly 1000: crossing is strict (> high)
    expect(onPause).not.toHaveBeenCalled()
    expect(flow.paused).toBe(false)
  })

  it('fires onPause exactly once crossing the high watermark upward', () => {
    const { flow, onPause } = makeController({ high: 1000, low: 100 })
    flow.enqueue(1001)
    expect(onPause).toHaveBeenCalledTimes(1)
    expect(flow.paused).toBe(true)
  })

  it('does not repeat onPause while already paused', () => {
    const { flow, onPause } = makeController({ high: 1000, low: 100 })
    flow.enqueue(1001)
    flow.enqueue(5000)
    flow.enqueue(5000)
    expect(onPause).toHaveBeenCalledTimes(1)
  })

  it('fires onResume exactly once crossing the low watermark downward while paused', () => {
    const { flow, onPause, onResume } = makeController({ high: 1000, low: 100 })
    flow.enqueue(1200)
    expect(onPause).toHaveBeenCalledTimes(1)

    flow.drain(1100) // pending 100: crossing is strict (< low)
    expect(onResume).not.toHaveBeenCalled()
    expect(flow.paused).toBe(true)

    flow.drain(1) // pending 99
    expect(onResume).toHaveBeenCalledTimes(1)
    expect(flow.paused).toBe(false)

    flow.drain(99)
    expect(onResume).toHaveBeenCalledTimes(1)
  })

  it('never fires onResume while not paused', () => {
    const { flow, onResume } = makeController({ high: 1000, low: 100 })
    flow.enqueue(500)
    flow.drain(500)
    expect(onResume).not.toHaveBeenCalled()
  })

  it('fires one callback per edge across repeated pause/resume cycles', () => {
    const { flow, onPause, onResume } = makeController({ high: 1000, low: 100 })
    for (let cycle = 0; cycle < 3; cycle++) {
      flow.enqueue(1500)
      flow.drain(1500)
    }
    expect(onPause).toHaveBeenCalledTimes(3)
    expect(onResume).toHaveBeenCalledTimes(3)
  })

  it('accounts pending bytes and floors them at zero', () => {
    const { flow } = makeController({ high: 1000, low: 100 })
    flow.enqueue(300)
    flow.enqueue(200)
    expect(flow.pendingBytes).toBe(500)
    flow.drain(450)
    expect(flow.pendingBytes).toBe(50)
    flow.drain(500)
    expect(flow.pendingBytes).toBe(0)
  })

  it('bounds pending bytes to high plus one 64 KB message under burst with prompt pause', () => {
    const { flow, onPause, onResume } = makeController()
    let maxPending = 0

    // Simulated flood: the producer (backend reader) emits 64 KB messages
    // until the pause edge gates it, then the consumer drains and resumes.
    for (let round = 0; round < 5; round++) {
      while (!flow.paused) {
        flow.enqueue(MESSAGE_BYTES)
        maxPending = Math.max(maxPending, flow.pendingBytes)
      }
      while (flow.paused) {
        flow.drain(MESSAGE_BYTES)
      }
    }

    expect(maxPending).toBeLessThanOrEqual(FLOW_HIGH_WATERMARK + MESSAGE_BYTES)
    expect(onPause).toHaveBeenCalledTimes(5)
    expect(onResume).toHaveBeenCalledTimes(5)
  })

  it('reset clears pending and paused without firing callbacks, re-arming the edges', () => {
    const { flow, onPause, onResume } = makeController({ high: 1000, low: 100 })
    flow.enqueue(1500)
    expect(onPause).toHaveBeenCalledTimes(1)

    flow.reset()
    expect(flow.pendingBytes).toBe(0)
    expect(flow.paused).toBe(false)
    expect(onResume).not.toHaveBeenCalled()

    flow.enqueue(1500)
    expect(onPause).toHaveBeenCalledTimes(2)
  })

  it('catches rejected and throwing callbacks, resyncing on the next edge', async () => {
    const onPause = vi.fn().mockRejectedValue(new Error('PTY_PANE_NOT_FOUND'))
    const onResume = vi.fn().mockImplementation(() => {
      throw new Error('sync boom')
    })
    const flow = createWatermarkController({ high: 1000, low: 100, onPause, onResume })

    flow.enqueue(1500)
    expect(flow.paused).toBe(true)
    await Promise.resolve() // let the rejection settle inside the controller

    flow.drain(1500)
    expect(onResume).toHaveBeenCalledTimes(1)
    expect(flow.paused).toBe(false)

    flow.enqueue(1500)
    expect(onPause).toHaveBeenCalledTimes(2)
    expect(flow.paused).toBe(true)
  })

  it('defaults to the exported watermarks and honors custom thresholds', () => {
    const { flow: defaulted, onPause: defaultPause } = makeController()
    defaulted.enqueue(FLOW_HIGH_WATERMARK)
    expect(defaultPause).not.toHaveBeenCalled()
    defaulted.enqueue(1)
    expect(defaultPause).toHaveBeenCalledTimes(1)

    const { flow: custom, onPause: customPause } = makeController({ high: 10, low: 5 })
    custom.enqueue(11)
    expect(customPause).toHaveBeenCalledTimes(1)
  })
})
