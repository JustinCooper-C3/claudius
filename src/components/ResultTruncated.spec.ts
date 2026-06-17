import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import ResultTruncated from './ResultTruncated.vue'

describe('ResultTruncated', () => {
  let wrapper: ReturnType<typeof mount>

  afterEach(() => {
    wrapper?.unmount()
  })

  const longText = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n')

  function mountResult(text = longText, lineCount = 20) {
    wrapper = mount(ResultTruncated, { props: { text, lineCount } })
    return wrapper
  }

  it('renders truncated view with gradient fade when text exceeds threshold', () => {
    mountResult()
    expect(wrapper.find('.result-truncated__fade').exists()).toBe(true)
    expect(wrapper.find('.result-truncated').classes()).not.toContain('expanded')
  })

  it('shows "Show all (N lines)" button with correct line count', () => {
    mountResult(longText, 20)
    const btn = wrapper.find('.result-truncated__toggle')
    expect(btn.exists()).toBe(true)
    expect(btn.text()).toBe('Show all (20 lines)')
  })

  it('click "Show all" expands full text and removes button', async () => {
    mountResult()
    await wrapper.find('.result-truncated__toggle').trigger('click')
    expect(wrapper.find('.result-truncated').classes()).toContain('expanded')
    expect(wrapper.find('.result-truncated__toggle').exists()).toBe(false)
    expect(wrapper.find('.result-truncated__fade').exists()).toBe(false)
  })

  it('expanded state is one-way (no collapse button after expanding)', async () => {
    mountResult()
    await wrapper.find('.result-truncated__toggle').trigger('click')
    // No button should exist to collapse
    expect(wrapper.findAll('button').length).toBe(0)
  })

  it('renders the full text content in a pre element', () => {
    mountResult()
    expect(wrapper.find('pre').text()).toBe(longText)
  })
})
