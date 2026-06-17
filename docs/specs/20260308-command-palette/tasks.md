# Command Palette — Tasks

> **Spec:** 20260308-command-palette
> **Phase:** 1.3c
> **Status:** In Progress
> **Date:** 2026-03-08
>
> **Progress:** 10/10 tasks complete (20 SP / 20 SP)

---

## Tasks

### T-01: Define palette types (1 SP)
`[x]` Create `src/types/palette.ts` with `PaletteItem`, `PaletteCategory`, `PaletteAction` types. Export from `src/types/index.ts` barrel.

**Files:**
- Create `src/types/palette.ts`
- Edit `src/types/index.ts`

---

### T-02: Implement fuzzy search scoring utility (3 SP)
`[x]` Create `src/utils/fuzzySearch.ts` with pure scoring functions implementing the 5-tier algorithm from `docs/reference/search-scoring.md`. Functions: `fuzzyScore()` (returns tier, baseScore, matchIndices), `recencyBoost()` (linear decay over 24h), `categoryWeight()`.

**Files:**
- Create `src/utils/fuzzySearch.ts`

---

### T-03: Write fuzzy search tests (2 SP)
`[x]` Create `src/utils/fuzzySearch.spec.ts` with comprehensive tests for all 5 match tiers, edge cases (empty query, empty target, case insensitivity), recency boost calculation, and category weights.

**Files:**
- Create `src/utils/fuzzySearch.spec.ts`

---

### T-04: Implement usePaletteSearch composable (3 SP)
`[x]` Create `src/composables/usePaletteSearch.ts`. Assembles searchable items from `useBrowserStore` (projects, loaded sessions) and static actions. Scores items against query, applies category weights and recency boost, sorts and caps at 20 results. Groups results by category. Handles empty query (recent sessions, projects, actions). Includes 50ms manual debounce.

**Files:**
- Create `src/composables/usePaletteSearch.ts`
- Edit `src/composables/index.ts` (add export)

---

### T-05: Write usePaletteSearch tests (2 SP)
`[x]` Create `src/composables/usePaletteSearch.spec.ts`. Tests: result assembly from mock store data, category ordering, score ranking, recency boost application, empty query behavior, debounce behavior, result cap at 20.

**Files:**
- Create `src/composables/usePaletteSearch.spec.ts`

---

### T-06: Implement useCommandPalette composable (2 SP)
`[x]` Create `src/composables/useCommandPalette.ts`. Manages `isOpen` state, registers global Ctrl+P/Ctrl+K keydown listener (prevents browser print dialog), stores `previousActiveElement` for focus restoration on close. Provides `open()`, `close()`, `toggle()` methods.

**Files:**
- Create `src/composables/useCommandPalette.ts`
- Edit `src/composables/index.ts` (add export)

---

### T-07: Build CommandPalette component (3 SP)
`[x]` Create `src/components/CommandPalette.vue` based on the overlay pattern from `docs/patterns/vue-overlay.vue`. Implements: teleported overlay with backdrop, search input with auto-focus, categorized results list with keyboard navigation (ArrowUp/Down skip category headers, Enter selects, Escape closes), match highlighting via `<mark>` tags, focus trap, scroll lock, ARIA attributes (combobox, listbox, option, activedescendant, live region for result count).

**Files:**
- Create `src/components/CommandPalette.vue`

---

### T-08: Integrate palette into App.vue (1 SP)
`[x]` Wire `CommandPalette` and `useCommandPalette` into `App.vue`. Move Ctrl+B handler to coexist with Ctrl+P. Route palette actions: select-project -> `browserStore.toggleProject`, select-session -> `browserStore.selectSession`, new-session -> `handleNewSession`, fork-session -> `providerStore.forkSession`, organize-projects -> (no-op placeholder for now).

**Files:**
- Edit `src/App.vue`

---

### T-09: Write CommandPalette component tests (2 SP)
`[x]` Create `src/components/CommandPalette.spec.ts`. Tests: renders when open, closes on Escape, closes on backdrop click, keyboard navigation (ArrowDown/Up, Enter selection), search input auto-focus, empty state message, result rendering with categories, match highlighting, ARIA attributes present.

**Files:**
- Create `src/components/CommandPalette.spec.ts`

---

### T-10: Update ChatEmptyState with keyboard hints (1 SP)
`[x]` Update `src/components/ChatEmptyState.vue` to show keyboard shortcut hints: Ctrl+P (command palette), Ctrl+N (new session), Ctrl+B (toggle sidebar). Styled as subtle, muted keyboard hints per UX spec.

**Files:**
- Edit `src/components/ChatEmptyState.vue`

---

## Dependency Order

```
T-01 (types)
  |
  v
T-02 (fuzzy search) --> T-03 (fuzzy tests)
  |
  v
T-04 (search composable) --> T-05 (search tests)
  |
T-06 (palette composable) -- parallel with T-04
  |
  v
T-07 (component) --> T-09 (component tests)
  |
  v
T-08 (App.vue integration)
  |
T-10 (empty state) -- parallel with T-08
```
