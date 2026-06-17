# Design: Context Badge Customization

## Technical Overview

Add user-customizable badges to the sidebar rail, allowing each group (context) to display a pixelarticon SVG or custom initials instead of the auto-derived 2-letter abbreviation. The implementation spans four layers: (1) Rust `GroupRecord` schema bump v1 -> v2 with migration; (2) a new Tauri command and IPC wrapper for persisting appearance changes; (3) a new "Context Settings" modal with a searchable icon picker and live badge preview; (4) updates to `SidebarRailBadge` to render icons/initials and to `SidebarRail` to wire the settings action into the context menu.

The pixelarticons library (already installed) provides ~800 monochrome 24x24 SVGs with `fill="currentColor"`. Sharp variants (~308 icons) are filtered out at build time via `import.meta.glob`, leaving ~492 icons in the picker grid. Icons are loaded as raw SVG strings and rendered inline via `v-html`, inheriting the badge's text color automatically.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| `20260313-sidebar-v2-layer0-groups` | Complete | Provides `SidebarRailBadge.vue`, `SidebarRail.vue`, `useBrowserStore` group management, `GroupRecord` types |
| `20260314-sidebar-v2-layer1-content-panel` | In progress | Provides `BaseContextMenu` `className` support, archive removal, updated store/types |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Module boundaries, IPC patterns, Vue conventions, BEM CSS, testing rules |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA grid navigation, focus management, keyboard nav for icon picker |
| Vue Modal Pattern | `docs/patterns/vue-modal.vue` | Focus trap, teleport, transitions — base for settings modal |
| Vue Context Menu Pattern | `docs/patterns/vue-context-menu.vue` | Context menu integration pattern |
| Vue Composable Pattern | `docs/patterns/vue-composable.ts` | `use{Name}` prefix, named return object |
| Vue Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Arrow key grid navigation for icon picker |
| IPC Command Pattern | `docs/patterns/ipc-command.rs` | Thin handler pattern for `update_group_appearance` |
| IPC Wrapper Pattern | `docs/patterns/ipc-wrapper.ts` | Typed invoke wrapper for new command |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | `projects.json` schema versioning contract |
| Sidebar V2 Roadmap | `docs/roadmaps/sidebar-v2/roadmap.md` | Feature context, layer definitions |
| Layer 1 Design | `docs/specs/20260314-sidebar-v2-layer1-content-panel/design.md` | Recent design patterns, archive removal context, CSS approach |

## Technical Approach

### Section 1: Schema Migration (v1 -> v2)

The `GroupRecord` Rust struct gains two optional fields:

```rust
pub struct GroupRecord {
    pub id: String,
    pub name: String,
    pub sort_order: i32,
    pub collapsed: bool,
    #[serde(default)]
    pub icon: Option<String>,       // pixelarticon name, e.g. "algorithm"
    #[serde(default)]
    pub initials: Option<String>,   // 1-3 chars, e.g. "WK"
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: HashMap<String, serde_json::Value>,
}
```

**Migration approach:** Follow the established `migrate_v0_to_v1` pattern in `types.rs`. Add a `migrate_v1_to_v2` function that:

1. Takes a `ProjectsFile` with `version: 1`
2. Iterates all groups, setting `icon: None` and `initials: None` on each
3. Sets `version: 2`
4. Returns the updated `ProjectsFile`

The `JsonProjectRegistry::load()` method in `registry.rs` is updated to check the version:
- `version >= 2`: return as-is
- `version == 1`: run `migrate_v1_to_v2`, save migrated file, return
- `version == 0` (legacy): run `migrate_v0_to_v1` then `migrate_v1_to_v2`, save, return

The `#[serde(default)]` on both new fields means v1 JSON files can be deserialized directly into the v2 struct without error (missing fields default to `None`). The explicit migration still runs to bump the version number and persist the canonical v2 format.

**`ProjectsFile::default()` update:** Change `version: 1` to `version: 2` and `default_projects_version()` to return `2`.

### Section 2: Tauri Command — update_group_appearance

A new thin command in `src-tauri/src/commands/browser.rs`:

```rust
pub async fn update_group_appearance(
    group_id: String,
    icon: Option<String>,
    initials: Option<String>,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError>
```

