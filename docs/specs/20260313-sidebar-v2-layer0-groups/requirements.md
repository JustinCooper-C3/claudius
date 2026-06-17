# Feature: Sidebar V2 Layer 0 — Group Management

## Overview

Replace the existing 2,848-line sidebar (TheSidebar.vue + 11 child components) with a fresh sidebar shell that renders only collapsible group headers. This is Layer 0 of a top-down layered rebuild — it delivers the outermost container (group hierarchy) with create, rename, delete, and drag-reorder operations. Nothing renders inside the groups yet (no projects, no sessions). The old sidebar is nuked entirely; the store (`useBrowserStore`) and IPC layer (`src/ipc/browser.ts`) remain unchanged.

## Glossary

| Term | Definition |
|------|------------|
| Layer 0 | The first (outermost) layer of the sidebar V2 rebuild — group headers only, no child content |
| Group | A named container for organizing projects. Stored as `GroupRecord` in the browser store |
| Ungrouped | A pseudo-group that collects projects with no assigned group. Always renders last, has no stored record |
| Sidebar shell | The top-level sidebar component that replaces `TheSidebar.vue` |

## User Stories

### US-001: View group headers in the sidebar
**As a** user,
**I want** to see my project groups rendered as collapsible headers in the sidebar,
**So that** I can see the organizational structure of my workspace at a glance.

**Acceptance Criteria:**
- [ ] R-001.1: The sidebar renders a header row for each group returned by `useBrowserStore.sortedGroups`, in sort order
- [ ] R-001.2: Each group header displays the group name in uppercase, using `--font-size-xs`, `--color-text-secondary`, font-weight 600
- [ ] R-001.3: Each group header displays a project count badge (number of projects assigned to that group) using `--font-size-xs`, `--color-text-muted`
- [ ] R-001.4: Each group header has a chevron indicator that rotates 90 degrees (150ms transition) to reflect expanded/collapsed state
- [ ] R-001.5: Clicking a group header toggles its collapsed state via `useBrowserStore.toggleGroupCollapsed`
- [ ] R-001.6: An "Ungrouped" section renders after all named groups, only visible when at least one named group exists OR at least one project is ungrouped with named groups present
- [ ] R-001.7: The "Ungrouped" section is hidden when zero named groups exist (all projects are ungrouped — the grouping concept is irrelevant)

### US-002: Sidebar shell with header and resize
**As a** user,
**I want** a sidebar with a "Projects" header, a way to add groups, and a draggable resize handle,
**So that** I have a clean, functional sidebar frame before any content layers are added.

**Acceptance Criteria:**
- [ ] R-002.1: The sidebar shell renders with `--color-bg-secondary` background and `--color-border` right border
- [ ] R-002.2: The sidebar header displays "Projects" title and a "+ Group" button
- [ ] R-002.3: A loading indicator appears in the sidebar header while `useBrowserStore.loading` is true
- [ ] R-002.4: The sidebar is resizable via a drag handle between 200px and 500px, using the existing `useSidebarResize` composable (default 280px)
- [ ] R-002.5: A minimal footer renders at the bottom with a toggle for hidden project count (placeholder for Layer 1+)
- [ ] R-002.6: The old `TheSidebar.vue` and all old sidebar child components listed in the platform inventory are deleted

### US-003: Create a new group
**As a** user,
**I want** to create a new group from the sidebar,
**So that** I can start organizing my projects into named categories.

**Acceptance Criteria:**
- [ ] R-003.1: Clicking the "+ Group" button in the sidebar header shows an inline text input at the top of the group list
- [ ] R-003.2: Pressing Enter with a non-empty value calls `useBrowserStore.createGroup(name)` and the input disappears
- [ ] R-003.3: Pressing Escape or blurring with an empty value cancels the input without creating a group
- [ ] R-003.4: The newly created group appears in the group list at the correct sort position
- [ ] R-003.5: The inline input receives focus automatically when it appears

### US-004: Rename a group
**As a** user,
**I want** to rename a group inline,
**So that** I can correct or update group names without a modal dialog.

**Acceptance Criteria:**
- [ ] R-004.1: Double-clicking a group header's name enters inline edit mode, replacing the static text with an editable input pre-filled with the current name
- [ ] R-004.2: Pressing Enter with a non-empty value calls `useBrowserStore.renameGroup(groupId, newName)` and exits edit mode
- [ ] R-004.3: Pressing Escape reverts to the original name and exits edit mode
- [ ] R-004.4: The inline edit input selects all text on activation and receives focus immediately
- [ ] R-004.5: The "Ungrouped" pseudo-group is not renameable (no inline edit on double-click)

### US-005: Delete a group
**As a** user,
**I want** to delete a group,
**So that** I can remove organizational containers I no longer need, with child projects moving to Ungrouped.

**Acceptance Criteria:**
- [ ] R-005.1: A context menu trigger (right-click) on a group header shows a menu with a "Delete group" option
- [ ] R-005.2: Selecting "Delete group" calls `useBrowserStore.deleteGroup(groupId)`, which moves child projects to ungrouped
- [ ] R-005.3: The "Ungrouped" pseudo-group does not have a delete option in its context menu
- [ ] R-005.4: The group disappears from the list immediately after deletion (optimistic UI from store reactivity)

