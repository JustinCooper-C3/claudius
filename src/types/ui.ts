// ---------------------------------------------------------------------------
// UI types — shared across base components
// ---------------------------------------------------------------------------

/** A single item in a context menu. */
export interface ContextMenuItem {
  /** Display label. Ignored when separator is true. */
  label?: string
  /** Action identifier emitted on select. */
  action?: string
  /** Whether this item is disabled (grayed out, not selectable). */
  disabled?: boolean
  /** Whether this item is a visual separator line. */
  separator?: boolean
  /** Nested submenu items. Opens on hover. */
  submenu?: ContextMenuItem[]
  /** Optional CSS class name applied to the menu item element (e.g., 'context-menu__item--danger'). */
  className?: string
}
