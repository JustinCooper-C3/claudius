# Phase 1.3f: UI Polish — Requirements (STUB)

> **Status:** INCOMPLETE STUB — needs full requirements pass, design, and task breakdown.
>
> **Context:** Consolidates the original 1.3d UX polish scope (roadmap Spec D, ~13 SP) with findings from the UX accessibility/architecture review conducted 2026-03-09. Items already covered by **1.3e-1 Agent Profiles** and **1.3e-2 Project Organization** are excluded.
>
> **Depends on:** 1.3e-1 and 1.3e-2 complete (polish pass requires stable features).

---

## Scope

Items organized by category with priority and rough SP estimates. Total estimated: ~28-33 SP (up from original ~13 SP due to accessibility debt).

---

### Accessibility (P0/P1) — ~12-14 SP

These items bring the sidebar tree and session list into compliance with `docs/standards/accessibility.md`. The standards already define the correct ARIA roles — the code just doesn't implement them yet.

| # | Item | Priority | SP | Notes |
|---|------|----------|-----|-------|
| A1 | Tree ARIA roles missing (`role="tree"`, `role="treeitem"`, `aria-expanded`) | P0 | 2 | Sidebar container + project/group items. Standards doc already specifies this. |
| A2 | `role="listbox"` misuse on sessions — should be `role="group"` inside tree | P0 | 1 | Sessions are tree children, not standalone listbox options. |
| A3 | Tree keyboard navigation (Arrow Up/Down/Left/Right, Home/End) | P1 | 5 | Use `vue-keyboard-nav.ts` composable from `docs/patterns/`. Left=collapse, Right=expand, Up/Down=sibling traversal. |
| A4 | `aria-live` regions for dynamic updates (new projects, session loading) | P1 | 2 | Screen reader announcements for state changes per accessibility standards. |
| A5 | `:focus-visible` styles on project items | P1 | 1 | Standards define the exact style: `outline: 2px solid var(--color-accent-blue); outline-offset: 2px`. Just needs application to sidebar items. |
| A6 | Keyboard fallback for drag-and-drop | P1 | 3 | Move-to-group via keyboard (context menu or dedicated shortcut). Drag-drop pattern `vue-drag-drop.ts` needs keyboard companion. |

### Visual Polish (P1) — ~5-6 SP

From the original Spec D scope plus UX review findings.

| # | Item | Priority | SP | Notes |
|---|------|----------|-----|-------|
| V1 | Replace HTML entity chevrons/pins with SVG icons | P1 | 2 | `›`, `▸`, `📌` etc. render inconsistently cross-platform. Use inline SVG or icon component. |
| V2 | Empty states for all contexts | P1 | 2 | No projects, no sessions, empty group, no search matches, empty chat. Copy defined in roadmap Spec D. |
| V3 | Running session badges (green dot, count badge) | P1 | 1 | Pulsing green dot on running sessions, count badge on project items. |
| V4 | Density tuning (40px sessions, 32px projects, 28px groups) | P1 | 1 | Per UX doc specifications. May already be close — needs audit. |

### Performance (P1/P2) — ~4-6 SP

| # | Item | Priority | SP | Notes |
|---|------|----------|-----|-------|
| P1 | Session map construction — move inline template logic to computed properties | P1 | 1 | Template is computing session maps on every render. |
| P2 | Loading skeleton for sessions (prevent layout shift) | P1 | 2 | Skeleton placeholders while session list loads. |
| P3 | `window.onfocus` trigger for background migration refresh | P1 | 1 | When user returns to Claudius, re-scan for new projects/sessions. |
| P4 | Virtual scrolling for 100+ projects | P2 | 3 | Future-proof. Not needed until project count gets extreme. Low priority. |

### Architecture Cleanup (P1) — ~3-5 SP

| # | Item | Priority | SP | Notes |
|---|------|----------|-----|-------|
| R1 | ProjectGroup prop drilling — 17 props + 12 emits | P1 | 3 | Refactor with `provide`/`inject`. Component is doing too much pass-through. |
| R2 | Animation policy audit | P1 | 1 | Only animation: running-session pulse. All transitions `--transition-fast` (150ms). Audit for violations. |

---

## Explicitly Deferred

| Item | Reason |
|------|--------|
| Undo toasts for destructive actions | User explicitly deferred — revisit in Phase 2 or later. |

## Explicitly Low Priority (P2 / Future)

| Item | Reason |
|------|--------|
| Virtual scrolling (P4 above) | Only needed at scale (100+ projects). Not blocking anything. |

---

## Priority Sequencing (Suggested)

1. **P0 first:** A1, A2 — correct ARIA semantics (breaks screen readers today)
2. **P1 accessibility:** A3, A4, A5, A6 — keyboard nav and live regions
3. **P1 architecture:** R1 — unblock cleaner component work
4. **P1 visual + perf:** V1-V4, P1-P3, R2 — everything else
5. **P2:** P4 (virtual scrolling) — when needed

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA roles, focus management, keyboard nav, contrast |
| UX Requirements | `docs/ux/project-session-ux.md` | Interaction design, density specs, empty state copy |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Arrow key composable for tree navigation |
| Drag-Drop Pattern | `docs/patterns/vue-drag-drop.ts` | Needs keyboard companion for A6 |
| Project-Session UX Roadmap | `docs/roadmaps/project-session-ux/roadmap.md` | Spec D original scope (empty states, badges, keyboard nav, density) |
| Full System Roadmap | `docs/roadmaps/claudius-full-system/roadmap.md` | Phase 1.3d context |
