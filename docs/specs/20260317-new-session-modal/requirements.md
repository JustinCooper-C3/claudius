# Feature: New Session Modal

## Overview

Claudius currently has no guided flow for creating a new session — Ctrl+N just clears state and drops the user into a blank chat with no codebase or config context. The New Session modal introduces a keyboard-first, cascading picker flow (Context > Codebase > Lens) so users can quickly target where a new session should live, then immediately open a workspace tab and launch a persistent Claude CLI process. Three entry points converge on the same outcome: Ctrl+N opens the full modal, the command palette's "New Session" action routes through the modal, and "New session here" on codebase context menus bypasses the modal entirely for instant session creation.

## Glossary

| Term | Definition |
|------|------------|
| Context | A user-defined group in the sidebar rail (e.g., "Claudius", "Side Projects"). Corresponds to a `GroupRecord`. |
| Codebase | A project/repo within a context. Corresponds to a `ProjectRecord`. |
| Lens | A config directory (`ConfigDirRecord`) within a codebase. Determines account, MCP servers, and permissions for the session. Only surfaced when a codebase has multiple lenses. |
| Cascading picker | A multi-step selection flow where each step narrows the next. Context selection filters available codebases; codebase selection filters available lenses. |
| Instant launch | The "New session here" flow that skips the modal — creates a tab and starts the CLI process using the codebase's default (or only) lens. |

## User Stories

### US-001: Open the New Session modal via Ctrl+N
**As a** keyboard-driven user,
**I want** Ctrl+N to open a modal with a cascading picker for Context > Codebase > Lens,
**So that** I can quickly target a new session to the right codebase and config without touching the mouse.

**Acceptance Criteria:**
- [ ] R-001.1: Pressing Ctrl+N opens the New Session modal. If a modal or overlay (command palette, context menu) is already open, Ctrl+N is suppressed.
- [ ] R-001.2: The modal displays three cascading picker steps: Context, Codebase, and Lens. Each step is a navigable list of options.
- [ ] R-001.3: If the user is already viewing a context in the sidebar rail, that context is pre-selected and the modal opens on the Codebase step.
- [ ] R-001.4: If the Lens step has only one option for the selected codebase, it is auto-selected and the step is skipped entirely.
- [ ] R-001.5: The modal title updates to reflect the current step (e.g., "New Session — Select context", "New Session — Select codebase").
- [ ] R-001.6: Pressing Escape at any step closes the modal. Pressing Backspace on a step with no text input navigates back to the previous step.

### US-002: Navigate pickers with keyboard
**As a** power user,
**I want** to arrow through picker options and confirm with Enter,
**So that** I can create a session in under 2 seconds without reaching for the mouse.

**Acceptance Criteria:**
- [ ] R-002.1: Arrow Up/Down moves the highlight through the current step's options. The first option is highlighted by default when a step renders.
- [ ] R-002.2: Enter confirms the highlighted option and advances to the next step. On the final step, Enter confirms the selection and creates the session.
- [ ] R-002.3: Home/End jump to the first/last option in the current step's list.
- [ ] R-002.4: Each option row is navigable with a single keypress — no Tab required between options within a step.
- [ ] R-002.5: Options that have no sessions (empty codebases) are still selectable — the user may want to start the first session there.
- [ ] R-002.6: The picker list scrolls to keep the highlighted option visible when navigating past the viewport.

### US-003: Display context and codebase options with icons and metadata
**As a** user,
**I want** each picker option to show identifying icons and metadata,
**So that** I can quickly distinguish between contexts and codebases.

**Acceptance Criteria:**
- [ ] R-003.1: Context picker options display the group's badge visual (pixelarticon if set, custom initials if set, or auto-derived 2-letter initials) alongside the group name and codebase count.
- [ ] R-003.2: Codebase picker options display the codebase name, session count, and filesystem path (truncated) in muted text.
- [ ] R-003.3: Lens picker options display the lens label (config dir slug), and the account identity (email or name) when available from the `ConfigDirRecord`.
- [ ] R-003.4: The "ungrouped" context option is listed with a distinct label (e.g., "Ungrouped") and the `..` badge visual.
- [ ] R-003.5: Options with active sessions (running/error) show a status dot matching the sidebar's status indicator system.

### US-004: Confirm selection and launch session
**As a** user who has completed the picker flow,
**I want** my selection to immediately open a new workspace tab and start a Claude CLI session,
**So that** I can begin typing my first prompt without additional steps.

