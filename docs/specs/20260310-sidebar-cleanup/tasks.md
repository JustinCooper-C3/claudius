# Sidebar Architecture Cleanup -- Tasks

## Summary

| Total | Pending | In Progress | Complete | Skipped | Points |
|-------|---------|-------------|----------|---------|--------|
| 12    | 0       | 0           | 12       | 0       | 42     |

---

## Dependency Order

```
Task 1 (CSS tokens) ─────────────────────────────────────────> standalone
Task 2 (ARIA structure) ─────────────────────────────────────> standalone
Task 3 (archive state persistence) ──────────────────────────> standalone
Task 4 (sidebar actions composable) ─────────────────────────> standalone
Task 5 (SessionItem inject + ARIA) ──────── depends on 2, 4
Task 6 (ArchiveSection refactor) ────────── depends on 2, 3, 4
Task 7 (ProjectItem refactor) ───────────── depends on 2, 4, 5, 6
Task 8 (ProjectGroup refactor) ──────────── depends on 2, 4, 7
Task 9 (ungrouped refactor + TheSidebar) ── depends on 4, 8
Task 10 (keyboard nav extension) ────────── depends on 2, 3, 9
Task 11 (chevron unification) ───────────── depends on 8, 9
Task 12 (CSS cleanup + polish) ──────────── depends on 1, 9, 11
```

---

### Task 1: Add CSS design tokens [2 SP] [x]

**Files:** `src/assets/styles/main.css`

Add new CSS custom properties to `:root`:
- `--tree-indent: 12px`
- `--radius-sm: 3px`, `--radius-md: 4px`, `--radius-lg: 6px`, `--radius-pill: 8px`
- `--shadow-sm: 0 2px 8px rgba(0, 0, 0, 0.2)`, `--shadow-md: 0 4px 16px rgba(0, 0, 0, 0.3)`, `--shadow-lg: 0 8px 32px rgba(0, 0, 0, 0.4)`

Add `.tree-action-btn` utility class with shared small-button styles (background: none, border, font-size-xs, radius-md, hover/focus-visible states).

**Verify:** Existing components still render identically (no visual regression from adding unused tokens).

---

### Task 2: Fix ARIA tree roles and attributes [5 SP] [x]

**Files:** `src/components/ProjectGroup.vue`, `src/components/ProjectItem.vue`, `src/components/SessionItem.vue`, `src/components/ArchiveSection.vue`, `src/components/layout/TheSidebar.vue`

ARIA structure changes:
- **TheSidebar:** Add `aria-activedescendant` binding (to `focusedId`) on tree container. No other role changes (already `role="tree"`).
- **ProjectGroup:** Keep `role="treeitem"` on outer div. Add `aria-level="1"`. Add `:id="'group:' + groupId"`. Add `role="group"` on `.project-group__items`.
- **ProjectItem:** Keep `role="treeitem"` on header. Add `aria-level="2"`. Add `:id="'project:' + project.id"`. Change sessions container from `role="listbox"` to `role="group"`. Remove `aria-label` from sessions container.
- **SessionItem:** Change `role="option"` to `role="treeitem"`. Add `aria-level="3"`. Add `:id="'session:' + session.id"`. Keep `aria-selected`.
- **ArchiveSection:** Add `role="group"` on items container. Archived SessionItems get `aria-level` matching their depth.

**Verify:** DOM inspection shows valid tree structure. No `role="listbox"` or `role="option"` inside the tree. Every `treeitem` has an `id` and `aria-level`.

---

### Task 3: Persist archive expanded state in store [2 SP] [x]

**Files:** `src/stores/useBrowserStore.ts`, `src/components/ArchiveSection.vue`

Store changes:
- Add `expandedArchives: Set<string>` to store state
- Add `isArchiveExpanded(projectId: string): boolean` getter
- Add `toggleArchiveExpanded(projectId: string)` action
- Add `findSessionById(sessionId: string): SessionMeta | null` helper (needed for keyboard nav in Task 10)

ArchiveSection changes:
- Remove local `isExpanded` ref
- Add `isExpanded` prop and `toggle` emit
- Parent (ProjectItem) passes `isExpanded` from store and calls store action on toggle

**Verify:** Expand an archive section, trigger sidebar re-render (e.g., search then clear), verify archive stays expanded.

---

### Task 4: Create sidebar actions provide/inject composable [3 SP] [x]

**Files:** `src/composables/useSidebarActions.ts` (new)

Create:
- `SidebarActions` interface with all session/project/group action methods
- `SIDEBAR_ACTIONS_KEY` injection key (typed `InjectionKey<SidebarActions>`)
- `useSidebarActions()` convenience function that calls `inject(SIDEBAR_ACTIONS_KEY)` with a dev-mode warning if not provided

Do NOT wire it into components yet -- that happens in Tasks 5-9.

**Verify:** File compiles, types are correct, can be imported without errors.

---

### Task 5: Refactor SessionItem to use inject [3 SP] [x]

**Files:** `src/components/SessionItem.vue`

- Import and inject `SIDEBAR_ACTIONS_KEY`
- Replace emit-based `handleClick`, `handleContextMenu`, `handleDragStart` with direct calls to injected actions
- Keep `isSelected`, `isMultiSelected`, `isArchived` as props (render data, not actions)
- Remove all emit declarations for action events
- Apply `role="treeitem"`, `aria-level`, `id` from Task 2 if not already done

**Verify:** Click, ctrl-click, shift-click, right-click, drag all work as before. No emits travel through parent components for these actions.

---

### Task 6: Refactor ArchiveSection to use inject + persisted state [3 SP] [x]

**Files:** `src/components/ArchiveSection.vue`

