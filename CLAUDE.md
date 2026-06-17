# Claudius

## What Is This?
Claudius is a project to rebuild or augment Claude Code — making a better AI-powered coding assistant. See `docs/vision.md` for the brainstorm and roadmap.

## Standards & Conventions

These are inherited from the broader engineering culture of a sibling project. Follow them in Claudius.

### Spec-Driven Development
- Every feature needs a spec BEFORE code
- Spec lifecycle: requirements → design → tasks
- One in-progress task at a time across all specs
- Status markers: `[ ]` pending, `[~]` in-progress, `[x]` complete, `[-]` skipped

### Commit Messages
- Format: `<type>(<scope>): <description>`
- Types: `feat`, `fix`, `refactor`, `docs`, `chore`, `test`, `style`
- Imperative mood, lowercase, no period, max 72 chars

### Code Organization
- Core vs Features boundary — core cannot import from features
- Barrel exports for public APIs
- Co-locate tests with their features
- ES modules throughout

### Naming
- `@claudius/*` namespace for internal packages
- `use{Name}` prefix for composables
- Trait-based DI (no container, no `tokens.ts` or `container.ts`)

### Error Handling
- Typed errors with `code` and `statusCode`
- 5xx responses redact internal details
- Thin handlers: input extraction → service call → response shaping

### Testing
- Vitest as test runner
- DI-based test isolation
- Tests co-located with source


---

## Spec-Driven Workflow (MANDATORY)

This project uses a **spec-driven development workflow**. Every implementation task MUST be backed by a spec before any code is written.

### Spec Documents

Each feature has a directory under `docs/specs/` containing three files. The layout depends on your project:

- **Flat layout:** `docs/specs/<YYYYMMDD-feature>/`
- **Monorepo layout:** `docs/specs/apps/<package>/<YYYYMMDD-feature>/` or `docs/specs/global/<YYYYMMDD-feature>/`

Feature directories are date-prefixed (e.g., `20260216-user-auth`) and may include a ticket number (e.g., `20260216-1234-user-auth`).

| File | Purpose |
|------|---------|
| `requirements.md` | User stories, acceptance criteria, scope |
| `design.md` | Technical approach, file inventory, decisions |
| `tasks.md` | Task breakdown with status tracking |

### Spec Creation Phases

Specs are created in three phases with a **mandatory user review** between each:

1. `/spec-new <feature>` -- generates `requirements.md` -> **user reviews/adjusts**
2. `/spec-design <feature>` -- generates `design.md` from approved requirements -> **user reviews/adjusts**
3. `/spec-tasks <feature>` -- generates `tasks.md` from approved requirements + design -> **user reviews/adjusts**

Each phase builds on the previous phase's approved output. Do NOT skip phases or generate multiple documents at once.

### Workflow Rules

1. **No code without a spec.** Before writing any implementation code, a spec MUST exist in `docs/specs/<feature>/`. Use `/spec-new <feature>` to create one.
2. **Phased spec creation.** Create specs in order: requirements -> design -> tasks. Review and adjust each document before proceeding to the next phase.
3. **Read before write.** Before starting any task, read ALL THREE spec files to understand context, requirements, and design decisions.
4. **One task at a time.** Only ONE task may be `[~]` (in-progress) at any time across ALL specs. Finish or skip the current task before starting another.
5. **Code first, then test.** Implement the feature code, then write/update tests. Do not write tests before the implementation exists.
6. **Stop after each task.** After completing a task's implementation, STOP and wait for user review before proceeding to the next task.
7. **Update status.** When starting a task, mark it `[~]`. When done, mark it `[x]`. When skipping, mark it `[-]`. Always update the summary line.
8. **Spec files are exempt.** Files under `docs/specs/`, `.claude/`, `docs/`, and root config files are NOT subject to enforcement hooks.
9. **Discover documentation.** During requirements and design phases, actively search for and reference relevant project documentation -- architecture docs, ADRs, API specs, style guides, and standards. Populate the Architecture References table in spec documents and update the project-level Documentation Reference table below when new sources are discovered.

### Task Status Markers

