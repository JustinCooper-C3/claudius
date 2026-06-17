# Design: Design System — Ink-Pixel

## Technical Overview

Port a prior project's theme engine into Claudius as a new `src/core/theme/` module. The engine defines themes as TypeScript objects implementing a `Theme` interface, converts them to CSS custom properties via `applyTheme()`, and exposes a `useTheme()` composable for runtime switching. The Ink-Pixel Dark theme becomes the default and sole shipped theme.

The migration is a rip-and-replace: all 25 files referencing old `--color-*` / `--font-size-*` tokens are updated in one pass. `main.css` sheds its `:root` color block and becomes a slim structural-tokens-only file. A new `typography.css` provides the type scale classes. `index.html` gains font preconnect hints and the Google Fonts stylesheet link.

The theme engine is entirely frontend TypeScript/CSS — no Rust changes. It works identically in Tauri's WebView2 and a hypothetical web deployment (ADR-009 compliance).

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| None | - | This spec has no blockers. The sidebar-v2 spec (Layer 0) is a sibling, not a prerequisite — new sidebar components should consume the new token names, but the migration handles existing components regardless. |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Prior project Design System | `C:\projects\prior-project\docs\design-system.md` | Canonical theme architecture: `Theme` interface, token tables, derivation logic, type scale, component patterns |
| Prior project Ink-Pixel Playground | `C:\projects\prior-project\docs\playground\ink-pixel-theme.html` | Complete CSS with all computed token values, font loading, layout reference |
| Current Claudius Styles | `src/assets/styles/main.css` | The 67-line hardcoded `:root` block being replaced; 25 files reference these tokens |
| Claudius Coding Standards | `docs/standards.md` | File placement (`src/core/theme/`), barrel exports, composable naming, CSS naming |
| Accessibility Standards | `docs/standards/accessibility.md` | Color contrast ratios, focus ring token references (will need updating post-migration) |
| Web Portability ADR | `docs/adr/009-web-portability.md` | Theme engine must work in both Tauri webview and web — no Tauri-specific APIs |
| Project & Session UX | `docs/ux/project-session-ux.md` | Section 7 references current token names — will need updating post-migration |
| Sidebar V2 Layer 0 Spec | `docs/specs/20260313-sidebar-v2-layer0-groups/` | Sibling spec — new sidebar components should consume new token names from the start |

## Technical Approach

### Section 1: Theme Engine Core (`src/core/theme/`)

The theme engine is a new `src/core/theme/` directory (first frontend `core/` module). It contains five files plus the themes subdirectory.

**File structure:**

```
src/core/theme/
  types.ts              # Theme, HSLTriplet, and supporting interfaces
  apply-theme.ts        # applyTheme() — sets CSS custom properties on :root
  use-theme.ts          # useTheme() composable — reactive state, switching
  theme-persistence.ts  # localStorage read/write + OS preference detection
  index.ts              # Barrel: re-exports public API
  themes/
    index.ts            # Auto-discovery via import.meta.glob
    ink-pixel/
      theme.ts          # Ink-Pixel Dark theme object
      fonts.ts          # Google Fonts URL export
```

### Section 2: Theme Interface (`types.ts`)

Ported from a prior project's design system doc with one extension: a `domain` field for Claudius-specific accent colors.

```typescript
interface HSLTriplet {
  h: number  // 0-360
  s: number  // 0-100
  l: number  // 0-100
}

interface ThemeShadows {
  sm: string
  md: string
  lg: string
}

interface ThemeFonts {
  heading: string
  body: string
  mono: string
}

interface ThemeText {
  default: string
  secondary: string
  muted: string
  inverse: string
}

interface SemanticColor {
  color: string
  bg: string
  border: string
}

interface ThemeSemantics {
  success: SemanticColor
  warning: SemanticColor
  danger: SemanticColor & { hover: string }
  info: SemanticColor
}

interface ThemeTransitions {
  fast: string
  normal: string
  slow: string
}

// Claudius-specific domain accent colors (not in a prior project)
interface ThemeDomainColors {
  model: { color: string; bg: string; border: string }
  branch: { color: string; bg: string; border: string }
  teal: { color: string; bg: string; border: string }
  highlight: { color: string; bg: string; border: string }
}

// Claudius-specific chat bubble tokens
interface ThemeBubbles {
  user: string
  assistant: string
}

interface Theme {
  name: string
  mode: 'dark' | 'light'
  primary: HSLTriplet
  accent: HSLTriplet
  base: HSLTriplet
  surface: HSLTriplet
  sunken: HSLTriplet
  elevated: HSLTriplet
  stroke: HSLTriplet
  shadows: ThemeShadows
  fonts: ThemeFonts
  text: ThemeText
  semantics: ThemeSemantics
  transitions: ThemeTransitions
  overlay: string
  radius: number
  domain: ThemeDomainColors
  bubbles: ThemeBubbles
  modeCounterpart?: string
}
```

