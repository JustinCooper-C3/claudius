# Project & Session Management UX

> Comprehensive UX requirements for Claudius's project browser, session lifecycle, and workspace navigation. Covers user journeys, information architecture, interaction patterns, and visual design for Phases 1.3 through 2.

**Date:** 2026-03-08
**Status:** Active -- Phase 1.3/1.4 complete, UX specs in progress
**Audience:** Developers building Claudius, UX reviewers, founder
**Roadmap:** [`docs/roadmaps/project-session-ux/roadmap.md`](../roadmaps/project-session-ux/roadmap.md) -- 4 specs, ~83 SP

---

## Locked Features (from playground review)

The following features were validated in the playground prototypes (`playground/project-browser.html`, `playground/session-lifecycle.html`) and are confirmed as requirements for implementation. These are no longer exploratory.

### From Project Browser Playground (locked)

- **Project groups with collapsible headers** -- uppercase muted text, chevron toggle, project count badge
- **Session list per project** -- reverse chronological, metadata row (time, model badge, branch badge, message count)
- **Multi-select sessions** -- Shift+Click range, Ctrl+Click toggle, distinct selection highlight
- **Floating action bar** -- appears at sidebar bottom when sessions selected, shows count + Archive/Unarchive/Clear buttons
- **Drag-to-archive drop zone** -- orange dashed border appears during drag, "Drop to archive" label
- **Archive section per project** -- collapsible, grayed out, session count badge, collapsed by default
- **Session sort dropdown** -- per-project: Recent, Oldest, Most messages, Branch options
- **Sidebar search/filter** -- inline text field, real-time filtering across projects and sessions
- **Sidebar drag handle** -- resize between min (200px) and max (500px), blue highlight on hover
- **Command palette** -- Ctrl+P overlay, 600px wide, fuzzy search, categorized results (Recent Sessions, Projects, Actions), keyboard navigation, Enter/Esc
- **Onboarding modal** -- triggered on first launch with 10+ ungrouped projects, list view with group dropdowns, Import Selected / Skip buttons
- **Running session indicators** -- green pulsing dot on active sessions, token usage display

### From Session Lifecycle Playground (locked)

- **Preview-to-resume flow** -- read-only preview with orange "Preview" status, ChatInput visible, process starts on first message send
- **Config dir picker** -- inline selector for multi-config projects, skipped for single-config, shows account identity per config
- **Fork session dialog** -- confirmation dialog showing source session UUID, "From:" breadcrumb, forked session gets purple status indicator
- **Connect to running session** -- session strip showing running/errored sessions, click to connect and stream live output
- **State indicators** -- 5 states: Running (green pulse), Idle (no indicator), Preview (orange), Error (red), Stale (muted). Dots not icons. Only Running and Error are visually prominent.
- **Completed block** -- token summary row after assistant responses (input tokens, output tokens, duration, turns)
- **Streaming cursor** -- blue blinking cursor during live output

### Still Exploratory (not locked)

- **Inline sidebar search scoring algorithm** -- exact vs fuzzy ranking TBD
- **Drag-and-drop project reordering within groups** -- validated visually but interaction edge cases (fast moves, scroll during drag) need more testing
- **Group reordering** -- not prototyped, handle via settings panel if needed
- **Session annotation/tagging** -- mentioned in P2 but not prototyped
- **Theme customization** -- deferred to Phase 3+

---

## Table of Contents

