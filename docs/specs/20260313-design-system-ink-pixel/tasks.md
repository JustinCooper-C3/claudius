# Tasks: Design System — Ink-Pixel

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Create theme type definitions
- **Status:** [x]
- **Files:** `src/core/theme/types.ts`
- **Requirements:** R-001.1
- **Effort:** S
- **Details:** Create `src/core/theme/types.ts` with all interfaces from design Section 2: `HSLTriplet`, `ThemeShadows`, `ThemeFonts`, `ThemeText`, `SemanticColor`, `ThemeSemantics`, `ThemeTransitions`, `ThemeDomainColors`, `ThemeBubbles`, and the root `Theme` interface. Export all types. Reference: `C:\projects\prior-project\docs\design-system.md` for the base types, with Claudius extensions (`ThemeTransitions`, `ThemeDomainColors`, `ThemeBubbles`).
- **Done when:** `types.ts` exists, exports `Theme` and all supporting interfaces. TypeScript compiles with no errors.
- **Depends on:** None

### T-002: Implement `applyTheme()` function
- **Status:** [x]
- **Files:** `src/core/theme/apply-theme.ts`
- **Requirements:** R-001.2, R-001.3, R-001.4, R-001.5, R-001.6
- **Effort:** M
- **Details:** Create `src/core/theme/apply-theme.ts` with the `applyTheme(theme: Theme)` function that sets ~55 CSS custom properties on `document.documentElement.style`. Implement helper functions: `hsl()` (HSLTriplet to string), `deriveHover()` (+8 lightness, +4 for surfaces below 15%), `deriveMuted()` (-20 sat, +20 lightness). Follow the complete property list from design Section 3: brand (5), surfaces (6), text (4), semantics (13), domain (12), bubbles (2), effects (4), fonts (3), radius (5), transitions (3). Function must be synchronous (called before Vue mount).
- **Done when:** `applyTheme()` sets all ~55 CSS properties on `:root`. Helper functions correctly derive hover/muted variants. Function is synchronous.
- **Depends on:** T-001

### T-003: Implement theme persistence module
- **Status:** [x]
- **Files:** `src/core/theme/theme-persistence.ts`
- **Requirements:** R-002.1, R-002.2, R-002.3
- **Effort:** S
- **Details:** Create `src/core/theme/theme-persistence.ts` with four exported functions per design Section 5: `getPersistedTheme()` (reads `localStorage` key `claudius-theme`), `persistTheme(name)` (writes to `localStorage`), `getOsPrefersDark()` (checks `prefers-color-scheme: dark` media query), `onOsPreferenceChange(callback)` (attaches `change` listener, returns unsubscribe function).
- **Done when:** All four functions exported. `getPersistedTheme`/`persistTheme` use `claudius-theme` key. OS preference detection uses `matchMedia`. `onOsPreferenceChange` returns cleanup function.
- **Depends on:** None

### T-004: Create Ink-Pixel Dark theme object and fonts
- **Status:** [x]
- **Files:** `src/core/theme/themes/ink-pixel/theme.ts`, `src/core/theme/themes/ink-pixel/fonts.ts`
- **Requirements:** R-004.1, R-004.2, R-004.3, R-004.5
- **Effort:** M
- **Details:** Create `src/core/theme/themes/ink-pixel/theme.ts` with the complete `inkPixelDark` theme object matching all values from design Section 6: primary `hsl(30, 26%, 44%)`, accent `hsl(28, 53%, 54%)`, base `hsl(25, 20%, 4%)`, etc. Include fonts (Press Start 2P, Silkscreen, JetBrains Mono stack), radius 0, mode `'dark'`, `modeCounterpart: 'ink-pixel-light'`, domain colors (model, branch, teal, highlight from OQ-001), and bubble colors. Export as default. Create `fonts.ts` exporting the Google Fonts URL string. Reference: `C:\projects\prior-project\docs\playground\ink-pixel-theme.html` for computed values.
- **Done when:** Theme object implements `Theme` interface with all fields populated. `fonts.ts` exports the correct Google Fonts URL. TypeScript compiles.
- **Depends on:** T-001

