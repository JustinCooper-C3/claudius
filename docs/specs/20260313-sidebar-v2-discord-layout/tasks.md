# Tasks: Sidebar V2 Discord Layout

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Create SidebarRailBadge component
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarRailBadge.vue`
- **Requirements:** R-002.1, R-002.2, R-002.5, R-002.6, R-002.7, R-002.8, R-003.2, R-003.3, R-003.4, R-003.5, R-004.1, R-004.2, R-004.3, R-004.4, R-008.1 (tab role), R-008.4, R-008.7
- **Effort:** L
- **Details:**
  Create the leaf badge component with these features:
  - Props: `group` (GroupRecord | null), `badgeType` ('all' | 'group' | 'ungrouped' | 'add'), `isActive` (boolean), `status` (GroupStatus object)
  - Badge text: 2-letter uppercase abbreviation from group name, `**` for All, `..` for Ungrouped, `+` for Add
  - Active state styling: `--primary` background, `--text-inverse` color, 3px `--accent` left border
  - Hover state (non-active): `--surface-hover` background, shorter muted left border
  - Status indicator dot at bottom-right: error (red static), running (amber pulsing 2s), done (green static + count)
  - CSS-only tooltips: plain (group name) for idle, rich (name + project count + per-status breakdown) for groups with status. Use `.has-status` class toggle pattern from playground.
  - Tooltip positioned right of badge: `left: calc(100% + 10px)`, `pointer-events: none`
  - Add badge: dashed border, `+` character, green hover state
  - Emits: `select`, `contextmenu` (MouseEvent)
  - ARIA: `role="tab"`, `aria-selected`, `aria-label` with full group name
  - Focus ring: `:focus-visible` only
  - Reference: playground CSS classes `.rail-badge`, `.badge-status`, `.tooltip`, `.status-tooltip`
- **Done when:** Badge renders all 4 types correctly, active/hover states work, status dots display per priority, tooltips show on hover, ARIA attributes present
- **Depends on:** None

### T-002: Create SidebarRail component
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarRail.vue`
- **Requirements:** R-001.1 (rail region), R-001.5, R-001.6, R-002.2, R-002.3, R-002.4, R-002.8, R-005.1, R-005.2, R-005.3, R-005.4, R-005.5, R-005.6, R-005.7, R-008.1, R-008.2, R-008.3, R-008.5, R-008.6
- **Effort:** L
- **Details:**
  Create the rail container that renders badges in order:
  - All badge (top) → divider → sorted group badges from `store.sortedGroups` → ungrouped badge (conditional: only when ungrouped projects exist) → divider → add button (bottom)
  - Props: `selectedGroupId` (string). Emits: `select-group` (string)
  - Clicking a badge emits `select-group` with the group's ID
  - "+" button calls `store.createGroup()` via `window.prompt()` for name input
  - Keyboard navigation: Arrow Up/Down moves focus between badges (wrapping), Enter/Space activates
  - Right-click context menu on named group badges using `BaseContextMenu`:
    - Items: "Rename group" (prompt + `store.renameGroup()`), "Delete group" (`store.deleteGroup()`), "Clear all alerts" (conditional on non-idle status, no-op until status wiring)
    - Suppressed on All, Ungrouped, and Add badges
  - `role="tablist"` with `aria-orientation="vertical"`
  - `aria-live="polite"` visually hidden region for status change announcements
  - Vertical scroll: `overflow-y: auto; overflow-x: hidden`
  - Background: `var(--sunken)`, right border: `1px solid var(--stroke)`
  - Reference: playground JS `renderRail()`, `makeBadge()`, context menu logic
- **Done when:** Rail renders all badges in correct order, selection updates on click, keyboard nav works (arrows + enter/space), context menu opens on right-click with correct items, ARIA attributes present, scrolls vertically on overflow
- **Depends on:** T-001

## Core Implementation

