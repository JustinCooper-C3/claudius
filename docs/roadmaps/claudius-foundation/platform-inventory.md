# Claudius Foundation -- Platform Inventory

> Snapshot of what exists in the Claudius project as of 2026-03-06.

---

## Specs

| Spec | Status |
|------|--------|
| _(none)_ | No feature specs created yet. Template exists at `specs/_templates/`. |

---

## Source Modules

No source code exists. The project is pre-implementation.

| Directory | Contents |
|-----------|----------|
| `src/` | Does not exist yet |

---

## Project Files

| File | Description |
|------|-------------|
| `docs/vision.md` | Product vision -- 10 feature areas, 3 planned phases, wireframes |
| `CLAUDE.md` | Project instructions -- inherited conventions, spec workflow, commands |
| `scripts/start-claude-root.bat` | Launcher script for parallel Claude sessions with session IDs |

---

## Agent Tooling (`.claude/`)

| Directory | Description |
|-----------|-------------|
| `.claude/agents/` | Agent role definitions (e.g., `roadmap-writer.md`) |
| `.claude/hooks/` | Git and workflow hooks |
| `.claude/scripts/` | Automation scripts |
| `.claude/skills/` | Reusable skill definitions |
| `.claude/settings.json` | Claude Code project settings |

---

## Research & Documentation

| Document | Location | Description |
|----------|----------|-------------|
| Research purpose | `docs/research/20260306-ai-coding-landscape/01-purpose.md` | Research goals for AI coding landscape study |
| Scout index | `docs/research/20260306-ai-coding-landscape/02-scout-index.md` | Broad discovery -- 100+ sources cataloged |
| Dive reports | `docs/research/20260306-ai-coding-landscape/02-research/` | 6 deep-dive reports (agent loops, multi-agent, memory, IDE agents, frameworks, failure modes) |
| Research synthesis | `docs/research/20260306-ai-coding-landscape/02-synthesis.md` | Actionable recommendations, competitive analysis, architecture patterns, open decisions |

---

## Infrastructure

- **Version control:** Git (single repo, `master` branch)
- **CI/CD:** None configured
- **Docker:** None configured
- **Package manager:** Not yet chosen
- **Node.js:** Not yet installed/pinned for this project
- **Linting/Formatting:** Not yet configured

---

## Existing Roadmaps

| Roadmap | Location |
|---------|----------|
| Claudius Foundation | `docs/roadmaps/claudius-foundation/` |

---

## Planned: Runnable Skeleton (Feature 4)

The Runnable Skeleton / POC will be the first feature that produces actual source code. Once complete, expect:

| Directory | Contents |
|-----------|----------|
| `src/` | Vue 3 frontend (App.vue, Terminal.vue component, trivial vitest test) |
| `src-tauri/` | Rust backend (Tauri commands, rusqlite test, trivial cargo test) |

| File | Description |
|------|-------------|
| `Cargo.toml` | Rust workspace/crate manifest |
| `vite.config.ts` | Vite config for Tauri frontend |
| `vitest.config.ts` | Frontend test configuration |
| `src-tauri/tauri.conf.json` | Tauri app configuration |
| `src-tauri/Cargo.toml` | Tauri crate dependencies (tauri, tokio, rusqlite) |
