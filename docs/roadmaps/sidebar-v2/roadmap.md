# Sidebar V2 Roadmap

> **Goal:** Rebuild the Claudius sidebar using a Discord-style two-panel layout — a narrow group rail on the left and a content panel on the right. The old sidebar components have been nuked; the store (`useBrowserStore`) and IPC layer (`src/ipc/browser.ts`) remain intact. The Ink-Pixel Dark theme is now applied.

---

## Current State

**Old sidebar:** Deleted. 12 components + 2 composables removed in Layer 0 (spec `20260313-sidebar-v2-layer0-groups`).

**Layer 0 (tree-style groups):** Built and functional but being replaced. The tree-style collapsible group headers were prototyped, but user testing revealed a Discord-style two-panel approach is superior — it eliminates the nesting problem entirely and gives each content level more horizontal space.

**What exists now in `src/components/sidebar/`:**
- `TheSidebar.vue` — shell (will be restructured for two-panel)
- `SidebarGroupList.vue` — tree-style group list (will be replaced)
- `SidebarGroupHeader.vue` — tree-style group header (will be replaced)
- `index.ts` — barrel export

**Theme engine:** Fully operational (`src/core/theme/`). Ink-Pixel Dark applied with pixel fonts, 0px radius, warm palette. 57 CSS custom properties on `:root`.

**Store + IPC:** Solid. `useBrowserStore` has all group/project/session operations. `reorderGroups` backend command added.

**Validated playground:** `docs/playground/sidebar-discord.html` — interactive prototype of the two-panel layout with status indicators, confirmed by user review.

---

## Architecture: Two-Panel Sidebar

```
+--------+------------------------------+
| Group  | Content Panel                |
| Rail   |                              |
| 48px   | Projects → Configs → Sessions|
|        |                              |
| [★]    | Group Name            count  |
| [WK]●  | ┌ claudius              12   |
| [ME]   | │  default config            |
| [AI]●3 | │    "fix sidebar"      2h   |
| [..]!  | │    "add themes"       1d   |
|        | │  experimental              |
| [+]    | │    "deploy fix"       3d   |
|        | ┌ api-gateway            3   |
|        | │  "auth refactor"      1h   |
+--------+------------------------------+
```

**Group Rail (~48px):** Always visible. Badge per group with 1-2 letter abbreviation. Status indicators on badges. Click to switch groups. "All" view at top.

**Content Panel (~232px):** Shows projects for the selected group. Expandable projects reveal configs (multi-config) or sessions (single-config) directly.

### Status Indicator System

Badges show the highest-priority state of their child sessions:

| Priority | State | Visual | Meaning |
|----------|-------|--------|---------|
| 1 (highest) | Error | Red dot, static | A session errored |
| 2 | Running | Amber dot, pulsing | Sessions executing |
| 3 | Done | Green dot + count | Finished, not yet acknowledged |
| 4 (lowest) | Idle | No indicator | Nothing happening |

**Clearing done notifications:**
- Click a done session → acknowledges it (green dot clears, count decrements)
- Right-click group badge → "Clear all alerts" bulk dismiss
- Priority cascade: if running + done, badge shows running (amber > green)

---

## Features (Revised Layers)

### Layer 0.5: Two-Panel Shell + Group Rail

Replace the tree-style sidebar with the two-panel layout. Group rail with badges, content panel placeholder.

- Two-panel sidebar shell: rail (48px, `--sunken` bg) + content panel (`--surface` bg)
- Group badges with 1-2 letter abbreviations, click to select
- "All" badge at top of rail (shows all projects ungrouped)
- "+" button at bottom of rail (create new group)
- Active group indicator (accent left border on selected badge)
- Hover tooltips on badges showing group name + project count
- Status indicator dots on badges (aggregated from child sessions)
- Right-click context menu on badges: rename, delete, clear alerts
- Content panel header showing selected group name
- Nuke the tree-style Layer 0 components (SidebarGroupList, SidebarGroupHeader)

### Layer 1: Projects in Content Panel

Project rows inside the content panel for the selected group.

- Project rows with name, session count badge, status dot
- Click to expand/collapse
- Expand shows sessions (single-config) or config sub-items (multi-config)
- Running/done/error status dot per project (highest priority child)
- Context menu: rename, move to group, hide, copy path
- New session button per project (hover reveal)

### Layer 2: Config Awareness

Multi-config projects show config sub-items when expanded.

- Config entries as lightweight sub-headers under expanded projects
- Single-config projects skip directly to sessions (invisible layer)
- Config picker for new session creation in multi-config projects
- Config entries show account identity when available

### Layer 3: Sessions

Session items inside projects/configs.

- Session rows: title, relative time, model badge, message count
- Status dots: running (amber pulse), done (green), error (red), idle (none)
- Click to preview in main area
- Clicking a "done" session acknowledges it (clears notification)
- Sort per project (recent, oldest, messages, branch)
- Archive section per project

### Layer 4: Polish

Cross-cutting features after Layers 0.5-3 are solid.

- Search/filter in content panel
- Keyboard navigation (rail + content panel)
- Multi-select sessions + floating action bar
- Sidebar resize handle
- Persisted rail selection + expanded state

---

## Dependency Graph

```
Layer 0.5: Two-Panel Shell + Group Rail
  |
  v
Layer 1: Projects in Content Panel
  |
  v
Layer 2: Config Awareness
  |
  v
Layer 3: Sessions
  |
  v
Layer 4: Polish
```

---

## Beyond This Milestone

- **Command palette integration** — re-wire to new sidebar selection model
- **Virtualization** — for projects with 100+ sessions
- **Persisted sidebar state** — save to `~/.claudius/preferences.json`
- **Onboarding modal** — first-launch bulk organize flow

---

## Open Questions (Resolved)

1. **Nuke old sidebar immediately.** Done in Layer 0 spec.
2. **Kill `useSidebarActions`.** Done. Components use store directly.
3. **TemplateManager left orphaned.** Deferred.
4. **Density tuned live.** Confirmed during Layer 0 prototyping.
5. **Discord-style two-panel layout.** Confirmed via playground prototype (`docs/playground/sidebar-discord.html`). Replaces tree-style group headers.
6. **Status indicators.** Priority cascade: error > running > done > idle. Done clears on session visit or bulk "Clear all alerts" right-click.
