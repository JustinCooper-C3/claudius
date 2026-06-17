import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import TurnSummary from './TurnSummary.vue'

describe('TurnSummary', () => {
  let wrapper: ReturnType<typeof mount>

  afterEach(() => {
    wrapper?.unmount()
  })

  function mountSummary(
    props: Partial<{
      summary: string
      hasFailures: boolean
      failureCount: number
      allExpanded: boolean
    }> = {},
  ) {
    wrapper = mount(TurnSummary, {
      props: {
        summary: props.summary ?? 'Read 3 files, edited 1 file',
        hasFailures: props.hasFailures ?? false,
        failureCount: props.failureCount ?? 0,
        allExpanded: props.allExpanded ?? false,
      },
    })
    return wrapper
  }

  it('renders summary text with dot separators', () => {
    mountSummary({ summary: 'Read 3 files, edited 1 file' })
    const stats = wrapper.findAll('.turn-summary__stat')
    expect(stats.length).toBeGreaterThanOrEqual(2)
    expect(wrapper.text()).toContain('Read 3 files')
    expect(wrapper.text()).toContain('edited 1 file')
    // Dot separators between stats
    expect(wrapper.findAll('.turn-summary__dot').length).toBe(1)
  })

  it('shows failure badge when hasFailures is true', () => {
    mountSummary({ hasFailures: true, failureCount: 2 })
    expect(wrapper.find('.turn-summary__failures').exists()).toBe(true)
    expect(wrapper.find('.turn-summary__failures').text()).toContain('2 failed')
  })

  it('does not show failure badge when hasFailures is false', () => {
    mountSummary({ hasFailures: false })
    expect(wrapper.find('.turn-summary__failures').exists()).toBe(false)
  })

  it('toggle button shows "Expand all" when allExpanded is false', () => {
    mountSummary({ allExpanded: false })
    expect(wrapper.find('.turn-summary__expand-btn').text()).toBe('Expand all')
  })

  it('toggle button shows "Collapse all" when allExpanded is true', () => {
    mountSummary({ allExpanded: true })
    expect(wrapper.find('.turn-summary__expand-btn').text()).toBe('Collapse all')
  })

  it('toggle button emits toggle-all on click', async () => {
    mountSummary()
    await wrapper.find('.turn-summary__expand-btn').trigger('click')
    expect(wrapper.emitted('toggle-all')).toHaveLength(1)
  })

  it('aria-label is "Expand all details" when collapsed', () => {
    mountSummary({ allExpanded: false })
    expect(wrapper.find('.turn-summary__expand-btn').attributes('aria-label')).toBe(
      'Expand all details',
    )
  })

  it('aria-label is "Collapse all details" when expanded', () => {
    mountSummary({ allExpanded: true })
    expect(wrapper.find('.turn-summary__expand-btn').attributes('aria-label')).toBe(
      'Collapse all details',
    )
  })
})
