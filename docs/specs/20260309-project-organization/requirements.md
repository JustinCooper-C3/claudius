# Project Organization — Requirements

> **Status:** COMPLETE
> **Phase:** E-2 (Project Organization)
> **Blocked by:** Schema Migration v0->v1 (E-0, COMPLETE)
> **Blocks:** E-1 Agent Profiles

## Summary

Overhaul the sidebar project organization UX: searchable sidebar, flat groups, two-line project display, inline rename, drag-to-reorder, group CRUD, "N new" badge, sessions inline under projects with archive divider, session context menu, per-project new-session button, and removal of the onboarding modal. Replaces the onboarding modal with the Ungrouped group + badge pattern.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Claudius Data Schemas | `docs/reference/claudius-data-schemas.md` | v1 JSON schema for projects.json |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL format, session files |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA, focus, keyboard nav |
| UX Requirements | `docs/ux/project-session-ux.md` | Full UX spec, journeys, visual design |
| Playground Mockup | `playground/project-organization.html` | Interactive prototype |
| Drag-Drop Pattern | `docs/patterns/vue-drag-drop.ts` | Composable reference |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Composable reference |
| Coding Standards | `docs/standards.md` | Module boundaries, naming, IPC |

## Scope Boundaries

**In scope:**
- Sidebar search with `/` focus shortcut, real-time filtering, match highlighting
- Flat groups (V1) with Ungrouped as implicit bottom group
- Two-line project display (name + abbreviated path)
- Project rename (separate from path, double-click or context menu)
- Drag-to-reorder within groups, drag between groups
- Group CRUD (create inline, rename via double-click, delete -> projects to Ungrouped)
- "N new" badge on Ungrouped when new projects discovered, clears on expand
- Sessions inline under projects with ellipsis menu
- Archived sessions below "-- archived --" divider when Show Archived is on
- Session context menu (Archive/Unarchive, Copy Session ID, Resume, Fork)
- [+] button on project header to start new session (single-config projects)
- Remove OnboardingModal.vue and all references
- Keyboard navigation (arrow keys in tree, Enter to select/expand)

**Out of scope:**
- Nested groups (deferred, flat only for V1)
- Profile / agent configuration (E-1)
- Command palette enhancements (already exists)
- Schema migration (E-0, already complete)
- Session tabs / multi-session view (Phase 2)
- Cost display (explicitly removed)

**Touches:**
- `src/components/layout/TheSidebar.vue` — major overhaul
- `src/components/ProjectGroup.vue` — add two-line display, drag targets
- `src/components/ProjectItem.vue` — two-line display, [+] button, ellipsis menu
- `src/components/SessionItem.vue` — minor (already done)
- `src/components/OnboardingModal.vue` — DELETE
- `src/stores/useBrowserStore.ts` — add search, new-count tracking, group collapse persistence
- `src/App.vue` — remove onboarding modal references
- `src/composables/` — add useSidebarSearch composable
- No backend changes required (all commands already exist in browser.rs)

## User Stories

### US-1: Sidebar Search
**As a** user with many projects,
**I want to** search/filter projects in the sidebar by typing,
**so that** I can quickly find any project without scrolling.

**Acceptance Criteria:**
- [ ] Search input at the top of the sidebar, below the header
- [ ] `/` keyboard shortcut focuses the search input (when not in another input)
- [ ] Real-time filtering as user types (no debounce needed for local data)
- [ ] Matches project display names, project paths, and group names
- [ ] Matching a group name reveals all projects in that group
- [ ] Match text is highlighted with `<mark>` tags (blue highlight)
- [ ] Non-matching groups/projects are hidden
- [ ] Clear button (X) appears when search has text, clicking restores full view
- [ ] `/` shortcut hint badge shown when search is empty, hidden when focused
- [ ] Escape in search field clears the search text and blurs the input
- [ ] Empty result: "No matches" message displayed
- [ ] Case-insensitive matching

### US-2: Two-Line Project Display
**As a** user,
**I want to** see both the project name and an abbreviated path,
**so that** I can distinguish projects with similar names.

**Acceptance Criteria:**
- [ ] First line: display name (font-size-sm, text-primary)
- [ ] Second line: abbreviated path (font-size-xs, text-muted, mono font)
- [ ] Path abbreviated to last ~37 chars with leading `...` if longer than 40 chars
- [ ] Full path shown on hover via `title` attribute
- [ ] Path is also searchable (matches in search)
- [ ] Search match highlighting works on both name and path lines

