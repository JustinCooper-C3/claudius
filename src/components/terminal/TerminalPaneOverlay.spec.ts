import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'

import TerminalPaneOverlay from './TerminalPaneOverlay.vue'

import type { PaneStatus } from '@/types/terminal'

// Pure presentational component: no IPC, no xterm, no store. Mounted as-is.

function mountOverlay(
  props: Partial<{
    status: PaneStatus
    projectName: string
    projectPath: string
    configDir: string | null
    cwdMissing: boolean
    exitCode: number | null
    errorMessage: string | null
  }> = {},
  attachTo?: HTMLElement,
) {
  return mount(TerminalPaneOverlay, {
    props: {
      status: 'placeholder' as PaneStatus,
      projectName: 'claudius',
      projectPath: 'C:/dev/claudius',
      ...props,
    },
    attachTo,
  })
}

function buttonByText(wrapper: ReturnType<typeof mountOverlay>, text: string) {
  const button = wrapper.findAll('button').find((b) => b.text() === text)
  if (button === undefined) throw new Error(`no "${text}" button rendered`)
  return button
}

describe('TerminalPaneOverlay', () => {
  // -- Placeholder (R-006.2) -------------------------------------------------

  it('placeholder shows the binding (project, cwd, lens) and emits start (R-006.2)', async () => {
    const wrapper = mountOverlay({ status: 'placeholder', configDir: 'C:/lenses/claude-dev' })

    expect(wrapper.text()).toContain('claudius')
    expect(wrapper.text()).toContain('C:/dev/claudius')
    expect(wrapper.text()).toContain('lens claude-dev')

    await buttonByText(wrapper, 'Start').trigger('click')
    expect(wrapper.emitted('start')).toHaveLength(1)
  })

  it('placeholder hides the lens line for the default config dir', () => {
    const wrapper = mountOverlay({ status: 'placeholder', configDir: null })
    expect(wrapper.text()).not.toContain('lens')
  })

  it('placeholder with cwdMissing warns about the path but keeps Start enabled (R-006.3)', () => {
    const wrapper = mountOverlay({ status: 'placeholder', cwdMissing: true })

    expect(wrapper.text()).toContain('directory not found: C:/dev/claudius')
    const start = buttonByText(wrapper, 'Start')
    expect(start.attributes('disabled')).toBeUndefined()
  })

  // -- Spawning ----------------------------------------------------------------

  it('spawning shows a progress hint with aria-busy', () => {
    const wrapper = mountOverlay({ status: 'spawning' })

    expect(wrapper.text()).toContain('starting claude in claudius')
    expect(wrapper.find('[aria-busy="true"]').exists()).toBe(true)
  })

  // -- Exited (R-007.1) --------------------------------------------------------

  it('exited shows the exit code over a footer strip and emits respawn/close (R-007.1)', async () => {
    const wrapper = mountOverlay({ status: 'exited', exitCode: 2 })

    expect(wrapper.text()).toContain('exited (code 2)')
    expect(wrapper.find('.pane-overlay--strip').exists()).toBe(true)

    await buttonByText(wrapper, 'Respawn').trigger('click')
    await buttonByText(wrapper, 'Close').trigger('click')
    expect(wrapper.emitted('respawn')).toHaveLength(1)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('exited with a null code reads signal/unknown', () => {
    const wrapper = mountOverlay({ status: 'exited', exitCode: null })
    expect(wrapper.text()).toContain('exited (signal/unknown)')
  })

  // -- Error (R-003.5) ---------------------------------------------------------

  it('error shows the typed IPC message and emits retry/close (R-003.5)', async () => {
    const wrapper = mountOverlay({
      status: 'error',
      errorMessage: 'PTY spawn failed: cwd does not exist',
    })

    expect(wrapper.text()).toContain('failed to start')
    expect(wrapper.text()).toContain('PTY spawn failed: cwd does not exist')

    await buttonByText(wrapper, 'Retry').trigger('click')
    await buttonByText(wrapper, 'Close').trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  // -- Keyboard reachability (R-007.4) ----------------------------------------

  it('focusPrimary moves DOM focus to the state primary action; affordances are real buttons (R-007.4)', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    try {
      const placeholder = mountOverlay({ status: 'placeholder' }, host)
      placeholder.vm.focusPrimary()
      expect(document.activeElement).toBe(buttonByText(placeholder, 'Start').element)
      placeholder.unmount()

      const exited = mountOverlay({ status: 'exited', exitCode: 0 }, host)
      exited.vm.focusPrimary()
      expect(document.activeElement).toBe(buttonByText(exited, 'Respawn').element)
      // Every affordance is a type="button" in natural tab order.
      for (const button of exited.findAll('button')) {
        expect(button.attributes('type')).toBe('button')
        expect(button.attributes('tabindex')).toBeUndefined()
      }
      exited.unmount()
    } finally {
      host.remove()
    }
  })
})
