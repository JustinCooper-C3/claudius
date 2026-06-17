# Sidebar Architecture Cleanup

## Overview

The project tree sidebar (`TheSidebar.vue` and its child components) has accumulated structural, accessibility, and visual debt during the rapid Phase 1.3/1.4 buildout. This spec addresses 18 confirmed gaps spanning ARIA compliance, component architecture, performance, and CSS consistency.

**Date:** 2026-03-10
**Status:** Requirements
**Priority:** P1 (blocking accessibility compliance, contributing to maintenance cost)

---

## User Stories

### US-1: Screen reader user navigates the project tree
**As a** screen reader user,
**I want** the sidebar to expose a valid ARIA tree structure with labeled items, levels, and focus tracking,
**so that** I can navigate projects and sessions without sighted assistance.

**Acceptance Criteria:**
- Tree container uses `role="tree"` with `aria-label`
- Groups use `role="treeitem"` with `aria-expanded` and `aria-level="1"`
- Projects use `role="treeitem"` with `aria-expanded` and `aria-level="2"`
- Sessions use `role="treeitem"` with `aria-level="3"` (not `role="option"`)
- Session containers use `role="group"` (not `role="listbox"`)
- `aria-activedescendant` on the tree container tracks the keyboard-focused item
- Each tree item has a unique `id` attribute for `aria-activedescendant` referencing
- Tree items have `aria-label` describing their content

### US-2: Keyboard-only user navigates to and selects sessions
**As a** keyboard-only user,
**I want** arrow keys to traverse sessions (not just groups and projects),
**so that** I can select a session without using a mouse.

**Acceptance Criteria:**
- `visibleItemIds` includes session IDs (`session:<id>`) when parent project is expanded
- ArrowDown/ArrowUp moves focus through groups, projects, and sessions
- Enter/Space on a focused session selects it (same as click)
- ArrowRight on a project expands it; ArrowLeft collapses it
- ArrowRight on a session is a no-op (leaf node)
- Home/End jump to first/last visible item including sessions

### US-3: Developer maintains ungrouped section without duplication
**As a** developer working on the sidebar,
**I want** the ungrouped projects section to reuse `ProjectGroup` instead of reimplementing it inline,
**so that** bug fixes and features apply uniformly.

**Acceptance Criteria:**
- Ungrouped section in `TheSidebar.vue` renders via `ProjectGroup` component
- No duplicate CSS for ungrouped header, chevron, count badge, or project list
- Ungrouped group supports the same interactions as named groups (collapse, expand, context menu, drag-drop)
- Ungrouped section gains context menu support (currently returns early with no menu)

### US-4: Developer adds new session events without relay boilerplate
**As a** developer adding a new interaction to sessions,
**I want** events to flow from deep components to `TheSidebar` without manually threading emits through every layer,
**so that** adding a feature doesn't require touching 4 files.

**Acceptance Criteria:**
- Event relay chain (SessionItem -> ArchiveSection -> ProjectItem -> ProjectGroup -> TheSidebar) is replaced with a provide/inject pattern or composable
- Adding a new session action requires changes in at most 2 files (the leaf component and the sidebar/handler)
- Existing interactions (select, ctrl-click, shift-click, context-menu, drag-start) work identically after refactor

### US-5: User sees clear visual hierarchy in nested tree
**As a** user scanning the sidebar,
**I want** tree levels to have consistent, increasing indentation,
**so that** I can instantly tell which sessions belong to which project and group.

**Acceptance Criteria:**
- A `--tree-indent` CSS custom property defines the base indent unit (e.g., 12px)
- Group headers: indent level 0 (no indent)
- Project headers: indent = 1 * `--tree-indent`
- Session items: indent = 2 * `--tree-indent`
- Config sub-items: indent = 2 * `--tree-indent`; config sessions: 3 * `--tree-indent`
- Archive section inherits its parent's indent level + 1
- Indentation is visually distinct (no reliance on subtle 0.25rem differences)

