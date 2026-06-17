# Design: Slash Command Autocomplete

## Technical Overview

This feature adds a positioned autocomplete dropdown to `ChatInput.vue` that appears when the user types `/` as the first character. The dropdown lists slash commands sourced from three places: a hardcoded built-in list (bundled in Rust), project-level skills (`.claude/skills/`), and personal skills (`~/.claude/skills/`). Commands pass through to the Claude CLI unmodified — this is pure UX sugar for discoverability.

The implementation spans three layers: a Rust backend command for skill discovery and merging, a frontend composable for autocomplete state management, and a Vue dropdown component for rendering. The backend owns the canonical command list (built-ins + discovered skills), the frontend caches it with a 5-second TTL, and the dropdown reuses the existing `fuzzyScore` algorithm from `src/utils/fuzzySearch.ts` for filtering.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| Session Controllers (ADR-014) | Complete | ChatInput lives inside SessionView; composable needs access to the active project path via the controller. |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Chat type system | `src/types/chat.ts` | Existing type patterns for discriminated unions |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA combobox pattern, focus management, keyboard nav |
| Search Scoring | `docs/reference/search-scoring.md` | Fuzzy matching algorithm reused for command filtering |
| Coding Standards | `docs/standards.md` | Module boundaries, error handling, naming conventions |
| Overlay Pattern | `docs/patterns/vue-overlay.vue` | Reference pattern for keyboard-navigable overlay |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Arrow key navigation composable |
| Claude Data Integration | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for Claude Code filesystem data |
| Browser Scanner | `crates/claudius-core/src/features/browser/scanner.rs` | Pattern for async filesystem scanning |
| CommandPalette | `src/components/CommandPalette.vue` | Existing ARIA combobox implementation to mirror |
| BaseContextMenu | `src/components/base/BaseContextMenu.vue` | Existing dropdown positioning and keyboard nav |

## Technical Approach

### Section 1: Rust Types and Built-in Command List

**New types file:** `crates/claudius-core/src/core/skill/types.rs`

A new `core/skill/` module following the existing `core/browser/` pattern. Types cross the IPC boundary and derive `Serialize`, `Deserialize`, `Type` (specta).

```
/// Source of a slash command.
enum SlashCommandSource {
    BuiltIn,
    ProjectSkill,
    PersonalSkill,
}

/// A slash command returned by the discovery endpoint.
struct SlashCommand {
    /// Command name without leading slash (e.g., "compact").
    name: String,
    /// Human-readable description.
    description: String,
    /// Where this command was discovered.
    source: SlashCommandSource,
    /// Argument hint shown after the name (e.g., "<feature>").
    /// Uses `argument-hint` if present, falls back to `arguments`.
    argument_hint: Option<String>,
}
```

**Built-in command list** lives in `crates/claudius-core/src/features/skill/builtins.rs` as a `fn builtin_commands() -> Vec<SlashCommand>`. This is the hardcoded list of Claude Code CLI commands:

| Name | Description |
|------|-------------|
| `compact` | Compact and summarize the conversation |
| `help` | Show available commands |
| `clear` | Clear conversation history |
| `config` | View or modify configuration |
| `cost` | Show token usage and cost |
| `doctor` | Check system health |
| `init` | Initialize project settings |
| `login` | Authenticate with Claude |
| `logout` | Sign out |
| `memory` | View or edit CLAUDE.md memory |
| `model` | Switch the active model |
| `permissions` | Manage tool permissions |
| `review` | Review a pull request |
| `status` | Show session status |
| `terminal-setup` | Configure terminal integration |
| `vim` | Toggle vim mode |
| `bug` | Report a bug |
| `mcp` | Manage MCP servers |
| `listen` | Dictate with voice |
| `diff` | Show uncommitted changes |
| `pr-comments` | View PR comments |
| `context` | Manage context files |
| `add-dir` | Add a working directory |
| `release-notes` | Generate release notes |

This list may drift as Claude Code evolves. Built-ins have `source: BuiltIn` and `argument_hint: None` (built-in argument hints could be added later but are out of scope per requirements).

### Section 2: Skill Discovery (Rust Backend)

**New feature module:** `crates/claudius-core/src/features/skill/`

Follows the `features/browser/` pattern. Contains:

- `mod.rs` — barrel exports
- `builtins.rs` — the hardcoded command list from Section 1
- `discovery.rs` — filesystem scanning logic
- `frontmatter.rs` — YAML frontmatter parser

**Frontmatter parsing** (`frontmatter.rs`):

