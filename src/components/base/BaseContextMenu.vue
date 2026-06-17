<script setup lang="ts">
import { ref, watch, nextTick, onBeforeUnmount, computed } from 'vue'

import type { ContextMenuItem } from '@/types'

interface Props {
  /** Whether the context menu is currently visible. */
  open: boolean
  /** Horizontal position (clientX from the mouse event). */
  x: number
  /** Vertical position (clientY from the mouse event). */
  y: number
  /** Menu items to display. */
  items: ContextMenuItem[]
}

const props = defineProps<Props>()

const emit = defineEmits<{
  /** Emitted when the menu should close. */
  close: []
  /** Emitted when the user selects an item. Payload is the action string. */
  select: [action: string]
}>()

// Reactive State

const menuRef = ref<HTMLElement | null>(null)
const focusedIndex = ref(-1)
const activeSubmenu = ref<number | null>(null)

// Computed

const selectableItems = computed(() =>
  props.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !item.separator && !item.disabled),
)

const adjustedPosition = computed(() => {
  const menuWidth = 200
  const menuHeight = props.items.length * 32
  const x = Math.min(props.x, window.innerWidth - menuWidth - 8)
  const y = Math.min(props.y, window.innerHeight - menuHeight - 8)
  return { x: Math.max(4, x), y: Math.max(4, y) }
})

// Methods

function handleClickOutside(event: MouseEvent) {
  if (menuRef.value && !menuRef.value.contains(event.target as Node)) {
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
      moveFocus(1)
      break
    case 'ArrowUp':
      event.preventDefault()
      moveFocus(-1)
      break
    case 'Enter':
    case ' ':
      event.preventDefault()
      selectFocused()
      break
    case 'ArrowRight':
      event.preventDefault()
      openFocusedSubmenu()
      break
    case 'ArrowLeft':
      event.preventDefault()
      activeSubmenu.value = null
      break
  }
}

function moveFocus(direction: number) {
  if (selectableItems.value.length === 0) return

  const currentSelectableIdx = selectableItems.value.findIndex(
    ({ index }) => index === focusedIndex.value,
  )
  let nextIdx = currentSelectableIdx + direction

  if (nextIdx < 0) nextIdx = selectableItems.value.length - 1
  if (nextIdx >= selectableItems.value.length) nextIdx = 0

  focusedIndex.value = selectableItems.value[nextIdx].index
}

function selectFocused() {
  const item = props.items[focusedIndex.value]
  if (item && !item.disabled && !item.separator && item.action) {
    emit('select', item.action)
    emit('close')
  }
}

function openFocusedSubmenu() {
  const item = props.items[focusedIndex.value]
  if (item?.submenu && item.submenu.length > 0) {
    activeSubmenu.value = focusedIndex.value
  }
}

function handleItemClick(item: ContextMenuItem) {
  if (item.disabled || item.separator) return
  if (item.submenu) {
    activeSubmenu.value = props.items.indexOf(item)
    return
  }
  if (item.action) {
    emit('select', item.action)
    emit('close')
  }
}

function handleSubmenuSelect(action: string) {
  emit('select', action)
  emit('close')
}

function handleItemMouseEnter(index: number) {
  focusedIndex.value = index
  const item = props.items[index]
  activeSubmenu.value = item?.submenu ? index : null
}

// Watchers

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      focusedIndex.value = -1
      activeSubmenu.value = null
      await nextTick()
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('keydown', handleKeydown)
      menuRef.value?.focus()
    } else {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeydown)
    }
  },
)

// Cleanup

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', handleClickOutside)
  document.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="menuRef"
      class="context-menu"
      :style="{ left: `${adjustedPosition.x}px`, top: `${adjustedPosition.y}px` }"
      role="menu"
      tabindex="-1"
    >
      <template v-for="(item, index) in items" :key="index">
        <!-- Separator -->
        <div
          v-if="item.separator"
          class="context-menu__separator"
          role="separator"
        />

        <!-- Menu item -->
        <div
          v-else
          class="context-menu__item"
          :class="[
            item.className,
            {
              'context-menu__item--disabled': item.disabled,
              'context-menu__item--focused': focusedIndex === index,
              'context-menu__item--has-submenu': !!item.submenu,
            },
          ]"
          role="menuitem"
          :aria-disabled="item.disabled || undefined"
          @click="handleItemClick(item)"
          @mouseenter="handleItemMouseEnter(index)"
        >
          <span class="context-menu__label">{{ item.label }}</span>
          <span v-if="item.submenu" class="context-menu__chevron"
            >&#9656;</span
          >

          <!-- Submenu -->
          <div
            v-if="item.submenu && activeSubmenu === index"
            class="context-menu context-menu--submenu"
            role="menu"
          >
            <template v-for="(sub, subIndex) in item.submenu" :key="subIndex">
              <div
                v-if="sub.separator"
                class="context-menu__separator"
                role="separator"
              />
              <div
                v-else
                class="context-menu__item"
                :class="[sub.className, { 'context-menu__item--disabled': sub.disabled }]"
                role="menuitem"
                :aria-disabled="sub.disabled || undefined"
                @click.stop="
                  sub.action &&
                    !sub.disabled &&
                    handleSubmenuSelect(sub.action)
                "
              >
                <span class="context-menu__label">{{ sub.label }}</span>
              </div>
            </template>
          </div>
        </div>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.context-menu {
  position: fixed;
  z-index: 1100;
  min-width: 180px;
  max-width: 280px;
  background-color: var(--surface);
  border: 1px solid var(--stroke);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  padding: 4px 0;
  outline: none;
}

.context-menu--submenu {
  position: absolute;
  left: 100%;
  top: -4px;
}

.context-menu__item {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  font-size: 12px;
  color: var(--text-default);
  cursor: pointer;
  user-select: none;
}

.context-menu__item--focused {
  background-color: var(--surface-hover);
}

.context-menu__item--disabled {
  color: var(--text-muted);
  cursor: default;
}

.context-menu__item--disabled.context-menu__item--focused {
  background-color: transparent;
}

.context-menu__label {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.context-menu__chevron {
  margin-left: 12px;
  font-size: 10px;
  color: var(--text-secondary);
}

.context-menu__separator {
  height: 1px;
  margin: 4px 8px;
  background-color: var(--stroke);
}

.context-menu__item--danger {
  color: var(--danger);
}

.context-menu__item--danger.context-menu__item--focused {
  background-color: var(--danger-bg);
}
</style>
