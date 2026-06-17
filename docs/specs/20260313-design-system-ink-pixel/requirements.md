# Feature: Design System — Ink-Pixel

## Overview

Replace Claudius's hardcoded GitHub-dark CSS variables in `main.css` with a modular theme engine ported from a prior project's architecture. The engine defines themes as TypeScript objects implementing a `Theme` interface, converts them to CSS custom properties via `applyTheme()`, and exposes a `useTheme()` composable for runtime switching. The Ink-Pixel Dark theme (a warm brown/copper palette with pixel fonts like Press Start 2P and Silkscreen, and 0px border radius) becomes the default. All 22 Vue components currently referencing the old token names are migrated to the new token vocabulary. The result is a CSS-only theme system that requires zero component re-renders on switch and supports future theme additions via auto-discovery.

## Glossary

| Term | Definition |
|------|------------|
| Theme engine | The TypeScript subsystem (`src/core/theme/`) that loads theme objects, applies them as CSS custom properties, and persists the user's selection |
| Token | A CSS custom property (e.g., `--surface`, `--text-default`) that components reference instead of hardcoded colors |
| HSL triplet | A `{ h, s, l }` object representing a color in hue/saturation/lightness, used by `applyTheme()` to derive hover/muted variants |
| Derived variant | A token computed from a base HSL triplet (e.g., `--primary-hover` = primary lightness + 8) |
| Mode counterpart | The light/dark sibling of a theme (e.g., `ink-pixel-light` is the counterpart of `ink-pixel-dark`) |
| Surface hierarchy | The layered depth system: sunken < base < surface < elevated, each progressively lighter |
| Pixel font | Bitmap-style fonts (Press Start 2P, Silkscreen) that render crisp at specific sizes without anti-aliasing |

## User Stories

### US-001: Theme engine core
**As a** developer,
**I want** a TypeScript theme engine that converts theme objects to CSS custom properties at runtime,
**So that** the app's visual identity is defined in one place and can be swapped without touching components.

**Acceptance Criteria:**
- [ ] R-001.1: A `Theme` interface exists at `src/core/theme/types.ts` defining all required fields: name, mode, primary, accent, base, surface, sunken, elevated, stroke (all HSL triplets), shadows, fonts, text, semantics, overlay, radius, and optional `modeCounterpart`
- [ ] R-001.2: An `applyTheme(theme: Theme)` function at `src/core/theme/apply-theme.ts` sets CSS custom properties on `document.documentElement` for all tokens defined in the prior project's design system (surfaces, text, brand, semantics, shadows, fonts, radius, transitions, overlay)
- [ ] R-001.3: `applyTheme()` derives hover/muted variants from base HSL triplets using the documented derivation logic: hover = lightness + 8 (clamped; +4 for surfaces below 15% base lightness), muted = saturation - 20 / lightness + 20
- [ ] R-001.4: `applyTheme()` derives semantic background and border tokens from semantic color HSL values (bg = lightness shifted for dark/light mode, border = intermediate lightness)
- [ ] R-001.5: `applyTheme()` derives radius variants (`--radius-sm`, `--radius-lg`, `--radius-xl`, `--radius-full`) from the base `radius` value using the documented multipliers (0.5x, 1.5x, 2x, 999px or 0px)
- [ ] R-001.6: `applyTheme()` runs synchronously and completes before Vue mounts, called from `main.ts`
- [ ] R-001.7: The barrel export at `src/core/theme/index.ts` re-exports the public API: `Theme`, `applyTheme`, `useTheme`, theme registry

### US-002: Theme persistence and OS preference detection
**As a** user,
**I want** my theme choice to persist across sessions and default to my OS color preference,
**So that** I don't have to re-select my theme every time I open the app.

**Acceptance Criteria:**
- [ ] R-002.1: A `theme-persistence.ts` module at `src/core/theme/theme-persistence.ts` reads and writes the selected theme name to `localStorage` under a `claudius-theme` key
- [ ] R-002.2: On first launch (no stored preference), the system detects OS color scheme via `window.matchMedia('(prefers-color-scheme: dark)')` and selects the appropriate mode's default theme
- [ ] R-002.3: When the OS color scheme changes at runtime, the system fires a reactive update that the `useTheme()` composable can respond to (no automatic theme switch — just a signal)
- [ ] R-002.4: The stored theme name is validated against the theme registry on load; if invalid (theme removed), the system falls back to the default theme

### US-003: `useTheme()` composable
**As a** developer,
**I want** a Vue composable that provides reactive access to the current theme and switching capability,
**So that** future UI (theme picker, settings panel) can integrate without reaching into internals.

**Acceptance Criteria:**
- [ ] R-003.1: `useTheme()` composable at `src/core/theme/use-theme.ts` returns: `currentTheme` (reactive ref of the active `Theme` object), `availableThemes` (readonly list of registered theme names), `setTheme(name: string)` (applies and persists), and `osPrefersDark` (reactive boolean)
- [ ] R-003.2: `setTheme()` calls `applyTheme()` and persists the selection via `theme-persistence.ts`; CSS updates without component re-renders
- [ ] R-003.3: `availableThemes` is populated via auto-discovery using `import.meta.glob` on the `src/core/theme/themes/*/` directory
- [ ] R-003.4: The composable is a singleton — multiple calls to `useTheme()` return the same reactive state