### T-005: Create theme registry and auto-discovery
- **Status:** [x]
- **Files:** `src/core/theme/themes/index.ts`
- **Requirements:** R-003.3, R-004.4, R-002.4
- **Effort:** S
- **Details:** Create `src/core/theme/themes/index.ts` that uses `import.meta.glob('./*/theme.ts', { eager: true })` to discover all theme modules. Build a `Map<string, Theme>` registry keyed by `theme.name`. Export `themeRegistry` (the map), `getDefaultTheme(prefersDark: boolean)` (returns ink-pixel-dark for dark preference, falls back to first available), and a `validateThemeName(name: string)` function that checks if a name exists in the registry.
- **Done when:** Glob-based auto-discovery works. Registry populated with ink-pixel-dark. Default theme resolution works. Invalid theme names rejected.
- **Depends on:** T-004

### T-006: Implement `useTheme()` composable
- **Status:** [x]
- **Files:** `src/core/theme/use-theme.ts`
- **Requirements:** R-003.1, R-003.2, R-003.4
- **Effort:** M
- **Details:** Create `src/core/theme/use-theme.ts` as a singleton composable per design Section 4. Module-level `let` refs for shared state (matches `useCommandPalette` pattern). Returns: `currentTheme` (readonly ref), `availableThemes` (readonly ref of registered names), `setTheme(name)` (validates, applies via `applyTheme()`, persists via `persistTheme()`), `osPrefersDark` (reactive boolean via `onOsPreferenceChange()`). First call initializes; subsequent calls return same refs. Log warning on invalid theme name.
- **Done when:** Composable returns all four members. Singleton pattern works (multiple calls return same refs). `setTheme()` applies + persists. `osPrefersDark` is reactive.
- **Depends on:** T-002, T-003, T-005

### T-007: Create barrel export and `getInitialTheme()`
- **Status:** [x]
- **Files:** `src/core/theme/index.ts`
- **Requirements:** R-001.7, R-002.2, R-002.4
- **Effort:** S
- **Details:** Create `src/core/theme/index.ts` barrel that re-exports: `Theme` (type), `applyTheme`, `useTheme`, `getInitialTheme`. Implement `getInitialTheme()` convenience function per design Section 11: read persisted theme name → validate against registry → if invalid/missing, check OS dark preference → return appropriate default theme object. This function encapsulates the initialization logic called from `main.ts`.
- **Done when:** Barrel exports the complete public API. `getInitialTheme()` handles: valid stored name, invalid stored name, missing stored name, OS preference fallback.
- **Depends on:** T-002, T-003, T-005, T-006

## Core Implementation

### T-008: Create typography.css with type scale classes
- **Status:** [x]
- **Files:** `src/assets/styles/typography.css`
- **Requirements:** R-007.1, R-007.2
- **Effort:** S
- **Details:** Create `src/assets/styles/typography.css` with type scale classes from design Section 9: `.type-h1` through `.type-h6` (h1-h3 use `--font-heading` / Press Start 2P, h4-h6 use `--font-body` / Silkscreen per OQ-003), `.type-body`, `.type-small`, `.type-caption`, `.type-mono`. Include sizes, weights, letter-spacing, line-heights matching the prior project's design system. Add `@media (prefers-reduced-motion: reduce)` rule that kills transitions/animations.
- **Done when:** All 10 type scale classes defined. Heading font split correct (h1-h3 heading, h4-h6 body). Reduced motion media query present.
- **Depends on:** None

