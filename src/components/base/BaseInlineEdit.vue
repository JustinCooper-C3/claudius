<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'

interface Props {
  /** Current value to display/edit. */
  value: string
  /** Whether editing mode is active. */
  active: boolean
  /** Placeholder text for the input. */
  placeholder?: string
}

const props = withDefaults(defineProps<Props>(), {
  placeholder: '',
})

const emit = defineEmits<{
  /** Emitted when the user confirms the edit (Enter or blur). */
  confirm: [newValue: string]
  /** Emitted when the user cancels the edit (Escape). */
  cancel: []
}>()

// Reactive State

const inputRef = ref<HTMLInputElement | null>(null)
const editValue = ref(props.value)

// Methods

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault()
    emit('confirm', editValue.value)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    emit('cancel')
  }
}

function handleBlur() {
  emit('confirm', editValue.value)
}

// Watchers

watch(
  () => props.active,
  async (isActive) => {
    if (isActive) {
      editValue.value = props.value
      await nextTick()
      inputRef.value?.focus()
      inputRef.value?.select()
    }
  },
)

watch(
  () => props.value,
  (newVal) => {
    if (!props.active) {
      editValue.value = newVal
    }
  },
)
</script>

<template>
  <input
    v-if="active"
    ref="inputRef"
    v-model="editValue"
    class="inline-edit__input"
    type="text"
    :placeholder="placeholder"
    @keydown="handleKeydown"
    @blur="handleBlur"
  />
  <span v-else class="inline-edit__display">
    <slot>{{ value }}</slot>
  </span>
</template>

<style scoped>
.inline-edit__input {
  background: transparent;
  border: 1px solid var(--info);
  border-radius: var(--radius-sm);
  color: var(--text-default);
  font-family: var(--font-input);
  font-size: inherit;
  font-weight: inherit;
  padding: 0 0.2rem;
  width: 100%;
  min-width: 0;
  outline: none;
}

.inline-edit__display {
  display: inline-block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
