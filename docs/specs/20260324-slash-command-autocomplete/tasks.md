# Tasks: Slash Command Autocomplete

Progress: 13/13 tasks complete (42 SP / 42 SP)

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Rust Backend

### T-001: Create `core/skill/` types and error enum
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/skill/mod.rs` (create), `crates/claudius-core/src/core/skill/types.rs` (create), `crates/claudius-core/src/core/skill/error.rs` (create), `crates/claudius-core/src/core/mod.rs` (modify)
- **Requirements:** R-007.4
- **Effort:** 2 (small)
- **Details:**
  Create the `core/skill/` module following the existing `core/browser/` pattern.

  1. **`types.rs`** — Define `SlashCommandSource` enum (`BuiltIn`, `ProjectSkill`, `PersonalSkill`) and `SlashCommand` struct (`name: String`, `description: String`, `source: SlashCommandSource`, `argument_hint: Option<String>`). Derive `Serialize`, `Deserialize`, `Clone`, `Debug`, `Type` (specta).
  2. **`error.rs`** — Define `SkillError` enum with `HomeDirNotFound` and `Io(std::io::Error)` variants using `thiserror`. Add `From<SkillError> for CommandError` impl in `crates/claudius-core/src/commands/error.rs` (following existing pattern — all `From<*> for CommandError` impls live there). Map `HomeDirNotFound` to a user-facing error and `Io` to `INTERNAL_ERROR` (redacted).
  3. **`mod.rs`** — Barrel exports for types and error.
  4. **Wire up** — Add `pub mod skill;` to `crates/claudius-core/src/core/mod.rs`.

- **Done when:** `cargo check -p claudius-core` passes, types are specta-compatible, error conversions compile
- **Depends on:** None

### T-002: Create `features/skill/` — builtins, frontmatter parser, discovery
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/skill/mod.rs` (create), `crates/claudius-core/src/features/skill/builtins.rs` (create), `crates/claudius-core/src/features/skill/frontmatter.rs` (create), `crates/claudius-core/src/features/skill/discovery.rs` (create), `crates/claudius-core/src/features/mod.rs` (modify)
- **Requirements:** R-005.1, R-005.2, R-005.3, R-006.1, R-006.2, R-007.1, R-007.2, R-007.3, R-007.5
- **Effort:** 5 (large)
- **Details:**
  Create the `features/skill/` module following the `features/browser/` pattern.

  1. **`builtins.rs`** — `fn builtin_commands() -> Vec<SlashCommand>` returning the 24 hardcoded Claude Code CLI commands from the design (compact, help, clear, config, cost, doctor, init, login, logout, memory, model, permissions, review, status, terminal-setup, vim, bug, mcp, listen, diff, pr-comments, context, add-dir, release-notes). All have `source: BuiltIn` and `argument_hint: None`.

  2. **`frontmatter.rs`** — `fn parse_frontmatter(content: &str) -> Option<SkillFrontmatter>` with `SkillFrontmatter` struct (`name`, `description`, `arguments`, `argument_hint`, `user_invocable` fields, all `Option`). Algorithm: check for `---\n` opener, find closing `---\n`, split each line on first `: ` for key-value pairs. Match known keys (`name`, `description`, `arguments`, `argument-hint`, `user_invocable`). Parse `user_invocable` as bool (default `true` if missing). Return `None` if no opening delimiter.

  3. **`discovery.rs`** — Two functions:
     - `fn discover_skills(project_path: &Path, home_dir: &Path) -> Vec<SlashCommand>` — scan `<project_path>/.claude/skills/*/SKILL.md` and `<home_dir>/.claude/skills/*/SKILL.md`. For each: read, parse frontmatter, skip if `user_invocable == false`, skip with `tracing::warn!` if unparseable. Derive name from frontmatter `name` field or parent dir name. Derive argument hint from `argument-hint` then `arguments`. Tag source. Dedup: project skill wins over personal skill with same name (R-006.2).
     - `fn discover_all_commands(project_path: &Path, home_dir: &Path) -> Vec<SlashCommand>` — merge `builtin_commands()` + `discover_skills()`. Skills shadow same-named built-ins. Sort alphabetically by name.

  4. **`mod.rs`** — Barrel exports for `builtins`, `discovery`, `frontmatter`.
  5. **Wire up** — Add `pub mod skill;` to `crates/claudius-core/src/features/mod.rs`.

