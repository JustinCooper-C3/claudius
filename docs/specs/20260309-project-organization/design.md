# Project Organization — Design

> **Status:** COMPLETE
> **Spec:** `specs/20260309-project-organization/`

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Module boundaries, naming, BEM CSS |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA tree, focus, keyboard |
| UX Requirements | `docs/ux/project-session-ux.md` | Visual design, density targets |
| Playground | `playground/project-organization.html` | Reference implementation |

## Approach

This is a **frontend-only** spec. The backend already has all necessary commands, types, and persistence. The work is:

1. Add sidebar search composable and UI
2. Refactor sidebar to use two-line project display
3. Add "N new" badge tracking to the store
4. Add [+] new session button to project headers
5. Add keyboard navigation composable to sidebar tree
6. Wire "Show Archived" toggle per-project (already partially done)
7. Enhance session context menu (Resume, Fork)
8. Remove OnboardingModal and all references
9. Rename "Other" to "Ungrouped" everywhere

No new Rust code, no new IPC commands, no schema changes.

## Component Hierarchy

```
TheSidebar.vue (major overhaul)
  SidebarSearch.vue (NEW)
  SidebarTree.vue (NEW — tree container with keyboard nav)
    ProjectGroup.vue (modified — rename "Other" to "Ungrouped")
      ProjectItem.vue (modified — two-line display, [+] button)
        SessionItem.vue (minimal changes)
        ArchiveSection.vue (existing, no changes)
    NewGroupInput.vue (NEW — inline input for creating groups)
  SidebarFooter.vue (NEW — help legend + hidden toggle)
  FloatingActionBar.vue (existing, no changes)
  BaseContextMenu.vue (existing, no changes)
```

## File Inventory

### New Files

| File | Purpose |
|------|---------|
| `src/components/SidebarSearch.vue` | Search input with `/` shortcut, clear button, match state |
| `src/components/SidebarTree.vue` | Tree container wrapper with keyboard nav and ARIA tree role |
| `src/components/NewGroupInput.vue` | Inline input row for creating a new group |
| `src/components/SidebarFooter.vue` | Help legend + hidden projects toggle |
| `src/composables/useSidebarSearch.ts` | Search/filter logic, match highlighting |
| `src/composables/useSidebarKeyboardNav.ts` | Keyboard navigation for sidebar tree |

### Modified Files

| File | Changes |
|------|---------|
| `src/components/layout/TheSidebar.vue` | Integrate search, tree, footer; remove inline search/group logic; add new-group button |
| `src/components/ProjectGroup.vue` | Pass search query for highlighting; rename "Other" to "Ungrouped" |
| `src/components/ProjectItem.vue` | Two-line display (name + path), [+] button, search highlighting |
| `src/components/SessionItem.vue` | Add "Resume" and "Fork" to context menu options |
| `src/stores/useBrowserStore.ts` | Add newProjectCount, clearNewBadge, remove onboarding state, add showArchivedPerProject, group collapse persistence |
| `src/App.vue` | Remove OnboardingModal import/usage, remove onboarding handlers |

### Deleted Files

| File | Reason |
|------|--------|
| `src/components/OnboardingModal.vue` | Replaced by Ungrouped + badge pattern |

## Data Flow

### Search Flow
```
User types in SidebarSearch
  -> useSidebarSearch composable updates `searchQuery` ref
  -> TheSidebar passes query to SidebarTree
  -> SidebarTree filters projects/groups via computed
  -> ProjectGroup receives filtered projects
  -> ProjectItem/ProjectGroup highlight matches with <mark> tags
  -> Empty result: "No matches" message
```

### New Project Badge Flow
```
Background discovery completes -> projects-updated event
  -> useBrowserStore.loadProjects()
  -> Compare old vs new: count projects with tracked=false AND group_id=null
  -> Store newProjectCount in ref
  -> Ungrouped group header shows "N new" badge
  -> User expands Ungrouped -> clearNewBadge() sets count to 0
```

### New Session Flow ([+] button)
```
User clicks [+] on project header
  -> emit('new-session', projectId)
  -> TheSidebar handles: set active project context, clear current session
  -> App.vue: clearMessages, resetSession, focus ChatInput
```

### Keyboard Navigation Flow
```
User focuses sidebar tree (click or Ctrl+Shift+E)
  -> useSidebarKeyboardNav tracks focusedId
  -> ArrowDown/Up: move through visible items (groups, projects, sessions)
  -> ArrowRight: expand collapsed group/project
  -> ArrowLeft: collapse expanded group/project
  -> Enter/Space: select (session -> preview, project -> toggle expand)
  -> Escape: clear focus
```

## Component Design Details

### SidebarSearch.vue
- Input with placeholder "Search projects..."
- Left: magnifying glass icon (text, not SVG)
- Right: `/` shortcut badge when empty, `x` clear button when has text
- Props: `modelValue: string`
- Emits: `update:modelValue`, `clear`, `focus`, `blur`
- Global `/` shortcut handled in TheSidebar (not the component)

