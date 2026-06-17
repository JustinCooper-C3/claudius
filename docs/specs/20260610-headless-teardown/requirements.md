# Feature: Headless Teardown

## Overview

Anthropic's June 15, 2026 billing change moves `claude -p` (headless mode) and Agent SDK usage onto a capped monthly credit billed at API list rates, making Claudius's entire headless stream-json execution path economically nonviable. ADR-016 pivots Claudius to embedding the interactive Claude Code TUI in PTY-backed terminals and mandates that the headless provider stack be removed entirely, not demoted to an option. This spec is that removal: a deletion-heavy teardown (~8 SP) of the headless provider backend (`features/provider/`, `core/provider/`, `model_router`), the provider Tauri command surface, the frontend live chat execution path, and the image attachment pipeline (retired ADR-015), with exactly one extraction: the Claude launch environment handling (CLAUDECODE strip, ANTHROPIC_API_KEY strip, CLAUDE_CONFIG_DIR isolation, working directory) moves into a standalone reusable module that the PTY spawn path (`20260610-pty-terminal-core`) consumes next. The session/project browser (ADR-010), historical transcript rendering, settings, shortcuts, and command palette survive untouched. No feature flags, no backwards compatibility; the recovery tag `headless-final` (commit bc77c82) preserves the removed code.

## Glossary

| Term | Definition |
|------|------------|
| Headless mode | Claude CLI invoked with `-p` or `--input-format stream-json`, producing machine-readable stream-json output instead of the interactive TUI |
| Headless provider stack | All Claudius code whose purpose is spawning, feeding, and parsing headless Claude CLI processes: stream parser, CLI event types, persistent process machinery, provider trait plumbing |
| Launch environment handling | The env/cwd preparation applied before spawning `claude`: `env_remove("CLAUDECODE")`, `env_remove("ANTHROPIC_API_KEY")`, conditional `CLAUDE_CONFIG_DIR`, working directory |
| Live execution surface | Frontend code that only has meaning while a headless execution is running: ChatInput send path, streaming indicators, slash-command autocomplete, provider event routing |
| Historical transcript rendering | Read-only rendering of `~/.claude/` JSONL session history in the browser preview (ChatThread and message components); survives this teardown |
| Paste cache | The `~/.claudius/` image cache backing the ADR-015 attachment pipeline (save/promote/gc of pasted images); removed |
| `ImageRef` | The image path reference type currently defined in `core/paste_cache` (Rust) and `src/ipc/provider.ts` (TS); consumed by the surviving browser JSONL parser and preview rendering, so it must be relocated, not deleted |
| Recovery tag | Git tag `headless-final` at commit bc77c82, preserving the full headless stack (two chore commits after 5d9dc58 with zero code delta under `crates/`, `src/`, or `src-tauri/`) |

## User Stories

### US-001: Extract Claude launch environment handling
**As a** developer building the upcoming PTY spawn path,
**I want** the Claude launch environment handling extracted from `features/provider/process.rs` into a standalone module before the provider stack is deleted,
**So that** the PTY terminal core can reuse proven env isolation logic instead of re-deriving it.

**Acceptance Criteria:**
- [ ] R-001.1: A new module exists under `crates/claudius-core/src/features/` (destination per design phase: `features/claude_launch/` or a `features/pty/launch.rs` skeleton) containing the launch environment logic currently at `features/provider/process.rs` lines ~109-139 and ~252-267: remove `CLAUDECODE`, remove `ANTHROPIC_API_KEY`, set `CLAUDE_CONFIG_DIR` only when a config dir is provided, apply the working directory.
- [ ] R-001.2: The module API is not coupled to `std::process::Command`; it is generic over a command-builder abstraction (small trait or helper pair) so that portable-pty's `CommandBuilder` can consume the same logic in `20260610-pty-terminal-core`.
- [ ] R-001.3: The module has co-located unit tests covering: `CLAUDECODE` is removed, `ANTHROPIC_API_KEY` is removed, `CLAUDE_CONFIG_DIR` is set when provided and absent when not, working directory is applied when provided.
- [ ] R-001.4: The module is exported through its feature barrel (`mod.rs`), and the extraction is committed before `features/provider/process.rs` is deleted (ordering requirement; the provider stack must never be the only home of this logic).
- [ ] R-001.5: The module logs the prepared launch context at `tracing::debug` level (cwd, config dir presence, which vars were stripped); no secret values are logged.

