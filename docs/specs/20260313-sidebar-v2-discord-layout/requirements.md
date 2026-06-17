# Feature: Sidebar V2 Discord Layout

## Overview

Replace the tree-style collapsible group sidebar (Layer 0) with a Discord-style two-panel layout: a narrow group rail (48px) on the left and a content panel on the right. The tree-style approach was prototyped and validated in Layer 0, but user testing revealed that a two-panel layout eliminates the nesting problem entirely and gives each content level more horizontal space. The playground prototype (`docs/playground/sidebar-discord.html`) has been validated and serves as the visual reference.

This spec covers only the structural shell, group rail, and content panel header/placeholder. Project rows, sessions, search, and keyboard navigation are deferred to later layers.

## Glossary

| Term | Definition |
|------|------------|
| Group rail | A narrow (48px) vertical strip on the left side of the sidebar containing group badges. Always visible. |
| Badge | A 36x36px square button in the rail showing a 1-2 letter abbreviation of a group name. |
| Content panel | The right portion of the sidebar (remaining width after rail) that shows the selected group's contents. |
| Status indicator | A colored dot on a badge representing the highest-priority session state within that group's projects. |
| Priority cascade | The rule that determines which status shows on a badge: error (red, static) > running (amber, pulsing) > done (green + count) > idle (nothing). |

## User Stories

### US-001: Two-Panel Sidebar Shell

**As a** user,
**I want** the sidebar to display as a narrow group rail next to a wider content panel,
**So that** I can switch between groups quickly while seeing content for the selected group without nested tree clutter.

**Acceptance Criteria:**
- [ ] R-001.1: `TheSidebar.vue` renders two side-by-side regions: a group rail (fixed 48px width, `--sunken` background) and a content panel (remaining sidebar width, `--surface` background)
- [ ] R-001.2: The group rail is separated from the content panel by a 1px `--stroke` border
- [ ] R-001.3: The existing sidebar resize handle continues to function; the total sidebar width changes, the rail stays 48px, the content panel absorbs the width change
- [ ] R-001.4: The sidebar respects the existing `isVisible` prop from `App.vue` (show/hide behavior unchanged)
- [ ] R-001.5: The rail scrolls vertically when badges overflow, independently of the content panel
- [ ] R-001.6: The sidebar uses `--sunken` for the rail background and `--surface` for the content panel background, matching the Ink-Pixel Dark theme tokens from the validated playground

### US-002: Group Rail Badges

**As a** user,
**I want** each group to appear as a compact badge in the rail,
**So that** I can visually identify and switch groups in a small space.

**Acceptance Criteria:**
- [ ] R-002.1: Each group renders as a 36x36px badge displaying the first 2 letters of the group name, uppercased
- [ ] R-002.2: An "All" badge appears at the top of the rail (above a divider) using a distinctive icon or symbol (e.g., `**` or a star glyph), representing all projects ungrouped
- [ ] R-002.3: A "+" button appears at the bottom of the rail (below a divider) with a dashed border that invokes `store.createGroup()` to create a new group
- [ ] R-002.4: Clicking a badge sets it as the active group and updates the content panel to show that group's context
- [ ] R-002.5: The active badge shows a filled background (`--primary`) with inverse text color (`--text-inverse`)
- [ ] R-002.6: The active badge displays a 3px accent left border (`--accent`) as the active indicator
- [ ] R-002.7: Non-active badges show a hover state with `--surface-hover` background and a shorter, muted left-border indicator
- [ ] R-002.8: Badges are rendered in `store.sortedGroups` order, with an "Ungrouped" badge (letters `..`) rendered after the named groups when ungrouped projects exist

### US-003: Status Indicators on Badges

**As a** user,
**I want** group badges to show a status indicator reflecting the state of sessions within that group,
**So that** I can see at a glance which groups have running, completed, or errored sessions.

**Acceptance Criteria:**
- [ ] R-003.1: Each badge computes an aggregate status from all sessions within its group's projects using priority cascade: error > running > done > idle
- [ ] R-003.2: Error status renders a red (`--status-error` / `--danger`) static dot at the bottom-right of the badge
- [ ] R-003.3: Running status renders an amber (`--status-running` / `--accent`) pulsing dot (2s ease-in-out animation) at the bottom-right of the badge
- [ ] R-003.4: Done status renders a green (`--status-done` / `--success`) static dot at the bottom-right, with a count number adjacent when count > 0
- [ ] R-003.5: Idle status renders no indicator (badge appears clean)
- [ ] R-003.6: The store must expose session execution state data (running/done/error per session) sufficient for the rail to compute aggregate group status; if this data does not currently exist in `useBrowserStore`, it must be added as part of this spec