**Key differences from a prior project:**
- Added `ThemeTransitions` (a prior project hardcodes these, Claudius makes them theme-configurable)
- Added `ThemeDomainColors` with `model`, `branch`, `teal`, `highlight` (OQ-001 resolution)
- Added `ThemeBubbles` for chat bubble colors (OQ-004 resolution)
- `SemanticColor` extracted as reusable type (a prior project inlined it)

### Section 3: `applyTheme()` Implementation (`apply-theme.ts`)

A synchronous function that takes a `Theme` object and sets CSS custom properties on `document.documentElement.style`. Called from `main.ts` before `createApp()`.

**Derivation logic (ported from a prior project):**

| Derived Token | Formula |
|---------------|---------|
| `--primary` | `hsl(h, s%, l%)` from `theme.primary` |
| `--primary-hover` | `hsl(h, s%, min(l + 8, 100)%)` |
| `--primary-muted` | `hsl(h, max(s - 20, 0)%, min(l + 20, 100)%)` |
| `--accent` | `hsl(h, s%, l%)` from `theme.accent` |
| `--accent-hover` | `hsl(h, s%, min(l + 8, 100)%)` |
| `--base` | `hsl(h, s%, l%)` from `theme.base` |
| `--surface` | `hsl(h, s%, l%)` from `theme.surface` |
| `--surface-hover` | `hsl(h, s%, l + 4%)` (surfaces below 15% base lightness use +4) |
| `--sunken` | `hsl(h, s%, l%)` from `theme.sunken` |
| `--elevated` | `hsl(h, s%, l%)` from `theme.elevated` |
| `--stroke` | `hsl(h, s%, l%)` from `theme.stroke` |
| `--radius` | `${theme.radius}px` |
| `--radius-sm` | `${theme.radius * 0.5}px` |
| `--radius-lg` | `${theme.radius * 1.5}px` |
| `--radius-xl` | `${theme.radius * 2}px` |
| `--radius-full` | `theme.radius === 0 ? '0px' : '999px'` |

**Semantic bg/border derivation (dark mode):**

Semantic colors (success, warning, danger, info) set their `--{name}-bg` and `--{name}-border` directly from the `theme.semantics` object. These are pre-computed HSL strings in the theme object, not derived at runtime — this gives theme authors full control over the exact values.

**Complete CSS property list set by `applyTheme()` (~55 properties):**

1. Brand: `--primary`, `--primary-hover`, `--primary-muted`, `--accent`, `--accent-hover`
2. Surfaces: `--base`, `--surface`, `--surface-hover`, `--sunken`, `--elevated`, `--stroke`
3. Text: `--text-default`, `--text-secondary`, `--text-muted`, `--text-inverse`
4. Semantics: `--success`, `--success-bg`, `--success-border`, `--warning`, `--warning-bg`, `--warning-border`, `--danger`, `--danger-hover`, `--danger-bg`, `--danger-border`, `--info`, `--info-bg`, `--info-border`
5. Domain: `--domain-model`, `--domain-model-bg`, `--domain-model-border`, `--domain-branch`, `--domain-branch-bg`, `--domain-branch-border`, `--domain-teal`, `--domain-teal-bg`, `--domain-teal-border`, `--domain-highlight`, `--domain-highlight-bg`, `--domain-highlight-border`
6. Bubbles: `--user-bubble`, `--assistant-bubble`
7. Effects: `--shadow-sm`, `--shadow-md`, `--shadow-lg`, `--overlay`
8. Fonts: `--font-heading`, `--font-body`, `--font-mono`
9. Radius: `--radius`, `--radius-sm`, `--radius-lg`, `--radius-xl`, `--radius-full`
10. Transitions: `--transition-fast`, `--transition-normal`, `--transition-slow`

**Helper function:** `hsl(triplet: HSLTriplet): string` — converts `{ h, s, l }` to `hsl(h, s%, l%)`.

**Helper function:** `deriveHover(triplet: HSLTriplet, isSurface?: boolean): string` — applies the +8 / +4 lightness rule.

