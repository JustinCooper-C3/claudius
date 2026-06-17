<script setup lang="ts">
import { computed, ref, watch, nextTick, reactive } from 'vue'

import BaseModal from '@/components/base/BaseModal.vue'
import ContextBadge from '@/components/base/ContextBadge.vue'
import { useNewSession } from '@/composables/useNewSession'
import { getSessionStatus } from '@/composables/useContentPanel'
import { useBrowserStore } from '@/stores/useBrowserStore'
import { createLogger } from '@/utils/logger'
import type { ContextOption, CodebaseOption, LensOption } from '@/composables/useNewSession'

const log = createLogger('sidebar:NewSessionModal')

// ---------------------------------------------------------------------------
// Composables
// ---------------------------------------------------------------------------

const newSession = useNewSession()
const browserStore = useBrowserStore()

// ---------------------------------------------------------------------------
// Step index mapping
// ---------------------------------------------------------------------------

const STEPS = ['context', 'codebase', 'lens'] as const

const currentStepIndex = computed(() => {
  const idx = STEPS.indexOf(newSession.currentStep.value)
  return idx === -1 ? 0 : idx
})

// ---------------------------------------------------------------------------
// Per-step highlight tracking
// ---------------------------------------------------------------------------

const highlightIndices = reactive({ context: 0, codebase: 0, lens: 0 })

// Reset all highlights when modal opens
watch(
  () => newSession.isModalOpen.value,
  (open) => {
    if (open) {
      highlightIndices.context = 0
      highlightIndices.codebase = 0
      highlightIndices.lens = 0
    }
  },
)

// ---------------------------------------------------------------------------
// Option lists per step
// ---------------------------------------------------------------------------

function getOptionsForStep(step: (typeof STEPS)[number]): Array<{ id: string }> {
  switch (step) {
    case 'context':
      return newSession.contextOptions.value
    case 'codebase':
      return newSession.codebaseOptions.value.map((o) => ({ ...o, id: o.id }))
    case 'lens':
      return newSession.lensOptions.value.map((o) => ({ ...o, id: o.path }))
    default:
      return []
  }
}

const currentOptions = computed(() => getOptionsForStep(newSession.currentStep.value))

// ---------------------------------------------------------------------------
// Peek panel options (next step's items)
// ---------------------------------------------------------------------------

const peekOptions = computed(() => {
  const nextIdx = currentStepIndex.value + 1
  if (nextIdx >= STEPS.length) return []
  return getOptionsForStep(STEPS[nextIdx])
})

const peekStepName = computed(() => {
  const nextIdx = currentStepIndex.value + 1
  if (nextIdx >= STEPS.length) return ''
  return STEPS[nextIdx]
})

// ---------------------------------------------------------------------------
// Breadcrumb
// ---------------------------------------------------------------------------

const breadcrumbs = computed(() => {
  const parts: Array<{ label: string; active: boolean }> = []
  const step = newSession.currentStep.value

  if (step === 'codebase' || step === 'lens') {
    const ctx = newSession.contextOptions.value[highlightIndices.context]
    if (ctx) parts.push({ label: ctx.name, active: step === 'codebase' })
  }

  if (step === 'lens') {
    const cb = newSession.codebaseOptions.value[highlightIndices.codebase]
    if (cb) parts.push({ label: cb.displayName, active: true })
  }

  return parts
})

// ---------------------------------------------------------------------------
// Modal title (simplified, breadcrumb handles path)
//
// Spawn-picker framing (T-013): confirming spawns a terminal pane bound to
// the picked project and lens; no model step this milestone (Key Decision 4,
// the TUI's own /model command covers model choice).
// ---------------------------------------------------------------------------

const modalTitle = computed(() => 'New Terminal')

// ---------------------------------------------------------------------------
// Scroll-into-view on highlight change
// ---------------------------------------------------------------------------

const panelContainerRef = ref<HTMLElement | null>(null)

