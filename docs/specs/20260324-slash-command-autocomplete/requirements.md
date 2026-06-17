# Feature: Slash Command Autocomplete

## Overview

When the user types `/` as the first character in ChatInput, a predictive autocomplete dropdown appears listing available slash commands. Commands are sourced from three locations: hardcoded CLI built-ins, project-level skills (`.claude/skills/`), and personal skills (`~/.claude/skills/`). The dropdown filters as the user types, supports fuzzy matching, and inserts the completed command on selection. This is pure UX sugar -- commands still pass through to the Claude CLI unmodified.

## Glossary

| Term | Definition |
|------|------------|
| Slash command | A `/`-prefixed directive recognized by Claude Code CLI (e.g., `/compact`, `/help`) or a skill (e.g., `/spec-new`) |
| Skill | A user-defined or project-defined command with a `SKILL.md` file containing YAML frontmatter (name, description, arguments, etc.) |
| Built-in command | A hardcoded CLI command shipped with Claude Code (static, not discovered from disk) |
| Frontmatter | YAML metadata block delimited by `---` at the top of a SKILL.md file |
| Argument hint | The `argument-hint` or `arguments` field from skill frontmatter, shown as placeholder text after the command name |

## User Stories

### US-001: Trigger autocomplete on slash
**As a** Claudius user,
**I want** an autocomplete dropdown to appear when I type `/` as the first character in the chat input,
**So that** I can discover and quickly select available commands without memorizing them.

**Acceptance Criteria:**
- [ ] R-001.1: Dropdown appears when `/` is typed as the first character on the first line of the textarea
- [ ] R-001.2: Dropdown does not appear when `/` is typed mid-sentence or on subsequent lines
- [ ] R-001.3: Dropdown is positioned above the textarea (input is at the bottom of the screen)
- [ ] R-001.4: Dropdown shows a maximum of 10 visible items with scroll for overflow
- [ ] R-001.5: Dropdown disappears when the input is cleared or the leading `/` is deleted

### US-002: Filter and fuzzy match commands
**As a** Claudius user,
**I want** the dropdown to filter results as I type characters after `/`,
**So that** I can narrow down to the command I want quickly.

**Acceptance Criteria:**
- [ ] R-002.1: Typing characters after `/` filters the list (e.g., `/com` shows `/compact`, `/commit`)
- [ ] R-002.2: Filtering uses the same fuzzy scoring algorithm as the command palette (tier-based: exact > prefix > word boundary > substring > fuzzy)
- [ ] R-002.3: Results are sorted by match score descending
- [ ] R-002.4: When no commands match the typed query, the dropdown shows an empty state or hides
- [ ] R-002.5: Matched characters are visually highlighted in the dropdown items

### US-003: Keyboard navigation and selection
**As a** Claudius user,
**I want** to navigate the dropdown with arrow keys and select with Enter or Tab,
**So that** I can complete commands without reaching for the mouse.

**Acceptance Criteria:**
- [ ] R-003.1: Arrow Up / Arrow Down navigate the highlighted item in the dropdown
- [ ] R-003.2: Enter or Tab inserts the highlighted command name (including the leading `/`) followed by a space, replacing the typed text
- [ ] R-003.3: Escape dismisses the dropdown without modifying the typed text
- [ ] R-003.4: When the dropdown is open, Enter selects the highlighted item instead of sending the message
- [ ] R-003.5: When the dropdown is dismissed or empty, Enter reverts to normal send behavior
- [ ] R-003.6: Navigation wraps around (bottom to top, top to bottom)

### US-004: Display command metadata
**As a** Claudius user,
**I want** to see a description and source for each command in the dropdown,
**So that** I can distinguish between similarly named commands and understand what they do.

**Acceptance Criteria:**
- [ ] R-004.1: Each dropdown item shows the command name (e.g., `/compact`)
- [ ] R-004.2: Each dropdown item shows a description (from skill frontmatter or hardcoded for built-ins)
- [ ] R-004.3: Each dropdown item shows a source badge: "built-in", "project skill", or "personal skill"
- [ ] R-004.4: Skills with an `arguments` or `argument-hint` field show the hint after the command name (e.g., `/spec-new <feature>`)
- [ ] R-004.5: Built-in commands without arguments show no hint

### US-005: Discover project skills dynamically
**As a** Claudius user,
**I want** the autocomplete to discover skills from my project's `.claude/skills/` directory,
**So that** project-specific commands appear without manual configuration.

**Acceptance Criteria:**
- [ ] R-005.1: Skills are discovered by scanning `<project_path>/.claude/skills/*/SKILL.md`
- [ ] R-005.2: YAML frontmatter is parsed for `name`, `description`, `arguments`, `argument-hint`, and `user_invocable` fields
- [ ] R-005.3: Skills where `user_invocable` is explicitly `false` are excluded from the dropdown
- [ ] R-005.4: Skills are rescanned on each `/` trigger (debounced, not on every keystroke)
- [ ] R-005.5: Discovery is async and does not block the UI; cached results are shown while rescan completes
- [ ] R-005.6: If a skill directory is added or removed mid-session, the next rescan picks up the change

### US-006: Discover personal skills
**As a** Claudius user,
**I want** the autocomplete to also discover skills from `~/.claude/skills/`,
**So that** my personal skills are available in every project.

