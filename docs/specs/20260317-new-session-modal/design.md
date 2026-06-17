# Design: New Session Modal

## Technical Overview

The New Session Modal introduces a keyboard-first, multi-step picker flow for creating new Claude CLI sessions. It sits between three entry points (Ctrl+N, command palette, context menu) and the existing session launch infrastructure (`useWorkspace.openTab()` + `useProviderStore.resumeSession()`). The architecture is a thin modal component backed by a `useNewSession` composable that encapsulates all picker state, navigation logic, and session creation orchestration. No backend changes are required — the modal reads from `useBrowserStore` for picker options and writes through `useWorkspace` + `useProviderStore` for tab creation and CLI process launch.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| `20260314-workspace-tabs` | Complete | Provides `useWorkspace.openTab()` for tab creation |
| `20260314-sidebar-v2-layer1-content-panel` | Complete | Provides "New session here" context menu placeholder and `useContentPanel` for status resolution |
| `20260314-context-badge-customization` | Complete | Provides `usePixelarticons` and badge rendering for context picker options |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Vue composable conventions, BEM CSS, script setup, import ordering |
| Accessibility Standards | `docs/standards/accessibility.md` | Modal ARIA (`role="dialog"`, `aria-modal`), listbox ARIA, focus trap, keyboard nav contract |
| Modal Pattern | `docs/patterns/vue-modal.vue` | BaseModal usage, focus trap, Escape handling, focus restoration |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | `useKeyboardNav` composable API for arrow-key list navigation |
| Overlay Pattern | `docs/patterns/vue-overlay.vue` | Command palette pattern for search + keyboard nav in overlays |
| Project & Session UX | `docs/ux/project-session-ux.md` | Persona scenarios (Alex speed, Morgan multi-config), keyboard-first design |
| Sidebar V2 Roadmap | `docs/roadmaps/sidebar-v2/roadmap.md` | Layer 2 definition, config/lens awareness |
| Persistent Process ADR | `docs/adr/012-persistent-process-architecture.md` | Session launch lifecycle, `CLAUDE_CONFIG_DIR`, working directory |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | Config dir layout, session UUID format |
| Workspace Tabs Spec | `docs/specs/20260314-workspace-tabs/` | `useWorkspace.openTab()` API, `TabEntry` / `SessionMeta` types |
| Session Lifecycle Spec | `docs/specs/20260308-session-lifecycle/` | Config dir management, provider execution flow |
| Context Badge Spec | `docs/specs/20260314-context-badge-customization/` | `usePixelarticons.getSvg()`, badge rendering (icon vs initials vs auto-derived) |
| Layer 1 Content Panel Spec | `docs/specs/20260314-sidebar-v2-layer1-content-panel/` | `SidebarContentPanel` codebase context menu, "New session here" placeholder |
| BaseModal Implementation | `src/components/base/BaseModal.vue` | Actual modal component: focus trap, `maxWidth` prop, Teleport, transitions |
| ContextSettingsModal | `src/components/sidebar/ContextSettingsModal.vue` | Reference for modal+picker pattern built on BaseModal |
| useWorkspace | `src/composables/useWorkspace.ts` | `openTab(contextId, sessionMeta)` API, singleton reactive state |
| useProviderStore | `src/stores/useProviderStore.ts` | `executePrompt()`, `resumeSession()`, `PromptOptions.config_dir` / `.working_directory` |
| useBrowserStore | `src/stores/useBrowserStore.ts` | `sortedGroups`, `sortedProjects`, `sessions`, group/project data |
| useContentPanel | `src/composables/useContentPanel.ts` | `getSessionStatus()`, `CodebaseSection`, `SessionRowData` types |
| useCommandPalette | `src/composables/useCommandPalette.ts` | Global keyboard shortcut pattern, `isOpen` state |
| usePixelarticons | `src/composables/usePixelarticons.ts` | `getSvg(name)` for icon rendering in context picker |
| Browser Types | `src/types/browser.ts` | `GroupRecord`, `ProjectRecord`, `ConfigDirRecord`, `SessionMeta` |
| Workspace Types | `src/types/workspace.ts` | `TabEntry` |
| Palette Types | `src/types/palette.ts` | `PaletteAction` union, `'new-session'` variant |
| Test Factories | `src/test/factories.ts` | `makeGroup()`, `makeProject()`, `makeSession()`, `makeConfigDir()` |

