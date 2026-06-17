# Claude Code On-Disk Data Schema

> Contract document for Claudius parser implementation. Field names and types derived from real Claude Code v2.1.70/v2.1.71 session data.

---

## 1. Directory Layout

### Top-level: `~/.claude/`

```
~/.claude/
├── CLAUDE.md                  # User's global instructions (loaded into every session)
├── .claude.json               # Account state, project settings, feature flags, skill usage
├── .credentials.json          # OAuth tokens (SENSITIVE)
├── settings.json              # User preferences, plugin enablement
├── settings.local.json        # Local permission overrides (gitignored)
├── history.jsonl              # Global prompt history across all projects
├── stats-cache.json           # Usage statistics cache
├── statusline.js              # Custom status line script
├── mcp-needs-auth-cache.json  # MCP server auth state cache
├── projects/                  # Per-project session data
│   └── <SLUG>/                # Path-derived directory name
│       ├── <UUID>.jsonl       # Session transcript (append-only)
│       ├── <UUID>/            # Session artifacts directory
│       │   ├── subagents/     # Sub-agent transcripts
│       │   └── tool-results/  # Large tool output spillover
│       └── memory/
│           └── MEMORY.md      # Project-scoped persistent memory
├── file-history/              # Edit snapshots for undo/restore
│   └── <SESSION-UUID>/
│       └── <HASH>@v<N>       # File content at version N
├── tasks/                     # Per-session background task tracking
│   └── <SESSION-UUID>/        # (may contain .highwatermark, .lock)
├── plans/                     # Named markdown plans
│   └── <adjective-gerund-noun>.md
├── todos/                     # Task lists (JSON)
│   └── <SESSION-UUID>-agent-<AGENT-ID>.json
├── debug/                     # Verbose session logs
│   └── <SESSION-UUID>.txt
├── shell-snapshots/           # Bash environment captures
│   └── snapshot-bash-<EPOCH>-<RAND>.sh
├── session-env/               # Session environment state
│   └── <UUID>/
├── plugins/                   # Plugin management
│   ├── installed_plugins.json
│   ├── known_marketplaces.json
│   ├── config.json
│   ├── blocklist.json
│   ├── install-counts-cache.json
│   ├── marketplaces/
│   ├── repos/
│   └── cache/
├── ide/                       # IDE integration locks
│   └── <PID>.lock
├── skills/                    # Custom skill definitions
├── cache/                     # General cache
├── downloads/                 # Downloaded artifacts
├── paste-cache/               # Clipboard paste cache
├── backups/                   # Config backups
├── statsig/                   # Feature flag client state
└── telemetry/                 # Telemetry data
```

### Project Slug Convention

Project directories under `projects/` use a path-derived slug:

| Filesystem Path | Slug |
|---|---|
| `C:\Development\claudius` | `C--Development-claudius` |
| `D:\projects\sibling-project` | `D--projects-sibling-project` |
| `C:\Development\Dler\manage-service` | `C--Development-Dler-manage-service` |

**Rule:** Drive letter, then `--`, then path segments joined by `-`. Backslashes and forward slashes become `-`.

### Isolated Config Directories: `~/.claude-<slug>/`

Claude Code supports isolated configuration directories for per-project or per-identity configs:

```
~/.claude-projects/
~/.claude-projects-sibling-project/
~/.claude-projects-sibling-project-engineering-web-portal/
```

Each contains its own `.claude.json` (with independent account state, project settings, feature flags). The slug follows the same path convention but without the drive prefix.

> **Symlink caveat:** The `projects/` directory inside an isolated config dir may be a symlink to `~/.claude/projects/` rather than a real directory. Consumers must canonicalize `projects/` paths before scanning to avoid counting the same project slugs multiple times across config dirs.

### `CLAUDE_CONFIG_DIR` Environment Variable

When set, overrides the default `~/.claude` base directory entirely. All paths (sessions, config, credentials, history) resolve relative to this directory instead. Used for:
- CI/CD isolation
- Multi-account testing
- Sandboxed environments

---

## 2. Session JSONL Format

### File Naming

```
projects/<SLUG>/<UUID>.jsonl
```

Where `<UUID>` is a UUID v4 (e.g., `6d6dc1bc-8c80-4bc8-b1f9-cc62c66e9587`). Each line is a self-contained JSON object. The file is **append-only** (event sourcing pattern).

### Message Types

Observed top-level `type` values (by frequency in a real session):

