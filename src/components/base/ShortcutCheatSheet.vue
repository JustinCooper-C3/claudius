<script setup lang="ts">
import { computed } from 'vue'

import { usePixelarticons } from '@/composables/usePixelarticons'
import { useCommands } from '@/composables/useCommands'
import { useContextFlag } from '@/composables/useContextFlag'
import {
  cheatSheetOpen,
  formatKeyComboForDisplay,
  getBindingForCommand,
  getCommands,
} from '@/composables/useCommandRegistry'

const { getSvg } = usePixelarticons()

// Register cheatSheet.close command — fires when Escape is pressed and
// the cheat sheet is open (binding already in DEFAULT_BINDINGS).
useCommands([
  {
    id: 'cheatSheet.close',
    label: 'Close Cheat Sheet',
    group: 'App',
    when: ['modalOpen'],
    handler: () => {
      cheatSheetOpen.value = false
    },
  },
])

// Set modalOpen context flag so other shortcuts are suppressed while open
useContextFlag('modalOpen', cheatSheetOpen)

const groupedCommands = computed(() => {
  const cmds = getCommands()
  const groups = new Map<string, { id: string; label: string; keyLabel: string }[]>()
  // First non-empty groupDescription per group wins (T-015): lets command
  // owners document group-level caveats (e.g. the Terminal group's
  // Ctrl+Alt+Arrow / Intel graphics hotkey collision note).
  const descriptions = new Map<string, string>()

  for (const cmd of cmds.values()) {
    // Skip the cheatSheet.close command itself: not useful to display
    if (cmd.id === 'cheatSheet.close') continue

    const key = getBindingForCommand(cmd.id)
    const keyLabel = key ? formatKeyComboForDisplay(key) : ''
    const group = groups.get(cmd.group) ?? []
    group.push({ id: cmd.id, label: cmd.label, keyLabel })
    groups.set(cmd.group, group)
    if (cmd.groupDescription && !descriptions.has(cmd.group)) {
      descriptions.set(cmd.group, cmd.groupDescription)
    }
  }

  // Sort groups alphabetically, sort commands within each group alphabetically
  return Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, commands]) => ({
      name,
      description: descriptions.get(name) ?? null,
      commands: commands.sort((a, b) => a.label.localeCompare(b.label)),
    }))
})

function close() {
  cheatSheetOpen.value = false
}

function handleBackdropClick(e: MouseEvent) {
  if (e.target === e.currentTarget) {
    close()
  }
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    close()
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      class="cheat-sheet__overlay"
      tabindex="-1"
      @click="handleBackdropClick"
      @keydown="handleKeydown"
    >
      <div
        class="cheat-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
      >
        <div class="cheat-sheet__header">
          <span
            class="cheat-sheet__icon"
            aria-hidden="true"
            v-html="getSvg('keyboard')"
          />
          <span class="cheat-sheet__title">Keyboard Shortcuts</span>
          <button
            class="cheat-sheet__close"
            type="button"
            title="Close"
            aria-label="Close keyboard shortcuts"
            @click="close"
          >
            <span aria-hidden="true" v-html="getSvg('close')" />
          </button>
        </div>
        <div class="cheat-sheet__body">
          <div
            v-for="group in groupedCommands"
            :key="group.name"
            class="cheat-sheet__group"
          >
            <div class="cheat-sheet__group-header">{{ group.name }}</div>
            <p
              v-if="group.description"
              class="cheat-sheet__group-description"
            >
              {{ group.description }}
            </p>
            <div
              v-for="cmd in group.commands"
              :key="cmd.id"
              class="cheat-sheet__row"
            >
              <span class="cheat-sheet__label">{{ cmd.label }}</span>
              <kbd v-if="cmd.keyLabel" class="cheat-sheet__kbd">{{ cmd.keyLabel }}</kbd>
              <span v-else class="cheat-sheet__unbound">&mdash;</span>
            </div>
          </div>
          <div v-if="groupedCommands.length === 0" class="cheat-sheet__empty">
            No commands registered
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.cheat-sheet__overlay {
  position: fixed;
  inset: 0;
  z-index: 1100;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  outline: none;
}

.cheat-sheet {
  background: var(--surface-elevated, #1e1e1e);
  border: 1px solid var(--stroke, #444);
  box-shadow: var(--shadow-lg, 0 8px 32px rgba(0, 0, 0, 0.4));
  width: 440px;
  max-width: 90vw;
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.cheat-sheet__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--stroke, #444);
}

.cheat-sheet__icon {
  color: var(--text-muted, #888);
  flex-shrink: 0;
  width: 14px;
  height: 14px;
  display: inline-flex;
  align-items: center;
}

.cheat-sheet__icon :deep(svg) {
  width: 14px;
  height: 14px;
}

.cheat-sheet__title {
  flex: 1;
  font-family: var(--font-heading, monospace);
  font-size: 10px;
  font-weight: 400;
  letter-spacing: 1px;
  color: var(--text-default, #e0e0e0);
  text-transform: uppercase;
}

.cheat-sheet__close {
  background: transparent;
  border: none;
  color: var(--text-muted, #888);
  cursor: pointer;
  padding: 2px 6px;
  transition: color var(--transition-fast, 100ms), background var(--transition-fast, 100ms);
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
}

.cheat-sheet__close :deep(svg) {
  width: 13px;
  height: 13px;
}

.cheat-sheet__close:hover {
  background: var(--surface-hover, #333);
  color: var(--text-default, #e0e0e0);
}

.cheat-sheet__body {
  overflow-y: auto;
  flex: 1;
  padding: 8px 0;
}

.cheat-sheet__group {
  padding: 4px 0;
}

.cheat-sheet__group-header {
  font-family: var(--font-heading, monospace);
  font-size: 10px;
  font-weight: 400;
  letter-spacing: 1px;
  color: var(--text-muted, #888);
  text-transform: uppercase;
  padding: 8px 16px 4px;
  border-bottom: 1px solid var(--stroke-subtle, #333);
  margin-bottom: 2px;
}

.cheat-sheet__group-description {
  font-family: var(--font-body, sans-serif);
  font-size: 10px;
  line-height: 1.4;
  color: var(--text-muted, #888);
  padding: 2px 16px 4px;
  margin: 0;
}

.cheat-sheet__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 16px;
}

.cheat-sheet__label {
  font-family: var(--font-body, monospace);
  font-size: 12px;
  color: var(--text-default, #e0e0e0);
}

.cheat-sheet__kbd {
  font-family: var(--font-body, monospace);
  font-size: 10px;
  color: var(--text-secondary, #bbb);
  background: var(--surface, #2a2a2a);
  border: 1px solid var(--stroke, #444);
  padding: 1px 6px;
  min-width: 24px;
  text-align: center;
}

.cheat-sheet__unbound {
  font-family: var(--font-body, monospace);
  font-size: 10px;
  color: var(--text-muted, #666);
}

.cheat-sheet__empty {
  padding: 16px;
  font-family: var(--font-body, monospace);
  font-size: 12px;
  color: var(--text-muted, #888);
  text-align: center;
}
</style>
