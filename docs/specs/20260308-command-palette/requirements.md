# Command Palette — Requirements

> **Spec:** 20260308-command-palette
> **Phase:** 1.3c (Project & Session UX Roadmap, Spec C)
> **Estimate:** ~20 SP
> **Status:** Draft
> **Date:** 2026-03-08

---

## Overview

Add a VS Code-style command palette (Ctrl+P) to Claudius for fast, keyboard-driven navigation across projects, sessions, and actions. This is a purely frontend feature — no backend changes required. Data sources are the existing `useBrowserStore` (projects, sessions) and `useProviderStore` (running state).

---

## User Stories

### US-1: Open and close the palette

As a keyboard-driven developer, I want to press Ctrl+P (or Ctrl+K) to open a fuzzy-search overlay and Escape to close it, so I can navigate without touching the mouse.

**Acceptance Criteria:**
- Ctrl+P opens the palette from anywhere in the app
- Ctrl+K is an alias for Ctrl+P
- Escape closes the palette
- Clicking the backdrop closes the palette
- Only one palette instance can be open at a time
- Opening the palette clears any previous query
- Focus moves to the search input on open
- Focus returns to the previously focused element on close

### US-2: Search projects

As a multi-project developer, I want to type a project name and see matching projects ranked by relevance, so I can quickly navigate to any project.

**Acceptance Criteria:**
- Typing a query filters projects by display name
- Results are ranked using the 5-tier scoring algorithm (exact > prefix > word-boundary > substring > fuzzy)
- Tracked/active projects get a +30 category weight bonus
- Untracked projects ("Other") get a -20 penalty
- Selecting a project expands it in the sidebar
- Projects show their display name and session count
- Maximum 20 results visible

### US-3: Search sessions

As a developer resuming work, I want to type a session title (last prompt) and see matching sessions ranked by relevance and recency, so I can quickly find and preview any session.

**Acceptance Criteria:**
- Typing a query matches against session `last_prompt` text
- Sessions are ranked using the 5-tier scoring algorithm
- Running sessions get +100 category bonus
- Recent sessions (< 24h) get a recency boost (max +50, linear decay)
- Session results show: last prompt (truncated), parent project name, relative time
- Selecting a session opens its preview

### US-4: Search actions

As a power user, I want the palette to show available actions (New Session, Fork, Organize) when I type matching keywords, so I can trigger commands without memorizing shortcuts.

**Acceptance Criteria:**
- Actions appear in a separate "Actions" category at the bottom of results
- Action keywords: "new"/"session"/"create" -> New Session, "fork"/"branch" -> Fork Session, "organize"/"manage"/"group" -> Organize Projects
- Actions have a fixed score of 100 (below all content match tiers)
- Selecting an action executes it (e.g., New Session triggers the new session flow)
- Actions that show keyboard shortcuts display them as hints (e.g., "Ctrl+N")

### US-5: Empty query shows recent items

As a developer opening the palette for quick access, I want to see my recent sessions when the query is empty, so I can navigate to recent work with minimal typing.

**Acceptance Criteria:**
- When query is empty, show "Recent Sessions" category with last 10 sessions sorted by `modified_at` descending
- Below recent sessions, show "Projects" category with all tracked projects
- Below projects, show "Actions" category

### US-6: Keyboard navigation

As a keyboard-only user, I want to navigate results with arrow keys and select with Enter, so I can use the palette without a mouse.

**Acceptance Criteria:**
- ArrowDown/ArrowUp moves the focused result
- Enter selects the focused result
- Focus wraps at list boundaries
- The focused item is visually highlighted (blue left border + tertiary background)
- The focused item scrolls into view automatically
- Category headers are not focusable (skipped by arrow navigation)

### US-7: Match highlighting

As a user scanning results, I want to see which characters in a result matched my query, so I can confirm I found the right item.

**Acceptance Criteria:**
- Matched characters are highlighted with `--color-accent-blue`
- Highlighting works for all match tiers (exact, prefix, word-boundary, substring, fuzzy)

### US-8: Accessibility

As a screen reader user, I want the palette to have proper ARIA attributes and focus management, so I can use it without visual cues.

**Acceptance Criteria:**
- Palette has `role="combobox"` with `aria-expanded`, `aria-haspopup="listbox"`
- Results list has `role="listbox"`, items have `role="option"` with `aria-selected`
- Search input has `aria-controls` pointing to the results list
- `aria-activedescendant` tracks the focused result
- Live region announces result count changes
- Focus is trapped within the palette while open
- Body scroll is locked while palette is open

---

## Scope

### In Scope

- Command palette overlay component
- Fuzzy search algorithm (5-tier scoring per `docs/reference/search-scoring.md`)
- Category weights and recency boost
- Keyboard navigation (arrow keys, Enter, Escape)
- Match character highlighting
- Integration with `useBrowserStore` for project/session data
- Debounced search (50ms)
- Ctrl+P and Ctrl+K global shortcuts
- ARIA accessibility compliance
- Unit tests for search scoring algorithm
- Component tests for palette behavior

### Out of Scope

- Backend changes (all data from existing stores)
- Sidebar search/filter (separate feature)
- Tab-based category filtering (deferred — small result set doesn't need it)
- Custom action registration / plugin actions
- Search history persistence

---

## Data Sources

| Source | Data | Access |
|--------|------|--------|
| `useBrowserStore.projects` | Project entries with display_name, group, sort_order | Already loaded on app mount |
| `useBrowserStore.sessions` | Session metadata per project (lazy-loaded) | May need to load if project not yet expanded |
| `useProviderStore.runningSessions` | Running session UUIDs | Already tracked |
| `useProviderStore.isExecuting` | Current execution state | Already tracked |
| Static action list | Hardcoded action definitions | Defined in palette component |

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Search Scoring Algorithm | `docs/reference/search-scoring.md` | Authoritative spec for ranking |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA, focus, keyboard requirements |
| Overlay Pattern | `docs/patterns/vue-overlay.vue` | Component starter template |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Navigation composable template |
| UX Requirements | `docs/ux/project-session-ux.md` | Visual spec, palette section |
| Coding Standards | `docs/standards.md` | Vue conventions, BEM, composables |
