# Feature: Terminal Grid

## Overview

Build the frontend terminal experience for the embedded terminal pivot (ADR-016): interactive Claude Code TUI sessions running in xterm.js panes, arranged in a user-controlled split grid (N rows x M columns via nested splits) on top of the PTY backend delivered by the `20260610-pty-terminal-core` sibling spec. Each `TerminalPane` hosts an `@xterm/xterm` v5 instance fed by a per-pane binary output Channel and driven through typed IPC wrappers (`src/ipc/pty.ts`) over the `pty_spawn`/`pty_write`/`pty_resize`/`pty_kill`/`pty_pause`/`pty_resume` command surface. The grid provides split-right/split-down/close pane management on Splitpanes, WebGL rendering with a context budget and DOM fallback, mandatory watermark flow control, debounced resize, a `terminalFocus` context flag so app shortcuts stop stealing keystrokes, layout persistence in `~/.claudius/`, and session-browser integration ("Open in terminal" resume action, NewSessionModal repurposed as the spawn-pane picker). Roadmap estimate: ~16 SP.

## Glossary

| Term | Definition |
|------|------------|
| Pane | One terminal instance in the grid: an xterm.js view bound to one PTY-backed interactive `claude` process |
| Split tree | Recursive layout structure of horizontal/vertical splits whose leaves are panes, rendered with Splitpanes |
| PTY | Pseudo-terminal (ConPTY on Windows) hosting the interactive Claude Code TUI; owned by pty-terminal-core |
| Output Channel | Per-pane `tauri::ipc::Channel` delivering coalesced binary PTY output to the frontend |
| Spawn picker | The repurposed NewSessionModal collecting project, account/config dir, and model for a new pane |
| Watermark flow control | Tracking xterm write-buffer depth and toggling `pty_pause`/`pty_resume` at ~500 KB high / ~64 KB low thresholds |
| Renderer demotion | Switching a pane from the WebGL addon to the DOM renderer to stay within the WebGL context budget |
| WebGL budget | The ~8 live WebGL contexts allowed per window; focused/visible panes get priority |
| `terminalFocus` | Ref-counted context flag (ADR-013) that is true while a terminal pane owns keyboard focus |
| Exited state | Pane UI shown after the `claude` process exits: buffer preserved, respawn/close affordances offered |
| Placeholder pane | A restored layout leaf that shows its project/config binding but has not spawned a terminal yet |

## User Stories

### US-001: Run Claude Code in an embedded terminal pane
**As a** Claudius user,
**I want** a real interactive Claude Code session rendered inside a terminal pane,
**So that** I get the full TUI feature surface (slash commands, plan mode, permission UX, image paste) on subscription billing.

**Acceptance Criteria:**
- [ ] R-001.1: `TerminalPane.vue` mounts exactly one `@xterm/xterm` (v5) instance with `@xterm/addon-fit` loaded; the terminal fills the pane's container element
- [ ] R-001.2: Pane creation calls `ptySpawn` through the typed wrapper in `src/ipc/pty.ts`, passing the pane's working directory, config dir, and the initial cols/rows computed by the fit addon; the returned `PaneId` is stored in pane state
- [ ] R-001.3: Binary data arriving on a pane's output Channel is written to that pane's xterm instance and no other; the interactive Claude Code TUI renders correctly (alternate screen, ANSI colors, cursor movement)
- [ ] R-001.4: All keystrokes and paste data captured by xterm `onData` in the focused pane are forwarded verbatim to `ptyWrite(paneId, data)`; Claudius performs no interpretation or transformation of terminal input (image paste and bracketed paste forward exactly as xterm emits them)
- [ ] R-001.5: The xterm theme (background, foreground, cursor, selection, ANSI palette) is derived from the app design tokens and updates in place when the app theme changes, without restarting the PTY
- [ ] R-001.6: Scrollback is configured between 1000 and 2000 lines per pane
- [ ] R-001.7: Each pane observes its own container with a ResizeObserver; size changes trigger a debounced (~75 ms) `fit()` followed by `ptyResize(paneId, cols, rows)`; a continuous splitter or window drag produces at most one resize call per debounce window per pane
- [ ] R-001.8: No terminal component, composable, or store calls `invoke()` directly; all PTY traffic flows through `src/ipc/pty.ts` (verifiable by grep)

