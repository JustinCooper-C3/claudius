# Feature: Session Restore Preview

## Overview

Give users the information and affordances they need to decide whether to resurrect a historical Claude Code session, directly inside the existing preview tab. Resuming a session as a new terminal split already works (terminal-grid R-003.4, T-014: sidebar context menu "Open in terminal" and a small SessionBar icon both call `terminalStore.addLeaf` with a `resumeSessionId`, spawning `claude --resume <id>`). What is missing is decision support: the preview today is a raw read-only transcript with no metadata header (no title, project, branch, model, timestamps, token counts, message counts), and the resume affordances are buried. This feature adds a session overview header card above the transcript (built entirely from existing `SessionMeta` fields, zero backend changes), promotes "Resume in new split" to the primary action in that card, and adds one visible-on-hover, keyboard-reachable resume icon to sidebar session rows. ADR-016 keeps the browser as the structured-data surface for history; ADR-010's read-only contract holds (the preview reads JSONL only, never writes). Estimated scope: ~12 SP.

Founder wireframe for the header card:

```
+--------------------------------------------------------------+
| Fix auth token refresh        [work-acct] [feat/auth-retry]  |
| ~/dev/claudius  ·  sonnet  ·  2h ago  ·  active 3d           |
| 42 msgs (18 you / 24 claude)  ·  310K in / 12K out  ·  4/6 todos |
|                                       [ Resume in new split ] |
+--------------------------------------------------------------+
| (existing read-only transcript below, unchanged)             |
+--------------------------------------------------------------+
```

## Glossary

| Term | Definition |
|------|------------|
| Preview tab | The existing read-only transcript view (SessionView hosting ChatThread plus SessionBar) opened by clicking a session in the sidebar |
| Header card | The new session overview card rendered above the transcript inside the preview tab, built from `SessionMeta` |
| Resume in new split | The existing open-in-terminal path: `terminalStore.addLeaf({projectPath, configDir, resumeSessionId, model: null})`, which inserts a leaf beside the focused pane and spawns `claude --resume <id>` |
| SessionMeta | Lightweight per-session metadata extracted from the JSONL file by the browser backend (`src/types/browser.ts`); the sole data source for the header card |
| Lens badge | The sidebar's lens chip visual (as rendered by `ContentSessionRow`) showing a session's config dir / account binding |
| Active span | The elapsed time between a session's `first_timestamp` and `last_timestamp` |
| Graceful null | A missing optional field collapses its element entirely (no empty badge, no dangling separator dot) |

## User Stories

### US-001: Session overview header card in the preview
**As a** Claudius user deciding whether to resurrect a dead session,
**I want** a metadata overview card at the top of the session preview,
**So that** I can judge the session's identity, freshness, and progress at a glance before resuming it.

**Acceptance Criteria:**
- [ ] R-001.1: SessionView renders a session overview header card above the transcript whenever the previewed tab's `SessionMeta` is available; the card is built exclusively from existing `SessionMeta` fields plus the browser store's project record (no new IPC commands, no backend changes, no JSONL re-reads)
- [ ] R-001.2: The card title resolves in order: `custom_title`, else `last_prompt` (single line, ellipsis-truncated), else the session `id`
- [ ] R-001.3: The card shows the project display name and path, resolved from the browser store by `project_id`; when the project is not in the registry, the raw `project_id` path is shown instead
- [ ] R-001.4: The card shows the config dir / lens binding using the sidebar's lens chip visual (the `ContentSessionRow` chip semantics via `resolveLensLabel`), consistent with how the sidebar renders lens badges
- [ ] R-001.5: A git branch badge renders when `git_branch` is non-null and is absent (not empty) when null
- [ ] R-001.6: The model name renders when `model` is non-null and is absent when null
- [ ] R-001.7: The card shows relative timestamps: last activity derived from `last_timestamp` (e.g., "2h ago") and the active span derived from `first_timestamp` to `last_timestamp` (e.g., "active 3d"); the span element is absent when either timestamp is null
- [ ] R-001.8: The card shows message counts: total `message_count` plus the user/assistant split (`user_message_count`, `assistant_message_count`)
- [ ] R-001.9: The card shows token totals (`total_input_tokens`, `total_output_tokens`) in compact human form (e.g., "310K in / 12K out"); zero/zero renders no token element
- [ ] R-001.10: Todo progress renders when `todo_total_count` is non-null and greater than 0: done/total counts plus `todo_current_task` when present; the todo element is absent otherwise
- [ ] R-001.11: `total_cost_usd` is never rendered anywhere in the card (prior founder ruling: no cost display in the UI); a test asserts no cost text appears
- [ ] R-001.12: All card colors, spacing, and typography come from existing design tokens (CSS custom properties); no hard-coded color values
- [ ] R-001.13: Every nullable field degrades gracefully: missing branch, model, todos, custom title, or timestamps collapse their elements without dangling separators, empty badges, or layout gaps; a session with only required fields still renders a coherent card
- [ ] R-001.14: The transcript below the card is unchanged: ChatThread rendering, pagination (load older), scroll preservation, and SessionBar behavior are untouched

