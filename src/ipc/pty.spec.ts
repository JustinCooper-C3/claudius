import { describe, it, expect, vi, beforeEach } from 'vitest'

import { ClaudiusIpcError } from './errors'
import { onPtyExit, ptyKill, ptyPause, ptyResize, ptyResume, ptySpawn, ptyWrite } from './pty'
import { makeExitInfo } from '@/test/factories'

import type { ExitInfo, SpawnConfig } from '@/types/generated'

// Mock Tauri event API (used by onPtyExit and the logger's emit)
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Channel cannot construct outside a Tauri runtime; substitute a bare double.
vi.mock('@tauri-apps/api/core', () => {
  class MockTauriChannel<T> {
    onmessage: ((data: T) => void) | null = null
  }
  return { Channel: MockTauriChannel }
})

// Boundary mock: every wrapper routes through typedInvoke.
vi.mock('./invoke', () => ({
  typedInvoke: vi.fn().mockResolvedValue(undefined),
}))

import { listen } from '@tauri-apps/api/event'
import { typedInvoke } from './invoke'

const mockInvoke = vi.mocked(typedInvoke)
const mockListen = vi.mocked(listen)

function makeSpawnConfig(overrides: Partial<SpawnConfig> = {}): SpawnConfig {
  return {
    cwd: 'C:/dev/claudius',
    config_dir: null,
    resume_session_id: null,
    cols: 80,
    rows: 24,
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockInvoke.mockResolvedValue(undefined)
})

describe('ptySpawn', () => {
  it('invokes pty_spawn with the config and a channel, returning the PaneId', async () => {
    mockInvoke.mockResolvedValueOnce('pane-123')
    const config = makeSpawnConfig()

    const paneId = await ptySpawn(config, vi.fn())

    expect(paneId).toBe('pane-123')
    expect(mockInvoke).toHaveBeenCalledTimes(1)
    const [command, args] = mockInvoke.mock.calls[0]
    expect(command).toBe('pty_spawn')
    expect(args?.config).toEqual(config)
    expect(args?.onOutput).toBeDefined()
  })

  it('routes channel ArrayBuffer messages to the handler as Uint8Array', async () => {
    mockInvoke.mockResolvedValueOnce('pane-1')
    const onOutput = vi.fn()
    await ptySpawn(makeSpawnConfig(), onOutput)

    const channel = mockInvoke.mock.calls[0][1]?.onOutput as {
      onmessage: (data: ArrayBuffer) => void
    }
    const bytes = new Uint8Array([0x1b, 0x5b, 0x48, 0xff])
    channel.onmessage(bytes.buffer)

    expect(onOutput).toHaveBeenCalledTimes(1)
    const chunk = onOutput.mock.calls[0][0] as Uint8Array
    expect(chunk).toBeInstanceOf(Uint8Array)
    expect(Array.from(chunk)).toEqual([0x1b, 0x5b, 0x48, 0xff])
  })

  it('tolerates Uint8Array channel payloads (defensive instanceof)', async () => {
    mockInvoke.mockResolvedValueOnce('pane-1')
    const onOutput = vi.fn()
    await ptySpawn(makeSpawnConfig(), onOutput)

    const channel = mockInvoke.mock.calls[0][1]?.onOutput as {
      onmessage: (data: unknown) => void
    }
    channel.onmessage(new Uint8Array([1, 2, 3]))

    const chunk = onOutput.mock.calls[0][0] as Uint8Array
    expect(chunk).toBeInstanceOf(Uint8Array)
    expect(Array.from(chunk)).toEqual([1, 2, 3])
  })

  it('rejects non-integer and below-1 dimensions without invoking', async () => {
    await expect(ptySpawn(makeSpawnConfig({ cols: 80.5 }), vi.fn())).rejects.toMatchObject({
      code: 'PTY_INVALID_DIMENSIONS',
    })
    await expect(ptySpawn(makeSpawnConfig({ rows: 0 }), vi.fn())).rejects.toMatchObject({
      code: 'PTY_INVALID_DIMENSIONS',
    })
    expect(mockInvoke).not.toHaveBeenCalled()
  })

  it('propagates ClaudiusIpcError with the PTY_SPAWN_FAILED code', async () => {
    mockInvoke.mockRejectedValueOnce(new ClaudiusIpcError('PTY_SPAWN_FAILED', 'cwd not found'))

    await expect(ptySpawn(makeSpawnConfig(), vi.fn())).rejects.toMatchObject({
      code: 'PTY_SPAWN_FAILED',
      message: 'cwd not found',
    })
  })
})