**Behavior:**
1. Load registry
2. Find group by ID (error if not found)
3. If `initials` is `Some`, trim whitespace, uppercase, validate 1-3 chars (error on invalid)
4. Set `group.icon = icon`
5. Set `group.initials = initials`
6. Save registry

The command validates the initials length server-side (defense in depth) but does NOT validate the icon name against the icon list — the frontend is the source of truth for available icons.

Register the command in `lib.rs`'s `invoke_handler` array.

### Section 3: Frontend IPC + Store

**IPC wrapper** (`src/ipc/browser.ts`): Add `invokeUpdateGroupAppearance(groupId, icon, initials)` following the existing typed invoke pattern.

**TypeScript type** (`src/types/browser.ts`): Add `icon: string | null` and `initials: string | null` to the `GroupRecord` interface.

**Store action** (`src/stores/useBrowserStore.ts`): Add `updateGroupAppearance(groupId, icon, initials)` action that:
1. Optimistically updates the local `groups` array (find group, set icon + initials)
2. Calls `invokeUpdateGroupAppearance`
3. On error, rolls back by reloading from backend

**Factory update** (`src/test/factories.ts`): Update `makeGroup()` to include `icon: null` and `initials: null` defaults.

### Section 4: SidebarRailBadge Updates

The badge component gains awareness of icon and initials rendering.

**Changes to `badgeText` computed:**
```ts
const badgeText = computed(() => {
  if (props.badgeType === 'ungrouped') return '..'
  if (props.badgeType === 'add') return '+'
  if (props.group?.initials) return props.group.initials
  return props.group?.name.slice(0, 2).toUpperCase() ?? '??'
})
```

**New `badgeIcon` computed:**
```ts
const badgeIcon = computed(() => {
  if (props.badgeType !== 'group') return null
  return props.group?.icon ?? null
})
```

**Icon rendering:** When `badgeIcon` is set, the badge renders an inline SVG instead of the text span. The SVG content is resolved from a new `usePixelarticons` composable (Section 6) and rendered via `v-html`. The icon is sized at 20x20px within the 36x36 badge for comfortable padding, using `fill="currentColor"` to inherit the badge's text color.

**Template structure (group badge, simplified):**
```html
<span v-if="badgeIcon" class="sidebar-rail-badge__icon" v-html="iconSvg" />
<span v-else class="sidebar-rail-badge__text">{{ badgeText }}</span>
```

The `__icon` container constrains the SVG to 20x20 and centers it. No extra CSS needed for color — `currentColor` handles active/hover/default states.

### Section 5: Context Settings Modal

A new component `src/components/sidebar/ContextSettingsModal.vue` provides the customization UI.

**Props:**
- `open: boolean`
- `group: GroupRecord | null`

**Emits:**
- `close`
- `save: [icon: string | null, initials: string | null]`

**Layout (top to bottom):**
1. **Live preview** — a `SidebarRailBadge`-like preview element (48x48 for visibility) showing the current state based on working `icon` / `initials` values. Updates in real time as the user types or selects.
2. **Initials input** — text field, maxlength 3, auto-uppercased. Label: "Custom initials". Placeholder: auto-derived text from group name. Clearing reverts to auto-derived on save.
3. **Icon picker section** — search input (auto-focused on modal open) + scrollable grid of all available icons.
4. **Footer** — "Clear" button (resets both fields to null), "Cancel" button, "Save" button.

**Rendering priority logic (in preview and badge):**
- `icon` set -> show icon SVG
- `icon` null, `initials` set -> show custom initials
- Both null -> show auto-derived 2-letter text from group name

**Initials processing on save:**
- Trim whitespace
- Uppercase
- If result is empty string, save as `null` (revert to auto-derived)

**Icon selection behavior:**
- Click/Enter/Space on an icon sets the working `icon` value
- Selected icon has a visible highlight ring
- Clicking the already-selected icon deselects it (sets icon to null)

### Section 6: usePixelarticons Composable

A new composable `src/composables/usePixelarticons.ts` manages icon loading and search.

**Icon loading strategy:** Use Vite's `import.meta.glob` to eagerly import all non-sharp SVG files as raw strings at build time:

```ts
const iconModules = import.meta.glob(
  '/node_modules/pixelarticons/svg/!(*.sharp).svg',
  { eager: true, query: '?raw', import: 'default' }
)
```

