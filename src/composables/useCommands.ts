import { onMounted, onUnmounted } from 'vue'

import type { Command } from '@/types'

import { registerCommand, unregisterCommand } from './useCommandRegistry'

/**
 * Registers an array of commands on mount and deregisters them on unmount.
 * This is the primary API for components to register keyboard-driven actions.
 *
 * Commands are static for the component lifetime — no reactive input.
 */
export function useCommands(definitions: Command[]): void {
  onMounted(() => {
    for (const def of definitions) {
      registerCommand(def)
    }
  })
  onUnmounted(() => {
    for (const def of definitions) {
      unregisterCommand(def.id)
    }
  })
}
