# Project Organization — Tasks

> **Status:** 14/14 complete (22 SP done, ~22 SP total)
> **Spec:** `specs/20260309-project-organization/`

## Task Breakdown

### T-01: Create useSidebarSearch composable [1 SP]
**Status:** `[x]`
**Files:** `src/composables/useSidebarSearch.ts`

Create the search composable:
- `searchQuery: ref<string>` — the current search text
- `filteredGroups(groups, projects)` — computed that filters projects/groups by query
- `highlightMatch(text, query): string` — returns HTML with `<mark>` around first match
- `abbreviatePath(path): string` — truncates path to last 37 chars with `...` prefix
- Case-insensitive substring matching on display_name, path, group name
- Group match reveals all child projects
- Export from `src/composables/index.ts` barrel

### T-02: Create SidebarSearch component [2 SP]
**Status:** `[x]`
**Files:** `src/components/SidebarSearch.vue`
**Depends on:** T-01

Create the search input component:
- Props: `modelValue: string`
- Emits: `update:modelValue`
- Magnifying glass icon (left, Unicode or `&#128269;`)
- `/` shortcut badge (right, shown when empty and not focused)
- Clear button `x` (right, shown when has text)
- Escape clears text and blurs
- `aria-label="Search projects"` on input
- BEM: `.sidebar-search`, `__input`, `__icon`, `__clear`, `__shortcut`

### T-03: Create useSidebarKeyboardNav composable [2 SP]
**Status:** `[x]`
**Files:** `src/composables/useSidebarKeyboardNav.ts`

Extend the `useKeyboardNav` pattern for tree view:
- Takes a flat list of visible item IDs (groups, projects, sessions in display order)
- `focusedId: ref<string | null>`
- `handleKeydown(event: KeyboardEvent)`: ArrowDown/Up, ArrowRight/Left, Enter/Space, Home/End, Escape
- Callbacks: `onSelect(id)`, `onExpand(id)`, `onCollapse(id)`
- Export from `src/composables/index.ts` barrel

### T-04: Create SidebarTree component [3 SP]
**Status:** `[-]` (absorbed into T-10 TheSidebar rewrite)
**Files:** `src/components/SidebarTree.vue`
**Depends on:** T-03

Create tree container wrapper:
- `role="tree"`, `tabindex="0"`, `@keydown="handleKeydown"`
- Receives filtered groups, projects, and all sidebar state
- Computes flat item ID list for keyboard nav
- Renders ProjectGroup components for named groups
- Renders ungrouped section with "Ungrouped" header
- Handles "N new" badge on Ungrouped header
- `aria-live="polite"` region for "N matches" announcement during search
- Empty state: "No matches" when search yields nothing

### T-05: Update ProjectItem for two-line display and [+] button [2 SP]
**Status:** `[x]`
**Files:** `src/components/ProjectItem.vue`
**Depends on:** T-01

Modify ProjectItem:
- Add second line: abbreviated path (mono font, text-muted)
- `title` attribute with full path on the path line
- Accept `searchQuery` prop for highlighting (name and path)
- Add [+] button (visible on hover) for single-config projects
- Button: `@click.stop` to prevent expand, `title="New session"`
- Emit: `new-session` event with projectId
- Add `aria-expanded` attribute on header
- Add `role="treeitem"` on the root element

### T-06: Update ProjectGroup for search highlighting and ARIA [1 SP]
**Status:** `[x]`
**Files:** `src/components/ProjectGroup.vue`
**Depends on:** T-01

Modify ProjectGroup:
- Accept `searchQuery` prop, pass to child ProjectItems
- Add `role="treeitem"` on the group root
- Add `aria-expanded` on group header
- Pass search query for group name highlighting

### T-07: Create NewGroupInput component [1 SP]
**Status:** `[x]`
**Files:** `src/components/NewGroupInput.vue`

Create inline input for new group creation:
- Input with placeholder "New group name..."
- Enter confirms, Escape cancels, blur confirms (if text)
- Emits: `confirm(name: string)`, `cancel`
- Auto-focus on mount
- BEM: `.new-group-input`, `__field`

