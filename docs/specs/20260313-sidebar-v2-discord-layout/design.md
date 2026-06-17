# Design: Sidebar V2 Discord Layout

## Technical Overview

Replace the tree-style collapsible group sidebar with a Discord-style two-panel layout: a narrow group rail (48px fixed) on the left and a content panel (flex: 1) on the right. `TheSidebar.vue` is restructured to host both panels. Two new leaf components (`SidebarRail`, `SidebarRailBadge`) handle group navigation, and a new `SidebarContentPanel` provides the header + placeholder body. The old tree-style components (`SidebarGroupList.vue`, `SidebarGroupHeader.vue`) are deleted. A new composable (`useGroupStatus`) encapsulates status aggregation logic with graceful degradation (all-idle until provider events are wired).

The playground prototype (`docs/playground/sidebar-discord.html`) is the visual source of truth for CSS values, layout geometry, and interaction patterns.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| Sidebar V2 Layer 0 — Group Management | Complete | Provides `useBrowserStore` group CRUD, `BaseContextMenu`, `BaseInlineEdit`, and the initial `TheSidebar` shell being restructured |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Sidebar V2 Roadmap | `docs/roadmaps/sidebar-v2/roadmap.md` | Layer definitions, two-panel architecture decision |
| Discord Sidebar Playground | `docs/playground/sidebar-discord.html` | Validated visual prototype — all CSS values, layout structure, interaction patterns |
| Layer 0 Design (replaced) | `docs/specs/20260313-sidebar-v2-layer0-groups/design.md` | Understanding store interaction patterns being carried forward |
| Coding Standards | `docs/standards.md` | Component naming, script setup mandate, BEM CSS, composable conventions |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA roles (`tablist`/`tab`/`tabpanel`), focus management, keyboard navigation |
| ADR-009 Web Portability | `docs/adr/009-web-portability.md` | No Tauri-only APIs in components |
| Vue Context Menu Pattern | `docs/patterns/vue-context-menu.vue` | Reference for BaseContextMenu integration |
| Project & Session UX | `docs/ux/project-session-ux.md` | Visual design targets, density, typography |
| BaseContextMenu | `src/components/base/BaseContextMenu.vue` | Reuse for badge right-click menu |
| useSidebarResize | `src/composables/useSidebarResize.ts` | Reuse for sidebar resize handle (total width) |
| useBrowserStore | `src/stores/useBrowserStore.ts` | Data source: `sortedGroups`, `sortedProjects`, group CRUD actions |

## Technical Approach

### Section 1: TheSidebar Restructure

`TheSidebar.vue` changes from a single-column layout (header → body → footer) to a two-panel flex row: rail (48px fixed) + content panel (flex: 1). The outer `<aside>` retains the `isVisible` prop, resize handle, and total sidebar width binding from `useSidebarResize`.