### US-006: Drag-reorder groups
**As a** user,
**I want** to drag group headers to reorder them,
**So that** I can arrange my groups in the order that makes sense to me.

**Acceptance Criteria:**
- [ ] R-006.1: Group headers are draggable (HTML5 drag-and-drop)
- [ ] R-006.2: A visual drop indicator (line or highlight) shows where the group will land during drag
- [ ] R-006.3: Dropping a group between other groups updates `sort_order` via the store and persists the new order
- [ ] R-006.4: The "Ungrouped" section is not draggable and always remains at the bottom
- [ ] R-006.5: Drag feedback is minimal — no animations beyond the drop indicator

### US-007: Old sidebar cleanup
**As a** developer,
**I want** all old sidebar components and the `useSidebarActions` composable removed,
**So that** there is no dead code or confusion about which sidebar is active.

**Acceptance Criteria:**
- [ ] R-007.1: `src/components/layout/TheSidebar.vue` is deleted
- [ ] R-007.2: All old sidebar child components are deleted: `ProjectGroup.vue`, `ProjectItem.vue`, `SessionItem.vue`, `SidebarSearch.vue`, `SidebarFooter.vue`, `ArchiveSection.vue`, `ArchiveDropZone.vue`, `FloatingActionBar.vue`, `NewGroupInput.vue`, `SessionSortDropdown.vue`, `ConfigPicker.vue`
- [ ] R-007.3: The `useSidebarActions` composable is deleted
- [ ] R-007.4: The `useSidebarKeyboardNav` composable is deleted (will be rebuilt in Layer 4)
- [ ] R-007.5: `App.vue` imports the new sidebar shell component instead of the old `TheSidebar.vue`
- [ ] R-007.6: No TypeScript or Vue compilation errors after cleanup
- [ ] R-007.7: The `useSidebarResize` composable is preserved and used by the new sidebar shell

## Out of Scope

- Project items inside groups (Layer 1)
- Session items inside projects (Layer 3)
- Config dir awareness for multi-config projects (Layer 2)
- Sidebar search/filter (Layer 4)
- Context menus beyond group delete (Layer 4 will unify all context menus)
- Multi-select of any kind (Layer 4)
- Keyboard navigation beyond basic tab/focus (Layer 4)
- TemplateManager button (orphaned, relocated in a future pass)
- `useSidebarActions` provide/inject pattern (killed permanently)
- Persisted sidebar width or collapsed state across app restarts
- Virtualized scrolling
- Animations beyond chevron rotation (150ms) and drag drop indicator

## Dependencies

- `useBrowserStore` (src/stores/useBrowserStore.ts) — provides `sortedGroups`, `collapsedGroups`, `createGroup`, `renameGroup`, `deleteGroup`, `toggleGroupCollapsed`, and project count data
- `src/ipc/browser.ts` — provides `invokeCreateGroup`, `invokeRenameGroup`, `invokeDeleteGroup` (called by the store, not by components directly)
- `useSidebarResize` composable (src/composables/useSidebarResize.ts) — drag handle resize logic, min 200px / max 500px
- `BaseContextMenu` component (src/components/base/BaseContextMenu.vue) — for group right-click context menu
- `BaseInlineEdit` component (src/components/base/BaseInlineEdit.vue) — for inline rename UX
- CSS custom properties from the existing theme (`--color-bg-secondary`, `--color-border`, `--font-size-xs`, `--color-text-secondary`, `--color-text-muted`)

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Sidebar V2 Roadmap | `docs/roadmaps/sidebar-v2/roadmap.md` | Layer definitions, dependency graph, resolved OQs |
| Sidebar V2 Domain Analysis | `docs/roadmaps/sidebar-v2/domain-analysis.md` | Entity relationships, operations table, new file placement |
| Sidebar V2 Platform Inventory | `docs/roadmaps/sidebar-v2/platform-inventory.md` | Full list of old components to delete, composable keep/kill decisions |
| Project & Session UX Spec | `docs/ux/project-session-ux.md` | Visual design targets (Section 7), density targets, typography scale |
| Project Organization Playground | `docs/playground/project-organization.html` | Visual mockup of group headers and drag-drop |
| Coding Standards | `docs/standards.md` | Component naming, file placement, barrel exports |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA roles, focus management, keyboard nav |
| Vue Context Menu Pattern | `docs/patterns/vue-context-menu.vue` | Reference pattern for right-click menus |
| Vue Drag-Drop Pattern | `docs/patterns/vue-drag-drop.ts` | Reference pattern for HTML5 drag-and-drop |
| ADR-009 Web Portability | `docs/adr/009-web-portability.md` | UI must remain web-deployable (no Tauri-only APIs in components) |

## Open Questions (Resolved)

- [x] OQ-1: Auto-expand newly created groups. User just made it, they want to see it.
- [x] OQ-2: "+ Group" button focuses existing input if already active. No cancel, no second input.
- [x] OQ-3: Simple group-specific drag handler (~30 lines). Groups are a flat list — generic `useDragDrop` composable is overkill.

## Review

_Not yet reviewed. Run `/spec-review sidebar-v2-layer0-groups` to analyze this document against the codebase._
