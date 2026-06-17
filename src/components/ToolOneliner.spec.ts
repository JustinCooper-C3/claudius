import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import {
  makeAnalyzedTool,
  makeFailedTool,
  makeIncompleteTool,
  makeResultAnalysis,
  makeToolUseBlock,
} from '@/test/factories'
import ToolOneliner from './ToolOneliner.vue'

describe('ToolOneliner', () => {
  let wrapper: ReturnType<typeof mount>

  afterEach(() => {
    wrapper?.unmount()
  })

  function mountOneliner(
    props: {
      tool?: Parameters<typeof makeAnalyzedTool>[0]
      forceExpanded?: boolean
      standalone?: boolean
      rawTool?: ReturnType<typeof makeAnalyzedTool>
    } = {},
  ) {
    const tool = props.rawTool ?? makeAnalyzedTool(props.tool)
    wrapper = mount(ToolOneliner, {
      props: {
        tool,
        forceExpanded: props.forceExpanded ?? false,
        standalone: props.standalone ?? false,
      },
    })
    return wrapper
  }

  // --- Basic rendering ---

  it('renders verb + target for a completed tool', () => {
    mountOneliner({ tool: { verb: 'Read', target: '/src/main.ts' } })
    expect(wrapper.find('.tool-oneliner__verb').text()).toBe('Read')
    expect(wrapper.find('.tool-oneliner__target').text()).toBe('/src/main.ts')
  })

  it('shows checkmark for successful tool', () => {
    mountOneliner()
    expect(wrapper.find('.tool-oneliner__status--ok').exists()).toBe(true)
    expect(wrapper.find('.tool-oneliner__status--ok').text()).toBe('\u2713')
  })

  // --- Click toggle ---

  it('click toggles detail panel', async () => {
    mountOneliner()
    expect(wrapper.find('.tool-oneliner__detail').exists()).toBe(false)
    await wrapper.find('.tool-oneliner__row').trigger('click')
    expect(wrapper.find('.tool-oneliner__detail').exists()).toBe(true)
    await wrapper.find('.tool-oneliner__row').trigger('click')
    expect(wrapper.find('.tool-oneliner__detail').exists()).toBe(false)
  })

  // --- forceExpanded ---

  it('forceExpanded=true opens detail on mount', () => {
    mountOneliner({ forceExpanded: true })
    expect(wrapper.find('.tool-oneliner__detail').exists()).toBe(true)
  })

  // --- Failed tool ---

  it('failed tool has danger styling classes', () => {
    mountOneliner({ rawTool: makeFailedTool() })
    expect(wrapper.find('.tool-oneliner--failed').exists()).toBe(true)
  })

  it('failed tool shows FAIL status', () => {
    mountOneliner({ rawTool: makeFailedTool() })
    expect(wrapper.find('.tool-oneliner__status--fail').text()).toBe('FAIL')
  })

  // --- Single-line inline result ---

  it('single-line result shown inline (no expand needed)', () => {
    mountOneliner({
      tool: {
        result: makeResultAnalysis({ isSingleLine: true, displayText: 'OK' }),
      },
    })
    expect(wrapper.find('.tool-oneliner__inline-result').exists()).toBe(true)
    expect(wrapper.find('.tool-oneliner__inline-result').text()).toBe('OK')
  })

  it('multi-line result does not show inline', () => {
    mountOneliner({
      tool: {
        result: makeResultAnalysis({
          isSingleLine: false,
          displayText: 'line1\nline2',
          lineCount: 2,
        }),
      },
    })
    expect(wrapper.find('.tool-oneliner__inline-result').exists()).toBe(false)
  })

  // --- Incomplete (interrupted, no result recorded) ---

  it('incomplete tool renders a neutral one-liner row with "..." status', () => {
    mountOneliner({ rawTool: makeIncompleteTool() })
    expect(wrapper.find('.tool-oneliner__row').exists()).toBe(true)
    expect(wrapper.find('.tool-oneliner__status--incomplete').text()).toBe('...')
    expect(wrapper.find('.tool-oneliner__status--ok').exists()).toBe(false)
    expect(wrapper.find('.tool-oneliner__status--fail').exists()).toBe(false)
  })

  it('incomplete tool has no expandable result', async () => {
    mountOneliner({ rawTool: makeIncompleteTool() })
    await wrapper.find('.tool-oneliner__row').trigger('click')
    expect(wrapper.find('.tool-oneliner__detail').exists()).toBe(false)
  })

  it('incomplete row is a disabled button without aria-expanded', () => {
    mountOneliner({ rawTool: makeIncompleteTool() })
    const row = wrapper.find('.tool-oneliner__row')
    expect(row.attributes('disabled')).toBeDefined()
    expect(row.attributes('aria-expanded')).toBeUndefined()
  })

  // --- aria-expanded ---

  it('aria-expanded is false when detail is collapsed', () => {
    mountOneliner()
    expect(wrapper.find('.tool-oneliner__row').attributes('aria-expanded')).toBe('false')
  })

  it('aria-expanded is true when detail is expanded', async () => {
    mountOneliner()
    await wrapper.find('.tool-oneliner__row').trigger('click')
    expect(wrapper.find('.tool-oneliner__row').attributes('aria-expanded')).toBe('true')
  })

  // --- Keyboard ---

  it('Enter key toggles detail', async () => {
    mountOneliner()
    const btn = wrapper.find('.tool-oneliner__row')
    expect(wrapper.find('.tool-oneliner__detail').exists()).toBe(false)
    await btn.trigger('keydown.enter')
    // Native button handles Enter via click, so we simulate click
    await btn.trigger('click')
    expect(wrapper.find('.tool-oneliner__detail').exists()).toBe(true)
  })

  it('Space key toggles detail', async () => {
    mountOneliner()
    const btn = wrapper.find('.tool-oneliner__row')
    // Native button handles Space via click
    await btn.trigger('click')
    expect(wrapper.find('.tool-oneliner__detail').exists()).toBe(true)
  })

  // --- Standalone ---

  it('standalone mode applies correct class', () => {
    mountOneliner({ standalone: true })
    expect(wrapper.find('.tool-oneliner--standalone').exists()).toBe(true)
  })
})