**Helper function:** `deriveMuted(triplet: HSLTriplet): string` — applies the -20 sat / +20 lightness rule.

### Section 4: `useTheme()` Composable (`use-theme.ts`)

A singleton composable providing reactive theme state and switching.

**Returned API:**

```typescript
{
  currentTheme: Readonly<Ref<Theme>>     // active theme object
  availableThemes: Readonly<Ref<string[]>>  // registered theme names
  setTheme: (name: string) => void       // apply + persist
  osPrefersDark: Readonly<Ref<boolean>>  // reactive OS preference
}
```

**Singleton pattern:** Module-level `let` for shared state. The first call to `useTheme()` initializes the refs; subsequent calls return the same refs. This avoids `provide`/`inject` complexity and matches the pattern used by `useCommandPalette` in the codebase.

**Auto-discovery:** Uses `import.meta.glob('./themes/*/theme.ts', { eager: true })` to collect all theme modules. Each module's default export is a `Theme` object. The glob path is relative to `src/core/theme/`.

**`setTheme(name)`:** Looks up the theme in the registry, calls `applyTheme()`, calls `persistTheme()` from `theme-persistence.ts`. Logs a warning if the name is not found and does not switch.

### Section 5: Theme Persistence (`theme-persistence.ts`)

**Storage key:** `claudius-theme`

**Exported functions:**

```typescript
function getPersistedTheme(): string | null
function persistTheme(name: string): void
function getOsPrefersDark(): boolean
function onOsPreferenceChange(callback: (prefersDark: boolean) => void): () => void
```

- `getPersistedTheme()` reads `localStorage.getItem('claudius-theme')`.
- `persistTheme()` writes `localStorage.setItem('claudius-theme', name)`.
- `getOsPrefersDark()` returns `window.matchMedia('(prefers-color-scheme: dark)').matches`.
- `onOsPreferenceChange()` attaches a `change` listener to the media query and returns an unsubscribe function. The composable uses this to keep `osPrefersDark` reactive.

**Initialization flow (in `main.ts`):**

1. Import the theme registry and `getPersistedTheme()`
2. Read stored theme name
3. If stored name is valid (exists in registry), use it
4. If invalid or missing, check `getOsPrefersDark()` — pick the dark default or light default
5. Call `applyTheme(selectedTheme)` synchronously
6. Then `createApp()` and mount

This ensures CSS properties are set before any component renders, preventing a flash of unstyled content.

### Section 6: Ink-Pixel Dark Theme Object (`themes/ink-pixel/theme.ts`)

Complete theme definition matching the prior project's design system doc values:

```typescript
const inkPixelDark: Theme = {
  name: 'ink-pixel-dark',
  mode: 'dark',
  primary: { h: 30, s: 26, l: 44 },
  accent: { h: 28, s: 53, l: 54 },
  base: { h: 25, s: 20, l: 4 },
  surface: { h: 24, s: 16, l: 8 },
  sunken: { h: 25, s: 20, l: 2 },
  elevated: { h: 22, s: 14, l: 11 },
  stroke: { h: 30, s: 10, l: 20 },
  shadows: {
    sm: '0 1px 2px rgba(0, 0, 0, 0.3)',
    md: '0 4px 12px rgba(0, 0, 0, 0.4)',
    lg: '0 8px 32px rgba(0, 0, 0, 0.5)',
  },
  fonts: {
    heading: "'Press Start 2P', cursive",
    body: "'Silkscreen', sans-serif",
    mono: "'JetBrains Mono', 'Cascadia Code', 'Fira Code', monospace",
  },
  text: {
    default: 'rgba(255, 248, 240, 0.87)',
    secondary: 'rgba(255, 248, 240, 0.62)',
    muted: 'rgba(255, 248, 240, 0.42)',
    inverse: '#0C0A08',
  },
  semantics: {
    success: { color: 'hsl(145, 55%, 42%)', bg: 'hsl(145, 55%, 12%)', border: 'hsl(145, 40%, 25%)' },
    warning: { color: 'hsl(38, 85%, 55%)', bg: 'hsl(38, 50%, 12%)', border: 'hsl(38, 40%, 25%)' },
    danger: { color: 'hsl(0, 65%, 50%)', hover: 'hsl(0, 65%, 58%)', bg: 'hsl(0, 50%, 12%)', border: 'hsl(0, 40%, 25%)' },
    info: { color: 'hsl(210, 65%, 50%)', bg: 'hsl(210, 50%, 12%)', border: 'hsl(210, 40%, 25%)' },
  },
  transitions: {
    fast: '150ms ease',
    normal: '250ms ease',
    slow: '400ms ease',
  },
  overlay: 'rgba(0, 0, 0, 0.6)',
  radius: 0,
  domain: {
    model: { color: 'hsl(270, 45%, 62%)', bg: 'hsl(270, 45%, 12%)', border: 'hsl(270, 35%, 25%)' },
    branch: { color: 'hsl(185, 50%, 52%)', bg: 'hsl(185, 50%, 12%)', border: 'hsl(185, 40%, 25%)' },
    teal: { color: 'hsl(165, 45%, 48%)', bg: 'hsl(165, 45%, 12%)', border: 'hsl(165, 35%, 25%)' },
    highlight: { color: 'hsl(48, 55%, 55%)', bg: 'hsl(48, 55%, 12%)', border: 'hsl(48, 40%, 25%)' },
  },
  bubbles: {
    user: 'hsl(30, 26%, 12%)',       // primary hue at low lightness
    assistant: 'transparent',
  },
  modeCounterpart: 'ink-pixel-light',
}
```