- **Done when:** `cargo check -p claudius-core` passes, discovery compiles with proper error handling, built-in list has 24 entries
- **Depends on:** T-001

### T-003: Rust unit tests for frontmatter parser and discovery
- **Status:** [-]
- **Files:** `crates/claudius-core/src/features/skill/frontmatter.rs` (modify — add `#[cfg(test)]` module), `crates/claudius-core/src/features/skill/discovery.rs` (modify — add `#[cfg(test)]` module)
- **Requirements:** (testing — covers R-005.1–R-005.3, R-006.2, R-007.3, R-007.5)
- **Effort:** 3 (medium)
- **Details:**
  Add co-located `#[cfg(test)]` modules.

  **Frontmatter tests (~15 cases):**
  - Valid frontmatter with all fields → parses correctly
  - Frontmatter with only `name` and `description` → other fields are `None`
  - Missing opening `---` → returns `None`
  - Empty content → returns `None`
  - `user_invocable: false` → parsed as `false`
  - `user_invocable` missing → defaults to `true` (via `None`)
  - `argument-hint` field (hyphenated key) → maps to `argument_hint`
  - Both `arguments` and `argument-hint` present → both populated
  - Frontmatter with extra unknown keys → ignored, known keys parsed
  - Multiline description (edge case) → only first line captured
  - Frontmatter with no closing `---` → returns `None`

  **Discovery tests (~10 cases):**
  - Use `tempdir` for filesystem tests
  - Empty project/home dirs → returns only built-ins
  - Project skill discovered → tagged `ProjectSkill`
  - Personal skill discovered → tagged `PersonalSkill`
  - Same-name skill in both → project wins (R-006.2)
  - Skill with `user_invocable: false` → excluded
  - Skill with unparseable frontmatter → skipped (not error)
  - Skill without frontmatter → skipped gracefully
  - `discover_all_commands` returns built-ins + skills, sorted alphabetically
  - Skills shadow same-named built-ins

- **Done when:** `cargo test -p claudius-core -- skill` passes, all cases green
- **Depends on:** T-002

### T-004: Create Tauri command `discover_slash_commands`
- **Status:** [x]
- **Files:** `src-tauri/src/commands/skill.rs` (create), `src-tauri/src/commands/mod.rs` (modify)
- **Requirements:** R-007.1, R-007.2, R-007.6
- **Effort:** 2 (small)
- **Details:**
  Create thin Tauri command handler following established pattern.

  1. **`skill.rs`** — Single command:
     ```
     #[instrument(name = "cmd::discover_slash_commands", skip_all)]
     #[tauri::command]
     #[specta::specta]
     pub async fn discover_slash_commands(
         project_path: String,
     ) -> Result<Vec<SlashCommand>, CommandError>
     ```
     Resolve `home_dir` via `dirs::home_dir()`, call `discover_all_commands(Path::new(&project_path), &home_dir)`, return result.

  2. **Registration** — Add `pub mod skill;` to `src-tauri/src/commands/mod.rs`. Add `commands::skill::discover_slash_commands` to the `tauri::generate_handler!` list in `src-tauri/src/lib.rs` (runtime registration). Also add to the `collect_commands!` macro in the specta test in `commands/mod.rs` (type generation).

- **Done when:** `cargo check -p claudius` passes, command is registered in the Tauri app, specta generates `SlashCommand` and `SlashCommandSource` types
- **Depends on:** T-002

## Frontend Types & IPC

### T-005: Frontend types and IPC wrapper
- **Status:** [x]
- **Files:** `src/types/skill.ts` (create), `src/ipc/skill.ts` (create), `src/ipc/index.ts` (modify)
- **Requirements:** R-007.1
- **Effort:** 2 (small)
- **Details:**
  1. **`src/types/skill.ts`** — Define `SlashCommandItem` interface containing `command: SlashCommand` (from generated types), `score: number`, and `matchIndices: number[]`. This mirrors the `PaletteItem` pattern from the command palette.

  2. **`src/ipc/skill.ts`** — Typed IPC wrapper:
     ```
     export async function invokeDiscoverSlashCommands(
       projectPath: string,
     ): Promise<SlashCommand[]>
     ```
     Uses `invoke('discover_slash_commands', { projectPath })` with proper error handling.

  3. **`src/ipc/index.ts`** — Re-export skill IPC.

