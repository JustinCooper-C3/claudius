# Feature: Context Badge Customization

## Overview

The sidebar rail displays context (group) badges with auto-derived 2-letter initials from the group name. As users accumulate groups, these auto-derived abbreviations become ambiguous and visually monotonous. This feature lets users customize each group badge with either custom initials (1-3 characters) or a pixel art icon from the bundled pixelarticons library (~800 icons, 24x24 SVG, `fill="currentColor"`). A "Context Settings" modal accessible via the badge's right-click context menu provides a searchable icon picker, custom initials input, and live preview — giving users visual differentiation at a glance.

## Glossary

| Term | Definition |
|------|------------|
| Context | Synonym for "group" in the sidebar rail — a user-defined collection of projects |
| Badge | The 36x36px clickable button on the sidebar rail representing a group |
| Pixelarticon | An icon from the `pixelarticons` npm package — 800 monochrome 24x24 SVGs using `fill="currentColor"` |

## User Stories

### US-001: Set custom initials on a group badge
**As a** user,
**I want** to override the auto-derived badge text with custom initials (1-3 characters),
**So that** I can use a meaningful abbreviation that isn't limited to the first two letters of the group name.

**Acceptance Criteria:**
- [ ] R-001.1: The context settings modal contains a text input field for custom initials, limited to 1-3 characters
- [ ] R-001.2: When `initials` is set on a `GroupRecord`, the badge renders the custom initials instead of the auto-derived text
- [ ] R-001.3: The initials input trims whitespace and uppercases the value on save
- [ ] R-001.4: Clearing the initials input and saving reverts the badge to auto-derived behavior (first 2 chars of name)
- [ ] R-001.5: The `GroupRecord` type (Rust and TypeScript) includes an optional `initials` field that is `null` by default

### US-002: Set a pixelarticon on a group badge
**As a** user,
**I want** to assign a pixel art icon to a group badge,
**So that** I can visually distinguish groups at a glance without reading text.

**Acceptance Criteria:**
- [ ] R-002.1: The context settings modal contains a searchable, scrollable grid displaying all available pixelarticons
- [ ] R-002.2: The icon grid filters icons by name substring as the user types in the search field
- [ ] R-002.3: When an icon is selected, the badge renders the SVG icon (scaled to fit the 36x36 badge) instead of text
- [ ] R-002.4: The icon uses `fill="currentColor"` so it inherits the badge's text color (including active/hover states)
- [ ] R-002.5: The `GroupRecord` type (Rust and TypeScript) includes an optional `icon` field (icon name string, e.g. `"algorithm"`) that is `null` by default
- [ ] R-002.6: Only one customization is active at a time — if `icon` is set, it takes priority over `initials`; if only `initials` is set, it takes priority over auto-derived text

### US-003: Open context settings from the badge context menu
**As a** user,
**I want** to right-click a group badge and select "Settings" to open the customization modal,
**So that** I can access badge appearance settings without navigating elsewhere.

**Acceptance Criteria:**
- [ ] R-003.1: The existing badge context menu includes a "Settings" item (above "Rename group")
- [ ] R-003.2: Selecting "Settings" opens a modal pre-populated with the group's current `icon` and `initials` values
- [ ] R-003.3: The modal is not available for the ungrouped (`..`) or add (`+`) special badges

### US-004: Preview badge appearance before saving
**As a** user,
**I want** to see a live preview of how my badge will look as I change settings,
**So that** I can confirm the result before committing.

**Acceptance Criteria:**
- [ ] R-004.1: The modal displays a live badge preview that updates in real-time as the user types initials or selects an icon
- [ ] R-004.2: The preview reflects the rendering priority: icon > custom initials > auto-derived text
- [ ] R-004.3: A "Clear" button resets both `icon` and `initials` to null, returning the preview to auto-derived text

### US-005: Persist badge customizations to the backend
**As a** user,
**I want** my badge customizations to persist across app restarts,
**So that** I don't lose my visual configuration.

**Acceptance Criteria:**
- [ ] R-005.1: A new Tauri command `update_group_appearance` accepts a group ID, optional icon name, and optional initials string
- [ ] R-005.2: The command updates the `GroupRecord` in `projects.json` and persists to disk
- [ ] R-005.3: The `projects.json` schema migrates gracefully from v1 to v2 — existing records get `icon: null` and `initials: null` defaults with no data loss
- [ ] R-005.4: The frontend store (`useBrowserStore`) exposes an `updateGroupAppearance` action that calls the IPC wrapper and updates local state optimistically
- [ ] R-005.5: A corresponding IPC wrapper `invokeUpdateGroupAppearance` is added to `src/ipc/browser.ts`