Wait — the glob negation pattern for filtering sharps needs verification. The actual pattern is that sharp icons end with `-sharp.svg`. A simpler approach:

```ts
const allIcons = import.meta.glob(
  '/node_modules/pixelarticons/svg/*.svg',
  { eager: true, query: '?raw', import: 'default' }
)
```

Then filter programmatically in the composable initialization:

```ts
const icons: Map<string, string> = new Map()
for (const [path, svg] of Object.entries(allIcons)) {
  const name = path.split('/').pop()!.replace('.svg', '')
  if (name.endsWith('-sharp')) continue  // filter sharp variants
  icons.set(name, svg as string)
}
```

This runs once at module load time (not per component instance). The `Map<name, svgString>` is module-level, shared across all consumers.

**Composable return:**
```ts
function usePixelarticons() {
  return {
    /** All available icon names (sorted alphabetically). */
    iconNames: ComputedRef<string[]>,
    /** Get the raw SVG string for an icon name. Returns null if not found. */
    getSvg(name: string): string | null,
    /** Filter icon names by search query (substring match on name). */
    search(query: string): string[],
    /** Total count of available icons. */
    count: number,
  }
}
```

The composable is stateless — the icon data is loaded once and shared. Individual consumers (the picker, the badge) call `getSvg(name)` to get SVG content for rendering.

### Section 7: Icon Picker Grid

The icon picker is part of `ContextSettingsModal` (not a separate component — the grid is simple enough to inline).

**Grid layout:**
- CSS Grid with `auto-fill` columns, minimum 40px cell size
- Each cell is a `<button>` containing the SVG (24x24, centered)
- Scrollable container with max-height ~300px
- ~492 icons, all rendered eagerly (no virtualization per OQ-1 resolution)

**Search behavior:**
- Text input above the grid
- Filters by substring match on icon name (e.g., "arrow" matches "a-arrow-down", "arrow-left", etc.)
- Empty search shows all icons
- Debounce not needed — filtering ~492 string comparisons is instant

**Keyboard navigation (R-006):**
- Search input is auto-focused on modal open
- Tab moves to the grid, then to initials input, then to action buttons
- Within the grid, arrow keys navigate (Left/Right move between cells, Up/Down move between rows)
- The grid uses `role="grid"` with `role="gridcell"` on each icon button
- `aria-activedescendant` tracks the focused icon
- Enter/Space selects the focused icon
- Focus ring (`:focus-visible`) styled with `--info` color

**Visual state per icon cell:**
- Default: `--text-muted` color, transparent background
- Hover: `--text-default` color, `--surface-hover` background
- Selected: `--accent` color, `--accent` border/ring
- Focused: `--info` outline (standard focus-visible ring)

### Section 8: SidebarRail Context Menu Update

The context menu items in `SidebarRail.vue` are updated to include "Settings" above "Rename group":

```ts
const contextMenuItems = computed<ContextMenuItem[]>(() => {
  if (!contextMenuGroupId.value) return []
  const status = getGroupStatus(contextMenuGroupId.value)
  const items: ContextMenuItem[] = [
    { label: 'Settings', action: 'settings' },
    { label: 'Rename group', action: 'rename' },
    { label: 'Delete group', action: 'delete' },
  ]
  if (status.priority !== 'idle') {
    items.push({ separator: true })
    items.push({ label: 'Clear all alerts', action: 'clear-alerts' })
  }
  return items
})
```

The `handleContextMenuSelect` function gains a `'settings'` case that opens the `ContextSettingsModal` pre-populated with the target group's current `icon` and `initials`.

New state in `SidebarRail`:
- `settingsModalOpen: ref<boolean>`
- `settingsModalGroup: ref<GroupRecord | null>`

The save handler calls `store.updateGroupAppearance(groupId, icon, initials)`.

### Section 9: Accessibility

**Icon picker grid:**
- Container: `role="grid"`, `aria-label="Icon picker"`
- Rows: `role="row"` (implicit from grid layout)
- Cells: `role="gridcell"`, each containing a `<button>` with `aria-label="{icon-name}"` and `aria-pressed="{selected}"`
- Keyboard: Arrow keys navigate grid cells, Enter/Space toggles selection
- Focus management: `aria-activedescendant` on the grid container, `tabindex="0"` on grid, `tabindex="-1"` on individual cells (roving tabindex pattern)