| Type | Count | Description |
|---|---|---|
| `progress` | ~6800 | Hook execution, bash output, agent activity, task waiting |
| `assistant` | ~4041 | Model response (contains `message` with content blocks) |
| `user` | ~3702 | User input or tool result delivery |
| `system` | ~355 | Hook summaries, system notifications |
| `file-history-snapshot` | ~299 | Edit checkpoint for undo support |
| `queue-operation` | ~174 | Background task enqueue/dequeue |
| `last-prompt` | ~10 | Cached last user prompt for session resume |

### Common Envelope Fields

Every message (except `file-history-snapshot`, `queue-operation`, `last-prompt`) shares this envelope:

```typescript
interface MessageEnvelope {
  parentUuid: string | null     // UUID of parent message (null for first)
  isSidechain: boolean          // true for sub-agent conversations
  userType: "external"          // user type identifier
  cwd: string                   // working directory at time of message
  sessionId: string             // session UUID v4
  version: string               // Claude Code version (e.g., "2.1.71")
  gitBranch: string             // current git branch (e.g., "master", "HEAD")
  type: string                  // message type discriminator
  uuid: string                  // this message's UUID v4
  timestamp: string             // ISO 8601 timestamp
  slug?: string                 // session slug (adjective-gerund-noun, appears after first turn)
  agentId?: string              // present on sub-agent messages (hex string, e.g., "a0000bd8528a433f1")
}
```

### `user` Message

```typescript
interface UserMessage extends MessageEnvelope {
  type: "user"
  message: {
    role: "user"
    content: string | ContentBlock[]  // string for text-only, array for tool results
  }
  permissionMode?: string             // e.g., "bypassPermissions" (present on human-initiated messages)

  // Present on tool result messages:
  toolUseResult?: ToolUseResultMeta   // structured metadata about the tool execution
  sourceToolAssistantUUID?: string    // UUID of the assistant message that requested this tool
}
```

**User content when delivering tool results:**

```json
{
  "role": "user",
  "content": [
    {
      "tool_use_id": "toolu_01C7hm6s7RdXspyiBPE1gW16",
      "type": "tool_result",
      "content": "     1\u2192@echo off\n     2\u2192cd /d \"%~dp0\""
    }
  ]
}
```

**`toolUseResult` metadata variants:**

```typescript
// File read result
{ type: "text", file: { filePath: string, content: string, numLines: number, startLine: number, totalLines: number } }

// Glob result
{ filenames: string[], durationMs: number, numFiles: number, truncated: boolean }

// Tool search result
{ matches: string[], query: string, total_deferred_tools: number }

// Error result
"Error: File does not exist. Note: your current working directory is C:\\Development\\claudius."
```

### `assistant` Message

```typescript
interface AssistantMessage extends MessageEnvelope {
  type: "assistant"
  requestId: string             // API request ID (e.g., "req_011CYm6MKYMQfG5k3pPwWdcb")
  message: {
    model: string               // e.g., "claude-opus-4-6"
    id: string                  // API message ID (e.g., "msg_012Q7QQe3Xr1T4YeCDKfJvUe")
    type: "message"
    role: "assistant"
    content: ContentBlock[]     // see Content Block Types below
    stop_reason: string | null  // "end_turn", "tool_use", or null (streaming)
    stop_sequence: string | null
    usage: UsageObject
  }
}
```

**Important:** A single API response is split across multiple JSONL lines as content blocks stream in. They share the same `message.id` and `requestId` but have different `uuid` values. Early lines may have `stop_reason: null` (streaming in progress) while the final line has `stop_reason: "end_turn"` or `"tool_use"`.

### Content Block Types

```typescript
// Text output
interface TextBlock {
  type: "text"
  text: string
}

// Extended thinking
interface ThinkingBlock {
  type: "thinking"
  thinking: string        // the model's reasoning text
  signature: string       // cryptographic signature (base64)
}

// Tool invocation
interface ToolUseBlock {
  type: "tool_use"
  id: string              // tool use ID (e.g., "toolu_01WcVh2ShDqBjmR6DxtUS6Zc")
  name: string            // tool name (e.g., "Read", "Bash", "Glob", "ToolSearch")
  input: object           // tool-specific input parameters
  caller: {
    type: "direct"        // always "direct" in observed data
  }
}

// Tool result (appears in user messages, not assistant)
interface ToolResultBlock {
  type: "tool_result"
  tool_use_id: string     // references ToolUseBlock.id
  content: string | ContentBlock[]
  is_error?: boolean      // present and true on error results
}

// Tool reference (from ToolSearch results)
interface ToolReferenceBlock {
  type: "tool_reference"
  tool_name: string       // e.g., "Read", "Glob"
}
```

### Usage Object