watch(
  () => highlightIndices[newSession.currentStep.value],
  () => {
    nextTick(() => {
      if (!panelContainerRef.value) return
      const activePanel = panelContainerRef.value.querySelector('.nsm-active-panel')
      if (!activePanel) return
      const options = activePanel.querySelectorAll('[role="option"]')
      const target = options[highlightIndices[newSession.currentStep.value]] as
        | HTMLElement
        | undefined
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'nearest' })
      }
    })
  },
)

// ---------------------------------------------------------------------------
// Focus container on step changes
// ---------------------------------------------------------------------------

watch(
  () => newSession.currentStep.value,
  () => {
    if (!newSession.isModalOpen.value) return
    nextTick(() => {
      panelContainerRef.value?.focus()
      log.debug('step changed, refocused panel container', { step: newSession.currentStep.value })
    })
  },
)

// ---------------------------------------------------------------------------
// Keyboard handler (single handler on the outer panel container)
// ---------------------------------------------------------------------------

function handleKeydown(event: KeyboardEvent) {
  const step = newSession.currentStep.value
  const count = currentOptions.value.length
  log.debug('keydown received', { key: event.key, count, step })
  if (count === 0 && event.key !== 'ArrowLeft' && event.key !== 'Backspace') return

  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault()
      highlightIndices[step] = (highlightIndices[step] + 1) % count
      break
    case 'ArrowUp':
      event.preventDefault()
      highlightIndices[step] = (highlightIndices[step] - 1 + count) % count
      break
    case 'Home':
      event.preventDefault()
      highlightIndices[step] = 0
      break
    case 'End':
      event.preventDefault()
      highlightIndices[step] = count - 1
      break
    case 'ArrowRight':
    case 'Enter':
      event.preventDefault()
      confirmHighlighted()
      break
    case 'ArrowLeft':
    case 'Backspace':
      event.preventDefault()
      newSession.goBack()
      break
  }
}

// ---------------------------------------------------------------------------
// Confirm the highlighted option
// ---------------------------------------------------------------------------

function confirmHighlighted() {
  const step = newSession.currentStep.value
  const idx = highlightIndices[step]

  if (step === 'context') {
    const option = newSession.contextOptions.value[idx]
    if (option) newSession.selectContext(option.id)
  } else if (step === 'codebase') {
    const option = newSession.codebaseOptions.value[idx]
    if (option) newSession.selectCodebase(option.id)
  } else if (step === 'lens') {
    const option = newSession.lensOptions.value[idx]
    if (option) newSession.selectLens(option.path)
  }
}

// ---------------------------------------------------------------------------
// Click handlers
// ---------------------------------------------------------------------------

function handleActiveRowClick(index: number) {
  const step = newSession.currentStep.value
  highlightIndices[step] = index
  confirmHighlighted()
}

function handleRailClick(panelIdx: number) {
  // Jump back to that panel
  const targetStep = STEPS[panelIdx]
  // Walk back until we reach the target
  while (newSession.currentStep.value !== targetStep && currentStepIndex.value > panelIdx) {
    newSession.goBack()
  }
}

// ---------------------------------------------------------------------------
// Badge rendering helpers
// ---------------------------------------------------------------------------

/** Derive auto-initials from group name (first 2 chars of first 2 words). */
function deriveInitials(name: string): string {
  const words = name.trim().split(/\s+/)
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase()
  }
  return name.slice(0, 2).toUpperCase()
}

// ---------------------------------------------------------------------------
// Codebase status helpers
// ---------------------------------------------------------------------------

function getCodebaseStatus(codebaseId: string): string {
  const sessions = browserStore.sessions.get(codebaseId) ?? []
  for (const s of sessions) {
    const status = getSessionStatus(s.id)
    if (status === 'running') return 'running'
    if (status === 'error') return 'error'
  }
  return 'idle'
}

/** Truncate a filesystem path for display. */
function truncatePath(path: string, maxLen = 40): string {
  if (path.length <= maxLen) return path
  return '\u2026' + path.slice(path.length - maxLen + 1)
}
</script>

