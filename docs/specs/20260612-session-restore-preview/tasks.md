# Tasks: Session Restore Preview

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

## Prerequisites (cross-spec dependencies, no tasks here)

- **`20260610-terminal-grid` (hard dependency, milestone closed):** provides the entire resume path this spec promotes: `terminalStore.addLeaf({ projectPath, configDir, resumeSessionId, model: null })`, App.vue's `handleOpenInTerminal` (spawn, registry fallback, `workspaceView = 'terminal'` switch, action log), and the `open-in-terminal` emit chain through SessionView/SessionBar/SidebarContentPanel/TheSidebar. This spec touches zero backend files and does not modify `src/App.vue`, `src/components/sidebar/TheSidebar.vue`, `src/stores/useTerminalStore.ts`, or anything under `src/ipc/`; both new surfaces converge on the already-tested handler (design Key Decision 5).
- **`20260610-pty-terminal-core` (transitive):** backend `pty_spawn` honoring `resume_session_id`; consumed unchanged through the grid.

---

## Setup

### T-001: Extract shared `formatTokens` util and refactor SessionBar
- **Status:** [x]
- **Files:** `src/utils/formatTokens.ts`, `src/components/SessionBar.vue`
- **Requirements:** R-001.9, R-002.5
- **Effort:** S
- **Details:** Per design Section 4 and Key Decision 3: move SessionBar's private `formatTokens` (line ~90) verbatim to a new `src/utils/formatTokens.ts` with the documented contract (999 -> "999", 1200 -> "1.2k", 1500000 -> "1.5M"; one decimal, lowercase `k` at >= 1,000, uppercase `M` at >= 1,000,000) and refactor SessionBar.vue to import it. The canonical compact format is SessionBar's current output, unchanged (founder directive: match the existing UI, not the requirements wireframe's "310K"). No template, label, tooltip, or behavior change in SessionBar (R-002.5 guard); the "Open in terminal" button is untouched. No barrel changes: `src/utils/` has no `index.ts`; import by path like every existing consumer.
- **Done when:** `formatTokens` exported from the new util; SessionBar renders byte-identical token text (manual diff of the rendered string for a sample value pair); `bunx vue-tsc --noEmit -p tsconfig.build.json` passes.
- **Depends on:** None (prerequisite specs only)

### T-002: Extend `formatRelativeAge` with long-age and active-span formatters
- **Status:** [x]
- **Files:** `src/utils/formatRelativeAge.ts`
- **Requirements:** R-001.7
- **Effort:** M
- **Details:** Per design Section 4 and Key Decision 2: keep the existing `formatRelativeAge` export untouched (compact sidebar ages, "2h", no suffix; consistency reference `docs/reference/session-sorting.md`) and add two companions in the same file, sharing one internal duration-bucket helper so thresholds are never forked: `formatRelativeAgeLong(isoTimestamp: string | null): string` returning "" | "now" | "2h ago" | "3d ago" ("now" carries no suffix, never "now ago"; "" for null/invalid input so the card's v-if collapses the segment) and `formatActiveSpan(startIso: string | null, endIso: string | null): string` returning "" | "<1m" | "5m" | "3h" | "3d" | "2w" | "4mo" (pure duration between two timestamps, reusing the m/h/d/w/mo buckets; "" when either input is null/invalid or end precedes start). The "active" word is template copy in the card, not part of the util output.
- **Done when:** Both new functions exported beside the untouched original; a quick REPL/spec sanity check shows "" on null, "now" without suffix, and bucket parity with `formatRelativeAge`; `bunx vue-tsc --noEmit -p tsconfig.build.json` passes.
- **Depends on:** None

### T-003: Export `resolveLensLabel` from `useContentPanel`
- **Status:** [x]
- **Files:** `src/composables/useContentPanel.ts`
- **Requirements:** R-001.4
- **Effort:** S
- **Details:** Per design Section 4 (amended per review B-001): the existing private `resolveLensLabel(session: SessionMeta, codebase: ProjectRecord): string | null` is currently nested inside the `useContentPanel()` body (`useContentPanel.ts:82-150`) and cannot be exported in place. Hoist it to module scope beside the `getSessionStatus` pattern (line 26); the hoist is closure-safe (it reads only its parameters). Then export it so SessionView (T-005) reuses the exact sidebar lens semantics (non-default config dir resolves to its `project_slug`; default or unknown resolves to null). Zero behavior change; the composable's internal call site keeps working and existing composable tests stay green. Note the requirements wording correction recorded in design Key Decision 6: the card renders the sidebar's lens chip visual, not `ContextBadge` (which is the context-group icon badge); `ContextBadge.vue` is not consumed by this feature.
- **Done when:** `resolveLensLabel` importable from `@/composables/useContentPanel`; existing `useContentPanel` specs pass unchanged; `bunx vue-tsc --noEmit -p tsconfig.build.json` passes.
- **Depends on:** None

## Core Implementation

### T-004: SessionOverviewCard component (`SessionOverviewCard.vue`)
- **Status:** [x]
- **Note (2026-06-12):** `projectName` is not placed in a layout row by the design wireframe; it is exposed as the `title` tooltip on the projectPath segment (R-001.3 display-name surfacing without altering the approved wireframe).
- **Files:** `src/components/SessionOverviewCard.vue`
- **Requirements:** R-001.2, R-001.3, R-001.4, R-001.5, R-001.6, R-001.7, R-001.8, R-001.9, R-001.10, R-001.11, R-001.12, R-001.13, R-002.1, R-002.6, R-004.1, R-004.2, R-004.3
- **Effort:** L
- **Details:** Per design Section 1 and `docs/patterns/vue-component.vue`: pure presentational, props-driven (`sessionMeta: SessionMeta`, `projectName: string`, `projectPath: string`, `lensLabel: string | null`), single `resume: []` emit, no store/composable/IPC access (testable without Pinia). Four-row layout per the founder wireframe. Row 1: `<h2 class="session-overview__title">` with the fallback chain `custom_title || last_prompt || id` (R-001.2; `||` deliberately treats empty strings as missing, matching `useContentPanel`'s row-title precedent), 2-line CSS line-clamp with a `title` attribute carrying the full text capped at 300 chars (Key Decision 4); right side: lens chip when `lensLabel` non-null (sidebar `content-session__lens` visual: mono font, `--accent` text on 10% accent `color-mix`, R-001.4 per Key Decision 6) and git branch chip when `git_branch` non-null (R-001.5). Row 2 and Row 3 are each built from a computed `segments: string[]` that only pushes present values; the template renders `<span aria-hidden="true">·</span>` separators between entries so absent fields collapse with no dangling dots by construction (R-001.13). Row 2 segments: `projectPath` (always, R-001.3 display side), `model` when non-null (R-001.6), `formatRelativeAgeLong(last_timestamp)` when non-empty, and `active {formatActiveSpan(first_timestamp, last_timestamp)}` when non-empty (R-001.7; `last_timestamp` is the source per Key Decision 8, no `modified_at` fallback). Row 3 segments: `"{message_count} msgs ({user_message_count} you / {assistant_message_count} claude)"` always (R-001.8), `"{formatTokens(in)} in / {formatTokens(out)} out"` hidden when both totals are zero (R-001.9), and `"{todo_done_count}/{todo_total_count} todos"` plus `": {todo_current_task}"` when present (single-line ellipsis, full text in `title`), absent when `todo_total_count` is null or 0 (R-001.10). Row 4: primary `<button>` "Resume in new split" emitting `resume`, the only filled element (`--primary` background, `--text-inverse` text), semantic button with native Enter/Space, `title` "Resume this session in a new terminal split (claude --resume)", `:focus-visible` outline per `docs/standards/accessibility.md` (R-002.1, R-002.6). `total_cost_usd` is never read or rendered (R-001.11, prior founder ruling). All colors/spacing/typography from existing design tokens, no hard-coded color values (R-001.12): `--surface`, `--stroke`, `--text-default`, `--text-secondary` (~11:1) for rows 2-3, `--accent`, `--primary`/`--text-inverse`, `--radius-sm`, `--transition-fast`, font tokens. Accessibility (design Section 5): card root `<section class="session-overview" aria-label="Session overview">`, real `<h2>` heading, separator dots and chip glyphs `aria-hidden="true"`, no color-only state, Tab order ends at the primary button (R-004.1, R-004.2, R-004.3). Implement the full null-handling matrix from design Section 1 so a session with only required fields renders title (id), path, message counts, and the button.
- **Done when:** Component compiles and renders every null-matrix row coherently (spot-check via a scratch mount or the T-009 spec skeleton); no `useBrowserStore`/IPC imports; no `total_cost_usd` reference anywhere in the file; `bunx vue-tsc --noEmit -p tsconfig.build.json` passes.
- **Depends on:** T-001, T-002

## Integration

### T-005: SessionView integration (card render, prop resolution, resume relay, error guard)
- **Status:** [x]
- **Note (2026-06-12):** The design-mandated `useBrowserStore()` call broke the existing SessionView.spec.ts harness (no Pinia plugin in its mount helper). The one-line fix (`plugins: [createPinia()]` in `mountSessionView`) was pulled forward from T-012 by the orchestrator; suite back to 16/16 green. T-012's extension builds on that harness.
- **Files:** `src/components/SessionView.vue`
- **Requirements:** R-001.1, R-001.3, R-001.14, R-002.2, R-002.3, R-002.4, R-004.4, R-004.5
- **Effort:** M
- **Details:** Per design Section 2. (1) Render `<SessionOverviewCard v-if="sessionMeta && !overviewCardFailed" ...>` as a static non-scrolling header at the top of `.session-view`, above `.session-view__content`; the ChatThread scroll container, pagination, scroll save/restore, and SessionBar are untouched (R-001.14); when the existing `sessionMeta` computed is null the card (button included) does not render and the layout is byte-identical to today, no disabled dead button (R-002.4). The card is built exclusively from `SessionMeta` plus the browser store's project record: no new IPC, no backend changes, no JSONL re-reads (R-001.1, ADR-010 read-only contract). (2) Prop resolution: import `useBrowserStore` and add computeds `project` (`browserStore.projects.find((p) => p.id === meta.project_id) ?? null`), `projectName` (`project?.display_name ?? meta.project_id`), `projectPath` (`project?.display_path ?? meta.project_id`), and `lensLabel` (`project ? resolveLensLabel(meta, project) : null` via the T-003 export); unregistered projects fall back to the raw `project_id` (R-001.3). (3) Resume relay: new `handleCardResume()` logs then emits the existing `open-in-terminal` event with `sessionMeta`, exactly like the SessionBar path (R-002.2); App.vue's handler then spawns the leaf and switches the view (R-002.3); App.vue is NOT modified (Key Decision 5). (4) Logging (R-004.4, design Section 6): add `const log = createLogger('components:SessionView')`; both `handleCardResume` and the existing SessionBar relay log at info with `surface` (`'preview:overview-card'` vs `'preview:session-bar'`), sessionId, projectId, configDir before emitting. (5) Render-failure guard (R-004.5, Key Decision 7): `onErrorCaptured` scoped to the SessionOverviewCard component identity sets `overviewCardFailed = true`, logs a warning with session id and error, and returns `false`; other children's errors propagate as before.
- **Done when:** Card renders above the transcript when a previewed tab has `sessionMeta` and is absent when null; resume click reaches the terminal grid via the existing chain in a `cargo tauri dev` smoke; both surface logs appear in the console/log bridge; `bunx vue-tsc --noEmit -p tsconfig.build.json` passes.
- **Depends on:** T-003, T-004

### T-006: Sidebar row resume affordance (`ContentSessionRow.vue`)
- **Status:** [x]
- **Note (2026-06-12):** Row now transitively imports `usePixelarticons` (eager 2200-SVG glob), putting SidebarContentPanel.spec.ts cold-cache runs near the 5s timeout. T-011 and T-012 must add the standard `vi.mock('@/composables/usePixelarticons', ...)` to their spec files (same pattern as TerminalPane.spec.ts).
- **Files:** `src/components/sidebar/ContentSessionRow.vue`
- **Requirements:** R-003.1, R-003.2, R-003.3, R-003.4, R-003.5, R-004.1, R-004.2, R-004.3
- **Effort:** M
- **Details:** Per design Section 3: add exactly one resume icon button per row (R-003.1) and a new `'open-in-terminal': []` emit beside the existing `click`/`contextmenu` emits. Markup: semantic `<button type="button" class="content-session__resume">` between the info container and the open-in-tab dot, containing a pixelarticons terminal glyph (`usePixelarticons().getSvg('terminal')`, `aria-hidden="true"`); `aria-label` and `title` both `` `Resume session ${session.title} in new split` `` (R-003.3, R-004.1). Activation: `@click.stop="$emit('open-in-terminal')"` so the row's click-to-preview handler never fires (R-003.2); Enter/Space is native button behavior. Visibility (Key Decision 9): permanently reserved fixed-width flex slot (`flex-shrink: 0`, `align-self: center`) toggling `opacity: 0` to `1` on `.content-session:hover` and `.content-session:focus-within`; never `display: none` or `visibility: hidden`, keeping the button in Tab order while visually hidden, and the reserved slot keeps title/attribute truncation identical whether visible or not (R-003.5). `:focus-visible` outline with the primary token, no mouse focus ring (R-004.2); state is opacity plus focus ring, not color-only (R-004.3). Row click, right-click context menu (with its retained "Open in terminal" item), selection styling, and the open-in-tab indicator are untouched (R-003.4).
- **Done when:** Row shows the icon on hover and on keyboard focus, activating it does not open the preview, and existing row interactions behave exactly as before in a `cargo tauri dev` smoke; `bunx vue-tsc --noEmit -p tsconfig.build.json` passes.
- **Depends on:** T-005 (no shared files, but serialized to keep one task in progress and land the preview surface first; the emit contract here mirrors what T-007 relays)

### T-007: Sidebar panel relay and surface logging (`SidebarContentPanel.vue`)
- **Status:** [x]
- **Note (2026-06-12):** The standard `usePixelarticons` mock was added to SidebarContentPanel.spec.ts here (authorized T-006 contingency: cold-cache timeout); T-012 must not duplicate it. ContentSessionRow.vue's CRLF format error was fixed by the orchestrator via `biome check --write` (row spec still 12/12).
- **Files:** `src/components/sidebar/SidebarContentPanel.vue`
- **Requirements:** R-003.2, R-004.4
- **Effort:** S
- **Details:** Per design Section 3: bind the new row emit at BOTH ContentSessionRow call sites (ACTIVE and RECENT lists) to a new `handleRowOpenInTerminal(session: SessionRowData)` that emits the existing `open-in-terminal` with `session.sessionMeta` and logs at info via the existing `sidebar:ContentPanel` logger with `surface: 'sidebar:session-row'`, sessionId, configDir (R-003.2, R-004.4). Add `surface: 'sidebar:context-menu'` to the existing context-menu handler's log for parity (design Section 6). `TheSidebar.vue` already passes `open-in-terminal` through to App.vue verbatim; do not touch it, and do not touch App.vue (both new surfaces converge on the existing `handleOpenInTerminal`, Key Decision 5).
- **Done when:** Row icon activation in `cargo tauri dev` spawns a resume-bound pane and switches to the terminal view via the existing chain; both ACTIVE and RECENT rows wired; surface fields visible in logs; `bunx vue-tsc --noEmit -p tsconfig.build.json` passes.
- **Depends on:** T-006

## Testing

### T-008: Formatting util tests (`formatTokens.spec.ts` create, `formatRelativeAge.spec.ts` extend)
- **Status:** [x]
- **Files:** `src/utils/formatTokens.spec.ts`, `src/utils/formatRelativeAge.spec.ts`
- **Requirements:** R-001.7, R-001.9
- **Effort:** S
- **Details:** Pure-function specs, no mocks beyond `vi.setSystemTime` for relative-age determinism (design Test Strategy). `formatTokens.spec.ts` (create): boundaries 999/1000/999999/1000000, one-decimal output, zero, lowercase `k` / uppercase `M` (pins the exact strings so the T-001 extraction cannot silently change SessionBar output). `formatRelativeAge.spec.ts` (extend; this file already exists, so verify the modification actually landed with grep per the agent-integration-tasks caution): `formatRelativeAgeLong` suffix behavior ("now" without suffix, "2h ago"), "" on null/invalid; `formatActiveSpan` buckets (sub-minute, hours, days, weeks, multi-month), "" on null endpoints, invalid input, and end-before-start; existing `formatRelativeAge` cases untouched.
- **Done when:** Both specs pass; `grep -n "formatRelativeAgeLong\|formatActiveSpan" src/utils/formatRelativeAge.spec.ts` confirms the extension landed. Expected range: 12 to 18 tests across both files.
- **Depends on:** T-001, T-002

### T-009: SessionOverviewCard component tests (`SessionOverviewCard.spec.ts`)
- **Status:** [x]
- **Files:** `src/components/SessionOverviewCard.spec.ts`
- **Requirements:** R-001.2, R-001.3, R-001.4, R-001.5, R-001.6, R-001.7, R-001.8, R-001.9, R-001.10, R-001.11, R-001.12, R-001.13, R-002.1, R-002.6, R-004.1, R-004.2
- **Effort:** M
- **Details:** Vue Test Utils, jsdom, no Pinia and no IPC mocks (the card is props-only); reuse the existing `makeSession` factory from `src/test/factories.ts` with explicit `first_timestamp`/`last_timestamp`/todo overrides per case (do NOT add new factories, design Test Helpers). Cover: title fallback chain (`custom_title`, then `last_prompt`, then `id`; empty strings treated as missing) and the line-clamp `title` attribute including the 300-char tooltip cap with a multi-KB prompt case; every row of the design's null-handling matrix including the all-nulls minimal session (coherent card with id, path, counts, button) and the zero-message session (R-001.13); segment joining with no dangling separator dots and `aria-hidden` on dots; lens and branch chips present/absent (R-001.4, R-001.5); model and timestamp segments (R-001.6, R-001.7 via `vi.setSystemTime`); message counts, token formatting and the both-zero collapse, todo variants with and without `todo_current_task` (R-001.8, R-001.9, R-001.10); the cost assertion: no "$" and no cost text ever rendered for a `SessionMeta` carrying a non-null `total_cost_usd` (R-001.11); no hard-coded hex/rgb colors in the SFC source (R-001.12, string-level assertion or manual check noted in the spec); `resume` emit on click and on keyboard (Enter/Space) activation of the semantic button, button prominence class present (R-002.1, R-002.6); aria structure: `section` with `aria-label`, `<h2>` heading, button `title` (R-004.1, R-004.2).
- **Done when:** Spec passes; the full null matrix and the no-cost assertion are present. Expected range: 20 to 28 tests.
- **Depends on:** T-004

### T-010: SessionBar regression tests (`SessionBar.spec.ts` create)
- **Status:** [x]
- **Files:** `src/components/SessionBar.spec.ts`
- **Requirements:** R-002.5
- **Effort:** S
- **Details:** New regression suite (no spec exists today, per the design trailer note): "Open in terminal" button renders when `canOpenInTerminal` and is absent otherwise; emits on click; label and tooltip strings unchanged; token display matches the shared `formatTokens` output exactly (guards the T-001 extraction). Mock at module boundaries only per the design Test Strategy; do not mock `formatTokens` itself.
- **Done when:** Spec passes; the pinned label/tooltip and token strings match the pre-refactor UI. Expected range: 5 to 8 tests.
- **Depends on:** T-001

### T-011: ContentSessionRow tests (`ContentSessionRow.spec.ts` create)
- **Status:** [x]
- **Files:** `src/components/sidebar/ContentSessionRow.spec.ts`
- **Requirements:** R-003.1, R-003.2, R-003.3, R-003.4, R-003.5, R-004.1, R-004.2
- **Effort:** M
- **Details:** Vue Test Utils with the existing `makeSessionRowData` factory. Cover: exactly one resume button per row (R-003.1); `open-in-terminal` emit on click and that the click does NOT bubble to the row's click handler (no `click` emit alongside, R-003.2); `aria-label`/`title` content naming the action and the session title (R-003.3); the button is present in the DOM and focusable while visually hidden (opacity styling, not `display: none`; keyboard reachability, R-003.1, R-004.2); row `click` and `contextmenu` emits unchanged, selection and open-in-tab indicator rendering unchanged (R-003.4); the reserved-slot layout leaves the row's title/attribute truncation structure intact (R-003.5, structural assertion on the slot element); decorative icon SVG `aria-hidden` (R-004.1).
- **Done when:** Spec passes; the propagation-stop and keyboard-reachability assertions are present. Expected range: 8 to 12 tests.
- **Depends on:** T-006

### T-012: Integration delta tests (`SessionView.spec.ts`, `SidebarContentPanel.spec.ts` extend; `App.spec.ts` coverage verify)
- **Status:** [x]
- **Note (2026-06-12):** 13 new tests (9 SessionView card integration, 4 SidebarContentPanel relay/logging). App.spec.ts verified-only, no edit (existing T-014 suite covers the spawn payload and view switch). ACTIVE-list row coverage structurally impossible (static-idle `getSessionStatus`); RECENT path exercises the shared handler, documented in-spec. SessionView.spec.ts had a pre-existing CRLF format error, normalized via `biome check --write`.
- **Files:** `src/components/SessionView.spec.ts`, `src/components/sidebar/SidebarContentPanel.spec.ts`, `src/App.spec.ts` (verify only; existing T-014-era coverage of the `addLeaf` payload and `workspaceView` switch at App.spec.ts:565-645 already satisfies the app-level contract, per review S-002)
- **Requirements:** R-001.1, R-001.3, R-001.14, R-002.2, R-002.3, R-002.4, R-003.2, R-003.4, R-004.4, R-004.5
- **Effort:** M
- **Details:** Extend the existing specs (these files already exist; verify each modification actually landed with grep per the agent-integration-tasks caution). `SessionView.spec.ts`: card renders above ChatThread when the tab's `sessionMeta` resolves and is absent when null with no disabled button (R-001.1, R-002.4); prop resolution for a registered project (display name/path, lens label) and the unregistered fallback to raw `project_id` (R-001.3); the card's `resume` emit relays upward as `open-in-terminal` carrying the correct `SessionMeta` (R-002.2); surface logging asserted via a `@/utils/logger` spy for both `preview:overview-card` and `preview:session-bar` (R-004.4); the error-capture case: a card render throw hides the card, logs a warning, and leaves the transcript rendering (R-004.5); transcript/scroll/SessionBar wiring assertions unchanged (R-001.14). Use a Pinia testing store for `useBrowserStore`. `SidebarContentPanel.spec.ts`: row resume emit relays `open-in-terminal` with the row's `SessionMeta` from both ACTIVE and RECENT lists and logs `surface: 'sidebar:session-row'` (R-003.2, R-004.4); context-menu path regression-guarded including its retained "Open in terminal" item; row click-to-preview path unchanged (R-003.4). `App.spec.ts`: per the design Test Strategy, App.vue is unchanged and the existing `handleOpenInTerminal` suite (terminal-grid T-014) already covers spawn payload (`addLeaf` with projectPath/configDir/resumeSessionId/model null) and the view switch (R-002.2, R-002.3); verify by grep/read that the coverage exists, and extend `App.spec.ts` only if a real gap is found (any modification grep-verified).
- **Done when:** All touched specs pass; `grep -n "SessionOverviewCard" src/components/SessionView.spec.ts` and `grep -n "open-in-terminal" src/components/sidebar/SidebarContentPanel.spec.ts` confirm the extensions landed; App-level coverage of spawn + view switch confirmed and noted in this task. Expected range: 12 to 18 new or updated tests.
- **Depends on:** T-005, T-007, T-009 (T-009 ordered first so card test patterns are established before the relay specs reuse them)

### T-013: Full verification pass
- **Status:** [x]
- **Note (2026-06-14):** All automatable gates green: `bun run test` 1128/1128 across 75 files; `bunx vue-tsc --noEmit -p tsconfig.build.json` exit 0; `bunx biome check` exit 0 on all 15 touched files (the 63 residual warnings are the repo-standard Vue-template `noUnusedVariables` false positives and spec-file `noNonNullAssertion`, not errors). Cost grep returns nothing for the five components (R-001.11). No-change list verified clean via `git status --porcelain` (App.vue, TheSidebar.vue, ContextBadge.vue, src/ipc/, src/test/factories.ts, src-tauri/, crates/ all untouched). Five modified files (SessionView.vue, SessionBar.vue, formatRelativeAge.ts, formatRelativeAge.spec.ts, useContentPanel.ts) had CRLF reintroduced into their script blocks by the Windows Edit/Write tooling after the sub-agents normalized them; re-normalized to LF via `biome check --write` (diff confirmed content-only, no line-ending explosion; blob stays LF under autocrlf=true). Requirements sweep: every R-001.x through R-004.x ID is covered by at least one task. **Manual a11y visual spot-check (R-004.3 via `cargo tauri dev`) is PENDING USER VERIFICATION:** it requires live GUI inspection (focus-ring visibility on the card button and row icon, Tab order ending at the primary button, `--text-secondary` contrast, hover/focus reveal of the row icon) and cannot be performed headlessly. Unit-level a11y coverage IS in place and green: semantic `<button>`/`<h2>`/`<section aria-label>`, `aria-hidden` separator dots, aria-label content, `:focus-visible` styling, and source-level design-token-only assertions in SessionOverviewCard.spec.ts and ContentSessionRow.spec.ts.
- **Files:** (no new files; runs against the whole tree)
- **Requirements:** R-001.11, R-001.12, R-004.3
- **Effort:** S
- **Details:** Run the full frontend suite (`bun run test`) and the type gate (`bunx vue-tsc --noEmit -p tsconfig.build.json`); run `bunx biome check` on every file this spec created or modified (`src/components/SessionOverviewCard.vue`, `src/components/SessionOverviewCard.spec.ts`, `src/components/SessionView.vue`, `src/components/SessionView.spec.ts`, `src/components/SessionBar.vue`, `src/components/SessionBar.spec.ts`, `src/components/sidebar/ContentSessionRow.vue`, `src/components/sidebar/ContentSessionRow.spec.ts`, `src/components/sidebar/SidebarContentPanel.vue`, `src/components/sidebar/SidebarContentPanel.spec.ts`, `src/utils/formatTokens.ts`, `src/utils/formatTokens.spec.ts`, `src/utils/formatRelativeAge.ts`, `src/utils/formatRelativeAge.spec.ts`, `src/composables/useContentPanel.ts`). Enforce the cost ruling by grep: `total_cost_usd` appears nowhere in the new or modified components (`grep -rn "total_cost_usd" src/components/SessionOverviewCard.vue src/components/SessionView.vue src/components/SessionBar.vue src/components/sidebar/ContentSessionRow.vue src/components/sidebar/SidebarContentPanel.vue` returns nothing; spec files may reference it only to assert non-rendering, R-001.11). Confirm `git status` shows zero changes to `src/App.vue`, `src/components/sidebar/TheSidebar.vue`, `src/ipc/`, `src/test/factories.ts`, `src-tauri/`, and `crates/` (design file inventory's no-change list). Requirements sweep: every R-001.x through R-004.x ID appears in at least one task above. Manual a11y spot check per `docs/standards/accessibility.md` (run via `cargo tauri dev`, not automatable in jsdom): focus-ring visibility on the card button and row affordance, Tab order through the card ending at the primary button, contrast of `--text-secondary` card text, hover/focus reveal of the row icon (R-004.3); record results in this task's notes.
- **Done when:** Suite green (`bun run test`), type gate green (`bunx vue-tsc --noEmit -p tsconfig.build.json`), `bunx biome check` clean on all touched files, cost grep returns nothing for the components, no-change list verified, manual a11y checklist executed and noted.
- **Depends on:** T-008, T-010, T-011, T-012

---

## Summary

**Total:** 13/13 complete | **In Progress:** 0 | **Skipped:** 0

## Review

**Status:** REVIEWED (all findings fixed 2026-06-12)
**Reviewed:** 2026-06-12
**Phase:** Tasks

**Fixes applied (2026-06-12):** B-001 (T-003 and design Section 4 now specify the module-scope hoist of `resolveLensLabel` before export), W-001 (requirements glossary, R-001.4, and Dependencies corrected from `ContextBadge` to the `ContentSessionRow` lens chip per design Key Decision 6), W-002 (requirements testing table row for `SessionBar.spec.ts` corrected to create), S-001 (`useContentPanel.ts (import only)` dropped from T-005 Files), S-002 (T-012's App.spec.ts step is verify-only, citing the existing T-014-era coverage).

### Review Checklist
- [x] All file paths in Files fields match actual or to-be-created files (all 6 create targets absent; all 9 modify targets exist)
- [x] R-number cross-references are valid (every cited ID exists in requirements.md)
- [x] No task creates a test that duplicates an existing test file (`SessionBar.spec.ts`, `ContentSessionRow.spec.ts`, `SessionOverviewCard.spec.ts`, `formatTokens.spec.ts` all verified absent via Glob)
- [x] Dependency chain is consistent and non-circular (T-001/T-002/T-003 parallel roots; T-004 -> T-005 -> T-006 -> T-007; tests fan in to T-013; same-file tasks serialized)
- [x] Effort estimates are reasonable for the actual scope
- [x] Library/tool references exist in dependency manifests (`vue-tsc`, `vitest`, `@vue/test-utils`, `jsdom`, `@biomejs/biome` in package.json; `tsconfig.build.json` exists; `terminal.svg` exists in `src/assets/icons/pixelarticons/`)
- [x] Every R-number from requirements.md (R-001.1 through R-004.5) appears in at least one task
- [x] Tasks include standard enforcement steps (vue-tsc gate per task, biome check + full suite in T-013)
- [x] Standard project practices represented (no ADR or migration needed; ADR-010/013/014/016 cited, not amended, matching scope)
- [ ] Task instructions are executable exactly as written (T-003 wording is wrong about the code structure, see B-001)

### Codebase Findings

#### Blocker

- **B-001: T-003 "add export to resolveLensLabel" is impossible as written; the function is nested inside the composable body.** `resolveLensLabel` at `src/composables/useContentPanel.ts:145` is declared inside `export function useContentPanel(...)` (body starts at line 82), not at module level, so prefixing `export` is a syntax error. The file's established pattern for shared helpers is module-level hoisting (`getSessionStatus`, `src/composables/useContentPanel.ts:26`, exported above the composable). The hoist is safe: the function reads only its `(session, codebase)` parameters, captures no closure state, and the composable's internal call site (line 168) keeps working. Reword T-003 (and the matching sentence in design Section 4) to "hoist `resolveLensLabel` to module scope beside `getSessionStatus` and export it". Existing `useContentPanel.spec.ts` lens assertions (lines 363, 384) exercise it through the composable and stay green either way.

#### Warning

- **W-001: Requirements R-001.4 still mandates `ContextBadge`; tasks implement the lens chip instead, so the acceptance criterion fails as written.** `requirements.md` R-001.4 says "using the existing `ContextBadge` component". Design Key Decision 6 and T-003/T-004 correctly render the sidebar lens chip visual (`content-session__lens`, `src/components/sidebar/ContentSessionRow.vue:198`) and explicitly do not consume `ContextBadge.vue` (verified: ContextBadge renders context-group icon/initials squares, not lens labels). The design trailer and its Risk table both call for a one-word requirements correction, but requirements.md has not been updated. Apply the correction so the spec stack is internally consistent before execution; otherwise T-004's R-001.4 traceability points at a criterion the implementation deliberately violates.

- **W-002: Requirements testing table claims `SessionBar.spec.ts` (extend); the file does not exist.** Glob over `src/**/*.spec.ts` confirms no `src/components/SessionBar.spec.ts`. The design trailer and T-010 correctly say create. Fix the requirements Testing Requirements row from "extend" to "create" so all three documents agree.

#### Suggestion

- **S-001: T-005 lists `src/composables/useContentPanel.ts` (import only) in its Files field.** Importing a module does not modify it; listing it implies a write-serialization constraint with T-003 that does not exist and muddies the T-013 touched-files sweep. Drop it from T-005's Files (the `Depends on: T-003` line already carries the real ordering).

- **S-002: Design says "No changes to: src/App.spec.ts" while T-012 allows extending it "if a gap is found"; the gap check is already answerable.** Verified: `src/App.spec.ts:565` (`describe('handleOpenInTerminal (T-014)')`) asserts the `addLeaf` binding payload (lines 637-642) and the `workspaceView === 'terminal'` switch (line 645), exactly the R-002.2/R-002.3 coverage T-012 needs. Tighten T-012 to verify-only for App.spec.ts (no conditional extend) so it matches the design's no-change contract.

### Verified Claims (no action needed)

- `SessionView.vue` `sessionMeta` computed exists (`src/components/SessionView.vue:126`) and the `open-in-terminal` emit chain is intact end to end: SessionView emit (line 30) -> App.vue handler `handleOpenInTerminal` (`src/App.vue:448`) with `addLeaf` + `workspaceView = 'terminal'` (line 463); sidebar leg via `SidebarContentPanel.vue:42` emit and `TheSidebar.vue:25,98` passthrough; App.vue needs no edits.
- SessionBar's private `formatTokens` is at `src/components/SessionBar.vue:90` exactly as T-001 states, and its output contract (one decimal, lowercase `k`, uppercase `M`) matches the task's pinned strings.
- `formatRelativeAge.ts` matches T-002's description (single export, m/h/d/w/mo buckets, "" on null/invalid); `formatRelativeAge.spec.ts` exists for the extend.
- `SidebarContentPanel.vue` has both ContentSessionRow call sites (ACTIVE line 386, RECENT line 419), the `sidebar:ContentPanel` logger (line 18), and the context-menu open-in-terminal log lacking only the `surface` field (lines 130-137), as T-007 assumes.
- `ContentSessionRow.vue` structure matches T-006: `click`/`contextmenu` emits only, info container, `content-session__tab-dot`, `session.title` available via `SessionRowData` (`useContentPanel.ts:39`).
- `SessionMeta` carries every field the card reads, including `message_count`, `first_timestamp`/`last_timestamp`, todo fields, `custom_title` (`src/types/browser.ts:38-61`); `ProjectRecord` has `display_name`/`display_path` (lines 180-181).
- Factories `makeSession`/`makeProject`/`makeSessionRowData` exist in `src/test/factories.ts` (lines 59, 84, 114); no new factories needed.
- Logger module name `components:SessionView` matches the existing convention (`components:CleanupStaleModal`, `src/components/CleanupStaleModal.vue:8`).
- No barrels in `src/utils/` or `src/components/` root, so import-by-path is correct; design tokens including `--text-inverse` exist in the theme (`src/core/theme/apply-theme.ts:52`); `docs/patterns/vue-component.vue` and `docs/standards/accessibility.md` exist; no em or en dashes in any of the three spec documents.

### Recommendations
1. Fix T-003 (and design Section 4 wording): hoist `resolveLensLabel` to module scope beside `getSessionStatus` in `useContentPanel.ts`, then export (B-001).
2. Apply the requirements corrections the design already requested: R-001.4 names the sidebar lens chip (ContentSessionRow visual), not `ContextBadge`; the testing table's `SessionBar.spec.ts` row says create, not extend (W-001, W-002).
3. Remove `useContentPanel.ts (import only)` from T-005's Files field (S-001).
4. Make T-012's App.spec.ts step verify-only; the existing T-014 suite already covers spawn payload and view switch (S-002).