- **Done when:** `bun run type-check` passes, IPC wrapper compiles against generated specta types
- **Depends on:** T-004

## Shared Utilities

### T-006: Extract `buildHighlightSegments` to shared utility
- **Status:** [x]
- **Files:** `src/utils/highlightSegments.ts` (create), `src/components/CommandPalette.vue` (modify)
- **Requirements:** R-002.5
- **Effort:** 2 (small)
- **Details:**
  1. **`src/utils/highlightSegments.ts`** — Extract the `buildHighlightSegments` function currently inlined in `CommandPalette.vue`. Signature:
     ```
     export function buildHighlightSegments(
       label: string,
       matchIndices: number[],
     ): Array<{ text: string; highlighted: boolean }>
     ```
     Takes a label string and array of matched character indices, returns segments for rendering with highlight spans.

  2. **Update `CommandPalette.vue`** — Replace inline implementation with import from `@/utils/highlightSegments`. Pure refactor, no behavior change.

  Verify CommandPalette still works identically after extraction.

- **Done when:** Shared utility created, CommandPalette imports it, `bun run type-check` passes, existing CommandPalette behavior unchanged
- **Depends on:** None

### T-007: Unit tests for `highlightSegments`
- **Status:** [x]
- **Files:** `src/utils/highlightSegments.spec.ts` (create)
- **Requirements:** (testing — covers highlight segment logic)
- **Effort:** 1 (trivial)
- **Details:**
  Co-located unit tests for the extracted utility.

  Test cases:
  - Empty label → empty array
  - No match indices → single unhighlighted segment
  - All indices match → single highlighted segment
  - Alternating matches → multiple segments with correct highlight flags
  - Consecutive indices → merged into single highlighted segment
  - Indices at boundaries (first char, last char)
  - Out-of-range indices → handled gracefully

- **Done when:** All test cases pass, `bun run test -- highlightSegments` green
- **Depends on:** T-006

## Composable

