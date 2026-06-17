# Terminal Pivot: Platform Inventory

> Snapshot of what exists today (2026-06-10), focused on what this pivot removes, reuses, and leaves untouched. Recovery tag for the removed stack: `headless-final` (commit 5d9dc58).

---

## Specs (Relevant to This Pivot)

| Spec | Status | Relevance |
|------|--------|-----------|
| `20260307-cli-headless-poc` | Complete | Proved the `-p` stream-json path now being removed; discovered the `CLAUDECODE` strip that the PTY spawn reuses |
| `20260307-core-agent-loop` | Complete | Built Provider trait, ClaudeCodeProvider, provider commands/IPC/store: the teardown target |
| `20260310-persistent-process` | Complete (16/16) | Bidirectional stream-json machinery (persistent.rs, stdin_writer.rs, etc.): teardown target |
| `20260320-session-controllers` | Mostly complete | SessionController pattern survives; its message-stream scope shrinks to pane lifecycle (ADR-014 amendment) |
| `20260415-image-paste` | Complete | Image attachment pipeline (ADR-015): teardown target, TUI handles paste natively |
| `20260318-keyboard-shortcuts` | Mostly complete | Command registry + context flags; gains `terminalFocus` flag in terminal-grid |
| `20260308-project-session-browser` | Complete | JSONL history browsing (ADR-010): survives unchanged |
| `20260308-session-lifecycle` / `20260308-session-management` / `20260308-project-management` | Complete | Sidebar/session operations: survive; resume/fork semantics need rethinking against panes (Open Question 1) |
| `20260307-terminal-ui-overhaul` | Complete | Removed the original xterm.js terminal feature; xterm returns in terminal-grid |
| `20260324-slash-command-autocomplete` | Complete (13/13) | Live-execution surface; fate covered by Open Question 2 |
| `20260317-todo-tracker` | Complete | Live-execution surface; fate covered by Open Question 2 |

Roughly 35 other specs (sidebar v2 layers, design system, workspace tabs, command palette, templates, loading screen, schema migration, etc.) are complete and unaffected.

---

## Source Modules

### Rust: `crates/claudius-core/src/` (no Tauri dependency)

| Module | One-liner | Pivot fate |
|--------|-----------|-----------|
| `features/provider/` (~5.8K lines, 9 files) | Headless execution: process spawn, stream-json parse, persistent process, monitors | Removed (env/config-dir handling extracted) |
| `core/provider/` | Provider trait, ProviderEvent, PromptOptions, ExecutionHandle | Consumers vanish; fate in Open Question 2 |
| `features/model_router/`, `core/model_router/` | Static model routing for headless prompts | Same question |
| `features/paste_cache/`, `core/paste_cache/` | Image paste cache + image ops (ADR-015) | Removed |
| `features/browser/` | Scanner, jsonl_parser, registry, session_cache over `~/.claude/` | Survives unchanged |
| `core/browser/` | Browser traits/types/path mapping | Survives |
| `features/settings/` (sqlite), `features/startup/`, `features/skill/`, `features/template/` | App settings, startup activities, skills, templates | Survive |
| `core/` (agent_loop, config, events, hooks, mcp, memory, persona, plugin, session, workflow, observability) | Foundation trait scaffolding from the architecture spec | Untouched by this pivot |
| No `pty` module exists | | New in pty-terminal-core |

### Rust: `src-tauri/src/`

| Surface | One-liner | Pivot fate |
|---------|-----------|-----------|
| `commands/provider.rs` | 9 execution commands (execute_prompt ... shutdown_session) | Removed |
| `commands/paste_cache.rs` | Paste cache commands | Removed |
| `events/mod.rs` | `claudius:<domain>:<action>` constants; 3 provider events | Provider events removed |
| `commands/browser.rs`, `settings.rs`, `skill.rs`, `startup.rs`, `template.rs`, `greet.rs`, `db_test.rs` | Surviving command surface | Untouched |
| `tracing_init.rs` | Daily rolling logs to `~/.claudius/logs/` | Untouched |

### Frontend: `src/`