### T-009: Update `index.html` — fonts and splash colors
- **Status:** [x]
- **Files:** `index.html`
- **Requirements:** R-005.1, R-005.2
- **Effort:** S
- **Details:** Add to `<head>`: preconnect hints for `fonts.googleapis.com` and `fonts.gstatic.com` (with crossorigin), Google Fonts stylesheet link for Press Start 2P + Silkscreen (400, 700). Update inline splash styles per design Section 12: background `#0d1117` → `hsl(25, 20%, 4%)`, text color `#c9d1d9` → `rgba(255, 248, 240, 0.87)`, pulse dot `#58a6ff` → `hsl(28, 53%, 54%)`, label `#8b949e` → `rgba(255, 248, 240, 0.42)`. Update splash font-family to Silkscreen with monospace fallback.
- **Done when:** Font preconnect and stylesheet links present. All splash hardcoded colors updated to Ink-Pixel palette. No GitHub-dark colors remain in `index.html`.
- **Depends on:** None

### T-010: Replace `main.css` — strip theme tokens, retain layout
- **Status:** [x]
- **Files:** `src/assets/styles/main.css`
- **Requirements:** R-006.1, R-006.2
- **Effort:** M
- **Details:** Rewrite `main.css` per design Section 10. Remove entire `:root` block of color/font/shadow/radius/transition definitions (lines 1-67). Retain layout-only `:root` tokens: `--content-max-width`, `--header-height`, `--session-bar-height`, `--input-min-height`, `--input-max-height`, `--sidebar-width`, `--sidebar-min-width`, `--sidebar-max-width`, `--tree-indent`. Update `.tree-action-btn` shared class to use new token names (`--stroke`, `--text-muted`, `--text-default`, `--radius`, `--transition-fast`, `--info`). Update `html, body` rule to use `--font-body`, `--base`, `--text-default` with explicit font-size/line-height values (no more `--font-size-base`/`--line-height-base`). Keep resets and `#app` rule.
- **Done when:** No `--color-*`, `--font-size-*`, `--line-height-*`, `--sidebar-bg`, `--sidebar-border`, `--radius-*`, `--shadow-*`, `--transition-*`, `--font-sans` definitions in `:root`. Layout tokens preserved. Shared class and body rule use new tokens.
- **Depends on:** None

### T-011: Wire theme engine into `main.ts`
- **Status:** [x]
- **Files:** `src/main.ts`
- **Requirements:** R-001.6
- **Effort:** S
- **Details:** Update `main.ts` per design Section 11: import `applyTheme` and `getInitialTheme` from `@/core/theme`, import `typography.css` after `main.css`. Call `applyTheme(getInitialTheme())` synchronously BEFORE `createApp()` and mount. This ensures CSS properties exist before any component renders.
- **Done when:** `main.ts` imports theme engine and typography.css. `applyTheme(getInitialTheme())` runs before Vue mount. Import order: main.css → typography.css → markdown.css.
- **Depends on:** T-007, T-008, T-010

## Integration — Component Migration

### T-012: Migrate `markdown.css` tokens
- **Status:** [x]
- **Files:** `src/assets/styles/markdown.css`
- **Requirements:** R-006.3, R-006.4, R-005.4, R-007.3
- **Effort:** M
- **Details:** Replace all ~22 old token references in `markdown.css` using the mapping from design Section 8. Key renames: `--color-bg-primary` → `--base`, `--color-bg-secondary` → `--surface`, `--color-bg-tertiary` → `--surface-hover`, `--color-text-*` → `--text-*`, `--color-border` → `--stroke`, `--color-accent-*` → semantic tokens, `--font-mono` unchanged, `--font-size-*` → explicit pixel values, `--line-height-*` → explicit values. Add heading font family rules per design Section 9: h1-h3 get `--font-heading`, h4-h6 get `--font-body`.
- **Done when:** Zero `--color-*` or `--font-size-*` references remain. Heading font families applied. Markdown renders correctly with new tokens.
- **Depends on:** T-010