## Technical Approach

### Section 1: `useNewSession` Composable

The composable owns all modal state, picker navigation, and session creation logic. It is consumed by the `NewSessionModal` component and by `App.vue` (for `openModal()` / `createSession()` calls from Ctrl+N, command palette, and context menu).

**State model:**

```
isModalOpen: boolean
currentStep: 'context' | 'codebase' | 'lens'
selectedContextId: string | null
selectedCodebaseId: string | null
selectedConfigDirPath: string | null
```

**Picker option derivation** (all computed from `useBrowserStore`):

- **Context options:** `browserStore.sortedGroups` + a synthetic `{ id: '__ungrouped__', name: 'Ungrouped' }` entry if ungrouped projects exist. Each option includes the group's badge visual (icon name, custom initials, or auto-derived 2-letter initials), name, and codebase count derived from `sortedProjects.filter(p => p.group_id === group.id).length`.

- **Codebase options:** `browserStore.sortedProjects.filter(p => p.group_id === selectedContextId)` (mapping `__ungrouped__` to `null`). Each option shows the project `display_name`, session count from `browserStore.sessions.get(projectId)?.length ?? 0`, and truncated path.

- **Lens options:** `selectedProject.config_dirs` from the `ProjectRecord`. Each option shows the config dir's `project_slug` as a label and `account_uuid` when available. Only surfaced when `config_dirs.length > 1`; auto-selected when length is 1.

**Navigation logic:**

- `openModal(options?)` — sets `isModalOpen = true`. If `options.contextId` is provided, pre-selects that context and jumps to the `'codebase'` step. If `options.codebaseId` is also provided, pre-selects the codebase and jumps to `'lens'` step (or creates the session directly if single-lens).
- `selectContext(contextId)` — sets `selectedContextId`, advances to `'codebase'` step, clears codebase/lens selections.
- `selectCodebase(codebaseId)` — sets `selectedCodebaseId`. If the project has exactly one config dir, auto-selects it and calls `confirmSelection()`. If multiple, advances to `'lens'` step.
- `selectLens(configDirPath)` — sets `selectedConfigDirPath` and calls `confirmSelection()`.
- `goBack()` — navigates to the previous step. From `'codebase'` goes to `'context'` (clearing codebase/lens). From `'lens'` goes to `'codebase'` (clearing lens).
- `closeModal()` — resets all state, sets `isModalOpen = false`.

**Session creation** (`confirmSelection()`):

1. Generate a client-side UUID (`crypto.randomUUID()`) for the session stub.
2. Build a `SessionMeta` stub with: `id` = generated UUID, `project_id` = selectedCodebaseId, `config_dir` = selectedConfigDirPath, and minimal defaults for other fields (empty `file_path`, zero counts, current timestamp).
3. Call `workspace.openTab(selectedContextId, stubSessionMeta)` to create and focus the tab.
4. Close the modal.
5. The user types their prompt in `ChatInput`. When they send, `App.vue.handleSend()` reads the tab's `sessionMeta` to extract `working_directory` (from the project's `path`) and `config_dir`, then calls `providerStore.executePrompt(text, { working_directory, config_dir })`. The real session ID arrives via the `SessionStarted` provider event and will be used for subsequent interactions.

**Instant launch path** (`createSession(contextId, codebaseId, configDirPath)`):

A direct method that bypasses the modal entirely. Used by the "New session here" context menu for single-lens codebases. Executes steps 1-4 of `confirmSelection()` without opening the modal.

**Key design details:**

- The composable uses module-level refs (like `useWorkspace`) for singleton behavior — all consumers share the same state.
- No IPC calls. The composable reads from stores and writes through `useWorkspace`.
- The generated stub UUID is temporary. When the CLI process starts, it emits a `SessionStarted` event with the real session UUID. The tab's `sessionId` in the workspace is the stub until the first prompt is sent and the CLI responds. This is consistent with the existing flow where `providerStore.lastSessionId` updates on stream events.

### Section 2: `NewSessionModal` Component

A presentational component that renders the cascading picker steps inside `BaseModal`. The component delegates all logic to `useNewSession` and focuses on rendering and keyboard handling.

**Structure:**

