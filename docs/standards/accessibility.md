# Accessibility Standards

> Minimum requirements for Claudius UI components. These are standards, not suggestions. Every component touching user interaction must comply.

---

## ARIA Requirements

| Element | Required Attributes | Notes |
|---------|-------------------|-------|
| Interactive buttons/links | `role` (if not semantic), `aria-label` or visible text | Semantic `<button>` and `<a>` get role for free |
| Lists (session list, results) | Container: `role="listbox"`, Items: `role="option"`, `aria-selected` | Selection state must be programmatically exposed |
| Tree views (sidebar) | Container: `role="tree"`, Items: `role="treeitem"`, `aria-expanded` | Expand/collapse state on group and project nodes |
| Modals / dialogs | `role="dialog"`, `aria-modal="true"`, `aria-labelledby` pointing to title | See `vue-modal.vue` pattern |
| Overlays (command palette) | `role="combobox"`, `aria-expanded`, `aria-haspopup="listbox"`, `aria-activedescendant` | See `vue-overlay.vue` pattern |
| Context menus | `role="menu"`, items: `role="menuitem"`, `aria-disabled` for disabled items | See `vue-context-menu.vue` pattern |
| Status updates | `role="status"` or container with `aria-live="polite"` | Session state changes, execution progress |
| Loading states | `aria-busy="true"` on the loading container | Remove when loading completes |
| Disabled items | `aria-disabled="true"` | Pair with visual dimming |

---

## Focus Management

| Rule | Implementation |
|------|---------------|
| Focus rings on keyboard nav | `:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }` |
| No focus rings on mouse click | `:focus:not(:focus-visible) { outline: none; }` |
| Focus trap in modals/overlays | Tab cycles within the component; see `vue-modal.vue` focus trap logic |
| Return focus on close | Store `document.activeElement` before open, restore on close |
| Auto-focus search input | Command palette and overlays focus the search input on open |
| Sidebar focus | `Ctrl+Shift+E` moves focus to the sidebar list container |

---

## Keyboard-Only Navigation

| Rule | Detail |
|------|--------|
| Mouse-free operation | Every feature must be fully usable without a mouse |
| Tab order | Follows visual layout (left to right, top to bottom) |
| Custom shortcuts | Documented in `title` attribute on the triggering element |
| Escape contract | Always dismisses, closes, or cancels the current overlay/modal/menu |
| Arrow keys in lists | See `vue-keyboard-nav.ts` composable for standard behavior |
| Enter/Space in lists | Selects the focused item |

**Required keyboard shortcuts (from UX spec):**

| Shortcut | Action | Element |
|----------|--------|---------|
| `Ctrl+B` | Toggle sidebar | Global |
| `Ctrl+P` | Open command palette | Global |
| `Ctrl+N` | New session | Global |
| `Ctrl+Enter` | Send message | ChatInput |
| `Escape` | Close overlay / dismiss | Context-dependent |

---

## Screen Reader Support

| Rule | Detail |
|------|--------|
| Meaningful alt text | Icons with semantic meaning get `aria-label`; decorative icons get `aria-hidden="true"` |
| State announcements | Selection count changes announced via `aria-live` region |
| Status changes | Session state transitions (running, error, idle) announced via `aria-live="polite"` |
| Form labels | All inputs have associated `<label>` or `aria-label` |
| Dynamic content | New messages in chat thread: container has `aria-live="polite"` or use `role="log"` |

---

## Color Contrast

| Rule | Requirement |
|------|-------------|
| Normal text (< 18px) | Minimum 4.5:1 contrast ratio (WCAG AA) |
| Large text (>= 18px or >= 14px bold) | Minimum 3:1 contrast ratio |
| Interactive element boundaries | Minimum 3:1 against adjacent colors |
| No color-only state | Always pair color with text, icon, or shape change |

**Ink-Pixel Dark palette check (against `--base: hsl(25, 20%, 4%)` / `#0D0A08`):**

| Token | Value | Ratio | Pass? |
|-------|-------|-------|-------|
| `--text-default` | `rgba(255, 248, 240, 0.87)` | ~15:1 | Yes |
| `--text-secondary` | `rgba(255, 248, 240, 0.62)` | ~11:1 | Yes |
| `--text-muted` | `rgba(255, 248, 240, 0.42)` | ~7:1 | Yes |
| `--primary` | `hsl(30, 26%, 44%)` | ~4.5:1 | Borderline -- adequate for large text (headings, focus rings) |
| `--accent` | `hsl(28, 53%, 54%)` | ~6:1 | Yes |
| `--info` | `hsl(210, 65%, 50%)` | ~5:1 | Yes |
| `--success` | `hsl(145, 55%, 42%)` | ~4.5:1 | Yes (AA for normal text) |
| `--danger` | `hsl(0, 65%, 50%)` | ~4.5:1 | Yes (AA for normal text) |
| `--warning` | `hsl(38, 85%, 55%)` | ~7:1 | Yes |

**Rule for `--primary`:** This token is borderline at ~4.5:1 for normal text. It passes WCAG AA for large text (>=18px or >=14px bold) and is used for headings and focus rings. For normal-sized interactive text, prefer `--accent` (~6:1) or `--text-default`.

---

## Component Checklist

Before merging any interactive component, verify:

- [ ] All interactive elements have accessible names (`aria-label`, visible text, or `aria-labelledby`)
- [ ] Focus is visible on keyboard navigation (`:focus-visible` styled)
- [ ] Focus is trapped in modals and overlays
- [ ] Escape key dismisses overlays, modals, and menus
- [ ] Tab order matches visual layout
- [ ] Color is not the sole indicator of state
- [ ] Loading states have `aria-busy="true"`
- [ ] Dynamic updates use `aria-live` regions where appropriate