### US-004: Ink-Pixel Dark theme definition
**As a** user,
**I want** Claudius to launch with the Ink-Pixel Dark theme applied,
**So that** the app has a cohesive warm retro-pixel aesthetic from day one.

**Acceptance Criteria:**
- [ ] R-004.1: An Ink-Pixel Dark theme object exists at `src/core/theme/themes/ink-pixel/theme.ts` implementing the `Theme` interface with all values matching the prior project's design system doc (primary `hsl(30, 26%, 44%)`, accent `hsl(28, 53%, 54%)`, base `hsl(25, 20%, 4%)`, etc.)
- [ ] R-004.2: The theme specifies fonts: heading = `'Press Start 2P', cursive`, body = `'Silkscreen', sans-serif`, mono = `monospace`
- [ ] R-004.3: The theme sets `radius: 0` (all sharp corners) and `mode: 'dark'` with `modeCounterpart: 'ink-pixel-light'`
- [ ] R-004.4: The theme is registered as the default theme (applied when no user preference exists and OS prefers dark, or as the global fallback)
- [ ] R-004.5: A `fonts.ts` file at `src/core/theme/themes/ink-pixel/fonts.ts` exports the Google Fonts import URL for Press Start 2P and Silkscreen

### US-005: Font loading
**As a** user,
**I want** the pixel fonts (Press Start 2P, Silkscreen) to load reliably,
**So that** text renders in the intended style without flashing system fonts.

**Acceptance Criteria:**
- [ ] R-005.1: Google Fonts stylesheet links for Press Start 2P and Silkscreen (regular 400 + bold 700) are injected into `index.html` or dynamically loaded by the theme engine at startup
- [ ] R-005.2: Font preconnect hints (`fonts.googleapis.com`, `fonts.gstatic.com`) are present in `index.html` for faster font loading
- [ ] R-005.3: The `--font-heading`, `--font-body`, and `--font-mono` CSS custom properties are set by `applyTheme()` from the theme's `fonts` object
- [ ] R-005.4: Body text uses `--font-body` (Silkscreen), headings use `--font-heading` (Press Start 2P), code/technical content uses `--font-mono`
- [ ] R-005.5: A fallback font stack is specified in each font property so the UI remains usable if Google Fonts is unreachable (Tauri app may be offline)

### US-006: Token migration — CSS variable rename
**As a** developer,
**I want** all old Claudius CSS variable names replaced with the Ink-Pixel token vocabulary,
**So that** the codebase uses a single consistent design language.

**Acceptance Criteria:**
- [ ] R-006.1: `main.css` no longer contains any hardcoded `:root` color definitions; the theme engine is the sole source of color/font/radius/shadow tokens
- [ ] R-006.2: `main.css` retains non-theme layout tokens that are app-specific (e.g., `--content-max-width`, `--header-height`, `--session-bar-height`, `--sidebar-width`, `--sidebar-min-width`, `--sidebar-max-width`, `--tree-indent`, `--input-min-height`, `--input-max-height`) as these are structural, not thematic
- [ ] R-006.3: The following token renames are applied across all 22 Vue component files and `main.css`:

| Old Token | New Token |
|-----------|-----------|
| `--color-bg-primary` | `--base` |
| `--color-bg-secondary` | `--surface` |
| `--color-bg-tertiary` | `--surface-hover` |
| `--color-text-primary` | `--text-default` |
| `--color-text-secondary` | `--text-secondary` |
| `--color-text-muted` | `--text-muted` |
| `--color-border` | `--stroke` |
| `--color-accent-blue` | `--info` |
| `--color-accent-green` | `--success` |
| `--color-accent-red` | `--danger` |
| `--color-accent-orange` | `--warning` |
| `--color-accent-purple` | `--accent` |
| `--color-accent-yellow` | `--warning` (or new `--accent-yellow` if distinct usage) |
| `--color-accent-teal` | `--success` (or new `--accent-teal` if distinct usage) |
| `--color-user-bubble` | `--user-bubble` (app-specific, set in theme or `main.css`) |
| `--color-assistant-bubble` | `--assistant-bubble` (app-specific, set in theme or `main.css`) |
| `--font-sans` | `--font-body` |
| `--font-mono` | `--font-mono` (unchanged) |
| `--font-size-base` | keep as layout token or replace with type scale classes |
| `--radius-sm` | `--radius-sm` (now derived from theme radius) |
| `--radius-md` | `--radius` (base radius) |
| `--radius-lg` | `--radius-lg` (derived) |
| `--radius-pill` | `--radius-full` (derived) |
| `--sidebar-bg` | use `--surface` directly |
| `--sidebar-border` | use `--stroke` directly |

