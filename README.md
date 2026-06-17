# Claudius

Claudius is a desktop application that rebuilds and augments the agentic coding
experience. It wraps the Claude Code CLI as a first-class execution provider
while owning its own orchestration, session management, and UI, giving a single
workspace for driving AI coding sessions across many projects.

> Status: active development. The foundation (provider integration, session
> lifecycle, project and session browser, keyboard shortcut system) is in place.

## Highlights

- **Full-provider integration.** Claude Code is wrapped as a complete provider
  rather than reduced to a thin inference endpoint. Claudius owns orchestration;
  the provider owns execution.
- **Persistent session architecture.** Per-session controllers own execution
  state and route events, with bidirectional `stream-json` over a persistent
  process per session.
- **Project and session browser.** Reads Claude Code's on-disk session data
  (read-only) to surface projects, sessions, and history.
- **Command-driven keyboard shortcuts.** Context-aware, user-configurable
  keybindings backed by a command registry.
- **Spec-driven development.** Every feature is backed by a requirements,
  design, and tasks document under `docs/specs/` before code is written.

## Architecture

```mermaid
flowchart LR
    UI["Vue 3 + Pinia UI"] -->|typed IPC| Cmd["Tauri Commands"]
    Cmd --> Core["claudius-core<br/>(traits, types, errors)"]
    Core --> Feat["features<br/>(provider, browser, model router, template)"]
    Feat -->|stream-json| CC["Claude Code CLI"]
    Feat --> Data[("SQLite + ~/.claudius")]
```

The backend follows a trait-based dependency injection model: traits live in
`core`, concrete implementations live in `features`, and `core` never imports
from `features`. The frontend never calls `invoke()` directly; all IPC goes
through typed wrappers, with types generated from Rust via specta.

## Tech Stack

| Layer | Technology |
|-------|------------|
| Desktop shell | Tauri v2 |
| Backend | Rust (Tokio, rusqlite, serde, thiserror, tracing) |
| Frontend | Vue 3 (Composition API, `<script setup>`), Pinia |
| Type generation | specta (Rust to TypeScript) |
| Build and tooling | Vite, Bun (frontend), Cargo (backend) |
| Markdown rendering | markdown-it + shiki |
| Testing | Vitest (frontend), cargo test (backend) |
| Linting and formatting | Biome (frontend), rustfmt + clippy (backend) |

## Project Structure

```
crates/claudius-core/   Core domain: core/, shared/, features/, commands/
src-tauri/              Tauri app shell and command handlers
src/                    Vue 3 frontend (components, composables, stores, ipc)
docs/                   Specs, ADRs, standards, research, and reference docs
```

## Development

Prerequisites: Rust (stable), Bun, and the Tauri v2 prerequisites for your
platform.

```bash
# Install frontend dependencies
bun install

# Run the desktop app in development
cargo tauri dev

# Frontend tests
bun run test

# Backend tests
cargo test -p claudius-core
```

## Documentation

Architecture decisions, coding standards, and feature specifications live under
`docs/`. Start with `docs/vision.md` for product direction, `docs/standards.md`
for conventions, and `docs/adr/` for the architecture decision records.

## License

Released under the [MIT License](LICENSE).
