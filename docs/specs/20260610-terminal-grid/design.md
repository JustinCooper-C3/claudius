# Design: Terminal Grid

## Technical Overview

This spec builds the frontend half of the embedded-terminal pivot (ADR-016): interactive Claude Code TUI sessions rendered in `@xterm/xterm` v5 panes, arranged in a user-controlled nested split grid on Splitpanes, consuming the six-command PTY surface pinned by `20260610-pty-terminal-core` verbatim (`pty_spawn`/`pty_write`/`pty_resize`/`pty_kill`/`pty_pause`/`pty_resume`, per-pane binary Channel, `claudius:pty:exit` event).

The architecture splits pane state along the ADR-014 amendment line. `useTerminalStore` (Pinia) owns everything serializable: the recursive layout tree, per-leaf `PaneRecord`s, the focused leaf, and the soft-warning state. A per-leaf `TerminalPaneController` (registered in a module-level `useTerminalControllers` map, the `useSessionControllers` pattern) owns everything live and non-serializable: the xterm `Terminal` instance, fit and webgl addons, the output Channel, watermark flow control, and a controller-owned host element that is reparented into `TerminalPane.vue` on mount so terminal buffers survive layout restructuring. Supporting modules are deliberately pure and jsdom-testable: `watermarkFlowControl.ts` (pause/resume hysteresis), `terminalLayout.ts` (persistence schema, validation, round-trip), `terminalTheme.ts` (app `Theme` to xterm `ITheme` mapping), `useTerminalRenderer.ts` (WebGL context budget with DOM demotion), and `useTerminalResize.ts` (ResizeObserver, 75 ms debounce, `fit()`, `pty_resize`).

Workspace integration: the grid is a single global workspace view rendered beside the existing preview-tab system (kept alive with `v-show`); the tab bar gains a fixed leading "Terminal" entry. The session browser preview is untouched; sessions gain an explicit "Open in terminal" action (context menu plus preview button) that spawns a pane with `resume_session_id` set. `NewSessionModal` is repurposed as the spawn picker: its confirm path now appends a pane leaf instead of opening a preview tab. Layout persists to the existing SQLite settings store (`~/.claudius/claudius.db`, `app_settings` key `terminalLayout`); restore produces placeholder panes with explicit start affordances (founder ruling, no auto-respawn). A `terminalFocus` context flag (ADR-013, ref-counted via `useContextFlag`) makes app shortcuts yield to the TUI, and six pane-management commands join the command registry with rebindable defaults audited against the Claude Code TUI's key usage.

Roadmap estimate: ~16 SP.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| `20260610-pty-terminal-core` | Design approved; hard dependency | Provides the entire backend contract this spec consumes: the six `pty_*` commands, `PaneId`/`SpawnConfig`/`ExitInfo` types (specta-generated), per-pane binary output Channel (max 64 KB raw messages, ~4 ms coalesced), the `claudius:pty:exit` event (self-exit only, exactly once), and the `PTY_*` error codes. Nothing here redesigns that surface. |
| `20260610-headless-teardown` | Design approved; transitive dependency | Removes the headless execution stack. This spec assumes the post-teardown frontend baseline: no `useProviderStore`, no `ipc/provider.ts`, `SessionController` reduced to read-only preview scope (identity, transform, pagination, scroll), `NewSessionModal` stripped to the carousel shell, App.vue free of execution wiring, `isExecuting` flag retired. |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Embedded Terminal Architecture | `docs/adr/016-embedded-terminal-architecture.md` | Authoritative pivot decision; locks xterm v5 + fit + webgl, WebGL budget (~8) with DOM fallback, watermark flow control (~500 KB / 64 KB), Splitpanes, 75 ms debounced resize, `terminalFocus` flag, layout persistence per ADR-011 |
| PTY Terminal Core design | `docs/specs/20260610-pty-terminal-core/design.md` | The pinned backend contract consumed verbatim: command signatures, wire types, Channel payload semantics, exit event, error codes |
| Headless Teardown design | `docs/specs/20260610-headless-teardown/design.md` | The post-teardown frontend baseline: deleted components, SessionController scope, surviving preview surfaces, NewSessionModal shell |
| Terminal Pivot Roadmap | `docs/roadmaps/terminal-pivot/roadmap.md` | Feature 3 scope (~16 SP), dependency ordering |
| Terminal Pivot Domain Analysis | `docs/roadmaps/terminal-pivot/domain-analysis.md` | Domain 3 entities, operations, cascade rules, data flows, file structure preview this design concretizes |
| Terminal Pivot Platform Inventory | `docs/roadmaps/terminal-pivot/platform-inventory.md` | Dependency gaps (xterm packages, splitpanes absent), surviving modules |
| Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | Command registry, `when` conditions, context flags, capture-phase dispatch, persistence of overrides |
| Session Controller Architecture (amended) | `docs/adr/014-session-controller-architecture.md` | Pane-scoped controller mandate; registry + dispose lifecycle pattern this design applies per pane |
| Claudius User Data Directory | `docs/adr/011-claudius-user-data-directory.md` | `~/.claudius/` hosts layout persistence; the settings DB already lives there |
| Claude Code Data Integration | `docs/adr/010-claude-code-data-integration.md` | Read-only browser contract; session IDs feed `--resume`; preview unchanged |
| Web Portability | `docs/adr/009-web-portability.md` | IPC isolation seam (`src/ipc/pty.ts`) keeps the Tauri dependency contained |
| Accessibility Standards | `docs/standards/accessibility.md` | Focus indicator contrast (3:1), keyboard reachability, `aria-live` announcements, no color-only state |
| Coding Standards | `docs/standards.md` | IPC wrapper rule, store conventions, composable conventions, logger module formula, testing conventions |
| Project & Session UX | `docs/ux/project-session-ux.md` | Session browser interaction patterns the "Open in terminal" action extends |
| IPC Wrapper Pattern | `docs/patterns/ipc-wrapper.ts` | Shape of `src/ipc/pty.ts` |
| Vue Component / Composable / Store Patterns | `docs/patterns/vue-component.vue`, `vue-composable.ts`, `vue-store.ts` | Baselines for the new components, composables, and `useTerminalStore` |
| Modal Pattern | `docs/patterns/vue-modal.vue` | NewSessionModal conventions retained in the repurpose |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Pane chrome and overlay keyboard handling reference |
| Theme engine | `src/core/theme/` (`types.ts`, `use-theme.ts`, `apply-theme.ts`) | `Theme` shape and reactive `currentTheme` ref driving the xterm theme mapping |
| Settings IPC | `src/ipc/settings.ts`, `crates/claudius-core/src/features/settings/sqlite.rs` | Existing generic key-value persistence (`get_setting`/`save_setting`, SQLite `app_settings` in `~/.claudius/claudius.db`) used for layout |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | Session ID format consumed by `--resume` |
| xterm.js flow control guide | https://xtermjs.org/docs/guides/flowcontrol/ | Watermark model the flow control implements |
| xterm.js WebGL context limits | https://github.com/xtermjs/xterm.js/issues/4379 | Budget rationale (~8-16 contexts per page) |
| Splitpanes docs | https://antoniandre.github.io/splitpanes/ | Vue 3 split layout API: `horizontal` prop, `Pane` sizes, `resized` event |

## Technical Approach

### Section 1: Workspace Integration and UI Layout

The grid is a single, global workspace surface (not per context group: panes can span projects). `App.vue` gains a `workspaceView: Ref<'terminal' | 'preview'>` switch:

- `<TerminalGrid v-show="workspaceView === 'terminal'" />` is always mounted. `v-show` (never `v-if`) keeps xterm instances and PTY channels alive while the user reads a preview tab.
- `<SessionView v-if="workspaceView === 'preview' && activeController" ... />` renders exactly as today.
- `WorkspaceTabBar` gains a fixed, non-closable leading "Terminal" entry (new props `terminal-active`, emit `select-terminal`). Selecting it sets `workspaceView = 'terminal'`; selecting any preview tab sets `'preview'`. When the last preview tab closes, the view falls back to `'terminal'`. `WorkspaceEmptyState` is no longer rendered from App.vue (the grid's own empty state replaces it); the component file is left in place for other consumers and is otherwise dormant.
- Tab commands (`tab.goTo1-9`, `tab.next`, `tab.previous`, `tab.close`) keep operating on preview tabs only; the Terminal entry is not part of the tab list.

Wireframe (sketch, not pixel-accurate):

```
tab bar     [ # Terminal ]  [ fix-login (preview) ]  [ auth-spike (preview) ]

banner      ! 13 panes open - rendering may degrade beyond 12   [dismiss]
            (soft warning, only when pane count > 12, aria-live polite)

grid        ............................  .....................................
            : claudius  C:\dev\app  =|x :  : sibling2  D:\projects\sibling2  =|x :
            :  <== focused: 2px accent  :  :  $ claude                          :
            :      outline + filled dot :  :  ...TUI output...                  :
            :  $ claude                 :  :...................................:
            :  > what's next?           :  : sibling2  D:\projects\sibling2  =|x :
            :  ...TUI alternate screen  :  :  (dimmed final buffer)            :
            :                           :  :  exited (code 0)                  :
            :                           :  :  [ Respawn ]  [ Close ]           :
            :...........................:  :...................................:

            placeholder leaf after restore:
            : claudius  C:\dev\app  (lens ~/.claude-dev)               :
            :  [ Start ]            ...or top bar: [ Start all panes ] :

pane header per pane: project name, cwd, then  =  (split right),
|  (split down), x (close) icon buttons with aria-labels + shortcut tooltips
```

**Key details:**
- `TerminalGrid.vue` renders: the soft-warning banner, the "Start all panes" bar (only when restored placeholders exist), one shared polite `aria-live` region for pane status announcements, the recursive split tree, and the empty state ("No terminals. New terminal pane" button plus the current `terminal.newPane` shortcut label via `useShortcutLabel`).
- `TerminalSplitNode.vue` is a small recursive renderer: a `split` node renders `<Splitpanes :horizontal="direction === 'column'">` with one `<Pane :size>` per child; a `leaf` node renders `<TerminalPane :leaf-id>`. Vue keys are the stable node/leaf ids so untouched panes never remount on sibling mutations (R-002.2).
- `splitpanes/dist/splitpanes.css` is imported in `TerminalGrid.vue` with scoped deep overrides theming the splitters from design tokens (`--stroke`, hover `--accent`).
- Splitter `@resized` events feed `useTerminalStore.setSizes(nodeId, sizes)`; persistence is debounced (Section 9).
- Focused pane indicator: a 2px `--accent` outline (about 6:1 against `--base`, above the 3:1 requirement) plus a filled header dot and `aria-current="true"` on the pane root, so state is not color-only (shape + ARIA). Pane root is `role="group"` with `aria-label` "Terminal pane: <project display name>".

### Section 2: Typed IPC Layer (`src/ipc/pty.ts`)

Follows `docs/patterns/ipc-wrapper.ts`; all calls route through `typedInvoke`. No terminal module ever imports `@tauri-apps/api/core` directly (R-001.8, verifiable by grep).

```ts
import { Channel } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { typedInvoke } from './invoke'
import type { PaneId, SpawnConfig, ExitInfo } from '@/types/generated'

/** Mirror of src-tauri/src/events/mod.rs PTY_EXIT. */
const PTY_EXIT = 'claudius:pty:exit'

export type PtyOutputHandler = (chunk: Uint8Array) => void

/** Creates the binary output channel and spawns claude in a new pane. */
export async function ptySpawn(
  config: SpawnConfig,
  onOutput: PtyOutputHandler,
): Promise<PaneId> {
  const channel = new Channel<ArrayBuffer>()
  channel.onmessage = (data) => onOutput(new Uint8Array(data))
  return typedInvoke<PaneId>('pty_spawn', { config, onOutput: channel })
}

export async function ptyWrite(paneId: PaneId, data: string): Promise<void>
export async function ptyResize(paneId: PaneId, cols: number, rows: number): Promise<void>
export async function ptyKill(paneId: PaneId): Promise<void>
export async function ptyPause(paneId: PaneId): Promise<void>
export async function ptyResume(paneId: PaneId): Promise<void>

/** Subscribes to pane self-exit notifications (never fired for ptyKill). */
export async function onPtyExit(handler: (info: ExitInfo) => void): Promise<UnlistenFn> {
  return listen<ExitInfo>(PTY_EXIT, (e) => handler(e.payload))
}
```

**Key details:**
- Channel messages are raw binary (`InvokeResponseBody::Raw`), at most 64 KB each, delivered as `ArrayBuffer`. The wrapper converts to `Uint8Array` once; consumers never touch the Channel type (this also contains pty-core's specta-export fallback risk entirely inside this file).
- Errors arrive as `ClaudiusIpcError` with the pinned codes (`PTY_SPAWN_FAILED`, `PTY_PANE_NOT_FOUND`, `PTY_INVALID_DIMENSIONS`, `PTY_WRITE_FAILED`, `PTY_RESIZE_FAILED`, `PTY_KILL_FAILED`, `INTERNAL_ERROR`). Consumers match on `code`, never message text.
- `cols`/`rows` are validated frontend-side (`Number.isInteger`, `>= 1`) before invoke; the backend rejects zeros with `PTY_INVALID_DIMENSIONS` as the backstop.
- Logger `createLogger('ipc:pty')`: spawn at info (cwd, has_config_dir, resume flag, cols, rows), other commands at debug with `paneId`, failures at warn with error code. PTY input data is never logged (mirrors the backend secrets rule).
- Barrel: exported from `src/ipc/index.ts`.

### Section 3: State Model and the Store/Controller Split (OQ-007)

Types in new `src/types/terminal.ts`:

```ts
export type SplitDirection = 'row' | 'column'   // row: children side by side

export type LayoutNode = SplitNode | LeafNode
export interface SplitNode {
  type: 'split'
  nodeId: string          // stable Vue key, regenerated on restore
  direction: SplitDirection
  sizes: number[]         // percentages, parallel to children
  children: LayoutNode[]
}
export interface LeafNode { type: 'leaf'; leafId: string }

export type PaneStatus = 'placeholder' | 'spawning' | 'running' | 'exited' | 'error'
export type RendererMode = 'webgl' | 'dom'

export interface PaneBinding {
  projectPath: string          // SpawnConfig.cwd
  configDir: string | null     // SpawnConfig.config_dir
  resumeSessionId: string | null  // initial spawn only; never reused on respawn
  model: string | null         // reserved, always null this milestone (see Key Decision 4)
}

export interface PaneRecord {
  leafId: string
  paneId: PaneId | null        // set once spawned
  status: PaneStatus
  binding: PaneBinding
  projectName: string          // display label resolved at creation
  exitCode: number | null
  errorMessage: string | null  // typed IPC error message for the error state
  rendererMode: RendererMode
  cwdMissing: boolean          // restore-time stale-project flag (R-006.3)
}
```

**`useTerminalStore` (Pinia setup store, `src/stores/useTerminalStore.ts`)** owns the serializable world and nothing live:

- State: `root: LayoutNode | null`, `panes: Map<leafId, PaneRecord>`, `focusedLeafId: string | null`, `warningDismissed: boolean`.
- Getters: `leafIdsInOrder` (depth-first traversal, the canonical pane order), `paneCount`, `focusedPane`, `showSoftWarning` (`paneCount > 12 && !warningDismissed`), `hasPlaceholders`.
- Actions (pure tree mutations, fully unit-testable):
  - `addLeaf(binding, opts?)`: appends a leaf next to the focused leaf (or as root); used by the picker, "Open in terminal", and restore-less first spawn. Focuses the new leaf. Re-arms the soft warning when count crosses back above 12.
  - `splitLeaf(leafId, direction, binding)`: if the parent split's direction matches, inserts a sibling after the source at half the source's size; otherwise replaces the leaf with a new `SplitNode` containing source and new leaf at 50/50. New leaf status `'spawning'`.
  - `removeLeaf(leafId)`: removes the leaf, redistributes sizes proportionally, collapses single-child split nodes into their child (tree normalization), and transfers focus deterministically: the leaf now occupying the closed leaf's index in `leafIdsInOrder`, else the previous one, else `null` (empty state) (R-002.6).
  - `setSizes(nodeId, sizes)`, `focusLeaf(leafId)`, `bindSpawned(leafId, paneId)`, `markExited(paneId, exitCode)` (looks up by paneId), `markError(leafId, message)`, `setRendererMode(leafId, mode)`, `resetForRespawn(leafId)`, `dismissWarning()`.
  - `persistLayout()` / `restoreLayout()` (Section 9), calling `src/ipc/settings.ts` wrappers and the pure `terminalLayout.ts` helpers.
- Logger `createLogger('terminal:grid')`: every layout mutation (split, close, reflow, focus transfer) at info/debug with leaf and pane ids; soft-warning trigger at info.

**`TerminalPaneController` (`src/composables/TerminalPaneController.ts`)** is the pane-scoped controller of amended ADR-014: it owns the PTY handle and live terminal, while focus and layout position live in the store record it mirrors. One controller per leaf, created at spawn time:

```ts
class TerminalPaneController {
  readonly leafId: string
  readonly hostEl: HTMLElement          // controller-owned div, reparented on mount
  paneId: PaneId | null
  term: Terminal                        // created once per controller
  private fit: FitAddon
  private flow: WatermarkController     // Section 7
  private spawnConfigBase: { cwd; configDir }  // reused verbatim on respawn

  attach(container: HTMLElement): void  // appendChild(hostEl); webgl re-promotion via renderer manager
  detach(): void                        // renderer demote-before-move, hostEl removed
  async spawn(binding: PaneBinding): Promise<void>   // fit -> ptySpawn -> store.bindSpawned
  async respawn(): Promise<void>        // term.reset(), same cwd/configDir, NO resume id (R-007.2)
  async resizeTo(cols: number, rows: number): Promise<void>
  focusTerminal(): void
  readonly focused: Ref<boolean>        // driven by term.textarea focus/blur
  async dispose(opts: { kill: boolean }): Promise<void>
}
```

**Key details:**
- The controller-owned `hostEl` (xterm is `open()`ed into it exactly once) is what makes terminal buffers survive layout restructuring: wrapping a leaf into a new split node remounts the Vue component, but `TerminalPane.vue` just re-appends the same `hostEl`. Around every detach/attach the renderer manager disposes the WebGL addon and re-promotes after the move, sidestepping context loss on canvas reparenting (the `webglcontextlost` handler remains the safety net).
- Input path: `term.onData((data) => ptyWrite(paneId, data))`, synchronous, no batching, no transformation (R-001.4). `term.onBinary` is also forwarded via `ptyWrite` (xterm emits it for some mouse protocols; pass-through keeps the contract total).
- `dispose({ kill: true })` order: `ptyKill` (ignore `PTY_PANE_NOT_FOUND` for already-dead panes, R-007.3), flow controller reset, webgl addon dispose (frees the context, R-004.6), `term.dispose()`, host element release, registry removal.
- Registry: `useTerminalControllers()` (module-level `Map<leafId, TerminalPaneController>`, mirroring `useSessionControllers`): `create`, `get`, `dispose`, `disposeAll`, `_resetForTesting`. It also owns the single `onPtyExit` subscription: routes `ExitInfo.pane_id` to the matching controller and `store.markExited`; unmatched pane ids are logged at warn and dropped. Logger `createLogger('terminal:controllers')`.
- The existing preview `SessionController` is untouched; the two controller families coexist (Key Decision 2).

### Section 4: TerminalPane Component and Pane States

`TerminalPane.vue` receives `leaf-id`, reads its `PaneRecord` from the store, and renders:

1. **Pane header (chrome):** project name, abbreviated cwd, lens indicator when `configDir` is non-default, and three icon buttons (split right, split down, close) with `aria-label`s and `useShortcutLabel` tooltips. Buttons are in tab order (keyboard reachable).
2. **Terminal body:** a container div; on mount, if a controller exists, `controller.attach(container)`. If the record status is `'spawning'` and no controller exists yet, the component creates one via the registry and calls `spawn()` after the first successful `fit()` produces dimensions (so `SpawnConfig.cols/rows` are real, R-001.2).
3. **Overlay states** (`TerminalPaneOverlay.vue`, a pure presentational child, fully testable without xterm):
   - `placeholder`: bound project, cwd, lens; a Start button (Enter activates when the pane is focused, founder ruling 1); when `cwdMissing`, a warning line "directory not found: <path>" with the Start button still enabled (spawn failure then surfaces the typed error, since the backend fail-fasts on a missing cwd).
   - `spawning`: subtle progress hint, `aria-busy="true"` on the pane container.
   - `exited`: a footer strip over the preserved buffer: "exited (code N)" or "exited (signal/unknown)" when `exit_code` is null, plus Respawn and Close buttons (R-007.1). The buffer above remains scrollable.
   - `error`: the typed error message (`ClaudiusIpcError.message`), plus Retry and Close buttons. This is the "no orphan leaf" answer to R-003.5: a failed spawn never leaves a blank leaf; it leaves an explicit error state with affordances, and Close removes the leaf.
4. **Focus handling:** a click anywhere in the pane calls `store.focusLeaf` and `controller.focusTerminal()` (or focuses the overlay's primary button for non-running states) (R-002.5). The controller's `focused` ref feeds `useContextFlag('terminalFocus', focused)` (Section 6).
5. **Announcements:** status transitions push messages ("claudius pane exited, code 0", "claudius pane started") to the grid's shared `aria-live="polite"` region (R-007.4).

**xterm construction (once per controller):**

```ts
new Terminal({
  scrollback: 1500,                       // within the 1000-2000 mandate (R-001.6)
  fontFamily: theme.fonts.mono,
  fontSize: 13,
  cursorBlink: true,
  minimumContrastRatio: 1,                // never repaint the TUI's own colors
  theme: buildXtermTheme(currentTheme.value),
})
```

`screenReaderMode` stays off this milestone: it disables renderer optimizations and the TUI's alternate-screen output is of limited screen-reader value; pane chrome, overlays, and announcements carry the accessibility contract instead (recorded as Key Decision 15, revisit on user demand).

**Paste and clipboard (Windows WebView2), via `attachCustomKeyEventHandler`:**

- `Ctrl+V` keydown: suppress xterm's default and the browser paste, forward the literal `\x16` byte via `ptyWrite`. The Claude Code TUI reads the OS clipboard itself on receiving it, which is exactly how image paste works in a native terminal; since `claude` runs locally it sees the same clipboard. This makes both image and text paste route through the TUI's own paste handling.
- `Ctrl+Shift+V`: left to the browser's native paste into xterm's textarea; xterm emits the text through `onData` with bracketed-paste wrapping when the TUI has enabled mode 2004. Fallback path for plain text.
- `Ctrl+Shift+C`: when a selection exists, `navigator.clipboard.writeText(term.getSelection())` and swallow; otherwise fall through (the plain `Ctrl+C` interrupt always reaches the TUI untouched).
- Everything else returns `true` (xterm default handling, then `onData` forwarding verbatim). Escape, arrows, Enter, Tab, and unmodified printables are never intercepted (R-005.6).

**Theme sync:** `watch(currentTheme, (t) => { term.options.theme = buildXtermTheme(t); term.options.fontFamily = t.fonts.mono })` updates in place, no PTY restart (R-001.5). `buildXtermTheme` (`src/utils/terminalTheme.ts`) maps `Theme` surfaces and text tokens to xterm `ITheme` (background from `base`, foreground from `text.default`, cursor and selection from `accent`) and supplies a hand-tuned 16-color ANSI palette per `mode` ('dark'/'light'), reusing semantic tokens where they fit (red from danger, green from success, yellow from warning, blue from info).

### Section 5: Spawn Flows

All spawn paths converge on one store mutation plus the component-driven spawn:

```
picker confirm / open-in-terminal / quick split / placeholder Start
  -> store.addLeaf(binding) or store.splitLeaf(...) or resetForRespawn(...)
  -> workspaceView = 'terminal'
  -> TerminalPane mounts (or re-renders) with status 'spawning'
  -> controller.spawn(): fit() -> SpawnConfig { cwd, config_dir, resume_session_id, cols, rows }
  -> ptySpawn(config, onOutput) -> store.bindSpawned(leafId, paneId) -> status 'running'
  -> failure: store.markError(leafId, ipcError.message) -> error overlay
```

1. **Spawn picker (repurposed NewSessionModal, R-003.1):** the carousel (context, codebase, lens) survives structurally; copy changes to "New Terminal" framing. `useNewSession` and `PendingSession` (`contextId`, `codebaseId`, `configDirPath`, `workingDirectory`) are reused unchanged. App.vue's `pendingSession` watcher is rewritten: instead of opening a preview tab and `SessionController`, it calls `terminalStore.addLeaf({ projectPath: pending.workingDirectory, configDir: pending.configDirPath, resumeSessionId: null, model: null })` and switches to the terminal view. Keyboard operability of the modal is untouched (R-003.6). The picker collects no model (Key Decision 4: `SpawnConfig` carries no model field; users pick models with the TUI's `/model`).
2. **Quick split (founder ruling 2):** `terminal.splitRight` / `terminal.splitDown` (and the header buttons) call `store.splitLeaf(focusedLeafId, dir, inheritedBinding)` where the binding clones the source pane's `projectPath` and `configDir` with `resumeSessionId: null` (fresh session, no picker) (R-002.3).
3. **Open in terminal (founder ruling 4, R-003.4):** a new context menu item in `SidebarContentPanel` session rows and a button in `SessionBar` (visible when previewing a session). Both resolve the session's project path via `useBrowserStore` and call `store.addLeaf({ projectPath: project.path, configDir: sessionMeta.config_dir, resumeSessionId: sessionMeta.id, model: null })`. The backend appends `--resume <id>` and sets `CLAUDE_CONFIG_DIR`; the frontend never assembles argv. The existing preview click path is untouched (R-003.3); both new affordances are keyboard reachable (context menu keyboard nav exists; the button is a normal focusable).
4. **Placeholder Start (restore, founder ruling 1):** per-pane Start button or Enter on the focused placeholder calls `resetForRespawn` + spawn with the persisted binding (including `resumeSessionId: null`; resume bindings are not persisted, see Section 9). A "Start all panes" bar appears while any placeholder exists and spawns them in `leafIdsInOrder` sequence.
5. **Respawn (R-007.2):** `controller.respawn()` does `term.reset()` (fresh buffer, same instance and renderer state) and spawns with the same `cwd` and `config_dir` but `resume_session_id: null`, matching the requirement's literal SpawnConfig list (cwd, config dir, model). Status returns to `'running'` via `bindSpawned`.

### Section 6: Keyboard System Integration (`terminalFocus` and Pane Commands)

**Context flag (R-005.1, R-005.5):** each `TerminalPane.vue` binds its controller's `focused` ref through the existing `useContextFlag('terminalFocus', focused)`. Ref-counting makes pane-to-pane focus transfer safe; any blur (sidebar click, palette open, pane close, overlay state) drops the count to zero and re-enables app shortcuts. `useContextFlag.ts`'s known-flags doc list gains `terminalFocus`. Note: xterm's hidden helper textarea also trips the registry's automatic `inputFocused` flag, which is what lets unmodified printables pass straight through the dispatcher to the TUI today; `terminalFocus` exists for the modified combos that would otherwise dispatch.

**Suppression (R-005.2):** the App.vue registrations for `session.new`, `tab.close`, `app.preventClose`, `tab.next`, `tab.previous`, `tab.reopenClosed`, `tab.goTo1` through `tab.goTo9`, `app.commandPalette` (covers both Ctrl+P and Ctrl+K), and `app.toggleSidebar` each gain `'!terminalFocus'` in `when`. The `DEFAULT_BINDINGS` mirror arrays in `useCommandRegistry.ts` are updated to match. While a pane is focused these combos fall through the dispatcher to xterm and reach the PTY (Ctrl+W as 0x17 delete-word, Ctrl+P/Ctrl+N as readline history, Ctrl+B cursor-back, and so on). `app.showShortcuts` (`Shift+Slash`) needs no change: it is a printable key already passed through under `inputFocused`.

**Pane-management commands (R-005.3, R-005.4):** registered by `TerminalGrid.vue` via `useCommands` (the component that performs the action owns the command), group "Terminal", all rebindable, all visible in palette and cheat sheet automatically:

| Default Key | Command ID | Label | When |
|-------------|-----------|-------|------|
| `Ctrl+Shift+KeyN` | `terminal.newPane` | New Terminal Pane | `!modalOpen`, `!paletteOpen` |
| `Alt+Shift+Equal` | `terminal.splitRight` | Split Pane Right | `!modalOpen`, `!paletteOpen` |
| `Alt+Shift+Minus` | `terminal.splitDown` | Split Pane Down | `!modalOpen`, `!paletteOpen` |
| `Ctrl+Shift+KeyW` | `terminal.closePane` | Close Pane | `!modalOpen`, `!paletteOpen` |
| `Ctrl+Alt+ArrowRight` | `terminal.focusNext` | Focus Next Pane | `!modalOpen`, `!paletteOpen` |
| `Ctrl+Alt+ArrowLeft` | `terminal.focusPrevious` | Focus Previous Pane | `!modalOpen`, `!paletteOpen` |

Conflict audit (OQ-008): plain `Ctrl+<letter>` combos are readline/TUI territory (Ctrl+A/B/C/D/E/F/K/L/N/O/P/R/T/U/W are all meaningful to Claude Code) and are never used. `Ctrl+Shift+<letter>` is safe to claim: without win32-input-mode (explicitly off per ADR-016) a VT stream cannot encode Shift on a C0 control, so the TUI could never distinguish Ctrl+Shift+W from Ctrl+W; intercepting it costs nothing the TUI could otherwise use, and Ctrl+Shift+W/Ctrl+Shift+N mirror Windows Terminal conventions. `Alt+Shift+Equal`/`Alt+Shift+Minus` are Windows Terminal's own split defaults and cannot collide with AltGr (AltGr maps to Ctrl+Alt, not Alt+Shift). `Ctrl+Alt+<arrow>` avoids the AltGr printable-character trap (AltGr only affects printables) and has no TUI meaning. No default uses an unmodified key (R-005.6).

Pane commands intentionally omit `!terminalFocus` so they fire while typing in a pane. No double handling occurs by construction: the registry's capture-phase document listener runs before xterm's element-scoped handlers and calls `preventDefault()` + `stopPropagation()` on dispatch, so a consumed combo never reaches `onData` (R-005.4). Handlers no-op gracefully (with a debug log) when there is no focused pane where one is required; `splitRight`/`splitDown`/`focusNext`/`focusPrevious` also switch `workspaceView` to `'terminal'` so the result is visible. `terminal.newPane` opens the spawn picker pre-selected to the focused pane's project (resolved through `useBrowserStore` by canonical path) per founder ruling 2, falling back to the plain picker when there is no focused pane; `Ctrl+N` (`session.new`) remains the picker entry point outside terminal focus.

### Section 7: Watermark Flow Control (mandatory, R-004.4 / R-004.5)

Pure factory in `src/utils/watermarkFlowControl.ts`, no Vue, no IPC imports:

```ts
export const FLOW_HIGH_WATERMARK = 500 * 1024  // bytes pending in xterm
export const FLOW_LOW_WATERMARK = 64 * 1024

export interface WatermarkController {
  enqueue(bytes: number): void   // before term.write
  drain(bytes: number): void     // from the term.write completion callback
  readonly pendingBytes: number
  readonly paused: boolean
  reset(): void
}

export function createWatermarkController(opts: {
  high?: number
  low?: number
  onPause: () => Promise<void>    // wired to ptyPause(paneId)
  onResume: () => Promise<void>   // wired to ptyResume(paneId)
}): WatermarkController
```

**Key details:**
- Per-Channel-message accounting in the controller: `flow.enqueue(chunk.byteLength); term.write(chunk, () => flow.drain(chunk.byteLength))`. xterm invokes the callback when the data has been parsed, which is the write-buffer depth signal the xterm flow-control guide prescribes.
- Edge-triggered hysteresis: `onPause` fires exactly once when pending crosses `high` upward while not paused; `onResume` fires exactly once when pending crosses `low` downward while paused. No repeated calls in either state (R-004.4).
- Because the backend caps Channel messages at 64 KB and the reader gate stops promptly, pending bytes never exceed `high` plus one message (R-004.5); the unit test asserts the bound with simulated bursts.
- `onPause`/`onResume` rejections (e.g. `PTY_PANE_NOT_FOUND` after a racing exit) are caught by the controller, logged at warn via `createLogger('terminal:flowControl')` with `paneId` and `pendingBytes`, and the state machine resyncs on the next edge. Every transition is logged at debug (`paneId`, `paused`, `pendingBytes`) (R-007.6).
- `reset()` on dispose/respawn clears pending and paused without firing callbacks.

### Section 8: Renderer Budget and Resize Pipeline

**`useTerminalRenderer.ts` (module-level singleton, R-004.1 .. R-004.3):**

- `WEBGL_BUDGET = 8`. Per-pane registration API: `register(leafId, term)`, `unregister(leafId)`, `notifyFocused(leafId)`, `demoteForMove(leafId)` / `restoreAfterMove(leafId)`, `_resetForTesting`.
- Allocation policy: an LRU list ordered by last focus. On registration or focus, the pane is promoted (a `WebglAddon` is constructed and loaded) if under budget; if the budget is exhausted, the least-recently-focused currently-promoted pane is demoted first (addon disposed, xterm falls back to its DOM renderer automatically), then the focused pane is promoted (R-004.2). The deprecated canvas addon is never a dependency (R-004.1).
- `webglcontextlost`: each promotion wires `addon.onContextLoss`, which disposes the addon, marks the pane's `rendererMode = 'dom'` in the store, and excludes that pane from future promotion until respawn or close (OQ-005: permanent demotion, simplest, matches the cascade-rule default). Buffer contents are unaffected (the buffer lives in xterm core, not the renderer) (R-004.3).
- Disposal releases the context for reuse by the next promotion without a reload (R-004.6); `rendererMode` transitions are logged at info via `createLogger('terminal:renderer')` with `leafId`, `paneId`, mode, and cause (budget, contextlost, dispose, move).
- Panes hidden by the preview view keep their renderer state; demotion is driven only by budget pressure and context loss (no thrash on view toggles).

**`useTerminalResize.ts` (per-pane composable, R-001.7):**

- `useTerminalResize(containerRef, { onResize(cols, rows), debounceMs = 75 })`: one `ResizeObserver` per pane on its own container; observations reset a 75 ms timer; on fire, skip when the container has zero width or height (the grid may be `v-show` hidden), call `fit.fit()`, read `term.cols/rows`, clamp to `>= 2`, and invoke `onResize` only when the cell grid actually changed since the last call.
- The controller wires `onResize` to `ptyResize(paneId, cols, rows)` (skipped for non-running panes). A continuous splitter or window drag therefore produces at most one `pty_resize` per pane per debounce window, the first-line mitigation for ConPTY repaint storms pty-core documents. Debug log per dispatch via `createLogger('terminal:resize')`.
- When the grid becomes visible again (`v-show` flip observed as a size change from zero), the same path refits every pane once.

### Section 9: Layout Persistence (OQ-006 resolved: settings store)

Persistence uses the existing settings IPC (`invokeGetSetting`/`invokeSaveSetting`), key `terminalLayout`, stored as JSON in the SQLite `app_settings` table at `~/.claudius/claudius.db`, which satisfies ADR-011 (the file lives in `~/.claudius/`) with zero new backend surface and zero new file formats. Keybinding overrides already use this exact mechanism.

Pure schema module `src/utils/terminalLayout.ts`:

```ts
export interface PersistedLayoutV1 {
  version: 1
  root: PersistedNode | null
}
export type PersistedNode =
  | { type: 'split'; direction: 'row' | 'column'; sizes: number[]; children: PersistedNode[] }
  | { type: 'leaf'; binding: { projectPath: string; configDir: string | null; model: string | null } }

export function serializeLayout(root: LayoutNode | null, panes: Map<string, PaneRecord>): PersistedLayoutV1
export function parsePersistedLayout(raw: unknown): PersistedLayoutV1 | null  // null on any schema violation
export function materializeLayout(p: PersistedLayoutV1): { root: LayoutNode | null; panes: Map<string, PaneRecord> }
```

**Key details:**
- `serializeLayout` captures directions, ordering, sizes, and each leaf's binding. Runtime-only fields (`paneId`, `status`, ids) are not persisted; ids regenerate on materialize. `resumeSessionId` is deliberately not persisted: a restored pane always starts a fresh session in its bound project (resume is a point-in-time action, and replaying an old `--resume` after restart would silently fork stale history).
- `materializeLayout` produces leaves with status `'placeholder'` (R-006.2); `parsePersistedLayout` validates structurally (version check, finite sizes matching child counts, non-empty `projectPath` strings) and returns `null` for anything malformed.
- `restoreLayout()` (store action, called once from `TerminalGrid` `onMounted`): reads the key; missing, unreadable, or invalid data logs a warn via `createLogger('terminal:layout')` and falls back to the empty grid without crashing (R-006.4). After materializing, it marks `cwdMissing` on leaves whose `projectPath` canonical-matches a record returned by the existing `invokeListStaleProjects()` wrapper (no new fs capability needed); paths unknown to the registry are left unmarked and rely on the typed spawn error (R-006.3).
- `persistLayout()` triggers: immediately on split, close, and pane-binding changes; debounced 500 ms on splitter `resized`; and a `beforeunload` listener flushes any pending debounce on shutdown (R-006.1). Persist failures log warn and never block UI.
- Round-trip property (R-006.5): `materializeLayout(parsePersistedLayout(JSON(serializeLayout(tree))))` yields an identical structure (directions, ordering, bindings; sizes within 0.01 tolerance), verified by unit test.

### Section 10: Observability Plan

Frontend logs bridge to `~/.claudius/logs/` via the existing `claudius:log:entry` pipeline. Module names follow the requirement's `terminal:*` scheme (a documented deviation from the directory formula, per the standards pragmatism clause). PTY input and output bytes are never logged at any level.

| Module | Logger | Logged events (level) |
|--------|--------|----------------------|
| `src/ipc/pty.ts` | `ipc:pty` | spawn (info: cwd, flags, dims), write/resize/kill/pause/resume (debug: paneId), IPC failures (warn: code) |
| `TerminalPaneController` | `terminal:pane` | spawn/respawn/exit/dispose (info: leafId, paneId, exitCode), attach/detach (debug), focus gain/loss (debug), write failures (warn) |
| `useTerminalControllers` | `terminal:controllers` | controller create/dispose, exit-event routing, unmatched exit pane id (warn) |
| `useTerminalStore` | `terminal:grid` | split/close/reflow/focus transfer (info), sizes (debug), soft-warning trigger (info) |
| `useTerminalRenderer` | `terminal:renderer` | promotion/demotion with cause (info), contextlost (warn), budget snapshot (debug) |
| flow control (via controller) | `terminal:flowControl` | pause/resume edges (debug: paneId, pendingBytes), pause/resume IPC failure (warn) |
| layout persistence (via store) | `terminal:layout` | persist (debug), restore summary (info: leaf count), fallback on corrupt data (warn) |
| `useTerminalResize` | `terminal:resize` | dispatched resizes (debug: leafId, cols, rows) |

This covers every R-007.6 category: spawn/exit/respawn/close, focus changes, renderer transitions, flow-control transitions, and layout mutations, all with pane ids and structured fields.

### Section 11: Requirements Coverage

| Requirement | Where addressed |
|-------------|-----------------|
| R-001.1 .. R-001.8 | Sections 2, 4, 8 (xterm + fit mount, spawn via wrapper with fitted dims, per-pane Channel writes, verbatim onData forwarding, theme sync, scrollback 1500, debounced resize, no raw invoke) |
| R-002.1 .. R-002.8 | Sections 1, 3, 6 (Splitpanes recursion, split actions with stable keys, quick-split inheritance, close + reflow, focus + indicator, deterministic focus transfer + empty state, soft warning > 12, splitter resize native; no drag-rearrange) |
| R-003.1 .. R-003.6 | Section 5 (picker repurpose, model descope in Key Decision 4, preview unchanged, open-in-terminal with resume, error state with no orphan leaf, keyboard reachability) |
| R-004.1 .. R-004.6 | Sections 7, 8 (webgl budget + DOM fallback, LRU promotion/demotion, contextlost handling, watermark hysteresis, bounded pending bytes, disposal frees contexts) |
| R-005.1 .. R-005.6 | Section 6 (flag via useContextFlag, suppression list, six registered commands, capture-phase no-double-handling, blur clears flag, no unmodified defaults) |
| R-006.1 .. R-006.5 | Section 9 (settings-store persistence + triggers, placeholder restore, stale-path marking, corrupt fallback, round-trip test) |
| R-007.1 .. R-007.6 | Sections 3, 4, 5, 10 (exited state UI, respawn semantics, close on dead pane, aria-live + keyboard reachability, store/controller split, logging plan) |

## File Inventory

### Created

| File | Action | Description |
|------|--------|-------------|
| `src/ipc/pty.ts` | Create | Typed wrappers `ptySpawn`/`ptyWrite`/`ptyResize`/`ptyKill`/`ptyPause`/`ptyResume`, Channel creation, `onPtyExit`, `PTY_EXIT` constant |
| `src/ipc/pty.spec.ts` | Create | Command-name/payload mapping, Channel handler wiring, error propagation (mocked `typedInvoke`/`listen`) |
| `src/types/terminal.ts` | Create | `LayoutNode`/`SplitNode`/`LeafNode`, `PaneRecord`, `PaneBinding`, `PaneStatus`, `RendererMode`, persisted-layout type re-exports |
| `src/stores/useTerminalStore.ts` | Create | Pinia store: layout tree, pane records, focus, soft warning, persist/restore actions |
| `src/stores/useTerminalStore.spec.ts` | Create | Tree mutations, focus transfer, warning trigger, persistence triggers (settings IPC mocked) |
| `src/composables/TerminalPaneController.ts` | Create | Pane-scoped controller: xterm lifecycle, host element, spawn/respawn/dispose, input forwarding, flow wiring, theme watch, custom key handler |
| `src/composables/TerminalPaneController.spec.ts` | Create | Spawn config assembly, onData forwarding, channel-to-term writes, respawn semantics, dispose order (xterm + IPC mocked) |
| `src/composables/useTerminalControllers.ts` | Create | Module-level registry, exit-event subscription and routing, disposeAll |
| `src/composables/useTerminalControllers.spec.ts` | Create | Registry CRUD, exit routing to controller + store, unmatched-exit warn path |
| `src/composables/useTerminalRenderer.ts` | Create | WebGL budget manager: LRU promotion/demotion, contextlost handling, move demote/restore |
| `src/composables/useTerminalRenderer.spec.ts` | Create | Budget order, focused priority, demotion at budget, contextlost permanence, release on unregister |
| `src/composables/useTerminalResize.ts` | Create | ResizeObserver + 75 ms debounce + zero-size guard + fit + change-only dispatch |
| `src/composables/useTerminalResize.spec.ts` | Create | Fake-timer debounce, single dispatch per window, zero-size skip, cols/rows passthrough |
| `src/utils/watermarkFlowControl.ts` | Create | Pure watermark controller factory with `FLOW_HIGH_WATERMARK`/`FLOW_LOW_WATERMARK` |
| `src/utils/watermarkFlowControl.spec.ts` | Create | Hysteresis edges, no repeated pause/resume, pending bound (high + one message), reset, callback failure resync |
| `src/utils/terminalLayout.ts` | Create | Persisted schema v1, serialize/parse/materialize, validation |
| `src/utils/terminalLayout.spec.ts` | Create | Round-trip identity, corrupt/missing/invalid fallback to null, resume-id exclusion |
| `src/utils/terminalTheme.ts` | Create | `buildXtermTheme(theme)`: token mapping + per-mode ANSI palette |
| `src/utils/terminalTheme.spec.ts` | Create | Token mapping correctness, dark/light palettes, full ITheme coverage |
| `src/components/terminal/TerminalGrid.vue` | Create | Grid host: split-tree render, empty state, soft-warning banner, start-all bar, aria-live region, pane command registration, restore + exit-listener lifecycle |
| `src/components/terminal/TerminalGrid.spec.ts` | Create | Tree rendering (including nested splits via TerminalSplitNode), empty state, warning at pane 13, command registration, restore call |
| `src/components/terminal/TerminalSplitNode.vue` | Create | Recursive Splitpanes/leaf renderer with stable keys and `resized` relay (covered by TerminalGrid.spec) |
| `src/components/terminal/TerminalPane.vue` | Create | Pane chrome, host attach/detach, spawn-on-mount, focus handling, overlay dispatch, contextFlag binding |
| `src/components/terminal/TerminalPane.spec.ts` | Create | Spawn on mount, attach/detach, focus + flag, header actions, announcement emission (xterm mocked) |
| `src/components/terminal/TerminalPaneOverlay.vue` | Create | Pure presentational placeholder/spawning/exited/error states with Start/Respawn/Retry/Close affordances |
| `src/components/terminal/TerminalPaneOverlay.spec.ts` | Create | Per-state rendering, missing-cwd notice, keyboard activation, emitted actions, aria attributes |
| `src/components/terminal/index.ts` | Create | Barrel: `TerminalGrid`, `TerminalPane`, `TerminalPaneOverlay` |

### Modified

| File | Action | Description |
|------|--------|-------------|
| `package.json` | Modify | Add `@xterm/xterm` (^5), `@xterm/addon-fit` (^0.10), `@xterm/addon-webgl` (^0.18), `splitpanes` (^4) |
| `src/App.vue` | Modify | `workspaceView` switch, always-mounted TerminalGrid, Terminal tab-bar wiring, pendingSession watcher rewritten to spawn panes, open-in-terminal handler, `'!terminalFocus'` added to the Section 6 command list, drop WorkspaceEmptyState usage |
| `src/App.spec.ts` | Modify | View switching, pane-spawn pendingSession flow, suppression `when` assertions |
| `src/composables/useCommandRegistry.ts` | Modify | Six terminal default bindings appended; `when` mirrors updated with `!terminalFocus` for the suppressed commands |
| `src/composables/useCommandRegistry.spec.ts` | Modify | New-binding resolution, suppression behavior under `terminalFocus` |
| `src/composables/useContextFlag.ts` | Modify | Known-flags doc list gains `terminalFocus` |
| `src/composables/index.ts` | Modify | Barrel exports for the new composables and controller |
| `src/types/index.ts` | Modify | Re-export `src/types/terminal.ts` |
| `src/components/workspace/WorkspaceTabBar.vue` | Modify | Fixed leading Terminal entry (`terminal-active` prop, `select-terminal` emit), non-closable, accessible tab semantics |
| `src/components/workspace/WorkspaceTabBar.spec.ts` | Modify | Terminal entry rendering, active state, emit |
| `src/components/sidebar/SidebarContentPanel.vue` | Modify | "Open in terminal" context menu item + `open-in-terminal` emit on session rows |
| `src/components/sidebar/SidebarContentPanel.spec.ts` | Modify | Menu item presence, emit payload, preview click path unchanged |
| `src/components/sidebar/TheSidebar.vue` | Modify | `open-in-terminal` emit passthrough to App.vue |
| `src/components/SessionView.vue` | Modify | Relay SessionBar's open-in-terminal action upward with the session meta |
| `src/components/SessionView.spec.ts` | Modify | Button emit coverage; preview rendering unchanged |
| `src/components/SessionBar.vue` | Modify | "Open in terminal" button with shortcut-free tooltip and aria-label |
| `src/components/sidebar/NewSessionModal.vue` | Modify | Spawn-picker copy/labels ("New Terminal"); structure, carousel, and keyboard nav unchanged |
| `src/components/sidebar/NewSessionModal.spec.ts` | Modify | Updated copy assertions; confirm still produces the same PendingSession shape |
| `src/test/factories.ts` | Modify | `makePaneRecord`, `makePaneBinding`, `makeLayoutTree`, `makeExitInfo`, `createMockTerminal`, `createMockChannel`, `stubResizeObserver` |

No changes to: `src-tauri/**` and `crates/**` (backend is pty-core's, consumed as-is), `src/types/generated/` (pty-core regenerates it), `src/ipc/invoke.ts`, `src/ipc/errors.ts`, `useNewSession.ts` (PendingSession reused unchanged), `SessionController.ts` (preview scope untouched), `tauri.conf.json`, capabilities (stale-project matching avoids new fs permissions), `vitest.config.ts`.

## Data Model Changes

No database schema changes. One new `app_settings` row in the existing SQLite store (`~/.claudius/claudius.db`): key `terminalLayout`, value `PersistedLayoutV1` JSON (Section 9). The schema is versioned (`version: 1`) for future migration; unknown versions fall back to the empty grid with a warning.

## API Changes

No new backend IPC. This spec consumes the pty-terminal-core surface exactly as pinned (six commands, binary Channel, `claudius:pty:exit`, `PTY_*` codes) and the existing `get_setting`/`save_setting` commands.

New frontend module API: `src/ipc/pty.ts` exports listed in Section 2. New commands in the command registry (UI-level, not IPC): `terminal.newPane`, `terminal.splitRight`, `terminal.splitDown`, `terminal.closePane`, `terminal.focusNext`, `terminal.focusPrevious`.

**Cross-spec contract gap (flagged):** approved R-003.2 expects the picker's model selection to flow through `SpawnConfig` to the CLI, but the pinned `SpawnConfig` is `{ cwd, config_dir?, resume_session_id?, cols, rows }` with no model or args field (pty-core Key Decision 5 explicitly forbids frontend argv). OQ-003 anticipated this. Resolution here: model selection is descoped (Key Decision 4); restoring it requires a one-line pty-core amendment (`model: Option<String>` appended to `claude` argv as `--model <id>`) plus a picker step, deferred until requested.

## Test Strategy

Vitest, jsdom, co-located `.spec.ts`. Mock at module boundaries only: `@/ipc/pty`, `@/ipc/settings`, `@/ipc/browser`, `@xterm/xterm`, `@xterm/addon-fit`, `@xterm/addon-webgl`, `@tauri-apps/api/event`, plus a manual `ResizeObserver` stub. Never mock internal terminal modules against each other. xterm and WebGL cannot run in jsdom, which is exactly why renderer, flow control, layout, and theme logic live in plain modules.

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `src/ipc/pty.ts` | `src/ipc/pty.spec.ts` | Each wrapper invokes the right command name with the right payload; `ptySpawn` constructs a Channel and routes `onmessage` ArrayBuffers as `Uint8Array`; dimension pre-validation; `onPtyExit` subscribes to `claudius:pty:exit` and unwraps payloads; `ClaudiusIpcError` propagation |
| `src/utils/watermarkFlowControl.ts` | co-located spec | Pause exactly once crossing 500 KB up; resume exactly once crossing 64 KB down; no repeats while paused/running; pending never exceeds high + one 64 KB message under burst simulation; reset; rejected callback resyncs on next edge |
| `src/utils/terminalLayout.ts` | co-located spec | Serialize/parse/materialize round-trip identity (directions, order, bindings, sizes tolerance 0.01); placeholder status on materialize; `resumeSessionId` excluded; null on bad version/shape/sizes; null-root handling |
| `src/utils/terminalTheme.ts` | co-located spec | Background/foreground/cursor/selection token mapping; 16 ANSI entries both modes; reacts to a different `Theme` input |
| `src/stores/useTerminalStore.ts` | co-located spec | `addLeaf`/`splitLeaf` (same-direction insert vs node wrap), `removeLeaf` reflow + single-child collapse, deterministic focus transfer, empty-state at zero leaves, soft warning at pane 13 + re-arm, `bindSpawned`/`markExited`/`markError`, persist triggers (immediate vs debounced, fake timers), restore fallback on corrupt data, stale-path marking |
| `src/composables/TerminalPaneController.ts` | co-located spec | `spawn` builds `SpawnConfig` from binding + fitted dims; `onData` forwards verbatim to `ptyWrite`; channel chunks go to `term.write` with flow accounting; Ctrl+V forwards `\x16` and suppresses default; respawn resets the terminal and omits resume id; dispose calls kill then releases addons/terminal; theme watch updates `term.options.theme` |
| `src/composables/useTerminalControllers.ts` | co-located spec | create/get/dispose/disposeAll; exit event routes by `pane_id` to controller and `store.markExited`; unmatched exit logged and dropped |
| `src/composables/useTerminalRenderer.ts` | co-located spec | Promotion under budget; LRU demotion when over budget favoring focused pane; contextlost demotes permanently and frees a slot; unregister releases; move demote/restore pairing |
| `src/composables/useTerminalResize.ts` | co-located spec | 75 ms debounce with fake timers; one dispatch per window across rapid observations; zero-size skip; no dispatch when cols/rows unchanged; clamping |
| `src/components/terminal/TerminalGrid.vue` | co-located spec | Renders nested split tree from store state; empty-state affordance; warning banner visibility and dismissal; aria-live region updates; registers the six commands on mount and unregisters on unmount; calls `restoreLayout` once |
| `src/components/terminal/TerminalPane.vue` | co-located spec | Creates controller and spawns for `'spawning'` records; re-attaches existing controller hostEl; click focuses leaf + flag count; header buttons emit split/close; overlay state selection |
| `src/components/terminal/TerminalPaneOverlay.vue` | co-located spec | Placeholder (with and without `cwdMissing`), spawning (`aria-busy`), exited (code shown, Respawn/Close emits, keyboard activation), error (typed message, Retry/Close) |
| `src/composables/useCommandRegistry.ts` (delta) | existing spec extended | Terminal bindings resolve; suppressed commands do not dispatch while `terminalFocus` set; pane commands do dispatch while `terminalFocus` set |
| `src/App.vue` (delta) | existing spec extended | pendingSession spawns a pane and switches view; open-in-terminal handler builds the resume binding; Terminal tab toggles view |
| `SidebarContentPanel` / `SessionView` (delta) | existing specs extended | "Open in terminal" emits with session meta; preview click path byte-identical to before |
| `WorkspaceTabBar` (delta) | existing spec extended | Terminal entry fixed, non-closable, active-state and emit |

End-to-end pane lifecycle (integration-style, still Vitest): one suite in `TerminalGrid.spec.ts` drives spawn, simulated channel output, input forwarding, resize, exit event, respawn, and close against fully mocked `@/ipc/pty` and the mock Terminal, asserting store/controller/IPC interactions in sequence.

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `makePaneRecord(overrides?)` | `src/test/factories.ts` | `PaneRecord` with sensible defaults |
| `makePaneBinding(overrides?)` | `src/test/factories.ts` | Binding defaults (project path, null configDir/resume/model) |
| `makeLayoutTree(shape)` | `src/test/factories.ts` | Build split trees from a compact spec (e.g. `['row', leaf, ['column', leaf, leaf]]`) |
| `makeExitInfo(overrides?)` | `src/test/factories.ts` | `ExitInfo` payloads including null exit codes |
| `createMockTerminal()` | `src/test/factories.ts` | Hand-written xterm double: captures `onData`/`onBinary` handlers, `write(data, cb)` with controllable callback timing, `options`, `reset`, `dispose`, fake `textarea`, `getSelection` |
| `createMockChannel()` | `src/test/factories.ts` | Pushable `onmessage` stand-in for the Tauri Channel |
| `stubResizeObserver()` | `src/test/factories.ts` | Installs a global ResizeObserver capturing callbacks for manual firing; returns restore fn |

### What NOT to Test

- Real xterm rendering, parsing, or WebGL behavior (not runnable in jsdom; covered by `cargo tauri dev` smoke)
- Splitpanes internals (drag mechanics, size math); only our `resized` handling and tree rendering
- The Tauri Channel/event transport itself (mocked at `src/ipc/pty.ts` boundary)
- `TerminalSplitNode.vue` in isolation (pure recursion, covered through TerminalGrid)
- Barrels (`index.ts`), `package.json`, CSS/visual styling, focus-ring appearance (manual a11y check)
- Actual ConPTY behavior, `claude` spawning, image paste end-to-end (manual smoke: spawn a pane, paste an image with Ctrl+V, confirm the TUI receives it)
- WebView2 Ctrl+W window-close interaction (manual smoke gate, see Risks)

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Grid placement in the workspace | Single global grid as a `v-show`-kept-alive workspace view beside preview tabs; fixed leading "Terminal" tab-bar entry | Grid as a regular closable tab per context; replacing the tab system entirely; per-context grids | Panes span projects, so per-context grids fragment the headline feature; `v-show` keeps PTYs and buffers alive during preview reading; preview tabs stay byte-identical per R-003.3 |
| 2 | Pane controller identity (OQ-007, ADR-014 amendment) | New `TerminalPaneController` + `useTerminalControllers` registry; store owns serializable layout/records, controller owns live xterm/PTY wiring; preview `SessionController` untouched | Grafting pane state onto `SessionController`; all state in the Pinia store; all state in component refs | Matches the OQ-007 recommendation and the amended ADR-014 scope (PTY handle in a pane-scoped controller); live Terminal objects in Pinia would break devtools/serialization; component-local state dies on layout restructuring |
| 3 | Buffer survival across layout mutations | Controller-owned host element reparented on mount/unmount; WebGL addon disposed before a move and re-promoted after | Recreate terminals and replay scrollback; rely on Vue keys never remounting | Wrapping a leaf into a new split node necessarily remounts components; reparenting the live element is the VS Code-style approach; the addon cycle dodges canvas context loss on DOM moves |
| 4 | Model selection (R-003.1/R-003.2 vs pinned contract) | Descoped: picker collects no model, `PaneBinding.model` reserved and always null, persisted schema keeps the field; users use the TUI's `/model` | Amending pty-core's `SpawnConfig` now; frontend argv passthrough | The pinned `SpawnConfig` has no model field and the founder pinned it verbatim; pty-core Key Decision 5 forbids frontend argv. Flagged as the one cross-spec conflict; the reserved field makes a later amendment non-breaking |
| 5 | Persistence mechanism (OQ-006) | Settings store key `terminalLayout` in `~/.claudius/claudius.db` via existing `get_setting`/`save_setting` | Dedicated `~/.claudius/terminal-layout.json` (new Rust IO or fs-plugin scope); localStorage | Zero new backend surface, transactional SQLite writes, same mechanism keybindings already trust, still physically inside `~/.claudius/` per ADR-011 |
| 6 | Split inheritance (OQ-001, founder ruling) | Quick split silently inherits focused pane's cwd/project/configDir, fresh session; picker remains the explicit new-pane path and defaults to the focused pane's project | Picker on every split; inherit including resume id | Founder ruling 2 verbatim; one-keystroke splits are the multi-session workflow's hot path |
| 7 | Restore affordance shape (OQ-002) | Per-pane Start button plus a "Start all panes" bar; missing cwd flagged via `invokeListStaleProjects()` match; Start stays enabled and failures land in the in-pane error state | Auto-respawn (vetoed by ruling); blocking relocate prompt; fs-plugin `exists()` checks | Ruling 1 forbids auto-respawn; the backend fail-fasts on missing cwd anyway, so blocking adds a second validator; stale-registry matching needs no new capability grants |
| 8 | WebGL re-promotion after context loss (OQ-005) | Permanent DOM demotion for that pane until respawn or close | Retry promotion on next focus; timed retry | Context loss signals GPU pressure; retry loops can thrash; matches the cascade-rule default and the requirements recommendation |
| 9 | Exit notification consumption (OQ-004) | Single `onPtyExit` listener in the controller registry routing `claudius:pty:exit` by `pane_id`; `pty_kill` paths update state locally (no event arrives, by contract) | Per-pane listeners; sentinel Channel messages | Matches pty-core Key Decision 1 exactly; one listener avoids N subscriptions and centralizes the unmatched-id warn path |
| 10 | Default pane keybindings (OQ-008) | `Ctrl+Shift+KeyN/KeyW`, `Alt+Shift+Equal/Minus`, `Ctrl+Alt+ArrowLeft/Right` (Section 6 table) | `Ctrl+<letter>` family; `Ctrl+Alt+<letter>`; leader-key chords | Plain Ctrl+letters belong to the TUI/readline; Ctrl+Alt+letters collide with AltGr on international layouts; Ctrl+Shift+letters are VT-indistinguishable from Ctrl+letter so claiming them costs the TUI nothing; Alt+Shift+Equal/Minus and Ctrl+Shift+W are Windows Terminal conventions |
| 11 | Suppression mechanism (R-005.2) | Add `'!terminalFocus'` to command-level `when` at registration sites; no dispatcher changes | Per-binding `when` evaluation in the dispatcher (DefaultBinding.when is currently ordering documentation only) | Smallest change to a proven dispatcher; per-binding conditions would let one command differ per key (e.g. Ctrl+Shift+P palette under terminal focus) but adds registry semantics this milestone does not need; users can rebind instead |
| 12 | Ctrl+V handling | Forward literal `\x16` to the PTY, suppress browser paste; Ctrl+Shift+V keeps browser text paste; Ctrl+Shift+C copies selection | Pure browser paste (breaks image paste: an image-only clipboard produces no text and the TUI never sees the key); async clipboard sniffing to choose a path | The TUI reads the OS clipboard itself on `\x16` (text and images), which is exactly the native-terminal behavior ADR-016 counts on; sniffing adds latency and permission complexity |
| 13 | Flow control shape | Pure factory `createWatermarkController` in `src/utils/`, injected pause/resume callbacks, per-message byte accounting via `term.write` callbacks | Logic inline in the controller; a composable with refs | The requirement demands jsdom-testable hysteresis; injection keeps it free of IPC imports; mirrors the `chatDensity.ts` pure-util precedent |
| 14 | Renderer budget policy | Constant budget 8, LRU by last focus, focused pane always wins, demote-before-promote | Visibility-observer-driven budgets; per-monitor heuristics | Deterministic and unit-testable; IntersectionObserver adds churn for panes that are all usually visible in a grid; 8 sits safely under Chromium's 16-context page cap |
| 15 | xterm `screenReaderMode` | Off this milestone; accessibility carried by pane chrome, overlays, and aria-live announcements | On by default; user setting | The mode disables renderer fast paths and the alternate-screen TUI emits noisy diffs; requirements scope the a11y contract to pane chrome; revisit on demand |
| 16 | Respawn semantics (R-007.2) | Same `cwd` + `config_dir`, `resume_session_id` always null, `term.reset()` on the existing instance | Re-resume the original session id; new Terminal instance | The requirement's literal SpawnConfig list excludes resume; replaying an old resume id after the session advanced would fork stale history; reusing the instance preserves renderer state and avoids addon churn |
| 17 | Store technology | Pinia setup store for `useTerminalStore` | Module-level reactive composable (useWorkspace style) | The requirements name a store in `src/stores/`; matches `useBrowserStore` precedent; contents are plain serializable data so Pinia costs nothing |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Ctrl+W under `terminalFocus` falls through to WebView2 and closes the window despite xterm's `preventDefault` | High | Low | xterm preventDefaults keys it handles, same mechanism `app.preventClose` relies on today; explicit manual smoke gate; fallback documented in Section 6: keep `app.preventClose` active under `terminalFocus` with a handler that forwards `\x17` to the focused pane itself |
| Reparenting the terminal canvas on layout mutation loses the WebGL context or garbles output | Med | Med | Demote-before-move/re-promote-after cycle (Key Decision 3); `webglcontextlost` handler as net; buffer integrity is renderer-independent |
| Channel `onmessage` payload shape differs from `ArrayBuffer` for raw frames in some Tauri patch versions | Med | Low | Single conversion point in `src/ipc/pty.ts` (`Uint8Array` from whatever arrives, with a defensive instanceof check); contract pinned with pty-core's smoke test |
| Image paste regression: forwarding `\x16` fails to trigger the TUI's clipboard read in some claude versions | Med | Low | Manual smoke on every CLI update (paste text + image); Ctrl+Shift+V browser-paste fallback always available for text; behavior isolated in one custom key handler |
| Sustained multi-pane floods saturate the single WebView2 IPC pipe before per-pane watermarks bite | Med | Med | Backend coalescing (64 KB / 4 ms) bounds message rate; watermarks bound per-pane memory; DOM demotion reduces render cost; flow-control logs make diagnosis cheap; budget knobs are constants in one file |
| Splitpanes keyed re-render still remounts untouched panes in some mutation shapes, causing visible flicker | Med | Low | Stable `nodeId`/`leafId` keys; host-element reattachment makes remounts cosmetic-only; TerminalGrid spec asserts no spurious controller disposals across mutations |
| jsdom xterm mock drifts from real xterm behavior (write callback timing, textarea focus) | Med | Med | Mock kept minimal and hand-written in factories; behavior-critical paths (flow control, renderer, layout) are pure modules that do not depend on the mock; `cargo tauri dev` smoke validates the real terminal |
| Settings-store write pressure from splitter drags | Low | Low | 500 ms debounce, immediate persist only on structural changes; writes are single-row upserts |
| Splitter resize is mouse-only (Splitpanes has no keyboard separator support), an a11y gap | Low | High | Documented limitation; all pane management (split, close, focus) is keyboard-complete via rebindable commands; Dockview upgrade path may close the gap later |
| Stale-project matching misses a deleted cwd not tracked by the registry (placeholder shows no warning) | Low | Med | Spawn fail-fast (`PTY_SPAWN_FAILED` with cwd in the message) lands in the in-pane error state; acceptable per founder ruling on restore affordances |

## Review

_Not yet reviewed. Run `/spec-review terminal-grid` to analyze this document against the codebase._

---

**Documentation Reference note (resolved 2026-06-10):** rows for `docs/adr/016-embedded-terminal-architecture.md`, the terminal-pivot roadmap set, and the three terminal-pivot specs (including this one) have been added to CLAUDE.md's Documentation Reference table at project level; no action remains for this spec.