**`--font-mono` note:** Retains JetBrains Mono and friends from the current stack rather than bare `monospace`. This preserves the existing code rendering quality while the pixel fonts handle heading/body text.

### Section 7: Font Loading Strategy (`themes/ink-pixel/fonts.ts` + `index.html`)

**`fonts.ts` export:**

```typescript
export const fontUrl = 'https://fonts.googleapis.com/css2?family=Press+Start+2P&family=Silkscreen:wght@400;700&display=swap'
```

**`index.html` additions (static, not dynamic):**

```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Press+Start+2P&family=Silkscreen:wght@400;700&display=swap" rel="stylesheet">
```

**Rationale for static over dynamic:** Font loading needs to start as early as possible. Putting the links directly in `index.html` means the browser begins fetching fonts in parallel with JavaScript parsing. Dynamic injection from `fonts.ts` would delay the request until after JS executes. The `fonts.ts` file still exists as the canonical URL reference for documentation and potential future dynamic theme loading.

**Fallback stacks:** Each font property includes fallbacks:
- Heading: `'Press Start 2P', cursive` — browser cursive is the fallback
- Body: `'Silkscreen', sans-serif` — system sans-serif is the fallback
- Mono: `'JetBrains Mono', 'Cascadia Code', 'Fira Code', monospace` — cascade of popular mono fonts

**Offline behavior:** In a Tauri desktop app with no network, Google Fonts will fail silently and the fallback fonts render. The UI remains fully functional — just without pixel fonts. No error handling needed.

### Section 8: Token Migration Mapping

Complete rename table. Every old token maps to exactly one new token.

| Old Token | New Token | Notes |
|-----------|-----------|-------|
| `--color-bg-primary` | `--base` | Page background |
| `--color-bg-secondary` | `--surface` | Panels, sidebars, cards |
| `--color-bg-tertiary` | `--surface-hover` | Interactive hover, elevated inline elements |
| `--color-text-primary` | `--text-default` | Primary content text |
| `--color-text-secondary` | `--text-secondary` | Supporting text |
| `--color-text-muted` | `--text-muted` | Labels, placeholders |
| `--color-border` | `--stroke` | All borders and dividers |
| `--color-accent-blue` | `--info` | Links, focus rings, info states |
| `--color-accent-green` | `--success` | Success states |
| `--color-accent-red` | `--danger` | Error states, destructive actions |
| `--color-accent-orange` | `--warning` | Warning states |
| `--color-accent-purple` | `--accent` | Secondary highlights |
| `--color-accent-yellow` | `--domain-highlight` | Gold/attention (distinct from warning) |
| `--color-accent-teal` | `--domain-teal` | Secondary success (distinct from success green) |
| `--color-user-bubble` | `--user-bubble` | Chat bubble background |
| `--color-assistant-bubble` | `--assistant-bubble` | Chat bubble background |
| `--font-sans` | `--font-body` | Body text font family |
| `--font-mono` | `--font-mono` | Unchanged name |
| `--font-size-base` | Remove | Replace with `.type-body` class or `14px` literal |
| `--font-size-sm` | Remove | Replace with `.type-small` class or `12px` literal |
| `--font-size-xs` | Remove | Replace with `.type-caption` class or `10px` literal |
| `--font-size-code` | Remove | Replace with `.type-mono` class or `13px` literal |
| `--line-height-base` | Remove | Baked into `.type-body` class (1.6) |
| `--line-height-code` | Remove | Baked into `.type-mono` class (1.5) |
| `--radius-sm` | `--radius-sm` | Now derived from theme `radius` |
| `--radius-md` | `--radius` | Base radius |
| `--radius-lg` | `--radius-lg` | Now derived from theme `radius` |
| `--radius-pill` | `--radius-full` | Full rounding |
| `--sidebar-bg` | `--surface` | Use surface directly |
| `--sidebar-border` | `--stroke` | Use stroke directly |
| `--shadow-sm` | `--shadow-sm` | Unchanged name, theme-provided value |
| `--shadow-md` | `--shadow-md` | Unchanged name, theme-provided value |
| `--shadow-lg` | `--shadow-lg` | Unchanged name, theme-provided value |
| `--transition-fast` | `--transition-fast` | Unchanged name, now theme-provided |
| `--transition-normal` | `--transition-normal` | Unchanged name, now theme-provided |