| Marker | Meaning |
|--------|---------|
| `[ ]` | Pending -- not started |
| `[~]` | In Progress -- unclaimed (legacy / no session ID) |
| `[~:SESSION_ID]` | In Progress -- owned by a specific parallel session |
| `[x]` | Complete -- done and verified |
| `[-]` | Skipped -- not needed or deferred |

**Parallel sessions:** When `CLAUDE_SESSION_ID` is set (via `scripts/start-claude-root.bat`), tasks are tagged with the session ID (e.g., `[~:a1b2c3d4]`). Each session only sees its own in-progress tasks, enabling safe parallel work across specs. Unclaimed `[~]` markers are visible to all sessions.

### Commands

| Command | Description |
|---------|-------------|
| `/spec-new <feature> [--app <pkg>] [--global]` | Phase 1: Create spec and generate requirements |
| `/spec-design <feature>` | Phase 2: Generate design from approved requirements |
| `/spec-tasks <feature>` | Phase 3: Generate tasks from approved requirements + design |
| `/spec-status` | Show dashboard of all specs and progress |
| `/task-list <feature>` | Show tasks for a specific feature |
| `/task-run <feature> <task-id>` | Start working on a specific task |
| `/task-next <feature>` | Start the next pending task |
| `/task-run-all <feature>` | Run all pending tasks sequentially (auto mode) |
| `/spec-review <feature> [--phase <phase>]` | Review a spec against the codebase for conflicts, standards compliance, and architectural alignment |
| `/task-done` | Mark current in-progress task as complete |
| `/aftermath <topic>` | Generate a lightweight post-hoc spec documenting what changed, why, and decisions made |
| `/research-new <topic> [--description <text>]` | Create a research project and start the purpose doc riffing session |
| `/research-run <topic>` | Run all research phases: scout → dive → synthesize |
| `/roadmap new <name>` | Create a multi-spec roadmap for a major feature or milestone |
| `/roadmap list` | Show all existing roadmaps |
| `/roadmap open <name>` | Display roadmap path for opening |
| `/roadmap edit <name>` | Update an existing roadmap |

---

## Documentation Reference

_Agents must actively discover and catalog project documentation during requirements and design phases. Update this table whenever new documentation sources are found. This table serves as the canonical index for all project knowledge._

