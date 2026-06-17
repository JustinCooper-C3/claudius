# Tasks: New Session Modal

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Core Implementation

### T-001: Create `useNewSession` composable — state model and navigation logic
- **Status:** [ ]
- **Files:** `src/composables/useNewSession.ts`
- **Requirements:** R-007.1, R-007.2, R-007.3, R-001.3, R-001.4, R-001.6, R-005.2, R-005.3
- **Effort:** L
- **Details:**
  Create the `useNewSession` composable as a module-level singleton (same pattern as `useWorkspace`). Implement:
  - **State:** `isModalOpen`, `currentStep` (`'context' | 'codebase' | 'lens'`), `selectedContextId`, `selectedCodebaseId`, `selectedConfigDirPath` — all as module-level refs.
  - **Computed option lists:** `contextOptions` derived from `browserStore.sortedGroups` plus synthetic `__ungrouped__` entry (when ungrouped projects exist). `codebaseOptions` from `browserStore.sortedProjects` filtered by `selectedContextId`. `lensOptions` from the selected project's `config_dirs`.
  - **Navigation methods:** `openModal(options?)` with optional `contextId`/`codebaseId` pre-selection (R-001.3), `selectContext()`, `selectCodebase()` with auto-skip when single lens (R-001.4), `selectLens()`, `goBack()` (R-001.6), `closeModal()`.
  - **Session creation:** `confirmSelection()` generates client UUID via `crypto.randomUUID()`, builds `SessionMeta` stub, calls `workspace.openTab()`, closes modal. `createSession(contextId, codebaseId, configDirPath)` is the direct path for instant launch (R-005.2).
  - Use `createLogger('composables:useNewSession')` for logging. Reference `docs/standards.md` for composable conventions, `src/composables/useWorkspace.ts` for singleton pattern, and `src/composables/useCommandPalette.ts` as a closer pattern analogy for global overlay state management (open/close via module-level refs consumed by multiple components).
- **Done when:** Composable exports all methods/state from design Section 1. `openModal()` with pre-selection jumps to correct step. Single-lens auto-skip works. `confirmSelection()` calls `workspace.openTab()` with a valid `SessionMeta` stub. `createSession()` bypasses modal state entirely. All code compiles (`bun run type-check`).
- **Depends on:** None

### T-002: Create `NewSessionModal` component — picker UI and keyboard navigation
- **Status:** [ ]
- **Files:** `src/components/sidebar/NewSessionModal.vue`
- **Requirements:** R-001.2, R-001.5, R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-002.6, R-003.1, R-003.2, R-003.3, R-003.4, R-003.5
- **Effort:** L
- **Details:**
  Build the modal component using `BaseModal` (reference `src/components/base/BaseModal.vue` and `docs/patterns/vue-modal.vue`). Implement:
  - **Three picker steps** rendered via `v-if` on `currentStep`: Context, Codebase, Lens. Each step is a `role="listbox"` container with `role="option"` rows (R-001.2). Reference `docs/standards/accessibility.md` for ARIA requirements.
  - **Dynamic title** computed from `currentStep` (R-001.5): "New Session — Select context", "...codebase", "...lens".
  - **Context row rendering:** Badge visual (pixelarticon via `usePixelarticons.getSvg()`, custom initials, or auto-derived 2-letter initials), group name, codebase count (R-003.1). "Ungrouped" entry with `..` badge (R-003.4).
  - **Codebase row rendering:** `display_name`, session count (muted), truncated `path` (muted), status dot for running/error sessions (R-003.2, R-003.5). Use `getSessionStatus()` from `useContentPanel`.
  - **Lens row rendering:** Config dir `project_slug` label, `account_uuid` when available (muted), `is_default` indicator (R-003.3).
  - **Keyboard navigation:** Implement `useKeyboardNav`-style handling (reference `docs/patterns/vue-keyboard-nav.ts`). ArrowUp/Down moves highlight (R-002.1), Enter confirms (R-002.2), Home/End jumps to first/last (R-002.3), Backspace calls `goBack()` (R-001.6). First option highlighted by default on step render. No Tab required between options (R-002.4). Empty codebases are selectable (R-002.5). **Important:** The keyboard listener (ArrowUp/Down/Enter/Backspace) MUST attach via `@keydown` on the `role="listbox"` container element inside BaseModal's slot — NOT on the modal backdrop. BaseModal already has its own `handleKeydown` on the backdrop div (line 122) that intercepts Tab/Escape. Placing the picker's handler on the listbox div avoids competing with BaseModal's Tab-trap handler and prevents subtle event propagation bugs.
  - **Scroll-into-view:** Watch `focusedId`, call `scrollIntoView({ block: 'nearest' })` on highlighted element via template refs (R-002.6).
  - **BEM CSS** per `docs/standards.md`. Max width 440px passed to `BaseModal`.