### US-006: Keyboard-accessible icon picker
**As a** user navigating with a keyboard,
**I want** the icon picker to be fully keyboard-accessible,
**So that** I can browse and select icons without a mouse.

**Acceptance Criteria:**
- [ ] R-006.1: The search field is auto-focused when the modal opens
- [ ] R-006.2: Arrow keys navigate the icon grid, with visual focus indication
- [ ] R-006.3: Enter or Space selects the focused icon
- [ ] R-006.4: Escape closes the modal without saving
- [ ] R-006.5: Tab moves focus between the search field, icon grid, initials input, and modal action buttons

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| `SidebarRailBadge.vue` | Unit | Badge renders icon SVG when `icon` is set, custom initials when `initials` is set, auto-derived when both are null |
| `useBrowserStore` | Unit | `updateGroupAppearance` action calls IPC and updates local group state |
| `SidebarRail.vue` | Unit | Context menu includes "Settings" item for group badges, not for special badges |
| Icon picker component | Unit | Search filtering reduces visible icons, selection emits correct icon name |
| Context settings modal | Unit | Live preview reflects rendering priority, clear resets both fields |
| `src/ipc/browser.ts` | Unit | `invokeUpdateGroupAppearance` calls the correct command with expected params |
| Rust `GroupRecord` | Unit | Deserialization of v1 records (without `icon`/`initials`) succeeds with null defaults |
| Rust `update_group_appearance` | Unit | Command updates registry and returns success; rejects invalid group IDs |
| Schema migration | Integration | Loading a v1 `projects.json` auto-migrates to v2 with null defaults for new fields |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- Custom color per badge (future feature)
- Image upload / custom SVG (only bundled pixelarticons)
- Ungrouped badge (`..`) customization — stays as-is
- Add badge (`+`) customization — stays as-is
- Icon caching or lazy-loading optimization (800 small SVGs are fine inline)
- Animated icons or icon effects

## Dependencies

- `pixelarticons` npm package (already installed, ~800 icons at `node_modules/pixelarticons/svg/`)
- Existing `GroupRecord` type in both Rust (`crates/claudius-core/src/core/browser/types.rs`) and TypeScript (`src/types/browser.ts`)
- Existing `JsonProjectRegistry` with v0→v1 migration pattern (`crates/claudius-core/src/features/browser/registry.rs`)
- `BaseModal` component (`src/components/base/BaseModal.vue`)
- `BaseContextMenu` component (`src/components/base/BaseContextMenu.vue`)

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Module boundaries, IPC patterns, Vue conventions, testing rules |
| Reference Patterns | `docs/patterns/` | Modal template (`vue-modal.vue`), context menu template (`vue-context-menu.vue`), IPC wrapper template (`ipc-wrapper.ts`), command template (`ipc-command.rs`) |
| Accessibility Standards | `docs/standards/accessibility.md` | Keyboard navigation, focus management, ARIA for the icon picker grid |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | `projects.json` schema and versioning contract |
| Sidebar V2 Roadmap | `docs/roadmaps/claudius-foundation/roadmap.md` | Sidebar feature context and dependency chain |

## Open Questions

- [ ] OQ-1: Should the icon picker virtualize its grid (e.g., only render visible rows) for performance, or are 800 small DOM nodes acceptable? Recommendation: start without virtualization, add it if scroll jank is observed.
- [ ] OQ-2: Should the `-sharp` icon variants be shown alongside their regular counterparts, or filtered out to reduce clutter? (~400 icons are `-sharp` variants of the other ~400.) Recommendation: show all, let search handle discoverability.
- [ ] OQ-3: Should the schema version bump from 1 to 2, or can we rely on `serde(default)` for the new nullable fields without a version change? The existing `#[serde(flatten)] extra` field on `GroupRecord` already preserves unknown fields. Recommendation: bump to v2 for explicitness and to match the established migration pattern.

## Review

_Not yet reviewed. Run `/spec-review context-badge-customization` to analyze this document against the codebase._
