/**
 * Integration tests for SessionController.transformSessionMessages + groupBlocks.
 *
 * These tests verify the FULL pipeline from SessionMessage[] (Rust IPC format)
 * through the frontend transform to the final RenderBlock[] output, proving
 * that tool grouping, result attachment, and message coalescing work with
 * real-world JSONL conversation patterns.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeSessionController, makeSessionPage, resetFactoryIds } from '@/test/factories'
import { groupBlocks, type RenderBlock } from '@/utils/chatDensity'
import type { SessionMessage, SessionContentBlock } from '@/types/browser'
import type { SessionController } from './SessionController'
import type { ChatMessage, ContentBlock } from '@/types/chat'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockLoadSessionPage = vi.fn()

vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

vi.mock('@/ipc/browser', () => ({
  invokeLoadSessionPage: (...args: unknown[]) => mockLoadSessionPage(...args),
  invokeListProjects: vi.fn(),
  invokeListSessions: vi.fn(),
}))

vi.mock('@/composables', () => ({
  useMarkdown: () => ({ renderMarkdown: (s: string) => s }),
}))

// ---------------------------------------------------------------------------
// Helpers — build SessionMessage arrays mimicking real JSONL patterns
// ---------------------------------------------------------------------------

function userText(uuid: string, text: string): SessionMessage {
  return {
    uuid,
    parent_uuid: null,
    message_type: 'user',
    timestamp: '2026-01-15T12:00:00Z',
    session_id: 'sess-1',
    content: { type: 'Text', data: text },
    model: null,
    git_branch: null,
    is_sidechain: false,
  }
}

function assistantBlocks(uuid: string, blocks: SessionContentBlock[]): SessionMessage {
  return {
    uuid,
    parent_uuid: null,
    message_type: 'assistant',
    timestamp: '2026-01-15T12:01:00Z',
    session_id: 'sess-1',
    content: { type: 'Blocks', data: blocks },
    model: 'claude-opus-4-6',
    git_branch: null,
    is_sidechain: false,
  }
}

function userToolResults(
  uuid: string,
  results: Array<{ tool_use_id: string; content: string; is_error: boolean }>,
): SessionMessage {
  return {
    uuid,
    parent_uuid: null,
    message_type: 'user',
    timestamp: '2026-01-15T12:02:00Z',
    session_id: 'sess-1',
    content: {
      type: 'Blocks',
      data: results.map((r) => ({
        block_type: 'ToolResult' as const,
        ...r,
      })),
    },
    model: null,
    git_branch: null,
    is_sidechain: false,
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('transformSessionMessages → groupBlocks integration', () => {
  let controller: SessionController

  beforeEach(() => {
    vi.clearAllMocks()
    resetFactoryIds()
    controller = makeSessionController()
  })

  it('multi-tool turn produces a tool group with results attached', async () => {
    // Simulates the Rust parser output after block merging:
    // Assistant msg-1 has: thinking + text + 3 tool_use blocks (merged from 5 JSONL lines)
    // User messages carry tool_results as Blocks
    // Assistant msg-2 has: text (continuation after tools)
    const sessionMessages: SessionMessage[] = [
      userText('u1', 'refactor the auth module'),
      assistantBlocks('a1', [
        { block_type: 'Thinking', thinking: 'I need to read the auth files.' },
        { block_type: 'Text', text: 'Let me read the auth module.' },
        { block_type: 'ToolUse', id: 't1', name: 'Read', input: { file_path: 'src/auth/mod.rs' } },
        {
          block_type: 'ToolUse',
          id: 't2',
          name: 'Read',
          input: { file_path: 'src/auth/login.rs' },
        },
        {
          block_type: 'ToolUse',
          id: 't3',
          name: 'Read',
          input: { file_path: 'src/auth/session.rs' },
        },
      ]),
      userToolResults('u2', [{ tool_use_id: 't1', content: 'pub mod login;', is_error: false }]),
      userToolResults('u3', [{ tool_use_id: 't2', content: 'pub fn login() {}', is_error: false }]),
      userToolResults('u4', [
        { tool_use_id: 't3', content: 'pub fn validate() {}', is_error: false },
      ]),
      assistantBlocks('a2', [{ block_type: 'Text', text: 'Here is my refactoring plan.' }]),
    ]

    mockLoadSessionPage.mockResolvedValue(
      makeSessionPage({
        messages: sessionMessages,
        total_count: sessionMessages.length,
      }),
    )

    await controller.loadPreview({
      id: 'sess-1',
      file_path: '/fake/path.jsonl',
      project_id: 'proj-1',
      project_path: '/fake',
      config_dir: '/fake/.claude',
      model: 'claude-opus-4-6',
      last_prompt: 'refactor the auth module',
      timestamp: '2026-01-15T12:00:00Z',
      message_count: 6,
      user_message_count: 1,
      git_branch: null,
      task_count: 0,
    })

    const messages = controller.messages.value

    // User messages with only ToolResult blocks should NOT appear as visible messages
    // (they have no renderable blocks — ToolResults attach to tools, not to the array)
    const userMsgs = messages.filter((m) => m.role === 'user')
    const assistantMsgs = messages.filter((m) => m.role === 'assistant')

    expect(userMsgs.length).toBe(1) // Only the original user text
    expect(userMsgs[0].blocks[0]).toMatchObject({
      type: 'text',
      content: 'refactor the auth module',
    })

    // Consecutive assistant messages should be coalesced
    expect(assistantMsgs.length).toBe(1)

    const allBlocks = assistantMsgs[0].blocks
    // Should have: thinking + text + 3 tool-use + text (from msg-2 coalesced)
    expect(allBlocks.length).toBe(6)
    expect(allBlocks[0].type).toBe('thinking')
    expect(allBlocks[1].type).toBe('text')
    expect(allBlocks[2].type).toBe('tool-use')
    expect(allBlocks[3].type).toBe('tool-use')
    expect(allBlocks[4].type).toBe('tool-use')
    expect(allBlocks[5].type).toBe('text')

    // Tool results should be attached to their tool_use blocks
    const tools = allBlocks.filter(
      (b): b is ContentBlock & { type: 'tool-use' } => b.type === 'tool-use',
    )
    expect(tools[0]).toMatchObject({ toolName: 'Read', result: 'pub mod login;' })
    expect(tools[1]).toMatchObject({ toolName: 'Read', result: 'pub fn login() {}' })
    expect(tools[2]).toMatchObject({ toolName: 'Read', result: 'pub fn validate() {}' })

    // NOW: run groupBlocks and verify tool grouping
    const renderBlocks = groupBlocks(allBlocks)

    // Expected render blocks:
    // 1. RenderThinkingBlock
    // 2. RenderTextBlock ("Let me read...")
    // 3. RenderToolGroup (3 consecutive Read tools)
    // 4. RenderTextBlock ("Here is my refactoring plan.")
    expect(renderBlocks.length).toBe(4)
    expect(renderBlocks[0].kind).toBe('thinking')
    expect(renderBlocks[1].kind).toBe('text')
    expect(renderBlocks[2].kind).toBe('tool-group')
    expect(renderBlocks[3].kind).toBe('text')

    // The tool group should contain all 3 tools
    if (renderBlocks[2].kind === 'tool-group') {
      expect(renderBlocks[2].tools.length).toBe(3)
      expect(renderBlocks[2].tools[0].verb).toBe('Read')
      expect(renderBlocks[2].tools[0].target).toBe('src/auth/mod.rs')
      expect(renderBlocks[2].tools[0].result.displayText).toBe('pub mod login;')
      expect(renderBlocks[2].tools[1].target).toBe('src/auth/login.rs')
      expect(renderBlocks[2].tools[2].target).toBe('src/auth/session.rs')
    }
  })

  it('failed tool in group is detected and marked', async () => {
    const sessionMessages: SessionMessage[] = [
      userText('u1', 'run the tests'),
      assistantBlocks('a1', [
        { block_type: 'ToolUse', id: 't1', name: 'Read', input: { file_path: 'src/lib.rs' } },
        { block_type: 'ToolUse', id: 't2', name: 'Bash', input: { command: 'cargo test' } },
      ]),
      userToolResults('u2', [{ tool_use_id: 't1', content: 'pub fn main() {}', is_error: false }]),
      userToolResults('u3', [
        {
          tool_use_id: 't2',
          content: 'error[E0432]: unresolved import\ntest result: FAILED. 0 passed; 1 failed',
          is_error: true,
        },
      ]),
    ]

    mockLoadSessionPage.mockResolvedValue(
      makeSessionPage({
        messages: sessionMessages,
        total_count: sessionMessages.length,
      }),
    )

    await controller.loadPreview({
      id: 'sess-1',
      file_path: '/fake/path.jsonl',
      project_id: 'proj-1',
      project_path: '/fake',
      config_dir: '/fake/.claude',
      model: 'claude-opus-4-6',
      last_prompt: 'run the tests',
      timestamp: '2026-01-15T12:00:00Z',
      message_count: 4,
      user_message_count: 1,
      git_branch: null,
      task_count: 0,
    })

    const assistantMsg = controller.messages.value.find((m) => m.role === 'assistant')!
    const renderBlocks = groupBlocks(assistantMsg.blocks)

    expect(renderBlocks.length).toBe(1) // single tool group
    expect(renderBlocks[0].kind).toBe('tool-group')

    if (renderBlocks[0].kind === 'tool-group') {
      const tools = renderBlocks[0].tools
      expect(tools.length).toBe(2)
      expect(tools[0].failed).toBe(false) // Read succeeded
      expect(tools[1].failed).toBe(true) // Bash failed
      expect(tools[1].verb).toBe('Ran')
    }
  })

  it('single tool between text blocks renders as tool-single, not group', async () => {
    const sessionMessages: SessionMessage[] = [
      userText('u1', 'what is in the config?'),
      assistantBlocks('a1', [
        { block_type: 'Text', text: 'Let me check.' },
        { block_type: 'ToolUse', id: 't1', name: 'Read', input: { file_path: 'config.toml' } },
      ]),
      userToolResults('u2', [
        { tool_use_id: 't1', content: '[package]\nname = "claudius"', is_error: false },
      ]),
      assistantBlocks('a2', [
        { block_type: 'Text', text: 'The config contains the package definition.' },
      ]),
    ]

    mockLoadSessionPage.mockResolvedValue(
      makeSessionPage({
        messages: sessionMessages,
        total_count: sessionMessages.length,
      }),
    )

    await controller.loadPreview({
      id: 'sess-1',
      file_path: '/fake/path.jsonl',
      project_id: 'proj-1',
      project_path: '/fake',
      config_dir: '/fake/.claude',
      model: 'claude-opus-4-6',
      last_prompt: 'what is in the config?',
      timestamp: '2026-01-15T12:00:00Z',
      message_count: 4,
      user_message_count: 1,
      git_branch: null,
      task_count: 0,
    })

    const assistantMsg = controller.messages.value.find((m) => m.role === 'assistant')!
    const renderBlocks = groupBlocks(assistantMsg.blocks)

    // text + tool-single + text
    expect(renderBlocks.length).toBe(3)
    expect(renderBlocks[0].kind).toBe('text')
    expect(renderBlocks[1].kind).toBe('tool-single')
    expect(renderBlocks[2].kind).toBe('text')

    // Tool should have its result attached
    if (renderBlocks[1].kind === 'tool-single') {
      expect(renderBlocks[1].tool.result.displayText).toBe('[package]\nname = "claudius"')
    }
  })
})