- **Done when:** Modal renders all three steps with correct data. Keyboard navigation works (arrow, enter, backspace, home/end). Badge visuals render correctly for all three badge types. Status dots appear on codebases with active sessions. Compiles cleanly.
- **Depends on:** T-001

### T-003: Wire Ctrl+N and overlay guard in `App.vue`
- **Status:** [ ]
- **Files:** `src/App.vue`
- **Requirements:** R-001.1, R-006.1, R-006.2, R-006.3
- **Effort:** M
- **Details:**
  Modify `App.vue` to integrate the new session modal:
  - **Import and instantiate** `useNewSession` composable alongside existing composables.
  - **Ctrl+N handler:** The Ctrl+N handler already exists at `App.vue:103-106` but fires BEFORE the overlay guard. **Move** the `if (e.ctrlKey && e.key === 'n')` block from its current position to AFTER the `if (isOverlayActive()) return` check (line 109), and change it to call `newSession.openModal()` instead of `handleNewSession()`. Pass `activeContextIdOverride.value` as `options.contextId` when it's set (R-001.3). This ensures Ctrl+N is suppressed when modal or palette is already open (R-001.1).
  - **Overlay guard:** Extend `isOverlayActive()` to include `newSession.isModalOpen.value` so tab shortcuts are also suppressed while the modal is open.
  - **Command palette:** Change the `'new-session'` case in `handlePaletteSelect` to call `newSession.openModal()` with `activeContextIdOverride.value` pre-selection (R-006.1, R-006.2). Focus restoration handled by `BaseModal` (R-006.3).
  - **Render `NewSessionModal`** in the template, inside the `v-show="!isLoading"` div.
  - Keep `handleNewSession()` for the `TheHeader` "new session" button (legacy path).
- **Done when:** Ctrl+N opens the modal. Ctrl+N is suppressed when modal/palette is already open. Command palette "New Session" opens the modal. Modal appears in the rendered template. `isOverlayActive()` returns true when modal is open. Type-check passes.
- **Depends on:** T-001, T-002