### T-008: Create `useSlashAutocomplete` composable
- **Status:** [x]
- **Files:** `src/composables/useSlashAutocomplete.ts` (create)
- **Requirements:** R-001.1, R-001.2, R-001.4, R-001.5, R-002.1, R-002.2, R-002.3, R-002.4, R-003.1, R-003.2, R-003.3, R-003.4, R-003.5, R-003.6, R-005.4, R-005.5
- **Effort:** 5 (large)
- **Details:**
  Create the autocomplete state machine composable.

  **Interface:**
  ```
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

  **Key behaviors:**

  1. **Trigger detection** — Watch `text`. Open when text starts with `/` on the first line and no whitespace before cursor. Close when leading `/` deleted, text cleared, Escape pressed, item selected, or space typed after a complete command match.

  2. **Query extraction** — `text.value.split('\n')[0].slice(1).split(' ')[0]` while dropdown is open.

  3. **Scoring** — Use `fuzzyScore(query, command.name)` from `src/utils/fuzzySearch.ts`. Filter out `null` scores. Sort by `baseScore` descending. Cap at 10 items (R-001.4). Empty query = all commands alphabetically, scored at 0.

  4. **TTL cache** — Module-level cache with 5-second TTL. Fetch via `invokeDiscoverSlashCommands` on dropdown open. Show cached results immediately while async fetch runs in background (R-005.5). Update reactively when fetch resolves.

  5. **Keyboard methods** — `moveUp()`/`moveDown()` with wrapping (R-003.6). `select()` returns `/${commandname} ` or `null`. `dismiss()` sets `isOpen = false`.

  6. **Status text** — Computed string for screen reader announcements: "N commands found" or "No matching commands".

- **Done when:** Composable exports full interface, trigger/query/scoring/cache/keyboard all implemented, `bun run type-check` passes
- **Depends on:** T-005, T-006

## Components

### T-009: Create `SlashCommandDropdown.vue`
- **Status:** [x]
- **Files:** `src/components/SlashCommandDropdown.vue` (create)
- **Requirements:** R-001.3, R-001.4, R-002.5, R-004.1, R-004.2, R-004.3, R-004.4, R-004.5, R-008.1, R-008.2, R-008.5
- **Effort:** 5 (large)
- **Details:**
  Create the dropdown overlay component.

  **Props:** `open: boolean`, `items: SlashCommandItem[]`, `activeIndex: number`
  **Emits:** `select: [index: number]`, `hover: [index: number]`

  **Structure:**
  1. **Dropdown container** — `v-if="open && items.length > 0"`, `role="listbox"`, `id="slash-command-listbox"`, `aria-label="Slash command suggestions"`. Positioned above textarea via `position: absolute; bottom: 100%`. Max height for 10 items (~400px) with `overflow-y: auto`.

  2. **Each item** — `role="option"`, `aria-selected` for active item, `@click` emits select, `@mouseenter` emits hover. Shows:
     - Command name with fuzzy match highlighting via `buildHighlightSegments` (R-002.5)
     - Argument hint after name when present (R-004.4) — e.g., `/spec-new <feature>`
     - Description text (R-004.2)
     - Source badge: "built-in" / "project" / "personal" with distinct CSS classes (R-004.3)

  3. **Empty state** — `v-else-if="open && items.length === 0"` with "No matching commands" text.

  4. **Active item scroll** — Watch `activeIndex`, call `scrollIntoView({ block: 'nearest' })` via `nextTick`.

  5. **Styling** — Scoped CSS. Active item gets background highlight + left border (2 visual signals for color independence). Source badges use colored chips.

- **Done when:** Dropdown renders items with highlights/badges/hints, active item scrolls into view, ARIA attributes present, empty state shows, positioned above input
- **Depends on:** T-006, T-008

### T-010: Integrate autocomplete into `ChatInput.vue`
- **Status:** [x]
- **Files:** `src/components/ChatInput.vue` (modify)
- **Requirements:** R-001.1, R-001.2, R-001.5, R-003.1, R-003.2, R-003.3, R-003.4, R-003.5, R-008.1, R-008.2, R-008.3, R-008.4
- **Effort:** 3 (medium)
- **Details:**
  Modify ChatInput to use the autocomplete composable and render the dropdown.

  1. **New prop** — `projectPath: string` passed from SessionView.

  2. **Composable wiring:**
     ```
     const { isOpen, items, activeIndex, statusText, moveUp, moveDown, select, dismiss, handleInput } =
       useSlashAutocomplete(text, toRef(props, 'projectPath'))
     ```

  3. **Modified `handleKeydown`** — When `isOpen.value`, intercept:
     - `ArrowDown` → `preventDefault()` + `moveDown()`
     - `ArrowUp` → `preventDefault()` + `moveUp()`
     - `Enter` / `Tab` → `preventDefault()` + `select()`, replace text if non-null, `nextTick(() => adjustHeight())`
     - `Escape` → `preventDefault()` + `dismiss()`
     When closed, existing Enter-to-send behavior unchanged (R-003.5).

  4. **ARIA on textarea** — When dropdown open: `role="combobox"`, `aria-expanded="true"`, `aria-haspopup="listbox"`, `aria-controls="slash-command-listbox"`, `aria-activedescendant` pointing to active option ID. When closed: no combobox attributes.

  5. **Dropdown in template** — `<SlashCommandDropdown>` inside the container div, wired to composable state. Container needs `position: relative` if not already set.

  6. **Screen reader status** — `<div role="status" aria-live="polite" class="sr-only">{{ statusText }}</div>`

  7. **Pass `projectPath` from SessionView** — Update the SessionView template where ChatInput is used to pass the active project path prop.

- **Done when:** Typing `/` in ChatInput opens dropdown, keyboard nav works, Enter selects when open and sends when closed, ARIA attributes correct, `bun run type-check` passes
- **Depends on:** T-008, T-009

## Testing

### T-011: Unit tests for `useSlashAutocomplete`
- **Status:** [x]
- **Files:** `src/composables/useSlashAutocomplete.spec.ts` (create)
- **Requirements:** (testing — covers trigger, query, scoring, cache, keyboard)
- **Effort:** 5 (large)
- **Details:**
  Co-located unit tests for the autocomplete composable.

  **Test suites:**

  1. **Trigger detection (~8 cases):**
     - Text starts with `/` → `isOpen` becomes `true`
     - `/` mid-sentence → `isOpen` stays `false`
     - `/` on second line → `isOpen` stays `false`
     - Clearing text → `isOpen` becomes `false`
     - Deleting leading `/` → `isOpen` becomes `false`
     - Space after complete command match → `isOpen` becomes `false`
     - Empty text → `isOpen` is `false`
     - `/` followed by typing → `isOpen` stays `true`

  2. **Query extraction (~4 cases):**
     - `/com` → query is `com`
     - `/` alone → query is empty (show all)
     - `/compact some args` → dropdown closes (space after match)
     - `/multi\nline` → query from first line only

  3. **Scoring and filtering (~5 cases):**
     - Empty query → all commands shown alphabetically
     - `/com` → `compact` and `commit`-like matches score highest
     - No matches → `items` is empty
     - Results capped at 10
     - Results sorted by score descending

  4. **TTL cache (~3 cases):**
     - First open triggers IPC fetch
     - Second open within 5s uses cache (no IPC call)
     - Open after 5s triggers fresh IPC fetch

  5. **Keyboard methods (~5 cases):**
     - `moveDown()` increments `activeIndex`
     - `moveUp()` decrements `activeIndex`
     - Wrap from bottom to top
     - Wrap from top to bottom
     - `select()` returns `/{name} ` for active item
     - `select()` returns `null` when no items
     - `dismiss()` sets `isOpen = false`

  6. **Status text (~2 cases):**
     - Items present → "N commands found"
     - No items → "No matching commands"

  Mock `invokeDiscoverSlashCommands` to return a fixed command list.

  Estimated: ~27 test cases.

- **Done when:** All test cases pass, `bun run test -- useSlashAutocomplete` green
- **Depends on:** T-008

### T-012: Component tests for `SlashCommandDropdown`
- **Status:** [x]
- **Files:** `src/components/SlashCommandDropdown.spec.ts` (create)
- **Requirements:** (testing — covers rendering, ARIA, badges, highlights)
- **Effort:** 3 (medium)
- **Details:**
  Co-located component tests using Vitest + Vue Test Utils.

  Test cases:
  - Renders items when `open=true` and items non-empty
  - Hidden when `open=false`
  - Active item has `aria-selected="true"` and active CSS class
  - Non-active items have `aria-selected="false"`
  - Listbox has `role="listbox"` and correct `id`
  - Each item has `role="option"`
  - Source badges show correct label ("built-in", "project", "personal")
  - Argument hint shown when present
  - Argument hint absent when `null`
  - Click on item emits `select` with correct index
  - Mouseenter emits `hover` with correct index
  - Empty state shown when `open=true` and items empty
  - Match segments highlighted correctly
  - Description text rendered

  Estimated: ~14 test cases.

- **Done when:** All component tests pass, `bun run test -- SlashCommandDropdown` green
- **Depends on:** T-009

### T-013: Integration test for ChatInput autocomplete flow
- **Status:** [x]
- **Files:** `src/components/ChatInput.spec.ts` (create or modify)
- **Requirements:** (testing — covers full flow from `/` through selection)
- **Effort:** 2 (small)
- **Details:**
  Integration-level tests verifying the complete autocomplete flow in ChatInput.

  Test cases:
  - Typing `/` opens the dropdown
  - Typing `/com` filters to matching commands
  - ArrowDown highlights next item
  - Enter inserts selected command + space, closes dropdown
  - Tab inserts selected command + space, closes dropdown
  - Escape closes dropdown, text unchanged
  - Enter sends message when dropdown is closed
  - Enter does NOT send message when dropdown is open (key arbitration)
  - ARIA `role="combobox"` present when dropdown open, absent when closed
  - `aria-activedescendant` updates with arrow navigation
  - Screen reader status region present with `aria-live="polite"`

  Mock IPC layer. Use test factories for slash commands.

  Estimated: ~11 test cases.

- **Done when:** All integration tests pass, `bun run test -- ChatInput` green
- **Depends on:** T-010

---

## Summary

**Total:** 0/13 complete | **In Progress:** 0 | **Skipped:** 0

| ID | Title | Effort | Status |
|----|-------|--------|--------|
| T-001 | `core/skill/` types and error enum | 2 | [ ] |
| T-002 | `features/skill/` — builtins, frontmatter, discovery | 5 | [ ] |
| T-003 | Rust unit tests for frontmatter and discovery | 3 | [ ] |
| T-004 | Tauri command `discover_slash_commands` | 2 | [ ] |
| T-005 | Frontend types and IPC wrapper | 2 | [ ] |
| T-006 | Extract `buildHighlightSegments` to shared utility | 2 | [ ] |
| T-007 | Unit tests for `highlightSegments` | 1 | [ ] |
| T-008 | `useSlashAutocomplete` composable | 5 | [ ] |
| T-009 | `SlashCommandDropdown.vue` | 5 | [ ] |
| T-010 | ChatInput integration | 3 | [ ] |
| T-011 | Unit tests for `useSlashAutocomplete` | 5 | [ ] |
| T-012 | Component tests for `SlashCommandDropdown` | 3 | [ ] |
| T-013 | Integration test for ChatInput flow | 2 | [ ] |

**Dependency chain:**
```
T-001 → T-002 → T-003
                 T-002 → T-004 → T-005 → T-008 → T-009 → T-010 → T-013
                                                            T-010 → T-011
                                                   T-009 → T-012