### US-004: Hover Tooltips on Badges

**As a** user,
**I want** to see a tooltip when hovering over a group badge,
**So that** I can see the full group name, project count, and status breakdown without clicking.

**Acceptance Criteria:**
- [ ] R-004.1: Hovering a badge for idle groups shows a plain tooltip with the group name
- [ ] R-004.2: Hovering a badge for groups with active statuses shows a rich tooltip containing: group name, project count, and a line per active status (e.g., "2 running", "1 errored", "3 finished") with colored dots
- [ ] R-004.3: Tooltips appear to the right of the badge, vertically centered, with `--elevated` background and `--stroke` border
- [ ] R-004.4: Tooltips are non-interactive (pointer-events: none) and disappear on mouse leave

### US-005: Right-Click Context Menu on Badges

**As a** user,
**I want** to right-click a group badge to access group management actions,
**So that** I can rename, delete, or clear alerts for a group without navigating away.

**Acceptance Criteria:**
- [ ] R-005.1: Right-clicking a named group badge opens a context menu with items: "Rename group", "Delete group", "Clear all alerts"
- [ ] R-005.2: "Rename group" activates an inline rename flow (reuse existing `store.renameGroup()`)
- [ ] R-005.3: "Delete group" calls `store.deleteGroup()`, which moves child projects to ungrouped
- [ ] R-005.4: "Clear all alerts" resets all done and error session states within the group to idle, updating badge indicators accordingly
- [ ] R-005.5: The "Clear all alerts" item is only shown when the group has non-idle session states
- [ ] R-005.6: The "All" badge, "Ungrouped" badge, and "+" button do not show a context menu on right-click
- [ ] R-005.7: The context menu uses `BaseContextMenu` with `role="menu"` and keyboard navigation per the accessibility standards

### US-006: Content Panel Header and Placeholder

**As a** user,
**I want** the content panel to show the selected group's name and a placeholder for future project content,
**So that** I have visual confirmation of which group is selected and a clear space for upcoming layer content.

**Acceptance Criteria:**
- [ ] R-006.1: The content panel header displays the selected group's name (heading font, `--font-heading` at 8px) and the project count for that group
- [ ] R-006.2: When the "All" group is selected, the header shows "All Projects" with the total project count
- [ ] R-006.3: The content panel body shows a placeholder empty state (e.g., "Projects will appear here" or similar) when no project list is implemented yet
- [ ] R-006.4: The content panel header is separated from the body by a 1px `--stroke` border

### US-007: Replace Tree-Style Components

**As a** developer,
**I want** the tree-style `SidebarGroupList.vue` and `SidebarGroupHeader.vue` to be replaced by the new rail + content panel components,
**So that** there is no dead code and the sidebar has a single coherent architecture.

**Acceptance Criteria:**
- [ ] R-007.1: `SidebarGroupList.vue` is deleted or fully rewritten to serve the new two-panel layout
- [ ] R-007.2: `SidebarGroupHeader.vue` is deleted (its group management logic — rename, delete, context menu, drag-reorder — is migrated to the rail badge and context menu implementations)
- [ ] R-007.3: The barrel export (`src/components/sidebar/index.ts`) is updated to export only the new component set
- [ ] R-007.4: No remaining imports reference the deleted components
- [ ] R-007.5: The `App.vue` integration continues to use `<TheSidebar :is-visible="..." />` with the same prop contract

### US-008: Accessibility

**As a** keyboard-only or assistive technology user,
**I want** the group rail to be navigable and announce state changes,
**So that** I can use the sidebar without a mouse.

