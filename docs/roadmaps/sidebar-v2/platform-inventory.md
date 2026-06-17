# Sidebar V2 — Platform Inventory

> Snapshot of what exists today. Components, composables, store, and IPC layer relevant to the sidebar rebuild.

---

## Specs (Sidebar-Related)

| Spec | Status | Relevance |
|------|--------|-----------|
| `20260308-project-session-browser` | Complete | Original sidebar + project tree |
| `20260308-session-lifecycle` | Complete | Resume, fork, config picker |
| `20260308-project-management` | Complete | Groups, rename, hide, drag-drop |
| `20260308-session-management` | Complete | Archive, multi-select, sort, floating action bar |
| `20260308-command-palette` | Complete | Ctrl+P fuzzy search overlay |
| `20260309-project-organization` | Complete | Drag-drop reordering, bulk organize |
| `20260310-sidebar-cleanup` | Complete | Consolidation pass on sidebar components |
| `20260309-ui-polish` | No tasks | Visual refinement pass (not started) |

---

## Sidebar Components (To Be Replaced)

| Component | Lines | Purpose |
|-----------|-------|---------|
| `layout/TheSidebar.vue` | 989 | Sidebar shell — groups, context menus, keyboard nav, multi-select, drag-drop, archive, sort, inline rename, template manager |
| `ProjectGroup.vue` | 196 | Group header + project list container |
| `ProjectItem.vue` | 494 | Project row with expand, sessions, config picker, inline rename, sort dropdown, archive section |
| `SessionItem.vue` | 181 | Session row with metadata, click/drag/context-menu handlers |
| `SidebarSearch.vue` | 154 | Inline search input with clear button |
| `SidebarFooter.vue` | 65 | Hidden projects toggle at sidebar bottom |
| `ArchiveSection.vue` | 115 | Collapsible archived sessions section per project |
| `ArchiveDropZone.vue` | 84 | Drag-to-archive drop target |
| `FloatingActionBar.vue` | 106 | Multi-select bulk action bar |
| `NewGroupInput.vue` | 79 | Inline input for creating new groups |
| `SessionSortDropdown.vue` | 165 | Per-project sort option dropdown |
| `ConfigPicker.vue` | 220 | Config dir selector (multi-config projects) |
| **Total** | **2,848** | |

## Sidebar Composables (To Be Evaluated)

| Composable | Lines | Purpose | Keep/Replace |
|------------|-------|---------|-------------|
| `useSidebarActions.ts` | — | Provide/inject contract for sidebar event handlers | Replace (kill provide/inject, use direct store access) |
| `useSidebarResize.ts` | — | Drag handle for sidebar width | Keep (generic, works with any sidebar shell) |
| `useMultiSelect.ts` | — | Ctrl+Click/Shift+Click selection logic | Keep (generic composable, not sidebar-specific) |
| `useSidebarSearch.ts` | — | Search query filtering + highlight | Evaluate (may need adapting to new component structure) |
| `useSidebarKeyboardNav.ts` | — | Arrow key tree navigation | Replace (new tree structure = new nav logic) |
| `useDragDrop.ts` | — | HTML5 drag-and-drop composable | Keep (generic) |

## Store (Unchanged)

| Store | Lines | Key State |
|-------|-------|-----------|
| `useBrowserStore.ts` | 759 | `projects`, `groups`, `sessions`, `expandedProjects`, `selectedSessionId`, `collapsedGroups`, `archivedSessions`, `archivedSessionIds` |

40+ actions covering: load, select, toggle, rename, hide, move, archive, unarchive, sort, bulk update. All IPC calls wrapped. Event listener for background discovery.

## IPC Layer (Unchanged)

| Module | Lines | Commands |
|--------|-------|----------|
| `src/ipc/browser.ts` | 285 | `list_projects`, `list_sessions`, `load_session`, `update_project_group`, `update_project_order`, `create_group`, `rename_group`, `delete_group`, `rename_project`, `hide_project`, `bulk_update_projects`, `archive_sessions`, `unarchive_sessions`, `get_archived_sessions`, `update_sort_preference` |

## Types (Unchanged)

| File | Key Types |
|------|-----------|
| `src/types/browser.ts` | `ProjectRecord`, `GroupRecord`, `SessionMeta`, `ConfigDirRecord`, `ArchiveEntry`, `ProjectBulkUpdate`, `SessionMessage` |
| `src/types/ui.ts` | `ContextMenuItem` |

## Base Components (Reusable)

| Component | Purpose |
|-----------|---------|
| `base/BaseContextMenu.vue` | Right-click context menu with submenu support |
| `base/BaseInlineEdit.vue` | Inline text editing (click to edit, Enter to confirm, Escape to cancel) |
| `base/BaseModal.vue` | Modal dialog with focus trap |

## Reference Documents

| Document | Location |
|----------|----------|
| UX Spec | `docs/ux/project-session-ux.md` |
| Playground: Project Browser | `docs/playground/project-browser.html` |
| Playground: Project Organization | `docs/playground/project-organization.html` |
| Playground: Session Lifecycle | `docs/playground/session-lifecycle.html` |
| Session Sorting Reference | `docs/reference/session-sorting.md` |
| Search Scoring Reference | `docs/reference/search-scoring.md` |
| Accessibility Standards | `docs/standards/accessibility.md` |
| Vue Context Menu Pattern | `docs/patterns/vue-context-menu.vue` |
| Vue Multi-Select Pattern | `docs/patterns/vue-multi-select.ts` |
| Vue Drag-Drop Pattern | `docs/patterns/vue-drag-drop.ts` |
| Vue Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` |

---

## Infrastructure

- **Build:** Vite + Bun (frontend), Cargo (backend)
- **Test runner:** Vitest (frontend), cargo test (backend — `cargo test -p claudius-core`)
- **Linting:** Biome (frontend)
- **Dev server:** `bun run dev` (Vite) + `cargo tauri dev` (Tauri)
- **No CI pipeline yet** — local testing only
