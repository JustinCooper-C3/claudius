# ADR-010: Claude Code Data Integration

**Status:** Accepted
**Date:** 2026-03-08

## Context

Claudius needs to display session history, project lists, and account information to the user. Claude Code already persists all of this data on disk under `~/.claude/` (or a `CLAUDE_CONFIG_DIR` override). The question: should Claudius maintain its own conversation persistence layer, or read Claude Code's on-disk data directly?

Claude Code's data layout:

```
~/.claude/
  .claude.json              # Account config, tool usage, feature flags
  .credentials.json         # OAuth tokens (accessToken, refreshToken, expiresAt)
  settings.json             # User settings
  history.jsonl             # Global command history
  projects/
    <DRIVE>--<PATH>/        # Per-project directory (e.g., C--Development-claudius)
      <UUID>.jsonl          # Session conversation history (event-sourced, append-only)
      memory/
        MEMORY.md           # Project-level memory
```

Project directory names follow a deterministic convention: drive letter, double dash, path segments joined by dashes. For example, `C:\Development\claudius` becomes `C--Development-claudius`.

For multi-session isolation, Claude Code also supports isolated config directories at `~/.claude-<path-slug>/` per project.

## Decision

Claudius reads Claude Code's on-disk data as **read-only**. Claudius does NOT maintain its own conversation persistence — Claude Code CLI owns all writes to conversation data.

### What Claudius reads

- **Session JSONL files** — for discovery, metadata extraction (model, token usage, timestamps), and preview
- **Project directory listing** — to discover known projects and their sessions
- **`.claude.json`** — for account identification (`oauthAccount.accountUuid`)
- **`.credentials.json`** — Claudius reads this to identify accounts, check token freshness, and extract the best available token per account. Tokens are harvested during background migration and stored in `~/.claudius/accounts.json` (see ADR-011).

### What Claudius does NOT do

- Write to any Claude Code data files
- Modify JSONL session files
- Update `.claude.json` or settings
- Delete or archive sessions

### JSONL message schema (contract)

Each line in a session JSONL file is a self-contained JSON object. Message types:

| Type | Purpose |
|------|---------|
| `user` | User prompts and tool results |
| `assistant` | Model responses (text, thinking, tool_use) |
| `progress` | Progress/status updates (most frequent type) |
| `system` | System-level messages |
| `file-history-snapshot` | File state snapshots for undo/restore |
| `queue-operation` | Enqueue/dequeue events for queued prompts |
| `last-prompt` | Final user prompt snapshot |

> **Note:** There are 7 total message types. `progress` messages are the most frequent. See `crates/claudius-core/src/features/provider/cli_types.rs` for the complete schema inventory.

Key fields per message:

- **`sessionId`** — UUID, consistent across all messages in a session
- **`parentUuid`** — UUID, links to parent message (conversation tree)
- **`type`** — one of the types above
- **`timestamp`** — ISO 8601 creation time
- **`version`** — Claude Code CLI version that wrote this message
- **`gitBranch`** — active git branch at time of message
- **`cwd`** — working directory at time of message
- **`permissionMode`** — active permission mode (e.g., `default`, `plan`)

Assistant messages additionally include:

- **`message.model`** — model used (e.g., `claude-sonnet-4-20250514`)
- **`message.content[]`** — array of content blocks: `text`, `tool_use`, `thinking`, `tool_result`
- **`message.usage`** — token counts: `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`

## Alternatives Considered

### Build our own persistence layer

Maintain a separate SQLite database mirroring conversation data. Rejected — this duplicates data, diverges from the source of truth over time, and adds write coordination complexity. Claude Code is the canonical owner of session data; a second writer invites corruption and staleness.

### Use Claude CLI to list sessions programmatically

No such API exists. The CLI's session picker is interactive-only (TUI). There is no `claude sessions list --json` or equivalent. Parsing the interactive output would be fragile and unsupported.

### Import JSONL into SQLite

Periodically ingest JSONL files into a local SQLite database for indexed queries. Premature — read-on-demand from JSONL is sufficient for session listing, metadata display, and search. If performance becomes an issue with thousands of sessions, a materialized SQLite index can be added as an optimization without changing the read-only contract.

### Symlinked Projects Directories

Some isolated config directories (`~/.claude-<slug>/`) contain a `projects/` folder that is a symlink pointing to `~/.claude/projects/` rather than a real directory. This means a naive scan across all config dirs will discover the same project slugs multiple times — once in the canonical `~/.claude/` and again in each symlinked config dir.

- **Canonicalize before scanning:** Claudius MUST resolve `projects/` paths to their canonical (real) path before enumerating project slugs, to deduplicate across config dirs.
- **Canonical owner wins:** Projects discovered via a symlinked `projects/` path are attributed to the canonical owner (typically `~/.claude/`), not the config dir containing the symlink.
- **Preserve sparse config dirs:** Config dirs with a real (non-symlinked) `projects/` folder contain unique session data distinct from `~/.claude/`. These must be scanned independently and their sessions preserved.
- **Not all config dirs symlink:** The presence of a symlink is not guaranteed — always check whether `projects/` is a symlink or a real directory.

## Consequences

**Positive:**
- Zero data duplication — Claude Code is the single source of truth
- No write coordination — eliminates an entire category of race conditions and corruption
- Immediate access to all historical sessions without migration or import
- New sessions created by the CLI are instantly visible to Claudius
- Simpler architecture — no persistence layer to design, test, or maintain

**Negative:**
- Dependent on Claude Code's on-disk format — a breaking change requires parser updates
- JSONL is not indexed — scanning large files is O(n) per file
- No ability to annotate or tag sessions (would require a separate Claudius-owned metadata store)
- Read-on-demand means no pre-computed aggregates (total tokens, session duration summaries)

**Risks:**
- Claude Code could change the JSONL schema or directory layout. Mitigation: every message includes a `version` field (Claude Code version), so parsers can be versioned. JSONL is append-only, making format changes additive rather than destructive. Unknown fields are ignored via `serde(default)` and `#[serde(flatten)]`.
- Claude Code could move to an opaque or encrypted storage format. Mitigation: this would break their own ecosystem of tools that read `.claude/` data, making it unlikely without a migration path.
- Large project directories with hundreds of sessions could cause slow discovery. Mitigation: lazy loading with filesystem metadata (file size, mtime) for initial listing, full parse only on demand.
- JSONL files may contain corrupted or truncated lines (e.g., process killed mid-write). Mitigation: JSONL parsing is line-by-line and fault-tolerant. If a line fails JSON deserialization, skip it and log a warning. Never abort session loading due to a single bad line.

## Implementation Notes

- **Web portability (ADR-009):** The session/project data reader must be behind a trait (e.g., `SessionSource` in `core/`) with a filesystem implementation in `features/`. A future web deployment would provide an API-backed implementation.

## References

- Claude Code data directory: `~/.claude/` (default), overridable via `CLAUDE_CONFIG_DIR`
- ADR-008 (LLM execution architecture): establishes Claude Code CLI as the execution engine
- ADR-009 (web portability): read-only file access is easier to abstract for web than a custom persistence layer
- Provider implementation: `crates/claudius-core/src/features/provider/claude_code.rs`
- CLI event types: `crates/claudius-core/src/features/provider/cli_types.rs`
