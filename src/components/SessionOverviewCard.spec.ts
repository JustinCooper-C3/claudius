import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SessionMeta } from '@/types/browser'
import { makeSession } from '@/test/factories'

import SessionOverviewCard from './SessionOverviewCard.vue'

// Read the raw SFC source once for the no-hard-coded-colors audit (R-001.12).
// Vue test-utils does not inject scoped styles into JSDOM, so we
// regression-guard against the source directly. Resolved relative to the
// project root (vitest runs with cwd = project root).
const cardSfcSource = readFileSync(
  resolve(process.cwd(), 'src/components/SessionOverviewCard.vue'),
  'utf8',
)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build a SessionMeta where explicit `null` overrides survive. The factory's
 * `??` defaults swallow explicit nulls (e.g., `makeSession({ model: null })`
 * still yields 'claude-sonnet-4'), so null-matrix cases must spread over a
 * fully built session instead of passing nulls into the factory.
 */
function sessionWith(overrides: Partial<SessionMeta> = {}): SessionMeta {
  return { ...makeSession(), ...overrides }
}

/** A session carrying only required fields: every nullable field is null
 *  and every count is zero (the design's all-nulls minimal row). */
function minimalSession(): SessionMeta {
  return sessionWith({
    id: 'sess-minimal',
    first_timestamp: null,
    last_timestamp: null,
    last_prompt: null,
    model: null,
    git_branch: null,
    custom_title: null,
    message_count: 0,
    user_message_count: 0,
    assistant_message_count: 0,
    total_input_tokens: 0,
    total_output_tokens: 0,
    total_cost_usd: null,
    todo_done_count: null,
    todo_total_count: null,
    todo_current_task: null,
  })
}

interface MountOverrides {
  sessionMeta?: SessionMeta
  projectName?: string
  projectPath?: string
  lensLabel?: string | null
}