No YAML crate. The parser uses simple string splitting since SKILL.md frontmatter is `---`-delimited key-value pairs:

```
fn parse_frontmatter(content: &str) -> Option<SkillFrontmatter>

struct SkillFrontmatter {
    name: Option<String>,
    description: Option<String>,
    arguments: Option<String>,
    argument_hint: Option<String>,
    user_invocable: Option<bool>,
}
```

Algorithm:
1. Check content starts with `---\n`
2. Find the closing `---\n`
3. For each line between the delimiters, split on first `: ` to get key-value
4. Match known keys (`name`, `description`, `arguments`, `argument-hint`, `user_invocable`)
5. For `user_invocable`, parse `"true"` / `"false"` (default `true` if missing)
6. Return `None` if no opening delimiter found

**Skill discovery** (`discovery.rs`):

```
fn discover_skills(project_path: &Path, home_dir: &Path) -> Vec<SlashCommand>
```

1. Scan `<project_path>/.claude/skills/*/SKILL.md` for project skills
2. Scan `<home_dir>/.claude/skills/*/SKILL.md` for personal skills
3. For each SKILL.md found:
   - Read file contents
   - Parse frontmatter
   - Skip if `user_invocable == false`
   - Skip with `tracing::warn!` if frontmatter is unparseable
   - Derive command name: use frontmatter `name` field, or fall back to parent directory name
   - Derive argument hint: prefer `argument-hint`, fall back to `arguments`
   - Tag source as `ProjectSkill` or `PersonalSkill`
4. Deduplicate: if a project skill and personal skill share the same name, keep the project skill (project takes priority per R-006.2)

**Merge function** (also in `discovery.rs`):

```
fn discover_all_commands(project_path: &Path, home_dir: &Path) -> Vec<SlashCommand>
```

1. Start with `builtin_commands()`
2. Append discovered skills
3. Deduplicate by name (skills can shadow built-ins — skills win since users added them intentionally)
4. Sort alphabetically by name

### Section 3: Tauri Command

**New command file:** `src-tauri/src/commands/skill.rs`

Thin handler following the established pattern. Single command:

```rust
#[instrument(name = "cmd::discover_slash_commands", skip_all)]
#[tauri::command]
#[specta::specta]
pub async fn discover_slash_commands(
    project_path: String,
) -> Result<Vec<SlashCommand>, CommandError>
```

Implementation:
1. Resolve `home_dir` via `dirs::home_dir()`
2. Call `discover_all_commands(Path::new(&project_path), &home_dir)`
3. Return the merged list

No trait-based DI needed here — skill discovery is a stateless filesystem scan, not a long-lived service. The function takes paths directly, making it testable without mocks.

**Error handling:** Discovery errors on individual skills are logged and skipped (R-007.5). The command itself only fails if `home_dir` cannot be resolved. A `SkillError` enum in `crates/claudius-core/src/core/skill/error.rs` covers:

```
enum SkillError {
    HomeDirNotFound,
    Io(std::io::Error),
}
```

`From<SkillError> for CommandError` maps `HomeDirNotFound` to `HOME_DIR_NOT_FOUND` (user-facing) and `Io` to `INTERNAL_ERROR` (redacted).

**Registration:** Add `discover_slash_commands` to the `collect_commands!` macro in `src-tauri/src/commands/mod.rs` and add `pub mod skill;` to the module declaration.

### Section 4: Frontend IPC and Types

**New IPC wrapper:** `src/ipc/skill.ts`

```typescript
export async function invokeDiscoverSlashCommands(
  projectPath: string,
): Promise<SlashCommand[]>
```

**Generated types** (via specta): `SlashCommand` and `SlashCommandSource` will be generated into `src/types/generated/bindings.ts`. Additionally, a manual type file `src/types/skill.ts` re-exports and adds any frontend-only types:

```typescript
export interface SlashCommandItem {
  command: SlashCommand
  score: number
  matchIndices: number[]
}
```

This mirrors the `PaletteItem` pattern from the command palette — scored items with highlight data.

### Section 5: Autocomplete Composable

**New file:** `src/composables/useSlashAutocomplete.ts`

This composable owns all autocomplete state and logic. It does NOT touch the DOM or manage the dropdown component — it provides reactive data that the dropdown consumes.

**Interface:**