### US-3: Project Rename
**As a** user,
**I want to** rename a project independently from its filesystem path,
**so that** I can give it a meaningful display name.

**Acceptance Criteria:**
- [ ] Double-click the project name to start inline editing (already exists via BaseInlineEdit)
- [ ] "Rename" option in project context menu triggers inline edit
- [ ] Enter confirms, Escape cancels
- [ ] Empty name reverts to default (last path segment)
- [ ] Rename persists to projects.json via existing `rename_project` command
- [ ] Renamed name appears immediately in sidebar (optimistic update)

### US-4: Flat Groups with Ungrouped
**As a** user,
**I want** projects organized in flat groups with Ungrouped at the bottom,
**so that** I can categorize my work without complexity.

**Acceptance Criteria:**
- [ ] Named groups render in sort_order, with chevron toggle
- [ ] Ungrouped group always renders last, cannot be renamed or deleted
- [ ] Ungrouped header shows "Ungrouped" text (not "Other")
- [ ] Group headers show project count badge
- [ ] Collapsing/expanding groups is instant (no animation)
- [ ] Group collapse state persists in the store (survives navigation, not page refresh)
- [ ] Empty groups (no projects) still show the header when no search is active

### US-5: "N New" Badge on Ungrouped
**As a** user,
**I want to** see how many new projects were discovered since I last looked,
**so that** I can decide when to organize them.

**Acceptance Criteria:**
- [ ] When background discovery finds new projects (tracked=false), count is tracked in the store
- [ ] Ungrouped header shows a blue badge: "N new" (e.g., "3 new")
- [ ] Badge clears when the user expands the Ungrouped group
- [ ] Badge is only shown when N > 0
- [ ] New projects land in Ungrouped (group_id = null, tracked = false)

### US-6: Drag-to-Reorder and Move Between Groups
**As a** user,
**I want to** drag projects to reorder them within a group or move them between groups,
**so that** I can organize my sidebar spatially.

**Acceptance Criteria:**
- [ ] Projects are draggable (drag handle visible on hover)
- [ ] Dragging a project to a group header moves it to that group
- [ ] Drop target highlighted with blue border on hover
- [ ] Dragged item shown at reduced opacity (0.4)
- [ ] Multi-selected projects (Ctrl+Click) can be dragged together
- [ ] Dropping on Ungrouped removes the group assignment (group_id = null)
- [ ] Sort order updated after reorder (sequential integers within group)
- [ ] Changes persist via existing `update_project_group` and `update_project_order` commands

### US-7: Group CRUD
**As a** user,
**I want to** create, rename, and delete groups,
**so that** I can organize projects into meaningful categories.

**Acceptance Criteria:**
- [ ] "+ Group" button in sidebar header creates a new group via inline input at top of tree
- [ ] Enter confirms group creation, Escape cancels
- [ ] Empty name aborts creation
- [ ] Double-click group header to rename
- [ ] Context menu on group header: "Rename group", "Delete group", "Collapse all projects"
- [ ] Deleting a group moves all its projects to Ungrouped
- [ ] Delete confirmation not needed (reversible by dragging projects back)
- [ ] Group operations use existing commands: `create_group`, `rename_group`, `delete_group`

### US-8: Project Ellipsis Menu
**As a** user,
**I want** a context menu on each project,
**so that** I can quickly access project actions.

**Acceptance Criteria:**
- [ ] Right-click on project header opens context menu
- [ ] Menu items: Sort by (submenu), Show Archived (toggle), Rename, Move to Group (submenu), Copy Path, Hide
- [ ] "Sort by" submenu: Recent, Oldest, Most Messages, Branch — changes session sort for that project
- [ ] "Show Archived" toggle shows/hides archived sessions below the divider
- [ ] "Move to Group" submenu: lists existing groups + "New group..." + "Remove from group"
- [ ] "Copy Path" copies project path to clipboard
- [ ] "Hide" hides the project from the sidebar
- [ ] Existing context menu infrastructure (BaseContextMenu) is reused

### US-9: Sessions Inline Under Projects
**As a** user,
**I want** sessions listed inline under each expanded project,
**so that** I can see recent sessions without a separate view.

