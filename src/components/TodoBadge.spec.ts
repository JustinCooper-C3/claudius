import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import type { ToolUseBlock } from '@/types/chat'
import TodoBadge from './TodoBadge.vue'

function makeToolBlock(toolName: string, input: unknown = {}, toolId = 'tool-001'): ToolUseBlock {
  return { type: 'tool-use', toolName, toolId, input, result: null }
}

describe('TodoBadge', () => {
  let wrapper: VueWrapper

  afterEach(() => {
    wrapper?.unmount()
  })

  function mountBadge(block: ToolUseBlock) {
    wrapper = mount(TodoBadge, { props: { block } })
    return wrapper
  }

  it('renders "TaskCreate — Fix login bug" for TaskCreate with subject', () => {
    mountBadge(
      makeToolBlock('TaskCreate', { subject: 'Fix login bug', description: 'Auth is broken' }),
    )
    expect(wrapper.find('.todo-badge__text').text()).toBe('TaskCreate \u2014 Fix login bug')
  })

  it('renders "TaskUpdate — Fix login bug → completed" when subject and status present', () => {
    mountBadge(
      makeToolBlock('TaskUpdate', { taskId: 't-1', subject: 'Fix login bug', status: 'completed' }),
    )
    expect(wrapper.find('.todo-badge__text').text()).toBe(
      'TaskUpdate \u2014 Fix login bug \u2192 completed',
    )
  })

  it('renders "TaskUpdate — → in_progress" when only status (no subject)', () => {
    mountBadge(makeToolBlock('TaskUpdate', { taskId: 't-1', status: 'in_progress' }))
    expect(wrapper.find('.todo-badge__text').text()).toBe('TaskUpdate \u2014 in_progress')
  })

  it('renders generic tool name for other task tools like TaskGet', () => {
    mountBadge(makeToolBlock('TaskGet', { taskId: 't-1' }))
    expect(wrapper.find('.todo-badge__text').text()).toBe('TaskGet')
  })

  it('falls back to tool name for malformed input', () => {
    mountBadge(makeToolBlock('TaskCreate', null))
    expect(wrapper.find('.todo-badge__text').text()).toBe('TaskCreate')
  })

  it('is not expandable (no details element)', () => {
    mountBadge(makeToolBlock('TaskCreate', { subject: 'Test' }))
    expect(wrapper.find('details').exists()).toBe(false)
  })
})