```typescript
function useSlashAutocomplete(
  text: Ref<string>,
  projectPath: Ref<string>,
): {
  isOpen: Ref<boolean>
  items: Ref<SlashCommandItem[]>
  activeIndex: Ref<number>
  statusText: ComputedRef<string>
  moveUp: () => void
  moveDown: () => void
  select: () => string | null
  dismiss: () => void
  handleInput: () => void
}
```

**Parameters:**
- `text` — bound to the textarea's `v-model`. The composable watches it to detect `/` triggers and extract the query string.
- `projectPath` — the active project's filesystem path, needed for the IPC call.

**Trigger detection:**

The dropdown opens when:
1. The text starts with `/`
2. The `/` is on the first line (no newline before it)
3. The text before the cursor is just `/` or `/` followed by non-whitespace characters (the query)

The dropdown closes when:
1. The leading `/` is deleted
2. The text is cleared
3. The user presses Escape
4. The user selects an item
5. A space is typed after a complete command match (the user is done)

**Query extraction:**

From the current text value, extract the query as: everything after the leading `/` on the first line, up to the first space or end of line. Example: `/com` -> query is `com`. `/compact some args` -> query is `compact`, but the dropdown closes because there's a space after a valid match.

Simplified: while the dropdown is open, the query is `text.value.split('\n')[0].slice(1).split(' ')[0]`.

**Scoring:**

Uses `fuzzyScore(query, command.name)` from `src/utils/fuzzySearch.ts`. Items with `null` score are filtered out. Results are sorted by `baseScore` descending. Maximum 10 items displayed (per R-001.4).

When query is empty (user just typed `/`), all commands are shown sorted alphabetically, scored at 0 (no fuzzy match needed).

**TTL cache:**

The composable maintains a module-level cache:

```typescript
let cachedCommands: SlashCommand[] | null = null
let cacheTimestamp = 0
const CACHE_TTL_MS = 5000

async function fetchCommands(projectPath: string): Promise<SlashCommand[]> {
  const now = Date.now()
  if (cachedCommands && (now - cacheTimestamp) < CACHE_TTL_MS) {
    return cachedCommands
  }
  cachedCommands = await invokeDiscoverSlashCommands(projectPath)
  cacheTimestamp = now
  return cachedCommands
}
```

The fetch is triggered when the dropdown opens (i.e., when `/` is first typed). Cached results are shown immediately while the async fetch completes in the background. If the cache is stale, the list updates when the fetch resolves — this is seamless because the fuzzy filter runs reactively on the command list.

**Keyboard methods:**

- `moveUp()` / `moveDown()` — change `activeIndex` with wrapping
- `select()` — returns the completed text (`/commandname `) or `null` if nothing is selected. The caller (ChatInput) replaces the textarea content.
- `dismiss()` — sets `isOpen = false`

### Section 6: SlashCommandDropdown Component

**New file:** `src/components/SlashCommandDropdown.vue`

A positioned overlay rendered inside ChatInput's template (not Teleported to body, since it's anchored to the textarea). Uses absolute positioning relative to the `chat-input__container`.

**Props:**

```typescript
interface Props {
  open: boolean
  items: SlashCommandItem[]
  activeIndex: number
}
```

**Emits:**

```typescript
interface Emits {
  select: [index: number]
  hover: [index: number]
}
```

**Structure:**

```
<div
  v-if="open && items.length > 0"
  class="slash-dropdown"
  role="listbox"
  :id="listboxId"
  aria-label="Slash command suggestions"
>
  <div
    v-for="(item, index) in items"
    :key="item.command.name"
    :id="`slash-option-${item.command.name}`"
    class="slash-dropdown__item"
    :class="{ 'slash-dropdown__item--active': index === activeIndex }"
    role="option"
    :aria-selected="index === activeIndex"
    @click="emit('select', index)"
    @mouseenter="emit('hover', index)"
  >
    <div class="slash-dropdown__name">
      <!-- Highlighted match segments -->
      <span v-for="seg in buildHighlightSegments(item)" :class="{ 'slash-dropdown__match': seg.highlighted }">
        {{ seg.text }}
      </span>
      <span v-if="item.command.argument_hint" class="slash-dropdown__hint">
        {{ item.command.argument_hint }}
      </span>
    </div>
    <div class="slash-dropdown__meta">
      <span class="slash-dropdown__description">{{ item.command.description }}</span>
      <span class="slash-dropdown__badge" :class="`slash-dropdown__badge--${badgeClass(item.command.source)}`">
        {{ badgeLabel(item.command.source) }}
      </span>
    </div>
  </div>
</div>

<!-- Empty state (query typed but no matches) -->
<div
  v-else-if="open && items.length === 0"
  class="slash-dropdown slash-dropdown--empty"
  role="listbox"
  aria-label="No matching commands"
>
  <div class="slash-dropdown__empty">No matching commands</div>
</div>
```