```typescript
interface UsageObject {
  input_tokens: number
  output_tokens: number
  cache_creation_input_tokens: number
  cache_read_input_tokens: number
  cache_creation: {
    ephemeral_5m_input_tokens: number
    ephemeral_1h_input_tokens: number
  }
  service_tier: "standard"
  inference_geo: string                 // e.g., "not_available", ""

  // Present on final response of a turn:
  server_tool_use?: {
    web_search_requests: number
    web_fetch_requests: number
  }
  iterations?: any[]                    // empty array in observed data
  speed?: "standard"
}
```

### `progress` Message

Progress messages track ongoing operations. The `data` field is polymorphic:

```typescript
interface ProgressMessage extends MessageEnvelope {
  type: "progress"
  data: HookProgress | AgentProgress | BashProgress | WaitingForTask
  parentToolUseID?: string
  toolUseID?: string
}

// Hook execution progress
interface HookProgress {
  type: "hook_progress"
  hookEvent: string       // "PostToolUse", "Stop", etc.
  hookName: string        // e.g., "PostToolUse:Glob", "Stop"
  command: string         // e.g., "callback", "bash .claude/hooks/stop-task-status.sh"
}

// Bash output streaming
interface BashProgress {
  type: "bash_progress"
  content: string         // partial stdout/stderr content
}

// Agent activity (sub-agent message forwarding)
interface AgentProgress {
  // Nested message from sub-agent conversation
  message: MessageEnvelope
}

// Waiting for background task
interface WaitingForTask {
  type: "waiting_for_task"
  taskDescription: string
  taskType: "local_bash"
}
```

### `system` Message

```typescript
interface SystemMessage extends MessageEnvelope {
  type: "system"
  subtype: string                // e.g., "stop_hook_summary"
  hookCount: number
  hookInfos: Array<{
    command: string
    durationMs: number
  }>
  hookErrors: any[]
  preventedContinuation: boolean
  stopReason: string
  hasOutput: boolean
  level: "suggestion"            // severity level
  toolUseID: string
}
```

### `file-history-snapshot` Message

```typescript
interface FileHistorySnapshot {
  type: "file-history-snapshot"
  messageId: string              // UUID of the message this snapshot precedes
  snapshot: {
    messageId: string
    trackedFileBackups: Record<string, unknown>  // file path -> backup reference
    timestamp: string            // ISO 8601
  }
  isSnapshotUpdate: boolean      // false for new snapshots, true for updates
}
```

### `queue-operation` Message

```typescript
interface QueueOperation {
  type: "queue-operation"
  operation: "enqueue" | "dequeue"
  timestamp: string
  sessionId: string

  // Present only on "enqueue":
  content?: string               // task notification XML with results, usage stats
}
```

**Enqueue content** is an XML-like structure:

```xml
<task-notification>
  <task-id>abeeef5b0bdbf8570</task-id>
  <tool-use-id>toolu_01XYpRicQ4fjLwEqY1SCKfFZ</tool-use-id>
  <status>completed</status>
  <summary>Agent "Scout: Agentic IDE Tools" completed</summary>
  <result>...</result>
  <usage>
    <total_tokens>26566</total_tokens>
    <tool_uses>20</tool_uses>
    <duration_ms>151743</duration_ms>
  </usage>
</task-notification>
```

### `last-prompt` Message

```typescript
interface LastPrompt {
  type: "last-prompt"
  lastPrompt: string    // the user's last input text
  sessionId: string
}
```

---

## 3. Configuration Files

### `.claude.json` — Account & Project State

Located at `~/.claude/.claude.json` or `~/.claude-<slug>/.claude.json`. This is the primary state file for Claude Code.

**Top-level structure:**

