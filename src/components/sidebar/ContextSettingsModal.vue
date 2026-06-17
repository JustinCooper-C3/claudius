<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'

import BaseModal from '@/components/base/BaseModal.vue'
import { usePixelarticons } from '@/composables'
import type { GroupRecord } from '@/types'

// ---------------------------------------------------------------------------
// Props & Emits
// ---------------------------------------------------------------------------

interface Props {
  /** Whether the modal is currently visible. */
  open: boolean
  /** The group being configured, or null when closed. */
  group: GroupRecord | null
}

const props = defineProps<Props>()

const emit = defineEmits<{
  close: []
  save: [icon: string | null, initials: string | null]
}>()

// ---------------------------------------------------------------------------
// Icon composable
// ---------------------------------------------------------------------------

const { getSvg, search } = usePixelarticons()

// ---------------------------------------------------------------------------
// Local working state
// ---------------------------------------------------------------------------

const workingIcon = ref<string | null>(null)
const workingInitials = ref('')
const searchQuery = ref('')
const searchInputRef = ref<HTMLInputElement | null>(null)

// Initialize working state when modal opens / group changes
watch(
  () => [props.open, props.group] as const,
  ([isOpen, group]) => {
    if (isOpen && group) {
      workingIcon.value = group.icon ?? null
      workingInitials.value = group.initials ?? ''
      searchQuery.value = ''
      // Auto-focus search input after modal transition completes
      nextTick(() => {
        searchInputRef.value?.focus()
      })
    }
  },
)

// ---------------------------------------------------------------------------
// Computed
// ---------------------------------------------------------------------------

/** Auto-derived text from group name (first 2 chars, uppercased). */
const autoDerived = computed(() => props.group?.name.slice(0, 2).toUpperCase() ?? '??')

/** Filtered icon names based on search query. */
const filteredIcons = computed(() => search(searchQuery.value))

/** The SVG string for the currently selected icon in the preview. */
const previewIconSvg = computed(() => {
  if (!workingIcon.value) return null
  return getSvg(workingIcon.value)
})

/** The text shown in the preview badge when no icon is selected. */
const previewText = computed(() => {
  if (workingIcon.value) return null
  if (workingInitials.value.trim()) return workingInitials.value.trim().toUpperCase()
  return autoDerived.value
})

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

function handleInitialsInput(event: Event) {
  const input = event.target as HTMLInputElement
  // Auto-uppercase as user types
  input.value = input.value.toUpperCase()
  workingInitials.value = input.value
}

function handleIconSelect(iconName: string) {
  // Toggle: clicking already-selected icon deselects it
  if (workingIcon.value === iconName) {
    workingIcon.value = null
  } else {
    workingIcon.value = iconName
  }
}

function handleClear() {
  workingIcon.value = null
  workingInitials.value = ''
}

function handleCancel() {
  emit('close')
}

function handleSave() {
  const trimmed = workingInitials.value.trim().toUpperCase()
  emit('save', workingIcon.value, trimmed || null)
}
</script>

<template>
  <BaseModal
    :open="open"
    title="Context Settings"
    max-width="520px"
    @close="$emit('close')"
  >
    <div class="context-settings">
      <!-- Live preview -->
      <section class="context-settings__preview-section">
        <div class="context-settings__preview-label">Preview</div>
        <div
          class="context-settings__preview"
          aria-live="polite"
          aria-label="Badge preview"
        >
          <div class="context-settings__preview-badge">
            <span
              v-if="previewIconSvg"
              class="context-settings__preview-icon"
              v-html="previewIconSvg"
              aria-hidden="true"
            />
            <span v-else class="context-settings__preview-text">
              {{ previewText }}
            </span>
          </div>
        </div>
      </section>

      <!-- Initials input -->
      <section class="context-settings__initials-section">
        <label
          for="context-settings-initials"
          class="context-settings__label"
        >
          Custom initials
        </label>
        <input
          id="context-settings-initials"
          class="context-settings__initials-input"
          type="text"
          maxlength="3"
          :value="workingInitials"
          :placeholder="autoDerived"
          autocomplete="off"
          @input="handleInitialsInput"
        />
      </section>

      <!-- Icon picker -->
      <section class="context-settings__picker-section">
        <label class="context-settings__label">Icon</label>
        <input
          ref="searchInputRef"
          class="context-settings__search"
          type="text"
          :value="searchQuery"
          placeholder="Search icons..."
          aria-label="Search icons"
          autocomplete="off"
          @input="searchQuery = ($event.target as HTMLInputElement).value"
        />
        <div
          class="context-settings__grid"
          role="grid"
          aria-label="Icon picker"
        >
          <button
            v-for="iconName in filteredIcons"
            :key="iconName"
            class="context-settings__icon-btn"
            :class="{
              'context-settings__icon-btn--selected': workingIcon === iconName,
            }"
            type="button"
            role="gridcell"
            :title="iconName"
            :aria-label="iconName"
            :aria-pressed="workingIcon === iconName"
            @click="handleIconSelect(iconName)"
          >
            <!-- Safe: SVG content from trusted npm package baked in at build time -->
            <span class="context-settings__icon-svg" v-html="getSvg(iconName)" />
          </button>
        </div>
      </section>
    </div>

    <template #footer>
      <button
        class="context-settings__btn context-settings__btn--clear"
        type="button"
        aria-label="Clear customization"
        @click="handleClear"
      >
        Clear
      </button>
      <span class="context-settings__footer-spacer" />
      <button
        class="context-settings__btn context-settings__btn--cancel"
        type="button"
        @click="handleCancel"
      >
        Cancel
      </button>
      <button
        class="context-settings__btn context-settings__btn--save"
        type="button"
        @click="handleSave"
      >
        Save
      </button>
    </template>
  </BaseModal>
