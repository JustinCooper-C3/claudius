import { type ComputedRef, computed } from 'vue'

import { formatKeyComboForDisplay, getBindingForCommand } from './useCommandRegistry'

/**
 * Returns a computed display label for a command's current keybinding.
 *
 * Returns empty string if the command is unbound.
 * Reactive — updates when user overrides change the binding.
 */
export function useShortcutLabel(commandId: string): ComputedRef<string> {
  return computed(() => {
    const key = getBindingForCommand(commandId)
    return key ? formatKeyComboForDisplay(key) : ''
  })
}