```
<BaseModal :open="isModalOpen" :title="modalTitle" max-width="440px">
  <!-- Step: Context picker -->
  <div v-if="currentStep === 'context'" role="listbox">
    <PickerOption v-for="ctx in contextOptions" ... />
  </div>

  <!-- Step: Codebase picker -->
  <div v-if="currentStep === 'codebase'" role="listbox">
    <PickerOption v-for="cb in codebaseOptions" ... />
  </div>

  <!-- Step: Lens picker -->
  <div v-if="currentStep === 'lens'" role="listbox">
    <PickerOption v-for="lens in lensOptions" ... />
  </div>
</BaseModal>
```

**Dynamic title:** Computed from `currentStep`:
- `'context'` → `"New Session — Select context"`
- `'codebase'` → `"New Session — Select codebase"`
- `'lens'` → `"New Session — Select lens"`

**Picker option rendering:**

Each step renders a vertical list of option rows. Rows are `div` elements with `role="option"` and `aria-selected` bound to the keyboard highlight. Each row shows:

- **Context row:** Badge visual (inline SVG via `usePixelarticons.getSvg()` or text initials), group name, codebase count. The "Ungrouped" row uses `..` as its badge text.
- **Codebase row:** Project `display_name`, session count (muted), truncated `path` (muted). Status dot if any session is running/error (via `getSessionStatus()`).
- **Lens row:** Config dir `project_slug` as label, `account_uuid` if present (muted), `is_default` indicator.

**Keyboard navigation:**

The component uses `useKeyboardNav` from `docs/patterns/vue-keyboard-nav.ts` with these bindings:

- `ArrowUp/ArrowDown` — moves highlight through current step's options.
- `Enter` — confirms highlighted option (calls `selectContext`/`selectCodebase`/`selectLens`).
- `Backspace` — calls `goBack()` (navigates to previous step). From `'context'` step, does nothing.
- `Escape` — closes the modal (handled by `BaseModal`).
- `Home/End` — jumps to first/last option.

The `items` ref for `useKeyboardNav` updates reactively when `currentStep` changes, reflecting the IDs of the current step's options.

**Scroll-into-view:** When the highlight changes, the component calls `scrollIntoView({ block: 'nearest' })` on the highlighted option's DOM element. This is done via a `watch` on `focusedId` that uses a `ref` map of item elements.

**Highlight initialization:** On step transition, the first option is highlighted by default. If pre-selection is active (e.g., opening at codebase step with context pre-selected), the pre-selected option is highlighted.

### Section 3: Entry Point Integration

Three entry points converge on `useNewSession`:

**Ctrl+N (App.vue):**

Modify `handleKeydown` in `App.vue` to call `useNewSession().openModal()` instead of the current `handleNewSession()`. Add `newSession.isModalOpen` to the `isOverlayActive()` check so that Ctrl+N is suppressed when the modal is already open. Pre-selection: if `activeContextIdOverride` is set (user has selected a group in the rail), pass it as `options.contextId`.

```typescript
// Before:
function handleNewSession() {
  browserStore.clearSelection()
  browserStore.setForkMode(false)
  providerStore.resetSession()
  sessionLifecycle.reset()
}

// After: handleNewSession() still exists for legacy callers (TheHeader button),
// but Ctrl+N and palette now route through useNewSession.
```

**Command palette (`handlePaletteSelect` in App.vue):**

Change the `'new-session'` case to call `useNewSession().openModal()` instead of `handleNewSession()`. Pre-selection applied the same way as Ctrl+N.

**"New session here" (SidebarContentPanel.vue):**

Wire the `'new-session'` case in `handleCodebaseMenuSelect` to:
1. Look up the `ProjectRecord` for the target codebase ID.
2. If `project.config_dirs.length === 1`: call `useNewSession().createSession(contextId, codebaseId, project.config_dirs[0].path)` for instant launch.
3. If `project.config_dirs.length > 1`: call `useNewSession().openModal({ contextId, codebaseId })` to open the modal at the lens step.

### Section 4: `isOverlayActive` Guard

The existing `isOverlayActive()` function in `App.vue` currently only checks `isPaletteOpen`. Extend it to also check `newSession.isModalOpen`:

```typescript
function isOverlayActive(): boolean {
  return isPaletteOpen.value || newSession.isModalOpen.value
}
```

This ensures Ctrl+N is suppressed when the new session modal (or any other overlay) is already open, per R-001.1. The guard also prevents tab shortcuts (Ctrl+W, Ctrl+Tab, etc.) from firing while the modal is open.