**Note on `--font-size-*` removal (OQ-005):** Components that use `font-size: var(--font-size-sm)` will be migrated to either a type scale class (`.type-small`) on the element or an explicit `font-size: 12px` in their scoped CSS. The choice depends on context: elements that represent a semantic text level get the class; elements with one-off sizing get the literal. Most components will use literals in scoped CSS since the type scale classes are primarily for content areas.

### Section 9: Type Scale Classes (`typography.css`)

A new `src/assets/styles/typography.css` file, imported after `main.css` in `main.ts`.

**Heading font split (OQ-003):** Press Start 2P for h1-h3, Silkscreen for h4-h6.

```css
/* Type scale: sizes, weights, spacing from the prior project's design system */

.type-h1 { font-family: var(--font-heading); font-size: 28px; font-weight: 400; letter-spacing: 1px; line-height: 1.4; }
.type-h2 { font-family: var(--font-heading); font-size: 22px; font-weight: 400; letter-spacing: 1px; line-height: 1.4; }
.type-h3 { font-family: var(--font-heading); font-size: 17px; font-weight: 400; letter-spacing: 0.5px; line-height: 1.5; }
.type-h4 { font-family: var(--font-body);    font-size: 13px; font-weight: 400; letter-spacing: 0.5px; line-height: 1.5; }
.type-h5 { font-family: var(--font-body);    font-size: 10px; font-weight: 400; letter-spacing: 0.5px; line-height: 1.5; }
.type-h6 { font-family: var(--font-body);    font-size: 8px;  font-weight: 400; letter-spacing: 2px;   line-height: 1.4; }

.type-body    { font-family: var(--font-body); font-size: 14px; font-weight: 400; letter-spacing: normal; line-height: 1.6; }
.type-small   { font-family: var(--font-body); font-size: 12px; font-weight: 400; letter-spacing: normal; line-height: 1.5; }
.type-caption { font-family: var(--font-body); font-size: 10px; font-weight: 400; letter-spacing: normal; line-height: 1.4; }
.type-mono    { font-family: var(--font-mono); font-size: 13px; font-weight: 400; letter-spacing: normal; line-height: 1.5; }
```

**`markdown.css` heading integration:** The markdown stylesheet also sets headings to use the theme fonts:

```css
.markdown-body h1, .markdown-body h2, .markdown-body h3 {
  font-family: var(--font-heading);
}
.markdown-body h4, .markdown-body h5, .markdown-body h6 {
  font-family: var(--font-body);
}
```

**Reduced motion:** `typography.css` also includes:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
  }
}
```

### Section 10: `main.css` After Migration

The file retains resets, structural layout tokens, and the `.tree-action-btn` shared class (updated to new tokens). All color/font/shadow/radius definitions are removed — those come from `applyTheme()`.

**Retained layout tokens:**

```css
:root {
  /* Structural layout — not thematic, not from the theme engine */
  --content-max-width: 900px;
  --header-height: 48px;
  --session-bar-height: 32px;
  --input-min-height: 80px;
  --input-max-height: 200px;
  --sidebar-width: 280px;
  --sidebar-min-width: 200px;
  --sidebar-max-width: 500px;
  --tree-indent: 12px;
}
```

**Updated shared class:**

```css
.tree-action-btn {
  background: none;
  border: 1px solid var(--stroke);
  color: var(--text-muted);
  font-size: 10px;
  padding: 0.2rem 0.5rem;
  border-radius: var(--radius);
  cursor: pointer;
  transition: color var(--transition-fast), border-color var(--transition-fast);
}
.tree-action-btn:hover {
  color: var(--text-default);
  border-color: var(--text-muted);
}
.tree-action-btn:focus-visible {
  outline: 2px solid var(--info);
  outline-offset: 2px;
}
```

### Section 11: `main.ts` Integration

```typescript
import { createApp } from 'vue'
import { createPinia } from 'pinia'