<template>
  <BaseModal
    :open="newSession.isModalOpen.value"
    :title="modalTitle"
    max-width="560px"
    @close="newSession.closeModal()"
  >
    <!-- Breadcrumb row (shown after context step) -->
    <template #default>
      <div class="nsm-carousel">
        <!-- Breadcrumb bar -->
        <div v-if="breadcrumbs.length > 0" class="nsm-breadcrumb-bar">
          <template v-for="(crumb, i) in breadcrumbs" :key="i">
            <span v-if="i > 0" class="nsm-breadcrumb-sep">/</span>
            <span class="nsm-breadcrumb-crumb" :class="{ 'nsm-breadcrumb-crumb--active': crumb.active }">
              {{ crumb.label }}
            </span>
          </template>
        </div>

        <!-- Panel viewport -->
        <div
          ref="panelContainerRef"
          class="nsm-panel-viewport"
          tabindex="0"
          data-autofocus
          @keydown="handleKeydown"
        >
          <!-- Collapsed rails for steps before current -->
          <div
            v-for="railIdx in currentStepIndex"
            :key="'rail-' + STEPS[railIdx]"
            class="nsm-collapsed-rail"
            @click.stop="handleRailClick(railIdx)"
          >
            <!-- Context rail: badge icons -->
            <template v-if="STEPS[railIdx] === 'context'">
              <div
                v-for="(ctx, ci) in newSession.contextOptions.value"
                :key="ctx.id"
                class="nsm-rail-item"
                :class="{ 'nsm-rail-item--selected': ci === highlightIndices.context }"
              >
                <ContextBadge
                  :icon="ctx.icon ?? null"
                  :initials="ctx.initials ?? deriveInitials(ctx.name)"
                  :size="28"
                  :active="ci === highlightIndices.context"
                  class="nsm-rail-context-badge"
                />
              </div>
            </template>

            <!-- Codebase rail: truncated names -->
            <template v-if="STEPS[railIdx] === 'codebase'">
              <div
                v-for="(cb, ci) in newSession.codebaseOptions.value"
                :key="cb.id"
                class="nsm-rail-item"
                :class="{ 'nsm-rail-item--selected': ci === highlightIndices.codebase }"
              >
                <span class="nsm-rail-text">{{ cb.displayName.substring(0, 8) }}</span>
              </div>
            </template>
          </div>

          <!-- Active panel -->
          <div class="nsm-active-panel">
            <div class="nsm-panel-header">
              {{
                newSession.currentStep.value === 'context' ? 'Select Context' :
                newSession.currentStep.value === 'codebase' ? 'Select Codebase' :
                'Select Lens'
              }}
            </div>
            <div class="nsm-panel-list" role="listbox" :aria-label="'Select ' + newSession.currentStep.value">
              <!-- Context rows -->
              <template v-if="newSession.currentStep.value === 'context'">
                <div
                  v-for="(option, index) in newSession.contextOptions.value"
                  :key="option.id"
                  class="nsm-panel-row"
                  :class="{ 'nsm-panel-row--highlighted': highlightIndices.context === index }"
                  role="option"
                  :aria-selected="highlightIndices.context === index"
                  @click="handleActiveRowClick(index)"
                  @mouseenter="highlightIndices.context = index"
                >
                  <ContextBadge
                    :icon="option.icon ?? null"
                    :initials="option.initials ?? deriveInitials(option.name)"
                    :size="30"
                    class="nsm-row-context-badge"
                    aria-hidden="true"
                  />
                  <span class="nsm-row-info">
                    <span class="nsm-row-name">{{ option.name }}</span>
                  </span>
                  <span class="nsm-row-count">{{ option.codebaseCount }} codebases</span>
                </div>
              </template>

              <!-- Codebase rows -->
              <template v-if="newSession.currentStep.value === 'codebase'">
                <div
                  v-for="(option, index) in newSession.codebaseOptions.value"
                  :key="option.id"
                  class="nsm-panel-row"
                  :class="{ 'nsm-panel-row--highlighted': highlightIndices.codebase === index }"
                  role="option"
                  :aria-selected="highlightIndices.codebase === index"
                  @click="handleActiveRowClick(index)"
                  @mouseenter="highlightIndices.codebase = index"
                >
                  <span class="nsm-row-info">
                    <span class="nsm-row-name">
                      {{ option.displayName }}
                      <span
                        v-if="getCodebaseStatus(option.id) !== 'idle'"
                        class="nsm-status-dot"
                        :class="`nsm-status-dot--${getCodebaseStatus(option.id)}`"
                        aria-hidden="true"
                      />
                    </span>
                    <span class="nsm-row-meta">{{ truncatePath(option.path) }}</span>
                  </span>
                  <span class="nsm-row-count">{{ option.sessionCount }} sessions</span>
                </div>
              </template>

              <!-- Lens rows -->
              <template v-if="newSession.currentStep.value === 'lens'">
                <div
                  v-for="(option, index) in newSession.lensOptions.value"
                  :key="option.path"
                  class="nsm-panel-row"
                  :class="{ 'nsm-panel-row--highlighted': highlightIndices.lens === index }"
                  role="option"
                  :aria-selected="highlightIndices.lens === index"
                  @click="handleActiveRowClick(index)"
                  @mouseenter="highlightIndices.lens = index"
                >
                  <span class="nsm-row-info">
                    <span class="nsm-row-name">
                      {{ option.slug }}
                      <span v-if="option.isDefault" class="nsm-lens-default">default</span>
                    </span>
                    <span v-if="option.accountUuid" class="nsm-row-meta">{{ option.accountUuid }}</span>
                  </span>
                </div>
              </template>
            </div>
          </div>

          <!-- Peek panel (next step preview, hidden on last step) -->
          <div
            v-if="currentStepIndex < STEPS.length - 1"
            class="nsm-peek-panel"
            :class="{ 'nsm-peek-panel--hidden': peekOptions.length === 0 }"
          >
            <div class="nsm-peek-header">
              {{ peekStepName === 'codebase' ? 'Codebases' : peekStepName === 'lens' ? 'Lenses' : 'Context' }}
            </div>
            <div class="nsm-peek-list">
              <div v-for="item in peekOptions" :key="item.id" class="nsm-peek-row">
                {{ (item as any).name || (item as any).displayName || (item as any).slug || '' }}
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- Footer: keyboard hints + step indicator -->
    <template #footer>
      <div class="nsm-footer">
        <div class="nsm-key-hints">
          <span class="nsm-key-hint"><kbd>&uarr;</kbd><kbd>&darr;</kbd> navigate</span>
          <span class="nsm-key-hint"><kbd>&rarr;</kbd> confirm</span>
          <span class="nsm-key-hint"><kbd>&larr;</kbd> back</span>
          <span class="nsm-key-hint"><kbd>Esc</kbd> close</span>
        </div>
        <div class="nsm-step-indicator">{{ currentStepIndex + 1 }} / {{ STEPS.length }}</div>
      </div>
    </template>
  </BaseModal>
