import { type Ref, onUnmounted, watch } from 'vue'

import { decrementContextFlag, incrementContextFlag } from './useCommandRegistry'

/**
 * Binds a reactive boolean ref to a named context flag in the command registry.
 *
 * Uses ref-counting (increment/decrement) so multiple components can set the
 * same flag (e.g., BaseModal and ShortcutCheatSheet both set "modalOpen")
 * without clobbering each other. The flag stays true until ALL sources clear it.
 *
 * Watches the source with `immediate: true` and decrements on unmount.
 *
 * Known flag names (string-based, no central enum per ADR-013):
 *   - `modalOpen`     : set by BaseModal, ShortcutCheatSheet
 *   - `paletteOpen`   : set by CommandPalette
 *   - `sidebarFocused`: set by TheSidebar
 *   - `hasActiveTab`  : set by useWorkspace
 *   - `inputFocused`  : set automatically by the registry focus tracker
 *   - `lightbox-open` : set by ImageLightbox.vue (T-018)
 *   - `terminalFocus` : set by TerminalPane.vue while a terminal pane owns
 *                       DOM focus (terminal-grid T-010/T-015, R-005.1);
 *                       ref-counting makes pane-to-pane focus transfer safe,
 *                       and any blur (sidebar click, palette open, pane
 *                       close, overlay state) clears the flag (R-005.5)
 */
export function useContextFlag(name: string, source: Ref<boolean>): void {
  let isActive = false

  watch(
    source,
    (val) => {
      if (val && !isActive) {
        isActive = true
        incrementContextFlag(name)
      } else if (!val && isActive) {
        isActive = false
        decrementContextFlag(name)
      }
    },
    { immediate: true },
  )

  onUnmounted(() => {
    if (isActive) {
      isActive = false
      decrementContextFlag(name)
    }
  })
}