### US-002: Resume from the preview
**As a** Claudius user who has reviewed a session preview,
**I want** a prominent "Resume in new split" button in the header card,
**So that** resuming the session into a terminal pane is one obvious click instead of a buried icon or context menu item.

**Acceptance Criteria:**
- [ ] R-002.1: The header card contains a "Resume in new split" button styled as the card's primary action (visually dominant over all other card content)
- [ ] R-002.2: Activating the button drives the existing open-in-terminal path (the same `open-in-terminal` emit chain handled by `handleOpenInTerminal` in App.vue, ending in `terminalStore.addLeaf({projectPath, configDir, resumeSessionId, model: null})`); no spawn logic is duplicated in the card
- [ ] R-002.3: After activation, the workspace switches to the terminal view (existing `workspaceView = 'terminal'` behavior), matching the current SessionBar and context menu actions
- [ ] R-002.4: When the tab's `SessionMeta` is unavailable, the header card (including the button) does not render and the preview falls back to today's layout; no error is thrown and no disabled dead button is shown
- [ ] R-002.5: The existing resume affordances are unchanged: the SessionBar "Open in terminal" button and the sidebar context menu "Open in terminal" item keep their current behavior, labels, and tests
- [ ] R-002.6: The button is a semantic `<button>`, keyboard activable (Enter/Space), with `:focus-visible` outline styling per `docs/standards/accessibility.md` and a `title` describing the action

### US-003: Resume affordance on sidebar session rows
**As a** Claudius user scanning the session list,
**I want** a resume icon on each session row that appears on hover and keyboard focus,
**So that** I can resume a session into a split without opening the preview or the context menu.

