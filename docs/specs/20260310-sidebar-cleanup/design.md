# Sidebar Architecture Cleanup -- Design

## Overview

This design addresses 18 confirmed gaps in the sidebar tree component hierarchy. The approach is surgical: fix the structural issues without altering user-facing behavior, then layer the visual/CSS improvements on top. No new features.

**Date:** 2026-03-10
**Status:** Design

---

## 1. ARIA Tree Structure Fix

### Current State (Broken)

```
div[role="tree"]                          <-- TheSidebar content
  div[role="treeitem"]                    <-- ProjectGroup (named group)
    div.project-group__items              <-- no role
      div                                 <-- ProjectItem wrapper
        div[role="treeitem"]              <-- project header
        div[role="listbox"]               <-- sessions container (WRONG)
          div[role="option"]              <-- SessionItem (WRONG)
  div[role="treeitem"]                    <-- ungrouped (inline in TheSidebar)
    div                                   <-- ProjectItem
      div[role="treeitem"]                <-- project header
      div[role="listbox"]                 <-- sessions (WRONG)
        div[role="option"]                <-- SessionItem (WRONG)
```

Problems:
- `role="listbox"` nested inside `role="tree"` is invalid
- `role="option"` on sessions is invalid inside a tree
- No `role="group"` containers for child items
- No `aria-level` attributes
- No `id` attributes on items for `aria-activedescendant`
- No `aria-activedescendant` on tree container

### Target State (Correct)

```
div[role="tree"][aria-label="Project tree"][aria-activedescendant="focused-id"]
  div[role="treeitem"][aria-level="1"][aria-expanded][id="group:xxx"]
    span                                  <-- group header (label)
    div[role="group"]                     <-- group children container
      div[role="treeitem"][aria-level="2"][aria-expanded][id="project:xxx"]
        span                              <-- project header (label)
        div[role="group"]                 <-- project children container
          div[role="treeitem"][aria-level="3"][id="session:xxx"]
            span                          <-- session content
```

### Implementation

**ProjectGroup.vue:**
- Outer div: keep `role="treeitem"`, add `aria-level="1"`, add `id` prop
- Children container (`project-group__items`): add `role="group"`

**ProjectItem.vue:**
- Header div: keep `role="treeitem"`, add `aria-level="2"`, add `id` from `project:${project.id}`
- Sessions container: change `role="listbox"` to `role="group"`, remove `aria-label` (group inherits from parent treeitem)

**SessionItem.vue:**
- Change `role="option"` to `role="treeitem"`
- Add `aria-level="3"`
- Add `id` from `session:${session.id}`
- Keep `aria-selected` for selection state