</template>

<style scoped>
.context-settings {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

/* ========== PREVIEW ========== */

.context-settings__preview-section {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
}

.context-settings__preview-label {
  font-family: var(--font-body);
  font-size: 11px;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.context-settings__preview {
  display: flex;
  align-items: center;
  justify-content: center;
}

.context-settings__preview-badge {
  width: 48px;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--surface-hover);
  border: 1px solid var(--stroke);
  font-family: var(--font-heading);
  font-size: 11px;
  color: var(--text-default);
  letter-spacing: -0.5px;
}

.context-settings__preview-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  color: var(--text-default);
}

.context-settings__preview-icon :deep(svg) {
  width: 100%;
  height: 100%;
  fill: currentColor;
}

.context-settings__preview-text {
  user-select: none;
}

/* ========== INITIALS ========== */

.context-settings__initials-section {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.context-settings__label {
  font-family: var(--font-body);
  font-size: 12px;
  color: var(--text-secondary);
}

.context-settings__initials-input {
  background: var(--surface);
  border: 1px solid var(--stroke);
  color: var(--text-default);
  font-family: var(--font-input);
  font-size: 12px;
  padding: 0.5rem 0.625rem;
  width: 120px;
  letter-spacing: 1px;
  transition: border-color var(--transition-fast);
}

.context-settings__initials-input::placeholder {
  color: var(--text-muted);
  font-family: var(--font-input);
}

.context-settings__initials-input:focus {
  outline: none;
  border-color: var(--accent);
}

.context-settings__initials-input:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: 2px;
}

/* ========== ICON PICKER ========== */

.context-settings__picker-section {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.context-settings__search {
  background: var(--surface);
  border: 1px solid var(--stroke);
  color: var(--text-default);
  font-family: var(--font-input);
  font-size: 12px;
  padding: 0.5rem 0.625rem;
  width: 100%;
  transition: border-color var(--transition-fast);
}

.context-settings__search::placeholder {
  color: var(--text-muted);
}

.context-settings__search:focus {
  outline: none;
  border-color: var(--accent);
}

.context-settings__search:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: 2px;
}

.context-settings__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
  gap: 2px;
  max-height: 300px;
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--stroke);
  background: var(--surface);
}

.context-settings__icon-btn {
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 2px solid transparent;
  color: var(--text-muted);
  cursor: pointer;
  padding: 0;
  transition:
    color var(--transition-fast),
    background-color var(--transition-fast),
    border-color var(--transition-fast);
}

.context-settings__icon-btn:hover {
  color: var(--text-default);
  background: var(--surface-hover);
}

.context-settings__icon-btn:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: -2px;
}

.context-settings__icon-btn--selected {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--surface-hover);
}

.context-settings__icon-btn--selected:hover {
  color: var(--accent);
}

.context-settings__icon-svg {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
}

.context-settings__icon-svg :deep(svg) {
  width: 100%;
  height: 100%;
  fill: currentColor;
}

/* ========== FOOTER ========== */

.context-settings__footer-spacer {
  flex: 1;
}

.context-settings__btn {
  font-family: var(--font-body);
  font-size: 12px;
  padding: 0.375rem 0.75rem;
  border: 1px solid var(--stroke);
  cursor: pointer;
  transition:
    color var(--transition-fast),
    background-color var(--transition-fast),
    border-color var(--transition-fast);
}

.context-settings__btn:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: 2px;
}

.context-settings__btn--clear {
  background: transparent;
  color: var(--text-muted);
  border-color: var(--stroke);
}

.context-settings__btn--clear:hover {
  color: var(--text-default);
  background: var(--surface-hover);
}

.context-settings__btn--cancel {
  background: transparent;
  color: var(--text-secondary);
  border-color: var(--stroke);
}

.context-settings__btn--cancel:hover {
  color: var(--text-default);
  background: var(--surface-hover);
}

.context-settings__btn--save {
  background: var(--primary);
  color: var(--text-inverse);
  border-color: var(--primary);
}

.context-settings__btn--save:hover {
  background: var(--primary-hover, var(--primary));
}
</style>
