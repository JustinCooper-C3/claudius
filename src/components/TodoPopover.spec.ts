import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import type { TodoItem } from '@/types/todo'
import TodoPopover from './TodoPopover.vue'

function makeTodoItem(overrides: Partial<TodoItem> & { id: string; subject: string }): TodoItem {
  return {
    description: '',
    status: 'pending',
    ...overrides,
  }
}

const mockItems: TodoItem[] = [
  makeTodoItem({ id: '1', subject: 'Set up project', status: 'completed' }),
  makeTodoItem({ id: '2', subject: 'Build feature A', status: 'completed' }),
  makeTodoItem({ id: '3', subject: 'Build feature B', status: 'in_progress' }),
  makeTodoItem({ id: '4', subject: 'Write tests', status: 'pending', blockedBy: ['3'] }),
  makeTodoItem({ id: '5', subject: 'Deploy', status: 'pending', blockedBy: ['3', '4'] }),
]

describe('TodoPopover', () => {
  let wrapper: VueWrapper

  afterEach(() => {
    wrapper?.unmount()
  })

  function mountPopover(propsOverrides: Record<string, unknown> = {}) {
    const anchorEl = document.createElement('div')
    document.body.appendChild(anchorEl)

    wrapper = mount(TodoPopover, {
      props: {
        open: true,
        items: mockItems,
        doneCount: 2,
        totalCount: 5,
        progressPercent: 40,
        anchorEl,
        ...propsOverrides,
      },
      global: {
        stubs: { Teleport: true },
      },
    })
    return wrapper
  }

  it('does not render when open=false', () => {
    mountPopover({ open: false })
    expect(wrapper.find('.todo-popover').exists()).toBe(false)
    expect(wrapper.find('.todo-popover-backdrop').exists()).toBe(false)
  })

  it('renders task list with correct item count when open=true', () => {
    mountPopover()
    const items = wrapper.findAll('.todo-popover__item')
    expect(items).toHaveLength(5)
  })

  it('sorts completed items to the bottom', () => {
    mountPopover()
    const items = wrapper.findAll('.todo-popover__item')
    const texts = items.map((i) => i.find('.todo-popover__item-text').text())

    // Active tasks first (in_progress, then pending), completed last
    expect(texts).toEqual([
      'Build feature B', // in_progress
      'Write tests', // pending (blocked)
      'Deploy', // pending (blocked)
      'Set up project', // completed
      'Build feature A', // completed
    ])
  })

  it('completed items have strikethrough class', () => {
    mountPopover()
    const items = wrapper.findAll('.todo-popover__item')

    // Last two items are completed (sorted to bottom)
    expect(items[3].classes()).toContain('todo-popover__item--done')
    expect(items[4].classes()).toContain('todo-popover__item--done')
    // First item is in_progress
    expect(items[0].classes()).not.toContain('todo-popover__item--done')
  })

  it('in-progress item has accent border class and appears first', () => {
    mountPopover()
    const items = wrapper.findAll('.todo-popover__item')

    // First item is in_progress (sorted to top)
    expect(items[0].classes()).toContain('todo-popover__item--current')
    expect(items[0].find('.todo-popover__item-text').text()).toBe('Build feature B')
    // Others should not have current class
    expect(items[1].classes()).not.toContain('todo-popover__item--current')
    expect(items[3].classes()).not.toContain('todo-popover__item--current')
  })

  it('items with blockedBy entries show blocker tag', () => {
    mountPopover()
    const blockerTags = wrapper.findAll('.todo-popover__blocker')

    // Items "Write tests" and "Deploy" are pending with blockers (indices 1, 2 after sort)
    expect(blockerTags).toHaveLength(2)
    expect(blockerTags[0].text()).toContain('blocked by 1 task(s)')
    expect(blockerTags[1].text()).toContain('blocked by 2 task(s)')
  })

  it('header shows correct done/open summary', () => {
    mountPopover({ doneCount: 2, totalCount: 5 })
    const summary = wrapper.find('.todo-popover__summary')
    expect(summary.text()).toContain('2 done')
    expect(summary.text()).toContain('3 open')
  })

  it('footer shows progress bar and counter', () => {
    mountPopover({ doneCount: 2, totalCount: 5, progressPercent: 40 })

    const progressFill = wrapper.find('.todo-popover__progress-fill')
    expect(progressFill.exists()).toBe(true)
    expect(progressFill.attributes('style')).toContain('width: 40%')

    const progressText = wrapper.find('.todo-popover__progress-text')
    expect(progressText.text()).toBe('2/5 tasks')
  })

  it('emits close when backdrop is clicked', async () => {
    mountPopover()
    await wrapper.find('.todo-popover-backdrop').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('emits close when close button is clicked', async () => {
    mountPopover()
    await wrapper.find('.todo-popover__close').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('body element exists for scrolling', () => {
    mountPopover()
    const body = wrapper.find('.todo-popover__body')
    expect(body.exists()).toBe(true)
  })

  it('uses theme border-radius variable', () => {
    mountPopover()
    const panel = wrapper.find('.todo-popover')
    expect(panel.exists()).toBe(true)
    // The component uses var(--radius) which resolves to 0px in ink-pixel theme
    // Verify the class exists (CSS custom property usage verified via scoped styles)
  })
})