**Acceptance Criteria:**
- [ ] R-003.1: `ContentSessionRow` renders exactly one resume icon button per row, hidden by default and shown on row hover and whenever the button (or row content) has keyboard focus (`:focus-within`); hidden means visually hidden but still keyboard reachable, not `display: none`
- [ ] R-003.2: Activating the affordance drives the same open-in-terminal path as the context menu item (emit chain through `SidebarContentPanel` to App.vue's `handleOpenInTerminal`); activation does not trigger the row's click-to-preview handler (event propagation stopped)
- [ ] R-003.3: The button is reachable in the Tab order and carries an `aria-label` that names the action and the session (e.g., "Resume session <title> in new split"); a `title` attribute mirrors it
- [ ] R-003.4: Existing row behaviors are unchanged: click opens the preview, right-click opens the context menu (which retains its "Open in terminal" item), selection and open-in-tab indicators render as before
- [ ] R-003.5: The affordance does not break row layout: title and attributes truncation behave as today when the icon is visible

### US-004: Accessibility and observability
**As a** keyboard or screen reader user (and as a developer debugging resume flows),
**I want** the new surfaces to meet the accessibility standards and log every resume action,
**So that** the feature is fully usable without a mouse and resume behavior is traceable in `~/.claudius/logs/`.

**Acceptance Criteria:**
- [ ] R-004.1: All new interactive elements have accessible names (visible text or `aria-label`); decorative icons and separator dots are `aria-hidden="true"`; the header card uses semantic structure (heading element for the title) per `docs/standards/accessibility.md`
- [ ] R-004.2: Focus indicators follow the standard: `:focus-visible` outline using the primary token, no focus ring on mouse click; Tab order through the card follows visual layout and ends at the primary button
- [ ] R-004.3: No color-only state signaling in the card or row affordance; text colors use tokens meeting the contrast table in the accessibility standard (`--text-secondary` or stronger for normal-size text)
- [ ] R-004.4: Resume activations from the header card and from the row affordance are logged via `createLogger` modules with structured fields: session id, project path, config dir, and the originating surface (e.g., `preview:overview-card`, `sidebar:session-row`), consistent with the existing `handleOpenInTerminal` and context menu logging
- [ ] R-004.5: Header card render failures degrade silently to the no-card layout with a logged warning (never a blank preview or thrown render error)

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| Header card component (new, see OQ-001) | Unit (Vue) | Title fallback chain (custom_title, last_prompt, id), graceful nulls for branch/model/todos/timestamps, token and count formatting, no `total_cost_usd` text ever rendered, primary button emit, no-meta non-render |
| `SessionView.spec.ts` (extend) | Unit (Vue) | Card renders above ChatThread when `sessionMeta` resolves, absent when null; card resume emit relays as `open-in-terminal` with the correct `SessionMeta`; transcript and scroll behavior unchanged |
| `SessionBar.spec.ts` (create) | Unit (Vue) | Existing "Open in terminal" affordance unchanged (regression guard for R-002.5); file does not exist today and is created by this feature |
| `ContentSessionRow.spec.ts` (extend or create) | Unit (Vue) | Resume icon present once per row, click stops propagation and emits, `aria-label` content, keyboard reachability, row click and contextmenu emits unchanged |
| `SidebarContentPanel.spec.ts` (extend) | Unit (Vue) | Row resume emit relays `open-in-terminal` to App.vue with the row's `SessionMeta`; context menu path regression-guarded |
| `App.spec.ts` (extend) | Unit (Vue) | Both new surfaces land in `handleOpenInTerminal`: `terminalStore.addLeaf` called with projectPath/configDir/resumeSessionId/model null, view switches to terminal, action logged |
| Time/token formatting helpers (if extracted, see OQ-002/OQ-003) | Unit | Relative age, active span, and compact token formatting edge cases (null, zero, sub-minute, multi-month) |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts` (a `SessionMeta` factory already exists; extend rather than duplicate)
- Mock external dependencies (IPC, localStorage, Tauri APIs, terminal store where appropriate), not internal modules

## Out of Scope

- JSONL live tailing and cross-restart pane-to-session correlation (deferred per ADR-016)
- Any change to the placeholder pane contract (fresh spawn, explicit Start)
- New preview surfaces: no sidebar peek panel, no quick-look modal, no in-grid preview pane (founder ruling: one surface, the existing preview tab)
- Backend or IPC changes: `SessionMeta` already carries every field the card needs
- Cost display in any form (`total_cost_usd` stays hidden per prior founder ruling)
- Transcript rendering changes (ChatThread, pagination, message components untouched)
- Removing or restyling the existing SessionBar icon or context menu item
- New keyboard shortcuts or command registry entries for resume
- ADR changes (ADR-016 and ADR-010 are cited, not amended)

## Dependencies

- **`20260610-terminal-grid` (predecessor spec, hard dependency):** the open-in-terminal path this feature promotes; `terminalStore.addLeaf` leaf insertion beside the focused pane, resume-bound spawn via pty-terminal-core's `resume_session_id`
- `SessionMeta` shape in `src/types/browser.ts` (id, project_id, config_dir, timestamps, last_prompt, model, git_branch, message/token counts, todo fields, custom_title, slug)
- `useBrowserStore`: project record lookup (`display_name`, `path`) by `project_id`
- Existing components: `SessionView.vue`, `SessionBar.vue`, `SidebarContentPanel.vue`, `ContentSessionRow.vue` (lens chip visual + `resolveLensLabel` semantics)
- App.vue `handleOpenInTerminal` and the `workspaceView` switch
- `formatRelativeAge` (`src/utils/formatRelativeAge.ts`) for relative timestamps (see OQ-002)
- `createLogger` (`src/utils/logger.ts`) and the log bridge to `~/.claudius/logs/`
- App design tokens (Ink-Pixel design system) for card theming

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Embedded Terminal Architecture | `docs/adr/016-embedded-terminal-architecture.md` | Browser stays the structured-data surface for history; resume spawns interactive `claude --resume`; JSONL tailing explicitly deferred |
| Claude Code Data Integration | `docs/adr/010-claude-code-data-integration.md` | Read-only contract: the preview and header card read JSONL-derived metadata only, never write |
| Terminal Grid Requirements | `docs/specs/20260610-terminal-grid/requirements.md` | Predecessor spec; R-003.4 "Open in terminal" action and preview-unchanged guarantee this feature now amends |
| Terminal Pivot Roadmap | `docs/roadmaps/terminal-pivot/roadmap.md` | Milestone context for the pivot this feature extends |
| Project & Session UX | `docs/ux/project-session-ux.md` | Preview-to-resume journey, hover quick actions (P1-13), preview header action concepts |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA, focus-visible, keyboard reachability, contrast tokens, no color-only state |
| Coding Standards | `docs/standards.md` | Component conventions, logging requirements, co-located tests |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | Source-of-truth for the JSONL fields behind `SessionMeta` |
| Session Sorting | `docs/reference/session-sorting.md` | Existing relative-age presentation in the session list (consistency reference) |
| Vue Component Pattern | `docs/patterns/vue-component.vue` | Baseline for the new header card component |
| Loading Activity Pattern | `docs/patterns/loading-activity.md` | Not triggered (no async loads added) but checked during discovery |
| Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | Confirms no new shortcuts are registered by this feature |

## Open Questions

- [ ] OQ-001: **Card component home and name.** Recommendation: `src/components/SessionOverviewCard.vue` (sibling of SessionView/SessionBar), props-driven (`sessionMeta`, resolved project record), emitting `resume`. Confirm name and placement in design.
- [ ] OQ-002: **Relative time formatting reuse.** `formatRelativeAge` produces compact sidebar ages ("2h") with no "ago" suffix and is now-relative only; the card needs "2h ago" and a first-to-last duration ("active 3d"). Wrap/extend the existing util versus add a small companion (e.g., `formatTimeSpan`) in the same file. Design decides; do not fork a second ad hoc formatter.
- [ ] OQ-003: **Token count formatting.** SessionBar's local `formatTokens` renders "1.2k / 310.0K-style" lowercase k; the wireframe shows "310K". Decide the canonical compact format and whether to extract a shared `formatTokens` util consumed by both SessionBar and the card.
- [ ] OQ-004: **`last_prompt` title truncation.** When falling back to `last_prompt` as the title, pick the truncation approach (pure CSS ellipsis versus a character cap before render) and the cap length if any.

## Review

_Not yet reviewed. Run `/spec-review session-restore-preview` to analyze this document against the codebase._