**Settings modal:**
- Uses `BaseModal` which provides `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, focus trap, and Escape handling
- Search input: `aria-label="Search icons"`, auto-focused on open
- Initials input: `<label>` element with `for` attribute
- Preview: `aria-live="polite"` region so screen readers announce changes
- Clear button: `aria-label="Clear customization"` (since it clears both fields)

**Badge icon:**
- Icon SVGs are decorative (the badge already has `aria-label` with the group name), so the icon container gets `aria-hidden="true"`

### Section 10: CSS Approach

All new styles are `<style scoped>`. BEM naming per component.

**ContextSettingsModal class naming:**

| Root class | Key children |
|-----------|-------------|
| `.context-settings` | `.context-settings__preview`, `.context-settings__preview-badge`, `.context-settings__initials-section`, `.context-settings__initials-input`, `.context-settings__picker-section`, `.context-settings__search`, `.context-settings__grid`, `.context-settings__grid-cell`, `.context-settings__grid-cell--selected`, `.context-settings__grid-cell--focused` |

**SidebarRailBadge additions:**

| Class | Purpose |
|-------|---------|
| `.sidebar-rail-badge__icon` | Container for inline SVG, 20x20 centered |

**Design tokens used (all pre-existing):**

| Token | Usage |
|-------|-------|
| `--surface` | Modal body background, grid cell default |
| `--surface-hover` | Grid cell hover, search input hover |
| `--elevated` | Modal content background |
| `--stroke` | Modal borders, grid cell borders, input borders |
| `--text-default` | Initials input text, hovered icon color |
| `--text-secondary` | Grid cell default icon color |
| `--text-muted` | Placeholder text, non-selected icon color |
| `--accent` | Selected icon ring, selected icon color |
| `--info` | Focus-visible outline |
| `--primary` | Save button background |
| `--text-inverse` | Save button text |
| `--font-heading` | Preview badge font (matches real badge) |
| `--font-body` | Input labels, modal text |
| `--transition-fast` | Hover/focus transitions |

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `crates/claudius-core/src/core/browser/types.rs` | Modify | Add `icon: Option<String>` and `initials: Option<String>` to `GroupRecord` with `#[serde(default)]`; add `migrate_v1_to_v2` function; update `ProjectsFile::default()` to version 2; update `default_projects_version()` to return 2; update `migrate_v0_to_v1` to produce v2 output; add migration and deserialization tests |
| `crates/claudius-core/src/features/browser/registry.rs` | Modify | Update `load()` to handle v1 -> v2 migration by calling `migrate_v1_to_v2` when `version == 1` |
| `src-tauri/src/commands/browser.rs` | Modify | Add `update_group_appearance` command; update `create_group` to include `icon: None, initials: None` in `GroupRecord` construction |
| `src-tauri/src/lib.rs` | Modify | Register `commands::browser::update_group_appearance` in `invoke_handler` |
| `src/types/browser.ts` | Modify | Add `icon: string \| null` and `initials: string \| null` to `GroupRecord` interface |
| `src/ipc/browser.ts` | Modify | Add `invokeUpdateGroupAppearance(groupId, icon, initials)` wrapper |
| `src/stores/useBrowserStore.ts` | Modify | Add `updateGroupAppearance` action with optimistic update |
| `src/stores/useBrowserStore.spec.ts` | Modify | Add tests for `updateGroupAppearance` action (mock IPC, verify local state update) |
| `src/composables/usePixelarticons.ts` | Create | Icon loading via `import.meta.glob`, search, SVG lookup |
| `src/composables/usePixelarticons.spec.ts` | Create | Tests for search filtering, SVG retrieval, sharp variant exclusion |
| `src/composables/index.ts` | Modify | Add `usePixelarticons` export |
| `src/components/sidebar/ContextSettingsModal.vue` | Create | Settings modal: live preview, initials input, icon picker grid, save/cancel/clear |
| `src/components/sidebar/ContextSettingsModal.spec.ts` | Create | Tests for preview rendering priority, initials processing, icon selection/deselection, clear behavior |
| `src/components/sidebar/SidebarRailBadge.vue` | Modify | Update `badgeText` to use custom initials; add `badgeIcon` computed; render inline SVG via `v-html` when icon is set; add `.sidebar-rail-badge__icon` CSS |
| `src/components/sidebar/SidebarRailBadge.spec.ts` | Modify | Add tests for icon SVG rendering, custom initials rendering, priority (icon > initials > auto-derived) |
| `src/components/sidebar/SidebarRail.vue` | Modify | Add "Settings" to context menu items; add settings modal state and handlers; import `ContextSettingsModal`; wire save to `store.updateGroupAppearance` |
| `src/components/sidebar/SidebarRail.spec.ts` | Modify | Add tests for "Settings" context menu item presence, modal open/close, save wiring |
| `src/components/sidebar/index.ts` | Modify | Add `ContextSettingsModal` export |
| `src/test/factories.ts` | Modify | Add `icon: null` and `initials: null` to `makeGroup()` defaults |