### Section 5: Session Stub and Lifecycle

The session stub pattern:

1. **Stub creation:** `useNewSession.confirmSelection()` generates a `SessionMeta` with `crypto.randomUUID()` as `id`. Fields like `file_path`, `message_count`, etc. are set to sensible empty/zero defaults. This stub is passed to `workspace.openTab()`.

2. **Tab display:** The tab renders with the stub's data. Since the session has no messages, the workspace shows the empty state or the chat input area. The tab's title derives from the codebase name (no `last_prompt` yet).

3. **First prompt:** When the user sends a message via `ChatInput`, `App.vue.handleSend()` reads the active tab's `sessionMeta` to get `config_dir` and `working_directory`. Because `lastSessionId` is null (new session), it calls `providerStore.executePrompt(text, options)`.

4. **CLI response:** The provider emits `SessionStarted` with the real session UUID. `useTabMessages` routes events by session ID. The tab's stub session ID works as the key — live messages accumulate under the original stub ID. If the session ID needs updating (for display or persistence), that's a future concern for session reconciliation.

**Why not update the tab's session ID?** Updating would require re-keying the workspace map, the tab messages map, and the provider's running sessions map. This is complex and fragile. Instead, the stub ID serves as the local key, and the real session ID is tracked via `providerStore.lastSessionId` for CLI interactions. The JSONL file on disk uses the real UUID; Claudius's in-memory state uses the stub.

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `src/composables/useNewSession.ts` | Create | Composable: modal state, picker navigation, option derivation, session creation orchestration |
| `src/composables/useNewSession.spec.ts` | Create | Unit tests: modal lifecycle, step navigation, auto-skip, pre-selection, createSession calls |
| `src/components/sidebar/NewSessionModal.vue` | Create | Modal component: cascading picker steps, keyboard nav, option rendering |
| `src/components/sidebar/NewSessionModal.spec.ts` | Create | Unit tests: step rendering, keyboard navigation, option display, pre-selection state |
| `src/App.vue` | Modify | Wire Ctrl+N and palette `'new-session'` to `useNewSession().openModal()`, add modal to overlay guard, render `NewSessionModal` in template |
| `src/components/sidebar/SidebarContentPanel.vue` | Modify | Wire `'new-session'` context menu action to `useNewSession().createSession()` or `.openModal()` based on lens count |
| `src/composables/index.ts` | Modify | Add `useNewSession` to barrel exports |
| `src/test/factories.ts` | Modify | No new factories needed — existing `makeGroup`, `makeProject`, `makeConfigDir`, `makeSession` cover all picker option scenarios |

## Data Model Changes

None. All data comes from existing `useBrowserStore` state (`GroupRecord`, `ProjectRecord`, `ConfigDirRecord`). The session stub uses the existing `SessionMeta` interface with empty/zero defaults for non-required fields.

## API Changes

None. No new IPC commands or backend changes. The modal reads from the frontend store and writes through existing composables/stores.

## Test Strategy

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `src/composables/useNewSession.ts` | `src/composables/useNewSession.spec.ts` | **Modal lifecycle:** `openModal()` sets `isModalOpen=true`, `closeModal()` resets all state. **Step navigation:** `selectContext()` advances to codebase, `selectCodebase()` advances to lens or auto-confirms. `goBack()` returns to previous step and clears child selections. **Auto-skip:** single config dir auto-selects and triggers `confirmSelection()`. **Pre-selection:** `openModal({ contextId })` starts at codebase step, `openModal({ contextId, codebaseId })` starts at lens step. **Session creation:** `confirmSelection()` calls `workspace.openTab()` with correct `SessionMeta` stub, closes modal. `createSession()` directly creates tab without opening modal. **Edge cases:** empty codebase list for a context, no config dirs (should not happen but graceful handling). |
| `src/components/sidebar/NewSessionModal.vue` | `src/components/sidebar/NewSessionModal.spec.ts` | **Step rendering:** correct step content shown for each `currentStep` value. **Context options:** renders group badges (icon, initials, auto-derived), names, codebase counts, ungrouped entry. **Codebase options:** renders names, session counts, truncated paths, status dots. **Lens options:** renders slug labels, account info. **Keyboard nav:** ArrowUp/Down highlights options, Enter confirms, Backspace goes back. **Title:** updates per step. **Suppression:** modal not rendered when `isModalOpen` is false. |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| (none new) | `src/test/factories.ts` | Existing `makeGroup()`, `makeProject()`, `makeConfigDir()`, `makeSession()` provide all needed test data. Multi-lens scenarios use `makeProject({ config_dirs: [makeConfigDir({...}), makeConfigDir({...})] })`. |