**Positioning:**

The dropdown renders above the textarea using `position: absolute; bottom: 100%` on the container. The `chat-input__container` already has `position: relative` implied by its layout — if not, it needs it added. Max height accommodates 10 items (~400px) with `overflow-y: auto`.

**Badge labels:**

| Source | Label | CSS class |
|--------|-------|-----------|
| `BuiltIn` | `built-in` | `--builtin` |
| `ProjectSkill` | `project` | `--project` |
| `PersonalSkill` | `personal` | `--personal` |

**Match highlighting:**

Reuses the same `buildHighlightSegments` approach from `CommandPalette.vue` — takes `matchIndices` from the fuzzy score result and splits the command name into highlighted/unhighlighted spans. The function will be extracted to a shared utility (`src/utils/highlightSegments.ts`) since both the command palette and this dropdown need it.

**Scroll into view:**

When `activeIndex` changes, the active item calls `scrollIntoView({ block: 'nearest' })` via a watcher + `nextTick`, same pattern as `CommandPalette.vue`.

### Section 7: ChatInput Integration

**Modified file:** `src/components/ChatInput.vue`

ChatInput gains three additions:

1. **New prop:** `projectPath: string` — passed from the parent (SessionView) so the composable can call the discovery IPC.

2. **Composable integration:**

```typescript
const { isOpen, items, activeIndex, statusText, moveUp, moveDown, select, dismiss, handleInput } =
  useSlashAutocomplete(text, toRef(props, 'projectPath'))
```

3. **Modified `handleKeydown`:**

The existing keydown handler currently sends on plain Enter. The modified version checks the autocomplete state first:

```
function handleKeydown(event: KeyboardEvent) {
  // Autocomplete intercepts when dropdown is open
  if (isOpen.value) {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        moveDown()
        return
      case 'ArrowUp':
        event.preventDefault()
        moveUp()
        return
      case 'Enter':
      case 'Tab':
        event.preventDefault()
        const completed = select()
        if (completed !== null) {
          text.value = completed
          nextTick(() => adjustHeight())
        }
        return
      case 'Escape':
        event.preventDefault()
        dismiss()
        return
    }
  }

  // Existing behavior: plain Enter sends
  if (event.key === 'Enter') {
    if (event.shiftKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    handleSend()
  }
}
```

This is the critical Enter key arbitration (R-003.4, R-003.5): when the dropdown is open, Enter selects from the dropdown. When closed or empty, Enter sends the message as usual.

4. **ARIA attributes on textarea:**

When the dropdown is open, the textarea gets additional ARIA attributes:

```html
<textarea
  ...
  role="combobox"
  :aria-expanded="isOpen"
  aria-haspopup="listbox"
  :aria-controls="isOpen ? 'slash-command-listbox' : undefined"
  :aria-activedescendant="isOpen && items.length > 0 ? `slash-option-${items[activeIndex]?.command.name}` : undefined"
/>
```

Note: `role="combobox"` is only added when the dropdown is open. When closed, the textarea reverts to its default role to avoid confusing screen readers when the user is just typing normal text.

5. **Dropdown in template:**

```html
<div class="chat-input__container" style="position: relative;">
  <SlashCommandDropdown
    :open="isOpen"
    :items="items"
    :active-index="activeIndex"
    @select="handleDropdownSelect"
    @hover="(i) => activeIndex = i"
  />
  <textarea ... />
  ...
</div>
```

6. **Screen reader status:**

```html
<div role="status" aria-live="polite" class="sr-only">
  {{ statusText }}
</div>
```

The `statusText` from the composable announces result counts (e.g., "5 commands found" or "No matching commands").

### Section 8: Shared Utility Extraction

**New file:** `src/utils/highlightSegments.ts`

Extract the `buildHighlightSegments` function currently inlined in `CommandPalette.vue` into a shared utility. Both the command palette and the slash dropdown need this same logic.

```typescript
export function buildHighlightSegments(
  label: string,
  matchIndices: number[],
): Array<{ text: string; highlighted: boolean }>
```

`CommandPalette.vue` is updated to import from this utility instead of defining it inline. This is a pure refactor — no behavior change.

### Section 9: Accessibility

**ARIA combobox pattern** (mirrors `CommandPalette.vue`):