## Data Model Changes

**Rust `GroupRecord` (v2):**

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `icon` | `Option<String>` | `None` | Pixelarticon name (e.g., `"algorithm"`), `None` = no icon |
| `initials` | `Option<String>` | `None` | Custom 1-3 char initials (e.g., `"WK"`), `None` = auto-derived |

**TypeScript `GroupRecord`:**

| Field | Type | Description |
|-------|------|-------------|
| `icon` | `string \| null` | Pixelarticon name or null |
| `initials` | `string \| null` | Custom initials or null |

**Schema version bump:** `projects.json` version changes from `1` to `2`. Migration is automatic on load — existing v1 files get `icon: null` and `initials: null` on all groups.

**Rendering priority:** `icon` > `initials` > auto-derived (first 2 chars of group name). This is enforced in both `SidebarRailBadge.vue` and the settings modal preview.

## API Changes

**New Tauri command:**

| Command | Parameters | Returns | Description |
|---------|-----------|---------|-------------|
| `update_group_appearance` | `group_id: String`, `icon: Option<String>`, `initials: Option<String>` | `Result<(), CommandError>` | Updates a group's icon and initials fields |

**New IPC wrapper:**

| Function | Parameters | Returns |
|----------|-----------|---------|
| `invokeUpdateGroupAppearance` | `groupId: string`, `icon: string \| null`, `initials: string \| null` | `Promise<void>` |

## Test Strategy

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `crates/claudius-core/src/core/browser/types.rs` | (inline `#[cfg(test)]`) | v1 -> v2 migration sets `icon`/`initials` to `None`; v2 roundtrip with icon and initials set; deserialization of v1 JSON (missing `icon`/`initials`) succeeds via `serde(default)`; `GroupRecord` forward-compat test updated with new fields |
| `src/composables/usePixelarticons.ts` | `src/composables/usePixelarticons.spec.ts` | `iconNames` is sorted alphabetically; `getSvg` returns SVG string for valid name, null for invalid; `search("arrow")` returns only names containing "arrow"; no `-sharp` variant names in `iconNames`; `count` matches `iconNames.length` |
| `src/components/sidebar/SidebarRailBadge.vue` | `src/components/sidebar/SidebarRailBadge.spec.ts` | Renders SVG when `group.icon` is set; renders custom initials when `group.initials` is set; renders auto-derived text when both are null; icon takes priority over initials |
| `src/components/sidebar/ContextSettingsModal.vue` | `src/components/sidebar/ContextSettingsModal.spec.ts` | Preview updates when initials typed; preview updates when icon selected; icon deselects on second click; clear resets both fields; save emits trimmed uppercased initials; save emits null for empty initials; search filters icon grid |
| `src/stores/useBrowserStore.ts` | `src/stores/useBrowserStore.spec.ts` | `updateGroupAppearance` calls IPC with correct params; local group state updated optimistically; error triggers rollback (reloads from backend) |
| `src/components/sidebar/SidebarRail.vue` | `src/components/sidebar/SidebarRail.spec.ts` | "Settings" item in context menu for group badges; settings modal opens with correct group; settings modal not shown for ungrouped/add badges |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `makeGroup()` (update) | `src/test/factories.ts` | Add `icon: null`, `initials: null` defaults to match v2 schema |

