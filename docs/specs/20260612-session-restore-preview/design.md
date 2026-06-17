# Design: Session Restore Preview

## Technical Overview

This feature is a frontend-only decision-support layer on the existing session preview. A new pure presentational component, `SessionOverviewCard.vue`, renders a metadata header card above the transcript inside `SessionView.vue`, built exclusively from the `SessionMeta` the workspace tab already carries (the `sessionMeta` computed in SessionView) plus the browser store's project record. Zero backend changes, zero IPC changes, zero new events: the card's primary "Resume in new split" button and a new visible-on-hover resume icon on sidebar session rows both feed the existing `open-in-terminal` emit chain that terminates in App.vue's `handleOpenInTerminal` (which already owns `terminalStore.addLeaf({ projectPath, configDir, resumeSessionId, model: null })`, the project-registry fallback, the `workspaceView = 'terminal'` switch, and the spawn log).

Architecturally this sits exactly where ADR-016 placed it: the session browser remains the structured-data surface for history (the terminal grid owns live interaction), and the preview reads JSONL-derived metadata only, never writing, per ADR-010's read-only contract. The preview's per-tab `SessionController` (ADR-014) is untouched; the card consumes data SessionView already resolves and adds no controller state.

Two small pure-utility moves support the card: SessionBar's private `formatTokens` is extracted to a shared `src/utils/formatTokens.ts` (SessionBar refactored to consume it, output byte-identical), and `src/utils/formatRelativeAge.ts` gains two companions, `formatRelativeAgeLong` ("2h ago") and `formatActiveSpan` (first-to-last duration, "3d"), sharing the existing bucket thresholds. `resolveLensLabel` is exported from `useContentPanel.ts` so the card's lens chip resolves identically to the sidebar's.

Estimated scope: ~12 SP per the approved requirements.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| `20260610-terminal-grid` | Complete (milestone closed) | Provides the entire resume path this feature promotes: `terminalStore.addLeaf` with `resumeSessionId`, App.vue's `handleOpenInTerminal`, the `open-in-terminal` emit chain through TheSidebar/SidebarContentPanel/SessionView, and the `workspaceView` switch |
| `20260610-pty-terminal-core` | Complete (transitive) | Backend `pty_spawn` honoring `resume_session_id` (spawns `claude --resume <id>`); consumed unchanged through the grid |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Embedded Terminal Architecture | `docs/adr/016-embedded-terminal-architecture.md` | Browser stays the structured-data surface for history; resume spawns interactive `claude --resume`; JSONL live tailing explicitly deferred (card is a point-in-time snapshot) |
| Claude Code Data Integration | `docs/adr/010-claude-code-data-integration.md` | Read-only contract: the card renders JSONL-derived `SessionMeta` only, never re-reads or writes |
| Session Controller Architecture | `docs/adr/014-session-controller-architecture.md` | Preview controller scope is identity/transform/pagination/scroll; the card adds no controller state and reads tab-level `sessionMeta` |
| Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | Confirms no new shortcuts or command registry entries are added (out of scope per requirements) |
| Terminal Grid design | `docs/specs/20260610-terminal-grid/design.md` | Predecessor: open-in-terminal flow (Section 5, founder ruling 4), SessionView/SessionBar/SidebarContentPanel wiring this feature extends |
| Terminal Grid requirements | `docs/specs/20260610-terminal-grid/requirements.md` | R-003.4 resume affordances whose "preview unchanged" guarantee this spec now amends |
| Terminal Pivot Roadmap | `docs/roadmaps/terminal-pivot/roadmap.md` | Milestone context for the pivot this feature extends |
| Project & Session UX | `docs/ux/project-session-ux.md` | Preview-to-resume journey, hover quick actions (P1-13), preview header concepts |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA names, `:focus-visible` formula, contrast table (`--text-secondary` ~11:1, `--accent` ~6:1, `--primary` large-text only), no color-only state |
| Coding Standards | `docs/standards.md` | Component conventions, logger module formula (`<directory>:<fileName>`), co-located tests, file placement |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | Source-of-truth for the JSONL fields behind `SessionMeta` (timestamps, counts, todo fields) |
| Session Sorting | `docs/reference/session-sorting.md` | Existing relative-age presentation in the session list (consistency reference for OQ-002) |
| Vue Component Pattern | `docs/patterns/vue-component.vue` | Baseline structure for `SessionOverviewCard.vue` |
| Loading Activity Pattern | `docs/patterns/loading-activity.md` | Checked, not triggered: the card adds no async loads |
| SessionView / SessionBar | `src/components/SessionView.vue`, `src/components/SessionBar.vue` | Existing `sessionMeta` computed, `open-in-terminal` relay, private `formatTokens` to extract |
| Sidebar session rows | `src/components/sidebar/ContentSessionRow.vue`, `SidebarContentPanel.vue`, `TheSidebar.vue` | Row layout, lens chip visual, context menu logging, emit passthrough |
| Content panel composable | `src/composables/useContentPanel.ts` | `resolveLensLabel`, title fallback chain precedent (`custom_title || last_prompt || id`) |
| App shell | `src/App.vue` | `handleOpenInTerminal` (spawn + registry fallback + view switch + log), unchanged by this feature |
| Browser types | `src/types/browser.ts` | `SessionMeta` and `ProjectRecord` shapes (sole data sources) |
| Logger | `src/utils/logger.ts` | `createLogger` bridge to `~/.claudius/logs/` |