### US-002: Remove the Rust headless provider stack
**As a** Claudius maintainer,
**I want** the entire headless provider backend deleted from `crates/claudius-core`,
**So that** the codebase no longer carries ~5.8K lines of stream-json wire-format coupling that targets a dead billing surface.

**Acceptance Criteria:**
- [ ] R-002.1: All files in `features/provider/` are deleted: `stream.rs`, `cli_types.rs`, `persistent.rs`, `session_process.rs`, `stdin_writer.rs`, `process_monitor.rs`, `claude_code.rs`, `process.rs` (after R-001.4), and `mod.rs`; the `provider` entry is removed from the `features/mod.rs` barrel.
- [ ] R-002.2: `core/provider/` (traits, types, error) is deleted; the `ProviderError` conversion is removed from `commands/error.rs` and the `Provider` variant is removed from `ClaudiusError` in `core/error.rs`.
- [ ] R-002.3: `features/model_router/` and `core/model_router/` are deleted; the `ModelError` variant is removed from `ClaudiusError`. The foundation scaffolding traits that reference `core::model_router::ModelConfig` (`core/agent_loop/traits.rs`, `core/hooks.rs`, `core/persona/traits.rs`, `core/workflow/traits.rs`) are updated so the crate compiles (strip or inline the type per design phase; see Open Questions).
- [ ] R-002.4: Provider-specific configuration schema entries in `core/config/` (provider timeout, model routing tables) whose only consumer was the headless stack are removed; the config loader itself survives.
- [ ] R-002.5: Searching `crates/claudius-core/src` and `src-tauri/src` for `features::provider`, `core::provider`, and `model_router` returns zero matches.
- [ ] R-002.6: All unit and integration tests covering the deleted modules are deleted with them; `cargo test -p claudius-core` passes.

### US-003: Remove the provider and paste cache Tauri command surface
**As a** Claudius maintainer,
**I want** the provider and paste cache commands, events, and managed state removed from `src-tauri`,
**So that** the app shell exposes no IPC surface for headless execution and boots without dead wiring.

**Acceptance Criteria:**
- [ ] R-003.1: `src-tauri/src/commands/provider.rs` is deleted (all nine commands: `execute_prompt`, `resume_session`, `continue_session`, `cancel_execution`, `fork_session`, `get_running_sessions`, `get_model_config`, `respond_to_permission`, `shutdown_session`) and their registrations are removed from the `invoke_handler` list in `lib.rs`.
- [ ] R-003.2: Provider managed state is removed from `lib.rs`: the `Arc<dyn Provider>` and `ClaudeCodeProvider` construction, `ExecutionRegistry`, `SessionExecutionMap`, and the `shutdown_all` on-exit hook.
- [ ] R-003.3: `src-tauri/src/commands/paste_cache.rs` is deleted (`save_paste_image`, `delete_paste_image`, `delete_session_paste_cache`, `promote_pending_paste_cache`, `gc_pending_paste_cache`), along with the `PasteCacheManager` managed state and the paste cache GC sweep background task in `lib.rs`.
- [ ] R-003.4: The `PROVIDER_EVENT`, `PROVIDER_COMPLETED`, and `PROVIDER_ERROR` constants are removed from `src-tauri/src/events/mod.rs`; no provider events are emitted anywhere.
- [ ] R-003.5: specta type generation is rerun; `src/types/generated/` contains no provider or paste cache command bindings or types.
- [ ] R-003.6: The app builds and launches via `cargo tauri dev` with no startup errors or warnings about missing managed state.

### US-004: Remove the frontend live execution path
**As a** Claudius user,
**I want** the dormant live chat execution surfaces deleted from the frontend,
**So that** the UI carries no dead send paths, streaming indicators, or execution state with no backend.