### T-08: Create SidebarFooter component [1 SP]
**Status:** `[x]`
**Files:** `src/components/SidebarFooter.vue`

Create footer with:
- Help legend: `/` Search, Ctrl+Click Multi-select, Drag to reorder, Right-click for menu
- Hidden projects toggle (from existing sidebar code)
- Sticky at bottom of sidebar
- BEM: `.sidebar-footer`, `__legend`, `__hidden-toggle`

### T-09: Update useBrowserStore [2 SP]
**Status:** `[x]`
**Files:** `src/stores/useBrowserStore.ts`
**Depends on:** none (can be parallel)

Store changes:
- Add `newProjectCount: ref<number>(0)`
- Add `clearNewBadge()` action
- Add `showArchivedPerProject: ref<Map<string, boolean>>` and `toggleShowArchived(projectId)`, `isShowingArchived(projectId)`
- Add `collapsedGroups: ref<Set<string>>` (move from TheSidebar local state)
- Update `loadProjects()` to calculate newProjectCount from tracked=false, group_id=null projects
- Change `getGroupName(null)` from "Other" to "Ungrouped"
- Remove: `shouldShowOnboarding`, `onboardingDismissed`, `dismissOnboarding`
- Export all new state/actions

### T-10: Overhaul TheSidebar [3 SP]
**Status:** `[x]`
**Files:** `src/components/layout/TheSidebar.vue`
**Depends on:** T-02, T-04, T-07, T-08, T-09

Major refactor of TheSidebar:
- Integrate SidebarSearch at top
- Integrate SidebarTree as main content area (absorbed T-04 inline)
- Integrate NewGroupInput (shown when "+ Group" clicked)
- Integrate SidebarFooter at bottom
- `/` shortcut focuses search input
- Pass filtered data from useSidebarSearch to SidebarTree
- Move collapsedGroups state to store
- Handle new-session event from ProjectItem
- Wire "N new" badge props to SidebarTree
- Remove inline ungrouped rendering (moved to SidebarTree)

### T-11: Enhance session context menu with Resume and Fork [1 SP]
**Status:** `[x]` (implemented within T-10 TheSidebar rewrite)
**Files:** `src/components/layout/TheSidebar.vue`
**Depends on:** T-10

Add Resume and Fork to session context menu:
- "Resume" item: sets selectedSession, transitions to active chat
- "Fork" item: calls provider.forkSession (or sets up fork flow via store)
- Update `handleMenuSelect` to handle new actions
- Existing Archive/Unarchive and Copy Session ID remain

### T-12: Remove OnboardingModal [1 SP]
**Status:** `[x]`
**Files:** `src/components/OnboardingModal.vue` (DELETE), `src/App.vue`
**Depends on:** T-09

Clean removal:
- Delete `src/components/OnboardingModal.vue`
- Remove import and `<OnboardingModal>` from App.vue template
- Remove `showOnboarding` ref from App.vue
- Remove `isOnboardingOpen` computed from App.vue
- Remove `handleOnboardingImport` and `handleOnboardingSkip` from App.vue
- Remove `OnboardingUpdate` type import
- Update command palette: `organize-projects` action is now a no-op (sidebar handles organization inline)

### T-13: Write tests for composables [1 SP]
**Status:** `[x]`
**Files:** `src/composables/useSidebarSearch.spec.ts`, `src/composables/useSidebarKeyboardNav.spec.ts`
**Depends on:** T-01, T-03

Tests for:
- useSidebarSearch: filter by name, path, group name; case insensitivity; highlighting; path abbreviation; empty query returns all (14 tests)
- useSidebarKeyboardNav: focus movement, wrap, expand/collapse callbacks (17 tests)

### T-14: Integration verification [1 SP]
**Status:** `[x]`
**Depends on:** all previous tasks

Verify:
- `cargo test -p claudius-core` — 304 tests pass
- `vue-tsc --noEmit` — clean, no TypeScript errors
- `biome check src/` — clean, no lint errors
- `vitest run` — 104 tests pass (6 test files)