describe('ptyWrite', () => {
  it('invokes pty_write with paneId and data', async () => {
    await ptyWrite('pane-9', 'ls -la\r')
    expect(mockInvoke).toHaveBeenCalledWith('pty_write', { paneId: 'pane-9', data: 'ls -la\r' })
  })

  it('propagates ClaudiusIpcError with the PTY_WRITE_FAILED code', async () => {
    mockInvoke.mockRejectedValueOnce(new ClaudiusIpcError('PTY_WRITE_FAILED', 'pipe closed'))
    await expect(ptyWrite('pane-9', 'x')).rejects.toMatchObject({ code: 'PTY_WRITE_FAILED' })
  })
})

describe('ptyResize', () => {
  it('invokes pty_resize with paneId, cols, and rows', async () => {
    await ptyResize('pane-9', 120, 40)
    expect(mockInvoke).toHaveBeenCalledWith('pty_resize', { paneId: 'pane-9', cols: 120, rows: 40 })
  })

  it('pre-validates dimensions without invoking', async () => {
    await expect(ptyResize('pane-9', 0, 24)).rejects.toMatchObject({
      code: 'PTY_INVALID_DIMENSIONS',
    })
    await expect(ptyResize('pane-9', 80, 24.3)).rejects.toMatchObject({
      code: 'PTY_INVALID_DIMENSIONS',
    })
    expect(mockInvoke).not.toHaveBeenCalled()
  })
})

describe('ptyKill / ptyPause / ptyResume', () => {
  it('invokes pty_kill with paneId', async () => {
    await ptyKill('pane-9')
    expect(mockInvoke).toHaveBeenCalledWith('pty_kill', { paneId: 'pane-9' })
  })

  it('propagates ClaudiusIpcError with the PTY_PANE_NOT_FOUND code from pty_kill', async () => {
    mockInvoke.mockRejectedValueOnce(new ClaudiusIpcError('PTY_PANE_NOT_FOUND', 'no such pane'))
    await expect(ptyKill('pane-9')).rejects.toMatchObject({ code: 'PTY_PANE_NOT_FOUND' })
  })

  it('invokes pty_pause with paneId', async () => {
    await ptyPause('pane-9')
    expect(mockInvoke).toHaveBeenCalledWith('pty_pause', { paneId: 'pane-9' })
  })

  it('invokes pty_resume with paneId', async () => {
    await ptyResume('pane-9')
    expect(mockInvoke).toHaveBeenCalledWith('pty_resume', { paneId: 'pane-9' })
  })
})

describe('onPtyExit', () => {
  it('subscribes to claudius:pty:exit and unwraps ExitInfo payloads', async () => {
    const handler = vi.fn()
    await onPtyExit(handler)

    expect(mockListen).toHaveBeenCalledTimes(1)
    const [eventName, rawHandler] = mockListen.mock.calls[0]
    expect(eventName).toBe('claudius:pty:exit')

    const info = makeExitInfo({ pane_id: 'pane-7', exit_code: 0 })
    ;(rawHandler as (e: { payload: ExitInfo }) => void)({ payload: info })
    expect(handler).toHaveBeenCalledWith(info)
  })

  it('unwraps null exit codes and returns the unlisten function', async () => {
    const unlisten = vi.fn()
    mockListen.mockResolvedValueOnce(unlisten)
    const handler = vi.fn()

    const result = await onPtyExit(handler)
    expect(result).toBe(unlisten)

    const info = makeExitInfo({ exit_code: null })
    const rawHandler = mockListen.mock.calls[0][1] as (e: { payload: ExitInfo }) => void
    rawHandler({ payload: info })
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ exit_code: null }))
  })
})
