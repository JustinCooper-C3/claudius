import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

import TodoChip from './TodoChip.vue'

describe('TodoChip', () => {
  let wrapper: VueWrapper

  afterEach(() => {
    wrapper?.unmount()
  })

  function mountChip(props: {
    doneCount: number
    totalCount: number
    progressPercent: number
    currentTaskName: string | null
    allComplete: boolean
  }) {
    wrapper = mount(TodoChip, { props })
    return wrapper
  }

  const defaultProps = {
    doneCount: 2,
    totalCount: 6,
    progressPercent: 33,
    currentTaskName: 'Implement feature X',
    allComplete: false,
  }

  it('renders counter text "2/6" when doneCount=2, totalCount=6', () => {
    mountChip(defaultProps)
    const count = wrapper.find('.todo-chip__count')
    expect(count.text()).toBe('2/6')
  })

  it('renders progress bar fill at 33% width when progressPercent=33', () => {
    mountChip(defaultProps)
    const fill = wrapper.find('.todo-chip__progress-fill')
    expect(fill.attributes('style')).toContain('width: 33%')
  })

  it('shows current task name matching the prop', () => {
    mountChip(defaultProps)
    const task = wrapper.find('.todo-chip__task')
    expect(task.text()).toBe('Implement feature X')
  })

  it('shows "All tasks complete" and success styling when allComplete=true', () => {
    mountChip({
      ...defaultProps,
      doneCount: 6,
      totalCount: 6,
      progressPercent: 100,
      currentTaskName: null,
      allComplete: true,
    })
    const task = wrapper.find('.todo-chip__task')
    expect(task.text()).toBe('All tasks complete')

    const button = wrapper.find('.todo-chip')
    expect(button.classes()).toContain('todo-chip--complete')
  })

  it('emits click event when clicked', async () => {
    mountChip(defaultProps)
    await wrapper.find('.todo-chip').trigger('click')
    expect(wrapper.emitted('click')).toHaveLength(1)
  })

  it('renders without errors when given valid props', () => {
    const w = mountChip(defaultProps)
    expect(w.find('.todo-chip').exists()).toBe(true)
    expect(w.find('.todo-chip__icon').exists()).toBe(true)
    expect(w.find('.todo-chip__count').exists()).toBe(true)
    expect(w.find('.todo-chip__progress').exists()).toBe(true)
    expect(w.find('.todo-chip__progress-fill').exists()).toBe(true)
    expect(w.find('.todo-chip__task').exists()).toBe(true)
  })
})