**Acceptance Criteria:**
- [ ] R-008.1: The rail has `role="tablist"` with `aria-orientation="vertical"` and each badge has `role="tab"` with `aria-selected` reflecting active state
- [ ] R-008.2: Arrow Up/Down navigates between badges in the rail, wrapping at boundaries
- [ ] R-008.3: Enter or Space on a focused badge activates it (same as click)
- [ ] R-008.4: Each badge has `aria-label` with the full group name (not just the abbreviation)
- [ ] R-008.5: Status indicator state changes are announced via an `aria-live="polite"` region
- [ ] R-008.6: The "+" button has `aria-label="Create new group"`
- [ ] R-008.7: Focus rings follow the project standard: visible on `:focus-visible`, hidden on mouse click

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| Rail badge rendering | Unit | Badges render correct abbreviations, correct order, "All" at top, "+" at bottom |
| Active group selection | Unit | Clicking a badge updates the active group state, applies active class |
| Status indicator computation | Unit | Aggregate status follows priority cascade correctly given various session state combinations |
| Status indicator rendering | Unit | Correct CSS classes and dot colors applied for error/running/done/idle |
| Tooltip content | Unit | Plain tooltip for idle groups, rich tooltip for groups with status |
| Context menu actions | Unit | Rename, delete, clear alerts dispatch correct store actions |
| Content panel header | Unit | Displays correct group name and project count for selected group |
| Sidebar resize integration | Integration | Rail stays 48px, content panel absorbs width changes |
| Store status state | Unit | Session execution state (running/done/error) is tracked and queryable per session |
| Keyboard navigation | Unit | Arrow keys move focus between badges, Enter/Space activates |
| ARIA attributes | Unit | Correct roles, labels, and states on rail, badges, and content panel |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- Project rows in the content panel (Layer 1)
- Config awareness / multi-config display (Layer 2)
- Session items inside projects (Layer 3)
- Search and filtering in the content panel (Layer 4)
- Full keyboard navigation of the content panel tree (Layer 4)
- Multi-select sessions and floating action bar (Layer 4)
- Notification clearing at the individual session level — clicking a done session to acknowledge (Layer 3; the rail just shows aggregate status)
- Group drag-reorder in the rail (can be added in a polish pass; the context menu covers rename/delete)
- Persisted rail selection state across app restarts

## Dependencies

- **`useBrowserStore`** — existing store provides `sortedGroups`, `sortedProjects`, `createGroup`, `renameGroup`, `deleteGroup`, `reorderGroups`, `collapsedGroups`, `toggleGroupCollapsed`
- **Session execution state tracking** — the store currently does not track per-session running/done/error state. This is a new capability required for status indicators (R-003.6). It may be implemented as a new `Map<string, SessionStatus>` in the store, populated by provider execution events. If session status tracking is deferred, status indicators will render as idle for all badges (graceful degradation).
- **`BaseContextMenu`** — existing base component used for right-click menus
- **`useSidebarResize`** — existing composable for sidebar drag-resize
- **Ink-Pixel Dark theme** — CSS custom properties (`--sunken`, `--surface`, `--stroke`, `--accent`, etc.) must be available on `:root`

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Sidebar V2 Roadmap | `docs/roadmaps/sidebar-v2/roadmap.md` | Layer definitions, two-panel architecture, status indicator design |
| Discord Sidebar Playground | `docs/playground/sidebar-discord.html` | Validated visual prototype — CSS values, layout structure, interaction patterns |
| Layer 0 Design (replaced) | `docs/specs/20260313-sidebar-v2-layer0-groups/design.md` | Understanding what exists to be replaced; store interaction patterns |
| Coding Standards | `docs/standards.md` | Component naming, script setup mandate, composable conventions |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA roles, focus management, keyboard navigation requirements |
| ADR-009 Web Portability | `docs/adr/009-web-portability.md` | No Tauri-only APIs in components |
| Vue Context Menu Pattern | `docs/patterns/vue-context-menu.vue` | Reference for BaseContextMenu integration |
| Project & Session UX | `docs/ux/project-session-ux.md` | Visual design targets, density, typography |
| BaseContextMenu | `src/components/base/BaseContextMenu.vue` | Reuse for badge right-click menu |
| useSidebarResize | `src/composables/useSidebarResize.ts` | Reuse for sidebar resize handle |
| useBrowserStore | `src/stores/useBrowserStore.ts` | Data source for groups, projects, group management actions |

## Open Questions (Resolved)

- [x] **OQ-1: Session status — graceful degradation.** Ship with all-idle initially. The rail renders status dots when data is available but degrades to no-indicator when the store doesn't have execution state. Status wiring comes when provider events are connected (Layer 3+). No separate prerequisite spec needed.
- [x] **OQ-2: Ungrouped badge — only when ungrouped projects exist.** If zero ungrouped projects, hide the badge. If zero named groups exist (everything is ungrouped), show "All" only — no ungrouped badge needed.
- [x] **OQ-3: ARIA tablist confirmed.** `role="tablist"` on the rail, `role="tab"` on badges, `role="tabpanel"` on content panel. Semantically correct — selecting a group switches the content panel like a tab.

## Review

_Not yet reviewed. Run `/spec-review sidebar-v2-discord-layout` to analyze this document against the codebase._