### T-004: Wire "New session here" in `SidebarContentPanel`
- **Status:** [ ]
- **Files:** `src/components/sidebar/SidebarContentPanel.vue`
- **Requirements:** R-005.1, R-005.2, R-005.3, R-005.4, R-005.5
- **Effort:** M
- **Details:**
  Replace the `'new-session'` no-op placeholder in `handleCodebaseMenuSelect`:
  - **Import** `useNewSession` composable.
  - **Look up** the `ProjectRecord` for `target.codebaseId` from `store.projects`.
  - **Single lens (R-005.2):** If `project.config_dirs.length === 1`, call `newSession.createSession(props.contextId, target.codebaseId, project.config_dirs[0].path)`. This creates a tab and focuses it immediately (R-005.4, R-005.5).
  - **Multi-lens (R-005.3):** If `project.config_dirs.length > 1`, call `newSession.openModal({ contextId: props.contextId, codebaseId: target.codebaseId })`. The modal opens at the Lens picker step.
  - **Edge case:** If `config_dirs` is empty (shouldn't happen, but defensive), log a warning and no-op.
- **Done when:** Right-click "New session here" on a single-lens codebase creates a tab instantly. Multi-lens codebases open the modal at the lens step. No-op placeholder log message is removed. Type-check passes.
- **Depends on:** T-001

### T-005: Add `useNewSession` to barrel exports
- **Status:** [ ]
- **Files:** `src/composables/index.ts`
- **Requirements:** R-007.1
- **Effort:** S
- **Details:**
  Add `export { useNewSession } from './useNewSession'` to the composables barrel. The barrel follows a loose grouping convention (core composables first, domain-specific after), not strict alphabetical order — see `src/composables/index.ts` where `useLoadingScreen` appears after `useSidebarSearch`. Place the export after the existing domain composables (after `useWorkspace`, before the type-only exports) to match the current pattern.
- **Done when:** `import { useNewSession } from '@/composables'` resolves. Export placement follows the existing barrel ordering convention.
- **Depends on:** T-001

## Testing

### T-006: Unit tests for `useNewSession` composable
- **Status:** [ ]
- **Files:** `src/composables/useNewSession.spec.ts`
- **Requirements:** R-007.4
- **Effort:** L
- **Details:**
  Write unit tests covering all composable logic. Reference the Test Strategy in design.md Section "Unit Tests". Use existing factories from `src/test/factories.ts` (`makeGroup`, `makeProject`, `makeConfigDir`, `makeSession`). Mock `useWorkspace` and `useBrowserStore` at the module boundary.
  - **Modal lifecycle (3-4 tests):** `openModal()` sets `isModalOpen=true` and `currentStep='context'`. `closeModal()` resets all state. Opening when already open is a no-op.
  - **Step navigation (5-6 tests):** `selectContext()` advances to `'codebase'`, clears child selections. `selectCodebase()` advances to `'lens'` when multi-lens. `goBack()` from codebase returns to context. `goBack()` from lens returns to codebase. `goBack()` from context is a no-op.
  - **Auto-skip (2-3 tests):** `selectCodebase()` on a single-lens project auto-selects the lens and calls `confirmSelection()`. `openModal({ contextId, codebaseId })` on single-lens project creates session directly.
  - **Pre-selection (3-4 tests):** `openModal({ contextId })` starts at codebase step with context pre-selected. `openModal({ contextId, codebaseId })` starts at lens step. Pre-selection with unknown IDs falls back gracefully.
  - **Session creation (3-4 tests):** `confirmSelection()` calls `workspace.openTab()` with a `SessionMeta` stub containing a UUID, correct `project_id`, and `config_dir`. `createSession()` creates tab without opening modal. Stub has sensible defaults (empty `file_path`, zero counts, current timestamp).
  - **Option derivation (3-4 tests):** `contextOptions` includes groups + ungrouped when applicable. `codebaseOptions` filters by selected context. `lensOptions` returns config dirs for selected project.
  - Target: ~20-25 tests.
- **Done when:** All tests pass via `bun run test`. Coverage includes modal lifecycle, navigation, auto-skip, pre-selection, session creation, and option derivation.
- **Depends on:** T-001

### T-007: Unit tests for `NewSessionModal` component
- **Status:** [ ]
- **Files:** `src/components/sidebar/NewSessionModal.spec.ts`
- **Requirements:** R-001.2, R-001.5, R-002.1, R-002.2, R-003.1, R-003.2, R-003.3, R-003.4
- **Effort:** L
- **Details:**
  Write component tests using Vitest + Vue Test Utils. Mock `useNewSession` to control composable state. Reference the Test Strategy in design.md.
  - **Step rendering (3 tests):** Correct step content shown for each `currentStep` value. Only one step visible at a time.
  - **Title (3 tests):** Title updates to match current step: "New Session — Select context/codebase/lens" (R-001.5).
  - **Context options (3-4 tests):** Renders group badges (icon via `getSvg()`, custom initials, auto-derived), names, codebase counts (R-003.1). Ungrouped entry shows `..` badge (R-003.4).
  - **Codebase options (3-4 tests):** Renders display name, session count, truncated path, status dot (R-003.2, R-003.5).
  - **Lens options (2-3 tests):** Renders slug labels, account info when present, `is_default` indicator (R-003.3).
  - **Keyboard navigation (4-5 tests):** ArrowDown moves highlight, ArrowUp wraps or stops, Enter calls appropriate select method, Home/End jumps. Backspace calls `goBack()`.
  - **Not rendered when closed (1 test):** Modal content absent when `isModalOpen` is false.
  - Target: ~18-22 tests.
- **Done when:** All tests pass. Coverage includes step rendering, option display, keyboard nav, and title updates.
- **Depends on:** T-002

### T-008: Integration tests for entry points (Ctrl+N, palette, context menu)
- **Status:** [ ]
- **Files:** `src/App.spec.ts`, `src/components/sidebar/SidebarContentPanel.spec.ts`
- **Requirements:** R-001.1, R-005.1, R-006.1
- **Effort:** M
- **Details:**
  Write focused integration tests verifying the three entry points call `useNewSession` correctly. These can be lightweight — the composable and modal have their own test files. Mock `useNewSession` and verify method calls.
  - **Ctrl+N (3 tests):** Ctrl+N calls `openModal()`. Suppressed when `isModalOpen` is already true (overlay guard). Pre-selects current context via `activeContextIdOverride`.
  - **Command palette (2 tests):** `'new-session'` palette action calls `openModal()`. Pre-selection applied.
  - **"New session here" (3 tests):** Single-lens codebase calls `createSession()` with correct args. Multi-lens codebase calls `openModal({ contextId, codebaseId })`. Empty config_dirs logs warning and no-ops.
  - Target: ~8-10 tests.
- **Done when:** All tests pass. Entry point routing is verified for all three paths.
- **Depends on:** T-003, T-004

### T-009: Final verification — type-check, lint, full test suite
- **Status:** [ ]
- **Files:** (all)
- **Requirements:** (all R-numbers)
- **Effort:** S
- **Details:**
  Run the complete verification pipeline:
  - `bun run type-check` — zero errors
  - `bun run lint` — zero warnings/errors (Biome)
  - `bun run test` — all tests pass, including new tests from T-006, T-007, T-008
  - Verify no circular imports introduced by the new composable
  - Spot-check that `handleNewSession()` in `App.vue` still exists for the `TheHeader` button (legacy path not broken)
- **Done when:** All three commands pass cleanly. No regressions in existing tests.
- **Depends on:** T-006, T-007, T-008

---

## Summary

**Total:** 0/9 complete | **In Progress:** 0 | **Skipped:** 0

## Review

**Status:** PASS — findings addressed
**Reviewed:** 2026-03-17
**Phase:** Tasks
**Fixes applied:** (1) T-003 changed "add" to "move" for Ctrl+N handler with explicit line references. (2) T-002 added guidance that keyboard listener must attach to listbox container via @keydown, not BaseModal's backdrop. (3) T-005 corrected barrel export ordering description to match actual loose-grouping convention. (4) T-003 requirements trimmed to R-001.1, R-006.1-R-006.3 — removed R-004.x (session launch lifecycle handled by T-001). (5) T-008 given concrete test file paths; T-001 now references useCommandPalette as closer pattern analogy.

### Review Checklist
- [x] All file paths in Files fields match actual or to-be-created files
- [x] R-number cross-references are valid
- [x] No task creates a test that duplicates an existing test file
- [x] Dependency chain is consistent and non-circular
- [x] Effort estimates are reasonable for the actual scope
- [x] Library/tool references exist in dependency manifests
- [x] Every R-number from requirements.md appears in at least one task
- [ ] Tasks include standard enforcement steps (linting, type-checking) if project uses them
- [x] Standard project practices are represented (ADR creation, migrations, changelog updates)

### Codebase Findings

#### Conflicts

- **Ctrl+N currently fires outside overlay guard.** In `src/App.vue:103-106`, the Ctrl+N handler calls `handleNewSession()` BEFORE the `isOverlayActive()` check at line 109. T-003 correctly identifies this needs to move inside the guard, but the task description says "Add the Ctrl+N block inside the overlay guard" which could be misread as adding it after the guard return. The task should explicitly state: **move** the Ctrl+N block from its current position (lines 103-106) to AFTER the `if (isOverlayActive()) return` check (line 109), and also add `newSession.isModalOpen.value` to the guard itself. This is a sequencing issue -- if only the guard is extended but the Ctrl+N block isn't moved, Ctrl+N would still fire when the palette is open.

- **`BaseModal` Escape handling vs Backspace routing.** `BaseModal.vue:43-47` captures `Escape` and `Backspace` isn't handled by BaseModal, but the BaseModal's `handleKeydown` on the backdrop div (line 122) will intercept ALL keydown events before they reach the modal body's content. The `NewSessionModal` keyboard handler for Backspace/ArrowUp/ArrowDown needs to be on the modal body content, not competing with BaseModal's event handler on the backdrop. T-002 should explicitly address where the keyboard listener attaches (on the listbox container inside the slot, not on BaseModal's wrapper). Without this, `event.stopPropagation()` management between BaseModal's Tab-trap handler and the picker's keyboard nav could cause subtle bugs.

#### Standards Issues

- **T-005 barrel export ordering.** T-005 says to place `useNewSession` "alphabetically after `useMultiSelect`". Looking at `src/composables/index.ts`, the exports are NOT fully alphabetical -- `useLoadingScreen` (line 12) comes after `useSidebarSearch` (line 11) in the current file. The actual ordering follows a loose grouping pattern. The task should say "place it in the existing ordering convention" rather than claiming alphabetical order. In practice, placing it after `useMultiSelect` (line 6) would break the current grouping where core composables come first and domain-specific ones follow.

#### Architectural Opportunities

- **`codebaseMenuTarget` lacks `config_dirs` data.** In `SidebarContentPanel.vue:150`, the `codebaseMenuTarget` ref stores `{ codebaseId, codebasePath, groupId }` -- it does NOT include config dir information. T-004 says to "look up the ProjectRecord for `target.codebaseId` from `store.projects`" which is correct, but worth noting that `store.projects` is a flat array requiring a `.find()`. Since `useBrowserStore.sortedProjects` is already available, T-004 should reference `store.projects.find()` (not `store.sortedProjects`) since `sortedProjects` filters out hidden projects and could miss the target.

- **Singleton composable vs Pinia store pattern.** The design uses a module-level singleton composable (like `useWorkspace`). This works, but `useNewSession` manages global modal state that multiple components consume. The project already has the `useCommandPalette` composable as a precedent for this exact pattern (global overlay state via module-level refs). T-001 should reference `useCommandPalette` as an additional pattern reference alongside `useWorkspace`, since it's a closer analogy (overlay open/close state).

#### Minor

- **T-003 R-004.x requirements are implementation flow, not Ctrl+N wiring.** T-003 lists R-004.1 through R-004.6 in its Requirements, but these are about the session launch lifecycle (tab creation, CLI process start, error handling). Most of R-004 is actually implemented by T-001's `confirmSelection()` method and handled by the existing `handleSend()` flow in App.vue. T-003's scope is wiring entry points -- attributing R-004 to it inflates its apparent scope and could cause confusion about where session launch logic lives.

- **T-008 file paths are vague.** The Files field says `src/App.vue (test inline or separate), src/components/sidebar/SidebarContentPanel.vue (test inline or separate)`. This should specify concrete test file paths for discoverability. Recommend: `src/App.spec.ts` or `src/components/sidebar/SidebarContentPanel.spec.ts` (check if these exist first, or create new ones).

- **`handleCodebaseMenuSelect` is async but `createSession` may not need to be.** In `SidebarContentPanel.vue:201`, `handleCodebaseMenuSelect` is declared `async`. If `createSession()` from the composable is synchronous (which it should be -- it just builds a stub and calls `openTab`), the `new-session` case doesn't need `await`. Not a bug, but worth noting for clarity in T-004.

### Recommendations

1. **Fix T-003 to explicitly describe moving the Ctrl+N block** below the `isOverlayActive()` guard in `App.vue`, not just extending the guard. This is the highest-risk integration point and the current wording is ambiguous.
2. **Add keyboard event attachment guidance to T-002** -- the picker's keydown handler should attach to the listbox container element inside BaseModal's slot, with explicit notes about not conflicting with BaseModal's Tab trap on the backdrop.
3. **Remove R-004.x from T-003's requirements list** and add a note that session launch is orchestrated by T-001's `confirmSelection()` and the existing `handleSend()` flow. T-003 only needs R-001.1, R-006.1-R-006.3.
4. **Reference `useCommandPalette` as pattern** in T-001 alongside `useWorkspace` -- it's a more direct analogy for global overlay state management.
5. **Specify concrete test file paths in T-008** instead of "(test inline or separate)".