| Document | Location | Category | Description |
|----------|----------|----------|-------------|
| Coding Standards | `docs/standards.md` | Standards | Full coding conventions, module boundaries, error handling, testing, IPC patterns |
| Reference Patterns | `docs/patterns/` | Standards | Copy-paste starter templates: error enums, traits, Vue components, IPC wrappers, stores |
| Product Vision | `docs/vision.md` | Architecture | Brainstorm, roadmap, feature areas |
| Foundation Roadmap | `docs/roadmaps/claudius-foundation/roadmap.md` | Architecture | Tech stack decisions, dependency chain |
| Domain Analysis | `docs/roadmaps/claudius-foundation/domain-analysis.md` | Architecture | Entity definitions, module relationships |
| AI Landscape Research | `docs/research/20260306-ai-coding-landscape/` | Architecture | Agent loop architecture, frameworks, synthesis |
| Web Portability | `docs/adr/009-web-portability.md` | Architecture | Keep-alive constraint: UI must remain web-deployable |
| Claude Data Integration | `docs/adr/010-claude-code-data-integration.md` | Architecture | Read-only contract for Claude Code's on-disk data |
| Claudius User Data Dir | `docs/adr/011-claudius-user-data-directory.md` | Architecture | `.claudius/` directory, multi-config, migration strategy |
| Persistent Process Arch | `docs/adr/012-persistent-process-architecture.md` | Architecture | Bidirectional stream-json, persistent process per session |
| Session Controller Arch | `docs/adr/014-session-controller-architecture.md` | Architecture | Per-session controllers, execution state ownership, event routing, migration strategy |
| Image Attachment Pipeline | `docs/adr/015-image-attachment-pipeline.md` | Architecture | Parallel `ImageRef[]` flow through all layers; provider owns `[Image: ...]` wire-format assembly |
| Keyboard Shortcut System | `docs/adr/013-keyboard-shortcut-system.md` | Architecture | Command-based keyboard shortcuts, context flags, user-configurable keybindings |
| Embedded Terminal Arch | `docs/adr/016-embedded-terminal-architecture.md` | Architecture | PTY + xterm.js interactive terminal grid; supersedes ADR-008/012, retires ADR-015 |
| Terminal Pivot Roadmap | `docs/roadmaps/terminal-pivot/` | Architecture | Three-spec milestone plan: headless teardown, PTY core, terminal grid; domain analysis + platform inventory |
| Terminal Pivot Specs | `docs/specs/20260610-headless-teardown/`, `docs/specs/20260610-pty-terminal-core/`, `docs/specs/20260610-terminal-grid/` | Architecture | Teardown of headless provider, Rust PTY backend, split-grid terminal UI |
| Persistent Process Research | `docs/research/20260310-persistent-process-architecture/` | Architecture | Stream-json, subagents, token overhead, known bugs |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | API | JSONL session format, config files, directory layout contract |
| Project & Session UX | `docs/ux/project-session-ux.md` | UX | User journeys, interaction patterns, visual design for project/session management |
| Accessibility Standards | `docs/standards/accessibility.md` | Standards | ARIA, focus management, keyboard nav, screen reader, color contrast |
| Search Scoring | `docs/reference/search-scoring.md` | API | Fuzzy search algorithm for command palette ranking |
| Session Sorting | `docs/reference/session-sorting.md` | API | Sort options, persistence, branch sort detail |
| UI Patterns (modal) | `docs/patterns/vue-modal.vue` | Standards | Modal dialog with focus trap, teleport, transitions |
| UI Patterns (context menu) | `docs/patterns/vue-context-menu.vue` | Standards | Right-click menu with keyboard nav, submenus |
| UI Patterns (overlay) | `docs/patterns/vue-overlay.vue` | Standards | Command palette / overlay with search and keyboard nav |
| UI Patterns (multi-select) | `docs/patterns/vue-multi-select.ts` | Standards | Ctrl+Click, Shift+Click, select-all composable |
| UI Patterns (drag-drop) | `docs/patterns/vue-drag-drop.ts` | Standards | HTML5 drag-and-drop composable |
| UI Patterns (keyboard nav) | `docs/patterns/vue-keyboard-nav.ts` | Standards | Arrow key navigation composable for lists/trees |
| Loading Activity Pattern | `docs/patterns/loading-activity.md` | Standards | How to register startup loading activities |
| Image Paste Feature | `docs/specs/20260415-image-paste/` | UX | Image paste feature — clipboard/drag-drop, lightbox, cache lifecycle |

**Categories:** Architecture, API, Standards, Infrastructure, Testing, Security, Domain, Onboarding, UX

---

## Code Standards

_Define coding conventions, naming patterns, and style guidelines here._

### Commit Message Format (Conventional Commits)