## Technical Approach

### Section 1: SessionOverviewCard Component

New `src/components/SessionOverviewCard.vue` (Key Decision 1): pure presentational, props-driven, no store or composable access (testable without Pinia), following `docs/patterns/vue-component.vue`.

**Typed interface:**

```ts
interface Props {
  /** The previewed session's metadata. Sole data source for all card fields. */
  sessionMeta: SessionMeta
  /** Resolved project display name; raw project_id when unregistered (R-001.3). */
  projectName: string
  /** OS-native display path; raw project_id when unregistered. */
  projectPath: string
  /** Non-default lens slug (resolveLensLabel result); null hides the chip. */
  lensLabel: string | null
}

const emit = defineEmits<{
  /** Primary action activated: relay upward to the open-in-terminal chain. */
  resume: []
}>()
```

**Layout (founder wireframe, four rows):**

```
+--------------------------------------------------------------+
| h2: Fix auth token refresh      [work-acct] [feat/auth-retry] |   row 1: title + chips
| ~/dev/claudius · sonnet · 2h ago · active 3d                  |   row 2: identity/freshness
| 42 msgs (18 you / 24 claude) · 310.0k in / 12.0k out · 4/6 todos: fix tests |   row 3: progress
|                                       [ Resume in new split ] |   row 4: primary action
+--------------------------------------------------------------+
| (existing read-only transcript below, unchanged)              |
+--------------------------------------------------------------+
```