**ArchiveSection.vue:**
- Header: keep `role="button"` (it's a disclosure widget within the tree)
- Items container: add `role="group"`
- Archived sessions: `role="treeitem"` with appropriate level

**TheSidebar.vue (tree container):**
- Add `aria-activedescendant` bound to `focusedId`
- Each item gets a deterministic `id` matching the `visibleItemIds` format

### aria-activedescendant Wiring

The tree container (`div[role="tree"]`) gets `:aria-activedescendant="focusedId"`. The `focusedId` from `useSidebarKeyboardNav` already uses the format `group:xxx`, `project:xxx`. We extend this to include `session:xxx`. Each rendered item gets `:id="itemId"` matching this format.

---

## 2. Keyboard Navigation Extension to Sessions

### Current State

`visibleItemIds` in `TheSidebar.vue` only includes `group:*` and `project:*` entries. Sessions are completely absent from keyboard navigation.

### Design

Extend `visibleItemIds` to include sessions when their parent project is expanded:

```typescript
const visibleItemIds = computed(() => {
  const ids: string[] = []

  for (const group of namedGroups.value) {
    ids.push(`group:${group.id}`)
    if (!browserStore.collapsedGroups.has(group.id)) {
      for (const project of group.projects) {
        ids.push(`project:${project.id}`)
        if (browserStore.expandedProjects.has(project.id)) {
          const sessions = getActiveSessionsForProject(project.id)
          for (const session of sessions) {
            ids.push(`session:${session.id}`)
          }
          // Include archived sessions if archive is expanded
          if (browserStore.isArchiveExpanded(project.id)) {
            const archived = getArchivedSessionsForProject(project.id)
            for (const session of archived) {
              ids.push(`session:${session.id}`)
            }
          }
        }
      }
    }
  }

  // Same pattern for ungrouped...
  return ids
})
```

**onSelect handler extension:**
```typescript
onSelect(id) {
  if (id.startsWith('session:')) {
    const sessionId = id.slice(8)
    // Find session across all projects and select it
    const session = browserStore.findSessionById(sessionId)
    if (session) handleSelectSession(session)
  }
  // ... existing group/project handling
}
```

**onExpand/onCollapse for sessions:** No-op (sessions are leaf nodes). ArrowRight on a session does nothing. ArrowLeft on a session moves focus to parent project.

### Parent-navigation (ArrowLeft on session)

When ArrowLeft is pressed on a session, focus should move to its parent project. This requires a reverse lookup: given `session:xxx`, find `project:yyy`. Options:

**Option A: Walk backward in visibleItemIds until hitting a `project:` entry.**
- Simple, no extra data structures.
- Correct because items are ordered hierarchically.

**Chosen: Option A.** Add to `onCollapse`:
```typescript
if (id.startsWith('session:')) {
  // Walk backward to find parent project
  const items = visibleItemIds.value
  const idx = items.indexOf(id)
  for (let i = idx - 1; i >= 0; i--) {
    if (items[i].startsWith('project:')) {
      focusedId.value = items[i]
      break
    }
  }
}
```

---

## 3. Ungrouped Section Refactor

### Current State

`TheSidebar.vue` lines 781-839 implement the ungrouped section inline with:
- Duplicate header HTML (chevron, label, count, new-badge)
- Duplicate CSS (~50 lines of `.the-sidebar__ungrouped-*` styles)
- Direct `ProjectItem` rendering (bypassing `ProjectGroup`)
- Separate drag-and-drop handling
- No context menu (returns early in `handleGroupContextMenu`)

### Design

Replace the inline ungrouped section with a `ProjectGroup` instance:

```html
<ProjectGroup
  v-if="ungroupedProjects.length > 0 || namedGroups.length > 0"
  :name="'Ungrouped'"
  :group-id="'__ungrouped__'"
  :projects="ungroupedProjects"
  :collapsed="browserStore.collapsedGroups.has('__ungrouped__')"
  :new-count="browserStore.newProjectCount"
  ... (same props as named groups)
/>
```

**Required changes to ProjectGroup.vue:**
- Add `groupId` prop (currently uses `name` for drop handling, but needs ID for context menu and collapse)
- Pass `groupId` through events so TheSidebar can identify which group fired
- Support the "new badge" via existing `newCount` prop

**CSS cleanup:**
- Remove all `.the-sidebar__ungrouped-*` classes from TheSidebar
- Remove drag-and-drop handling functions from TheSidebar (moved to ProjectGroup)

**Context menu for ungrouped:**
- `handleGroupContextMenu` no longer returns early for `__ungrouped__`
- Shows a reduced menu: only "Collapse all projects" (no rename/delete)

---

## 4. Event Chain Simplification

### Current State (4-layer relay)

```
SessionItem emits -> ArchiveSection relays -> ProjectItem relays -> ProjectGroup relays -> TheSidebar handles
```

Each relay layer duplicates the emit signature. ~100 lines of boilerplate across the chain. Adding a new session event requires modifying 4 component files.

### Design: provide/inject for sidebar actions

Create a `useSidebarActions` composable that TheSidebar provides and leaf components inject:

```typescript
// composables/useSidebarActions.ts
import type { InjectionKey } from 'vue'
import type { SessionMeta } from '@/types/browser'

export interface SidebarActions {
  selectSession: (session: SessionMeta) => void
  ctrlClickSession: (session: SessionMeta) => void
  shiftClickSession: (session: SessionMeta) => void
  sessionContextMenu: (event: MouseEvent, session: SessionMeta) => void
  sessionDragStart: (event: DragEvent, session: SessionMeta) => void
  projectContextMenu: (event: MouseEvent, projectId: string) => void
  groupContextMenu: (event: MouseEvent, groupId: string) => void
  toggleProject: (projectId: string) => void
  projectDoubleClick: (projectId: string) => void
  projectRenameConfirm: (projectId: string, newName: string) => void
  projectRenameCancel: () => void
  sortChange: (projectId: string, sortOption: string) => void
  newSession: (projectId: string) => void
  groupDrop: (projectId: string, groupId: string) => void
  groupRenameConfirm: (groupId: string, newName: string) => void
  groupRenameCancel: () => void
  toggleGroup: (groupId: string) => void
}

export const SIDEBAR_ACTIONS_KEY: InjectionKey<SidebarActions> = Symbol('sidebar-actions')
```

**TheSidebar.vue provides:**
```typescript
import { provide } from 'vue'
import { SIDEBAR_ACTIONS_KEY } from '@/composables/useSidebarActions'

provide(SIDEBAR_ACTIONS_KEY, {
  selectSession: handleSelectSession,
  ctrlClickSession: handleCtrlClickSession,
  shiftClickSession: handleShiftClickSession,
  sessionContextMenu: handleSessionContextMenu,
  sessionDragStart: handleSessionDragStart,
  projectContextMenu: handleProjectContextMenu,
  groupContextMenu: handleGroupContextMenu,
  toggleProject: handleToggleProject,
  projectDoubleClick: handleProjectDoubleClick,
  projectRenameConfirm: handleProjectRenameConfirm,
  projectRenameCancel: handleProjectRenameCancel,
  sortChange: handleSortChange,
  newSession: handleNewSession,
  groupDrop: handleGroupDrop,
  groupRenameConfirm: handleGroupRenameConfirm,
  groupRenameCancel: handleGroupRenameCancel,
  toggleGroup: handleToggleGroup,
})
```

**SessionItem.vue injects:**
```typescript
import { inject } from 'vue'
import { SIDEBAR_ACTIONS_KEY } from '@/composables/useSidebarActions'

const actions = inject(SIDEBAR_ACTIONS_KEY)!

// Direct calls instead of emits:
function handleClick(event: MouseEvent) {
  if (event.ctrlKey || event.metaKey) actions.ctrlClickSession(props.session)
  else if (event.shiftKey) actions.shiftClickSession(props.session)
  else actions.selectSession(props.session)
}
```

**Migration strategy:**
- Phase 1: Add provide/inject alongside existing emits
- Phase 2: Convert leaf components (SessionItem, ArchiveSection) to use inject
- Phase 3: Remove relay emits from ProjectItem and ProjectGroup
- Phase 4: Remove unused emit declarations

**What stays as emits:**
- `ProjectGroup` toggle-collapse (parent owns collapse state)
- Props that carry render data (sessions, expanded state, etc.) stay as props

**What moves to inject:**
- All session actions (select, ctrl-click, shift-click, context-menu, drag)
- Project actions (context-menu, double-click, rename, sort)
- Group actions (context-menu, rename, drop)

This reduces ProjectGroup's emit count from 18 to ~3 (toggle-collapse, drop-project for drag visual feedback, and possibly group rename which is group-specific).

---

## 5. CSS Token System

### New Custom Properties

Add to `src/assets/styles/main.css`:

```css
:root {
  /* Tree indentation */
  --tree-indent: 12px;

  /* Border radius tokens */
  --radius-sm: 3px;
  --radius-md: 4px;
  --radius-lg: 6px;
  --radius-pill: 8px;

  /* Shadow tokens */
  --shadow-sm: 0 2px 8px rgba(0, 0, 0, 0.2);
  --shadow-md: 0 4px 16px rgba(0, 0, 0, 0.3);
  --shadow-lg: 0 8px 32px rgba(0, 0, 0, 0.4);
}
```

### Indentation System

Replace ad-hoc `padding-left` and `margin-left` values with `--tree-indent` multiples:

| Tree Level | Element | Current Padding | New Padding |
|-----------|---------|----------------|-------------|
| 0 | Group header | `0.75rem` inline | `padding-left: 0.75rem` (unchanged, includes icon space) |
| 1 | Project header | `0.75rem` in ProjectItem | `padding-left: calc(0.75rem + var(--tree-indent))` |
| 2 | Session item | `0.5rem` in `__sessions` + `0.75rem` in session | `padding-left: calc(0.75rem + 2 * var(--tree-indent))` |
| 2 | Config header | `0.25rem` margin-left | `padding-left: calc(0.75rem + 2 * var(--tree-indent))` |
| 3 | Config session | `0.5rem` in `__config-sessions` | `padding-left: calc(0.75rem + 3 * var(--tree-indent))` |
| 2 | Archive header | inherits from sessions | `padding-left: calc(0.75rem + 2 * var(--tree-indent))` |
| 3 | Archived session | `0.25rem` in `__items` | `padding-left: calc(0.75rem + 3 * var(--tree-indent))` |

Implementation: Use a `--indent-level` CSS variable set via `:style` on each tree item, then compute `padding-left: calc(0.75rem + var(--indent-level) * var(--tree-indent))`.

### Chevron Unification

**Current inconsistency:**
- Groups: `&#9662;` (downward triangle, rotated -90deg when collapsed)
- Projects: `&#9656;` (rightward triangle, rotated 90deg when expanded)
- Archive: `&#9656;` (rightward triangle, rotated 90deg when expanded)

**Unified approach:** Use `&#9656;` (rightward triangle) everywhere:
- Default: points right (collapsed)
- Expanded: `transform: rotate(90deg)` (points down)
- Transition: `var(--transition-fast)` on transform

This matches VS Code's file explorer behavior and is the more common convention.

### Hardcoded Value Replacement

| Current | Token | Files Affected |
|---------|-------|---------------|
| `border-radius: 4px` | `var(--radius-md)` | ProjectGroup, TheSidebar, FloatingActionBar, ProjectItem |
| `border-radius: 6px` | `var(--radius-lg)` | SidebarSearch, BaseContextMenu, ConfigPicker |
| `border-radius: 8px` | `var(--radius-pill)` | ProjectItem badge, ArchiveSection badge |
| `border-radius: 3px` | `var(--radius-sm)` | SidebarSearch shortcut, SessionSortDropdown, BaseInlineEdit |
| `box-shadow: 0 4px 12px rgba(0,0,0,0.3)` | `var(--shadow-md)` | SessionSortDropdown |
| `box-shadow: 0 4px 16px rgba(0,0,0,0.4)` | `var(--shadow-md)` | BaseContextMenu |
| `box-shadow: 0 4px 16px rgba(0,0,0,0.3)` | `var(--shadow-md)` | ConfigPicker |
| `12px`, `14px`, `10px` font sizes | `var(--font-size-xs)` equivalents | SidebarSearch icon/clear, SidebarFooter kbd |

### Shared Button Styles

Extract common small-button pattern used across:
- `.project-item__new-session`
- `.project-item__add-config`
- `.project-item__config-new`
- `.the-sidebar__new-group-btn`
- `.the-sidebar__templates-btn`
- `.floating-action-bar__btn`

Define a `.tree-action-btn` utility class (or CSS custom properties for the pattern):
```css
.tree-action-btn {
  background: none;
  border: 1px solid var(--color-border);
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
  padding: 0.2rem 0.5rem;
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: color var(--transition-fast), border-color var(--transition-fast);
}
.tree-action-btn:hover {
  color: var(--color-text-primary);
  border-color: var(--color-text-muted);
}
.tree-action-btn:focus-visible {
  outline: 2px solid var(--color-accent-blue);
  outline-offset: 2px;
}
```

---

## 6. Map Pre-Computation Performance Fix

### Current State

In `TheSidebar.vue`, the template calls these functions inline inside `v-for`:
```html
:active-sessions="buildActiveSessionsMap(group.projects)"
:archived-sessions="buildArchivedSessionsMap(group.projects)"
:archived-counts="buildArchivedCountsMap(group.projects)"
:sort-preferences="buildSortPreferencesMap(group.projects)"
```

Each function builds a new `Map` on every render for every group. With N groups and M projects, this is O(N*M) Map constructions per render.

### Design

Pre-compute all Maps once per render cycle as computed properties:

```typescript
const activeSessionsByProject = computed(() => {
  const map = new Map<string, SessionMeta[]>()
  for (const project of filteredProjects.value) {
    map.set(project.id, browserStore.getActiveSessions(project.id))
  }
  return map
})

const archivedSessionsByProject = computed(() => {
  const map = new Map<string, SessionMeta[]>()
  for (const project of filteredProjects.value) {
    map.set(project.id, browserStore.getArchivedSessionMetas(project.id))
  }
  return map
})

const archivedCountsByProject = computed(() => {
  const map = new Map<string, number>()
  for (const project of filteredProjects.value) {
    map.set(project.id, browserStore.getArchivedCount(project.id))
  }
  return map
})

const sortPreferencesByProject = computed(() => {
  const map = new Map<string, string>()
  for (const project of filteredProjects.value) {
    map.set(project.id, browserStore.getSortPreference(project.id))
  }
  return map
})
```

Then pass slices to each group (or pass the full map and let the group look up by project ID). Since ProjectGroup already receives these as Maps and indexes by project ID, the simplest approach is to pass the full pre-computed Map to every group -- Vue's reactivity will skip re-renders when the Map reference hasn't changed.

---

## 7. Additional Fixes

### window.prompt() Replacement

In `handleMenuSelect`, the `move:__new__` action currently uses `window.prompt()`. Replace with:

1. Set a reactive flag: `pendingMoveNewGroup.value = { projectId }`
2. Show `NewGroupInput` at the top of the tree (reuse existing component)
3. On confirm: create group, move project, clear flag
4. On cancel: clear flag

### Ungrouped Context Menu

Modify `handleGroupContextMenu` to not return early for `__ungrouped__`:

```typescript
function handleGroupContextMenu(event: MouseEvent, groupId: string) {
  event.preventDefault()

  const items: ContextMenuItem[] = []

  if (groupId !== '__ungrouped__') {
    items.push({ label: 'Rename group', action: 'rename' })
    items.push({ label: 'Delete group', action: 'delete' })
    items.push({ separator: true })
  }

  items.push({ label: 'Collapse all projects', action: 'collapse-all' })

  // ... set menu state
}
```

### Archive State Persistence

Move `isExpanded` from `ArchiveSection.vue`'s local `ref` to `useBrowserStore`:

```typescript
// In useBrowserStore
const expandedArchives = ref(new Set<string>())

function toggleArchiveExpanded(projectId: string) {
  if (expandedArchives.value.has(projectId)) {
    expandedArchives.value.delete(projectId)
  } else {
    expandedArchives.value.add(projectId)
  }
}

function isArchiveExpanded(projectId: string): boolean {
  return expandedArchives.value.has(projectId)
}
```

ArchiveSection receives `isExpanded` as a prop and emits `toggle` instead of managing state internally. This also enables the keyboard nav to know which archived sessions are visible.

### Header Hover State

Add hover style to `.the-sidebar__header`:
```css
/* No change needed -- the header doesn't need hover.
   The BUTTONS in the header already have hover states.
   The issue was the config-picker header lacking hover,
   which is out of scope. */
```

Actually, reviewing the requirement: "Config header has no hover state." This refers to the `.config-picker__header` or project config headers. The project config header (`.project-item__config-header`) should get a hover state consistent with other interactive rows:

```css
.project-item__config-header:hover {
  background-color: var(--color-bg-tertiary);
}
```

---

## 8. File Inventory

### Modified Files

| File | Changes |
|------|---------|
| `src/assets/styles/main.css` | Add `--tree-indent`, `--radius-*`, `--shadow-*` tokens; add `.tree-action-btn` utility |
| `src/components/layout/TheSidebar.vue` | Remove inline ungrouped section; replace with ProjectGroup; provide sidebar actions; pre-compute Maps; remove `window.prompt()`; fix ARIA (activedescendant, ids); extend `visibleItemIds` to sessions; fix ungrouped context menu |
| `src/components/ProjectGroup.vue` | Add `groupId` prop; add ARIA attrs (level, id, group role); unify chevron; apply indent tokens; remove relay emits (use inject) |
| `src/components/ProjectItem.vue` | Fix ARIA roles (group instead of listbox, treeitem level); apply indent tokens; unify chevron; remove relay emits (use inject); add config header hover |
| `src/components/SessionItem.vue` | Change `role="option"` to `role="treeitem"`; add level/id; inject sidebar actions instead of emitting |
| `src/components/ArchiveSection.vue` | Move expanded state to prop; add ARIA group role; apply indent tokens; unify chevron; inject sidebar actions |
| `src/components/SidebarSearch.vue` | Replace hardcoded border-radius/font-sizes with tokens |
| `src/components/SidebarFooter.vue` | Replace hardcoded font sizes with tokens |
| `src/components/SessionSortDropdown.vue` | Replace hardcoded shadow/radius with tokens |
| `src/components/ConfigPicker.vue` | Replace hardcoded shadow/radius with tokens |
| `src/components/FloatingActionBar.vue` | Replace hardcoded radius with tokens; use `.tree-action-btn` |
| `src/components/base/BaseContextMenu.vue` | Replace hardcoded shadow/radius with tokens |
| `src/components/base/BaseInlineEdit.vue` | Replace hardcoded radius with tokens |
| `src/composables/useSidebarKeyboardNav.ts` | No structural changes needed (consumer extends `visibleItemIds`) |
| `src/stores/useBrowserStore.ts` | Add `expandedArchives` set; add `isArchiveExpanded`/`toggleArchiveExpanded` methods; add `findSessionById` helper |

### New Files

| File | Purpose |
|------|---------|
| `src/composables/useSidebarActions.ts` | Provide/inject key + `SidebarActions` interface for event chain replacement |

### Deleted Code (Approximate)

- ~60 lines: `.the-sidebar__ungrouped-*` CSS in TheSidebar.vue
- ~50 lines: inline ungrouped template in TheSidebar.vue
- ~100 lines: relay emit handlers across ProjectGroup + ProjectItem + ArchiveSection
- ~30 lines: `build*Map()` functions in TheSidebar.vue (replaced by computed)
- ~15 lines: drag handling for ungrouped in TheSidebar.vue

---

## 9. Decisions

| Decision | Rationale |
|----------|-----------|
| provide/inject over event bus | Type-safe, scoped to sidebar subtree, no global state. Vue's recommended pattern for deep component communication. |
| CSS custom properties over CSS modules | Already using scoped styles + custom properties. Adding more tokens is consistent. CSS modules would be a bigger migration. |
| Pre-computed Maps over per-group computed | Simpler code, single computation per render cycle. Maps are cheap to create; the issue was creating them per-group per-render. |
| Unified rightward-triangle chevron | Matches VS Code convention. Simpler CSS (one rotation direction). |
| Archive state in store over local ref | Required for keyboard nav (need to know which archived sessions are visible). Also fixes the re-render persistence bug. |
| ArrowLeft on session navigates to parent | Matches WAI-ARIA TreeView pattern (Left on leaf focuses parent). Walk-backward approach is O(n) worst case but n is small. |