All commits MUST follow [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <description>

[optional body]

[optional footer(s)]
```

**Types:**

| Type | Use |
|------|-----|
| `feat` | New feature or capability |
| `fix` | Bug fix |
| `refactor` | Code restructuring, no behavior change |
| `docs` | Documentation only |
| `chore` | Maintenance, config, dependencies, CI |
| `test` | Adding or updating tests only |
| `style` | Formatting, whitespace, no logic change |

**Scopes:** `agent`, `mcp`, `workflow`, `memory`, `session`, `persona`, `config`, `provider`, `template`, `ipc`, `ui`, `store`, `db`, `log`, `startup`, `deps`. Use the scope matching the primary directory touched. Omit if genuinely cross-cutting.

**Rules:**
- Description in **lowercase**, imperative mood ("add" not "added"), no period at end
- Breaking changes: add `!` after scope -- `feat(api)!: remove deprecated endpoint`
- Keep the subject line under 72 characters
- Use body for context on **why**, not what (the diff shows what)

---

## Steering Documents

_For monorepo projects, add links to steering documents in `docs/steering/` that define cross-cutting decisions, shared conventions, and global architecture. Remove this section for single-package projects._

---

## Tech Stack

- **Backend:** Rust + Tauri v2
- **Frontend:** Vue 3 + TypeScript (Composition API, `<script setup>`)
- **Build/Dev:** Vite, Bun
- **Database:** SQLite (via rusqlite)
- **Key Rust crates:** thiserror, anyhow, async-trait, serde, specta, tracing, tokio
- **Key Frontend deps:** Pinia (stores), xterm.js (terminal), Vitest (tests)
- **Linting/Formatting:** Biome (frontend), rustfmt + clippy (backend)

---

## Claudius Standards (Quick Reference)

> See `docs/standards.md` for full conventions. See `docs/patterns/` for copy-paste starter templates.

### File Placement (Deterministic)

Agents derive file paths from names -- no guessing:

- Feature `X` impl `Y` -> `src-tauri/src/features/X/Y.rs` (e.g., `features/session/sqlite.rs`)
- Trait `XManager` -> `src-tauri/src/core/x/traits.rs`
- Command for domain `X` -> `src-tauri/src/commands/x.rs`
- Vue component `TheFoo` -> `src/components/TheFoo.vue`
- Store for domain `X` -> `src/stores/x.ts`
- IPC wrapper for domain `X` -> `src/ipc/x.ts`

### Module Boundaries (One-Liner)

`core` (traits, types, errors) <- `features` (concrete impls) -> `shared` (pure utilities); **core never imports from features**.

Enforcement: `! grep -rn "use crate::features" src-tauri/src/core/`

### Error Naming

Module `foo` -> `FooError` enum (thiserror). Each module defines `type Result<T> = std::result::Result<T, FooError>`.

Commands convert directly: `SessionError -> CommandError`. `ClaudiusError` only at app startup/shutdown boundaries.

### Barrel Exports

Every module with a `mod.rs` re-exports its public API. Consumers import from the barrel, never reach into internal files. Same applies to TypeScript `index.ts` barrels.

### Namespace

`@claudius/*` for internal packages.

### DI Pattern

Trait-based DI: traits in `core/`, impls in `features/`, `Arc<dyn Trait>` with `Send + Sync`, composition root in `app.rs`. No DI container, no `tokens.ts`, no `container.ts`.

### async_trait Policy

`#[async_trait]` on `core/` traits only (dyn-dispatched). Native `async fn` in traits elsewhere.

### IPC

- Rust commands: thin handlers in `src-tauri/src/commands/`, snake_case
- Frontend: never call `invoke()` directly -- use typed wrappers in `src/ipc/`
- Events: `claudius:<domain>:<action>` naming
- Types generated via specta (Rust -> `src/types/generated/`)

### Logging & Observability

All user-facing actions and significant state changes MUST be logged for debugging. This is a first-class requirement during development -- not an afterthought.

- **Rust:** Use `tracing::{debug, info, warn, error}` with structured fields. Log at boundaries: command entry, discovery results, errors, skipped items.
- **Frontend:** Use `createLogger('module:name')` from `src/utils/logger.ts`. Log user interactions (context menu actions, navigation, session operations) with relevant IDs/paths.
- **Specs:** When designing new features, include logging as part of the design. Every spec should consider: what needs to be observable? What will we need when debugging in production?
- **Log files:** Written to `~/.claudius/logs/` via `tracing-appender` (daily rolling). Frontend logs bridge to Rust via `claudius:log:entry` events.

### Commit Scopes

`agent`, `mcp`, `workflow`, `memory`, `session`, `persona`, `config`, `provider`, `template`, `ipc`, `ui`, `store`, `db`, `log`, `startup`, `deps`

### Acronyms

PascalCase word capitalization in types: `Mcp`, `Llm`, `Api` (not `MCP`, `LLM`). Modules always lowercase: `mcp`, `llm`.

### Unsafe Policy

`#[deny(unsafe_code)]` at crate root. `#[allow(unsafe_code)]` per-module with justification. Every `unsafe` block needs `// SAFETY:` comment.

### Cancellation Safety

`tokio::sync::Mutex` across `.await` points. `std::sync::Mutex` for sync-only sections. Tauri commands can be dropped — don't assume completion.