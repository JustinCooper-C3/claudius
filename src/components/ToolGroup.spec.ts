import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import {
  makeAnalyzedTool,
  makeFailedTool,
  makeIncompleteTool,
  makeToolUseBlock,
} from '@/test/factories'
import ToolGroup from './ToolGroup.vue'

describe('ToolGroup', () => {
  let wrapper: ReturnType<typeof mount>

  afterEach(() => {
    wrapper?.unmount()
  })

  function mountGroup(
    props: { tools?: ReturnType<typeof makeAnalyzedTool>[]; expanded?: boolean } = {},
  ) {
    const tools = props.tools ?? [
      makeAnalyzedTool({
        verb: 'Read',
        target: '/src/a.ts',
        block: makeToolUseBlock({ toolName: 'Read' }),
      }),
      makeAnalyzedTool({
        verb: 'Edited',
        target: '/src/b.ts',
        block: makeToolUseBlock({ toolName: 'Edit' }),
      }),
    ]
    wrapper = mount(ToolGroup, {
      props: {
        tools,
        expanded: props.expanded ?? false,
      },
    })
    return wrapper
  }

  // --- Header rendering ---

  it('renders group header with verb summary', () => {
    mountGroup()
    const header = wrapper.find('.tool-group__header')
    expect(header.exists()).toBe(true)
    // Summary should contain verb text from generateGroupSummary
    expect(wrapper.find('.tool-group__summary-text').text()).toBeTruthy()
  })

  it('shows tool count badge', () => {
    mountGroup()
    expect(wrapper.find('.tool-group__count').text()).toContain('2 tools')
  })

  // --- Toggle ---

  it('click header emits update:expanded with toggled value', async () => {
    mountGroup({ expanded: false })
    await wrapper.find('.tool-group__header').trigger('click')
    expect(wrapper.emitted('update:expanded')).toEqual([[true]])
  })

  it('click header emits update:expanded false when currently expanded', async () => {
    mountGroup({ expanded: true })
    await wrapper.find('.tool-group__header').trigger('click')
    expect(wrapper.emitted('update:expanded')).toEqual([[false]])
  })

  // --- Expanded content ---

  it('expanded state shows ToolOneliner for each tool', () => {
    mountGroup({ expanded: true })
    const items = wrapper.find('.tool-group__items')
    expect(items.exists()).toBe(true)
    // Each tool gets a ToolOneliner
    const oneliners = wrapper.findAll('.tool-oneliner')
    expect(oneliners).toHaveLength(2)
  })

  it('collapsed content not in DOM (v-if)', () => {
    mountGroup({ expanded: false })
    expect(wrapper.find('.tool-group__items').exists()).toBe(false)
  })

  // --- Failed tools ---

  it('failed tools within group are force-expanded', () => {
    const tools = [
      makeAnalyzedTool({ block: makeToolUseBlock({ toolName: 'Read' }) }),
      makeFailedTool(),
    ]
    mountGroup({ tools, expanded: true })
    // The failed tool's oneliner should have detail expanded (--failed class + detail visible)
    const failedOneliner = wrapper.findAll('.tool-oneliner--failed')
    expect(failedOneliner.length).toBe(1)
    // Detail should be auto-expanded for the failed tool
    expect(failedOneliner[0].find('.tool-oneliner__detail').exists()).toBe(true)
  })

  it('shows failure count in header when failures present', () => {
    const tools = [
      makeAnalyzedTool({ block: makeToolUseBlock({ toolName: 'Read' }) }),
      makeFailedTool(),
    ]
    mountGroup({ tools })
    expect(wrapper.find('.tool-group__count').text()).toContain('failed')
  })

  // --- Incomplete tools (interrupted historical transcript) ---

  it('group containing an incomplete tool renders the normal collapsed header', () => {
    const tools = [
      makeAnalyzedTool({ block: makeToolUseBlock({ toolName: 'Read' }) }),
      makeIncompleteTool(),
    ]
    mountGroup({ tools })
    expect(wrapper.find('.tool-group__summary-text').text()).not.toContain('Using tools...')
    expect(wrapper.find('.tool-group__count').text()).toContain('(2 tools')
  })

  // --- Accessibility ---

  it('has role="group" attribute', () => {
    mountGroup()
    expect(wrapper.find('[role="group"]').exists()).toBe(true)
  })

  it('has aria-label with tool count', () => {
    mountGroup()
    expect(wrapper.find('[role="group"]').attributes('aria-label')).toBe('Used 2 tools')
  })

  it('header button has aria-expanded attribute', () => {
    mountGroup({ expanded: false })
    expect(wrapper.find('.tool-group__header').attributes('aria-expanded')).toBe('false')
  })

  it('header aria-expanded is true when expanded', () => {
    mountGroup({ expanded: true })
    expect(wrapper.find('.tool-group__header').attributes('aria-expanded')).toBe('true')
  })
})