```typescript
interface ClaudeJson {
  // Identity
  userID: string
  anonymousId: string
  firstStartTime: string                  // ISO 8601
  claudeCodeFirstTokenDate: string

  // Account (OAuth)
  oauthAccount: {
    accountUuid: string
    emailAddress: string
    organizationUuid: string
    organizationName: string
    organizationRole: string
    displayName: string
    billingType: string                   // e.g., "individual"
    hasExtraUsageEnabled: boolean
    accountCreatedAt: string
    subscriptionCreatedAt: string
    workspaceRole: object | null
  }

  // App state
  numStartups: number
  installMethod: string
  autoUpdates: boolean
  hasSeenTasksHint: boolean
  hasCompletedOnboarding: boolean
  lastOnboardingVersion: string
  lastReleaseNotesSeen: string
  lastPlanModeUse: number                 // epoch ms
  showSpinnerTree: boolean
  hasUsedBackslashReturn: boolean
  promptQueueUseCount: number

  // Per-project settings (keyed by filesystem path)
  projects: Record<string, ProjectSettings>

  // Feature flags (server-synced)
  cachedGrowthBookFeatures: Record<string, boolean | string | number | object>

  // Tool permission responses
  customApiKeyResponses: {
    approved: string[]
    rejected: string[]
  }

  // Tip display history (tip name -> epoch ms of last shown)
  tipsHistory: Record<string, number>

  // Skill usage tracking
  skillUsage: Record<string, {
    usageCount: number
    lastUsedAt: number                    // epoch ms
  }>

  // Misc caches
  cachedChromeExtensionInstalled: boolean
  changelogLastFetched: number
  opusProMigrationComplete: boolean
  sonnet1m45MigrationComplete: boolean
  effortCalloutDismissed: boolean
  effortCalloutV2Dismissed: boolean
  penguinModeOrgEnabled: boolean
  passesUpsellSeenCount: number
  hasVisitedPasses: boolean
  passesLastSeenRemaining: number
  voiceNoticeSeenCount: number
  officialMarketplaceAutoInstallAttempted: boolean
  officialMarketplaceAutoInstalled: boolean
  autoUpdatesProtectedForNative: boolean

  // Feature-gated caches
  clientDataCache: { timestamp: number }
  groveConfigCache: Record<string, { grove_enabled: boolean, timestamp: number }>
  cachedExtraUsageDisabledReason: object | null
  passesEligibilityCache: Record<string, PassEligibility>
  hasShownOpus46Notice: Record<string, boolean>
  feedbackSurveyState: { lastShownTime: number }
}
```

**Per-project settings:**

```typescript
interface ProjectSettings {
  allowedTools: string[]
  mcpContextUris: string[]
  enabledMcpjsonServers: Record<string, unknown>
  disabledMcpjsonServers: Record<string, unknown>
  hasTrustDialogAccepted: boolean
  projectOnboardingSeenCount: number
  hasClaudeMdExternalIncludesApproved: boolean
  hasClaudeMdExternalIncludesWarningShown: boolean
  hasCompletedProjectOnboarding: boolean
  exampleFiles?: string[]

  // Session metrics (last session stats)
  lastCost?: number
  lastAPIDuration?: number
  lastAPIDurationWithoutRetries?: number
  lastToolDuration?: number
  lastDuration?: number
  lastLinesAdded?: number
  lastLinesRemoved?: number
  lastTotalInputTokens?: number
  lastTotalOutputTokens?: number
  lastTotalCacheCreationInputTokens?: number
  lastTotalCacheReadInputTokens?: number
  lastTotalWebSearchRequests?: number
  lastSessionId?: string
}
```

### `settings.json` — User Preferences

```json
{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "statusLine": {
    "type": "command",
    "command": "node ~/.claude/statusline.js"
  },
  "enabledPlugins": {
    "playground@claude-plugins-official": true,
    "rust-analyzer-lsp@claude-plugins-official": true
  },
  "autoUpdatesChannel": "latest",
  "skipDangerousModePermissionPrompt": true,
  "feedbackSurveyState": {
    "lastShownTime": 1754062747612
  }
}
```

### `settings.local.json` — Local Permission Overrides

```json
{
  "permissions": {
    "allow": [
      "WebSearch",
      "Bash(dir:*)",
      "Bash(powershell -Command:*)",
      "Bash(ls:*)",
      "Bash(cat:*)"
    ]
  }
}
```

Permission patterns use glob matching. Format: `ToolName` or `ToolName(pattern)`.

### `.credentials.json` — OAuth Tokens

> **SENSITIVE** -- contains auth tokens. Never log, commit, or display values.

```typescript
interface CredentialsJson {
  claudeAiOauth: {
    accessToken: string           // JWT bearer token
    refreshToken: string          // OAuth refresh token
    expiresAt: number             // epoch ms
    scopes: string[]              // OAuth scopes granted
    subscriptionType: string      // e.g., "pro"
    rateLimitTier: string         // rate limit classification
  }
}
```

---

## 4. Other Data Directories

### `file-history/` — Edit Snapshots

```
file-history/<SESSION-UUID>/
  <HASH>@v1    # file content before first edit
  <HASH>@v2    # file content before second edit
```

`<HASH>` is a hex content hash (e.g., `56e5a4b5b1c768c4`). Versions increment per edit. Used by the double-ESC undo feature to restore files.

### `tasks/` — Background Task Tracking

```
tasks/<SESSION-UUID>/
```

Session-scoped directories. May contain `.highwatermark` and `.lock` files for task coordination. Empty directories are common (cleaned up after completion).

### `plans/` — Named Markdown Plans