| Element | Attributes |
|---------|-----------|
| Textarea (when dropdown open) | `role="combobox"`, `aria-expanded="true"`, `aria-haspopup="listbox"`, `aria-activedescendant="slash-option-{name}"`, `aria-controls="slash-command-listbox"` |
| Textarea (when dropdown closed) | No combobox role attributes |
| Dropdown container | `role="listbox"`, `id="slash-command-listbox"`, `aria-label="Slash command suggestions"` |
| Each dropdown item | `role="option"`, `aria-selected` (true for active item) |
| Status region | `role="status"`, `aria-live="polite"`, `aria-atomic="true"` — visually hidden, announces result count |

**Focus management:**

Focus stays in the textarea at all times. Navigation is virtual via `aria-activedescendant` — the active item is visually highlighted and programmatically indicated, but the textarea retains DOM focus. This matches the combobox pattern from `docs/standards/accessibility.md`.

**Keyboard contract:**

| Key | Dropdown Open | Dropdown Closed |
|-----|--------------|-----------------|
| Arrow Down | Move highlight down (wrap) | Default textarea behavior |
| Arrow Up | Move highlight up (wrap) | Default textarea behavior |
| Enter | Select highlighted item | Send message |
| Tab | Select highlighted item | Default focus behavior |
| Escape | Dismiss dropdown | No-op |
| Any printable | Filter query updates | Normal typing |

**Color independence:** Source badges use both color and text labels. Active item uses background highlight + left border (2 signals), matching the CommandPalette's `--focused` pattern.

**Reduced motion:** No animations in the dropdown itself. The only motion is scroll-into-view which is not a decorative animation.

### Section 10: Module Structure Summary

**Rust — new files:**

```
crates/claudius-core/src/
  core/skill/
    mod.rs          — barrel exports
    types.rs        — SlashCommand, SlashCommandSource
    error.rs        — SkillError enum
  features/skill/
    mod.rs          — barrel exports
    builtins.rs     — builtin_commands()
    discovery.rs    — discover_skills(), discover_all_commands()
    frontmatter.rs  — parse_frontmatter()

src-tauri/src/commands/
  skill.rs          — discover_slash_commands command
```

**Frontend — new files:**

```
src/
  composables/useSlashAutocomplete.ts     — autocomplete state machine
  components/SlashCommandDropdown.vue     — dropdown UI
  ipc/skill.ts                            — IPC wrapper
  types/skill.ts                          — frontend-only types
  utils/highlightSegments.ts              — extracted from CommandPalette
```

**Frontend — modified files:**

```
src/
  components/ChatInput.vue               — integrate composable + dropdown
  components/CommandPalette.vue          — import shared highlightSegments
```

## File Inventory

| File | Action | Est. Lines | Description |
|------|--------|-----------|-------------|
| `crates/claudius-core/src/core/skill/mod.rs` | Create | ~10 | Barrel exports for skill types and errors |
| `crates/claudius-core/src/core/skill/types.rs` | Create | ~30 | `SlashCommand`, `SlashCommandSource` with serde + specta derives |
| `crates/claudius-core/src/core/skill/error.rs` | Create | ~25 | `SkillError` enum with thiserror, `From<SkillError> for CommandError` |
| `crates/claudius-core/src/features/skill/mod.rs` | Create | ~10 | Barrel exports for discovery |
| `crates/claudius-core/src/features/skill/builtins.rs` | Create | ~80 | Hardcoded built-in command list |
| `crates/claudius-core/src/features/skill/discovery.rs` | Create | ~90 | Filesystem scanning, merge, dedup |
| `crates/claudius-core/src/features/skill/frontmatter.rs` | Create | ~60 | Simple `---`-delimited frontmatter parser |
| `crates/claudius-core/src/features/skill/frontmatter.spec.rs` | Create | ~80 | Unit tests: valid, invalid, missing frontmatter |
| `crates/claudius-core/src/features/skill/discovery.spec.rs` | Create | ~100 | Unit tests: scanning, merge, dedup, priority |
| `src-tauri/src/commands/skill.rs` | Create | ~30 | Thin Tauri command handler |
| `src-tauri/src/commands/mod.rs` | Modify | +3 | Add `pub mod skill;` and register command |
| `crates/claudius-core/src/commands/error.rs` | Modify | +15 | Add `From<SkillError>` impl |
| `crates/claudius-core/src/core/mod.rs` | Modify | +1 | Add `pub mod skill;` |
| `crates/claudius-core/src/features/mod.rs` | Modify | +1 | Add `pub mod skill;` |
| `src/ipc/skill.ts` | Create | ~15 | `invokeDiscoverSlashCommands` typed wrapper |
| `src/ipc/index.ts` | Modify | +1 | Re-export skill IPC |
| `src/types/skill.ts` | Create | ~15 | `SlashCommandItem` frontend type |
| `src/composables/useSlashAutocomplete.ts` | Create | ~130 | Autocomplete state: trigger detection, query extraction, scoring, caching, keyboard |
| `src/composables/useSlashAutocomplete.spec.ts` | Create | ~150 | Unit tests: trigger, query, scoring, cache TTL, keyboard methods |
| `src/components/SlashCommandDropdown.vue` | Create | ~180 | Dropdown UI: items, badges, highlights, ARIA, positioning |
| `src/components/SlashCommandDropdown.spec.ts` | Create | ~100 | Component tests: rendering, active state, badges, ARIA, empty state |
| `src/components/ChatInput.vue` | Modify | +40 | Integrate composable, add ARIA, modify keydown, add dropdown |
| `src/components/ChatInput.spec.ts` | Create | ~80 | Integration tests: slash trigger, Enter arbitration, selection insertion |
| `src/utils/highlightSegments.ts` | Create | ~35 | Extracted `buildHighlightSegments` utility |
| `src/utils/highlightSegments.spec.ts` | Create | ~40 | Unit tests for segment builder |
| `src/components/CommandPalette.vue` | Modify | -30/+2 | Import shared `buildHighlightSegments`, remove inline copy |

