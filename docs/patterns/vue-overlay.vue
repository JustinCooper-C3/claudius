<!--
  Pattern: Command Palette / Overlay
  Location: src/components/CommandPalette.vue (or similar overlay components)

  Usage:
    <CommandPalette
      :open="paletteOpen"
      @close="paletteOpen = false"
      @select="handleSelect"
    >
      <template #default="{ item }">
        <div class="result-row">
          <span class="result-row__icon">{{ item.icon }}</span>
          <span class="result-row__label">{{ item.label }}</span>
          <span class="result-row__hint">{{ item.hint }}</span>
        </div>
      </template>
    </CommandPalette>

  Features:
    - Centered overlay with backdrop
    - Search input at top with auto-focus
    - Results list with keyboard navigation
    - Arrow up/down, Enter to select, Escape to close
    - No scroll behind overlay
    - Custom result rendering via default slot
-->

<script setup lang="ts">
import { ref, watch, nextTick, computed, onBeforeUnmount } from 'vue'

// Props & Emits

interface Props {
  /** Whether the overlay is currently visible. */
  open: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
  /** Emitted when the user requests to close the overlay. */
  close: []
  /** Emitted when the user selects a result item. */
  select: [item: unknown]
}>()

// Reactive State

const searchRef = ref<HTMLInputElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const query = ref('')
const focusedIndex = ref(0)
const results = ref<unknown[]>([])

// Computed

const hasResults = computed(() => results.value.length > 0)

// Methods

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
      focusedIndex.value = Math.min(focusedIndex.value + 1, results.value.length - 1)
      scrollFocusedIntoView()
      break
    case 'ArrowUp':
      event.preventDefault()
      focusedIndex.value = Math.max(focusedIndex.value - 1, 0)
      scrollFocusedIntoView()
      break
    case 'Enter':
      event.preventDefault()
      if (hasResults.value) {
        emit('select', results.value[focusedIndex.value])
        emit('close')
      }
      break
  }
}

function scrollFocusedIntoView() {
  nextTick(() => {
    const list = listRef.value
    if (!list) return
    const focused = list.children[focusedIndex.value] as HTMLElement | undefined
    focused?.scrollIntoView({ block: 'nearest' })
  })
}

function handleItemClick(index: number) {
  emit('select', results.value[index])
  emit('close')
}

function lockScroll() {
  document.body.style.overflow = 'hidden'
}

function unlockScroll() {
  document.body.style.overflow = ''
}

// Watchers

watch(() => props.open, async (isOpen) => {
  if (isOpen) {
    query.value = ''
    focusedIndex.value = 0
    lockScroll()
    await nextTick()
    searchRef.value?.focus()
  } else {
    unlockScroll()
  }
})

watch(query, () => {
  // Reset selection when query changes
  focusedIndex.value = 0
  // Consumer populates results via exposed ref or by watching query
  // Replace this with actual search logic in your implementation
})

// Cleanup

onBeforeUnmount(() => {
  unlockScroll()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="overlay">
      <div
        v-if="open"
        class="overlay__backdrop"
        @click="handleBackdropClick"
        @keydown="handleKeydown"
      >
        <div class="overlay__panel" role="combobox" aria-expanded="true" aria-haspopup="listbox">
          <!-- Search input -->
          <div class="overlay__search">
            <input
              ref="searchRef"
              v-model="query"
              class="overlay__input"
              type="text"
              placeholder="Search..."
              aria-label="Search"
              aria-controls="overlay-results"
              :aria-activedescendant="hasResults ? `overlay-item-${focusedIndex}` : undefined"
              autocomplete="off"
              spellcheck="false"
            />
          </div>

          <!-- Results list -->
          <div
            v-if="hasResults"
            ref="listRef"
            id="overlay-results"
            class="overlay__results"
            role="listbox"
          >
            <div
              v-for="(item, index) in results"
              :key="index"
              :id="`overlay-item-${index}`"
              class="overlay__item"
              :class="{ 'overlay__item--focused': focusedIndex === index }"
              role="option"
              :aria-selected="focusedIndex === index"
              @click="handleItemClick(index)"
              @mouseenter="focusedIndex = index"
            >
              <slot :item="item" :index="index" :focused="focusedIndex === index">
                {{ item }}
              </slot>
            </div>
          </div>

          <!-- Empty state -->
          <div v-else-if="query.length > 0" class="overlay__empty">
            No results found.
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.overlay__backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 15vh;
  background-color: rgba(0, 0, 0, 0.5);
}

.overlay__panel {
  width: 100%;
  max-width: 600px;
  max-height: 400px;
  display: flex;
  flex-direction: column;
  background-color: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
  overflow: hidden;
}

.overlay__search {
  padding: 0.75rem;
  border-bottom: 1px solid var(--color-border);
}

.overlay__input {
  width: 100%;
  border: none;
  outline: none;
  background: transparent;
  color: var(--color-text-primary);
  font-family: var(--font-sans);
  font-size: 1rem;
  line-height: 1.5;
}

.overlay__input::placeholder {
  color: var(--color-text-muted);
}

.overlay__results {
  overflow-y: auto;
  padding: 4px 0;
}

.overlay__item {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  min-height: 32px;
  cursor: pointer;
  font-size: var(--font-size-sm);
  color: var(--color-text-primary);
}

.overlay__item--focused {
  background-color: var(--color-bg-tertiary);
  border-left: 2px solid var(--color-accent-blue);
  padding-left: 10px;
}

.overlay__empty {
  padding: 1.5rem;
  text-align: center;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

/* Transitions */

.overlay-enter-active {
  transition: opacity var(--transition-fast);
}

.overlay-leave-active {
  transition: none;
}

.overlay-enter-from {
  opacity: 0;
}
</style>
