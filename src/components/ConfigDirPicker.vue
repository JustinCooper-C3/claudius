<script setup lang="ts">
import { computed, watch } from 'vue'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ConfigDirEntry {
  path: string
  accountName?: string
  accountEmail?: string
}

// ---------------------------------------------------------------------------
// Props & Emits
// ---------------------------------------------------------------------------

const props = defineProps<{
  configDirs: ConfigDirEntry[]
  selectedDir?: string
}>()

const emit = defineEmits<{
  select: [path: string]
}>()

// ---------------------------------------------------------------------------
// Computed
// ---------------------------------------------------------------------------

/** Display label for a config dir entry. */
function formatLabel(entry: ConfigDirEntry): string {
  if (entry.accountName && entry.accountEmail) {
    return `${entry.accountName} (${entry.accountEmail})`
  }
  if (entry.accountName) {
    return entry.accountName
  }
  // Extract the slug from the path (last segment after .claude-)
  const segments = entry.path.replace(/\\/g, '/').split('/')
  const last = segments[segments.length - 1] || entry.path
  return last.replace(/^\.claude-/, '')
}

/** Whether the picker should show (more than one option). */
const isVisible = computed(() => props.configDirs.length > 1)

// ---------------------------------------------------------------------------
// Auto-select when only one config dir exists
// ---------------------------------------------------------------------------

watch(
  () => props.configDirs,
  (dirs) => {
    if (dirs.length === 1 && dirs[0].path !== props.selectedDir) {
      emit('select', dirs[0].path)
    }
  },
  { immediate: true },
)

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

function onSelect(event: Event) {
  const target = event.target as HTMLSelectElement
  emit('select', target.value)
}
</script>

<template>
  <div v-if="isVisible" class="config-dir-picker">
    <label class="config-dir-picker__label" for="config-dir-select">
      Config
    </label>
    <select
      id="config-dir-select"
      class="config-dir-picker__select"
      :value="selectedDir"
      @change="onSelect"
    >
      <option
        v-for="entry in configDirs"
        :key="entry.path"
        :value="entry.path"
        :title="entry.path"
      >
        {{ formatLabel(entry) }}
      </option>
    </select>
  </div>
</template>

<style scoped>
.config-dir-picker {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.config-dir-picker__label {
  font-size: 10px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.config-dir-picker__select {
  font-size: 10px;
  color: var(--text-default);
  background-color: var(--base);
  border: 1px solid var(--stroke);
  border-radius: 4px;
  padding: 2px 8px;
  max-width: 200px;
  cursor: pointer;
}

.config-dir-picker__select:focus {
  outline: 1px solid var(--info);
  border-color: var(--info);
}
</style>