- [ ] R-006.4: No component references any `--color-*` prefixed token after migration
- [ ] R-006.5: The app compiles and renders without CSS errors or missing variable warnings after the migration

### US-007: Type scale and typography utility classes
**As a** developer,
**I want** a set of typography utility classes matching the prior project's type scale,
**So that** components use consistent text sizing without hardcoded pixel values.

**Acceptance Criteria:**
- [ ] R-007.1: A `typography.css` (or equivalent in `main.css`) defines utility classes `.type-h1` through `.type-h6`, `.type-body`, `.type-small`, `.type-caption`, and `.type-mono` with sizes, weights, letter-spacing, and line-heights matching the prior project's design system type scale
- [ ] R-007.2: Heading classes use `--font-heading`, body classes use `--font-body`, mono class uses `--font-mono`
- [ ] R-007.3: The old `--font-size-base`, `--font-size-sm`, `--font-size-xs`, `--font-size-code` tokens are either mapped to type scale classes or kept as layout tokens if components use them for non-text sizing

## Out of Scope

- Light theme implementation (the `ink-pixel-light` counterpart is defined as a `modeCounterpart` string only — no theme object)
- Theme settings UI / theme picker component (only the `useTheme()` composable hook is delivered)
- Tailwind CSS integration (Claudius uses scoped CSS with custom properties, not Tailwind utilities)
- Rust backend changes (the theme system is entirely frontend)
- Animation/transition system redesign (existing `--transition-fast` and `--transition-normal` carry forward as theme tokens, plus `--transition-slow` is added)
- Reduced motion media query implementation (add the `@media (prefers-reduced-motion)` rule but detailed component-by-component audit is deferred)
- Skeleton loading / shimmer animation patterns
- Component-level visual redesign (components get new tokens, not new layouts)

## Dependencies

- **Google Fonts CDN** — Press Start 2P and Silkscreen font files (external network dependency; fallback fonts required for offline use)
- **Vite `import.meta.glob`** — Used for theme auto-discovery; already available in the Vite build pipeline
- **`localStorage` API** — Theme persistence; available in Tauri webview
- **Prior project design system doc** (`C:\projects\prior-project\docs\design-system.md`): Canonical reference for token names, derivation logic, and Ink-Pixel values
- **Prior project playground** (`C:\projects\prior-project\docs\playground\ink-pixel-theme.html`): Complete CSS token reference with all computed values

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Prior project Design System | `C:\projects\prior-project\docs\design-system.md` | Canonical theme architecture, token tables, type scale, component patterns (the source being ported) |
| Prior project Ink-Pixel Playground | `C:\projects\prior-project\docs\playground\ink-pixel-theme.html` | Complete CSS with all computed token values, font loading, layout examples |
| Current Claudius Styles | `src/assets/styles/main.css` | The 67 hardcoded CSS variables being replaced; defines current token vocabulary |
| Claudius Coding Standards | `docs/standards.md` | File placement rules (`src/core/theme/`), naming conventions, barrel exports |
| Project & Session UX | `docs/ux/project-session-ux.md` | Section 7 visual design references current token names — will need updating post-migration |
| Accessibility Standards | `docs/standards/accessibility.md` | Color contrast, focus ring, and reduced motion requirements that theme tokens must satisfy |
| Web Portability ADR | `docs/adr/009-web-portability.md` | Theme engine must work in both Tauri webview and potential web deployment |
| Sidebar V2 Layer 0 Spec | `docs/specs/20260313-sidebar-v2-layer0-groups/requirements.md` | Sibling spec — new sidebar components should consume new token names from the start |

## Open Questions (Resolved)

- [x] **OQ-001: Domain-specific accent colors.** Extend with app-specific tokens alongside Ink-Pixel's base set. A UI design agent selected complementary colors that harmonize with the warm brown/copper palette:
  - **Model:** `hsl(270, 45%, 62%)` — warm desaturated purple (AI/intelligence)
  - **Branch:** `hsl(185, 50%, 52%)` — warm teal-cyan (version control)
  - **Teal:** `hsl(165, 45%, 48%)` — secondary success (distinct from success green)
  - **Highlight:** `hsl(48, 55%, 55%)` — gold (attention, distinct from warning amber)
  Each has bg (~12% lightness) and border (~25% lightness) variants. The set forms a split-complementary + analogous arrangement around the warm brown anchor.

- [x] **OQ-002: Rip-and-replace.** Clean cut, no aliases. All components updated in one pass.

- [x] **OQ-003: Press Start 2P for h1-h3 only, Silkscreen for h4-h6.** Adjust as needed during implementation.

- [x] **OQ-004: Derive chat bubble tokens from theme.** User bubble = primary hue at low lightness, assistant bubble = transparent.

- [x] **OQ-005: Rip out `--font-size-*` vars completely.** Fresh start with type scale classes only. All components migrated to the new type scale system.

## Review

_Not yet reviewed. Run `/spec-review design-system-ink-pixel` to analyze this document against the codebase._
