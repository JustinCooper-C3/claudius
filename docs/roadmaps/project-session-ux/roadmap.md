# Project & Session UX Roadmap

> **Goal:** Deliver a production-quality project management and session navigation experience -- groups, ordering, archive, multi-select, command palette, and UX polish -- building on the completed Phase 1.3 (Project & Session Browser) and Phase 1.4 (Session Lifecycle) foundations.

> **Prerequisite:** Phases 1.3 and 1.4 must be complete. Both are done. The sidebar, JSONL parser, project scanner, session preview, registry, resume, fork, config dir management, and process lifecycle are all implemented.

---

## Current State

Specs A, B, and C are complete. The project sidebar has full group management, session archive/multi-select/sort, and a Ctrl+P command palette. Feature refinement is next before the final UX polish pass.

What exists today (built across 1.3, 1.3a, 1.3b, 1.3c):

- **Sidebar:** Collapsible project list with grouping, drag-drop reorder, pin/hide, inline rename
  > **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.
- **Session management:** Archive/unarchive (metadata overlay), multi-select (Shift/Ctrl+Click), floating action bar, drag-to-archive, sort dropdown (Recent/Oldest/Messages/Branch)
- **Command palette:** Ctrl+P overlay with fuzzy search (5-tier scoring), keyboard nav, categorized results
- **Project registry:** `~/.claudius/projects.json` with group assignments, display names, ordering, hidden/pinned state
  > **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.
- **Archive store:** `~/.claudius/archived_sessions.json` with per-session metadata overlay
- **Onboarding:** Modal for bulk project organization on first launch (10+ ungrouped trigger)
- **Base components:** ContextMenu, InlineEdit, Modal — reusable across features
- **Session lifecycle:** Resume by UUID, fork, config dir picker, process-starts-on-first-message
- **Process management:** Execution registry, running session tracking, two-stage shutdown (Unix), AbortOnDrop guard

What's next:

- Feature refinement (Spec E) — vibing + ad-hoc specs for gaps discovered during A/B/C
- UX polish (Spec D) — empty states, badges, keyboard nav, density tuning

Two playgrounds were built to explore these features: `playground/project-browser.html` (project groups, multi-select, archive, command palette, onboarding modal, drag-drop, sort) and `playground/session-lifecycle.html` (preview/resume/fork flows, config picker, state indicators, running session connection). The UX requirements document at `docs/ux/project-session-ux.md` captures the full interaction design.

---

## Features

### A. Project Management (~27 SP)

Everything the user needs to organize their project sidebar from a dumped list of 47 auto-discovered projects into a curated, grouped workspace.

- **Project grouping with drag-and-drop:** Drag projects between groups and reorder within groups. Drop targets highlight on hover, blue indicator line shows insertion point.
- **"Move to Group" submenu:** Right-click context menu on projects includes a submenu listing existing groups plus "New Group..." option.
- **Inline rename:** Double-click a project name or group header to rename in-place. Enter to confirm, Escape to cancel. No modal, no form.
- **First-launch onboarding modal:** When Claudius discovers 10+ ungrouped projects, offer a bulk organize panel. List view with checkboxes, editable display names, group dropdown per project, and hidden toggle. "Import Selected" commits assignments.
- **Opt-in project filtering:** Not all 47+ projects should show by default. Hidden projects toggle at sidebar bottom. New projects appear in "Other" group. Subtle "N new" badge on "Other" when background migration finds new projects.
- **Pin to top of group:** Quick access for frequently used projects within a group.
  > **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.
- **Persistence:** All group assignments, ordering, display names, hidden state, and pin state persisted in `~/.claudius/projects.json`. _(pin state: deprecated)_
- **Backend:** Tauri commands for CRUD on groups (create, rename, delete, reorder), project assignment (move, hide, pin _(deprecated)_, rename), and bulk import.
- **Frontend:** Sidebar drag-drop handling, context menu with submenu, onboarding modal component, inline edit input.

### B. Session Management (~23 SP)

Session organization and bulk operations within projects. Depends on Spec A (needs group/project infrastructure).