**Acceptance Criteria:**
- [ ] R-006.1: Personal skills are scanned from `~/.claude/skills/*/SKILL.md` using the same parsing logic
- [ ] R-006.2: Project skills take priority over personal skills with the same name (project skill shown, personal skill hidden)
- [ ] R-006.3: Personal skills are badged as "personal skill" in the dropdown

### US-007: Backend skill discovery command
**As a** developer,
**I want** a Tauri command that discovers and returns all slash commands for a project,
**So that** the frontend can request the merged command list over IPC.

**Acceptance Criteria:**
- [ ] R-007.1: A Tauri command `discover_slash_commands` accepts `project_path` and `config_dir` parameters
- [ ] R-007.2: It scans both project-level and personal skill directories
- [ ] R-007.3: It merges discovered skills with the hardcoded built-in command list
- [ ] R-007.4: It returns `Vec<SlashCommand>` containing name, description, source, argument_hint, and user_invocable fields
- [ ] R-007.5: Skills with unparseable frontmatter are skipped with a warning log (not a hard error)
- [ ] R-007.6: The command completes in under 100ms for typical skill counts (< 50 skills)

### US-008: Accessibility
**As a** keyboard-only or screen reader user,
**I want** the autocomplete to follow the ARIA combobox pattern,
**So that** I can use it without a mouse and assistive technology can announce results.

**Acceptance Criteria:**
- [ ] R-008.1: The textarea has `role="combobox"`, `aria-expanded`, `aria-haspopup="listbox"`, and `aria-activedescendant` when the dropdown is open
- [ ] R-008.2: The dropdown list has `role="listbox"` and each item has `role="option"` with `aria-selected`
- [ ] R-008.3: Focus remains in the textarea while navigating the dropdown (virtual focus via `aria-activedescendant`)
- [ ] R-008.4: Screen readers announce the highlighted item and result count
- [ ] R-008.5: Focus-visible styling is present on the highlighted dropdown item

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| Slash trigger detection | Unit | Verify dropdown opens only when `/` is first char on first line, not mid-text |
| Fuzzy matching/scoring | Unit | Verify scoring tiers produce correct ordering for various query patterns |
| Keyboard navigation | Unit | Verify arrow keys, Enter, Tab, Escape all behave correctly |
| Enter key arbitration | Unit | Verify Enter selects from dropdown when open, sends message when closed |
| Skill frontmatter parsing | Unit (Rust) | Verify YAML parsing handles valid, invalid, and missing frontmatter |
| Skill discovery | Unit (Rust) | Verify scanning of skill directories with mock filesystem |
| Built-in + skill merge | Unit (Rust) | Verify deduplication and priority ordering |
| SlashCommandDropdown component | Unit | Verify rendering, item display, scroll behavior, source badges |
| ChatInput + dropdown integration | Integration | Verify the full flow from typing `/` through selection and insertion |
| ARIA attributes | Unit | Verify combobox, listbox, and activedescendant attributes are set correctly |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- Intercepting slash commands before sending to CLI (passthrough only)
- Handling Claudius-native commands differently from CLI commands
- Showing MCP prompts or tools in the autocomplete
- Validating command arguments (autocomplete inserts the name only)
- Replacing the textarea with a contenteditable or code editor
- Inline completion (ghost text) -- this is a dropdown overlay only
- Command history or frecency boosting for slash commands
- Multi-word argument completion after the command name

## Dependencies

- `src/components/ChatInput.vue` -- the existing textarea input where autocomplete attaches
- `docs/reference/search-scoring.md` -- fuzzy scoring algorithm to reuse or adapt
- `crates/claudius-core/src/features/browser/` -- pattern reference for Rust-side file scanning
- Claude Code SKILL.md frontmatter format -- `name`, `description`, `arguments`, `user_invocable`, `argument-hint` fields

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA combobox pattern, focus management, keyboard nav requirements |
| Search Scoring | `docs/reference/search-scoring.md` | Fuzzy matching algorithm to reuse for command filtering |
| Coding Standards | `docs/standards.md` | Module boundaries, error handling, naming conventions |
| Overlay Pattern | `docs/patterns/vue-overlay.vue` | Reference pattern for keyboard-navigable dropdown with search |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Arrow key navigation composable |
| Claude Data Integration | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for Claude Code filesystem data |
| IPC Patterns | `docs/standards.md` (IPC section) | Typed wrappers in `src/ipc/`, snake_case commands |
| Browser Scanner | `crates/claudius-core/src/features/browser/scanner.rs` | Pattern for async filesystem scanning in Rust |

## Open Questions

- [ ] OQ-001: Should the hardcoded built-in list be kept in Rust (returned by the backend command) or in TypeScript (merged client-side)? Backend is cleaner for a single source of truth; frontend is faster for the static list and avoids an IPC round-trip for built-ins.
- [ ] OQ-002: Should we debounce the skill rescan on `/` trigger, or cache with a TTL (e.g., 5 seconds)? Debounce is simpler but rescans every time; TTL reduces filesystem hits but adds staleness.
- [ ] OQ-003: The SKILL.md frontmatter uses both `arguments` and `argument-hint` -- should we prefer one field or merge them? Need to check which field Claude Code actually uses for display.

## Review

_Not yet reviewed. Run `/spec-review slash-command-autocomplete` to analyze this document against the codebase._
