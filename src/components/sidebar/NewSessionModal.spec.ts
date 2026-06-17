import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref, nextTick } from 'vue'
import { createPinia } from 'pinia'

import NewSessionModal from './NewSessionModal.vue'

// ---------------------------------------------------------------------------
// Mock useNewSession composable at module level
// ---------------------------------------------------------------------------

const mockState = {
  isModalOpen: ref(false),
  currentStep: ref<'context' | 'codebase' | 'lens'>('context'),
  selectedContextId: ref<string | null>(null),
  selectedCodebaseId: ref<string | null>(null),
  selectedConfigDirPath: ref<string | null>(null),
  contextOptions: ref([
    { id: 'g1', name: 'Alpha', codebaseCount: 2, icon: null, initials: null },
    { id: 'g2', name: 'Beta Work', codebaseCount: 1, icon: 'heart', initials: null },
    { id: '__ungrouped__', name: 'Ungrouped', codebaseCount: 3, icon: null, initials: '..' },
  ]),
  codebaseOptions: ref([
    {
      id: 'cb1',
      displayName: 'my-project',
      path: '/home/user/my-project',
      sessionCount: 5,
      configDirs: [],
    },
    {
      id: 'cb2',
      displayName: 'other-project',
      path: '/home/user/other-project',
      sessionCount: 0,
      configDirs: [],
    },
  ]),
  lensOptions: ref([
    { path: '/config/a', slug: 'personal', accountUuid: 'acc-123', isDefault: true },
    { path: '/config/b', slug: 'work', accountUuid: 'acc-456', isDefault: false },
  ]),
}

const mockMethods = {
  openModal: vi.fn(),
  selectContext: vi.fn(),
  selectCodebase: vi.fn(),
  selectLens: vi.fn(),
  goBack: vi.fn(),
  closeModal: vi.fn(),
  confirmSelection: vi.fn(),
  createSession: vi.fn(),
  consumePending: vi.fn(),
  pendingSession: ref(null),
  _reset: vi.fn(),
}

vi.mock('@/composables/useNewSession', () => ({
  useNewSession: () => ({
    ...mockState,
    ...mockMethods,
  }),
}))

// Mock usePixelarticons
vi.mock('@/composables/usePixelarticons', () => ({
  usePixelarticons: () => ({
    getSvg: (name: string) => {
      if (name === 'heart') return '<svg data-icon="heart">heart</svg>'
      return null
    },
  }),
}))

// Mock useContentPanel
vi.mock('@/composables/useContentPanel', () => ({
  getSessionStatus: () => 'idle',
}))

