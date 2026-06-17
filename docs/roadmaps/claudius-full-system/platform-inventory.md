# Claudius Full System -- Platform Inventory

> Snapshot of what exists as of 2026-03-06. Claudius is pre-implementation -- this inventory captures the planning artifacts and tooling scaffold.

---

## Specs

| Spec | Status | Description |
|------|--------|-------------|
| _(none yet)_ | -- | No implementation specs exist. Spec templates are scaffolded. |

---

## Source Modules

No source code exists. The project root contains only planning artifacts:

```
C:\Development\claudius\
  CLAUDE.md              # Project instructions and standards
  docs/vision.md         # Product vision document
  scripts/start-claude-root.bat  # Parallel session launcher
  docs/                  # Research and roadmaps
  docs/specs/            # Feature specs and templates
  .claude/               # Agent tooling and hooks
```

No `package.json`, `tsconfig.json`, or `src/` directory exists yet.

---

## Infrastructure

- **Version control:** Git (master branch, single initial commit)
- **CI/CD:** None configured
- **Containerization:** None configured
- **Database:** None (SQLite + Kuzu recommended by research, pending foundation decisions)
- **Package management:** None (pending OQ-1 in foundation roadmap)

---

## Agent Tooling & Hooks

| Item | Location | Description |
|------|----------|-------------|
| Roadmap writer agent | `.claude/agents/roadmap-writer.md` | Agent protocol for generating roadmaps |
| Spec templates | `docs/specs/_templates/` | Templates for requirements, design, tasks documents |
| Session launcher | `scripts/start-claude-root.bat` | Parallel Claude session management script |

---

## Docs & Research

| Document | Location | Description |
|----------|----------|-------------|
| Product vision | `docs/vision.md` | Full feature areas, wireframes, phasing |
| Research purpose | `docs/research/20260306-ai-coding-landscape/01-purpose.md` | Research project goals |
| Scout index | `docs/research/20260306-ai-coding-landscape/02-scout-index.md` | Sources discovered during scouting |
| Research synthesis | `docs/research/20260306-ai-coding-landscape/02-synthesis.md` | 6-report synthesis with recommendations |
| Agent loop architecture | `docs/research/20260306-ai-coding-landscape/02-research/agent-loop-architecture.md` | Deep dive on TAOR loop patterns |
| Multi-agent orchestration | `docs/research/20260306-ai-coding-landscape/02-research/multi-agent-orchestration.md` | Deep dive on coordination patterns |
| Memory & context | `docs/research/20260306-ai-coding-landscape/02-research/memory-and-context.md` | Deep dive on memory architectures |
| IDE agents landscape | `docs/research/20260306-ai-coding-landscape/02-research/ide-agents-landscape.md` | Deep dive on IDE-integrated agents |
| Frameworks & protocols | `docs/research/20260306-ai-coding-landscape/02-research/frameworks-and-protocols.md` | Deep dive on MCP, LangGraph, Mastra, etc. |
| Failure modes & reliability | `docs/research/20260306-ai-coding-landscape/02-research/failure-modes-reliability.md` | Deep dive on production failure patterns |
| Foundation roadmap | `docs/roadmaps/claudius-foundation/roadmap.md` | Tech stack, standards, architecture decisions |

---

## Existing Roadmaps

| Roadmap | Status | Scope |
|---------|--------|-------|
| `claudius-foundation` | In progress (generated in parallel) | Tech stack selection, standards, architecture basics |
| `claudius-full-system` | This document | Post-foundation through full system delivery |