describe('SessionOverviewCard', () => {
  let wrapper: VueWrapper

  afterEach(() => {
    wrapper?.unmount()
  })

  function mountCard(overrides: MountOverrides = {}) {
    wrapper = mount(SessionOverviewCard, {
      props: {
        sessionMeta: overrides.sessionMeta ?? makeSession(),
        projectName: overrides.projectName ?? 'claudius',
        projectPath: overrides.projectPath ?? 'C:/dev/claudius',
        lensLabel: 'lensLabel' in overrides ? (overrides.lensLabel ?? null) : null,
      },
      attachTo: document.body,
    })
    return wrapper
  }

  /** Rows 2 and 3 in template order: [identity, progress]. */
  function rows() {
    return wrapper.findAll('.session-overview__row')
  }

  function segmentTexts(rowIndex: number): string[] {
    const row = rows()[rowIndex]
    if (row === undefined) throw new Error(`row ${rowIndex} not rendered`)
    return row.findAll('.session-overview__segment').map((s) => s.text())
  }

  // -------------------------------------------------------------------------
  // Title fallback chain (R-001.2)
  // -------------------------------------------------------------------------

  describe('title fallback chain', () => {
    it('renders custom_title when present', () => {
      mountCard({
        sessionMeta: sessionWith({ custom_title: 'Fix auth token refresh', last_prompt: 'hello' }),
      })
      expect(wrapper.find('.session-overview__title').text()).toBe('Fix auth token refresh')
    })

    it('falls back to last_prompt when custom_title is null', () => {
      mountCard({
        sessionMeta: sessionWith({ custom_title: null, last_prompt: 'implement feature' }),
      })
      expect(wrapper.find('.session-overview__title').text()).toBe('implement feature')
    })

    it('falls back to the session id when custom_title and last_prompt are null', () => {
      mountCard({
        sessionMeta: sessionWith({ id: 'sess-abc', custom_title: null, last_prompt: null }),
      })
      expect(wrapper.find('.session-overview__title').text()).toBe('sess-abc')
    })

    it('treats empty strings as missing at every step of the chain', () => {
      mountCard({
        sessionMeta: sessionWith({ custom_title: '', last_prompt: 'from the prompt' }),
      })
      expect(wrapper.find('.session-overview__title').text()).toBe('from the prompt')
      wrapper.unmount()

      mountCard({
        sessionMeta: sessionWith({ id: 'sess-xyz', custom_title: '', last_prompt: '' }),
      })
      expect(wrapper.find('.session-overview__title').text()).toBe('sess-xyz')
    })

    it('caps the title tooltip at 300 chars for a multi-KB prompt', () => {
      const hugePrompt = 'p'.repeat(4096)
      mountCard({
        sessionMeta: sessionWith({ custom_title: null, last_prompt: hugePrompt }),
      })
      const tooltip = wrapper.find('.session-overview__title').attributes('title')
      expect(tooltip).toBe(hugePrompt.slice(0, 300))
      expect(tooltip).toHaveLength(300)
    })

    it('carries the full text in the tooltip when under the cap', () => {
      mountCard({ sessionMeta: sessionWith({ custom_title: 'Short title' }) })
      expect(wrapper.find('.session-overview__title').attributes('title')).toBe('Short title')
    })
  })

  // -------------------------------------------------------------------------
  // Chips: lens and git branch (R-001.4, R-001.5)
  // -------------------------------------------------------------------------

  describe('chips', () => {
    it('renders the lens chip when lensLabel is non-null and hides it when null', () => {
      mountCard({ lensLabel: 'work-acct' })
      expect(wrapper.find('.session-overview__lens').text()).toBe('work-acct')
      wrapper.unmount()

      mountCard({ lensLabel: null })
      expect(wrapper.find('.session-overview__lens').exists()).toBe(false)
    })

    it('renders the branch chip when git_branch is non-null and hides it when null', () => {
      mountCard({ sessionMeta: sessionWith({ git_branch: 'feat/auth-retry' }) })
      expect(wrapper.find('.session-overview__branch').text()).toBe('feat/auth-retry')
      wrapper.unmount()

      mountCard({ sessionMeta: sessionWith({ git_branch: null }) })
      expect(wrapper.find('.session-overview__branch').exists()).toBe(false)
    })

    it('omits the chips container entirely when both lens and branch are absent', () => {
      mountCard({ sessionMeta: sessionWith({ git_branch: null }), lensLabel: null })
      expect(wrapper.find('.session-overview__chips').exists()).toBe(false)
    })
  })

  // -------------------------------------------------------------------------
  // Row 2: identity and freshness (R-001.3, R-001.6, R-001.7)
  // -------------------------------------------------------------------------

  describe('identity row', () => {
    it('always renders projectPath as the first segment with projectName as its tooltip', () => {
      mountCard({ projectName: 'My Project', projectPath: '~/dev/claudius' })
      const first = rows()[0]?.findAll('.session-overview__segment')[0]
      expect(first?.text()).toBe('~/dev/claudius')
      expect(first?.attributes('title')).toBe('My Project')
    })

    it('renders the model segment when non-null and omits it when null', () => {
      mountCard({ sessionMeta: sessionWith({ model: 'claude-sonnet-4' }) })
      expect(segmentTexts(0)).toContain('claude-sonnet-4')
      wrapper.unmount()

      mountCard({ sessionMeta: sessionWith({ model: null }) })
      expect(segmentTexts(0)).not.toContain('claude-sonnet-4')
    })

    describe('timestamps (frozen clock)', () => {
      beforeEach(() => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date('2026-06-12T12:00:00Z'))
      })

      afterEach(() => {
        vi.useRealTimers()
      })

      it('renders the suffixed last-activity age from last_timestamp', () => {
        mountCard({
          sessionMeta: sessionWith({ last_timestamp: '2026-06-12T10:00:00Z' }),
        })
        expect(segmentTexts(0)).toContain('2h ago')
      })

      it('renders the active span between first and last timestamps', () => {
        mountCard({
          sessionMeta: sessionWith({
            first_timestamp: '2026-06-09T10:00:00Z',
            last_timestamp: '2026-06-12T10:00:00Z',
          }),
        })
        expect(segmentTexts(0)).toContain('active 3d')
      })

      it('omits the age segment when last_timestamp is null', () => {
        mountCard({ sessionMeta: sessionWith({ last_timestamp: null }) })
        expect(segmentTexts(0).some((t) => t.endsWith('ago'))).toBe(false)
      })

      it('omits the span segment when either timestamp is null', () => {
        mountCard({
          sessionMeta: sessionWith({
            first_timestamp: null,
            last_timestamp: '2026-06-12T10:00:00Z',
          }),
        })
        expect(segmentTexts(0).some((t) => t.startsWith('active'))).toBe(false)
        wrapper.unmount()

        mountCard({
          sessionMeta: sessionWith({
            first_timestamp: '2026-06-09T10:00:00Z',
            last_timestamp: null,
          }),
        })
        expect(segmentTexts(0).some((t) => t.startsWith('active'))).toBe(false)
      })
    })
  })

  // -------------------------------------------------------------------------
  // Row 3: progress (R-001.8, R-001.9, R-001.10)
  // -------------------------------------------------------------------------

  describe('progress row', () => {
    it('always renders the message counts with the user/assistant split', () => {
      mountCard({
        sessionMeta: sessionWith({
          message_count: 42,
          user_message_count: 18,
          assistant_message_count: 24,
        }),
      })
      expect(segmentTexts(1)).toContain('42 msgs (18 you / 24 claude)')
    })

    it('keeps the counts segment coherent for a zero-message session', () => {
      mountCard({
        sessionMeta: sessionWith({
          message_count: 0,
          user_message_count: 0,
          assistant_message_count: 0,
        }),
      })
      expect(segmentTexts(1)).toContain('0 msgs (0 you / 0 claude)')
    })

    it('renders compact token totals via formatTokens', () => {
      mountCard({
        sessionMeta: sessionWith({ total_input_tokens: 310_000, total_output_tokens: 12_000 }),
      })
      expect(segmentTexts(1)).toContain('310.0k in / 12.0k out')
    })

    it('omits the token segment only when both totals are zero', () => {
      mountCard({
        sessionMeta: sessionWith({ total_input_tokens: 0, total_output_tokens: 0 }),
      })
      expect(segmentTexts(1).some((t) => t.includes(' in / '))).toBe(false)
      wrapper.unmount()

      mountCard({
        sessionMeta: sessionWith({ total_input_tokens: 0, total_output_tokens: 500 }),
      })
      expect(segmentTexts(1)).toContain('0 in / 500 out')
    })

    it('omits the todo segment when todo_total_count is null or zero', () => {
      mountCard({ sessionMeta: sessionWith({ todo_total_count: null }) })
      expect(segmentTexts(1).some((t) => t.includes('todos'))).toBe(false)
      wrapper.unmount()

      mountCard({ sessionMeta: sessionWith({ todo_total_count: 0, todo_done_count: 0 }) })
      expect(segmentTexts(1).some((t) => t.includes('todos'))).toBe(false)
    })

    it('renders todo counts without a task suffix when todo_current_task is null', () => {
      mountCard({
        sessionMeta: sessionWith({
          todo_done_count: 4,
          todo_total_count: 6,
          todo_current_task: null,
        }),
      })
      expect(segmentTexts(1)).toContain('4/6 todos')
    })

    it('renders the current task with its full text in the segment tooltip', () => {
      mountCard({
        sessionMeta: sessionWith({
          todo_done_count: 4,
          todo_total_count: 6,
          todo_current_task: 'fix the failing tests',
        }),
      })
      const row = rows()[1]
      const todoSegment = row
        ?.findAll('.session-overview__segment')
        .find((s) => s.text().includes('todos'))
      expect(todoSegment?.text()).toBe('4/6 todos: fix the failing tests')
      expect(todoSegment?.attributes('title')).toBe('fix the failing tests')
    })

    it('defaults a null todo_done_count to 0 when a total is present', () => {
      mountCard({
        sessionMeta: sessionWith({
          todo_done_count: null,
          todo_total_count: 6,
          todo_current_task: null,
        }),
      })
      expect(segmentTexts(1)).toContain('0/6 todos')
    })
  })

  // -------------------------------------------------------------------------
  // Segment separators (R-001.13)
  // -------------------------------------------------------------------------

  describe('segment separators', () => {
    it('renders exactly one aria-hidden dot between adjacent segments', () => {
      mountCard({
        sessionMeta: sessionWith({
          model: 'claude-sonnet-4',
          first_timestamp: '2026-01-01T00:00:00Z',
          last_timestamp: '2026-01-02T00:00:00Z',
        }),
      })
      for (const row of rows()) {
        const segments = row.findAll('.session-overview__segment')
        const dots = row.findAll('.session-overview__dot')
        expect(dots).toHaveLength(segments.length - 1)
        for (const dot of dots) {
          expect(dot.attributes('aria-hidden')).toBe('true')
        }
      }
    })

    it('never leaves dangling dots when fields collapse', () => {
      mountCard({ sessionMeta: minimalSession() })
      for (const row of rows()) {
        // Each minimal row has a single segment and therefore zero dots.
        expect(row.findAll('.session-overview__segment')).toHaveLength(1)
        expect(row.findAll('.session-overview__dot')).toHaveLength(0)
        const text = row.text().trim()
        expect(text.startsWith('·')).toBe(false)
        expect(text.endsWith('·')).toBe(false)
      }
    })
  })

  // -------------------------------------------------------------------------
  // Null matrix: minimal session (R-001.13)
  // -------------------------------------------------------------------------

  it('renders a coherent card for a session with only required fields', () => {
    mountCard({
      sessionMeta: minimalSession(),
      projectName: 'proj-1',
      projectPath: '/home/user/proj-1',
    })
    // Title falls all the way to the id.
    expect(wrapper.find('.session-overview__title').text()).toBe('sess-minimal')
    // No chips at all.
    expect(wrapper.find('.session-overview__chips').exists()).toBe(false)
    // Identity row is the path alone; progress row is the counts alone.
    expect(segmentTexts(0)).toEqual(['/home/user/proj-1'])
    expect(segmentTexts(1)).toEqual(['0 msgs (0 you / 0 claude)'])
    // The primary action still renders.
    expect(wrapper.find('.session-overview__resume').exists()).toBe(true)
  })

  // -------------------------------------------------------------------------
  // Cost is never rendered (R-001.11)
  // -------------------------------------------------------------------------

  it('never renders cost text even when sessionMeta carries total_cost_usd', () => {
    mountCard({ sessionMeta: sessionWith({ total_cost_usd: 12.34 }) })
    expect(wrapper.text()).not.toContain('$')
    expect(wrapper.text()).not.toContain('12.34')
    expect(wrapper.text().toLowerCase()).not.toContain('cost')
    expect(wrapper.html()).not.toContain('12.34')
  })

  // -------------------------------------------------------------------------
  // Resume action (R-002.1, R-002.6)
  // -------------------------------------------------------------------------

  describe('resume action', () => {
    it('emits resume once on click', async () => {
      mountCard()
      await wrapper.find('.session-overview__resume').trigger('click')
      expect(wrapper.emitted('resume')).toHaveLength(1)
    })

    it('is a semantic native button so Enter/Space activation emits resume', async () => {
      mountCard()
      const button = wrapper.find('.session-overview__resume')
      expect(button.element.tagName).toBe('BUTTON')
      expect(button.attributes('type')).toBe('button')
      // Native buttons translate Enter on the focused element into a click
      // activation. JSDOM does not run that UA default for synthetic
      // keydowns, so simulate the activation click the browser dispatches.
      const el = button.element as HTMLButtonElement
      el.focus()
      expect(document.activeElement).toBe(el)
      el.click()
      await wrapper.vm.$nextTick()
      expect(wrapper.emitted('resume')).toHaveLength(1)
    })

    it('carries the prominence class, pinned label, and action tooltip', () => {
      mountCard()
      const button = wrapper.find('.session-overview__resume')
      expect(button.classes()).toContain('session-overview__resume')
      expect(button.text()).toBe('Resume in new split')
      expect(button.attributes('title')).toBe(
        'Resume this session in a new terminal split (claude --resume)',
      )
    })
  })

  // -------------------------------------------------------------------------
  // Aria structure (R-004.1, R-004.2)
  // -------------------------------------------------------------------------

  describe('aria structure', () => {
    it('roots the card in a section with an accessible label', () => {
      mountCard()
      const section = wrapper.find('section.session-overview')
      expect(section.exists()).toBe(true)
      expect(section.attributes('aria-label')).toBe('Session overview')
    })

    it('renders the title as a real h2 heading', () => {
      mountCard({ sessionMeta: sessionWith({ custom_title: 'Heading check' }) })
      const heading = wrapper.find('h2.session-overview__title')
      expect(heading.exists()).toBe(true)
      expect(heading.text()).toBe('Heading check')
    })

    it('keeps the resume button as the only interactive element', () => {
      mountCard({ lensLabel: 'work-acct' })
      const interactive = wrapper.findAll('button, a, input, select, textarea, [tabindex]')
      expect(interactive).toHaveLength(1)
      expect(interactive[0]?.classes()).toContain('session-overview__resume')
    })
  })

  // -------------------------------------------------------------------------
  // Styling tokens (R-001.12, source-level assertion)
  // -------------------------------------------------------------------------

  it('contains no hard-coded color values in the SFC source', () => {
    // Hex colors like #fff / #ffffff anywhere in the SFC.
    expect(cardSfcSource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    // rgb()/rgba()/hsl()/hsla() literals.
    expect(cardSfcSource).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\s*\(/)
    // The component never reads the cost field either (R-001.11).
    expect(cardSfcSource).not.toContain('total_cost_usd')
  })
})
