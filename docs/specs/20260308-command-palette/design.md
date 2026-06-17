# Command Palette — Design

> **Spec:** 20260308-command-palette
> **Phase:** 1.3c
> **Status:** Draft
> **Date:** 2026-03-08

---

## Component Architecture

```
App.vue
  |-- CommandPalette.vue          (overlay, teleported to body)
        |-- (inline) search input
        |-- (inline) category headers
        |-- (inline) result items with highlight

Composables:
  useCommandPalette.ts            (open/close state, global Ctrl+P handler)
  usePaletteSearch.ts             (search algorithm, scoring, result assembly)
```

### Component Inventory

| File | Type | Purpose |
|------|------|---------|
| `src/components/CommandPalette.vue` | Component | Overlay with search input, categorized results, keyboard nav |
| `src/composables/useCommandPalette.ts` | Composable | Global open/close state, Ctrl+P/Ctrl+K handler, focus management |
| `src/composables/usePaletteSearch.ts` | Composable | Search scoring algorithm, result assembly, debouncing |
| `src/utils/fuzzySearch.ts` | Utility | Pure scoring functions (5-tier), match index extraction |
| `src/types/palette.ts` | Types | PaletteItem, PaletteCategory, PaletteAction interfaces |
| `src/utils/fuzzySearch.spec.ts` | Test | Unit tests for scoring algorithm |
| `src/composables/usePaletteSearch.spec.ts` | Test | Tests for result assembly, category weights, recency |
| `src/components/CommandPalette.spec.ts` | Test | Component tests for keyboard nav, open/close, selection |

---

## Type Definitions

```typescript
// src/types/palette.ts

/** Categories displayed in the command palette. */
export type PaletteCategory = 'recent' | 'projects' | 'sessions' | 'actions'

/** A single item in the palette results. */
export interface PaletteItem {
  /** Unique identifier for this result. */
  id: string
  /** Display label (project name, session title, action name). */
  label: string
  /** Secondary text (project name for sessions, shortcut for actions). */
  hint: string
  /** Which category this belongs to. */
  category: PaletteCategory
  /** Final computed score for ranking. */
  score: number
  /** Indices of matched characters in label (for highlighting). */
  matchIndices: number[]
  /** Action to execute when selected. */
  action: PaletteAction
}

/** Discriminated union of palette actions. */
export type PaletteAction =
  | { type: 'select-project'; projectId: string }
  | { type: 'select-session'; session: SessionMeta }
  | { type: 'new-session' }
  | { type: 'fork-session' }
  | { type: 'organize-projects' }
```

---

## Search Algorithm

The search algorithm implements the 5-tier scoring spec from `docs/reference/search-scoring.md`. It lives in `src/utils/fuzzySearch.ts` as pure functions with no Vue/store dependencies.

### Core Functions

```typescript
// src/utils/fuzzySearch.ts

/** Result of scoring a query against a target string. */
interface FuzzyMatch {
  /** Match tier (1-5) or 0 for no match. */
  tier: 0 | 1 | 2 | 3 | 4 | 5
  /** Base score from tier. */
  baseScore: number
  /** Indices of matched characters in the target. */
  matchIndices: number[]
}

/** Score a query against a target string. Returns null if no match. */
function fuzzyScore(query: string, target: string): FuzzyMatch | null

/** Calculate recency boost for a session (0-50, linear decay over 24h). */
function recencyBoost(modifiedAt: string): number

/** Calculate category weight for an item. */
function categoryWeight(item: { isRunning?: boolean; isRecent?: boolean; isTracked?: boolean; isUntracked?: boolean }): number
```

### Scoring Implementation Detail

1. **Exact match (1000):** `target.toLowerCase() === query.toLowerCase()`
2. **Prefix match (800):** `target.toLowerCase().startsWith(query.toLowerCase())`
3. **Word boundary match (600):** Each query char matches the start of a word in target. Words split on spaces, hyphens, underscores, camelCase boundaries.
4. **Substring match (400):** `target.toLowerCase().includes(query.toLowerCase())`
5. **Fuzzy match (200):** All query chars appear in target in order, with gaps allowed. Uses greedy left-to-right matching for index extraction.

### Result Assembly (usePaletteSearch)

The `usePaletteSearch` composable orchestrates:

1. Collect all searchable items from stores (projects from `useBrowserStore`, sessions from loaded projects, static actions)
2. For each item, compute `fuzzyScore(query, item.label)`
3. Add category weight + recency boost
4. Sort by final score descending, break ties by `modified_at` descending
5. Cap at 20 results
6. Group into categories for display

**Empty query behavior:** Skip fuzzy scoring. Return recent sessions (sorted by `modified_at`, limit 10), then all tracked projects (sorted by name), then all actions. Each gets a synthetic score for ordering.

**Debounce:** 50ms debounce on query input before re-scoring. Uses a `watchDebounced` pattern (manual setTimeout, not VueUse dependency).

---

## Keyboard Handling

### Global Shortcut (useCommandPalette)

The `useCommandPalette` composable registers a global `keydown` listener:

- `Ctrl+P` / `Ctrl+K`: Open palette (prevent default to avoid browser print dialog)
- Tracks `isOpen` ref
- Stores `document.activeElement` before open for focus restoration

### Palette-Internal Navigation (CommandPalette.vue)

Handled inline in the component (not via useKeyboardNav, since the palette has flat indexed results, not tree navigation):

- `ArrowDown`: Move focus to next item, skip category headers
- `ArrowUp`: Move focus to previous item, skip category headers
- `Enter`: Execute action for focused item, close palette
- `Escape`: Close palette
- Focus wraps: bottom -> top, top -> bottom

### Focus Management

- On open: `searchRef.focus()` via `nextTick`
- On close: Restore focus to `previousActiveElement`
- Tab trap: Only the search input and result items are tabbable
- Body scroll lock: `document.body.style.overflow = 'hidden'` on open, restore on close

---

## Component Design (CommandPalette.vue)

### Template Structure

```
Teleport(to="body")
  Transition(name="overlay")
    div.command-palette__backdrop     @click.self="close" @keydown="handleKeydown"
      div.command-palette__panel      role="combobox" aria-expanded="true"
        div.command-palette__search
          input                       v-model="query" ref="searchRef"
        div.command-palette__results  role="listbox" ref="listRef"
          template v-for category
            div.command-palette__category-header   (not focusable)
            div.command-palette__item              role="option" v-for item
              span.command-palette__icon
              span.command-palette__label          (with <mark> highlights)
              span.command-palette__hint
        div.command-palette__empty    v-if no results && query
          "No projects or sessions match your search."
        div.command-palette__status   role="status" aria-live="polite"
          (screen reader: result count announcement)
```

### Styling (from UX spec)

- Overlay: centered, 600px wide, max-height 400px
- Background: `--color-bg-secondary`
- Border: `1px solid --color-border`, 8px radius
- Shadow: `0 8px 32px rgba(0,0,0,0.5)`
- Search input: full-width, no border, 1rem text
- Result items: 32px height, hover/focus = `--color-bg-tertiary`
- Category headers: `--font-size-xs`, `--text-secondary`, uppercase, 600 weight
- Focused item: blue left border + `--color-bg-tertiary`
- Fade-in 150ms on open, instant close
- Backdrop: `rgba(0,0,0,0.5)`

### Result Icons

- Projects: folder-like indicator (unicode or CSS shape)
- Sessions: chat-like indicator
- Actions: lightning/command indicator
- Implemented as CSS pseudo-elements or inline unicode to avoid icon library dependency

---

## Integration with App.vue

The `CommandPalette` component mounts inside `App.vue` (teleported to body). The `useCommandPalette` composable is initialized in `App.vue` to register the global shortcut.

```vue
<!-- In App.vue -->
<script setup>
import CommandPalette from '@/components/CommandPalette.vue'
import { useCommandPalette } from '@/composables/useCommandPalette'

const { isOpen, close } = useCommandPalette()

function handlePaletteSelect(action: PaletteAction) {
  // Route the action to the appropriate handler
  switch (action.type) {
    case 'select-project': browserStore.toggleProject(action.projectId); break
    case 'select-session': browserStore.selectSession(action.session); break
    case 'new-session': handleNewSession(); break
    // etc.
  }
}
</script>

<template>
  ...
  <CommandPalette :open="isOpen" @close="close" @select="handlePaletteSelect" />
</template>
```

---

## Action Definitions

Static action list defined in `usePaletteSearch`:

| Action | Keywords | Shortcut Hint | Handler |
|--------|----------|---------------|---------|
| New Session | `new`, `session`, `create` | `Ctrl+N` | Emit `new-session` action |
| Fork Session | `fork`, `branch` | -- | Emit `fork-session` action |
| Organize Projects | `organize`, `manage`, `group` | -- | Emit `organize-projects` action |

Actions score at a fixed 100 when any keyword matches. They appear in the "Actions" category at the bottom.

---

## Performance Considerations

- **Session data availability:** Sessions are lazy-loaded per project. The palette searches only loaded sessions. If a project hasn't been expanded, its sessions aren't searchable. This is acceptable — the user can search by project name instead.
- **Scoring cost:** With ~50 projects and ~500 sessions, scoring all items on each keystroke is O(n) with small n. No need for indexing or web workers.
- **Debounce:** 50ms prevents unnecessary re-scoring during fast typing.
- **Result cap:** Maximum 20 results limits DOM rendering cost.

---

## Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Single palette (navigation + actions) | Combined | Action list is small (3 items). No need for separate Ctrl+Shift+P. |
| Search only loaded sessions | Yes | Lazy loading is intentional. Searching all sessions requires scanning all JSONL files upfront. |
| No VueUse dependency for debounce | Manual setTimeout | Avoid adding dependency for a single utility. |
| Unicode icons, not icon library | Unicode chars | Minimal bundle impact. Can upgrade to icon library in Phase 2. |
| Flat result navigation (not useKeyboardNav) | Inline handler | useKeyboardNav is for tree views. Palette has a flat, indexed list with category headers to skip. |
| Focus restoration on close | Store activeElement | Standard a11y pattern per accessibility standards doc. |