### What NOT to Test

- `BaseModal` focus trap and Escape handling (already tested as base component)
- `usePixelarticons.getSvg()` (already tested)
- `useWorkspace.openTab()` internals (already tested; mock at composable boundary)
- `useProviderStore.executePrompt()` internals (already tested; mock at store boundary)
- CSS transitions and visual styling (manual verification)
- `scrollIntoView` calls (browser API, not unit-testable meaningfully)

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Session stub ID strategy | Client-generated UUID via `crypto.randomUUID()`, never reconciled with real CLI session ID | (a) IPC call to backend to allocate session ID, (b) Wait for CLI to start before creating tab | Avoids extra round-trip. Matches existing pattern where `lastSessionId` updates asynchronously from stream events. Tab keying on stub ID is fine because the stub is the local reference — the JSONL file uses the real UUID. |
| 2 | Pre-select current context on Ctrl+N | Yes, skip to codebase step when a context is active | Always start at context step | Common case is "new session in the group I'm looking at." Backspace-to-go-back handles the exception. Validated by UX persona analysis (Alex speed scenario). |
| 3 | Multi-lens instant launch | Open modal at lens step (no silent default) | Use `is_default` flag to pick automatically | Silently picking a lens when the user has multiple configs could launch with the wrong account. One extra picker step is worth the safety, especially for Morgan's multi-account persona. |
| 4 | Composable architecture | Module-level singleton state (like `useWorkspace`) | Instance-scoped state per component | The modal is global (one instance, multiple entry points). Singleton ensures all entry points share the same open/close state. Consistent with `useWorkspace`, `useTabMessages`, `useCommandPalette`. |
| 5 | Keyboard handler approach | Reuse `useKeyboardNav` pattern from `docs/patterns/vue-keyboard-nav.ts` | Custom keyboard handling in the modal component | Pattern already handles ArrowUp/Down, Enter, Home/End, wrap behavior. Extending with Backspace for goBack is minimal. Consistency with other list-based keyboard nav in the app. |
| 6 | No prompt input in modal | User types in ChatInput after tab opens | Add a prompt textarea to the modal | Keeps the modal fast and focused on target selection. Prompt composition happens in the full chat UI where the user has markdown preview, history, etc. Also means the modal is purely synchronous — no async prompt execution to manage. |
| 7 | Component location | `src/components/sidebar/NewSessionModal.vue` | `src/components/base/` or `src/components/workspace/` | The modal is triggered from sidebar context menus and relates to sidebar navigation. Placing it alongside `ContextSettingsModal.vue` follows the established pattern. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Session stub ID creates orphaned tab state if user closes tab before sending first prompt | Low | Medium | `closeTab()` already calls `tabMessages.clearSession()`. The stub has no JSONL file, so no data loss. The workspace map cleans up. No mitigation needed beyond existing cleanup. |
| `crypto.randomUUID()` not available in older WebView2 versions | High | Low | Tauri targets WebView2 which supports `crypto.randomUUID()` since Edge 92 (2021). Windows 11 guarantees it. If needed, fallback to `self.crypto.getRandomValues()` UUID v4 construction. |
| Large number of codebases in a context (50+) makes the picker list unwieldy | Medium | Low | Defer search/filter to Layer 3 polish spec. For now, the list scrolls. Most real-world contexts have 3-10 codebases. |
| Multiple rapid Ctrl+N presses could open multiple stubs | Low | Low | `isOverlayActive()` guard prevents opening modal when already open. `createSession()` is idempotent per call (each generates a unique UUID). |
| Tab keyed on stub UUID can't be found by real session UUID | Medium | Medium | This only matters for external lookups (e.g., "find the tab for session X"). The tab is always accessible via the workspace state. Session reconciliation (mapping stub to real UUID) is deferred — current flows don't require it because the provider store tracks `lastSessionId` independently. |

## Review

_Not yet reviewed. Run `/spec-review new-session-modal` to analyze this document against the codebase._