### SidebarTree.vue
- Wrapper `<div role="tree" tabindex="0" @keydown="handleKeydown">`
- Receives filtered groups and projects
- Computes flat list of visible item IDs for keyboard nav
- Uses `useSidebarKeyboardNav` composable
- Delegates rendering to ProjectGroup + ungrouped section

### ProjectItem Two-Line Display
```html
<div class="project-item__info">
  <div class="project-item__name">{{ highlightedName }}</div>
  <div class="project-item__path">{{ highlightedPath }}</div>
</div>
```
- Name: `font-size-sm`, `text-primary`
- Path: `font-size-xs`, `text-muted`, `font-mono`, truncated with `...`
- Full path in `title` attribute

### ProjectItem [+] Button
```html
<button
  v-if="project.config_dirs.length === 1"
  class="project-item__new-session"
  title="New session"
  @click.stop="emit('new-session', project.id)"
>+</button>
```
- Visible on hover only (opacity: 0 -> 1 on parent hover)
- `@click.stop` prevents project expand/collapse

### "N New" Badge
```html
<!-- In Ungrouped group header -->
<span v-if="newCount > 0" class="project-group__new-badge">
  {{ newCount }} new
</span>
```
- Blue accent color, small font
- Clears when Ungrouped group is expanded

### NewGroupInput.vue
- Appears at top of tree when "+ Group" button is clicked
- Single input field with placeholder "New group name..."
- Enter confirms, Escape cancels, blur confirms
- Emits: `confirm(name)`, `cancel`

### SidebarFooter.vue
- Help legend: keyboard shortcuts in `<kbd>` tags
- Hidden projects toggle: "Show N hidden" / "Hide N hidden"
- Sticky at bottom of sidebar

## Search Matching Algorithm

Simple substring match (not fuzzy). Matches:
1. Project `display_name` (case-insensitive)
2. Project `path` (case-insensitive)
3. Group `name` (case-insensitive) — reveals all projects in matching group

Highlight: first occurrence of query wrapped in `<mark>`.

Not implementing fuzzy/scoring for sidebar search — that's command palette territory.

## Store Changes

### Remove
- `shouldShowOnboarding` computed
- `onboardingDismissed` ref
- `dismissOnboarding` action

### Add
- `newProjectCount: ref<number>(0)` — count of newly discovered projects
- `clearNewBadge()` — sets newProjectCount to 0
- `showArchivedPerProject: ref<Map<string, boolean>>` — per-project "Show Archived" toggle
- `toggleShowArchived(projectId: string)` — toggle per project
- `isShowingArchived(projectId: string): boolean` — getter
- `collapsedGroups: ref<Set<string>>` — moved from TheSidebar local state to store

### Modify
- `loadProjects()` — after loading, calculate `newProjectCount` from projects with `tracked=false` and `group_id=null`
- `getGroupName()` — change "Other" to "Ungrouped" for null group_id

## CSS Class Naming (BEM)

| Component | Block | Key Elements |
|-----------|-------|-------------|
| SidebarSearch | `.sidebar-search` | `__input`, `__icon`, `__clear`, `__shortcut` |
| SidebarTree | `.sidebar-tree` | `__empty` |
| SidebarFooter | `.sidebar-footer` | `__legend`, `__hidden-toggle` |
| NewGroupInput | `.new-group-input` | `__field` |
| ProjectItem (additions) | `.project-item` | `__path`, `__new-session`, `__info` |
| ProjectGroup (additions) | `.project-group` | `__new-badge` |

## Accessibility

- Sidebar tree: `role="tree"`, `tabindex="0"`
- Group headers: `role="treeitem"`, `aria-expanded="true|false"`
- Project items: `role="treeitem"`, `aria-expanded="true|false"`
- Session items: `role="treeitem"` (within tree, not `option`)
- Search input: `aria-label="Search projects"`
- Focus ring: `:focus-visible` on focused tree item
- `aria-live="polite"` region for search result count announcement
- New badge: `aria-label="N new projects"` for screen readers

## Migration Notes

The OnboardingModal removal is clean:
1. Delete the file
2. Remove import + component usage from App.vue
3. Remove onboarding state from store
4. The "Organize Projects" command palette action can be removed (or kept as no-op for now)
5. `bulkUpdateProjects` IPC/store retained — it's useful beyond onboarding

## Testing Strategy

Frontend unit tests (Vitest) for:
- `useSidebarSearch` composable: filtering logic, case insensitivity, group match revealing children
- `useSidebarKeyboardNav` composable: focus movement, expand/collapse, select
- Store changes: newProjectCount calculation, clearNewBadge, showArchivedPerProject

No new backend tests needed — all backend commands are already tested (212 tests passing).