**Key details:**
- Outer aside: `display: flex; flex-direction: row` (replaces current column layout)
- Rail region: `width: 48px; flex-shrink: 0; background: var(--sunken); border-right: 1px solid var(--stroke)`
- Content panel region: `flex: 1; background: var(--surface); overflow: hidden`
- The resize handle stays at the right edge of the outer aside — it controls total sidebar width, rail stays fixed at 48px
- The old header (title + "+" button + loading spinner), body (SidebarGroupList), and footer (hidden toggle) are removed
- New group creation moves to the "+" button at the bottom of the rail
- The hidden projects toggle is deferred (not in this layer's scope — can be added to content panel header later)
- `isVisible` prop and `v-show` behavior unchanged
- A `selectedGroupId` ref (local to TheSidebar) tracks which group badge is active, defaulting to `'all'`

### Section 2: SidebarRailBadge Component

A leaf component rendering a single 36x36px badge button in the rail.

**Props:**
- `group: GroupRecord | null` — the group record, null for special badges (All, Ungrouped)
- `badgeType: 'all' | 'group' | 'ungrouped' | 'add'` — determines rendering behavior
- `isActive: boolean` — whether this badge is the selected group
- `status: { priority: 'idle' | 'running' | 'done' | 'error'; errorCount: number; runningCount: number; doneCount: number }` — aggregate status for the group

**Rendering logic:**
- Badge text: 2-letter uppercase abbreviation from group name (`group.name.slice(0, 2).toUpperCase()`), `**` for All, `..` for Ungrouped, `+` for Add
- Active state: `background: var(--primary); color: var(--text-inverse)` with 3px accent left border
- Hover state (non-active): `background: var(--surface-hover)` with shorter muted left border
- Status dot: positioned bottom-right of badge, colored per priority (error=red static, running=amber pulsing 2s, done=green static with count)
- Tooltip: plain (group name) for idle groups, rich (name + project count + per-status breakdown) for groups with status. CSS-only hover mechanism using sibling selectors (`.has-status:hover .tooltip { display: none }` / `.has-status:hover .status-tooltip { display: block }`)
- Tooltip positioned to the right of the badge: `left: calc(100% + 10px); top: 50%; transform: translateY(-50%)`
- `pointer-events: none` on tooltips
- The Add badge uses dashed border, `+` character, and calls `store.createGroup()` via emitted event

**Emits:**
- `select` — when badge is clicked
- `contextmenu: [event: MouseEvent]` — when badge is right-clicked (only for named groups)

**ARIA:**
- `role="tab"` with `aria-selected` reflecting `isActive`
- `aria-label` with full group name
- Status indicator has `aria-hidden="true"` (announced via separate live region)

### Section 3: SidebarRail Component

Container component that renders the rail column: All badge → divider → sorted group badges → ungrouped badge (conditional) → divider → add button.

**Key details:**
- Uses `store.sortedGroups` for group badge ordering
- Shows Ungrouped badge (letters `..`) only when ungrouped projects exist (computed from `store.sortedProjects.filter(p => !p.group_id)`)
- Manages `selectedGroupId` via a prop/emit pattern (prop: `selectedGroupId`, emit: `select-group`)
- Has `role="tablist"` with `aria-orientation="vertical"`
- Keyboard navigation: Arrow Up/Down moves focus between badges, wrapping at boundaries. Enter/Space activates the focused badge (same as click)
- Scrolls vertically (`overflow-y: auto; overflow-x: hidden`) independently of the content panel
- Right-click on named group badges opens context menu via `BaseContextMenu` with items: "Rename group", "Delete group", "Clear all alerts" (conditional on non-idle status)
- Context menu actions dispatch to `store.renameGroup()`, `store.deleteGroup()`, and a new clear-alerts action
- The "All" badge, "Ungrouped" badge, and "+" button suppress context menu
- An `aria-live="polite"` region (visually hidden) announces status changes

**Status aggregation:** For each group, compute aggregate status from all sessions within the group's projects. This is delegated to the `useGroupStatus` composable (Section 6).

### Section 4: SidebarContentPanel Component

Displays the selected group's context: a header bar and a scrollable placeholder body.

**Props:**
- `groupId: string` — the selected group ID ('all', a group UUID, or 'ungrouped')
- `groupName: string` — display name for the header
- `projectCount: number` — number of projects in the group

**Rendering:**
- Header: group name (`--font-heading` at 8px) + project count badge, separated from body by 1px `--stroke` border
- When "All" is selected: header shows "All Projects" with total project count
- Body: placeholder text ("Projects will appear here") as empty state for Layer 1
- Has `role="tabpanel"` for accessibility pairing with the rail's `tablist`

### Section 5: Status Aggregation — useGroupStatus Composable

A composable that provides per-group aggregate status computation.

**Location:** `src/composables/useGroupStatus.ts`

**Exported function:** `useGroupStatus()`

**Returns:**
- `getGroupStatus(groupId: string): GroupStatus` — computes aggregate status for a group
- `GroupStatus` type: `{ priority: 'idle' | 'running' | 'done' | 'error'; errorCount: number; runningCount: number; doneCount: number }`

**Implementation:**
- For now, returns `{ priority: 'idle', errorCount: 0, runningCount: 0, doneCount: 0 }` for all groups (graceful degradation per OQ-1)
- The function signature is designed to accept future session execution state data from the store
- Priority cascade: error > running > done > idle
- The composable reads from `useBrowserStore` to resolve group → projects → sessions mapping
- When the store eventually exposes a `sessionStates: Map<string, SessionStatus>` (populated by provider execution events), this composable will compute real aggregates

**Why a composable instead of inline computed:** The status aggregation logic needs unit testing independent of component rendering. Extracting it allows testing the priority cascade and count logic without mounting Vue components.

### Section 6: Context Menu Integration

Badge right-click uses `BaseContextMenu` (already exists at `src/components/base/BaseContextMenu.vue`).

**Menu items for named group badges:**
1. "Rename group" — triggers inline rename flow. Since badges are compact (36px), rename is handled via `window.prompt()` initially (inline editing on a tiny badge isn't practical). Calls `store.renameGroup(groupId, newName)`.
2. "Delete group" — calls `store.deleteGroup(groupId)`, which moves child projects to ungrouped
3. "Clear all alerts" — resets all done/error session states in the group to idle. Only shown when group has non-idle status. (No-op until status tracking is implemented; the menu item is conditionally hidden based on `useGroupStatus` output.)

**Suppressed on:** All badge, Ungrouped badge, Add button (R-005.6).

### Section 7: CSS Approach

- **Scoped styles** on each component (Vue `<style scoped>`)
- **BEM naming** with component-scoped block names: `sidebar-rail__badge`, `sidebar-rail-badge__status-dot`, `sidebar-content-panel__header`
- **Ink-Pixel Dark theme tokens** from CSS custom properties on `:root` (already defined in the app's global styles)
- **Key token usage** (matches playground exactly):
  - Rail background: `var(--sunken)`
  - Content panel background: `var(--surface)`
  - Badge background: `var(--surface)`, active: `var(--primary)`
  - Stroke separator: `var(--stroke)`
  - Status colors: `var(--status-error)` (red), `var(--status-running)` (amber), `var(--status-done)` (green)
  - Heading font: `var(--font-heading)` at 8px
  - Badge font: `var(--font-heading)` at 8px
  - Transitions: `var(--transition-fast)` (150ms)
- **Status pulse animation:** `@keyframes status-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }` with `2s ease-in-out infinite`
- **Focus rings:** `:focus-visible` only (hidden on mouse click per accessibility standards)

### Section 8: Files to Delete

- `src/components/sidebar/SidebarGroupList.vue` — replaced by SidebarRail
- `src/components/sidebar/SidebarGroupHeader.vue` — replaced by SidebarRailBadge + context menu in SidebarRail

These components contain group management logic (rename, delete, collapse toggle, drag-reorder) that is migrated to:
- Rename/delete → context menu in SidebarRail
- Collapse toggle → replaced by rail badge selection (no collapse needed — selecting a badge switches the content panel)
- Drag-reorder → deferred (out of scope for this layer; context menu covers rename/delete)

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `src/components/sidebar/SidebarRailBadge.vue` | Create | Single badge component: abbreviation, active indicator, status dot, tooltip, ARIA tab role |
| `src/components/sidebar/SidebarRail.vue` | Create | Rail container: renders badges from store, manages keyboard nav, context menu, aria-live region |
| `src/components/sidebar/SidebarContentPanel.vue` | Create | Content panel: header (group name + count) + placeholder body, tabpanel role |
| `src/composables/useGroupStatus.ts` | Create | Status aggregation composable: per-group priority cascade computation |
| `src/components/sidebar/TheSidebar.vue` | Modify | Restructure from single-column to two-panel flex row (rail + content panel), remove old header/body/footer |
| `src/components/sidebar/index.ts` | Modify | Update barrel to export new components, remove old exports |
| `src/components/sidebar/SidebarGroupList.vue` | Delete | Replaced by SidebarRail |
| `src/components/sidebar/SidebarGroupHeader.vue` | Delete | Replaced by SidebarRailBadge + context menu in SidebarRail |

## Data Model Changes

None. The store (`useBrowserStore`) is used as-is. Status aggregation is computed client-side from existing data structures. When session execution state tracking is added in a future layer, it will be a new `Map<string, SessionStatus>` in the store — but that is out of scope here.

## API Changes

None. No new IPC commands or backend changes required.

## Test Strategy

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `src/composables/useGroupStatus.ts` | `src/composables/useGroupStatus.spec.ts` | Priority cascade logic (error > running > done > idle), count computation, graceful degradation (all-idle default), edge cases (empty groups, mixed states) |
| `src/components/sidebar/SidebarRailBadge.vue` | `src/components/sidebar/SidebarRailBadge.spec.ts` | Badge text abbreviation, active class application, status dot rendering per priority, tooltip content (plain vs rich), ARIA attributes (role=tab, aria-selected, aria-label), emit behavior on click/contextmenu |
| `src/components/sidebar/SidebarRail.vue` | `src/components/sidebar/SidebarRail.spec.ts` | Badge ordering (All at top, groups sorted, ungrouped conditional, add at bottom), keyboard navigation (arrow keys wrap, enter/space activate), context menu suppression on All/Ungrouped/Add, ARIA tablist attributes, group selection state |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `makeGroupRecord()` | `src/test/factories.ts` | Factory for `GroupRecord` with sensible defaults (if not already present) |
| `makeGroupStatus()` | `src/test/factories.ts` | Factory for `GroupStatus` with configurable priority and counts |

### What NOT to Test

- `SidebarContentPanel.vue` — pure template/layout with no logic (just renders props)
- `TheSidebar.vue` integration wiring — covered by manual/E2E testing
- Barrel export changes (`index.ts`)
- CSS visual rendering (tooltip positioning, animation keyframes)

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Status aggregation location | Standalone composable (`useGroupStatus`) | Inline computed in SidebarRail, store computed | Composable enables unit testing of priority cascade without mounting components. Store would add state for UI-only derived data. |
| 2 | Tooltip implementation | CSS-only hover with `.has-status` class toggle | Dedicated `BaseTooltip` component, third-party tooltip lib | CSS approach matches playground exactly, zero JS overhead, no new dependency. Rich tooltip is just a second hidden element toggled by CSS sibling selectors. |
| 3 | Rename UX on badges | `window.prompt()` (temporary) | Inline edit on badge, modal dialog | 36px badges are too small for inline editing. Prompt is quick and functional. Can upgrade to a proper rename dialog in a polish pass. |
| 4 | Group selection state | Local ref in TheSidebar (prop-drilled) | Store-level `activeGroupId`, URL param | Local state keeps it simple — no persistence needed (out of scope). Store would imply persistence semantics that don't exist yet. |
| 5 | Old component deletion | Delete SidebarGroupList + SidebarGroupHeader | Keep as deprecated, gradual migration | Clean break per roadmap decision. Tree-style approach is fully replaced. No consumers remain after TheSidebar restructure. |
| 6 | Graceful status degradation | Return all-idle from composable | Show "no data" indicator, hide status dots entirely | All-idle means no visual noise. Status dots simply don't appear until real data flows in. Matches playground's idle behavior. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Deleting old components breaks App.vue integration | Med | Low | App.vue only imports `TheSidebar` with `isVisible` prop — this contract is preserved. Verify no other consumers import the deleted components. |
| CSS tooltip positioning issues in narrow sidebars | Low | Med | Tooltip goes to the right of the badge (outside the rail). If sidebar is at left edge, tooltip extends into content area — this is standard Discord behavior. |
| Keyboard navigation conflicts with global shortcuts | Med | Low | Rail keyboard nav is scoped to the `tablist` — only active when a badge has focus. No global event listeners. |
| Status composable returns stale data when store updates | Low | Low | Composable reads reactively from store refs. Vue's reactivity ensures recomputation on store changes. |

## Review

_Not yet reviewed. Run `/spec-review sidebar-v2-discord-layout` to analyze this document against the codebase._