</template>

<style scoped>
/* ── Carousel container ── */
.nsm-carousel {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  /* Override modal body padding since we need edge-to-edge layout */
  margin: -1.25rem;
}

/* ── Breadcrumb bar ── */
.nsm-breadcrumb-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  border-bottom: 1px solid var(--stroke);
  font-family: var(--font-body);
  font-size: 11px;
  color: var(--text-muted);
}

.nsm-breadcrumb-sep {
  color: var(--stroke);
}

.nsm-breadcrumb-crumb {
  color: var(--text-secondary);
}

.nsm-breadcrumb-crumb--active {
  color: var(--accent);
}

/* ── Panel viewport ── */
.nsm-panel-viewport {
  display: flex;
  height: 320px;
  overflow: hidden;
  outline: none;
}

/* ── Collapsed rail ── */
.nsm-collapsed-rail {
  width: 44px;
  min-width: 44px;
  background: var(--sunken);
  border-right: 1px solid var(--stroke);
  display: flex;
  flex-direction: column;
  padding: 6px 0;
  overflow-y: auto;
  cursor: pointer;
}

.nsm-rail-item {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px 0;
  position: relative;
}

.nsm-rail-item--selected::before {
  content: '';
  position: absolute;
  left: 0;
  top: 2px;
  bottom: 2px;
  width: 3px;
  background: var(--accent);
}