### US-002: Split and manage the pane grid
**As a** Claudius user,
**I want** to split the workspace into nested rows and columns of terminals and manage pane focus,
**So that** I can run and watch multiple Claude Code sessions side by side.

**Acceptance Criteria:**
- [ ] R-002.1: `TerminalGrid.vue` renders the split tree with the Splitpanes library; splits nest arbitrarily (horizontal inside vertical and vice versa), supporting N rows x M columns arrangements
- [ ] R-002.2: Every pane exposes split-right and split-down actions; split-right inserts a new pane beside the source (vertical divider), split-down inserts below (horizontal divider); the layout tree updates and existing pane content is preserved (no terminal restart in untouched panes)
- [ ] R-002.3: A pane created by splitting goes through the spawn flow with the source pane's project and config dir preselected (see OQ-001 on silent inheritance vs picker)
- [ ] R-002.4: Every pane exposes a close action; closing a running pane calls `ptyKill`, removes the leaf from the layout tree, and sibling panes absorb the freed space
- [ ] R-002.5: Clicking anywhere inside a pane focuses it; exactly one pane is focused at a time; the focused pane shows a visible focus indicator with at least 3:1 contrast against adjacent colors per `docs/standards/accessibility.md`
- [ ] R-002.6: When the focused pane is closed, focus transfers deterministically to a remaining pane; when no panes remain, the grid shows an empty state with a spawn affordance
- [ ] R-002.7: Creating a 13th pane (and any beyond) shows a non-blocking soft warning about rendering pressure; no hard pane cap exists at any count
- [ ] R-002.8: Splitter dragging resizes adjacent panes (Splitpanes native behavior); no drag-to-rearrange of panes exists in this milestone (split and close only)

### US-003: Spawn panes from the picker and the session browser
**As a** Claudius user,
**I want** to start new terminal panes from a project/account/model picker and resume historical sessions into panes,
**So that** spawning terminals fits the existing project and session workflows.

**Acceptance Criteria:**
- [ ] R-003.1: NewSessionModal is repurposed as the spawn-pane picker collecting project (working directory) and account/config dir; confirming spawns a new pane bound to those choices (model selection is descoped this milestone, see R-003.2 and OQ-003)
- [ ] R-003.2: Model selection is descoped this milestone: the pinned pty-core `SpawnConfig` carries no model field, and the Claude Code TUI's `/model` command covers model choice; the spawn picker carries a reserved model field (always null) in pane bindings and the persisted layout schema so a future pty-core amendment is non-breaking; spawning with no model runs `claude` with its default
- [ ] R-003.3: The session browser's existing click behavior is unchanged: selecting a session opens the read-only JSONL preview exactly as before this feature
- [ ] R-003.4: Sessions in the browser expose an explicit "Open in terminal" action that spawns a pane running `claude --resume <session-id>` with cwd set to that session's project directory and `CLAUDE_CONFIG_DIR` set to that session's config dir
- [ ] R-003.5: If `pty_spawn` fails, the typed error message surfaces to the user (toast or in-pane error state) and no orphan leaf remains in the layout tree
- [ ] R-003.6: The spawn picker remains fully keyboard operable (existing modal navigation retained) and the "Open in terminal" action is reachable by keyboard

### US-004: Stable rendering and output under load
**As a** Claudius user running many panes,
**I want** rendering to stay fast and memory-bounded even when one pane floods output,
**So that** a runaway command never freezes or crashes the app.