**Acceptance Criteria:**
- [ ] Clicking project expands to show sessions (lazy-loaded, already implemented)
- [ ] Active sessions sorted by user preference (default: recent)
- [ ] Archived sessions shown below "-- archived --" divider when "Show Archived" is toggled on
- [ ] Archived sessions shown with reduced opacity (0.5)
- [ ] Divider line uses text-muted color, centered text
- [ ] Session items show: title (truncated), relative time, model badge, branch badge, message count

### US-10: Session Context Menu
**As a** user,
**I want** a context menu on sessions,
**so that** I can perform actions on individual sessions.

**Acceptance Criteria:**
- [ ] Right-click on session opens context menu
- [ ] Menu items: Archive/Unarchive (toggled), Copy Session ID, Resume, Fork
- [ ] "Archive" archives the session (metadata overlay, not file modification)
- [ ] "Unarchive" restores the session to the active list
- [ ] "Copy Session ID" copies UUID to clipboard
- [ ] "Resume" selects the session and initiates resume flow (preview -> type to continue)
- [ ] "Fork" triggers fork flow (--resume UUID --fork-session)
- [ ] Uses existing archive commands and session context menu infrastructure

### US-11: New Session Button on Project Header
**As a** user,
**I want** a [+] button on each project header,
**so that** I can quickly start a new session in that project.

**Acceptance Criteria:**
- [ ] [+] button shown on project header, visible on hover (right side)
- [ ] Button only shown for single-config projects (config_dirs.length === 1)
- [ ] Multi-config projects: button hidden (E-1 adds config picker)
- [ ] Clicking [+] clears current session, sets project context, and focuses ChatInput
- [ ] Button has `title="New session"` for accessibility
- [ ] Button does not interfere with project click-to-expand behavior (stopPropagation)

### US-12: Remove Onboarding Modal
**As a** developer,
**I want** the onboarding modal removed,
**so that** the Ungrouped + badge pattern replaces it cleanly.

**Acceptance Criteria:**
- [ ] `OnboardingModal.vue` is deleted
- [ ] All references in `App.vue` removed (import, template, handlers)
- [ ] `shouldShowOnboarding` computed removed from browser store
- [ ] `onboardingDismissed` state removed from browser store
- [ ] `dismissOnboarding` action removed from browser store
- [ ] `showOnboarding` ref removed from App.vue
- [ ] Command palette "Organize Projects" action removed or redirected
- [ ] `bulkUpdateProjects` IPC and store action retained (still useful for future bulk ops)

### US-13: Keyboard Navigation in Sidebar Tree
**As a** keyboard-driven user,
**I want** arrow key navigation in the sidebar,
**so that** I can browse projects and sessions without a mouse.

**Acceptance Criteria:**
- [ ] Sidebar tree container has `role="tree"` and `tabindex="0"`
- [ ] ArrowDown/ArrowUp moves focus between visible items
- [ ] ArrowRight expands a collapsed group/project
- [ ] ArrowLeft collapses an expanded group/project
- [ ] Enter/Space selects the focused item (opens session preview)
- [ ] Home/End jumps to first/last item
- [ ] Focused item has visible focus ring (`:focus-visible` style)
- [ ] Uses `useKeyboardNav` composable pattern
- [ ] `aria-expanded` on group and project headers
- [ ] `aria-selected` on the currently selected session

## Design Decisions (Pre-Made)

1. **Flat groups V1** — no nesting, deferred to future
2. **Ungrouped is implicit** — always at bottom, can't rename/delete, new projects land here
3. **No onboarding modal** — removed, badge + Ungrouped replaces it
4. **Single-pane organize** — drag between groups inline, no modal/panel
5. **Sessions inline** — expand project to see sessions
6. **Ellipsis menu on project header** — Sort by, Show Archived, Rename, Move to Group, Copy Path, Hide
7. **Session context menu** — Archive/Unarchive, Copy Session ID, Resume, Fork
8. **[+] on project header** — single-config projects only
9. **"N new" badge** — on Ungrouped header, clears on expand
10. **Archived divider** — "-- archived --" line separator

## Open Questions

None — all design decisions have been made.

## Data Model Impact

No schema changes needed. The v1 schema (ProjectsFile, ProjectRecord, GroupRecord) already supports all features:
- `group_id: Option<String>` for group assignment
- `sort_order: i32` for ordering
- `hidden: bool` for hiding
- `pinned: bool` for pinning
  > **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.
- `display_name: String` for rename
- `sort_preference: String` for session sort
- `tracked: bool` for new-project detection

No new Rust types or commands needed — all backend operations are already implemented.