**Acceptance Criteria:**
- [ ] R-004.1: `src/ipc/provider.ts` is deleted (its spec with it) and removed from the `src/ipc/index.ts` barrel; surviving type imports (`ImageRef` in `types/chat.ts`, `types/browser.ts`, `types/session.ts`) are repointed per US-005.
- [ ] R-004.2: `src/stores/useProviderStore.ts` and its spec are deleted entirely; `activeConfigDir` has no surviving consumers outside the store and test factories, so nothing is preserved. `src/test/factories.ts` drops the provider store factory.
- [ ] R-004.3: Surviving consumers of execution state compile and behave as "nothing is running": `App.vue` drops `loadRunningSessions` calls and the `running-sessions` prop, `useGroupStatus` drops running-status derivation, `usePaletteSearch` drops the `isRunning` badge, `useContentPanel` drops the running-session check, and `SidebarContentPanel.vue` drops the cancel-execution action.
- [ ] R-004.4: `SessionController` survives with reduced scope per amended ADR-014: provider event routing, `isExecuting` transitions, streaming message assembly, and permission response handling are removed; the JSONL preview transform and tab/preview lifecycle are retained, and `SessionController.transform.spec.ts` still passes. `useSessionControllers` no longer imports from `ipc/provider`.
- [ ] R-004.5: `ChatInput.vue`, `StreamingPill.vue`, `SlashCommandDropdown.vue`, and `useSlashAutocomplete.ts` are deleted with their specs; `SessionView.vue` is updated to render the read-only historical preview with no send affordance.
- [ ] R-004.6: `NewSessionModal.vue` survives as a shell (project/config carousel picker) with its prompt-send and image attachment wiring removed; `useNewSession.ts` is updated to match (no `executePrompt` hand-off, no `PasteCacheEntry` plumbing).
- [ ] R-004.7: The todo tracker survives: its canonical feed is Claude Code task files read via the surviving `read_tasks` browser command, not the live stream. `useTodoTracker`, `TodoBadge`, `TodoChip`, and `TodoPopover` remain; restoring todos for a historical session still works. Any reconciliation logic that only made sense mid-execution is removed or repointed at the preview transcript (design phase decides).
- [ ] R-004.8: No command palette commands, keyboard shortcuts, or context flags reference removed execution surfaces; stale doc comments naming `isExecuting` or provider events in surviving files (`useContextFlag.ts`, `utils/logger.ts`) are cleaned up.

### US-005: Remove the image attachment pipeline, preserve historical image rendering
**As a** Claudius user browsing session history,
**I want** the ADR-015 attachment pipeline removed without breaking image thumbnails in historical transcripts,
**So that** pasted-image history remains visible in the read-only preview while all live attachment plumbing disappears.