**Acceptance Criteria:**
- [ ] R-004.1: Panes attach `@xterm/addon-webgl` while within the WebGL context budget (~8 contexts); panes beyond the budget use the DOM renderer; the deprecated canvas addon is not a dependency and is never loaded
- [ ] R-004.2: Budget allocation prioritizes the focused pane and visible panes; when the budget is exhausted, a background pane demotes (WebGL addon disposed, context freed) before a newly focused pane is promoted
- [ ] R-004.3: A `webglcontextlost` event on a pane demotes that pane to the DOM renderer at runtime without crashing and without losing buffer contents
- [ ] R-004.4: Each pane tracks pending xterm write-buffer bytes via the `term.write(data, callback)` completion callback; pending bytes exceeding ~500 KB triggers `ptyPause(paneId)`; dropping below ~64 KB triggers `ptyResume(paneId)`; transitions are edge-triggered (no repeated pause calls while already paused)
- [ ] R-004.5: With one pane receiving sustained high-volume output, sibling panes remain interactive (keystroke echo continues) and the flooded pane's pending-byte counter never exceeds the high watermark plus one Channel message
- [ ] R-004.6: Disposing a pane (close, exit cleanup, or app shutdown) disposes its xterm instance and addons, releasing any WebGL context for reuse

### US-005: Keyboard shortcuts respect terminal focus
**As a** Claudius power user,
**I want** app shortcuts to yield while I am typing in a terminal, and pane-management shortcuts to be first-class commands,
**So that** every keystroke meant for Claude Code reaches it, and I can still manage panes from the keyboard.

**Acceptance Criteria:**
- [ ] R-005.1: A `terminalFocus` context flag is registered through the existing ref-counted flag system (`useContextFlag` / `useCommandRegistry`, ADR-013) and is true exactly while a terminal pane owns DOM focus
- [ ] R-005.2: App commands whose default bindings would steal terminal keystrokes (at minimum the existing Ctrl+N, Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+1-9, Ctrl+P, Ctrl+B, Ctrl+Shift+T defaults) gain a `!terminalFocus` when-condition; while a pane is focused those combos flow to the PTY via xterm instead of triggering app commands
- [ ] R-005.3: Pane-management commands are registered in the command registry: split right, split down, close pane, focus next pane, focus previous pane, new terminal pane; each has a label and group, appears in the command palette and shortcut cheat sheet, and is user-rebindable
- [ ] R-005.4: Pane-management default bindings dispatch while `terminalFocus` is true, and combos consumed by the command system are not also forwarded to the PTY (no double handling)
- [ ] R-005.5: When the focused pane blurs (sidebar click, palette open, pane close), `terminalFocus` clears and all suppressed app shortcuts function again
- [ ] R-005.6: Keys the Claude Code TUI depends on (Escape, arrows, Enter, Tab, unmodified printable keys) reach the terminal unmodified while a pane is focused; no default pane-management binding uses an unmodified key

### US-006: Persist and restore the grid layout
**As a** Claudius user,
**I want** my grid layout to survive app restarts,
**So that** I can rebuild my multi-session workspace without manual re-splitting.

