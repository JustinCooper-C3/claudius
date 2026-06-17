# ADR-011: Claudius User Data Directory

**Status:** Accepted
**Date:** 2026-03-08

## Context

Claudius needs its own persistent state for project management, account registry, UI preferences, and project grouping. This data is Claudius-specific — it tracks which projects exist, which Claude config dirs are associated with them, and which accounts are available. Storing this inside Claude Code's `~/.claude/` directory would pollute another tool's data, create coupling risk, and complicate upgrades. A dedicated, cross-platform directory is needed.

## Decision

Claudius stores its configuration and state in `~/.claudius/` (`%USERPROFILE%/.claudius/` on Windows). This directory is entirely owned by Claudius and is separate from Claude Code's `~/.claude/` directory.

### What lives in `.claudius/`

- **Project registry** — which projects are tracked, their directory paths, display names, manual ordering, category/group assignments (e.g., "example-app" group)
- **Config dir mappings** — which Claude config dirs (`~/.claude/`, `~/.claude-<slug>/`) are associated with each project. Multiple config dirs per project supported (not 1:1).
- **Account registry** — deduplicated accounts discovered from Claude config dirs. Each account identified by `oauthAccount.accountUuid` from `.claude.json`, with display metadata and the freshest non-expired token harvested from `.credentials.json` across all config dirs for that account.
- **UI preferences** — sidebar state, panel sizes, theme overrides, last active project/session

Future additions (separate spec/phase): multi-account switching UI, token refresh flow, and account preference configuration.

### Directory layout

```
~/.claudius/
  config.toml          # Claudius app configuration
  projects.json        # Project registry, config dir mappings, grouping/ordering
  accounts.json        # Account registry (UUID, display info, freshest token per account)
  preferences.json     # UI state, sidebar, last active project/session
  templates.json       # Template registry (canned + custom config templates)
```

> Internal schema to be defined in the Phase 1.3 spec.

### What does NOT live in `.claudius/`

- Conversation/session data (owned by Claude Code, read per ADR-010)
- Claude Code settings or configuration
- MCP server configs

### Multi-config per project model

A project is a directory on disk. Each project can have multiple Claude config dirs associated with it. Each config dir provides:

- Its own session history (isolated in that config's `projects/` subdir)
- Its own account/identity
- Its own MCP server configuration
- Its own permission settings

When starting a new session, the user selects which config (and therefore which identity/MCP setup) to use. Session history stays isolated per config dir — no cross-pollination.

Example:

```
Project: D:\projects\sibling-project
├── config: ~/.claude/                              (default, personal)
├── config: ~/.claude-projects-sibling-project/     (isolated work)
└── config: ~/.claude-...-web-portal/               (sub-project-specific)
```

### Background migration (every launch)

1. Scan `~/.claude/projects/` for known project directories
2. Scan `~/.claude-*/` for isolated config dirs, map to projects by path slug. **Note:** Config dir slugs (`~/.claude-projects-sibling-project/`) omit the drive prefix, while project directory slugs (`C--Development-claudius`) include it. Mapping requires reconstructing the filesystem path from the config dir slug and matching against known project paths — not simple string equality.
3. For each config dir, read `.claude.json` for `oauthAccount.accountUuid` and account display metadata
4. For each config dir, read `.credentials.json` for token data (`accessToken`, `refreshToken`, `expiresAt`)
5. Deduplicate accounts by UUID — for each unique account, keep the token with the furthest `expiresAt` across all config dirs
6. Update `.claudius/` state — new projects, new config associations, refreshed account+token registry
7. Migration is non-blocking — does not gate app startup
8. Runs in background on every launch to pick up new projects/configs and refresh tokens

### Config dir creation

When Claudius creates a new config dir for a project:

- Creates `~/.claude-<path-slug>/`
- Seeds from default config (settings.json, settings.local.json, CLAUDE.md) — same pattern as the existing .bat bootstrapper
- Session history is isolated to the new config dir's `projects/` subdirectory
- Registers the new config dir in `.claudius/` project registry

> **Note:** While ADR-010 establishes a read-only contract for existing Claude Code data, creating new config directories is an intentional exception — these are new directories following Claude Code's conventions, not modifications to existing data.

## Alternatives Considered

| Alternative | Verdict | Rationale |
|-------------|---------|-----------|
| `%LOCALAPPDATA%\Claudius\` (Windows standard) | Rejected | Not cross-platform. Dot-prefixed home dir is conventional for dev tools (`.claude/`, `.vscode/`, `.config/`). |
| Storing inside `~/.claude/` | Rejected | Pollutes Claude Code's data directory. Creates coupling risk — Claude Code updates could break Claudius state. Violates separation of concerns. |
| Single config dir per project | Rejected | Multi-account and multi-MCP-config are real use cases. Evidenced by 14 existing isolated config dirs on the developer's machine. |

## Consequences

**Positive:**
- Clean separation between Claudius state and Claude Code state — no coupling risk
- Cross-platform compatible (`~/.claudius/` works on Windows, macOS, Linux)
- Follows established convention for dev tool config (dot-prefixed home dir)
- Multi-config per project enables flexible identity/MCP switching per session
- Background migration keeps the registry fresh without blocking startup
- Account deduplication across config dirs provides a clean account registry with the freshest token per account

**Negative:**
- Another dot-directory in the user's home folder
- Background migration on every launch adds startup work (mitigated by being non-blocking)
- Config dir scanning relies on `~/.claude-*` naming convention — if Claude Code changes this pattern, scanning breaks

**Risks:**
- Claude Code could change `oauthAccount` schema in `.claude.json` — mitigated by defensive parsing with `serde(default)`
- Token freshness logic depends on `expiresAt` field accuracy in `.credentials.json`
- Config dir slug format may not be stable across Claude Code versions

## References

- ADR-008 (LLM execution architecture): credential flow, `~/.claude/.credentials.json`
- ADR-010: session/conversation data ownership (read-only from Claude Code)
- Claude Code config dirs: `~/.claude/`, `~/.claude-<path-slug>/`
- Credential schema: `~/.claude/.credentials.json` (`claudeAiOauth.accessToken`, `expiresAt`)
- Account identity: `~/.claude.json` (`oauthAccount.accountUuid`)
