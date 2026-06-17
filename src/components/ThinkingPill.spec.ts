import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { makeThinkingBlock } from '@/test/factories'
import ThinkingPill from './ThinkingPill.vue'

describe('ThinkingPill', () => {
  let wrapper: ReturnType<typeof mount>

  afterEach(() => {
    wrapper?.unmount()
  })

  function mountPill(content = 'Let me think about this...', expanded = false) {
    const block = makeThinkingBlock({ content })
    wrapper = mount(ThinkingPill, { props: { block, expanded } })
    return wrapper
  }

  it('renders "Thinking" with formatted char count', () => {
    mountPill('a'.repeat(12345))
    const text = wrapper.find('.thinking-pill').text()
    expect(text).toContain('Thinking')
    // 12,345 with locale formatting (at minimum the digits)
    expect(text).toMatch(/12[,.]?345/)
    expect(text).toContain('chars')
  })

  it('emits update:expanded when clicked', async () => {
    mountPill('thinking content', false)
    await wrapper.find('.thinking-pill').trigger('click')
    expect(wrapper.emitted('update:expanded')).toEqual([[true]])
  })

  it('emits update:expanded with false when expanded pill is clicked', async () => {
    mountPill('thinking content', true)
    await wrapper.find('.thinking-pill').trigger('click')
    expect(wrapper.emitted('update:expanded')).toEqual([[false]])
  })

  it('hides content when expanded is false (v-if)', () => {
    mountPill('thinking content', false)
    expect(wrapper.find('[role="region"]').exists()).toBe(false)
  })

  it('shows content when expanded is true', () => {
    mountPill('thinking content here', true)
    const region = wrapper.find('[role="region"]')
    expect(region.exists()).toBe(true)
    expect(region.text()).toContain('thinking content here')
  })

  it('has aria-expanded attribute that reflects state', () => {
    mountPill('test', false)
    expect(wrapper.find('button').attributes('aria-expanded')).toBe('false')
  })

  it('has aria-expanded="true" when expanded', () => {
    mountPill('test', true)
    expect(wrapper.find('button').attributes('aria-expanded')).toBe('true')
  })

  it('has aria-controls pointing to content region ID', () => {
    mountPill('test', true)
    const btn = wrapper.find('button')
    const controlsId = btn.attributes('aria-controls')
    expect(controlsId).toBeTruthy()
    expect(wrapper.find(`#${controlsId}`).exists()).toBe(true)
  })
})