**Acceptance Criteria:**
- [ ] R-004.1: On final confirmation (Enter on the last picker step, or click "Start" button), the modal closes, a new workspace tab opens in the selected context, and a Claude CLI persistent process begins spawning.
- [ ] R-004.2: The workspace tab is created via `useWorkspace.openTab()` with a new `SessionMeta` stub containing the selected codebase ID and config dir path.
- [ ] R-004.3: The CLI process is launched via `useProviderStore` with `CLAUDE_CONFIG_DIR` set to the selected lens's config dir path and the working directory set to the codebase path.
- [ ] R-004.4: The account used for the session is inherited from the selected lens's config — no separate account picker is shown in the modal.
- [ ] R-004.5: No prompt is sent in the modal. The user types their first message in the chat input area of the newly opened tab.
- [ ] R-004.6: If the session launch fails (e.g., Claude CLI not found, config dir invalid), an error is surfaced in the workspace tab's content area, not a blocking dialog.

### US-005: Instant session via "New session here" context menu
**As a** user browsing codebases in the sidebar,
**I want** right-clicking a codebase header and selecting "New session here" to instantly create a tab and launch,
**So that** I can start a session without navigating through the modal when I already know the target.

**Acceptance Criteria:**
- [ ] R-005.1: The existing "New session here" context menu item on codebase headers in `SidebarContentPanel` triggers instant session creation instead of the current no-op.
- [ ] R-005.2: If the codebase has exactly one lens, the session launches immediately using that lens's config dir.
- [ ] R-005.3: If the codebase has multiple lenses, the New Session modal opens pre-populated at the Lens picker step with the context and codebase already selected.
- [ ] R-005.4: The instant launch creates a workspace tab in the currently active context, using the codebase's default lens (or the only available lens).
- [ ] R-005.5: The tab opens and gains focus. The sidebar content panel selection updates to reflect the new session.

### US-006: Command palette "New Session" integration
**As a** user who prefers the command palette,
**I want** the "New Session" action in the command palette to open the New Session modal,
**So that** I have a consistent flow regardless of entry point.

**Acceptance Criteria:**
- [ ] R-006.1: The command palette's "New Session" action (type `'new-session'` in `PaletteAction`) opens the New Session modal instead of calling `handleNewSession()` directly.
- [ ] R-006.2: The modal opens at the Context picker step (same as Ctrl+N), with pre-selection applied if a context is currently active in the sidebar rail.
- [ ] R-006.3: Closing the modal returns focus to the previously focused element (standard modal focus restoration per `BaseModal` pattern).

### US-007: useNewSession composable
**As a** developer maintaining Claudius,
**I want** new session creation logic encapsulated in a composable,
**So that** the modal, context menu, and palette entry points share one code path for session creation.

**Acceptance Criteria:**
- [ ] R-007.1: A `useNewSession` composable at `src/composables/useNewSession.ts` encapsulates the session creation flow: picker state management, validation, tab creation, and CLI launch orchestration.
- [ ] R-007.2: The composable exposes: `openModal(options?)` to open the modal with optional pre-selections (contextId, codebaseId), `createSession(contextId, codebaseId, configDirPath)` for the instant-launch path, `isModalOpen` (reactive boolean), `currentStep` (reactive: 'context' | 'codebase' | 'lens'), and the selected values for each step.
- [ ] R-007.3: The composable calls `useWorkspace.openTab()` and `useProviderStore` methods — it does not invoke IPC directly.
- [ ] R-007.4: The composable is covered by unit tests at `src/composables/useNewSession.spec.ts` verifying: modal open/close lifecycle, step navigation (forward/back), auto-skip of single-lens step, pre-selection from context menu, and session creation calls.

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| `useNewSession` composable | Unit | Modal lifecycle (open/close), step navigation (forward, back, auto-skip), pre-selection, session creation via `createSession()`, validation (empty codebases, missing lenses) |
| `NewSessionModal` component | Unit | Renders correct step, keyboard navigation (arrow, enter, escape, backspace), context/codebase/lens option rendering, pre-selection state |
| Ctrl+N integration | Unit | Handler opens modal, suppressed when overlay active, pre-selects current context |
| "New session here" integration | Unit | Single-lens instant launch, multi-lens opens modal at lens step |
| Command palette integration | Unit | `'new-session'` action opens modal instead of direct `handleNewSession()` |
| Picker keyboard nav | Unit | Arrow up/down cycles options, Enter confirms, Home/End boundaries, scroll-into-view |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- Prompt input in the modal — the user types their first message in the chat area after the tab opens
- Account or model selection — inherited from the selected lens's config dir
- Session templates or presets — future feature
- Multi-session batch creation — one session at a time
- Search/filter within picker steps — deferred to Layer 3 polish (if needed)
- Persisting last-used selections across app restarts — in-memory only for now
- Creating new contexts or codebases from within the modal — uses existing data only

## Dependencies