### T-003: Create SidebarContentPanel component
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarContentPanel.vue`
- **Requirements:** R-006.1, R-006.2, R-006.3, R-006.4, R-008.1 (tabpanel role)
- **Effort:** S
- **Details:**
  Create the content panel component:
  - Props: `groupId` (string), `groupName` (string), `projectCount` (number)
  - Header: group name in `--font-heading` at 8px + project count in `--text-muted`, separated from body by 1px `--stroke` border
  - When groupId is 'all': header shows "All Projects"
  - Body: placeholder text "Projects will appear here" centered as empty state
  - `role="tabpanel"` for accessibility
  - Background: `var(--surface)`
  - Scrollable body container for future Layer 1 content
  - Reference: playground CSS classes `.content-panel`, `.content-header`, `.content-list`
- **Done when:** Header displays group name and count, placeholder body renders, tabpanel role present, styling matches playground
- **Depends on:** None

### T-004: Restructure TheSidebar.vue
- **Status:** [x]
- **Files:** `src/components/sidebar/TheSidebar.vue`
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4, R-001.6, R-007.5
- **Effort:** M
- **Details:**
  Restructure TheSidebar from single-column to two-panel layout:
  - Change outer aside from `flex-direction: column` to `flex-direction: row`
  - Left panel: `<SidebarRail>` with `width: 48px; flex-shrink: 0`
  - Right panel: `<SidebarContentPanel>` with `flex: 1`
  - 1px `--stroke` border between rail and content panel (on rail's right edge)
  - Remove old header (title + "+" button + spinner), body (SidebarGroupList), and footer (hidden toggle)
  - Local `selectedGroupId` ref (default: `'all'`), passed as prop to Rail and ContentPanel
  - Compute `selectedGroupName` and `selectedProjectCount` from store based on `selectedGroupId`
  - Keep `isVisible` prop and `v-show` behavior unchanged
  - Keep resize handle at right edge — `useSidebarResize` controls total width, rail stays 48px
  - Keep `isDragging` class binding
  - Import SidebarRail, SidebarContentPanel (remove SidebarGroupList import)
- **Done when:** Two-panel layout renders correctly, rail at 48px, content panel fills remaining width, resize handle works (rail stays 48px, content absorbs change), isVisible toggling works, no visual regression vs playground
- **Depends on:** T-002, T-003

### T-005: Delete old tree-style components and update barrel
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarGroupList.vue`, `src/components/sidebar/SidebarGroupHeader.vue`, `src/components/sidebar/index.ts`
- **Requirements:** R-007.1, R-007.2, R-007.3, R-007.4
- **Effort:** S
- **Details:**
  - Delete `SidebarGroupList.vue`
  - Delete `SidebarGroupHeader.vue`
  - Update barrel export (`index.ts`) to export `TheSidebar` (keep), and optionally `SidebarRail`, `SidebarRailBadge`, `SidebarContentPanel` if they need to be consumed externally
  - Verify no remaining imports reference the deleted components: search codebase for `SidebarGroupList` and `SidebarGroupHeader`
  - Verify `App.vue` still works with `<TheSidebar :is-visible="..." />`
- **Done when:** Old files deleted, barrel updated, no broken imports, app compiles and renders
- **Depends on:** T-004

## Integration

### T-006: Create useGroupStatus composable
- **Status:** [x]
- **Files:** `src/composables/useGroupStatus.ts`
- **Requirements:** R-003.1, R-003.6
- **Effort:** M
- **Details:**
  Create the status aggregation composable:
  - Export `useGroupStatus()` function
  - Export `GroupStatus` type: `{ priority: 'idle' | 'running' | 'done' | 'error'; errorCount: number; runningCount: number; doneCount: number }`
  - `getGroupStatus(groupId: string): GroupStatus` — for now returns all-idle (graceful degradation)
  - Priority cascade logic (for when real data is available): error > running > done > idle
  - The composable reads from `useBrowserStore` to resolve group → projects → sessions
  - Design the internal `computeAggregateStatus()` function to accept a list of session states and return `GroupStatus` — this is the testable core
  - Export `computeAggregateStatus` for direct unit testing
  - When the store eventually adds `sessionStates: Map<string, SessionStatus>`, the composable will iterate sessions and look up their states
- **Done when:** Composable returns all-idle for all groups, `computeAggregateStatus` correctly implements priority cascade when given mock data, types exported cleanly
- **Depends on:** None

