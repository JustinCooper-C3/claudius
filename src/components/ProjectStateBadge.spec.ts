import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

import type { ProjectState } from '@/types/browser'
import ProjectStateBadge from './ProjectStateBadge.vue'

// Read the raw SFC source once so the a11y audit can inspect the <style>
// block. Vue test-utils does not inject scoped styles into JSDOM, so we
// regression-guard against the source directly. Resolved relative to the
// project root (vitest runs with cwd = project root).
const badgeSfcSource = readFileSync(
  resolve(process.cwd(), 'src/components/ProjectStateBadge.vue'),
  'utf8',
)
const badgeStyleBlock = (badgeSfcSource.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '').trim()

describe('ProjectStateBadge', () => {
  let wrapper: VueWrapper

  afterEach(() => {
    wrapper?.unmount()
  })

  function mountBadge(state: ProjectState) {
    wrapper = mount(ProjectStateBadge, { props: { state } })
    return wrapper
  }

  it('renders nothing for active state', () => {
    mountBadge('active')
    expect(wrapper.find('.project-state-badge').exists()).toBe(false)
    // The root is a comment/empty node when nothing renders
    expect(wrapper.text()).toBe('')
  })

  it('renders with "Offline" label and correct aria-label for offline', () => {
    mountBadge('offline')
    const badge = wrapper.find('.project-state-badge')
    expect(badge.exists()).toBe(true)
    expect(badge.classes()).toContain('project-state-badge--offline')
    expect(badge.find('.project-state-badge__label').text()).toBe('Offline')
    expect(badge.attributes('aria-label')).toBe('Offline: path unreachable')
    expect(badge.attributes('title')).toBe('Path unreachable — drive may be disconnected')
  })

  it('renders with "Stale" label and correct aria-label for stale', () => {
    mountBadge('stale')
    const badge = wrapper.find('.project-state-badge')
    expect(badge.exists()).toBe(true)
    expect(badge.classes()).toContain('project-state-badge--stale')
    expect(badge.find('.project-state-badge__label').text()).toBe('Stale')
    expect(badge.attributes('aria-label')).toBe('Stale: not seen in 30 or more days')
    expect(badge.attributes('title')).toBe('Not seen in 30+ days')
  })

  it('renders with "Archived" label and correct aria-label for archived', () => {
    mountBadge('archived')
    const badge = wrapper.find('.project-state-badge')
    expect(badge.exists()).toBe(true)
    expect(badge.classes()).toContain('project-state-badge--archived')
    expect(badge.find('.project-state-badge__label').text()).toBe('Archived')
    expect(badge.attributes('aria-label')).toBe('Archived: dismissed from default view')
    expect(badge.attributes('title')).toBe('Dismissed from default view')
  })

  it('is keyboard focusable when non-active (tabindex=0)', () => {
    for (const state of ['offline', 'stale', 'archived'] as const) {
      mountBadge(state)
      expect(wrapper.find('.project-state-badge').attributes('tabindex')).toBe('0')
      wrapper.unmount()
    }
  })

  it('has role="status" on the badge element', () => {
    for (const state of ['offline', 'stale', 'archived'] as const) {
      mountBadge(state)
      expect(wrapper.find('.project-state-badge').attributes('role')).toBe('status')
      wrapper.unmount()
    }
  })

  it('icon is aria-hidden so the label is the sole accessible name', () => {
    mountBadge('offline')
    expect(wrapper.find('.project-state-badge__icon').attributes('aria-hidden')).toBe('true')
  })

  it('exposes a data-state hook matching the variant', () => {
    mountBadge('stale')
    expect(wrapper.find('.project-state-badge').attributes('data-state')).toBe('stale')
  })

  // -------------------------------------------------------------------------
  // Accessibility audit (T-020) — regression guards aligned to
  // docs/standards/accessibility.md. These assertions cover role presence,
  // aria-label quality, decorative-icon handling, focus-ring token usage,
  // and semantic-color-token usage so future edits can't silently drop a11y.
  // -------------------------------------------------------------------------

  describe('accessibility audit', () => {
    const nonActiveStates = ['offline', 'stale', 'archived'] as const

    it('role="status" is present for each non-active state', () => {
      for (const state of nonActiveStates) {
        mountBadge(state)
        const badge = wrapper.find('.project-state-badge')
        expect(badge.exists()).toBe(true)
        expect(badge.attributes('role')).toBe('status')
        wrapper.unmount()
      }
    })

    it('aria-label is a non-empty string for each non-active state', () => {
      for (const state of nonActiveStates) {
        mountBadge(state)
        const ariaLabel = wrapper.find('.project-state-badge').attributes('aria-label')
        expect(typeof ariaLabel).toBe('string')
        expect(ariaLabel).toBeTruthy()
        expect((ariaLabel ?? '').trim().length).toBeGreaterThan(0)
        wrapper.unmount()
      }
    })

    it('aria-label contains the state label (case-insensitive)', () => {
      for (const state of nonActiveStates) {
        mountBadge(state)
        const ariaLabel = wrapper.find('.project-state-badge').attributes('aria-label') ?? ''
        expect(ariaLabel.toLowerCase()).toContain(state)
        wrapper.unmount()
      }
    })

    it('decorative icon has aria-hidden="true" for every non-active state', () => {
      for (const state of nonActiveStates) {
        mountBadge(state)
        const icon = wrapper.find('.project-state-badge__icon')
        expect(icon.exists()).toBe(true)
        expect(icon.attributes('aria-hidden')).toBe('true')
        wrapper.unmount()
      }
    })

    it('badge is keyboard focusable so the focus-visible ring can render', () => {
      // The focus-visible ring is declared in the component's scoped styles
      // via `:focus-visible { outline: 2px solid var(--info); ... }`. scoped
      // style rules are not exposed to JSDOM, so we regression-guard the
      // precondition: the badge must be focusable (tabindex=0) for the focus
      // ring token to apply at runtime. Paired with the style block this
      // ensures keyboard users see a visible focus indicator.
      for (const state of nonActiveStates) {
        mountBadge(state)
        const badge = wrapper.find('.project-state-badge')
        expect(badge.attributes('tabindex')).toBe('0')
        // Base class carrying the :focus-visible rule must be present.
        expect(badge.classes()).toContain('project-state-badge')
        wrapper.unmount()
      }
    })

    it('uses semantic color CSS variables, not raw hex/rgb literals', () => {
      // Regression guard: if someone swaps the semantic tokens for raw colors
      // later, this test catches it. Vue test-utils does not inject scoped
      // styles into JSDOM, so we parse the SFC source directly.
      const semanticTokens = [
        '--info',
        '--warning',
        '--success',
        '--danger',
        '--accent',
        '--primary',
        '--text-default',
        '--text-secondary',
        '--text-muted',
      ]

      const css = badgeStyleBlock
      expect(
        css.length,
        'expected non-empty <style> block in ProjectStateBadge.vue',
      ).toBeGreaterThan(0)

      // Each variant block must reference at least one semantic token and
      // must NOT contain a raw hex color literal.
      const variantChecks: Array<{ variant: string; blockPattern: RegExp }> = [
        {
          variant: 'offline',
          blockPattern: /\.project-state-badge--offline\s*\{([^}]*)\}/,
        },
        {
          variant: 'stale',
          blockPattern: /\.project-state-badge--stale\s*\{([^}]*)\}/,
        },
        {
          variant: 'archived',
          blockPattern: /\.project-state-badge--archived\s*\{([^}]*)\}/,
        },
      ]

      for (const { variant, blockPattern } of variantChecks) {
        const match = css.match(blockPattern)
        expect(match, `expected style block for variant "${variant}"`).toBeTruthy()
        const block = match?.[1] ?? ''
        const usesSemanticToken = semanticTokens.some((token) => block.includes(token))
        expect(usesSemanticToken, `variant "${variant}" must use a semantic color token`).toBe(true)
        expect(
          /#[0-9a-fA-F]{3,8}\b/.test(block),
          `variant "${variant}" must not use raw hex colors`,
        ).toBe(false)
      }
    })

    it('focus-visible rule uses a semantic color token for the outline', () => {
      // Read from SFC source — see note above re: scoped styles + JSDOM.
      const css = badgeStyleBlock
      const focusBlock = css.match(/\.project-state-badge:focus-visible\s*\{([^}]*)\}/)
      expect(focusBlock, 'expected :focus-visible rule on badge').toBeTruthy()
      const block = focusBlock?.[1] ?? ''
      expect(block).toMatch(/outline:/)
      // Must use a semantic token (per accessibility.md focus ring guidance),
      // not a raw color literal.
      expect(/var\(--(info|primary|accent|warning|danger|success)\)/.test(block)).toBe(true)
      expect(/#[0-9a-fA-F]{3,8}\b/.test(block)).toBe(false)
    })
  })
})