- **Workspace Tabs** (`docs/specs/20260314-workspace-tabs/`) — `useWorkspace.openTab()` for tab creation. Must be implemented or stubbed.
- **`useBrowserStore`** — provides `groups`, `projects`, `sessions`, and `sortedProjects` for populating picker options. Stable.
- **`useProviderStore`** — `executePrompt()` / session launch methods for starting the CLI process. Stable.
- **`useContentPanel`** — `CodebaseSection` type and session status resolution for displaying metadata in picker options.
- **`BaseModal`** component — modal shell with focus trap, Escape handling, transitions. Stable.
- **`useKeyboardNav`** pattern — reference for arrow-key navigation within picker lists (`docs/patterns/vue-keyboard-nav.ts`).
- **`GroupRecord`** / `ProjectRecord` / `ConfigDirRecord` types — existing types in `src/types/browser.ts` for picker option data.
- **Sidebar V2 Layer 1** (`docs/specs/20260314-sidebar-v2-layer1-content-panel/`) — "New session here" context menu item exists as placeholder. This spec wires it.
- **Context Badge Customization** (`docs/specs/20260314-context-badge-customization/`) — badge visuals (pixelarticon, custom initials) used in the Context picker.
- **Persistent Process Architecture** (`docs/adr/012-persistent-process-architecture.md`) — session process lifecycle; new sessions use persistent mode.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Vue composable conventions, component naming, BEM CSS, script setup mandate |
| Accessibility Standards | `docs/standards/accessibility.md` | Modal ARIA requirements, keyboard nav rules, focus management, `role="dialog"` |
| Modal Pattern | `docs/patterns/vue-modal.vue` | BaseModal usage, focus trap, Escape handling, focus restoration |
| Keyboard Nav Pattern | `docs/patterns/vue-keyboard-nav.ts` | Arrow key navigation composable reference for picker lists |
| Overlay Pattern | `docs/patterns/vue-overlay.vue` | Command palette pattern — reference for search + keyboard nav in overlays |
| Project & Session UX | `docs/ux/project-session-ux.md` | Persona scenarios (Alex speed, Morgan multi-config, Dev keyboard-first), user journeys |
| Sidebar V2 Roadmap | `docs/roadmaps/sidebar-v2/roadmap.md` | Layer 2 definition, config awareness, dependency chain |
| Sidebar V2 Layer 1 Spec | `docs/specs/20260314-sidebar-v2-layer1-content-panel/` | Content panel, codebase headers, "New session here" placeholder |
| Workspace Tabs Spec | `docs/specs/20260314-workspace-tabs/` | Tab creation API (`useWorkspace.openTab()`), per-context tab state, tab lifecycle |
| Session Lifecycle Spec | `docs/specs/20260308-session-lifecycle/` | Config dir management, session launch, `CLAUDE_CONFIG_DIR`, provider execution |
| Context Badge Spec | `docs/specs/20260314-context-badge-customization/` | Badge visuals (pixelarticon, custom initials) used in Context picker options |
| Persistent Process ADR | `docs/adr/012-persistent-process-architecture.md` | Bidirectional stream-json, persistent process per session, launch lifecycle |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | Config dir layout, session UUID, project slug derivation |
| Claude Data Integration ADR | `docs/adr/010-claude-code-data-integration.md` | Read-only contract — Claudius reads Claude data, never writes |
| Claudius User Data ADR | `docs/adr/011-claudius-user-data-directory.md` | `.claudius/` directory, project registry, config dir references |

## Open Questions

- [ ] OQ-1: **Session stub creation.** When the modal confirms and creates a tab, a `SessionMeta` stub is needed before the CLI process generates a real JSONL file. Should the stub use a client-generated UUID (replaced when the CLI reports its session ID), or should we call a backend command to allocate the session ID first? Recommendation: client-generated UUID stub, replaced on first `system` event from the CLI stream. This avoids an extra IPC round-trip and matches the existing `useProviderStore` pattern where `lastSessionId` updates on stream events.
- [ ] OQ-2: **Pre-selection vs. fresh start.** When Ctrl+N is pressed with a context already selected in the rail, the modal pre-selects that context and opens on the Codebase step. If the user wants a different context, they press Backspace to go back. Is this the right UX, or should Ctrl+N always start fresh at the Context step? Recommendation: pre-select — the common case is "new session in the context I'm already looking at." Backspace-to-go-back covers the exception.
- [ ] OQ-3: **Multi-lens instant launch default.** When "New session here" fires on a codebase with multiple lenses, should it open the modal at the Lens step, or use the "default" lens (the one marked `is_default: true`)? Recommendation: open the modal at the Lens step — defaulting silently when the user has multiple configs could launch with the wrong account. The extra click is worth the safety.

## Review

_Not yet reviewed. Run `/spec-review new-session-modal` to analyze this document against the codebase._