**Acceptance Criteria:**
- [ ] R-006.1: The grid layout (split tree with directions and sizes, plus each leaf's project path, config dir, and model binding) is persisted under `~/.claudius/` per ADR-011; persistence triggers on split, close, and splitter resize (debounced) and on app shutdown
- [ ] R-006.2: On launch, the persisted layout restores its split structure and sizes; each leaf renders as a placeholder pane showing its bound project and config dir with an explicit start affordance; terminals are not auto-respawned (see OQ-002)
- [ ] R-006.3: A placeholder whose bound working directory no longer exists on disk indicates the missing path; the start-affordance behavior for that case is a design-phase decision (see OQ-002)
- [ ] R-006.4: A missing, unreadable, or schema-invalid persisted layout falls back to the default empty grid without crashing, and the failure is logged as a warning
- [ ] R-006.5: Layout persistence round-trips: persist followed by restore yields an identical split tree (directions, ordering, leaf bindings, sizes within rounding tolerance), verified by unit test

### US-007: Pane exit lifecycle and observability
**As a** Claudius user,
**I want** clear pane behavior when Claude Code exits and full logging of pane activity,
**So that** dead panes are obvious and recoverable, and issues are debuggable from logs.

**Acceptance Criteria:**
- [ ] R-007.1: When the `claude` process in a pane exits (exit notification from pty-terminal-core), the pane transitions to an exited state: the final terminal buffer remains visible, exit information is shown, and Respawn and Close affordances appear
- [ ] R-007.2: Respawn launches a new `claude` process in the same pane with the same `SpawnConfig` (cwd, config dir, model) and returns the pane to running state with a fresh terminal
- [ ] R-007.3: Close on an exited pane removes the leaf and reflows the layout without erroring on the already-dead PTY
- [ ] R-007.4: Exited-state affordances are keyboard reachable and labeled per accessibility standards; the running-to-exited status change is announced via an `aria-live="polite"` region
- [ ] R-007.5: Pane runtime state (`paneId`, `projectPath`, `configDir`, `status` running/exited, `rendererMode` webgl/dom, `focused`) is observable from the new `useTerminalStore`; pane lifecycle integration follows amended ADR-014 (pane-scoped controllers owning PTY handle, focus, and layout position; no message-stream state); the exact state split between store and controller is finalized in design (see OQ-007)
- [ ] R-007.6: Pane spawn/exit/respawn/close, focus changes, renderer promotions and demotions, flow-control pause/resume transitions, and layout mutations are logged via `createLogger('terminal:*')` modules (e.g. `terminal:pane`, `terminal:grid`, `terminal:renderer`) with pane IDs and relevant structured fields

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| `src/ipc/pty.ts` | Unit | Each wrapper maps arguments to the correct command name and payload; Channel handler wiring; error propagation (mocked `invoke`) |
| `TerminalPane.vue` | Unit (Vue) | Spawn on mount, `onData` forwarding, Channel data written to the terminal, theme token mapping, dispose cleanup; `@xterm/xterm` mocked (jsdom has no canvas/WebGL) |
| Flow control logic | Unit | Watermark hysteresis: pause at ~500 KB, resume at ~64 KB, edge-triggered transitions, pending-byte accounting via write callbacks |
| `useTerminalRenderer` | Unit | Budget allocation order, focused/visible priority, demotion when over budget, `webglcontextlost` handling, context release on dispose |
| `useTerminalResize` | Unit | ~75 ms debounce with fake timers, single `ptyResize` per debounce window, cols/rows passthrough from fit |
| `useTerminalStore` | Unit | Pane registry CRUD, split tree mutations (split right/down, close, reflow), focus transfer on close, soft warning trigger at pane 13 |
| Layout persistence | Unit | Serialize/deserialize round trip, debounced persist triggers, corrupt/missing data fallback with warning log |
| `terminalFocus` gating | Unit | Flag ref-counting on focus/blur, `!terminalFocus` suppression of conflicting commands, pane-management commands dispatch while flag is true |
| Spawn picker (NewSessionModal) | Unit (Vue) | Picker selections produce the correct `SpawnConfig` (project, config dir, model); keyboard operability retained |
| "Open in terminal" action | Unit (Vue) | Session record produces a spawn with `--resume <session-id>`, correct cwd and config dir; preview click path unchanged |
| Exited state UI | Unit (Vue) | Running-to-exited transition, respawn reuses `SpawnConfig`, close reflows, `aria-live` announcement, keyboard reachability |
| Pane-management commands | Unit | Registration in the command registry (IDs, groups, labels), cheat sheet and palette visibility, rebind support |
| End-to-end pane lifecycle | Integration | Spawn, output, input, resize, exit, respawn, close against a fully mocked IPC layer (no real PTY) |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC via `src/ipc/pty.ts`, Tauri Channel, `@xterm/xterm`, ResizeObserver, localStorage), not internal modules
- xterm and WebGL are not testable in jsdom; renderer and flow-control logic must live in plain composables/functions so they are testable without a real terminal

## Non-Functional Requirements

### Performance
- Input forwarding is synchronous on `onData` (no debounce or batching on the input path)
- Resize storms are damped: a continuous window drag across a 12-pane grid produces at most one `pty_resize` per pane per debounce window
- Sustained high-volume output in one pane does not block input echo in sibling panes (flow control bounds webview memory growth to the high watermark plus one Channel message per pane)
- Pane disposal frees its WebGL context promptly so other panes can be promoted without page reload