```
plans/adaptive-knitting-rabin.md
plans/binary-popping-spark.md
plans/crystalline-questing-karp.md
```

Naming convention: `<adjective>-<gerund>-<noun>.md` where noun is often a computer scientist surname or common noun. Contains structured markdown plans created by the `/plan` command.

### `todos/` — Task Lists

```
todos/<SESSION-UUID>-agent-<AGENT-ID>.json
todos/<SESSION-UUID>-agent-<SHORT-HEX>.json
```

JSON files containing task arrays. Empty arrays (`[]`) are common for completed/cleared lists. File naming ties the todo list to a specific agent within a session.

### `debug/` — Verbose Session Logs

```
debug/<SESSION-UUID>.txt
```

Plain text debug logs, one file per session. Contains verbose internal logging for troubleshooting.

### `history.jsonl` — Global Prompt History

Each line is a JSON object:

```typescript
interface HistoryEntry {
  display: string                // the prompt text as displayed
  pastedContents: Record<string, unknown>  // pasted content metadata
  timestamp: number              // epoch ms
  project: string                // filesystem path of the project
}
```

### `shell-snapshots/` — Bash Environment Captures

```
shell-snapshots/snapshot-bash-<EPOCH>-<RANDOM>.sh
```

Bash scripts that capture the shell environment (aliases, functions, variables). Used to restore shell state in new sessions. Files begin with:

```bash
# Snapshot file
# Unset all aliases to avoid conflicts with functions
unalias -a 2>/dev/null || true
shopt -s expand_aliases
```

### Sub-agent Data (within session directories)

```
projects/<SLUG>/<SESSION-UUID>/
  subagents/
    agent-<HEX-ID>.jsonl          # sub-agent conversation transcript (same JSONL format)
    agent-<HEX-ID>.meta.json      # sub-agent metadata
  tool-results/
    <SHORT-ID>.txt                 # large tool output spillover files
    toolu_<ID>.txt                 # tool output by tool use ID
```

**Sub-agent meta:**

```json
{ "agentType": "general-purpose" }
```

Sub-agent JSONL files follow the same format as main session JSONL, with `isSidechain: true` and `agentId` set on every message.

---

## 5. Key Design Patterns

### Event Sourcing

Session JSONL files are **append-only**. No line is ever modified or deleted. The full conversation state is reconstructable by replaying all lines in order. This enables:
- Crash recovery (partial writes lose at most one message)
- Audit trails
- Session resume after restart

### Session Identity

Every session gets a UUID v4 at creation. This ID appears in:
- The JSONL filename
- Every message's `sessionId` field
- File history, task, and debug directories
- Sub-agent transcript paths

### Message Threading

Messages form a linked list via `parentUuid` / `uuid`. The first message has `parentUuid: null`. Sub-agent messages use a separate chain with `isSidechain: true`.

### Streaming Materialization

A single API response produces **multiple JSONL lines** as content blocks stream in. They share the same `message.id` and `requestId` but have distinct `uuid` values. The sequence:

1. Thinking block (if extended thinking enabled)
2. Text blocks (may be multiple as they stream)
3. Tool use block (if tool call, `stop_reason: "tool_use"`)
4. Final block has populated `usage` with `server_tool_use`, `iterations`, `speed`

### Git Awareness

`gitBranch` is captured on every message envelope. This enables:
- Session filtering by branch
- Understanding which branch changes were made on
- Detecting branch switches mid-session

### Version Tracking

`version` (Claude Code version, e.g., `"2.1.71"`) is on every message. Useful for schema migration if field formats change between versions.

### Token Accounting

Full token metrics per API request via the `usage` object:
- `input_tokens` / `output_tokens` — direct token counts
- `cache_creation_input_tokens` / `cache_read_input_tokens` — prompt caching
- `cache_creation.ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens` — cache tier breakdown
- `server_tool_use.web_search_requests` / `web_fetch_requests` — server-side tool usage

### Session Slug

After the first turn, sessions get a human-readable slug (e.g., `"flickering-wibbling-toucan"`) following the pattern `<adjective>-<gerund>-<noun>`. This appears in the `slug` field on subsequent messages and is used for plan file naming.

### Permission Mode

The `permissionMode` field on user messages records the permission level at time of input. Known values:
- `"bypassPermissions"` — dangerous mode, no permission prompts

### Tool Result Correlation

Tool results are correlated via:
1. Assistant sends `tool_use` block with `id` field
2. User message delivers `tool_result` with matching `tool_use_id`
3. `sourceToolAssistantUUID` on the user message points back to the assistant message UUID
4. `toolUseResult` provides structured metadata about what the tool actually did