### T-013: Migrate sidebar components
- **Status:** [x]
- **Files:** `src/components/sidebar/TheSidebar.vue` (~17), `src/components/sidebar/SidebarGroupHeader.vue` (~9), `src/components/sidebar/SidebarGroupList.vue` (~5)
- **Requirements:** R-006.3, R-006.4, R-007.3
- **Effort:** M
- **Details:** Replace all old token references across the three sidebar components (~31 total occurrences) using the mapping from design Section 8. Key renames: `--color-bg-secondary`/`--sidebar-bg` → `--surface`, `--sidebar-border`/`--color-border` → `--stroke`, `--color-text-*` → `--text-*`, `--color-accent-*` → semantic/accent tokens, `--font-size-*` → explicit pixel values in scoped CSS, `--radius-md` → `--radius`. Remove any references to `--sidebar-bg` and `--sidebar-border` aliases.
- **Done when:** Zero `--color-*`, `--sidebar-bg`, `--sidebar-border`, `--font-size-*` references in these three files. Components render correctly with sidebar styling intact.
- **Depends on:** T-010

### T-014: Migrate chat components
- **Status:** [x]
- **Files:** `src/components/ChatThread.vue` (~5), `src/components/ChatInput.vue` (~12), `src/components/ChatMessageAssistant.vue` (~9), `src/components/ChatMessageUser.vue` (~4), `src/components/ChatMessageSystem.vue` (~15), `src/components/ChatEmptyState.vue` (~9)
- **Requirements:** R-006.3, R-006.4, R-005.4, R-007.3
- **Effort:** L
- **Details:** Replace all old token references across the six chat components (~54 total occurrences). Key renames: `--color-user-bubble` → `--user-bubble`, `--color-assistant-bubble` → `--assistant-bubble`, `--color-bg-*` → surface hierarchy tokens, `--color-text-*` → `--text-*`, `--color-accent-*` → semantic tokens, `--color-border` → `--stroke`, `--font-size-*` → explicit pixel values, `--font-sans` → `--font-body`, `--radius-*` → new radius tokens.
- **Done when:** Zero `--color-*` or `--font-size-*` references in these six files. Chat messages, input, thread, and empty state render correctly.
- **Depends on:** T-010

### T-015: Migrate heavy components — TemplateManager, CommandPalette, SessionPreview
- **Status:** [x]
- **Files:** `src/components/TemplateManager.vue` (~46), `src/components/CommandPalette.vue` (~21), `src/components/SessionPreview.vue` (~21)
- **Requirements:** R-006.3, R-006.4, R-007.3
- **Effort:** L
- **Details:** Replace all old token references across the three heaviest components (~88 total occurrences). These files have the most token usage. Apply the full mapping from design Section 8. Pay special attention to TemplateManager's ~46 references — likely has color, font-size, border, transition, and radius tokens throughout. CommandPalette uses overlay surfaces and accents. SessionPreview uses text, buttons, and accent tokens.
- **Done when:** Zero `--color-*` or `--font-size-*` references in these three files. All three components render correctly with new tokens.
- **Depends on:** T-010

### T-016: Migrate base components and layout
- **Status:** [x]
- **Files:** `src/components/base/BaseModal.vue` (~12), `src/components/base/BaseContextMenu.vue` (~9), `src/components/base/BaseInlineEdit.vue` (~2), `src/components/layout/TheHeader.vue` (~17)
- **Requirements:** R-006.3, R-006.4, R-007.3
- **Effort:** M
- **Details:** Replace all old token references across base components and TheHeader (~40 total occurrences). BaseModal: surface, text, border, transition tokens. BaseContextMenu: surface, text tokens. BaseInlineEdit: border, text tokens. TheHeader: header styling, buttons, accents — this is a heavier file. Apply full mapping from design Section 8.
- **Done when:** Zero `--color-*` or `--font-size-*` references in these four files. Modal, context menu, inline edit, and header all render correctly.
- **Depends on:** T-010