### Accessibility
- Conforms to `docs/standards/accessibility.md`: visible focus indicator at 3:1 contrast minimum, keyboard reachability for all pane controls, `aria-live` announcements for pane status changes, no color-only state signaling
- Note: xterm.js's internal canvas content is not screen-reader accessible by default; pane chrome (headers, affordances, warnings, exited states) must be accessible regardless, and xterm's screen-reader mode is a design-phase consideration

### Observability
- All pane lifecycle events, focus changes, renderer transitions, flow-control transitions, and layout mutations logged via `createLogger('terminal:*')` with pane IDs (R-007.6); logs bridge to `~/.claudius/logs/` per existing infrastructure

## Out of Scope

- JSONL live tailing and any structured rendering of running-session content (future milestone per ADR-016)
- Hybrid chat views beside terminals
- Dockview docking; drag-to-rearrange or floating panes (split/close only this milestone; Dockview is the named upgrade path)
- Non-Windows platforms (Windows-only milestone)
- General-purpose shell panes (panes run interactive `claude` only)
- Hard pane caps (soft warning at 12 only)
- The PTY backend itself: spawn machinery, ConPTY flags, Job Objects, coalescing, exit detection (owned by `20260610-pty-terminal-core`)
- Changes to the session browser preview behavior (explicitly unchanged)
- xterm extras beyond fit and webgl addons (search, serialize, links addons deferred)
- Auto-respawning restored layouts (placeholders with explicit start only, pending OQ-002)

## Dependencies

- **`20260610-pty-terminal-core` (sibling spec, hard dependency):** `pty_spawn`/`pty_write`/`pty_resize`/`pty_kill`/`pty_pause`/`pty_resume` commands, per-pane binary output Channel, exit notification, specta-generated `PaneId`/`SpawnConfig`/`ExitInfo` types; `SpawnConfig` must carry model and `--resume` CLI arguments (coordinate, see OQ-003)
- **`20260610-headless-teardown` (transitive):** removes the headless execution stack this feature replaces; SessionController must already be free of message-stream state
- **New npm packages:** `@xterm/xterm` (v5), `@xterm/addon-fit`, `@xterm/addon-webgl`, `splitpanes`
- Command registry composables: `useCommandRegistry`, `useContextFlag`, `useShortcutLabel`, `useCommands` (ADR-013)
- `NewSessionModal.vue` (repurposed as spawn picker) and `useNewSession`
- `useBrowserStore` / `src/ipc/browser.ts`: project and session data feeding the picker and the "Open in terminal" action
- `~/.claudius/` user data directory (ADR-011) for layout persistence; storage mechanism (dedicated file vs settings store) decided in design (OQ-006)
- `createLogger` (`src/utils/logger.ts`) and the log bridge to `~/.claudius/logs/`
- App design tokens (Ink-Pixel design system) for the xterm theme mapping

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Embedded Terminal Architecture | `docs/adr/016-embedded-terminal-architecture.md` | Authoritative pivot decision; locks xterm v5, WebGL budget, flow-control watermarks, Splitpanes, debounced resize, `terminalFocus`, layout persistence |
| Terminal Pivot Roadmap | `docs/roadmaps/terminal-pivot/roadmap.md` | Feature 3 scope (~16 SP), dependency on pty-terminal-core's command surface |
| Terminal Pivot Domain Analysis | `docs/roadmaps/terminal-pivot/domain-analysis.md` | Domain 3 entities (`PaneState`, `GridLayout`, `PersistedLayout`, `FlowControlState`), operations, cascade rules, data flows, file structure preview |
| Terminal Pivot Platform Inventory | `docs/roadmaps/terminal-pivot/platform-inventory.md` | What survives the teardown; dependency gaps (xterm packages, splitpanes not present) |
| Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | Command registry, when-conditions, context flags; `terminalFocus` extends this system |
| Session Controller Architecture (amended) | `docs/adr/014-session-controller-architecture.md` | Controllers become pane-scoped (PTY handle, focus, layout position); message-stream scope removed |
| Claudius User Data Directory | `docs/adr/011-claudius-user-data-directory.md` | `~/.claudius/` hosts layout persistence; layout joins the preferences family |
| Claude Code Data Integration | `docs/adr/010-claude-code-data-integration.md` | Read-only contract behind the session browser; preview stays unchanged; session IDs feed `--resume` |
| Project & Session UX | `docs/ux/project-session-ux.md` | Session browser interaction patterns the "Open in terminal" action must fit |
| Accessibility Standards | `docs/standards/accessibility.md` | Focus indicators, keyboard nav, aria-live, contrast requirements for pane chrome |
| Coding Standards | `docs/standards.md` | IPC wrapper rule (never raw invoke), store conventions, logging requirements, barrel exports |
| Vue Component Pattern | `docs/patterns/vue-component.vue` | Baseline for `TerminalGrid.vue` and `TerminalPane.vue` |
| Vue Composable Pattern | `docs/patterns/vue-composable.ts` | Baseline for `useTerminalRenderer`, `useTerminalResize` |
| Vue Store Pattern | `docs/patterns/vue-store.ts` | Baseline for `useTerminalStore` |
| IPC Wrapper Pattern | `docs/patterns/ipc-wrapper.ts` | Shape of `src/ipc/pty.ts` typed wrappers |
| Modal Pattern | `docs/patterns/vue-modal.vue` | NewSessionModal repurposing keeps modal conventions |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Keyboard handling reference for pane chrome and pickers |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | Session ID format consumed by `claude --resume` |