### What NOT to Test

- Raw `import.meta.glob` behavior (Vite internals, tested by Vite)
- SVG content correctness (that's the pixelarticons library's responsibility)
- Exact pixel rendering of the badge icon (visual testing, not unit)
- `update_group_appearance` Rust command in isolation (tested by frontend integration; the command is a thin handler following the established load-mutate-save pattern)
- Modal focus trap behavior (handled by `BaseModal`, already tested)

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Icon loading | `import.meta.glob` with `?raw` query at build time | Runtime `fetch()` per icon; bundled JSON manifest with SVG strings; dynamic `import()` | Glob is zero-runtime-cost — all SVGs are strings baked into the JS bundle. No network requests, no async loading. ~492 small SVGs (~200KB total uncompressed, well under 100KB gzipped) are negligible for a desktop app. |
| 2 | Sharp variant filtering | Filter programmatically in the composable after glob import | Glob negation pattern; separate directory; manual icon list | Programmatic filter is simpler and more readable than glob negation syntax. The `-sharp` suffix convention is stable in pixelarticons. |
| 3 | Icon rendering in badge | `v-html` with raw SVG string | `<img>` with data URI; Vue component per icon; `<use>` with SVG sprite | `v-html` is the simplest approach for inline SVGs that need `currentColor` inheritance. Component-per-icon would be 492 components. `<img>` can't use `currentColor`. Sprite sheets add build complexity for minimal benefit at this scale. |
| 4 | Schema migration | Explicit v1 -> v2 with version bump | Rely on `serde(default)` without version bump | Matches established `migrate_v0_to_v1` pattern. Explicit versioning makes it clear when reading the JSON what schema is in play. `serde(default)` handles the deserialization, but the version field documents intent. |
| 5 | No virtualization | Render all ~492 icons eagerly in the grid | Virtual scroll with windowing | OQ-1 resolution: 492 small DOM nodes (each a `<button>` with an SVG) is well within performance budgets. Virtualization adds complexity for no measurable benefit at this count. |
| 6 | Separate modal from rename | New `ContextSettingsModal` component | Extend existing rename modal | The rename modal is a simple single-input dialog. The settings modal has preview, search, grid, and multiple inputs — merging would create an awkward conditional layout. Separate components stay focused. |
| 7 | Icon size in badge | 20x20 within 36x36 badge | 24x24 (native); 16x16 | 20x20 provides 8px total padding (4px each side), matching the visual weight of the 2-letter text. 24x24 would fill too much of the badge; 16x16 would be too small. |
| 8 | Initials validation | Server-side trim + uppercase + 1-3 char length check | Client-only validation | Defense in depth. The frontend does its own validation for UX, but the Rust command rejects bad data as a safety net. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| `import.meta.glob` path doesn't resolve `node_modules` | High | Med | Vite resolves `node_modules` via `/node_modules/` prefix in glob patterns. Test with a quick Vite build during the first task. Fallback: use `../../node_modules/pixelarticons/svg/*.svg` relative path. |
| `v-html` XSS concern with SVG content | Low | Low | The SVG content comes from a trusted npm package baked in at build time, not from user input. No runtime SVG injection. Document this in a code comment. |
| Bundle size increase from ~492 inlined SVGs | Low | Low | Each SVG is ~200-500 bytes. Total ~150KB raw, ~40KB gzipped. Negligible for a desktop app. Monitor bundle size in the build output. |
| Schema migration runs on every v1 load | Low | Low | Migration auto-saves the v2 file. After first run, all subsequent loads see `version: 2` and skip migration. Same pattern as the existing v0 -> v1 migration. |
| `create_group` in `browser.rs` needs updating for v2 fields | Med | High | The command constructs `GroupRecord` directly with all fields. Must add `icon: None, initials: None` to the construction. Without this, the code won't compile (Rust enforces exhaustive struct construction). Compiler will catch it. |
| Icon picker keyboard nav complexity | Med | Med | Use the established roving tabindex pattern from `vue-keyboard-nav.ts`. The grid is a standard 2D navigation pattern. Focus tracking via `aria-activedescendant` is well-documented. |

## Review

_Not yet reviewed. Run `/spec-review context-badge-customization` to analyze this document against the codebase._