- **Row 1:** `<h2 class="session-overview__title">` with the fallback chain `custom_title || last_prompt || id` (R-001.2, matching `useContentPanel`'s row-title precedent; `||` deliberately treats empty strings as missing). Clamped to 2 lines via CSS line-clamp with a `title` attribute carrying the full text (Key Decision 4). Right side: the lens chip (when `lensLabel` non-null, R-001.4, Key Decision 6) and a git branch chip (when `git_branch` non-null, R-001.5), both mono-font token-styled chips.
- **Row 2:** dot-separated segments: `projectPath` (always), `model` (when non-null, R-001.6), last activity `formatRelativeAgeLong(last_timestamp)` (when it formats non-empty, R-001.7, Key Decision 8), and `active {formatActiveSpan(first_timestamp, last_timestamp)}` (when the span formats non-empty).
- **Row 3:** dot-separated segments: message counts `"{message_count} msgs ({user_message_count} you / {assistant_message_count} claude)"` (always; the fields are non-nullable, R-001.8), tokens `"{formatTokens(in)} in / {formatTokens(out)} out"` (hidden when both are zero, R-001.9), todos `"{todo_done_count}/{todo_total_count} todos"` plus `": {todo_current_task}"` when present, single-line ellipsis on the task with full text in `title` (R-001.10).
- **Row 4:** the primary `<button>` "Resume in new split" emitting `resume` (R-002.1, R-002.2); visually dominant (filled `--primary` background, `--text-inverse` text, the only filled element in the card).

**Graceful-null mechanics (R-001.13):** rows 2 and 3 are each built from a computed `segments: string[]` array that only pushes present values; the template renders `<span aria-hidden="true">·</span>` separators between array entries. Absent fields therefore collapse with no dangling dots, empty chips, or layout gaps by construction. A session carrying only required fields renders title (id), path, message counts, and the button.

**Null-handling matrix:**

| Field | When absent/empty | Card behavior |
|-------|-------------------|---------------|
| `custom_title` | null/empty | Title falls back to `last_prompt`, then `id` |
| `last_prompt` | null/empty (and no custom title) | Title shows the session `id` |
| Project record | not in registry | `projectName`/`projectPath` show the raw `project_id` (path-shaped per the data contract); resume still works via App.vue's existing fallback |
| `lensLabel` | null (default or unknown config dir) | Lens chip absent |
| `git_branch` | null | Branch chip absent |
| `model` | null | Segment absent |
| `last_timestamp` | null or invalid | "ago" segment absent |
| `first_timestamp` or `last_timestamp` | either null/invalid, or end before start | "active N" segment absent |
| Tokens | both totals zero | Token segment absent |
| `todo_total_count` | null or 0 | Todo segment absent entirely |
| `todo_current_task` | null (counts present) | Counts render without the task suffix |
| `total_cost_usd` | any value | Never read, never rendered (R-001.11); a test asserts no "$" or cost text appears |
| `message_count` = 0 | zero-message session | "0 msgs (0 you / 0 claude)" renders; card stays coherent |

**Styling:** all colors, spacing, and typography from existing design tokens (R-001.12): `--surface` card background, `--stroke` border, `--text-default` title, `--text-secondary` for rows 2 and 3 (~11:1, above AA per the accessibility contrast table), `--accent` for the lens chip, `--primary`/`--text-inverse` for the button, `--radius-sm`, `--transition-fast`, `--font-heading`/`--font-body`/`--font-mono`. No hard-coded color values.

### Section 2: SessionView Integration

`SessionView.vue` already resolves `sessionMeta` from the workspace tab and relays SessionBar's `open-in-terminal` action. Changes:

1. **Card render:** `<SessionOverviewCard v-if="sessionMeta && !overviewCardFailed" ...>` is inserted as a static (non-scrolling) header at the top of `.session-view`, above `.session-view__content`; the ChatThread scroll container, pagination, scroll save/restore, and SessionBar are untouched (R-001.14). When `sessionMeta` is null the card (button included) does not render and the layout is byte-identical to today; no disabled dead button (R-002.4).
2. **Prop resolution:** SessionView gains a `useBrowserStore` import and three computeds: `project` (`browserStore.projects.find((p) => p.id === meta.project_id) ?? null`), `projectName` (`project?.display_name ?? meta.project_id`), `projectPath` (`project?.display_path ?? meta.project_id`), and `lensLabel` (`project ? resolveLensLabel(meta, project) : null`, using the helper newly exported from `useContentPanel.ts`). Identity stays canonical, display uses `display_path` per the registry's documented convention.
3. **Resume relay:** the card's `resume` emit is handled by a new `handleCardResume()` that logs the action (Section 6) and emits the existing `open-in-terminal` event with `sessionMeta`, exactly like the SessionBar path (R-002.2). App.vue's handler then spawns the leaf and switches the view (R-002.3); App.vue itself is not modified (Key Decision 5).
4. **Surface logging:** SessionView gains `const log = createLogger('components:SessionView')`. Both `handleCardResume` and the existing SessionBar relay log at info with a `surface` field (`'preview:overview-card'` vs `'preview:session-bar'`) before emitting.
5. **Render-failure guard (R-004.5, Key Decision 7):** SessionView registers `onErrorCaptured`; when the failing instance is the SessionOverviewCard (component type identity check), it sets `overviewCardFailed = true`, logs a warning with the session id and error, and returns `false` to stop propagation. The preview degrades to today's card-less layout instead of a blank view or thrown render error. Errors from other children propagate as before.

SessionBar's existing "Open in terminal" button, label, tooltip, and behavior are unchanged (R-002.5); its only diff is consuming the shared `formatTokens` util (Section 4) instead of its private copy.

### Section 3: Sidebar Row Resume Affordance

**`ContentSessionRow.vue`** gains exactly one resume icon button per row (R-003.1):

```ts
defineEmits<{
  click: [event: MouseEvent]
  contextmenu: [event: MouseEvent]
  /** Resume icon activated: parent relays into the open-in-terminal chain. */
  'open-in-terminal': []
}>()
```

- Markup: a semantic `<button type="button" class="content-session__resume">` placed between the info container and the open-in-tab dot, containing a pixelarticons terminal glyph (`usePixelarticons().getSvg('terminal')`, `aria-hidden="true"`). `aria-label` and `title` are both ``Resume session ${session.title} in new split`` (R-003.3).
- Activation: `@click.stop="$emit('open-in-terminal')"`. The `.stop` modifier prevents the row's click-to-preview handler from firing (R-003.2). Enter/Space activation is native button behavior.
- Visibility: the button occupies a permanently reserved fixed-width flex slot (`flex-shrink: 0`, `align-self: center`) and toggles `opacity: 0` to `1` on `.content-session:hover` and `.content-session:focus-within` (Key Decision 9). Opacity (never `display: none` or `visibility: hidden`) keeps it in the Tab order while visually hidden; the reserved slot means title and attribute truncation behave identically whether the icon is visible or not (R-003.5). `:focus-visible` outline per the standard.
- Row click, right-click context menu (with its retained "Open in terminal" item), selection styling, and the open-in-tab indicator are untouched (R-003.4).

**`SidebarContentPanel.vue`** binds the new row emit at both ContentSessionRow call sites (ACTIVE and RECENT lists):

```ts
function handleRowOpenInTerminal(session: SessionRowData): void {
  emit('open-in-terminal', session.sessionMeta)
  log.info('open session in terminal', {
    surface: 'sidebar:session-row',
    sessionId: session.id,
    configDir: session.sessionMeta.config_dir,
  })
}
```

The existing context-menu handler's log gains `surface: 'sidebar:context-menu'` for parity (Section 6). `TheSidebar.vue` already passes `open-in-terminal` through to App.vue verbatim; no change there, and none in App.vue: both new surfaces converge on the already-tested `handleOpenInTerminal` (Key Decision 5).

### Section 4: Shared Formatting Utilities

**`src/utils/formatTokens.ts` (new, Key Decision 3):** SessionBar's private `formatTokens` moves here verbatim and both SessionBar and the card consume it:

```ts
/** Compact token count: 999 -> "999", 1200 -> "1.2k", 1500000 -> "1.5M". */
export function formatTokens(n: number): string
```

Canonical format is SessionBar's current output, unchanged: one decimal, lowercase `k` at >= 1,000, uppercase `M` at >= 1,000,000, plain digits below 1,000. The requirements wireframe's "310K" therefore renders as "310.0k"; matching the live UI beats matching the sketch (the founder directive is "match existing UI").

**`src/utils/formatRelativeAge.ts` (extended, Key Decision 2):** the existing `formatRelativeAge` (compact sidebar ages, "2h", no suffix) is untouched. Two companions are added in the same file, sharing one internal duration-bucket helper (no forked thresholds):

```ts
/** Suffixed relative age for prose surfaces: "" | "now" | "2h ago" | "3d ago". */
export function formatRelativeAgeLong(isoTimestamp: string | null): string

/** Compact duration between two timestamps: "" | "<1m" | "5m" | "3h" | "3d" | "2w" | "4mo".
 *  Returns "" when either input is null/invalid or end precedes start. */
export function formatActiveSpan(startIso: string | null, endIso: string | null): string
```

`formatRelativeAgeLong` returns "now" without a suffix (never "now ago") and "" for null/invalid input, so the card's v-if on a non-empty string collapses the segment. `formatActiveSpan` is duration-based (not now-relative), reusing the m/h/d/w/mo thresholds; the "active" word is template copy in the card, keeping the util a pure duration formatter.

**`src/composables/useContentPanel.ts`:** the private `resolveLensLabel(session, codebase)` function, currently nested inside the `useContentPanel()` body, is hoisted to module scope (beside the existing module-scope `getSessionStatus` pattern; closure-safe, it reads only its parameters) and exported so SessionView reuses the exact sidebar semantics (non-default config dir resolves to its `project_slug`; default or unknown resolves to null). No behavior change; existing composable tests already cover it.

No barrel changes: `src/utils/` and `src/components/` (root) have no `index.ts` barrels; modules are imported by path, matching every existing consumer.

### Section 5: Accessibility (R-004.1 .. R-004.3)

- **Semantic structure:** the card root is `<section class="session-overview" aria-label="Session overview">`; the title is a real `<h2>` (heading element per R-004.1). The resume button and the row affordance are semantic `<button>` elements (Enter/Space native, R-002.6).
- **Accessible names:** card button has visible text "Resume in new split" plus a `title` describing the action ("Resume this session in a new terminal split (claude --resume)"); the row button carries the session-naming `aria-label`/`title` pair (R-003.3). Separator dots, the branch/lens chip glyphs, and the row's terminal icon SVG are `aria-hidden="true"`.
- **Focus:** `:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }` and `:focus:not(:focus-visible) { outline: none; }` per the standard, on both new buttons (R-004.2). Tab order inside the card follows visual layout, ending at the primary button (the button is the card's last focusable; chips and text are non-interactive).
- **Contrast and state:** body text uses `--text-secondary` (~11:1) or stronger; `--primary` appears only as the button fill behind `--text-inverse` and as focus rings (its borderline 4.5:1 ratio is acceptable for those uses per the standard's `--primary` rule). The row affordance's hidden/visible state is opacity plus focus ring, and the chips pair color with text, so no state is color-only (R-004.3).
- **No new shortcuts:** keyboard reachability comes from natural Tab order; the command registry is untouched (out of scope, ADR-013 cited not amended).

### Section 6: Observability Plan (R-004.4, R-004.5)

Frontend logs bridge to `~/.claudius/logs/` via the existing `claudius:log:entry` pipeline. Surface identity is captured at the emitting surface (Key Decision 5), and App.vue's existing spawn log remains the terminal record of the action completing.

| Module | Logger | Logged events (level, fields) |
|--------|--------|-------------------------------|
| `SessionView.vue` | `components:SessionView` (new) | Resume from card (info: `surface: 'preview:overview-card'`, sessionId, projectId, configDir); resume from SessionBar relay (info: `surface: 'preview:session-bar'`, same fields); card render failure (warn: sessionId, error message) |
| `SidebarContentPanel.vue` | `sidebar:ContentPanel` (existing) | Row affordance (info: `surface: 'sidebar:session-row'`, sessionId, configDir); existing context-menu log gains `surface: 'sidebar:context-menu'` |
| `App.vue` | existing `app` logger | Unchanged: `handleOpenInTerminal` already logs the spawn (sessionId, projectPath, configDir) and the registry-fallback warning |

Every resume activation therefore produces two correlated entries (surface emit + App spawn) sharing `sessionId`, making per-surface usage traceable without payload changes.

### Section 7: Requirements Coverage

| Requirement | Where addressed |
|-------------|-----------------|
| R-001.1 .. R-001.13 | Sections 1, 2, 4 (card from SessionMeta + project record, title chain, fallbacks, chips, segments, null matrix, token/time utils, no cost, tokens-only styling) |
| R-001.14 | Section 2 (static header above unchanged `.session-view__content`; ChatThread/SessionBar untouched) |
| R-002.1 .. R-002.4 | Sections 1, 2 (primary button, existing emit chain, App.vue view switch unchanged, no-meta non-render) |
| R-002.5 | Section 2 and File Inventory (SessionBar behavior unchanged; formatTokens refactor is output-identical, regression spec created) |
| R-002.6 | Sections 1, 5 (semantic button, focus-visible, title) |
| R-003.1 .. R-003.5 | Section 3 (one button per row, opacity + focus-within, `.stop` propagation, aria-label/title, reserved slot layout, untouched row behaviors) |
| R-004.1 .. R-004.3 | Section 5 |
| R-004.4 | Section 6 |
| R-004.5 | Section 2 item 5 (onErrorCaptured guard, warn log, card-less fallback) |

## File Inventory

### Created

| File | Action | Description |
|------|--------|-------------|
| `src/components/SessionOverviewCard.vue` | Create | Pure presentational header card: props (`sessionMeta`, `projectName`, `projectPath`, `lensLabel`), `resume` emit, four-row layout, segment-array null handling, token-only styling |
| `src/components/SessionOverviewCard.spec.ts` | Create | Title fallback chain, every null-matrix row, segment separators (no dangling dots), token/count/time rendering, todo variants, no cost text ever, `resume` emit on click and keyboard, aria structure (h2, aria-hidden dots) |
| `src/components/SessionBar.spec.ts` | Create | Regression guard for R-002.5 (no spec exists today): "Open in terminal" button renders when `canOpenInTerminal`, emits on click, label/tooltip unchanged; token display matches shared `formatTokens` output |
| `src/components/sidebar/ContentSessionRow.spec.ts` | Create | Exactly one resume button per row, `open-in-terminal` emit on click, click does not bubble to the row click handler, aria-label/title content, button present in DOM (keyboard reachable) while visually hidden, row click/contextmenu emits unchanged |
| `src/utils/formatTokens.ts` | Create | Shared compact token formatter extracted verbatim from SessionBar |
| `src/utils/formatTokens.spec.ts` | Create | Boundaries (999/1000/999999/1000000), decimals, zero, lowercase k / uppercase M |

### Modified

| File | Action | Description |
|------|--------|-------------|
| `src/components/SessionView.vue` | Modify | Render SessionOverviewCard above content, `useBrowserStore` project/lens prop resolution, `handleCardResume` relay through the existing `open-in-terminal` emit, `components:SessionView` logger with surface fields, `onErrorCaptured` card guard |
| `src/components/SessionView.spec.ts` | Modify | Card renders above ChatThread when `sessionMeta` resolves and is absent when null; card `resume` relays as `open-in-terminal` with the correct SessionMeta; prop resolution (registered project, unregistered fallback, lens label); error-capture fallback hides the card and warns; transcript/scroll/SessionBar wiring unchanged |
| `src/components/SessionBar.vue` | Modify | Replace private `formatTokens` with the shared util import; no template, label, or behavior change |
| `src/components/sidebar/ContentSessionRow.vue` | Modify | Resume icon button (reserved slot, opacity on hover/focus-within, `.stop`, aria-label/title), new `open-in-terminal` emit |
| `src/components/sidebar/SidebarContentPanel.vue` | Modify | `handleRowOpenInTerminal` bound at both row call sites (emit + surface log); `surface` field added to the existing context-menu log |
| `src/components/sidebar/SidebarContentPanel.spec.ts` | Modify | Row resume emit relays `open-in-terminal` with the row's SessionMeta and logs the surface; context-menu path regression-guarded; row click-to-preview path unchanged |
| `src/utils/formatRelativeAge.ts` | Modify | Add `formatRelativeAgeLong` and `formatActiveSpan` sharing the bucket helper; existing export untouched |
| `src/utils/formatRelativeAge.spec.ts` | Modify | New cases: suffix behavior ("now" without suffix, "2h ago"), null/invalid empty string, span buckets (sub-minute, hours, days, weeks, multi-month), end-before-start and null-endpoint empties |
| `src/composables/useContentPanel.ts` | Modify | Hoist the nested `resolveLensLabel` to module scope and export it (no behavior change) for reuse by SessionView |

No changes to: `src/App.vue` and `src/App.spec.ts` (both surfaces converge on the existing, already-tested `handleOpenInTerminal`; see Key Decision 5 and Test Strategy), `src/components/SessionBar.vue` behavior (refactor only), `src/components/sidebar/TheSidebar.vue` (passthrough exists), `src/components/base/ContextBadge.vue` (Key Decision 6), `src/components/ChatThread.vue` and all message components, `src/stores/useTerminalStore.ts`, `src/ipc/**`, `src/test/factories.ts` (existing `makeSession`/`makeProject`/`makeSessionRowData` cover every new test's needs), `src-tauri/**`, `crates/**`.

## Data Model Changes

None. The card is a pure projection of existing `SessionMeta` and `ProjectRecord` data; nothing is persisted.

## API Changes

None. No new or modified IPC commands, events, or backend types. New frontend module API: `formatTokens` (`src/utils/formatTokens.ts`), `formatRelativeAgeLong` and `formatActiveSpan` (`src/utils/formatRelativeAge.ts`), `resolveLensLabel` re-exported from `src/composables/useContentPanel.ts`, and the `SessionOverviewCard` component contract (Section 1).

## Test Strategy

Vitest, jsdom, co-located `.spec.ts`. Mock at module boundaries only (`@/utils/logger` spied where log assertions are needed, Pinia testing store for `useBrowserStore` in SessionView tests); never mock the new utils or the card against each other. The card itself needs no Pinia, no Tauri, and no timers except `vi.setSystemTime` for relative-age determinism.

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `src/components/SessionOverviewCard.vue` | `SessionOverviewCard.spec.ts` | Full null matrix, title chain, segment joining, no cost text, emit, aria structure, line-clamp `title` attribute |
| `src/components/SessionView.vue` | `SessionView.spec.ts` (extend) | Card presence/absence, prop resolution incl. unregistered project, resume relay payload, surface logging, error-capture fallback, unchanged transcript wiring |
| `src/components/SessionBar.vue` | `SessionBar.spec.ts` (create) | R-002.5 regression: button, emit, labels; shared formatter output identical to prior private function |
| `src/components/sidebar/ContentSessionRow.vue` | `ContentSessionRow.spec.ts` (create) | Button presence, emit, propagation stop, aria, keyboard reachability, unchanged row emits |
| `src/components/sidebar/SidebarContentPanel.vue` | `SidebarContentPanel.spec.ts` (extend) | Row relay emit + log fields, context-menu regression |
| `src/utils/formatTokens.ts` | `formatTokens.spec.ts` | Boundary and format cases |
| `src/utils/formatRelativeAge.ts` | `formatRelativeAge.spec.ts` (extend) | Suffix and span edge cases (null, invalid, sub-minute, multi-month, inverted range) |

### Requirement-to-Test Mapping

| Requirements | Test location |
|--------------|---------------|
| R-001.1, R-001.14, R-002.4 | `SessionView.spec.ts` (card gating, layout unchanged, no-meta fallback) |
| R-001.2 .. R-001.13 | `SessionOverviewCard.spec.ts` (R-001.3 unregistered-project prop resolution also in `SessionView.spec.ts`) |
| R-002.1, R-002.6 | `SessionOverviewCard.spec.ts` (button prominence class, semantics, keyboard emit) |
| R-002.2, R-002.3 | `SessionView.spec.ts` (relay payload); App-level spawn + view switch already covered by the existing `App.spec.ts` `handleOpenInTerminal` suite (T-014), which both new surfaces reuse unchanged; no App delta needed |
| R-002.5 | `SessionBar.spec.ts` (new regression suite) |
| R-003.1 .. R-003.3, R-003.5 | `ContentSessionRow.spec.ts` |
| R-003.2 (relay), R-003.4 | `SidebarContentPanel.spec.ts` |
| R-004.1 .. R-004.3 | aria/focus assertions in `SessionOverviewCard.spec.ts` and `ContentSessionRow.spec.ts`; contrast/token usage by manual checklist (below) |
| R-004.4 | logger spies in `SessionView.spec.ts` and `SidebarContentPanel.spec.ts` |
| R-004.5 | error-capture case in `SessionView.spec.ts` |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `makeSession(overrides?)` | `src/test/factories.ts` | Existing SessionMeta factory; reused, not duplicated. Tests pass explicit `first_timestamp`/`last_timestamp`/todo overrides per case |
| `makeProject` / `makeSessionRowData` | `src/test/factories.ts` | Existing factories cover SessionView prop resolution and row tests |

No new factories required.

### What NOT to Test

- CSS visuals: hover opacity transition, line-clamp rendering, chip colors, focus-ring appearance (manual a11y checklist per `docs/standards/accessibility.md`)
- `TheSidebar.vue` passthrough and `App.vue` (unchanged; existing specs already cover the emit chain end)
- `ContextBadge.vue` (unchanged, not consumed here)
- The logger transport (`claudius:log:entry` emission is logger.ts's covered concern)
- Real `claude --resume` spawning (terminal-grid/pty-core territory; manual smoke: open a preview, click Resume in new split, confirm the pane resumes)

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Card component name and home (OQ-001) | `src/components/SessionOverviewCard.vue`, pure presentational, props-driven (`sessionMeta`, `projectName`, `projectPath`, `lensLabel`), single `resume` emit; SessionView owns store access | `src/components/preview/` subdirectory; card reads `useBrowserStore` itself; folding the markup into SessionView | File placement rule says component `X` goes to `src/components/X.vue`, beside its siblings SessionView/SessionBar; props-only keeps it testable without Pinia and reusable if another surface ever needs it; SessionView already resolves `sessionMeta` so it is the natural owner of the remaining lookups |
| 2 | Relative time formatting (OQ-002) | Extend `src/utils/formatRelativeAge.ts` with `formatRelativeAgeLong` (suffixed) and `formatActiveSpan` (two-timestamp duration), sharing one bucket helper | Wrapping at the call site (`{{ formatRelativeAge(ts) }} ago`, breaks on "now"); a separate new util file; pulling in a date library | One file keeps every age threshold in a single place per the OQ's "do not fork a second ad hoc formatter" instruction; the wrap-at-call-site option produces "now ago"; a library is overkill for two pure functions |
| 3 | Token formatting (OQ-003) | Extract SessionBar's `formatTokens` verbatim to `src/utils/formatTokens.ts`; canonical format is the current SessionBar output (one decimal, lowercase `k`, uppercase `M`) | Matching the wireframe's "310K" (uppercase K, no decimal); keeping two private copies | Founder directive is to match the existing UI; changing the format would churn SessionBar's rendered output and its new regression spec for zero user value; extraction kills the duplicate before the card creates a third copy |
| 4 | Title truncation (OQ-004) | CSS line-clamp at 2 lines (`-webkit-line-clamp`) with a `title` attribute carrying the full text (tooltip text capped at 300 chars) | Single-line ellipsis; character cap before render | Two lines give `last_prompt` fallbacks enough room to be recognizable while bounding card height; WebView2 (Chromium) supports line-clamp natively and ADR-009's web targets do too; a pre-render character cap duplicates what CSS does better; the tooltip cap guards against multi-KB prompts in the attribute |
| 5 | Event plumbing | No new events, no payload changes, no App.vue changes: both surfaces reuse the existing `open-in-terminal` emit chain; originating surface is captured by a structured `surface` log field at each emit site | Adding a `source` parameter to the emit chain; per-surface App.vue handlers | The chain and its App-side handler (spawn, registry fallback, view switch, log) are built and tested; threading a source through four components to reach a log statement App already writes is pure plumbing; emit-site logging satisfies R-004.4 with zero signature churn, matching how the context menu already logs locally |
| 6 | Lens binding visual (R-001.4) | Render the lens as a chip matching the sidebar's actual lens visual (`content-session__lens`: mono font, `--accent` text on a 10% accent `color-mix` background), label resolved via the exported `resolveLensLabel`; `ContextBadge.vue` is not used | Using `ContextBadge` literally as the requirement words it; a new shared LensChip component | `ContextBadge` renders context-group icon/initials squares (sidebar rail, NewSessionModal), not lens labels; the sidebar's lens badges that R-001.4 demands consistency with are the text chips in ContentSessionRow. The requirement's intent (sidebar-consistent lens rendering) is honored; its component naming is corrected here. A shared chip component is not extracted yet (two small consumers, divergent sizing); revisit if a third appears |
| 7 | Card render-failure handling (R-004.5) | `onErrorCaptured` in SessionView scoped to the card's component identity: hide the card, log warn, stop propagation | Defensive try/catch inside every card computed; a generic ErrorBoundary component | The card's computeds are already total over nullable inputs, so the guard is a backstop, not a crutch; a one-hook guard in the single consumer is simpler than a new boundary component and keeps non-card errors propagating normally |
| 8 | Last-activity timestamp source | `last_timestamp` (absent when null), per the requirement's letter, even though sidebar rows derive age from `modified_at` | `modified_at` fallback when `last_timestamp` is null | R-001.7 names `last_timestamp` explicitly and R-001.13 defines null behavior as collapse; `modified_at` is file mtime, which can drift from conversational activity (external touches), so the stricter source is also the more honest one for a decision-support card |
| 9 | Row affordance visibility mechanics | Permanently reserved fixed-width slot; `opacity: 0` toggled by `:hover`/`:focus-within`; never `display: none` | Absolute positioning over the row; conditional render on hover state | R-003.1 mandates keyboard reachability while hidden, which `display: none`/`v-if` break; a reserved slot makes R-003.5's "truncation behaves as today when the icon is visible" trivially true because layout never shifts; overlay positioning would cover the todo bar on narrow sidebars |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Stale `sessionMeta`: the workspace tab snapshots SessionMeta at open, so a card on a long-open tab can show outdated counts/timestamps after the browser store refreshes | Low | Med | Accepted: live tailing is explicitly deferred by ADR-016, and the card, transcript, and resume action all read the same snapshot so they are mutually consistent; reopening the session refreshes it. Documented as a known limitation |
| Very long `last_prompt` as title bloats the card or the `title` attribute | Low | Med | 2-line clamp bounds the layout (Key Decision 4); tooltip text capped at 300 chars; spec includes a multi-KB prompt case |
| Zero-message or skeletal sessions render a sparse card that looks broken | Low | Low | Required fields (`id`, counts, project) always render; the null matrix is the R-001.13 test fixture, including an all-nulls session |
| Unregistered project (not in registry) shows a raw canonical path as the name | Low | Med | Matches App.vue's existing resume fallback so display and behavior agree; the path is meaningful per the data contract; registry warn already logged by App.vue |
| `formatTokens` extraction silently changes SessionBar output | Med | Low | Extraction is verbatim; the new `SessionBar.spec.ts` plus `formatTokens.spec.ts` pin the exact strings |
| Requirement wording (R-001.4 "ContextBadge") vs implementation (lens chip) flagged at spec review | Low | High | Key Decision 6 documents the conflict and rationale; recommend a one-word requirements correction at review |
| Hover-revealed row icon is undiscoverable for some users | Low | Med | Three redundant resume paths exist (card button, context menu, SessionBar); the row icon is an accelerator, not the only door |
| Card pushes the transcript fold down on small windows | Low | Low | Card is content-sized (no fixed height), single-card max ~4 short rows; transcript keeps `flex: 1` and its own scroll |

## Review

_Not yet reviewed. Run `/spec-review session-restore-preview` to analyze this document against the codebase._

---

**Documentation Reference note:** no undocumented sources were discovered; every consulted document already appears in CLAUDE.md's Documentation Reference table. One requirements correction is recommended at review: R-001.4 should say "consistent with the sidebar's lens chip (ContentSessionRow)" rather than naming `ContextBadge`, which is the context-group icon badge (see Key Decision 6). The requirements testing table also assumes `SessionBar.spec.ts` exists; it does not, and this design creates it.