## Open Questions

- [ ] OQ-001: **Split inheritance vs picker.** Should split-right/split-down silently inherit the source pane's project/config/model (fast, one keystroke) or open the spawn picker prefilled (explicit, slower)? Recommendation: silent inherit for splits; the picker stays the path for the explicit new-pane command. Decide in design.
- [ ] OQ-002: **Restore affordance detail.** Restored panes are placeholders, not auto-respawned terminals (locked). Design must pick the affordance shape: per-pane start button vs a one-click "start all" bar, and the behavior when a bound cwd no longer exists (spawn anyway, since `claude` tolerates it, vs block with a relocate prompt).
- [x] OQ-003: **`SpawnConfig` argument support.** RESOLVED (2026-06-10): the pinned pty-core `SpawnConfig` carries `resume_session_id` natively (resume is supported) but no model or args field (pty-core forbids frontend argv). Model selection is descoped this milestone: the Claude Code TUI's `/model` command covers model choice, and the spawn picker carries a reserved model field (always null) in bindings and the persisted schema so a future pty-core amendment is non-breaking. R-003.1 and R-003.2 amended to match this ruling.
- [ ] OQ-004: **Exit notification transport.** pty-terminal-core's design picks Tauri event vs terminal Channel message for pane exit; the grid consumes whichever lands. Track the decision so US-007 wiring matches.
- [ ] OQ-005: **WebGL re-promotion after context loss.** After `webglcontextlost`, is the demotion permanent for that pane or retried on next focus? Recommendation: permanent for this milestone (simplest, matches the cascade rules' default); revisit if users hit it in practice.
- [ ] OQ-006: **Persistence mechanism.** Dedicated layout file in `~/.claudius/` vs the existing settings SQLite store. Design decides per ADR-011's layout note.
- [ ] OQ-007: **State split: store vs controller.** Domain analysis allows pane state in `useTerminalStore` or in pane-scoped SessionController state. Design fixes the boundary (recommendation: store owns layout tree and pane records; controller owns the live xterm/PTY wiring per pane).
- [ ] OQ-008: **Default pane-management keybindings.** Which combos are safe given the Claude Code TUI's own bindings (it consumes most unmodified keys and several Ctrl combos)? Design phase must audit conflicts before choosing defaults; all are rebindable regardless.

## Review

_Not yet reviewed. Run `/spec-review terminal-grid` to analyze this document against the codebase._