### T-017: Migrate remaining components
- **Status:** [x]
- **Files:** `src/App.vue` (~6), `src/components/SessionBar.vue` (~9), `src/components/DetailBlockToolUse.vue` (~12), `src/components/DetailBlockThinking.vue` (~8), `src/components/ConfigDirPicker.vue` (~8), `src/components/LoadingScreen.vue` (~6), `src/composables/useMarkdown.ts` (~1)
- **Requirements:** R-006.3, R-006.4, R-005.3, R-005.4, R-007.3
- **Effort:** M
- **Details:** Replace all old token references across the remaining seven files (~50 total occurrences). App.vue: root bg, text, error banner. SessionBar: bar styling, text, borders. DetailBlockToolUse: code block, status colors. DetailBlockThinking: thinking block styling. ConfigDirPicker: dropdown styling. LoadingScreen: overlay styling (should align with index.html splash). useMarkdown.ts: update Shiki theme background reference.
- **Done when:** Zero `--color-*` or `--font-size-*` references in these seven files. All components render correctly.
- **Depends on:** T-010

## Verification

### T-018: Update accessibility standards doc
- **Status:** [x]
- **Files:** `docs/standards/accessibility.md`
- **Requirements:** R-006.3
- **Effort:** S
- **Details:** Update token names in the accessibility standards doc per design Section 14. Focus ring: `var(--color-accent-blue)` → `var(--primary)` (per Key Decision #4). Update the color contrast table with Ink-Pixel Dark values from design Section 14. Ensure all documented WCAG AA ratios reflect the new palette.
- **Done when:** No `--color-*` token names in accessibility doc. Focus ring references `--primary`. Contrast table reflects Ink-Pixel Dark values.
- **Depends on:** T-002, T-004

### T-019: Full audit — zero old tokens, type check, visual verification
- **Status:** [x]
- **Files:** All migrated files
- **Requirements:** R-006.4, R-006.5, R-005.5
- **Effort:** M
- **Details:** Run comprehensive audit: (1) `grep -r "color-" src/` must return zero hits for old `--color-*` tokens, (2) `grep -r "font-size-" src/` must return zero hits for old `--font-size-*` tokens (except in typography.css class definitions if any), (3) `bun run build` compiles without errors, (4) `bun run typecheck` passes, (5) visually inspect each component area: sidebar, chat thread, input, header, modals, command palette, session preview, template manager, empty state, loading screen. Verify font rendering (pixel fonts load), color palette consistency, and no missing-variable visual artifacts.
- **Done when:** Zero old token references in `src/`. Build succeeds. Type check passes. All component areas visually verified against Ink-Pixel palette.
- **Depends on:** T-011, T-012, T-013, T-014, T-015, T-016, T-017, T-018

---

## Summary

**Total:** 19/19 complete | **In Progress:** 0 | **Skipped:** 0

## Requirements Coverage

| Requirement | Task(s) |
|-------------|---------|
| R-001.1 | T-001 |
| R-001.2 | T-002 |
| R-001.3 | T-002 |
| R-001.4 | T-002 |
| R-001.5 | T-002 |
| R-001.6 | T-002, T-011 |
| R-001.7 | T-007 |
| R-002.1 | T-003 |
| R-002.2 | T-003, T-007 |
| R-002.3 | T-003 |
| R-002.4 | T-005, T-007 |
| R-003.1 | T-006 |
| R-003.2 | T-006 |
| R-003.3 | T-005 |
| R-003.4 | T-006 |
| R-004.1 | T-004 |
| R-004.2 | T-004 |
| R-004.3 | T-004 |
| R-004.4 | T-005 |
| R-004.5 | T-004 |
| R-005.1 | T-009 |
| R-005.2 | T-009 |
| R-005.3 | T-017 |
| R-005.4 | T-012, T-014, T-017 |
| R-005.5 | T-019 |
| R-006.1 | T-010 |
| R-006.2 | T-010 |
| R-006.3 | T-012, T-013, T-014, T-015, T-016, T-017, T-018 |
| R-006.4 | T-012, T-013, T-014, T-015, T-016, T-017, T-019 |
| R-006.5 | T-019 |
| R-007.1 | T-008 |
| R-007.2 | T-008 |
| R-007.3 | T-010, T-012, T-013, T-014, T-015, T-016, T-017 |

## Review

_Not yet reviewed. Run `/spec-review design-system-ink-pixel` to analyze this document against the codebase._
