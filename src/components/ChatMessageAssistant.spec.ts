import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ChatMessage } from '@/types/chat'
import {
  makeTextBlock,
  makeThinkingBlock,
  makeToolUseBlock,
  makeErrorBlock,
  makeCompletedBlock,
  resetFactoryIds,
} from '@/test/factories'

// ---------------------------------------------------------------------------
// Mock useMarkdown composable
// ---------------------------------------------------------------------------

vi.mock('@/composables', () => ({
  useMarkdown: () => ({
    renderMarkdown: (text: string) => `<p>${text}</p>`,
    isReady: { value: true },
  }),
}))

import ChatMessageAssistant from './ChatMessageAssistant.vue'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeChatMessage(
  blocks: ChatMessage['blocks'],
  overrides: Partial<ChatMessage> = {},
): ChatMessage {
  return {
    id: overrides.id ?? 'msg-test',
    role: 'assistant',
    blocks,
    timestamp: overrides.timestamp ?? Date.now(),
  }
}

describe('ChatMessageAssistant — integration', () => {
  let wrapper: VueWrapper

  beforeEach(() => {
    resetFactoryIds()
  })

  afterEach(() => {
    wrapper?.unmount()
  })

  function mountMsg(message: ChatMessage) {
    wrapper = mount(ChatMessageAssistant, {
      props: { message },
    })
    return wrapper
  }

  // -----------------------------------------------------------------------
  // 1. Mixed block message: text + 3 tools + text
  // -----------------------------------------------------------------------
  it('renders mixed block message: text as markdown, tools as ToolGroup', () => {
    const message = makeChatMessage([
      makeTextBlock({ content: 'Starting analysis' }),
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/a.ts' }, result: 'ok' }),
      makeToolUseBlock({ toolName: 'Edit', input: { file_path: '/b.ts' }, result: 'done' }),
      makeToolUseBlock({ toolName: 'Bash', input: { command: 'echo hi' }, result: 'hi' }),
      makeTextBlock({ content: 'Done' }),
    ])
    mountMsg(message)

    // Two markdown text blocks
    const markdownDivs = wrapper.findAll('.markdown-body')
    expect(markdownDivs).toHaveLength(2)
    expect(markdownDivs[0].html()).toContain('Starting analysis')
    expect(markdownDivs[1].html()).toContain('Done')

    // One tool group (not 3 standalone oneliners)
    const toolGroups = wrapper.findAllComponents({ name: 'ToolGroup' })
    expect(toolGroups).toHaveLength(1)

    // No standalone oneliners
    const standaloneOneliners = wrapper.findAll('.tool-oneliner--standalone')
    expect(standaloneOneliners).toHaveLength(0)
  })

  // -----------------------------------------------------------------------
  // 2. Tool group formation: 4 consecutive → single ToolGroup
  // -----------------------------------------------------------------------
  it('groups 4 consecutive tools into a single ToolGroup', () => {
    const message = makeChatMessage([
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/a.ts' }, result: 'ok' }),
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/b.ts' }, result: 'ok' }),
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/c.ts' }, result: 'ok' }),
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/d.ts' }, result: 'ok' }),
    ])
    mountMsg(message)

    const toolGroups = wrapper.findAllComponents({ name: 'ToolGroup' })
    expect(toolGroups).toHaveLength(1)
    expect(toolGroups[0].props('tools')).toHaveLength(4)
  })

  // -----------------------------------------------------------------------
  // 3. Single tool → ToolOneliner in standalone mode
  // -----------------------------------------------------------------------
  it('renders a single tool as a standalone ToolOneliner', () => {
    const message = makeChatMessage([
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/a.ts' }, result: 'contents' }),
    ])
    mountMsg(message)

    // No ToolGroup
    const toolGroups = wrapper.findAllComponents({ name: 'ToolGroup' })
    expect(toolGroups).toHaveLength(0)

    // One standalone ToolOneliner
    const oneliners = wrapper.findAllComponents({ name: 'ToolOneliner' })
    expect(oneliners).toHaveLength(1)
    expect(oneliners[0].props('standalone')).toBe(true)
  })

  // -----------------------------------------------------------------------
  // 4. Failed tool prominence: group renders, failed auto-expanded
  // -----------------------------------------------------------------------
  it('auto-expands failed tools within a group via forceExpanded', () => {
    const message = makeChatMessage([
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/a.ts' }, result: 'ok' }),
      makeToolUseBlock({
        toolName: 'Bash',
        input: { command: 'cargo build' },
        result: 'error[E0308]: mismatched types',
      }),
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/b.ts' }, result: 'ok' }),
    ])
    mountMsg(message)

    const toolGroup = wrapper.findComponent({ name: 'ToolGroup' })
    expect(toolGroup.exists()).toBe(true)

    // The group's tools prop should mark the failed tool
    const tools = toolGroup.props('tools') as Array<{ failed: boolean }>
    expect(tools[0].failed).toBe(false)
    expect(tools[1].failed).toBe(true)
    expect(tools[2].failed).toBe(false)
  })

  // -----------------------------------------------------------------------
  // 5. Turn summary shown: 3+ tools → TurnSummary visible
  // -----------------------------------------------------------------------
  it('shows TurnSummary when message has 3+ tools', () => {
    const message = makeChatMessage([
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/a.ts' }, result: 'ok' }),
      makeToolUseBlock({ toolName: 'Edit', input: { file_path: '/b.ts' }, result: 'done' }),
      makeToolUseBlock({ toolName: 'Bash', input: { command: 'echo hi' }, result: 'hi' }),
    ])
    mountMsg(message)

    const turnSummary = wrapper.findComponent({ name: 'TurnSummary' })
    expect(turnSummary.exists()).toBe(true)
  })

  // -----------------------------------------------------------------------
  // 6. Turn summary hidden: text-only → no TurnSummary
  // -----------------------------------------------------------------------
  it('hides TurnSummary when message has only text blocks', () => {
    const message = makeChatMessage([
      makeTextBlock({ content: 'Hello there' }),
      makeTextBlock({ content: 'General Kenobi' }),
    ])
    mountMsg(message)

    const turnSummary = wrapper.findComponent({ name: 'TurnSummary' })
    expect(turnSummary.exists()).toBe(false)
  })

  // -----------------------------------------------------------------------
  // 7. Expand all toggle: click toggles expand/collapse state
  // -----------------------------------------------------------------------
  it('toggles allExpanded when TurnSummary emits toggle-all', async () => {
    const message = makeChatMessage([
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/a.ts' }, result: 'ok' }),
      makeToolUseBlock({ toolName: 'Edit', input: { file_path: '/b.ts' }, result: 'done' }),
      makeToolUseBlock({ toolName: 'Bash', input: { command: 'echo hi' }, result: 'hi' }),
    ])
    mountMsg(message)

    const turnSummary = wrapper.findComponent({ name: 'TurnSummary' })
    expect(turnSummary.props('allExpanded')).toBe(false)

    // Click "Expand all"
    await turnSummary.find('.turn-summary__expand-btn').trigger('click')
    expect(wrapper.findComponent({ name: 'TurnSummary' }).props('allExpanded')).toBe(true)

    // The tool group should now be expanded
    const toolGroup = wrapper.findComponent({ name: 'ToolGroup' })
    expect(toolGroup.props('expanded')).toBe(true)

    // Click "Collapse all"
    await wrapper
      .findComponent({ name: 'TurnSummary' })
      .find('.turn-summary__expand-btn')
      .trigger('click')
    expect(wrapper.findComponent({ name: 'TurnSummary' }).props('allExpanded')).toBe(false)
    expect(wrapper.findComponent({ name: 'ToolGroup' }).props('expanded')).toBe(false)
  })

  // -----------------------------------------------------------------------
  // 8. Block order preserved: output order matches input
  // -----------------------------------------------------------------------
  it('preserves block order from input to output', () => {
    const message = makeChatMessage([
      makeTextBlock({ content: 'First' }),
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/a.ts' }, result: 'ok' }),
      makeTextBlock({ content: 'Second' }),
      makeToolUseBlock({ toolName: 'Bash', input: { command: 'echo hi' }, result: 'hi' }),
      makeTextBlock({ content: 'Third' }),
    ])
    mountMsg(message)

    // Get all direct children of the assistant wrapper in order.
    // TurnSummary renders first (before render blocks) when 2+ tools exist.
    const root = wrapper.find('.chat-message-assistant')
    const children = Array.from(root.element.children)
    const childClasses = children.map((el) => el.className)

    // First child is TurnSummary (2 tools triggers it)
    expect(childClasses[0]).toContain('turn-summary')

    // With tool-loop grouping: text → tool-group (absorbs mid-text) → trailing text
    expect(childClasses[1]).toContain('markdown-body') // "First" (leading text)
    expect(childClasses[2]).toContain('tool-group') // both tools grouped, "Second" absorbed as narration
    expect(childClasses[3]).toContain('markdown-body') // "Third" (trailing text)
  })

  // -----------------------------------------------------------------------
  // 9. Error/Completed pass-through: render unchanged
  // -----------------------------------------------------------------------
  it('renders error and completed blocks with correct content', () => {
    const message = makeChatMessage([
      makeErrorBlock({ severity: 'failed', message: 'Something broke' }),
      makeCompletedBlock({
        durationMs: 1500,
        numTurns: 3,
        usage: { inputTokens: 1000, outputTokens: 500 },
      }),
    ])
    mountMsg(message)

    // Error block
    const errorEl = wrapper.find('.chat-message-assistant__error')
    expect(errorEl.exists()).toBe(true)
    expect(errorEl.find('.chat-message-assistant__error-label').text()).toBe('Error')
    expect(errorEl.find('.chat-message-assistant__error-text').text()).toBe('Something broke')

    // Completed block
    const completedEl = wrapper.find('.chat-message-assistant__completed')
    expect(completedEl.exists()).toBe(true)
    expect(completedEl.text()).toContain('1,000 in')
    expect(completedEl.text()).toContain('500 out')
    expect(completedEl.text()).toContain('1.5s')
    expect(completedEl.text()).toContain('3 turns')
  })

  // -----------------------------------------------------------------------
  // 10. Task tool exclusion: renders as TodoBadge, not grouped
  // -----------------------------------------------------------------------
  it('renders task tools as TodoBadge, excluded from tool groups', () => {
    const message = makeChatMessage([
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/a.ts' }, result: 'ok' }),
      makeToolUseBlock({ toolName: 'TaskCreate', input: { subject: 'Fix bug' }, result: null }),
      makeToolUseBlock({ toolName: 'Read', input: { file_path: '/b.ts' }, result: 'ok' }),
    ])
    mountMsg(message)

    // TodoBadge should exist
    const todoBadge = wrapper.findComponent({ name: 'TodoBadge' })
    expect(todoBadge.exists()).toBe(true)

    // The TaskCreate tool breaks the group, so no group — two standalone oneliners
    const toolGroups = wrapper.findAllComponents({ name: 'ToolGroup' })
    expect(toolGroups).toHaveLength(0)

    const oneliners = wrapper.findAllComponents({ name: 'ToolOneliner' })
    expect(oneliners).toHaveLength(2)
  })
})