**Total new:** ~1,320 lines (including tests)
**Total modified:** ~60 lines net delta across existing files
**Net delta:** ~+1,380 lines

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Composable location | `src/composables/useSlashAutocomplete.ts` | Inside ChatInput, in a store, in utils | Composable is the idiomatic Vue pattern for reusable stateful logic. A store is overkill for ephemeral UI state. Inlining in ChatInput would bloat the component. |
| 2 | Dropdown as separate component | Dedicated `SlashCommandDropdown.vue` | Part of ChatInput template, reuse BaseContextMenu | Separate component keeps ChatInput focused. BaseContextMenu uses `role="menu"` not `role="listbox"` and doesn't support fuzzy highlighting — wrong pattern. |
| 3 | Rust command placement | New `commands/skill.rs` | Add to `commands/browser.rs` | Skill discovery is a distinct domain from project/session browsing. Separate file follows the established one-domain-per-file pattern. |
| 4 | Enter key arbitration | Check `isOpen` first in keydown handler | Separate keydown handlers, event.stopPropagation | Simplest approach — one handler with a state guard. Separate handlers risk ordering bugs. stopPropagation would break the global command registry. |
| 5 | Cache strategy | Module-level TTL cache (5s) in composable | Pinia store, no cache, localStorage | TTL cache is the simplest correct solution. Pinia is overkill for a single cached array. No cache means filesystem hits on every `/` keystroke. localStorage adds serialization overhead for data that's cheap to re-fetch. |
| 6 | Built-in list location | Rust backend (returned with discovery response) | Frontend TypeScript constant | Single source of truth. The backend already owns skill discovery — bundling built-ins there means the frontend has one endpoint for all commands. Avoids version skew if built-ins change. |
| 7 | Frontmatter parsing | Simple string splitting (no YAML crate) | `serde_yaml`, `yaml-rust2` | SKILL.md frontmatter is flat key-value pairs. Adding a YAML crate for 5 fields is unnecessary dependency weight. String splitting is ~30 lines and handles the actual format. |
| 8 | Highlight segments extraction | New shared `src/utils/highlightSegments.ts` | Duplicate in each component, inline in composable | CommandPalette already has this logic inline. Two consumers = extract to shared utility. Standard DRY. |
| 9 | Dropdown positioning | `position: absolute; bottom: 100%` inside container | Teleport to body, Popper.js, manual coordinate calculation | Absolute positioning is trivial since the container is already at the bottom of the screen. No viewport edge cases to handle (it only grows upward). Teleport adds z-index complexity. Popper.js is a dependency for a single use. |
| 10 | Skills shadow built-ins | Skills win over same-named built-ins | Built-ins always win, show both | If a user defines a skill named `compact`, they intentionally want their version. Showing both would be confusing. The badge indicates source, so there's no ambiguity. |

## Open Questions

_None — all OQs from requirements were resolved by the user prior to design._
