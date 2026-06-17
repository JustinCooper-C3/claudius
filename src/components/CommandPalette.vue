<script setup lang="ts">
// 1. Vue core
import { ref, watch, nextTick, computed, onBeforeUnmount } from 'vue'

// 3. Internal modules
import { usePaletteSearch } from '@/composables/usePaletteSearch'
import { buildHighlightSegments } from '@/utils/highlightSegments'

// 4. Types
import type { PaletteItem, PaletteAction } from '@/types/palette'

// ---------------------------------------------------------------------------
// Props & Emits
// ---------------------------------------------------------------------------

interface Props {
  /** Whether the palette overlay is currently visible. */
  open: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
  /** Emitted when the user closes the palette. */
  close: []
  /** Emitted when the user selects an item. */
  select: [action: PaletteAction]
}>()

// ---------------------------------------------------------------------------
// Reactive State
// ---------------------------------------------------------------------------

const searchRef = ref<HTMLInputElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const query = ref('')
const focusedIndex = ref(0)

// ---------------------------------------------------------------------------
// Composables
// ---------------------------------------------------------------------------

const { groupedResults, resultCount } = usePaletteSearch(query)

// ---------------------------------------------------------------------------
// Computed
// ---------------------------------------------------------------------------

/** Flat list of all selectable items (skip category headers). */
const flatItems = computed<PaletteItem[]>(() => {
  const items: PaletteItem[] = []
  for (const group of groupedResults.value) {
    items.push(...group.items)
  }
  return items
})

const hasResults = computed(() => flatItems.value.length > 0)

/** The ID of the currently focused item for aria-activedescendant. */
const activedescendantId = computed(() => {
  if (!hasResults.value) return undefined
  const item = flatItems.value[focusedIndex.value]
  return item ? `palette-item-${item.id}` : undefined
})

/** Screen reader announcement text. */
const statusText = computed(() => {
  if (query.value.length === 0) return ''
  if (resultCount.value === 0) return 'No results found'
  return `${resultCount.value} result${resultCount.value === 1 ? '' : 's'} found`
})

// ---------------------------------------------------------------------------
// Methods
// ---------------------------------------------------------------------------

function handleBackdropClick(event: MouseEvent) {
  if (event.target === event.currentTarget) {
    emit('close')
  }
}

function handleKeydown(event: KeyboardEvent) {
  switch (event.key) {
    case 'Escape':
      event.preventDefault()
      emit('close')
      break
    case 'ArrowDown':
      event.preventDefault()
      if (hasResults.value) {
        focusedIndex.value = (focusedIndex.value + 1) % flatItems.value.length
        scrollFocusedIntoView()
      }
      break
    case 'ArrowUp':
      event.preventDefault()
      if (hasResults.value) {
        focusedIndex.value =
          (focusedIndex.value - 1 + flatItems.value.length) % flatItems.value.length
        scrollFocusedIntoView()
      }
      break
    case 'Enter':
      event.preventDefault()
      if (hasResults.value && flatItems.value[focusedIndex.value]) {
        selectItem(flatItems.value[focusedIndex.value])
      }
      break
  }
}

function scrollFocusedIntoView() {
  nextTick(() => {
    const list = listRef.value
    if (!list) return
    const item = flatItems.value[focusedIndex.value]
    if (!item) return
    const el = list.querySelector(`[data-palette-id="${item.id}"]`) as HTMLElement | null
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' })
    }
  })
}

function selectItem(item: PaletteItem) {
  emit('select', item.action)
  emit('close')
}

function handleItemClick(item: PaletteItem) {
  selectItem(item)
}

function handleItemMouseEnter(item: PaletteItem) {
  const idx = flatItems.value.indexOf(item)
  if (idx !== -1) {
    focusedIndex.value = idx
  }
}

function lockScroll() {
  document.body.style.overflow = 'hidden'
}

function unlockScroll() {
  document.body.style.overflow = ''
}

/** Get the icon character for a palette category. */
function categoryIcon(category: string): string {
  switch (category) {
    case 'recent':
    case 'sessions':
      return '\u{1F4AC}' // speech balloon (chat-like)
    case 'projects':
      return '\u{1F4C1}' // file folder
    case 'actions':
    case 'commands':
      return '\u{26A1}' // lightning
    default:
      return ''
  }
}

// ---------------------------------------------------------------------------
// Watchers
// ---------------------------------------------------------------------------

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      query.value = ''
      focusedIndex.value = 0
      lockScroll()
      await nextTick()
      searchRef.value?.focus()
    } else {
      unlockScroll()
    }
  },
)

// Reset focused index when results change
watch(flatItems, () => {
  focusedIndex.value = 0
})

// ---------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------