### T-007: Wire tooltips and context menus on badges
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarRail.vue`, `src/components/sidebar/SidebarRailBadge.vue`
- **Requirements:** R-004.1, R-004.2, R-004.3, R-004.4, R-005.1, R-005.2, R-005.3, R-005.4, R-005.5, R-005.6, R-005.7
- **Effort:** M
- **Details:**
  Wire the tooltip and context menu systems into the rail + badge components:
  - Connect `useGroupStatus` composable to SidebarRail — compute status per group and pass to each SidebarRailBadge
  - Ensure tooltip content varies based on status: plain (name only) for idle, rich (name + counts) for non-idle
  - Wire context menu in SidebarRail:
    - On badge `contextmenu` emit, open `BaseContextMenu` at event coordinates
    - Menu items: "Rename group" (calls `window.prompt()` then `store.renameGroup()`), "Delete group" (`store.deleteGroup()`), "Clear all alerts" (shown only when `status.priority !== 'idle'`)
    - Context menu suppressed on All, Ungrouped, Add badges
    - Menu uses `role="menu"` with keyboard navigation (already handled by BaseContextMenu)
  - Verify BaseContextMenu `@select` handler dispatches correct store actions
- **Done when:** Tooltips show correct content based on status, context menu opens on right-click with correct items per group, menu actions dispatch to store, suppressed on special badges
- **Depends on:** T-002, T-006

## Testing

### T-008: Unit tests for useGroupStatus composable
- **Status:** [x]
- **Files:** `src/composables/useGroupStatus.spec.ts`
- **Requirements:** R-003.1
- **Effort:** M
- **Details:**
  Write unit tests for the status aggregation composable:
  - Test `computeAggregateStatus` with various session state combinations:
    - All idle → `{ priority: 'idle', errorCount: 0, runningCount: 0, doneCount: 0 }`
    - Mix of running + done → priority is 'running' (running > done)
    - Mix of error + running + done → priority is 'error' (error > all)
    - Only done → priority is 'done' with correct count
    - Empty session list → idle
    - Single error → priority is 'error', errorCount is 1
  - Test `getGroupStatus` returns idle for all groups (graceful degradation)
  - Add `makeGroupStatus()` factory to `src/test/factories.ts` if not already present
  - Expected: ~8-12 test cases
  - Mock: `useBrowserStore` (mock at module level)
- **Done when:** All priority cascade scenarios covered, edge cases tested, tests pass
- **Depends on:** T-006

### T-009: Unit tests for SidebarRailBadge and SidebarRail
- **Status:** [x]
- **Files:** `src/components/sidebar/SidebarRailBadge.spec.ts`, `src/components/sidebar/SidebarRail.spec.ts`
- **Requirements:** R-002.1, R-002.2, R-002.4, R-002.5, R-002.8, R-003.2, R-003.3, R-003.4, R-005.6, R-008.1, R-008.2, R-008.3
- **Effort:** L
- **Details:**
  Write unit tests for badge and rail components:
  **SidebarRailBadge tests:**
  - Renders correct 2-letter abbreviation from group name
  - Renders `**` for All badge type, `..` for Ungrouped, `+` for Add
  - Applies active class and styling when `isActive` is true
  - Renders status dot with correct CSS class for each priority
  - Renders done count when priority is 'done' and doneCount > 0
  - No status dot when priority is 'idle'
  - Has `role="tab"` and correct `aria-selected` value
  - Has `aria-label` with full group name
  - Emits `select` on click
  - Emits `contextmenu` on right-click (for group type only)
  - Expected: ~12-15 test cases

  **SidebarRail tests:**
  - Renders All badge at top, group badges in sortedGroups order, ungrouped badge conditional, add button at bottom
  - Hides ungrouped badge when no ungrouped projects exist
  - Shows ungrouped badge when ungrouped projects exist
  - Emits `select-group` when a badge is clicked
  - Arrow Down moves focus to next badge, Arrow Up to previous, wrapping
  - Enter/Space on focused badge emits `select-group`
  - Has `role="tablist"` with `aria-orientation="vertical"`
  - Context menu not triggered on All, Ungrouped, or Add badges
  - Expected: ~10-14 test cases

  - Mock: `useBrowserStore` (provide mock store data), `useGroupStatus`
  - Add `makeGroupRecord()` factory to `src/test/factories.ts` if not already present
- **Done when:** All badge rendering scenarios tested, rail ordering verified, keyboard nav works, ARIA attributes verified, tests pass
- **Depends on:** T-001, T-002, T-007

### T-010: Full integration verification and accessibility audit
- **Status:** [x]
- **Files:** (verification task — no new files)
- **Requirements:** R-001.1, R-001.2, R-001.3, R-001.4, R-001.5, R-001.6, R-007.4, R-007.5, R-008.1, R-008.2, R-008.3, R-008.4, R-008.5, R-008.6, R-008.7
- **Effort:** M
- **Details:**
  Final verification sweep:
  - Run `bun run type-check` — no TypeScript errors
  - Run `bun run test` — all tests pass (new + existing)
  - Run `bun run lint` — no linting errors
  - Verify app launches (`bun run tauri dev` or `bun run dev`) and sidebar renders correctly
  - Verify two-panel layout: rail at 48px, content panel fills remaining width
  - Verify resize handle: drag changes total width, rail stays 48px
  - Verify `isVisible` toggle hides/shows entire sidebar
  - Verify no remaining imports of deleted components (`SidebarGroupList`, `SidebarGroupHeader`)
  - Accessibility spot-check:
    - Tab into rail, verify focus ring visible
    - Arrow keys move between badges
    - Enter/Space activates badge
    - Screen reader announces role=tablist, role=tab, aria-selected, aria-label
    - Right-click context menu is keyboard navigable (arrows + enter)
  - Fix any issues found
- **Done when:** All type-checks, tests, and lints pass. App renders correctly. Accessibility basics verified. No broken imports.
- **Depends on:** T-005, T-008, T-009

---

## Summary

**Total:** 10/10 complete | **In Progress:** 0 | **Skipped:** 0

## Review

_Not yet reviewed. Run `/spec-review sidebar-v2-discord-layout` to analyze this document against the codebase._