- Add `projectId` prop (needed to key expanded state)
- Replace local `isExpanded` with prop from parent (backed by store, from Task 3)
- Emit `toggle` for expand/collapse
- Inject sidebar actions for session events (select, ctrl-click, shift-click, context-menu, drag)
- Remove relay emit declarations for session events
- Add `role="group"` on items container

**Verify:** Archive expand/collapse works. Session interactions within archive work. State persists across re-render.

---

### Task 7: Refactor ProjectItem to use inject + ARIA [5 SP] [x]

**Files:** `src/components/ProjectItem.vue`

- Inject sidebar actions
- Remove relay emit handlers for session events (they now go direct via inject)
- Keep emits for project-specific events that the parent needs (toggle, rename -- or move these to inject too)
- Remove relay emits: `select-session`, `ctrl-click-session`, `shift-click-session`, `session-context-menu`, `session-drag-start`
- Call injected actions for: `context-menu`, `double-click-name`, `rename-confirm`, `rename-cancel`, `sort-change`, `new-session`
- Fix ARIA: sessions container `role="group"` (not `listbox`), remove `aria-label` from sessions container
- Pass `projectId` to ArchiveSection for expanded state
- Wire ArchiveSection `toggle` emit to store action

**Verify:** All project and session interactions work. Emit count on ProjectItem is significantly reduced.

---

### Task 8: Refactor ProjectGroup to use inject + ARIA [5 SP] [x]

**Files:** `src/components/ProjectGroup.vue`

- Add `groupId` prop
- Inject sidebar actions
- Remove relay emit declarations for session and project events
- Keep minimal emits: `toggle-collapse` (parent manages group collapse state)
- Call injected actions for: group context menu, group rename, drop-project
- Add ARIA: `aria-level="1"`, `id`, `role="group"` on children container
- Apply `--tree-indent` based indentation on children container

**Verify:** Group collapse/expand, context menu, rename, drag-drop all work. Emit count drops from 18 to ~1-2.

---

### Task 9: Replace ungrouped inline section with ProjectGroup [5 SP] [x]

**Files:** `src/components/layout/TheSidebar.vue`

- Replace inline ungrouped section (lines ~781-839) with `<ProjectGroup>` instance using `groupId="__ungrouped__"` and `name="Ungrouped"`
- Pass `newCount` prop for the "X new" badge
- Remove all `.the-sidebar__ungrouped-*` CSS classes
- Remove ungrouped drag-and-drop handler functions (`handleUngroupedDragOver/Enter/Leave/Drop`, `isUngroupedDragOver`, `ungroupedDragEnterCount`)
- Wire up `provide(SIDEBAR_ACTIONS_KEY, {...})` with all handler functions
- Pre-compute Maps as computed properties (replace `build*Map()` functions)
- Replace `window.prompt()` in `handleMenuSelect` with reactive flag + `NewGroupInput`
- Fix ungrouped context menu: don't return early, show reduced menu

**Verify:** Ungrouped section renders identically. Drag projects to/from ungrouped works. Context menu on ungrouped header shows "Collapse all projects". New group from context menu uses inline input, not browser prompt. Maps are computed once per render cycle.

---

### Task 10: Extend keyboard navigation to sessions [5 SP] [x]

**Files:** `src/components/layout/TheSidebar.vue`, `src/composables/useSidebarKeyboardNav.ts`

TheSidebar changes:
- Extend `visibleItemIds` to include `session:*` entries when project is expanded
- Include archived sessions when archive is expanded (using store state from Task 3)
- Add `session:*` handling in `onSelect` callback (find session via `browserStore.findSessionById`, call `handleSelectSession`)
- Add `session:*` handling in `onCollapse` (walk backward to parent project)
- `onExpand` for sessions: no-op

useSidebarKeyboardNav changes (optional):
- No structural changes needed if all logic is in the callbacks
- Consider adding `aria-activedescendant` update when `focusedId` changes (already bound in template from Task 2)

**Verify:** Arrow keys traverse groups -> projects -> sessions. Enter on a session selects it. ArrowLeft on a session focuses parent project. Home/End include sessions. Screen reader announces focused item via `aria-activedescendant`.

---

### Task 11: Unify chevron direction and character [2 SP] [x]

**Files:** `src/components/ProjectGroup.vue`, `src/components/layout/TheSidebar.vue` (ungrouped now uses ProjectGroup), `src/components/ProjectItem.vue`, `src/components/ArchiveSection.vue`

- Replace all chevron characters with `&#9656;` (rightward triangle)
- Collapsed: default orientation (points right)
- Expanded: `transform: rotate(90deg)` (points down)
- Remove `--collapsed` CSS modifier classes; use `--expanded` instead (positive state)
- Ensure transition: `transition: transform var(--transition-fast)` on all chevrons

**Verify:** All chevrons point right when collapsed, down when expanded. Animation is smooth and consistent.

---

### Task 12: CSS cleanup and token replacement [2 SP] [x]

**Files:** All sidebar components (see design file inventory)

Sweep all sidebar-related component styles:
- Replace hardcoded `border-radius` with `--radius-*` tokens
- Replace hardcoded `box-shadow` with `--shadow-*` tokens
- Replace hardcoded pixel font sizes (12px, 14px, 10px) with `--font-size-*` tokens
- Replace duplicated button styles with `.tree-action-btn` class where applicable
- Ensure consistent `rem` usage (no mixed px/rem for same concept)
- Add hover state to `.project-item__config-header`
- Remove any orphaned CSS classes from the ungrouped refactor

**Verify:** Visual inspection confirms no regressions. All border-radius, shadow, and font-size values use tokens. Grep for hardcoded `border-radius:`, `box-shadow:`, and raw pixel values in sidebar components returns zero hits (excluding the token definitions).