### US-6: User sees consistent expand/collapse chevrons
**As a** user,
**I want** all expand/collapse indicators to behave the same way,
**so that** the UI feels polished and predictable.

**Acceptance Criteria:**
- All chevrons use the same base character and rotation logic
- Collapsed state: chevron points right
- Expanded state: chevron points down
- Transition animation is consistent across groups, projects, and archive sections

### US-7: User creates a new group via inline input (not browser prompt)
**As a** user creating a new group from the "Move to group > + New group..." context menu action,
**I want** an inline input to appear in the sidebar (like the existing `NewGroupInput`),
**so that** the native `window.prompt()` dialog doesn't break the app's visual language.

**Acceptance Criteria:**
- `window.prompt()` call is removed from `handleMenuSelect`
- "Move to group > + New group..." triggers the existing `NewGroupInput` component or an equivalent inline flow
- After confirming the new group name, the project is moved to the newly created group

### US-8: User right-clicks ungrouped section header
**As a** user,
**I want** a context menu on the "Ungrouped" header,
**so that** I can collapse all ungrouped projects or perform group-level actions.

**Acceptance Criteria:**
- Right-clicking "Ungrouped" header shows a context menu (no longer returns early)
- Menu includes at minimum: "Collapse all projects"
- Ungrouped context menu does not include "Rename" or "Delete" (those are named-group-only)

### US-9: Archive expand state persists across re-renders
**As a** user who expanded an archive section,
**I want** the expanded state to persist when the component re-renders,
**so that** I don't lose my place when sessions update.

**Acceptance Criteria:**
- Archive expanded state is stored in `useBrowserStore` (keyed by project ID), not in a local `ref`
- Expanding/collapsing archive survives parent re-render and sidebar search clear

### US-10: CSS uses consistent tokens and avoids duplication
**As a** developer maintaining sidebar styles,
**I want** all spacing, radii, and shadows to use design tokens,
**so that** visual consistency is automatic and theme changes propagate.

**Acceptance Criteria:**
- No hardcoded `rgba()` shadows -- use `--shadow-*` tokens
- No hardcoded `border-radius` values -- use `--radius-*` tokens
- Spacing uses `rem` consistently (no mixed `px` / `rem` for the same concept)
- Duplicated button styles (new-session, add-config, config-new) extracted to a shared class or token set
- Ungrouped CSS classes removed (replaced by ProjectGroup reuse)

---

## Scope

### In Scope
- ARIA tree structure correction (roles, levels, labels, activedescendant)
- Keyboard navigation extension to sessions
- Ungrouped section refactor to reuse ProjectGroup
- Event relay chain simplification (provide/inject or composable)
- CSS token system for indentation, radii, and shadows
- Chevron unification
- `window.prompt()` replacement
- Ungrouped context menu
- Archive state persistence
- Map pre-computation performance fix
- CSS cleanup (dedup, tokenize, consistent units)
- Header hover state

### Out of Scope
- New features (no new sidebar functionality)
- Search algorithm changes
- Drag-and-drop behavior changes
- Session state indicators (running/error dots)
- Theme system or light mode
- Mobile/responsive layout

---

## Dependencies

| Dependency | Type | Notes |
|-----------|------|-------|
| `docs/standards/accessibility.md` | Standard | ARIA tree requirements |
| `docs/patterns/vue-keyboard-nav.ts` | Pattern | Keyboard nav composable pattern |
| `docs/ux/project-session-ux.md` | UX | Locked sidebar hierarchy and density targets |
| `src/assets/styles/main.css` | Code | Existing CSS custom properties |
| `src/stores/useBrowserStore.ts` | Code | Store for archive state persistence |

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA tree requirements, focus management, keyboard nav |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Composable structure for arrow key navigation |
| Project Session UX | `docs/ux/project-session-ux.md` | Locked sidebar hierarchy, density targets, interaction patterns |
| Coding Standards | `docs/standards.md` | Component naming, BEM CSS, barrel exports |
| Vue Context Menu Pattern | `docs/patterns/vue-context-menu.vue` | Context menu ARIA pattern |
