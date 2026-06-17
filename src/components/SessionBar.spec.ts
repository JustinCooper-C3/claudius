import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

import type { ChatMessage, ContentBlock } from '@/types/chat'
import { makeCompletedBlock } from '@/test/factories'
import { formatTokens } from '@/utils/formatTokens'

import SessionBar from './SessionBar.vue'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let messageId = 0

function makeMessage(blocks: ContentBlock[]): ChatMessage {
  messageId += 1
  return {
    id: `msg-${messageId}`,
    role: 'assistant',
    blocks,
    timestamp: null,
  }
}

/** A message whose only data is a usage-bearing CompletedBlock (no model,
 *  no duration), so `.session-bar__item` resolves to the token span alone. */
function makeUsageMessage(inputTokens: number, outputTokens: number): ChatMessage {
  return makeMessage([
    makeCompletedBlock({
      usage: { inputTokens, outputTokens },
      durationMs: null,
      costUsd: null,
    }),
  ])
}

describe('SessionBar', () => {
  let wrapper: VueWrapper

  afterEach(() => {
    wrapper?.unmount()
  })

  function mountBar(props: { messages?: ChatMessage[]; canOpenInTerminal?: boolean } = {}) {
    wrapper = mount(SessionBar, {
      props: {
        messages: props.messages ?? [],
        ...(props.canOpenInTerminal !== undefined
          ? { canOpenInTerminal: props.canOpenInTerminal }
          : {}),
      },
      global: {
        stubs: {
          TodoChip: true,
          TodoPopover: true,
        },
      },
    })
    return wrapper
  }

  // -------------------------------------------------------------------------
  // "Open in terminal" affordance (R-002.5 regression guard)
  // -------------------------------------------------------------------------

  describe('open in terminal button', () => {
    it('renders when canOpenInTerminal is true', () => {
      mountBar({ canOpenInTerminal: true })
      expect(wrapper.find('.session-bar__open-terminal').exists()).toBe(true)
    })

    it('is absent when canOpenInTerminal is false or omitted', () => {
      mountBar({ canOpenInTerminal: false })
      expect(wrapper.find('.session-bar__open-terminal').exists()).toBe(false)
      wrapper.unmount()

      mountBar()
      expect(wrapper.find('.session-bar__open-terminal').exists()).toBe(false)
    })

    it('emits open-in-terminal once on click', async () => {
      mountBar({ canOpenInTerminal: true })
      await wrapper.find('.session-bar__open-terminal').trigger('click')
      expect(wrapper.emitted('open-in-terminal')).toHaveLength(1)
    })

    it('keeps the pinned label, aria-label, and tooltip strings', () => {
      mountBar({ canOpenInTerminal: true })
      const button = wrapper.find('.session-bar__open-terminal')
      expect(button.element.tagName).toBe('BUTTON')
      expect(button.text()).toBe('Open in terminal')
      expect(button.attributes('aria-label')).toBe('Open in terminal')
      expect(button.attributes('title')).toBe(
        'Open this session in a terminal pane (resumes with claude --resume)',
      )
    })
  })

  // -------------------------------------------------------------------------
  // Token display (guards the T-001 formatTokens extraction)
  // -------------------------------------------------------------------------

  describe('token display', () => {
    it('matches the shared formatTokens output for k and M magnitudes', () => {
      mountBar({ messages: [makeUsageMessage(1234, 1_500_000)] })
      const item = wrapper.find('.session-bar__item')
      expect(item.text()).toBe(`${formatTokens(1234)} / ${formatTokens(1_500_000)} tokens`)
      // Pin the exact pre-refactor strings: one decimal, lowercase k, uppercase M.
      expect(item.text()).toBe('1.2k / 1.5M tokens')
    })

    it('renders plain digits below 1,000, matching formatTokens', () => {
      mountBar({ messages: [makeUsageMessage(999, 500)] })
      const item = wrapper.find('.session-bar__item')
      expect(item.text()).toBe(`${formatTokens(999)} / ${formatTokens(500)} tokens`)
      expect(item.text()).toBe('999 / 500 tokens')
    })

    it('exposes the full locale-formatted counts in the tooltip', () => {
      mountBar({ messages: [makeUsageMessage(1234, 1_500_000)] })
      const item = wrapper.find('.session-bar__item')
      expect(item.attributes('title')).toBe(
        `Input: ${(1234).toLocaleString()} / Output: ${(1_500_000).toLocaleString()}`,
      )
    })

    it('renders no token element when both totals are zero', () => {
      mountBar({ messages: [makeUsageMessage(0, 0)] })
      expect(wrapper.find('.session-bar__item').exists()).toBe(false)
    })
  })
})