- **Session archive/unarchive:** Mark sessions as archived with a metadata flag in `~/.claudius/` (NOT modifying Claude Code's JSONL files per ADR-010 read-only contract). Archived sessions move to a collapsible "Archive" section per project, visually grayed out.
- **Multi-select:** Shift+Click for range select, Ctrl+Click for toggle select. Selected items highlighted with a distinct background. Selection state managed per-project.
- **Floating action bar:** When sessions are selected, a sticky bar appears at the bottom of the sidebar with: count indicator, Archive, Unarchive, and Clear Selection buttons.
- **Drag-to-archive drop zone:** During drag, an orange-dashed "Drop to archive" zone appears at the sidebar bottom. Drop triggers archive for the dragged (or multi-selected) sessions.
- **Session sort dropdown:** Per-project sort control with options: Recent (default), Oldest, Most messages, Branch (alphabetical). Sort preference persisted per project.
- **Archive section:** Collapsible per-project section with session count badge. Collapsed by default. Archived sessions are grayed with reduced opacity.
- **Backend:** Archive metadata layer in `~/.claudius/` (session UUID -> archived boolean + timestamp). Sort query options on session listing commands.
- **Frontend:** Multi-select composable, drag-drop session handling, sort dropdown component, archive section rendering.

### C. Command Palette (~20 SP)

VS Code-style Ctrl+P overlay for fast navigation. Independent of A and B -- can run in parallel.

- **Overlay:** Centered, 600px wide, max-height 400px. Background blur optional. Fade-in 150ms on open, instant close on Esc.
- **Fuzzy search:** Matches across project display names, session last-prompt titles, group names, branch names, and action keywords. Case-insensitive.
- **Recent items first:** When query is empty, show recent sessions (last 5-10 accessed). Current project's results ranked higher when a query is active.
- **Keyboard navigation:** Arrow keys move focus, Enter selects, Escape closes. Focus wraps at list boundaries.
- **Result categories:** RECENT SESSIONS, PROJECTS, ACTIONS (New Session, Fork Current, Organize Projects). Category headers are muted uppercase text.
- **Project vs session icons:** Visual distinction in results -- folder icon for projects, chat icon for sessions.
- **Backend:** Fuzzy search API across project registry + session metadata. Scoring algorithm: exact match > prefix match > substring > fuzzy. Recency boost for recent sessions.
- **Frontend:** Overlay component with search input, categorized result list, keyboard event handling, debounced search (50ms).

### D. UX Polish (~13 SP)

Final pass on empty states, visual indicators, keyboard navigation, and density. Depends on A, B, and C being complete.

- **Empty states:** Every context gets a purposeful empty state:
  - No projects: "No projects discovered yet. Use Claude Code in a project directory, then restart Claudius."
  - No sessions: "No sessions found" (italic, muted)
  - Empty group (all hidden): Group header hidden entirely
  - No search matches: "No projects or sessions match your search."
  - Active chat (no messages): Keyboard shortcut hints (Ctrl+P, Ctrl+N, Ctrl+B)
- **Running session badges:** Green count badge on project items showing number of active sessions. Pulsing green dot on running session items in sidebar.
- **Keyboard navigation in sidebar:** Arrow keys to move focus between items, Enter to expand/select, Escape to collapse/deselect. Focus ring visible on keyboard navigation, hidden on mouse.
- **Density tuning:** 40px session rows, 32px project rows, 28px group headers per UX doc specifications. Compact by default, respecting developer tool expectations.
- **Animation policy:** "When in doubt, skip it." Only animation: running-session pulse. All transitions use `--transition-fast` (150ms). No bounces, no springs, no overshoot.
- **Focus management and accessibility:** Tab order follows sidebar hierarchy. ARIA labels on interactive elements. Screen reader announcements for state changes.

---

## Dependency Graph

```
A (Project Mgmt, ~27 SP) ──┬──> B (Session Mgmt, ~23 SP) ──┐
          COMPLETE          |          COMPLETE               |
                            |                                 ├──> E (Feature Refinement)
                            |                                 |
C (Command Palette, ~20 SP) ─────────────────────────────────┘
          COMPLETE
                            E-0: Schema Migration v0→v1 (7 SP) ✅ COMPLETE
                              ↓
                            E-2: Project Organization (~20-25 SP)
                              ↓
                            E-1: Templates & Config Management (~42 SP)
                              ↓
                            F: UI Polish (~28-33 SP)
```

**Key constraints:**
- A, B, and C are complete
- E-0 (Schema Migration) is complete — E-2 and E-1 are unblocked
- E-2 before E-1 — E-2 stabilizes sidebar + data model that E-1 builds on
- F (UI Polish) depends on E-1 + E-2 — supersedes original Spec D with expanded scope from UX review
- F covers accessibility debt, perf fixes, visual polish, architecture cleanup

---

## Phasing Summary

| Spec | SP | Dependencies | Status | Theme |
|------|----|-------------|--------|-------|
| A -- Project Management | 27 | None (1.3/1.4 complete) | **COMPLETE** | "Organize the chaos" |
| B -- Session Management | 23 | A | **COMPLETE** | "Manage the history" |
| C -- Command Palette | 20 | None (parallel with A) | **COMPLETE** | "Navigate without clicking" |
| E -- Feature Refinement | ~40-58 | A + B + C | **NEXT** | "Fill the gaps" |
| E-0: Schema Migration | 7 | — | **COMPLETE** | v0→v1 projects.json, type expansion, forward-compat |
| E-2: Project Organization | 22 | E-0 | **COMPLETE** | Search, flat groups V1, inline organize, naming |
| E-1: Templates & Config Management | 42 | E-0, E-2 | Spec Complete | Template CRUD, canned presets, config instantiation, multi-config UX |
| ~~D~~ F -- UI Polish | ~28-33 | E | Pending | "Make it feel right" |
| **Total** | **~160-180** | | | |

---

## References

| Document | Location | Relevance |
|----------|----------|-----------|
| UX Requirements | `docs/ux/project-session-ux.md` | Full interaction design, user journeys, visual specs |
| ADR-010 | `docs/adr/010-claude-code-data-integration.md` | Read-only contract -- archive uses metadata flag, not file moves |
| ADR-011 | `docs/adr/011-claudius-user-data-directory.md` | `~/.claudius/` directory structure, projects.json |
| ADR-009 | `docs/adr/009-web-portability.md` | Traits in core, no Tauri in claudius-core |
| Full System Roadmap | `docs/roadmaps/claudius-full-system/roadmap.md` | Parent roadmap, Phase 1 context |
| Project Browser Playground | `playground/project-browser.html` | Interactive demo: groups, multi-select, archive, command palette, onboarding, drag-drop, sort |
| Session Lifecycle Playground | `playground/session-lifecycle.html` | Interactive demo: preview/resume/fork flows, config picker, state indicators |
| Phase 1.3 Spec | `specs/20260308-project-session-browser/` | Completed -- sidebar, JSONL parser, project scanner, registry |
| Phase 1.4 Spec | `specs/20260308-session-lifecycle/` | Completed -- resume, fork, config dir, process lifecycle |

---

## Open Questions

### OQ-1: Command palette scope -- navigation only or navigation + actions?

**Context:** Should Ctrl+P also support actions like "New Session", "Fork Current", "Archive Selected"? Or should it be navigation-only with a separate Ctrl+Shift+P for actions (VS Code pattern)?

**Impact:** Spec C scope and complexity.

**Recommendation:** Include actions in the same palette. The action list is small (5-8 items) and mixing them with search results (categorized under "ACTIONS") is the simpler UX. No need for a separate action palette at this scale. Revisit if action count exceeds ~15.

### OQ-2: Session archive -- metadata flag or file move?

**Context:** When archiving a session, Claudius cannot modify Claude Code's JSONL files (ADR-010 read-only contract). Two options: (A) store a metadata flag in `~/.claudius/` mapping session UUIDs to archived state, or (B) move the JSONL file to an archive directory.

**Impact:** Spec B design, data model.

**Recommendation:** Option A -- metadata flag. Moving files breaks the read-only contract and could confuse Claude Code if it tries to resume a moved session. A simple `archived_sessions.json` in `~/.claudius/` with UUID -> {archived: true, timestamp} is clean and reversible.

### OQ-3: Onboarding modal trigger -- first launch only or also on new project discovery?

**Context:** The onboarding modal helps organize 47+ projects on first launch. But new projects appear over time via background migration. Should the modal re-trigger?

**Impact:** Spec A UX flow.

**Recommendation:** First launch only for the full modal. For subsequent discoveries, use a subtle "N new projects" badge on the "Other" group header. Clicking it expands "Other" and highlights the new items. Re-triggering the full modal would be annoying for power users who organize incrementally.

### OQ-4: Branch/worktree awareness in project items

**Context:** Should the sidebar show the current git branch for each project? This requires a filesystem stat per project, not just JSONL data. Useful for multi-branch workflows but adds I/O cost.

**Impact:** Spec A or D scope.

**Recommendation:** Defer to Spec D as optional polish. Show branch on session items (already available from JSONL metadata). Don't add per-project branch detection yet -- it requires periodic filesystem polling and the ROI is unclear until tabbed sessions exist (Phase 2).