1. [User Personas & Scenarios](#1-user-personas--scenarios)
2. [Key User Journeys](#2-key-user-journeys)
3. [Information Architecture](#3-information-architecture)
4. [Interaction Patterns](#4-interaction-patterns)
5. [Feature Requirements (Prioritized)](#5-feature-requirements-prioritized)
6. [Open UX Questions](#6-open-ux-questions)
7. [Visual Design Notes](#7-visual-design-notes)

---

## 1. User Personas & Scenarios

### Persona A: Solo Dev ("Alex")

- 3-5 active projects, one Claude account
- Uses Claude Code daily from both CLI and Claudius
- Typically has 1-2 sessions running concurrently
- Wants fast session resume -- "where was I on that refactor?"
- Doesn't care about groups or multi-account. Cares about speed.

**Key scenario:** Alex opens Claudius, sees recent sessions across projects sorted by last activity, clicks the one from yesterday, reads the conversation, types a follow-up message, and the session resumes. Total time from app launch to productive: under 5 seconds.

### Persona B: Multi-Project Dev ("Morgan")

- 10+ projects across personal, work, and client accounts
- 2-3 Claude accounts (personal Max, work org, client org)
- Different MCP configs per context (work has Jira MCP, personal doesn't)
- Needs project groups to impose order on the sidebar
- Switches identity/config when moving between client work and personal projects

**Key scenario:** Morgan opens Claudius, navigates to the "Client-X" project group, expands the project, picks the session from yesterday's sprint, selects the client org config dir, and resumes. Separately, Morgan starts a fresh session on a personal project using the default personal config -- no picker needed since that project only has one config.

### Persona C: Power User / Parallel Runner ("Dev")

- Runs 3-5 Claude sessions simultaneously across projects
- Heavily keyboard-driven, rarely uses the mouse for navigation
- Forks sessions to explore alternative approaches
- Wants to see at a glance which sessions are running, which need attention
- Monitors cost/token burn across sessions

**Key scenario:** Dev has two sessions running. Uses Ctrl+P to open the command palette, types the project name, hits Enter to create a new session. Forks an existing session with a right-click. Checks the sidebar badges to see which session just finished. Never touches the sidebar scroll -- everything via keyboard.

---

## 2. Key User Journeys

### Journey 1: First Launch (Empty State / Onboarding)

```
App launches
  |
  v
Background migration starts (non-blocking)
  |
  +-- Scans ~/.claude/projects/ for project dirs
  +-- Scans ~/.claude-*/ for isolated config dirs
  +-- Creates ~/.claudius/ if missing
  |
  v
[Sidebar]: "Discovering projects..." spinner
[Main area]: Empty state with welcome message
  |
  v
Projects appear in sidebar as discovered (progressive)
  |
  v
User sees 47 projects dumped ungrouped in "Other"
  |
  v
First-run prompt (one-time):
  "Claudius found 47 projects. Want to organize them?"
  [Organize Now] [Skip -- show all]
  |
  +-- "Organize Now" -> opens project management panel
  +-- "Skip" -> all projects visible, ungrouped
```

**Empty state content (main area):**

```
Claudius

No active session.

Quick actions:
  [N] New session in current project
  [Ctrl+P] Open command palette
  [Ctrl+B] Toggle sidebar

Or click a session in the sidebar to preview it.
```

**Recommendation:** The empty state should teach keyboard shortcuts. Power users will learn them on day one and never see this screen again. First impression matters -- make it feel fast and capable, not consumer-y.

### Journey 2: Adding a Project for the First Time

Projects are auto-discovered, not manually added. But the user needs to **opt in** to caring about a project.

```
User opens Claudius after using `claude` CLI in a new directory
  |
  v
Background migration picks up the new project slug
  |
  v
New project appears in sidebar under "Other" (ungrouped)
  |
  v
Optional: sidebar shows a subtle "1 new" indicator on "Other" group
  |
  v
User right-clicks the project -> context menu:
  - Rename (set display name)
  - Move to group -> [existing groups] | New group...
  - Pin to top
  > **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.
  - Hide project
  |
  v
User assigns it to "Work" group, renames from
  "manage-service" to "Dler Service Manager"
```

**"Hidden projects" model:** Projects the user doesn't care about (random one-off CLI usage in temp dirs) can be hidden. A "Show hidden" toggle at the bottom of the sidebar reveals them. Hidden state persists in `projects.json`.

**Recommendation:** Do NOT require manual project addition. Auto-discovery is the right default. The friction point is *organizing*, not *finding*. The first 10 seconds should show everything; the next 60 seconds are for organizing.

### Journey 3: Browsing and Resuming a Session

```
User clicks a project in sidebar (or uses keyboard)
  |
  v
Project expands, shows sessions (lazy-loaded)
  Loading indicator: skeleton rows while fetching
  |
  v
Sessions listed: reverse chronological
  Each shows:
    - Last prompt (title, truncated 80 chars)
    - Relative time ("2h ago", "3d ago")
    - Model badge (sonnet-4, opus-4)
    - Branch badge (master, feat/auth)
    - Message count (42 msgs)
  |
  v
User clicks a session
  |
  v
[Main area]: Session preview loads (read-only)
  - Header: model, tokens, cost, branch, time range
  - Conversation: reuses ChatThread components
  - No input area -- this is read-only preview
  |
  v
User decides to continue this session
  |
  v
User types in the ChatInput (now visible below preview)
  |
  v
Process starts on first message:
  1. ChatInput appears at bottom of preview
  2. User types, hits Ctrl+Enter
  3. CLI spawns with --resume <UUID>
  4. Preview transitions to live session
  5. New messages append below existing ones
```

**Critical detail:** The transition from preview to live session must be seamless. No page reload, no flash, no "connecting..." delay that breaks flow. The conversation is already rendered; new messages just append.

### Journey 4: Starting a Fresh Session with Config Selection

```
User clicks "New Session" in header (or presses Ctrl+N)
  |
  v
If current project has multiple config dirs:
  |
  +-- Config picker appears (inline, not modal)
  |   Shows: account name/email per config dir
  |   Last-used config is pre-selected
  |   User picks or confirms default
  |
  v
If current project has one config dir:
  |
  +-- Skip picker entirely, use the only option
  |
  v
Main area clears to empty state
ChatInput is focused and ready
  |
  v
User types first message, hits Ctrl+Enter
  |
  v
CLI process spawns (new session, selected config dir)
Session ID appears in header
Events stream into chat thread
```

**Where does the config picker live?** Inline in the SessionBar area, not as a modal dialog. Modals are disruptive for a quick config selection. The picker should be a compact dropdown that appears when needed and stays out of the way when not.

### Journey 5: Forking a Session

```
User is viewing a session preview (or an active session)
  |
  v
User right-clicks the session in sidebar
  OR uses command palette: "Fork Session"
  OR clicks a fork button in the session preview header
  |
  v
Context menu / palette shows:
  "Fork: create a new session branching from this conversation"
  |
  v
User confirms
  |
  v
Main area transitions to new session:
  - Previous conversation visible (scrolled up)
  - ChatInput appears at bottom
  - Header shows "Forked from <session-id>"
  - Badge: new session indicator
  |
  v
User sends first message
  CLI spawns with --resume <UUID> --fork-session -p "..."
  New session ID returned, displayed in header
```

**Recommendation:** Forking should feel like branching in git. Visual language should reinforce that the original is untouched. A small "forked from: abc123" breadcrumb in the session preview header.

### Journey 6: Organizing Projects into Groups

```
Method A: Right-click context menu
  User right-clicks project in sidebar
  -> "Move to group" -> submenu:
     - example-app
     - Work
     - Personal
     - + New group...
  User selects "Work"
  Project animates into the Work group section

Method B: Drag and drop (P1, not P0)
  User drags project from "Other" to "Work" group header
  Drop target highlights on hover
  Project snaps into the group on release

Method C: Bulk organize (first-launch flow)
  User opens project management panel (gear icon in sidebar header)
  List view of all projects with:
    - Checkbox column
    - Display name (editable inline)
    - Group dropdown
    - Path (read-only, dimmed)
    - Hidden toggle
  Select multiple, "Move to group" bulk action
```

**Recommendation:** Method A (context menu) is P0. Method C (bulk organize) is P0 for first launch only. Method B (drag-and-drop) is P1 -- nice to have but not critical for usability. Organizing 47 projects via right-click one at a time is painful, so the bulk panel is essential for onboarding.

### Journey 7: Switching Between Projects Quickly

```
Method A: Command palette (Ctrl+P)
  Opens fuzzy-search overlay
  User types project or session name
  Results show: projects, recent sessions, actions
  Arrow keys to navigate, Enter to select
  Instant switch -- no sidebar interaction needed

Method B: Sidebar navigation
  Click project to expand/collapse
  Click session to preview
  Sidebar scroll position persists

Method C: Keyboard shortcuts (Phase 2)
  Ctrl+1-9: switch to nth open session tab
  Ctrl+Tab: cycle between recent sessions
  Ctrl+Shift+E: focus sidebar
```

**Recommendation:** Command palette (Ctrl+P) is THE killer navigation feature. If you only build one keyboard interaction, build this one. It should search across: project names, session titles (last prompt), group names, and actions ("New session", "Fork", "Settings"). VS Code's Ctrl+P is the gold standard here -- fast, fuzzy, always available.

### Journey 8: Discovering a New Project (After Using Claude CLI Directly)

```
User uses `claude` CLI directly in a terminal for a new project
  |
  v
Claude Code creates files in ~/.claude/projects/NEW-PROJECT-slug/
  |
  v
User switches to Claudius
  |
  v
Background migration runs (on focus or on a timer)
  |
  v
New project appears in sidebar under "Other"
  Subtle animation or highlight: "New" badge that fades after first click
  |
  v
User clicks it, sees the session they just had in CLI
Session preview works immediately
```

**Recommendation:** Background migration should also run on window focus, not just on launch. Users constantly switch between terminal and Claudius. The sidebar should reflect reality within 1-2 seconds of switching to Claudius.

---

## 3. Information Architecture

### Sidebar (Left Panel) — Discord-Style Two-Panel Layout

> Validated via playground prototype (`docs/playground/sidebar-discord.html`). This replaces the earlier tree-style hierarchy design.

The sidebar uses a two-panel layout inspired by Discord's server/channel pattern. A narrow **Group Rail** on the left provides top-level navigation; a wider **Content Panel** on the right shows the projects and sessions for the selected group.

```
+--------+------------------------------+
| Group  | Content Panel                |
| Rail   |                              |
| 48px   | Projects > Configs > Sessions|
|        |                              |
| [★]    | Group Name            count  |
| [WK]●  | > claudius              12   |
| [ME]   | |  default config            |
| [AI]●3 | |    "fix sidebar"      2h   |
| [..]!  | |    "add themes"       1d   |
|        | |  experimental              |
| [+]    | |    "deploy fix"       3d   |
|        | > api-gateway            3   |
|        | |  "auth refactor"      1h   |
+--------+------------------------------+
```

#### Group Rail (48px, left edge)

Always-visible vertical strip that acts as the top-level navigation.

- **"All" badge at top** — shows all projects across every group (category labels separate them in the content panel)
- **One badge per group** — 1-2 letter abbreviation (e.g., `WK`, `ME`, `AI`), click to filter the content panel
- **"Ungrouped" badge** (`..`) — shows projects not assigned to any group
- **"+" badge at bottom** — create a new group
- **Active indicator** — accent-colored left border on the selected badge
- **Status indicators on badges** — aggregated from child sessions using priority cascade:
  - Error (red dot, static) > Running (amber dot, pulsing) > Done (green dot + count) > Idle (no indicator)
  - Done count shown as a small number next to the green dot (e.g., `●3`)
- **Hover tooltip** — group name, project count, status breakdown (error/running/done counts)
- **Right-click context menu** — Rename group, Delete group, Clear all alerts

#### Content Panel (remaining sidebar width, right)

Shows the projects and sessions for whichever group is selected in the rail.

- **Header** — selected group name + project count
- **"All" view** — when the "All" badge is active, projects are listed with category labels (group names as section dividers)
- **Project rows** — expandable, showing:
  - Display name, session count badge, status dot (highest priority child), expand chevron
  - Click to expand/collapse
- **Config sub-items** (multi-config projects only) — lightweight sub-headers under expanded projects, each expandable to reveal sessions. Single-config projects skip this layer and show sessions directly.
- **Session rows** — flat list items under their project (or config), showing:
  - Last prompt (title, truncated), relative time, model badge, message count, status dot

#### Navigation Hierarchy

The two-panel model creates a four-level hierarchy, but each level occupies its own visual space rather than nesting inline:

```
Rail (group selection) -> Content Panel (projects) -> Config (optional) -> Sessions
```

**Hierarchy rules:**
1. The rail controls which group's projects appear in the content panel — clicking a badge is the top-level filter
2. "All" view shows every project, grouped by category labels
3. Projects within the content panel are collapsible items (chevron, session count badge, status dot)
4. Multi-config projects show config sub-items as an intermediate expandable layer
5. Single-config projects expand directly to sessions (config layer is invisible)
6. Sessions within projects/configs are flat list items (last prompt title, metadata row)
7. "Ungrouped" (`..`) badge in the rail replaces the old "Other" group
8. Hidden projects are excluded unless "Show hidden" is active

**What metadata is visible at each level:**

| Level | Where | Visible Data |
|-------|-------|-------------|
| Group | Rail badge | 1-2 letter abbreviation, status dot (aggregated), hover tooltip with name + project count + status breakdown |
| Project | Content panel row | Display name, session count badge, expand chevron, status dot (highest priority child session) |
| Config | Content panel sub-row | Config dir name, session count, expand chevron (multi-config projects only) |
| Session | Content panel row (nested) | Last prompt (title), relative time, model badge, message count, state indicator dot |

### Main Content Area (Right Panel)

The main content area has three modes:

```
Mode 1: Empty State
  - Welcome message
  - Keyboard shortcut hints
  - Quick action buttons

Mode 2: Session Preview (read-only)
  - Session metadata header (model, tokens, cost, branch, time)
  - Back button
  - ChatThread with historical messages
  - "Resume" and "Fork" action buttons at bottom
  - ChatInput appears when user wants to resume

Mode 3: Active Session (live)
  - SessionBar (status, session ID, config)
  - ChatThread (live messages streaming)
  - ChatInput (active, accepts input)
  - Error banner (if applicable)
```

**Recommendation:** Mode 2 (session preview) should have a subtle visual distinction from Mode 3 (active session) -- not just the absence of ChatInput. Consider a muted background tint or a "READ ONLY" label in the header to prevent confusion about whether typing will start a process.

### State Indicators

Session state indicators appear as colored dots or badges in both the sidebar and header:

| State | Indicator | Color | Meaning |
|-------|-----------|-------|---------|
| Idle | Hollow circle | `--color-text-muted` | Session exists, no process running |
| Running | Pulsing filled circle | `--color-accent-green` | CLI process active, executing |
| Waiting | Filled circle | `--color-accent-blue` | Process running, waiting for user input |
| Error | Filled circle | `--color-accent-red` | Last execution failed |
| Completed | Checkmark | `--color-accent-green` | Session completed successfully |
| Stale | Dimmed text | `--color-text-muted` | Session older than 7 days, no recent activity |

**Recommendation:** Only "Running" and "Error" need to be visually prominent. Everything else should be subtle. Don't turn the sidebar into a Christmas tree of colored dots -- information density matters more than decoration.

### Empty States

| Context | Empty State Content |
|---------|-------------------|
| Sidebar (no projects) | "No projects discovered yet. Use Claude Code in a project directory, then restart Claudius." |
| Project (no sessions) | "No sessions found" (italic, muted) |
| Session preview (empty) | "This session has no displayable messages." |
| Active chat (no messages) | "Claudius" heading + "Send a message to get started" + keyboard shortcut hints |
| Search results (no matches) | "No projects or sessions match your search." |
| Group (all projects hidden) | Group header hidden entirely when empty |

---

## 4. Interaction Patterns

### Keyboard Shortcuts

| Shortcut | Action | Priority | Notes |
|----------|--------|----------|-------|
| `Ctrl+B` | Toggle sidebar | P0 | Already implemented |
| `Ctrl+P` | Open command palette | P0 | Fuzzy search across projects, sessions, actions |
| `Ctrl+N` | New session | P0 | Clears current, focuses input |
| `Ctrl+Enter` | Send message | P0 | Already implemented (Cmd+Enter on Mac) |
| `Escape` | Close palette / back from preview | P0 | Context-dependent |
| `Ctrl+Shift+E` | Focus sidebar | P1 | Moves keyboard focus to sidebar list |
| `Ctrl+K` | Quick search (alias for Ctrl+P) | P1 | Familiar from VS Code |
| `Ctrl+Tab` | Cycle recent sessions | P2 | Phase 2 (tabs) |
| `Ctrl+1-9` | Switch to tab N | P2 | Phase 2 (tabs) |
| `Ctrl+W` | Close current tab | P2 | Phase 2 (tabs) |
| `Ctrl+Shift+T` | Reopen last closed tab | P2 | Phase 2 (tabs) |

**Recommendation:** `Ctrl+P` is the highest-leverage keyboard shortcut to implement. It unlocks the entire navigation model without touching the sidebar. Build it before anything else in the interaction layer. The command palette should be ready by Phase 1.3.

### Command Palette (Ctrl+P)

```
+--------------------------------------------------+
| > search query here...                     Ctrl+P |
|--------------------------------------------------|
| RECENT SESSIONS                                   |
|   claudius: "add project grouping to sidebar"  2h |
|   web-portal: "fix SSE streaming bug"          1d |
|                                                   |
| PROJECTS                                          |
|   claudius                          3 sessions    |
|   web-portal                       12 sessions    |
|                                                   |
| ACTIONS                                           |
|   New Session                          Ctrl+N     |
|   Fork Current Session                            |
|   Organize Projects                               |
+--------------------------------------------------+
```

**Behavior:**
- Opens centered overlay (not in sidebar, not a modal with backdrop)
- Fuzzy matching on project names, session titles, action names
- Arrow keys navigate, Enter selects, Escape closes
- Results update as you type (debounced 50ms)
- Recent sessions appear first when query is empty
- Actions appear when query matches action keywords
- Selecting a session opens its preview
- Selecting a project expands it in the sidebar and focuses the first session

### Right-Click Context Menus

**On a project item:**

```
Rename
Move to group  >  [example-app, Work, Personal, + New group...]
Pin to top
> **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.
---
Hide project
---
Open in terminal
Copy path
```

**On a session item:**

```
Resume session
Fork session
---
Copy session ID
Open JSONL file
---
View in config: ~/.claude/  (if multiple configs)
```

**On a group header:**

```
Rename group
Delete group (moves projects to Other)
Collapse all projects
```

**Recommendation:** Context menus should be native-feeling (use Tauri's menu API or a well-styled custom menu). Don't use a consumer-app floating card with rounded corners and shadows. Think right-click in VS Code's explorer -- minimal, fast, no animation.

### Search & Filter (P1)

The sidebar search field filters the visible hierarchy in real-time:

```
[Search projects and sessions...]

Matching behavior:
  - Matches project display names
  - Matches session last-prompt titles
  - Matches group names
  - Matches branch names
  - Case-insensitive, fuzzy

Display:
  - Non-matching groups/projects collapse
  - Matching sessions show even if parent project is collapsed
  - Clear button (X) restores full view
  - Empty result: "No matches" message
```

### Inline Editing

**Project rename:** Double-click the project name in the sidebar, or select "Rename" from context menu. Name becomes an editable text field. Enter to confirm, Escape to cancel. No save button.

**Group rename:** Same pattern on group headers.

**Recommendation:** Inline editing should feel like renaming a file in VS Code's explorer. Click to select, second click (or F2) to rename. No modal, no form. Instant.

### Quick Actions

These appear in multiple places to reduce click distance:

**In session preview header:**
- [Resume] -- Start a process continuing this session
- [Fork] -- Create a branch from this session
- [Back] -- Return to active chat (already implemented)

**In project item (on hover, right side):**
- [+] -- New session in this project

**In header bar:**
- [New Session] -- Already implemented
- Status dot with tooltip -- Already implemented

### Drag-and-Drop (P1)

**Supported operations:**
- Drag a project between groups (reorder within group, move across groups)
- Drag a project to "Other" to ungroup it
- Drag to reorder projects within a group

**Not supported (intentionally):**
- Dragging sessions (no reordering -- chronological is the only sane order)
- Dragging groups (rare enough to handle via settings panel)
- Cross-window drag (Phase 2 tabs)

**Visual feedback:**
- Drag source: ghosted/dimmed at original position
- Drop target: blue highlight line above/below the target position
- Invalid drop: no highlight, cursor changes to "not allowed"
- Drop animation: item slides into position (150ms ease)

---

## 5. Feature Requirements (Prioritized)

### P0: Must Have for Usable Product

These are blocking. Without them, the product is not usable for daily work.

| ID | Feature | Phase | Notes |
|----|---------|-------|-------|
| P0-01 | Project list in sidebar (auto-discovered) | 1.3 | Already scaffolded in `TheSidebar.vue` |
| P0-02 | Session list per project (lazy-loaded, metadata) | 1.3 | Already scaffolded in `ProjectItem.vue`, `SessionItem.vue` |
| P0-03 | Session preview (read-only conversation display) | 1.3 | Already scaffolded in `SessionPreview.vue` |
| P0-04 | Resume a specific session by UUID | 1.4 | `--resume <UUID>` CLI integration |
| P0-05 | Process starts on first message (not on click) | 1.4 | Preview is free; process spawn is expensive |
| P0-06 | Background project migration on launch | 1.3 | Non-blocking scan of `~/.claude/` |
| P0-07 | Project grouping via context menu | 1.3 | Right-click -> Move to group |
| P0-08 | Project registry persistence (`projects.json`) | 1.3 | Display name, group, order, hidden flag |
| P0-09 | Config dir picker (multi-config projects) | 1.4 | Already scaffolded in `ConfigDirPicker.vue` |
| P0-10 | JSONL parser with fault tolerance | 1.3 | Skip corrupt lines, handle empty files |
| P0-11 | Sidebar toggle (Ctrl+B) | 1.3 | Already implemented |
| P0-12 | New session button + Ctrl+N shortcut | 1.3 | Already partially implemented |
| P0-13 | Running session tracking (prevent duplicate processes) | 1.4 | Session UUID -> execution ID map |
| P0-14 | Graceful process shutdown | 1.4 | Two-stage on Unix, immediate on Windows |
| P0-15 | Session state indicators (running/error) in sidebar | 1.4 | Colored dot on SessionItem |

### P1: Important for Daily Workflow

Not blocking initial use, but required for the product to be genuinely good.

| ID | Feature | Phase | Notes |
|----|---------|-------|-------|
| P1-01 | Command palette (Ctrl+P) | 1.3/2 | Fuzzy search across everything |
| P1-02 | Fork session | 1.4 | `--resume <UUID> --fork-session` |
| P1-03 | Sidebar search/filter | 1.3 | Inline text filter |
| P1-04 | Drag-and-drop project reordering | 1.3 | Within and across groups |
| P1-05 | Bulk project organization panel | 1.3 | First-launch onboarding for 47 projects |
| P1-06 | Inline rename (project, group) | 1.3 | Double-click to edit |
| P1-07 | "New project appeared" indicator | 1.3 | Badge on "Other" group after migration |
| P1-08 | Hidden projects toggle | 1.3 | Hide noise, show on demand |
| P1-09 | Background migration on window focus | 1.3 | Not just on launch |
| P1-10 | Keyboard navigation in sidebar | 2 | Arrow keys, Enter, Space for expand |
| P1-11 | Session preview -> resume transition | 1.4 | Seamless, no page reload |
| P1-12 | Pin projects to top of group | 1.3 | Quick access for favorites |
| P1-13 | Session item hover quick actions | 1.4 | Resume, Fork buttons on hover |

### P2: Nice to Have, Can Defer

These improve the experience but aren't needed for the core workflow.

| ID | Feature | Phase | Notes |
|----|---------|-------|-------|
| P2-01 | Tabbed sessions (multi-session view) | 2 | VS Code-style tab bar |
| P2-02 | Split view (two sessions side by side) | 2 | Drag-to-split |
| P2-03 | Session badges (needs input, processing) | 2 | CLAUDIUS.md vision |
| P2-04 | Haiku auto-summaries on tab switch | 2 | "Done / Decided / Next" |
| P2-05 | Keyboard shortcuts Ctrl+1-9 for tabs | 2 | Tab switching |
| P2-06 | Drag-to-detach into separate window | 3+ | Multi-window |
| P2-07 | Session cost/token aggregation dashboard | 5 | Multi-account usage |
| P2-08 | Notification badges on app icon | 3+ | System tray integration |
| P2-09 | Theme customization beyond dark | 3+ | Light theme, custom colors |
| P2-10 | Session annotation/tagging | 3+ | User-defined labels |

---

## 6. Open UX Questions

### OQ-UX-1: Should the sidebar show ALL discovered projects by default?

**Context:** Claude CLI touches many directories -- temp dirs, one-off questions, CI artifacts. The user's machine has 47 projects. Showing all of them creates noise.

**Impact:** Onboarding experience, daily usability.

**Options:**

| Option | Pros | Cons |
|--------|------|------|
| A: Show all, user hides unwanted | Zero-config, nothing missed | Noisy on first launch, requires cleanup |
| B: Show none, user adds projects | Clean sidebar, intentional | User might miss projects, friction to add |
| C: Show all but offer first-launch organizer | Best of both worlds | Requires building the bulk organizer |

**Recommendation:** Option C. Show everything on first launch, immediately offer the bulk organize panel. The organizer is a one-time cost that pays off forever. After initial organization, new projects appear in "Other" and the user triages them individually.

### OQ-UX-2: Command palette scope -- global or contextual?

**Context:** Should Ctrl+P always search everything, or should it be scoped to the current project?

**Impact:** Navigation speed for multi-project users.

**Options:**

| Option | Pros | Cons |
|--------|------|------|
| A: Always global | Simple, predictable | May show too many results |
| B: Scoped to current project, with "show all" toggle | Focused results | Extra cognitive load |
| C: Global, but recent/current project results ranked higher | Best relevance | Slightly more complex ranking |

**Recommendation:** Option C. Global search with recency/context weighting. The current project's sessions appear first, then other projects. No scope toggle needed -- fuzzy matching + good ranking handles it.

### OQ-UX-3: How should "active project" be determined?

**Context:** Several features depend on "current project" (New Session, config picker). But Claudius is project-agnostic at the app level -- it shows all projects.

**Impact:** New session creation, config selection, header context.

**Options:**

| Option | Pros | Cons |
|--------|------|------|
| A: Last interacted project in sidebar | Implicit, low friction | Can be confusing if user clicks around |
| B: Explicit project selector in header | Clear, intentional | Extra click to switch projects |
| C: No "active project" -- always ask during new session | No ambiguity | Friction on every new session |

**Recommendation:** Option A for now. The last project the user expanded or whose session they selected becomes the implicit context. If they haven't interacted with any project yet, "New Session" either uses the last-used project from `preferences.json` or prompts with the command palette to pick one. Don't add an explicit project selector to the header -- that's tab territory (Phase 2).

### OQ-UX-4: Session preview + input area coexistence

**Context:** Currently, session preview replaces the active chat entirely. But the "process starts on first message" pattern means the user needs to see the preview AND have an input area to type into.

**Impact:** The core resume workflow.

**Options:**

| Option | Pros | Cons |
|--------|------|------|
| A: Preview shows ChatInput at bottom (always) | One click to resume | Might confuse users into thinking it's live |
| B: Preview has "Resume" button, clicking it shows ChatInput | Clear intent separation | Extra click to start typing |
| C: Preview with a grayed-out input hint, clicking it activates input | Discoverable, not confusing | Slightly odd interaction |

**Recommendation:** Option B. Session preview shows a sticky action bar at the bottom: `[Resume] [Fork] [Back]`. Clicking "Resume" replaces the action bar with ChatInput and transitions the view to an active session. This makes the user's intent explicit and avoids the "is this live?" confusion.

### OQ-UX-5: Multi-config dir UX for session resume

**Context:** When resuming a session, Claudius needs to know which config dir to use. But a session's JSONL file lives inside a specific config dir's projects/ directory -- so the config dir is already implied.

**Impact:** Whether the config picker appears on resume.

**Recommendation:** On resume, the config dir is implied by which config dir the session file lives in. The picker should NOT appear. Only show the config picker when creating a NEW session for a project that has multiple config dirs. This matches user mental model: "I'm resuming this conversation" shouldn't require re-selecting an identity.

### OQ-UX-6: Sidebar density vs readability

**Context:** With 47 projects and hundreds of sessions, the sidebar could be very long. Dense display = more visible, but harder to scan. Spacious display = easier to read, but more scrolling.

**Recommendation:** Compact by default. Session items should be ~40px tall (two lines: title + metadata). Project items ~32px. Group headers ~28px. This matches VS Code's explorer density. Add a user preference for "comfortable" spacing (1.5x) for accessibility -- but don't make it the default for a developer audience.

---

## 7. Visual Design Notes

### Dark Theme (Current)

The existing GitHub-dark palette is solid. Key tokens already defined in `main.css`:

```
Backgrounds:  #0d1117 (primary), #161b22 (secondary), #21262d (tertiary)
Text:         #c9d1d9 (primary), #8b949e (secondary), #484f58 (muted)
Borders:      #30363d
Accents:      blue #58a6ff, green #7ee787, purple #b388ff,
              orange #ffa657, red #f85149, yellow #d2a34e
```

**No changes needed** to the color system. It's GitHub's proven palette and works well for a developer tool.

### Typography Hierarchy

| Element | Size | Weight | Color | Font |
|---------|------|--------|-------|------|
| App title ("Claudius") | 1rem | 600 | `--text-primary` | Sans |
| Group header | `--font-size-xs` (0.75rem) | 600 | `--text-secondary` | Sans, uppercase |
| Project name | `--font-size-sm` (0.8rem) | 400 | `--text-primary` | Sans |
| Session title | `--font-size-sm` | 400 | `--text-primary` | Sans |
| Session metadata | `--font-size-xs` | 400 | `--text-muted` | Sans |
| Model badge | `--font-size-xs` | 400 | `--accent-purple` | Sans |
| Branch badge | 0.7rem | 400 | `--accent-orange` | Mono |
| Code blocks | `--font-size-code` (0.85rem) | 400 | `--text-primary` | Mono |
| Keyboard hints | `--font-size-xs` | 400 | `--text-muted` | Mono |

### Density Targets

| Element | Height | Padding |
|---------|--------|---------|
| Header bar | 48px | `0 1rem` |
| Sidebar header | 48px (matching) | `0.75rem` |
| Group header row | 28px | `0.5rem 0.75rem` |
| Project row | 32px | `0.35rem 0.75rem` |
| Session row | 40px | `0.5rem 0.75rem` |
| SessionBar | 32px | `0.25rem 1rem` |
| ChatInput | 80-200px (auto-grow) | `0.75rem 1rem` |
| Command palette | 400px max height | `0.5rem` |

### Sidebar Width

Current tokens are well-chosen:

```
--sidebar-width: 280px     (default)
--sidebar-min-width: 200px  (minimum draggable)
--sidebar-max-width: 500px  (maximum draggable)
```

**Recommendation:** 280px is good for the project/session hierarchy. Consider storing the user's last dragged width in `preferences.json`.

### State Indicator Visual Language

Use dots, not icons. Dots are smaller and less visually noisy. Reserve icons for actions (buttons), not states.

```
Running:    8px green circle, pulsing animation (already exists in header)
Error:      8px red circle, static
Idle:       No indicator (absence = idle)
Preview:    Blue left-border on selected session (already implemented)
```

Don't add state dots to sessions that aren't running. The absence of a dot IS the "idle" state. Only annotate active sessions.

### Command Palette Styling

```
Overlay: centered, 600px wide, max-height 400px
Background: --color-bg-secondary
Border: 1px solid --color-border
Border-radius: 8px
Shadow: 0 8px 32px rgba(0,0,0,0.5)
Search input: full-width, no border, large text (1rem)
Result items: 32px height, hover = --color-bg-tertiary
Category headers: --font-size-xs, --text-muted, uppercase
Selected item: blue left border + --color-bg-tertiary
```

### Animation & Transition Policy

- All transitions use existing `--transition-fast` (150ms) or `--transition-normal` (250ms)
- No spring animations, no bounces, no overshoot -- this is a dev tool, not a consumer app
- Sidebar collapse/expand: instant (v-show, not v-if with transition)
- Project expand: instant (no accordion animation)
- Session list load: skeleton shimmer while loading, then instant display
- Command palette: fade-in 150ms on open, instant close
- Drag-and-drop: minimal ghost, blue drop indicator line

**Recommendation:** When in doubt, skip the animation. Developers notice sluggishness more than they appreciate smoothness. The only animation that should exist is the running-session pulse in the header, because it conveys ongoing state.

---

## Appendix: Component Mapping

Current components and their role in this UX:

| Component | Role | Changes Needed |
|-----------|------|---------------|
| `TheSidebar.vue` | Project/session navigation | Add search, hidden toggle, group management |
| `TheHeader.vue` | App title, status, new session | Add Ctrl+N, active project context |
| `ProjectGroup.vue` | Group section in sidebar | Add context menu, drag-drop target |
| `ProjectItem.vue` | Project row in sidebar | Add context menu, running indicator, hover actions |
| `SessionItem.vue` | Session row in sidebar | Add state dot, hover quick actions |
| `SessionPreview.vue` | Read-only session viewer | Add Resume/Fork action bar |
| `ConfigDirPicker.vue` | Config dir selection | Wire to backend, show only for new sessions |
| `ChatInput.vue` | Message input | No changes needed |
| `ChatThread.vue` | Message display | No changes needed |
| `ChatEmptyState.vue` | Empty state | Add keyboard shortcut hints |
| *NEW:* `CommandPalette.vue` | Ctrl+P fuzzy search overlay | New component |
| *NEW:* `ProjectOrganizer.vue` | Bulk project management panel | New component (first-launch) |
| *NEW:* `ContextMenu.vue` | Reusable right-click menu | New component |

---

## References

- ADR-010: Read-only data contract (`docs/adr/010-claude-code-data-integration.md`)
- ADR-011: `.claudius/` directory structure (`docs/adr/011-claudius-user-data-directory.md`)
- ADR-008: CLI headless mode (`docs/adr/008-llm-execution-architecture.md`)
- ADR-009: Web portability (`docs/adr/009-web-portability.md`)
- Phase 1.3 spec: `docs/specs/20260308-project-session-browser/requirements.md`
- Phase 1.4 spec: `docs/specs/20260308-session-lifecycle/requirements.md`
- Product vision: `docs/vision.md`
- Full system roadmap: `docs/roadmaps/claudius-full-system/roadmap.md`
- Claude data schema: `docs/reference/claude-data-schema.md`