/* ContextBadge overrides for collapsed rail */
.nsm-rail-context-badge {
  border: 2px solid transparent;
  transition: border-color var(--transition-fast);
}

.nsm-rail-item--selected .nsm-rail-context-badge {
  border-color: var(--accent);
}

/* Inherit sunken background instead of surface in rail context */
.nsm-rail-context-badge :deep(.context-badge) {
  background: transparent;
}

.nsm-rail-context-badge :deep(.context-badge:hover) {
  background: transparent;
}

.nsm-rail-text {
  width: 44px;
  text-align: center;
  font-family: var(--font-body);
  font-size: 9px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 4px 2px;
}

.nsm-rail-item--selected .nsm-rail-text {
  color: var(--accent);
}

/* ── Active panel ── */
.nsm-active-panel {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-width: 0;
}

.nsm-panel-header {
  padding: 10px 14px 6px;
  font-family: var(--font-heading);
  font-size: 8px;
  color: var(--text-muted);
  letter-spacing: 1px;
  text-transform: uppercase;
  border-bottom: 1px solid var(--stroke);
}

.nsm-panel-list {
  flex: 1;
  overflow-y: auto;
  padding: 4px 0;
}

.nsm-panel-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  cursor: pointer;
  border-left: 3px solid transparent;
  transition: background var(--transition-fast), border-color var(--transition-fast);
  user-select: none;
}

.nsm-panel-row:hover {
  background: var(--elevated);
}

.nsm-panel-row--highlighted {
  background: var(--elevated);
  border-left-color: var(--accent);
}

/* ── Row badge (ContextBadge override) ── */
.nsm-row-context-badge {
  background: var(--sunken);
}

/* ── Row info ── */
.nsm-row-info {
  flex: 1;
  min-width: 0;
}

.nsm-row-name {
  font-family: var(--font-body);
  font-size: 13px;
  color: var(--text-default);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  display: flex;
  align-items: center;
  gap: 6px;
}

.nsm-row-meta {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nsm-row-count {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-muted);
  flex-shrink: 0;
}

/* ── Status dot ── */
.nsm-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
  display: inline-block;
}

.nsm-status-dot--running {
  background: var(--status-running);
  box-shadow: 0 0 4px var(--status-running);
  animation: nsm-pulse 2s ease-in-out infinite;
}

.nsm-status-dot--error {
  background: var(--status-error);
}

@keyframes nsm-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

/* ── Lens default badge ── */
.nsm-lens-default {
  font-family: var(--font-body);
  font-size: 9px;
  color: var(--accent);
  background: var(--sunken);
  padding: 1px 6px;
  flex-shrink: 0;
}

/* ── Peek panel ── */
.nsm-peek-panel {
  width: 140px;
  min-width: 140px;
  background: var(--sunken);
  border-left: 1px solid var(--stroke);
  opacity: 0.45;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: opacity var(--transition-fast), width var(--transition-normal);
}

.nsm-peek-panel--hidden {
  width: 0;
  min-width: 0;
  border-left: none;
}

.nsm-peek-header {
  padding: 10px 10px 6px;
  font-family: var(--font-heading);
  font-size: 7px;
  color: var(--text-muted);
  letter-spacing: 1px;
  text-transform: uppercase;
  border-bottom: 1px solid var(--stroke);
}

.nsm-peek-list {
  flex: 1;
  overflow-y: auto;
  padding: 4px 0;
}

.nsm-peek-row {
  padding: 6px 10px;
  font-family: var(--font-body);
  font-size: 11px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ── Footer ── */
.nsm-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

.nsm-key-hints {
  display: flex;
  gap: 12px;
}

.nsm-key-hint {
  display: flex;
  align-items: center;
  gap: 4px;
  font-family: var(--font-body);
  font-size: 10px;
  color: var(--text-muted);
}

.nsm-key-hint kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 18px;
  padding: 0 4px;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-secondary);
  background: var(--sunken);
  border: 1px solid var(--stroke);
}

.nsm-step-indicator {
  font-family: var(--font-body);
  font-size: 10px;
  color: var(--text-muted);
}
</style>