// Mock Tauri event API
vi.mock('@tauri-apps/api/event', () => ({
  emit: vi.fn(),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

// Mock IPC modules
vi.mock('@/ipc/browser', () => ({
  invokeListProjects: vi.fn().mockResolvedValue({ version: 1, projects: {}, groups: {} }),
  invokeListSessions: vi.fn().mockResolvedValue([]),
  invokeLoadSession: vi.fn().mockResolvedValue([]),
  invokeReorderGroups: vi.fn(),
  invokeUpdateProjectGroup: vi.fn(),
  invokeUpdateProjectOrder: vi.fn(),
  invokeCreateGroup: vi.fn(),
  invokeRenameGroup: vi.fn(),
  invokeDeleteGroup: vi.fn(),
  invokeRenameProject: vi.fn(),
  invokeHideProject: vi.fn(),
  invokeBulkUpdateProjects: vi.fn(),
  invokeUpdateSortPreference: vi.fn(),
  invokeUpdateGroupAppearance: vi.fn(),
  onProjectsUpdated: vi.fn().mockResolvedValue(() => {}),
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mountModal() {
  return mount(NewSessionModal, {
    attachTo: document.body,
    global: {
      stubs: { Teleport: true },
      plugins: [createPinia()],
    },
  })
}

function resetMockState() {
  mockState.isModalOpen.value = false
  mockState.currentStep.value = 'context'
  mockState.selectedContextId.value = null
  mockState.selectedCodebaseId.value = null
  mockState.selectedConfigDirPath.value = null
}

/** Find the panel viewport (keydown target). */
function findViewport(wrapper: ReturnType<typeof mountModal>) {
  return wrapper.find('.nsm-panel-viewport')
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('NewSessionModal', () => {
  beforeEach(() => {
    resetMockState()
    vi.clearAllMocks()
  })

  // =========================================================================
  // Not rendered when closed
  // =========================================================================

  it('does not render modal content when isModalOpen is false', () => {
    mockState.isModalOpen.value = false
    const wrapper = mountModal()
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    wrapper.unmount()
  })

  // =========================================================================
  // Step rendering
  // =========================================================================

  describe('step rendering', () => {
    it('renders context step options when currentStep is context', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      expect(options).toHaveLength(3)
      expect(options[0].text()).toContain('Alpha')
      expect(options[1].text()).toContain('Beta Work')
      expect(options[2].text()).toContain('Ungrouped')
      wrapper.unmount()
    })

    it('renders codebase step options when currentStep is codebase', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'codebase'
      const wrapper = mountModal()
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      expect(options).toHaveLength(2)
      expect(options[0].text()).toContain('my-project')
      expect(options[0].text()).toContain('5 sessions')
      expect(options[1].text()).toContain('other-project')
      wrapper.unmount()
    })

    it('renders lens step options when currentStep is lens', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'lens'
      const wrapper = mountModal()
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      expect(options).toHaveLength(2)
      expect(options[0].text()).toContain('personal')
      expect(options[0].text()).toContain('acc-123')
      expect(options[0].text()).toContain('default')
      expect(options[1].text()).toContain('work')
      wrapper.unmount()
    })

    it('renders listbox with correct aria-label for active step', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'codebase'
      const wrapper = mountModal()
      await nextTick()

      const listbox = wrapper.find('[role="listbox"]')
      expect(listbox.exists()).toBe(true)
      expect(listbox.attributes('aria-label')).toBe('Select codebase')
      wrapper.unmount()
    })
  })

  // =========================================================================
  // Title
  // =========================================================================

  describe('title', () => {
    it('shows "New Terminal" title (spawn-picker framing, T-013)', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      expect(wrapper.text()).toContain('New Terminal')
      expect(wrapper.text()).not.toContain('New Session')
      wrapper.unmount()
    })
  })

  // =========================================================================
  // Panel header labels
  // =========================================================================

  describe('panel headers', () => {
    it('shows "Select Context" header on context step', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      expect(wrapper.find('.nsm-panel-header').text()).toBe('Select Context')
      wrapper.unmount()
    })

    it('shows "Select Codebase" header on codebase step', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'codebase'
      const wrapper = mountModal()
      await nextTick()

      expect(wrapper.find('.nsm-panel-header').text()).toBe('Select Codebase')
      wrapper.unmount()
    })

    it('shows "Select Lens" header on lens step', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'lens'
      const wrapper = mountModal()
      await nextTick()

      expect(wrapper.find('.nsm-panel-header').text()).toBe('Select Lens')
      wrapper.unmount()
    })
  })

  // =========================================================================
  // Context options rendering
  // =========================================================================

  describe('context options', () => {
    it('renders codebase count for each context', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      expect(options[0].text()).toContain('2 codebases')
      expect(options[2].text()).toContain('3 codebases')
      wrapper.unmount()
    })

    it('renders icon badge for context with icon', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      // g2 has icon: 'heart'
      const options = wrapper.findAll('[role="option"]')
      const betaBadge = options[1].find('.context-badge__icon')
      expect(betaBadge.exists()).toBe(true)
      expect(betaBadge.html()).toContain('data-icon="heart"')
      wrapper.unmount()
    })

    it('renders ".." badge text for ungrouped entry', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      const ungroupedBadge = options[2].find('.context-badge__text')
      expect(ungroupedBadge.text()).toBe('..')
      wrapper.unmount()
    })

    it('renders auto-derived initials for context without icon or initials', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      // g1: name="Alpha", no icon, no initials -> auto-derived "AL"
      const alphaBadge = options[0].find('.context-badge__text')
      expect(alphaBadge.text()).toBe('AL')
      wrapper.unmount()
    })
  })

  // =========================================================================
  // Codebase options rendering
  // =========================================================================

  describe('codebase options', () => {
    it('renders display name and session count', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'codebase'
      const wrapper = mountModal()
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      expect(options[0].text()).toContain('my-project')
      expect(options[0].text()).toContain('5 sessions')
      expect(options[1].text()).toContain('0 sessions')
      wrapper.unmount()
    })

    it('renders truncated path', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'codebase'
      const wrapper = mountModal()
      await nextTick()

      const metas = wrapper.findAll('.nsm-row-meta')
      expect(metas[0].text()).toContain('/home/user/my-project')
      wrapper.unmount()
    })
  })

  // =========================================================================
  // Lens options rendering
  // =========================================================================

  describe('lens options', () => {
    it('renders slug label and account info', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'lens'
      const wrapper = mountModal()
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      expect(options[0].text()).toContain('personal')
      expect(options[0].text()).toContain('acc-123')
      expect(options[1].text()).toContain('work')
      expect(options[1].text()).toContain('acc-456')
      wrapper.unmount()
    })

    it('renders default indicator for default lens', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'lens'
      const wrapper = mountModal()
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      expect(options[0].find('.nsm-lens-default').exists()).toBe(true)
      expect(options[1].find('.nsm-lens-default').exists()).toBe(false)
      wrapper.unmount()
    })
  })

  // =========================================================================
  // Keyboard navigation
  // =========================================================================

  describe('keyboard navigation', () => {
    it('ArrowDown moves highlight to next option', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      const viewport = findViewport(wrapper)
      await viewport.trigger('keydown', { key: 'ArrowDown' })
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      expect(options[1].classes()).toContain('nsm-panel-row--highlighted')
      wrapper.unmount()
    })

    it('ArrowUp wraps to last option from first', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      const viewport = findViewport(wrapper)
      await viewport.trigger('keydown', { key: 'ArrowUp' })
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      expect(options[2].classes()).toContain('nsm-panel-row--highlighted')
      wrapper.unmount()
    })

    it('Enter calls selectContext on context step', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      const viewport = findViewport(wrapper)
      await viewport.trigger('keydown', { key: 'Enter' })

      expect(mockMethods.selectContext).toHaveBeenCalledWith('g1')
      wrapper.unmount()
    })

    it('Enter calls selectCodebase on codebase step', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'codebase'
      const wrapper = mountModal()
      await nextTick()

      const viewport = findViewport(wrapper)
      await viewport.trigger('keydown', { key: 'Enter' })

      expect(mockMethods.selectCodebase).toHaveBeenCalledWith('cb1')
      wrapper.unmount()
    })

    it('ArrowRight confirms selection (same as Enter)', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      const viewport = findViewport(wrapper)
      await viewport.trigger('keydown', { key: 'ArrowRight' })

      expect(mockMethods.selectContext).toHaveBeenCalledWith('g1')
      wrapper.unmount()
    })

    it('ArrowLeft calls goBack', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'codebase'
      const wrapper = mountModal()
      await nextTick()

      const viewport = findViewport(wrapper)
      await viewport.trigger('keydown', { key: 'ArrowLeft' })

      expect(mockMethods.goBack).toHaveBeenCalled()
      wrapper.unmount()
    })

    it('Backspace calls goBack', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'codebase'
      const wrapper = mountModal()
      await nextTick()

      const viewport = findViewport(wrapper)
      await viewport.trigger('keydown', { key: 'Backspace' })

      expect(mockMethods.goBack).toHaveBeenCalled()
      wrapper.unmount()
    })

    it('Home jumps to first option', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      const viewport = findViewport(wrapper)
      // Move down first
      await viewport.trigger('keydown', { key: 'ArrowDown' })
      await viewport.trigger('keydown', { key: 'ArrowDown' })
      // Then Home
      await viewport.trigger('keydown', { key: 'Home' })
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      expect(options[0].classes()).toContain('nsm-panel-row--highlighted')
      wrapper.unmount()
    })

    it('End jumps to last option', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      const viewport = findViewport(wrapper)
      await viewport.trigger('keydown', { key: 'End' })
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      expect(options[2].classes()).toContain('nsm-panel-row--highlighted')
      wrapper.unmount()
    })
  })

  // =========================================================================
  // Click handlers
  // =========================================================================

  describe('click handlers', () => {
    it('clicking a context option calls selectContext', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      await options[1].trigger('click')

      expect(mockMethods.selectContext).toHaveBeenCalledWith('g2')
      wrapper.unmount()
    })

    it('clicking a codebase option calls selectCodebase', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'codebase'
      const wrapper = mountModal()
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      await options[0].trigger('click')

      expect(mockMethods.selectCodebase).toHaveBeenCalledWith('cb1')
      wrapper.unmount()
    })

    it('clicking a lens option calls selectLens', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'lens'
      const wrapper = mountModal()
      await nextTick()

      const options = wrapper.findAll('[role="option"]')
      await options[1].trigger('click')

      expect(mockMethods.selectLens).toHaveBeenCalledWith('/config/b')
      wrapper.unmount()
    })
  })

  // =========================================================================
  // Carousel layout
  // =========================================================================

  describe('carousel layout', () => {
    it('shows no collapsed rails on context step', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      expect(wrapper.findAll('.nsm-collapsed-rail')).toHaveLength(0)
      wrapper.unmount()
    })

    it('shows one collapsed rail on codebase step', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'codebase'
      const wrapper = mountModal()
      await nextTick()

      expect(wrapper.findAll('.nsm-collapsed-rail')).toHaveLength(1)
      wrapper.unmount()
    })

    it('shows two collapsed rails on lens step', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'lens'
      const wrapper = mountModal()
      await nextTick()

      expect(wrapper.findAll('.nsm-collapsed-rail')).toHaveLength(2)
      wrapper.unmount()
    })

    it('shows peek panel on context step (not last)', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      expect(wrapper.find('.nsm-peek-panel').exists()).toBe(true)
      wrapper.unmount()
    })

    it('hides peek panel on lens step (last step)', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'lens'
      const wrapper = mountModal()
      await nextTick()

      expect(wrapper.find('.nsm-peek-panel').exists()).toBe(false)
      wrapper.unmount()
    })

    it('shows step indicator', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'codebase'
      const wrapper = mountModal()
      await nextTick()

      expect(wrapper.find('.nsm-step-indicator').text()).toBe('2 / 3')
      wrapper.unmount()
    })

    it('shows keyboard hints in footer', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      const hints = wrapper.findAll('.nsm-key-hint')
      expect(hints.length).toBeGreaterThan(0)
      wrapper.unmount()
    })
  })

  // =========================================================================
  // Breadcrumb
  // =========================================================================

  describe('breadcrumb', () => {
    it('shows no breadcrumbs on context step', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'context'
      const wrapper = mountModal()
      await nextTick()

      expect(wrapper.find('.nsm-breadcrumb-bar').exists()).toBe(false)
      wrapper.unmount()
    })

    it('shows context name in breadcrumb on codebase step', async () => {
      mockState.isModalOpen.value = true
      mockState.currentStep.value = 'codebase'
      const wrapper = mountModal()
      await nextTick()

      const bar = wrapper.find('.nsm-breadcrumb-bar')
      expect(bar.exists()).toBe(true)
      expect(bar.text()).toContain('Alpha')
      wrapper.unmount()
    })
  })
})