T-006 → T-007
T-006 → T-008
```

**Parallelization:** T-001 and T-006 can run in parallel (no shared dependencies). T-003, T-007, T-011, T-012, and T-013 are all test tasks that can run as soon as their implementation dependency completes.

---

## Review

**Reviewed:** 2026-03-24 | **Verdict:** PASS WITH FINDINGS

### Codebase Conflict Check

| Check | Result |
|-------|--------|
| Files marked "Create" already exist | PASS — no conflicts. All new files (`core/skill/`, `features/skill/`, `commands/skill.rs`, `src/ipc/skill.ts`, `src/types/skill.ts`, `src/composables/useSlashAutocomplete.ts`, `src/components/SlashCommandDropdown.vue`, `src/utils/highlightSegments.ts`) do not exist. |
| `src/utils/fuzzySearch.ts` exists | PASS — confirmed, exports `fuzzyScore` with `FuzzyMatch` return type containing `baseScore` and `matchIndices`. |
| `CommandPalette.vue` has `buildHighlightSegments` | PASS — confirmed inline at line 154, ready for extraction. |
| No `serde_yaml` dependency | PASS — correct, design chose simple string parsing. |
| No existing `skill` module in core/features | PASS — clean namespace. |
| No existing `skill` commands or IPC wrappers | PASS — clean namespace. |
| `ChatInput.vue` integration surface | PASS — component is straightforward, `handleKeydown` at line 41 is a clean insertion point. No existing autocomplete or combobox logic to conflict with. |

### Blockers

**B-001: `From<SkillError> for CommandError` location mismatch**
T-001 says the `From<SkillError> for CommandError` impl goes in `core/skill/error.rs`, but every existing `From<*Error> for CommandError` impl lives in `crates/claudius-core/src/commands/error.rs` (see `From<ProviderError>`, `From<BrowserError>`, `From<SettingsError>` all in that file). The design's file inventory correctly lists `crates/claudius-core/src/commands/error.rs (Modify +15)` but T-001 contradicts this by scoping it to the error.rs it creates. The impl must go in `commands/error.rs` with a `use crate::core::skill::SkillError;` import, matching the established pattern.

**B-002: Command registration references wrong macro**
T-004 says "Add `discover_slash_commands` to the `collect_commands!` macro invocation" but the app registers commands via `tauri::generate_handler!` in `src-tauri/src/lib.rs` (line 280). The `collect_commands!` macro is only used in the ignored specta test in `commands/mod.rs`. T-004 must register the command in **both** locations: `generate_handler!` in `lib.rs` (runtime) and `collect_commands!` in the specta test (type generation).

### Warnings

**W-001: R-007.1 `config_dir` parameter dropped without trace**
Requirements R-007.1 specifies the Tauri command accepts `project_path` **and** `config_dir` parameters. The design and T-004 only accept `project_path`. If this was a deliberate design decision (personal skills always scan `~/.claude/skills/` via `dirs::home_dir()`, so `config_dir` is unnecessary), it should be documented. Otherwise R-007.1 is partially unmet.

**W-002: Dependency chain diagram has a typo for T-011**
The diagram shows `T-010 → T-011` but T-011's "Depends on" field correctly says T-008 (the composable it tests), not T-010. The ASCII diagram should read `T-008 → T-011` to match the task definition.

**W-003: T-010 does not explicitly mention modifying `SessionView`**
T-010 adds a `projectPath` prop to `ChatInput.vue` and says "Pass `projectPath` from SessionView" in step 7, but `SessionView` is not listed in the task's **Files** field. It should be listed as a modify target so the implementer knows to touch it.

### Suggestions

**S-001: R-005.6 and R-006.3 not explicitly traced to tasks**
R-005.6 ("If a skill directory is added or removed mid-session, the next rescan picks up the change") is implicitly covered by the TTL cache in T-008 but not explicitly listed in any task's Requirements field. R-006.3 ("Personal skills are badged as 'personal skill'") is covered by T-009's badge rendering but not listed in its Requirements. Add these for traceability.

**S-002: `ChatInput.spec.ts` — create vs modify ambiguity**
T-013 says "create or modify" for `ChatInput.spec.ts`. The file does not currently exist, so this should say "create".

**S-003: Consider a `TemplateError`-style pattern for `SkillError`**
The existing `TemplateError` has a `From<TemplateError> for CommandError` in `commands/error.rs` that could serve as a closer pattern reference for T-001, since `SkillError` is similarly simple (2 variants). Mention this in the task to speed implementation.

### Standards Compliance

| Standard | Status | Notes |
|----------|--------|-------|
| File placement (deterministic paths) | PASS | `core/skill/`, `features/skill/`, `commands/skill.rs`, `src/ipc/skill.ts` all follow conventions |
| Module boundaries (core never imports features) | PASS | Types/errors in core, impls in features |
| Barrel exports | PASS | T-001 and T-002 both create `mod.rs` barrels; T-005 updates `ipc/index.ts` |
| Error naming (`SkillError`) | PASS | Follows `{Module}Error` convention |
| Commit scope | PASS | `skill` is not in the current scope list but follows the pattern; should be added |
| IPC naming (snake_case) | PASS | `discover_slash_commands` |
| Naming (`@claudius/*`, `use{Name}`) | PASS | `useSlashAutocomplete` follows composable convention |
| async_trait policy | N/A | No trait-based DI needed (stateless scan) |
| Accessibility | PASS | ARIA combobox pattern, `role="listbox"`, `aria-activedescendant`, `aria-live` status region all specified |
| Test co-location | PASS | All test files co-located with source |

### Requirement Coverage

| Req | Task(s) | Covered? |
|-----|---------|----------|
| R-001.1–R-001.5 | T-008, T-009, T-010 | Yes |
| R-002.1–R-002.5 | T-006, T-008, T-009 | Yes |
| R-003.1–R-003.6 | T-008, T-010 | Yes |
| R-004.1–R-004.5 | T-009 | Yes |
| R-005.1–R-005.5 | T-002, T-008 | Yes |
| R-005.6 | T-008 (implicit) | Weak — see S-001 |
| R-006.1–R-006.2 | T-002 | Yes |
| R-006.3 | T-009 (implicit) | Weak — see S-001 |
| R-007.1 | T-004, T-005 | Partial — see W-001 (`config_dir` dropped) |
| R-007.2–R-007.5 | T-002, T-004 | Yes |
| R-007.6 | T-004 | Yes |
| R-008.1–R-008.5 | T-009, T-010 | Yes |

### Task Ordering

Dependency chain is correct with the exception of W-002 (T-011 diagram typo). All implementation tasks precede their corresponding test tasks. T-001 and T-006 are correctly identified as parallelizable roots.