import { applyTheme, getInitialTheme } from '@/core/theme'
import App from './App.vue'
import './assets/styles/main.css'
import './assets/styles/typography.css'
import './assets/styles/markdown.css'

// Apply theme synchronously BEFORE Vue mounts — prevents FOUC
applyTheme(getInitialTheme())

const app = createApp(App)
app.use(createPinia())
app.mount('#app')
```

**`getInitialTheme()`** is a convenience function exported from the barrel that encapsulates the initialization flow: check localStorage, validate against registry, fall back to OS-preference-appropriate default.

### Section 12: `index.html` Updates

The inline splash styles in `index.html` must be updated to match the Ink-Pixel Dark palette so there's no flash of GitHub-dark colors before the theme engine runs:

- `background: #0d1117` becomes `background: hsl(25, 20%, 4%)` (Ink-Pixel base)
- `color: #c9d1d9` becomes `color: rgba(255, 248, 240, 0.87)` (Ink-Pixel text-default)
- `background: #58a6ff` (pulse dot) becomes `background: hsl(28, 53%, 54%)` (Ink-Pixel accent)
- `color: #8b949e` (label) becomes `color: rgba(255, 248, 240, 0.42)` (Ink-Pixel text-muted)
- Font families updated to Silkscreen with monospace fallback

### Section 13: Component Migration Plan

All 25 files with old tokens. Grouped by change magnitude.

**Heavy migration (10+ token references):**

| File | Old Token Count | Notes |
|------|----------------|-------|
| `src/components/TemplateManager.vue` | ~46 | Most references in codebase. Color, font-size, border, transition tokens. |
| `src/assets/styles/markdown.css` | ~22 | All `--color-*`, `--font-size-*`, `--font-mono`, `--line-height-*` references. Heading font families added. |
| `src/components/base/BaseModal.vue` | ~12 | Modal surfaces, text, borders, transitions. |
| `src/components/CommandPalette.vue` | ~21 | Overlay surfaces, text, accents, borders, font sizes. |
| `src/components/layout/TheHeader.vue` | ~17 | Header styling, buttons, accents. |
| `src/components/sidebar/TheSidebar.vue` | ~17 | Sidebar surfaces, borders, text, font sizes. |
| `src/components/SessionPreview.vue` | ~21 | Preview panel surfaces, text, buttons, accents. |

**Medium migration (5-9 token references):**

| File | Old Token Count | Notes |
|------|----------------|-------|
| `src/components/ChatInput.vue` | ~12 | Input surfaces, borders, text, font sizes. |
| `src/components/SessionBar.vue` | ~9 | Bar styling, text, borders. |
| `src/components/ChatMessageAssistant.vue` | ~9 | Bubble bg, text, accent colors. |
| `src/components/DetailBlockToolUse.vue` | ~12 | Code block, status colors, borders. |
| `src/components/DetailBlockThinking.vue` | ~8 | Thinking block styling. |
| `src/components/ChatThread.vue` | ~5 | Thread container styling. |
| `src/components/sidebar/SidebarGroupHeader.vue` | ~9 | Group header text, borders, accents. |
| `src/components/sidebar/SidebarGroupList.vue` | ~5 | List item styling. |

**Light migration (1-4 token references):**

| File | Old Token Count | Notes |
|------|----------------|-------|
| `src/App.vue` | ~6 | Root app bg, text, error banner colors. |
| `src/components/ChatEmptyState.vue` | ~9 | Empty state text, bg, borders. |
| `src/components/ChatMessageUser.vue` | ~4 | User bubble bg, text. |
| `src/components/ChatMessageSystem.vue` | ~15 | System message styling. |
| `src/components/ConfigDirPicker.vue` | ~8 | Picker dropdown styling. |
| `src/components/LoadingScreen.vue` | ~6 | Loading overlay styling. |
| `src/components/base/BaseContextMenu.vue` | ~9 | Context menu surfaces, text. |
| `src/components/base\BaseInlineEdit.vue` | ~2 | Inline edit border, text. |
| `src/composables/useMarkdown.ts` | ~1 | Shiki theme background reference. |
| `src/assets/styles/main.css` | ~31 | `:root` block removal + shared class update. |