**Acceptance Criteria:**
- [ ] R-005.1: Rust: `core/paste_cache/` and `features/paste_cache/` are deleted. The `ImageRef` type is relocated into `core/browser/` first, because the surviving `features/browser/jsonl_parser.rs` and `core/browser/types.rs` consume it for historical image extraction; the browser feature compiles and its existing tests pass unchanged in behavior.
- [ ] R-005.2: Frontend: `src/ipc/pasteCache.ts`, `useImagePaste.ts`, `ImageAttachmentChip.vue`, and `ImageThumbnailContextMenu.vue` are deleted with their specs (the context menu's only consumers are ChatInput and the NewSessionModal attachment wiring, both removed in US-004).
- [ ] R-005.3: The TS `ImageRef` type is relocated out of `ipc/provider.ts` into a surviving home (`types/browser.ts` is the natural mirror of the Rust relocation); `types/chat.ts` and all preview rendering imports are repointed.
- [ ] R-005.4: `MessageImageGallery.vue` and `ImageLightbox.vue` are retained as historical-transcript renderers (consumed by `ChatMessageUser.vue`): opening a historical session whose JSONL contains `[Image: <path>]` markers still shows thumbnails via `convertFileSrc` and opens the lightbox; a missing file still renders the file-not-found placeholder. Their imports from deleted modules (`Attachment` from `useImagePaste`, `ImageRef` from `ipc/provider`) are replaced with local or relocated types.
- [ ] R-005.5: No code creates or references the `~/.claudius/` paste cache directory; the GC sweep is gone (R-003.3) and no orphaned cache-path constants remain.
- [ ] R-005.6: Searching `src/` for `pasteCache`, `useImagePaste`, and `PasteCacheEntry` returns zero matches.

### US-006: Post-teardown verification
**As a** Claudius maintainer,
**I want** every surviving surface verified and all builds green after the teardown,
**So that** the pivot starts from a clean, fully working baseline.

**Acceptance Criteria:**
- [ ] R-006.1: `features/browser/` (scanner, jsonl_parser, registry, session_cache), `core/browser/`, and `commands/browser.rs` are unchanged except the `ImageRef` relocation (R-005.1); opening a project and previewing a historical session's JSONL transcript works end to end.
- [ ] R-006.2: Sidebar, command palette, keyboard shortcut system, settings, templates, skills, and startup surfaces are untouched and functional.
- [ ] R-006.3: `cargo test -p claudius-core` passes; `cargo clippy` reports no new warnings; `rustfmt` is clean; `#[deny(unsafe_code)]` still holds at the crate root.
- [ ] R-006.4: `bun vitest` passes with all remaining suites green; Biome check is clean.
- [ ] R-006.5: The app launches via `cargo tauri dev`, loads the project browser, and renders a historical session preview without console errors.
- [ ] R-006.6: No dead `mod` declarations, no orphaned barrel exports (Rust `mod.rs` or TS `index.ts`), and no dependencies left in `Cargo.toml` or `package.json` whose only consumer was removed code (e.g., image-processing crates used solely by `paste_cache/image_ops.rs`).
- [ ] R-006.7: The recovery tag `headless-final` at commit bc77c82 is verified to exist before any deletion commit lands (`git rev-list -n 1 headless-final` resolves to bc77c82, a commit that predates the teardown and contains the full headless stack).

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| Launch environment module (Rust) | Unit | Env stripping (`CLAUDECODE`, `ANTHROPIC_API_KEY`), conditional `CLAUDE_CONFIG_DIR`, working directory application, builder-abstraction conformance |
| `core/browser` `ImageRef` relocation (Rust) | Unit | Existing `jsonl_parser` image extraction tests pass against the relocated type with no behavior change |
| SessionController preview transform | Unit | `SessionController.transform.spec.ts` retained and green after live-stream scope removal |
| Surviving frontend consumers | Unit | Updated specs for `SessionView`, `NewSessionModal`, `useGroupStatus`, `usePaletteSearch`, `useContentPanel`, `SidebarContentPanel` covering the no-execution-state behavior |
| Historical image rendering | Unit | `MessageImageGallery` and `ImageLightbox` specs updated for relocated types; thumbnail render and missing-file placeholder still covered |
| Todo tracker file restore | Unit | `useTodoTracker` restoreFromFiles path covered against the surviving `read_tasks` IPC |
| Removal verification | Integration | Grep gates (R-002.5, R-005.6), `cargo test -p claudius-core`, clippy, `bun vitest`, Biome, app launch via `cargo tauri dev` |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source; Rust tests live in `#[cfg(test)]` modules co-located with their source
- Shared test factories go in `src/test/factories.ts` (provider store factory is removed, not abandoned)
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules
- Tests covering deleted code are deleted with it; no skipped or commented-out suites remain

## Out of Scope

- The PTY subsystem itself (`pty_spawn`/`pty_write`/etc., portable-pty, Job Objects): `20260610-pty-terminal-core`
- xterm.js panes, split grid, flow control, renderer budgets, layout persistence: `20260610-terminal-grid`
- Repurposing NewSessionModal into a pane-spawn picker (terminal-grid concern; this spec only strips its execution wiring)
- Live JSONL tailing and any hybrid chat view re-light (deferred milestone per ADR-016)
- Feature flags, settings toggles, or any backwards-compatible retention of headless execution (explicitly rejected in ADR-016)
- ADR status edits (ADR-008/012 superseded, ADR-015 retired, ADR-014 amended: already done)
- Changes to `~/.claude/` reading behavior or the browser data contract (ADR-010 unchanged)

## Dependencies

- ADR-016 (accepted): authorizes the removal and defines what survives
- Recovery tag `headless-final` at commit bc77c82 must exist before deletion commits land (R-006.7)
- `20260610-pty-terminal-core` depends on this spec's US-001 launch module; the extraction must land before the PTY spawn path consumes it (roadmap Open Question 4 governs whether the two specs may otherwise run in parallel)
- specta toolchain (rc.22 / rc.21 / 0.0.9 pinning) for regenerating bindings after command removal
- No new external dependencies are introduced by this spec

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Embedded Terminal Architecture | `docs/adr/016-embedded-terminal-architecture.md` | Authoritative pivot decision; removal-vs-survival table, recovery tag |
| Terminal Pivot Roadmap | `docs/roadmaps/terminal-pivot/roadmap.md` | Feature scope, ~8 SP estimate, dependency on pty-terminal-core |
| Terminal Pivot Domain Analysis | `docs/roadmaps/terminal-pivot/domain-analysis.md` | File-level teardown inventory, extraction points (process.rs ~109-139, ~252-267), survival verification list |
| Terminal Pivot Platform Inventory | `docs/roadmaps/terminal-pivot/platform-inventory.md` | Current-state snapshot of modules, specs, and dependencies affected |
| LLM Execution Architecture | `docs/adr/008-llm-execution-architecture.md` | Superseded; describes the stack being removed |
| Persistent Process Architecture | `docs/adr/012-persistent-process-architecture.md` | Superseded; bidirectional stream-json machinery being removed |
| Session Controller Architecture | `docs/adr/014-session-controller-architecture.md` | Amended; defines the controller's surviving (pane-scoped) responsibilities |
| Image Attachment Pipeline | `docs/adr/015-image-attachment-pipeline.md` | Retired; defines the pipeline removed in US-005 |
| Claude Code Data Integration | `docs/adr/010-claude-code-data-integration.md` | Unchanged contract for the surviving browser; teardown must not touch it |
| Claudius User Data Directory | `docs/adr/011-claudius-user-data-directory.md` | `~/.claudius/` survives; paste cache subtree usage ends |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL contract behind the surviving historical preview |
| Coding Standards | `docs/standards.md` | Module boundaries, barrel exports, error enums, logging requirements applied to the extraction module |
| Reference Patterns | `docs/patterns/` | Error enum and trait templates for the launch module |
| Image Paste Feature Spec | `docs/specs/20260415-image-paste/` | Origin spec of the pipeline removed in US-005 |
| Persistent Process Spec | `docs/specs/20260310-persistent-process/` | Origin spec of the machinery removed in US-002 |

## Open Questions

- [ ] Confirm retention of `MessageImageGallery.vue` and `ImageLightbox.vue`: the domain-analysis inventory lists them for deletion under ADR-015, but they are consumed by `ChatMessageUser.vue` to render images extracted from historical JSONL by the surviving browser parser, which places them under the "historical-transcript rendering components stay" rule. This spec keeps them (US-005); founder confirmation requested since it diverges from the inventory row.
- [ ] `ModelConfig` references in foundation scaffolding traits (`agent_loop`, `hooks`, `persona`, `workflow`): these are unimplemented scaffolding, not headless consumers, so deleting `core/model_router` cascades further than the roadmap's "only consumer was headless" rationale. Recommendation: strip the references (scaffolding can reintroduce a model type when a real consumer exists); design phase confirms strip vs inline.
- [ ] Launch module destination: transitional `features/claude_launch/` vs creating the `features/pty/launch.rs` skeleton during teardown. Recommendation: `features/claude_launch/` to keep this spec free of `pty` module ownership questions if `pty-terminal-core` runs in parallel (roadmap Open Question 4); design phase picks.

## Review

_Not yet reviewed. Run `/spec-review headless-teardown` to analyze this document against the codebase._

---

**Note for CLAUDE.md Documentation Reference table:** the following sources discovered during research are not yet cataloged there and are recommended additions: `docs/adr/016-embedded-terminal-architecture.md` (Architecture), `docs/roadmaps/terminal-pivot/` (roadmap.md, domain-analysis.md, platform-inventory.md, Architecture).