| Surface | One-liner | Pivot fate |
|---------|-----------|-----------|
| `ipc/provider.ts`, `ipc/pasteCache.ts` | Typed wrappers for execution + paste cache | Removed |
| `stores/useProviderStore.ts` | Thin execution wrapper (executePrompt, resume, cancel, fork) | Execution methods removed |
| `composables/SessionController.ts` (~900 lines) + `useSessionControllers.ts` | Per-session identity, preview loading, live stream handling | Live stream handling removed; re-scoped to pane lifecycle |
| `components/ChatInput.vue`, `StreamingPill.vue`, `SlashCommandDropdown.vue`, todo components | Live execution UI | Dormant or deleted (Open Question 2) |
| `components/ChatThread.vue` + message/tool components | Renders session messages | Survives for read-only JSONL preview |
| Image components (`ImageAttachmentChip`, `ImageLightbox`, `ImageThumbnailContextMenu`, `MessageImageGallery`) + `useImagePaste` | ADR-015 pipeline | Removed |
| `components/sidebar/`, `workspace/`, `CommandPalette.vue`, `useCommandRegistry`/`useContextFlag` | Browser UI, tabs, palette, ref-counted context flags | Survive; registry gains `terminalFocus` |
| `stores/useBrowserStore.ts`, `ipc/browser.ts` | Project/session browsing | Survive unchanged |
| No xterm/terminal components exist | Removed in session 7 overhaul | Rebuilt in terminal-grid |

### Dependencies on hand vs needed

- Present: Tauri v2 + plugins (clipboard, dialog, fs, opener, window-state), Pinia, markdown-it, shiki, specta pinned (rc.22 / rc.21 / 0.0.9), rusqlite, tokio, tracing
- Not present (needed): `portable-pty` (vendored/forked), `windows` crate (Job Objects), `@xterm/xterm`, `@xterm/addon-fit`, `@xterm/addon-webgl`, `splitpanes`

---

## Infrastructure

- Build: Cargo workspace (`crates/claudius-core` + `src-tauri`), Vite + Bun frontend
- Launch: `cargo tauri dev` (not `bun run tauri dev`)
- Tests: Vitest (frontend, 700+), `cargo test -p claudius-core` (Rust; `-p claudius` crashes with STATUS_ENTRYPOINT_NOT_FOUND)
- Lint: Biome v2 (frontend), rustfmt + clippy (backend); `#[deny(unsafe_code)]` at crate root
- Logging: tracing to `~/.claudius/logs/` (daily rolling); frontend `createLogger` bridges via `claudius:log:entry`
- Type generation: specta Rust to TS (`src/types/generated/`)
- User data: `~/.claudius/` (projects.json registry, accounts, settings SQLite); gains terminal layout persistence
- No CI pipeline; local testing only
- Git recovery point: tag `headless-final` at 5d9dc58

---

## Docs & Research

| Document | Location | Relevance |
|----------|----------|-----------|
| Embedded Terminal Architecture | `docs/adr/016-embedded-terminal-architecture.md` | Authoritative: all locked decisions for this roadmap |
| LLM Execution Architecture | `docs/adr/008-llm-execution-architecture.md` | Superseded by 016; wrapping philosophy survives |
| Persistent Process Architecture | `docs/adr/012-persistent-process-architecture.md` | Superseded by 016 |
| Session Controller Architecture | `docs/adr/014-session-controller-architecture.md` | Amended: controllers become pane-scoped |
| Image Attachment Pipeline | `docs/adr/015-image-attachment-pipeline.md` | Retired by 016 |
| Claude Data Integration | `docs/adr/010-claude-code-data-integration.md` | Unchanged; browser contract |
| Claudius User Data Directory | `docs/adr/011-claudius-user-data-directory.md` | Unchanged; hosts layout persistence |
| Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | Gains `terminalFocus` context flag |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL contract for the surviving browser |
| Persistent Process Research | `docs/research/20260310-persistent-process-architecture/` | Background on the stack being removed |
| Coding Standards | `docs/standards.md` | Module boundaries, error enums, IPC, logging |
| Patterns | `docs/patterns/` | Trait, error, store, IPC wrapper templates |
| Prior roadmaps | `docs/roadmaps/` (claudius-foundation, claudius-full-system, project-session-ux, sidebar-v2) | Format precedent; no scope overlap with this pivot |