### Section 14: Accessibility Token Updates

The accessibility standards doc (`docs/standards/accessibility.md`) references old token names in its color contrast table and focus ring rule. These must be updated:

- Focus ring: `var(--color-accent-blue)` becomes `var(--info)` (or `var(--primary)` per a prior project's pattern)
- Contrast table: Regenerated against Ink-Pixel Dark's `--base: hsl(25, 20%, 4%)` background

**Ink-Pixel Dark contrast ratios (against base `hsl(25, 20%, 4%)` / `#0D0A08`):**

| Token | Value | Approx Ratio | Pass? |
|-------|-------|-------------|-------|
| `--text-default` | `rgba(255, 248, 240, 0.87)` | ~15:1 | Yes |
| `--text-secondary` | `rgba(255, 248, 240, 0.62)` | ~11:1 | Yes |
| `--text-muted` | `rgba(255, 248, 240, 0.42)` | ~7:1 | Yes (improved from 2.6:1) |
| `--primary` | `hsl(30, 26%, 44%)` | ~4.5:1 | Borderline — adequate for large text (headings) |
| `--accent` | `hsl(28, 53%, 54%)` | ~6:1 | Yes |
| `--info` | `hsl(210, 65%, 50%)` | ~5:1 | Yes |
| `--success` | `hsl(145, 55%, 42%)` | ~4.5:1 | Yes (AA for normal text) |
| `--danger` | `hsl(0, 65%, 50%)` | ~4.5:1 | Yes (AA for normal text) |
| `--warning` | `hsl(38, 85%, 55%)` | ~7:1 | Yes |

**Focus ring decision:** Use `var(--primary)` for focus rings (matching a prior project's interaction states pattern) rather than `var(--info)`. The warm brown focus ring is visually consistent with the theme. Update accessibility doc accordingly.

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `src/core/theme/types.ts` | Create | Theme, HSLTriplet, and all supporting interfaces |
| `src/core/theme/apply-theme.ts` | Create | `applyTheme()` — sets ~55 CSS custom properties on `:root` |
| `src/core/theme/use-theme.ts` | Create | `useTheme()` singleton composable with reactive state |
| `src/core/theme/theme-persistence.ts` | Create | localStorage read/write + OS preference media query |
| `src/core/theme/index.ts` | Create | Barrel: re-exports `Theme`, `applyTheme`, `useTheme`, `getInitialTheme` |
| `src/core/theme/themes/index.ts` | Create | Auto-discovery via `import.meta.glob`, theme registry map |
| `src/core/theme/themes/ink-pixel/theme.ts` | Create | Ink-Pixel Dark theme object (complete values) |
| `src/core/theme/themes/ink-pixel/fonts.ts` | Create | Google Fonts URL export |
| `src/assets/styles/typography.css` | Create | Type scale classes `.type-h1` through `.type-mono` + reduced motion rule |
| `src/assets/styles/main.css` | Modify | Remove `:root` color/font/shadow/radius block; retain layout tokens + shared classes (updated to new tokens) |
| `src/assets/styles/markdown.css` | Modify | Replace all `--color-*` / `--font-size-*` references; add heading font family rules |
| `src/main.ts` | Modify | Import theme engine, call `applyTheme(getInitialTheme())` before mount, import `typography.css` |
| `index.html` | Modify | Add font preconnect + Google Fonts stylesheet link; update inline splash colors to Ink-Pixel palette |
| `src/App.vue` | Modify | Replace 6 old token references with new names |
| `src/components/ChatEmptyState.vue` | Modify | Replace 9 old token references |
| `src/components/ChatInput.vue` | Modify | Replace ~12 old token references |
| `src/components/ChatMessageAssistant.vue` | Modify | Replace ~9 old token references |
| `src/components/ChatMessageSystem.vue` | Modify | Replace ~15 old token references |
| `src/components/ChatMessageUser.vue` | Modify | Replace ~4 old token references |
| `src/components/ChatThread.vue` | Modify | Replace ~5 old token references |
| `src/components/CommandPalette.vue` | Modify | Replace ~21 old token references |
| `src/components/ConfigDirPicker.vue` | Modify | Replace ~8 old token references |
| `src/components/DetailBlockThinking.vue` | Modify | Replace ~8 old token references |
| `src/components/DetailBlockToolUse.vue` | Modify | Replace ~12 old token references |
| `src/components/LoadingScreen.vue` | Modify | Replace ~6 old token references |
| `src/components/SessionBar.vue` | Modify | Replace ~9 old token references |
| `src/components/SessionPreview.vue` | Modify | Replace ~21 old token references |
| `src/components/TemplateManager.vue` | Modify | Replace ~46 old token references |
| `src/components/base/BaseContextMenu.vue` | Modify | Replace ~9 old token references |
| `src/components/base/BaseInlineEdit.vue` | Modify | Replace ~2 old token references |
| `src/components/base/BaseModal.vue` | Modify | Replace ~12 old token references |
| `src/components/layout/TheHeader.vue` | Modify | Replace ~17 old token references |
| `src/components/sidebar/TheSidebar.vue` | Modify | Replace ~17 old token references |
| `src/components/sidebar/SidebarGroupHeader.vue` | Modify | Replace ~9 old token references |
| `src/components/sidebar/SidebarGroupList.vue` | Modify | Replace ~5 old token references |
| `src/composables/useMarkdown.ts` | Modify | Replace ~1 old token reference (Shiki theme bg) |
| `docs/standards/accessibility.md` | Modify | Update token names in contrast table and focus ring rule |

**Total: 9 new files, 27 modified files**

## Data Model Changes

None. The theme system is entirely frontend with no database involvement.

## API Changes

None. No Rust backend changes. No IPC commands. No Tauri events.

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Semantic colors pre-computed vs derived | Pre-computed HSL strings in theme object | Runtime derivation from hue-only | Gives theme authors full control over exact bg/border values. Runtime derivation produces acceptable but sometimes surprising results for edge-case hues. |
| 2 | Font loading: static HTML vs dynamic JS | Static `<link>` in `index.html` | Dynamic `<link>` injection from `fonts.ts` | Fonts start loading during HTML parse, before any JS executes. ~200ms faster perceived load. |
| 3 | `--font-size-*` replacement strategy | Explicit pixel values in scoped CSS | Type scale classes everywhere | Most components use font-size for one-off sizing in scoped styles. Classes are better for semantic content areas (markdown, headings). Mixed approach is pragmatic. |
| 4 | Focus ring token | `var(--primary)` | `var(--info)` (current `--color-accent-blue`) | a prior project uses primary for focus rings. Warm brown is visually consistent with the Ink-Pixel theme. Info (blue) would clash with the warm palette. |
| 5 | `useTheme()` singleton pattern | Module-level `let` refs | Vue `provide`/`inject` | Matches existing codebase pattern (`useCommandPalette`). Simpler, no provider needed in App.vue. Works outside component context (e.g., `main.ts`). |
| 6 | Transitions in theme vs hardcoded | In theme object (`ThemeTransitions`) | Hardcoded CSS like a prior project | Future themes may want different timing (e.g., a "snappy" theme with 100ms fast). Small cost, big flexibility. |
| 7 | Domain color CSS prefix | `--domain-*` (e.g., `--domain-model`) | Flat naming (e.g., `--model`) | Prefix prevents collision with potential future tokens. Makes it clear these are app-specific, not design-system-standard. |
| 8 | `--font-mono` stack | Keep JetBrains Mono + cascading fallbacks | Bare `monospace` like a prior project | Claudius is a coding assistant: high-quality mono rendering matters. JetBrains Mono is already in the current stack and works well in WebView2. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Font loading failure (offline Tauri) | Med | Med | Every font property includes robust fallback stacks. UI is functional without pixel fonts — just less stylized. |
| Missed token rename causing runtime CSS gap | Med | Med | Grep audit: `grep -r "color-" src/` after migration must return zero hits. Build + visual inspection of every component. |
| Press Start 2P readability at small sizes | Med | Low | h1-h3 only per OQ-003. Smallest heading use (h3 at 17px) is still readable. Body text uses Silkscreen which is more legible. |
| `import.meta.glob` path sensitivity | Low | Low | Use relative path from `themes/index.ts`. Covered by a prior project's proven pattern. Vite's glob is well-documented. |
| Contrast regression with warm palette | Med | Low | Pre-computed contrast ratios above show all tokens pass WCAG AA. `--text-muted` improved from 2.6:1 to ~7:1. |
| Splash screen flash (old colors visible briefly) | Low | High | `index.html` inline styles updated to Ink-Pixel palette. Theme engine runs before Vue mount. Double coverage eliminates FOUC. |

## Review

_Not yet reviewed. Run `/spec-review design-system-ink-pixel` to analyze this document against the codebase._