onBeforeUnmount(() => {
  unlockScroll()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="command-palette-transition">
      <div
        v-if="open"
        class="command-palette__backdrop"
        @click="handleBackdropClick"
        @keydown="handleKeydown"
      >
        <div
          class="command-palette__panel"
          role="combobox"
          aria-expanded="true"
          aria-haspopup="listbox"
          aria-label="Command palette"
        >
          <!-- Search input -->
          <div class="command-palette__search">
            <input
              ref="searchRef"
              v-model="query"
              class="command-palette__input"
              type="text"
              placeholder="Search projects, sessions, commands..."
              aria-label="Search command palette"
              aria-controls="palette-results"
              :aria-activedescendant="activedescendantId"
              autocomplete="off"
              spellcheck="false"
            />
            <kbd class="command-palette__shortcut-hint">Ctrl+P</kbd>
          </div>

          <!-- Results list -->
          <div
            v-if="hasResults"
            ref="listRef"
            id="palette-results"
            class="command-palette__results"
            role="listbox"
            aria-label="Search results"
          >
            <template
              v-for="group in groupedResults"
              :key="group.category"
            >
              <!-- Category header (not focusable) -->
              <div
                class="command-palette__category-header"
                role="presentation"
              >
                {{ group.label }}
              </div>

              <!-- Result items -->
              <div
                v-for="item in group.items"
                :key="item.id"
                :id="`palette-item-${item.id}`"
                :data-palette-id="item.id"
                class="command-palette__item"
                :class="{
                  'command-palette__item--focused':
                    flatItems[focusedIndex]?.id === item.id,
                }"
                role="option"
                :aria-selected="flatItems[focusedIndex]?.id === item.id"
                @click="handleItemClick(item)"
                @mouseenter="handleItemMouseEnter(item)"
              >
                <span
                  class="command-palette__icon"
                  aria-hidden="true"
                >{{ categoryIcon(item.category) }}</span>
                <span class="command-palette__label">
                  <template
                    v-for="(seg, si) in buildHighlightSegments(
                      item.label,
                      item.matchIndices,
                    )"
                    :key="si"
                  >
                    <mark
                      v-if="seg.highlighted"
                      class="command-palette__match"
                    >{{ seg.text }}</mark>
                    <span v-else>{{ seg.text }}</span>
                  </template>
                </span>
                <kbd
                  v-if="item.hint && item.category === 'commands'"
                  class="command-palette__shortcut-hint"
                >{{ item.hint }}</kbd>
                <span
                  v-else-if="item.hint"
                  class="command-palette__hint"
                >{{ item.hint }}</span>
              </div>
            </template>
          </div>

          <!-- Empty state -->
          <div
            v-else-if="query.length > 0"
            class="command-palette__empty"
          >
            No results match your search.
          </div>

          <!-- Screen reader status -->
          <div
            class="command-palette__status"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {{ statusText }}
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.command-palette__backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 15vh;
  background-color: rgba(0, 0, 0, 0.5);
}

.command-palette__panel {
  width: 100%;
  max-width: 600px;
  max-height: 400px;
  display: flex;
  flex-direction: column;
  background-color: var(--surface);
  border: 1px solid var(--stroke);
  border-radius: 8px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
  overflow: hidden;
}

.command-palette__search {
  display: flex;
  align-items: center;
  padding: 0.75rem;
  border-bottom: 1px solid var(--stroke);
  gap: 0.5rem;
}

.command-palette__input {
  flex: 1;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-default);
  font-family: var(--font-input);
  font-size: 1rem;
  line-height: 1.5;
}

.command-palette__input::placeholder {
  color: var(--text-muted);
}

.command-palette__shortcut-hint {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-muted);
  background-color: var(--surface-hover);
  border: 1px solid var(--stroke);
  border-radius: 3px;
  padding: 0.1rem 0.35rem;
  flex-shrink: 0;
}

.command-palette__results {
  overflow-y: auto;
  padding: 4px 0;
}

.command-palette__category-header {
  font-size: 10px;
  font-weight: 600;
  color: var(--text-secondary);
  text-transform: uppercase;
  padding: 8px 12px 4px;
  user-select: none;
}

.command-palette__item {
  display: flex;
  align-items: center;
  padding: 6px 12px;
  min-height: 32px;
  cursor: pointer;
  font-size: 12px;
  color: var(--text-default);
  gap: 8px;
}

.command-palette__item--focused {
  background-color: var(--surface-hover);
  border-left: 2px solid var(--info);
  padding-left: 10px;
}

.command-palette__icon {
  flex-shrink: 0;
  font-size: 10px;
  width: 1.2em;
  text-align: center;
}

.command-palette__label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.command-palette__match {
  color: var(--info);
  background: transparent;
  font-weight: 600;
}

.command-palette__hint {
  font-size: 10px;
  color: var(--text-muted);
  flex-shrink: 0;
  white-space: nowrap;
}

.command-palette__empty {
  padding: 1.5rem;
  text-align: center;
  font-size: 12px;
  color: var(--text-secondary);
}

.command-palette__status {
  /* Visually hidden but available to screen readers */
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

/* Transitions */
.command-palette-transition-enter-active {
  transition: opacity var(--transition-fast);
}

.command-palette-transition-leave-active {
  transition: none;
}

.command-palette-transition-enter-from {
  opacity: 0;
}
</style>
