# Design: Project & Session Browser

## Technical Overview

This feature adds a project/session browsing layer to Claudius: a sidebar for navigation, backend data access for reading Claude Code's on-disk JSONL files, and a `.claudius/` user data directory for persisting Claudius-specific state. The implementation spans both `claudius-core` (new `browser` domain with traits and JSONL parsing) and the Tauri app shell (new commands) and frontend (sidebar, session preview, stores, IPC wrappers).

The core principle: **read-only access to Claude Code's data** (ADR-010) with **all data access behind traits** (ADR-009). The `claudius-core` crate gets the business logic. The `src-tauri` shell wires concrete implementations and exposes Tauri commands. The frontend calls typed IPC wrappers.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| `specs/20260307-core-agent-loop/` | Complete (11/11) | Provider types, chat components, IPC infrastructure |
| `specs/20260307-terminal-ui-overhaul/` | Complete (14/14) | Chat message components reused for session preview |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Read-Only Contract | `docs/adr/010-claude-code-data-integration.md` | Establishes what Claudius reads and doesn't write |
| Claudius User Data | `docs/adr/011-claudius-user-data-directory.md` | `.claudius/` directory layout, migration strategy |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL message types, envelope fields, slug conventions |
| Web Portability | `docs/adr/009-web-portability.md` | All data access behind traits |
| Coding Standards | `docs/standards.md` | Module boundaries, error handling, IPC, naming |
| Reference Patterns | `docs/patterns/` | Error, trait, command, wrapper, store templates |

## Technical Approach

### Section 1: New `browser` Domain in `claudius-core`

A new `core/browser/` module defines the traits and types for project/session discovery and a `features/browser/` module provides the filesystem implementations.

**Why `browser` and not `session` or `project`?** The existing `core/session/` module is for active session lifecycle management (create, persist, checkpoint). The browser domain is specifically about *discovering and reading* existing Claude Code data -- a separate concern with different traits.

**Core types** (`core/browser/types.rs`):

```rust
// Project: a discovered Claude Code project
pub struct Project {
    pub id: String,                    // Unique ID (slug-based)
    pub path: String,                  // Filesystem path (e.g., "C:\\Development\\claudius")
    pub display_name: String,          // Last path segment (e.g., "claudius")
    pub config_dirs: Vec<ConfigDir>,   // Associated config directories
    pub group: Option<String>,         // User-assigned group name
    pub sort_order: i32,               // Manual sort order within group
}

// ConfigDir: a Claude Code config directory
pub struct ConfigDir {
    pub path: String,                  // e.g., "~/.claude/" or "~/.claude-projects/"
    pub slug: String,                  // e.g., "C--Development-claudius" (project slug)
    pub is_default: bool,              // true for ~/.claude/, false for isolated
}

// SessionMeta: lightweight metadata extracted from JSONL without full parse
pub struct SessionMeta {
    pub id: String,                    // UUID from filename
    pub project_id: String,            // Owning project ID
    pub config_dir: String,            // Which config dir this session lives in
    pub file_path: String,             // Full path to the JSONL file
    pub file_size: u64,                // For lazy loading decisions
    pub modified_at: String,           // File mtime as ISO 8601
    pub first_timestamp: Option<String>,   // First message timestamp
    pub last_timestamp: Option<String>,    // Last message timestamp
    pub last_prompt: Option<String>,       // Last user prompt text (title)
    pub model: Option<String>,             // Model used
    pub git_branch: Option<String>,        // Git branch
    pub message_count: u32,                // Total line count (approximate)
    pub user_message_count: u32,           // Count of "user" type messages
    pub assistant_message_count: u32,      // Count of "assistant" type messages
    pub total_input_tokens: u64,           // Sum of input tokens
    pub total_output_tokens: u64,          // Sum of output tokens
    pub total_cost_usd: Option<f64>,       // Sum of cost (if available from completed events)
}

// SessionMessage: a parsed message from JSONL for preview display
pub struct SessionMessage {
    pub uuid: String,
    pub parent_uuid: Option<String>,
    pub message_type: SessionMessageType,
    pub timestamp: Option<String>,
    pub session_id: String,
    pub content: SessionContent,
    pub model: Option<String>,
    pub git_branch: Option<String>,
    pub is_sidechain: bool,
}

pub enum SessionMessageType {
    User,
    Assistant,
    System,
    // Other types are filtered during preview
}

pub enum SessionContent {
    Text(String),
    Blocks(Vec<SessionContentBlock>),
}

pub enum SessionContentBlock {
    Text { text: String },
    Thinking { thinking: String },
    ToolUse { id: String, name: String, input: serde_json::Value },
    ToolResult { tool_use_id: String, content: String, is_error: bool },
}

// ProjectRegistry state persisted to ~/.claudius/projects.json
pub struct ProjectRegistry {
    pub projects: Vec<ProjectEntry>,
    pub groups: Vec<GroupEntry>,
}

pub struct ProjectEntry {
    pub id: String,
    pub path: String,
    pub display_name: String,
    pub group: Option<String>,
    pub sort_order: i32,
    pub config_dirs: Vec<String>,      // config dir paths
}

pub struct GroupEntry {
    pub name: String,
    pub sort_order: i32,
    pub collapsed: bool,
}
```

**Core traits** (`core/browser/traits.rs`):

```rust
#[async_trait]
pub trait ProjectSource: Send + Sync {
    /// Discover all projects from Claude Code's data directories.
    async fn discover_projects(&self) -> Result<Vec<Project>>;

    /// List sessions for a given project (metadata only, no full parse).
    async fn list_sessions(&self, project_id: &str) -> Result<Vec<SessionMeta>>;

    /// Load full session conversation for preview display.
    async fn load_session(&self, session_id: &str, file_path: &str) -> Result<Vec<SessionMessage>>;
}

#[async_trait]
pub trait ProjectRegistry: Send + Sync {
    /// Load the project registry from persistent storage.
    async fn load(&self) -> Result<ProjectRegistryState>;

    /// Save the project registry to persistent storage.
    async fn save(&self, state: &ProjectRegistryState) -> Result<()>;

    /// Bootstrap the .claudius/ directory if it doesn't exist.
    async fn bootstrap(&self) -> Result<()>;
}
```

**Error types** (`core/browser/error.rs`):

```rust
#[derive(Debug, Error)]
pub enum BrowserError {
    #[error("project not found: {id}")]
    ProjectNotFound { id: String },

    #[error("session not found: {id}")]
    SessionNotFound { id: String },

    #[error("failed to read directory: {path}")]
    DirectoryRead { path: String, source: std::io::Error },

    #[error("failed to read file: {path}")]
    FileRead { path: String, source: std::io::Error },

    #[error("JSON parse error in {file} at line {line}")]
    JsonParse { file: String, line: usize },

    #[error("failed to write registry: {path}")]
    RegistryWrite { path: String, source: std::io::Error },

    #[error("IO error")]
    Io(#[from] std::io::Error),
}
```

### Section 2: JSONL Parser (`features/browser/jsonl_parser.rs`)

The parser handles two modes:

1. **Metadata extraction** (`extract_metadata`): Reads the file efficiently to extract `SessionMeta` without parsing every line. Strategy:
   - Read first non-empty line for `sessionId`, `timestamp`, `gitBranch`
   - Read last few lines (seek to end, read backward) for last timestamp and `last-prompt` type
   - Count lines for approximate message count
   - Scan for `assistant` messages to extract model and aggregate token usage (this requires a full scan, but we stream line-by-line and only parse relevant fields)

2. **Full session load** (`load_session`): Parses all messages for preview display. Filters out `progress`, `file-history-snapshot`, `queue-operation` types. Deduplicates assistant messages that share the same `message.id` (streaming materialization -- keeps the last/most complete version).

**Resilience:**
- `serde_json::from_str` per line, wrapped in `Result` -- skip failures with `tracing::warn!`
- All fields use `Option<T>` with `#[serde(default)]`
- Unknown `type` values are silently ignored
- Empty files return empty results, not errors

### Section 3: Project Scanner (`features/browser/scanner.rs`)

The scanner discovers projects by:

1. **Scanning `~/.claude/projects/`**: Each subdirectory is a project slug. The slug `C--Development-claudius` maps to path `C:\Development\claudius` via reverse slug conversion.

2. **Scanning `~/.claude-*/`**: Each directory is an isolated config dir. The slug `projects-sibling-project` maps to a project path by searching known projects or inferring from the slug (without drive letter, try common drives).

3. **Reverse slug mapping**: Convert `C--Development-claudius` to `C:\Development\claudius`:
   - Split on `--` to get drive letter and rest
   - Replace `-` with `\` in the path portion
   - **Ambiguity note**: hyphens in actual directory names are indistinguishable from path separators. We use `std::path::Path::exists()` to validate the reconstructed path, trying the longest match first.

4. **Config dir to project mapping**: Isolated config dirs (`~/.claude-projects-sibling-project/`) contain their own `projects/` subdirectory with session files. The project slug inside uses the SAME convention (drive + path). We read the project slugs inside and map them to our discovered projects.

### Section 4: `.claudius/` Directory Manager (`features/browser/registry.rs`)

Implements the `ProjectRegistry` trait with JSON file storage:

- **Bootstrap**: Creates `~/.claudius/` directory and initializes empty `projects.json` and `preferences.json` on first launch.
- **Load/Save**: Reads/writes `projects.json` as JSON. Uses `serde_json` with `#[serde(default)]` for forward compatibility.
- **Merging**: On background migration, newly discovered projects are merged into the existing registry. Existing projects keep their user-assigned groups and ordering. New projects get `group: None` and `sort_order: 0`.

### Section 5: Background Migration

Runs as a `tokio::spawn` task on app startup (non-blocking):

1. Bootstrap `.claudius/` if needed
2. Load existing project registry
3. Run project scanner to discover all projects and config dirs
4. Merge discoveries with existing registry (preserve user customization)
5. Save updated registry
6. Emit a Tauri event `claudius:browser:projects-updated` so the frontend can refresh

The migration does NOT block app startup. The frontend initially loads from the persisted registry. When migration completes, the event triggers a refresh.

### Section 6: Tauri Commands (`src-tauri/src/commands/browser.rs`)

Five thin commands:

```rust
// List all projects (from registry + discovery)
list_projects() -> Result<Vec<Project>, CommandError>

// List sessions for a project (metadata only)
list_sessions(project_id: String) -> Result<Vec<SessionMeta>, CommandError>

// Load full session for preview
load_session(session_id: String, file_path: String) -> Result<Vec<SessionMessage>, CommandError>

// Update project group assignment
update_project_group(project_id: String, group: Option<String>) -> Result<(), CommandError>

// Update project sort order
update_project_order(project_id: String, sort_order: i32) -> Result<(), CommandError>
```

### Section 7: Frontend Architecture

**IPC wrappers** (`src/ipc/browser.ts`):
```typescript
invokeListProjects(): Promise<Project[]>
invokeListSessions(projectId: string): Promise<SessionMeta[]>
invokeLoadSession(sessionId: string, filePath: string): Promise<SessionMessage[]>
invokeUpdateProjectGroup(projectId: string, group: string | null): Promise<void>
invokeUpdateProjectOrder(projectId: string, sortOrder: number): Promise<void>
onProjectsUpdated(callback: () => void): Promise<UnlistenFn>
```

**Pinia store** (`src/stores/useBrowserStore.ts`):

State container for the sidebar:
- `projects: Map<string, Project>` -- all discovered projects
- `sessions: Map<string, SessionMeta[]>` -- cached sessions per project ID
- `selectedSessionId: string | null` -- currently previewing session
- `selectedSessionMessages: SessionMessage[] | null` -- loaded conversation
- `expandedProjects: Set<string>` -- which projects are expanded in sidebar
- `isLoading: boolean`, `error: Error | null`

Actions: `loadProjects()`, `loadSessions(projectId)`, `selectSession(sessionId, filePath)`, `updateGroup(projectId, group)`, `updateOrder(projectId, sortOrder)`, `clearSelection()`

**Composable** (`src/composables/useSessionPreview.ts`):

Transforms `SessionMessage[]` from the backend into `ChatMessage[]` (reusing the existing chat type system) for display in the chat thread:
- Filters out non-displayable message types
- Maps `SessionContent::Text` to `TextBlock`
- Maps `SessionContentBlock::Thinking` to `ThinkingBlock`
- Maps `SessionContentBlock::ToolUse` to `ToolUseBlock`
- Maps `SessionContentBlock::ToolResult` -- attaches to matching ToolUseBlock
- Returns `{ messages: Ref<ChatMessage[]>, isLoading: Ref<boolean> }`

**Components:**

```
App.vue (modified: sidebar + main content layout)
  TheSidebar.vue (new: collapsible left panel)
    ProjectGroup.vue (new: group header + project list)
      ProjectItem.vue (new: single project with expandable sessions)
        SessionItem.vue (new: single session metadata row)
  [main content area - either active chat or session preview]
    SessionPreview.vue (new: read-only session display)
      ChatThread.vue (reused)
        ChatMessageUser.vue (reused)
        ChatMessageAssistant.vue (reused)
        ChatMessageSystem.vue (reused)
```

### Section 8: Layout Changes to App.vue

Current layout: `TheHeader` -> `ChatThread/ChatEmptyState` -> `SessionBar` -> `ChatInput`

New layout:
```
.app (flexbox row)
  TheSidebar (fixed width, resizable, collapsible)
  .app__main (flexbox column, flex: 1)
    TheHeader (existing, add sidebar toggle)
    [conditional main content]:
      - If previewing: SessionPreview
      - Else: ChatThread/ChatEmptyState + SessionBar + ChatInput
```

The sidebar is a new left panel. The main content area retains the existing chat interface when no session is selected for preview. When a session IS selected, the main area swaps to `SessionPreview.vue` (read-only, no input area).

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| **Backend: Core** | | |
| `crates/claudius-core/src/core/browser/mod.rs` | Create | Barrel exports for browser domain |
| `crates/claudius-core/src/core/browser/types.rs` | Create | Project, SessionMeta, SessionMessage, ProjectRegistry types |
| `crates/claudius-core/src/core/browser/traits.rs` | Create | ProjectSource, ProjectRegistry traits |
| `crates/claudius-core/src/core/browser/error.rs` | Create | BrowserError enum |
| `crates/claudius-core/src/core/mod.rs` | Modify | Add `pub mod browser;` and barrel re-exports |
| `crates/claudius-core/src/core/error.rs` | Modify | Add `Browser(#[from] BrowserError)` variant |
| **Backend: Features** | | |
| `crates/claudius-core/src/features/browser/mod.rs` | Create | Barrel exports for browser feature |
| `crates/claudius-core/src/features/browser/scanner.rs` | Create | Filesystem project/config dir scanner |
| `crates/claudius-core/src/features/browser/jsonl_parser.rs` | Create | JSONL metadata extraction and full session parsing |
| `crates/claudius-core/src/features/browser/registry.rs` | Create | JSON file-backed ProjectRegistry impl |
| `crates/claudius-core/src/features/mod.rs` | Modify | Add `pub mod browser;` |
| **Backend: Tauri Shell** | | |
| `src-tauri/src/commands/browser.rs` | Create | Tauri commands for project/session browsing |
| `src-tauri/src/commands/mod.rs` | Modify | Add `pub mod browser;` |
| `src-tauri/src/events/mod.rs` | Modify | Add browser event constants |
| `src-tauri/src/lib.rs` | Modify | Wire browser services, register commands, spawn migration |
| **Frontend: IPC** | | |
| `src/ipc/browser.ts` | Create | Typed IPC wrappers for browser commands |
| `src/ipc/index.ts` | Modify | Re-export browser wrappers |
| **Frontend: Types** | | |
| `src/types/browser.ts` | Create | Project, SessionMeta, SessionMessage TS types |
| `src/types/index.ts` | Modify | Re-export browser types |
| **Frontend: Store** | | |
| `src/stores/useBrowserStore.ts` | Create | Project/session browsing state |
| **Frontend: Composables** | | |
| `src/composables/useSessionPreview.ts` | Create | SessionMessage[] -> ChatMessage[] transformer |
| `src/composables/useSidebarResize.ts` | Create | Sidebar drag-to-resize logic |
| `src/composables/index.ts` | Modify | Re-export new composables |
| **Frontend: Components** | | |
| `src/components/layout/TheSidebar.vue` | Create | Sidebar panel with project tree |
| `src/components/ProjectGroup.vue` | Create | Group header with project list |
| `src/components/ProjectItem.vue` | Create | Single project, expandable to sessions |
| `src/components/SessionItem.vue` | Create | Session metadata row in sidebar |
| `src/components/SessionPreview.vue` | Create | Read-only session conversation display |
| `src/components/layout/TheHeader.vue` | Modify | Add sidebar toggle button |
| `src/App.vue` | Modify | Sidebar + main content area layout |
| `src/assets/styles/main.css` | Modify | Sidebar CSS variables |

## Data Model Changes

**New Rust domain types** in `claudius-core`:
- `core/browser/types.rs`: `Project`, `ConfigDir`, `SessionMeta`, `SessionMessage`, `SessionMessageType`, `SessionContent`, `SessionContentBlock`, `ProjectRegistryState`, `ProjectEntry`, `GroupEntry`
- All derive `Debug, Clone, Serialize, Deserialize, Type` (IPC-crossing types)

**New frontend types** in `src/types/browser.ts`:
- TypeScript equivalents of the above (hand-written, matching Rust serde output)

**New persistent file**: `~/.claudius/projects.json` -- stores project registry

## API Changes

**New Tauri commands:**
- `list_projects` -- returns all projects
- `list_sessions` -- returns session metadata for a project
- `load_session` -- returns parsed session messages
- `update_project_group` -- updates group assignment
- `update_project_order` -- updates sort order

**New Tauri events:**
- `claudius:browser:projects-updated` -- emitted when background migration completes

## Key Decisions

| # | Decision | Choice | Alternatives | Rationale |
|---|----------|--------|-------------|-----------|
| D-001 | Domain name | `browser` | `project`, `session_browser`, `discovery` | `project` conflicts with future project management. `browser` clearly communicates read-only discovery intent. |
| D-002 | Trait split | `ProjectSource` (read) + `ProjectRegistry` (read/write) | Single trait, three separate traits | Two traits cleanly separate Claude Code reading (ProjectSource) from Claudius state management (ProjectRegistry). Web portability: ProjectSource gets an API impl, ProjectRegistry gets a DB impl. |
| D-003 | JSONL deduplication | Keep last assistant message per `message.id` | Keep first, keep all | Claude Code writes multiple JSONL lines per API response (streaming materialization). The last line has the complete content and usage data. |
| D-004 | Session preview rendering | Reuse existing `ChatMessage` types + components | New dedicated types | Reusing types eliminates duplication and ensures visual consistency. The `useSessionPreview` composable bridges the format gap. |
| D-005 | Sidebar implementation | Layout singleton `TheSidebar.vue` | Drawer component, route-based | A persistent sidebar is standard for project browsers. Layout singletons follow naming conventions. |
| D-006 | Project grouping storage | `~/.claudius/projects.json` | SQLite, config.toml | JSON is simple, human-readable, and sufficient for a registry of ~50-100 projects. SQLite is premature for this data volume. |
| D-007 | Migration strategy | Non-blocking `tokio::spawn` on startup | Blocking scan, on-demand scan | Non-blocking preserves startup speed. Tauri event notifies frontend when done. |
| D-008 | Config dir slug mapping | Best-effort path reconstruction + `Path::exists()` validation | Database of known mappings, user manual mapping | Heuristic works for the common case. Edge cases (hyphenated dirs) are handled by path existence checking. |
| D-009 | Account harvesting | Deferred to Phase 1.4 | Include in this phase | Keeps scope manageable. Account data isn't needed for project/session browsing. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Slug ambiguity (hyphens in dir names vs path separators) | Med | Med | Path existence validation. Log warnings for ambiguous slugs. User can manually set display names. |
| Large session files (100MB+) slow down preview | Med | Low | Lazy loading: metadata first, full parse on demand. Stream line-by-line, never load entire file into memory. |
| Claude Code changes JSONL format | Med | Low | `serde(default)` on all fields, `Unknown` catch-all variants, version field for future migration logic. |
| Background migration races with user interactions | Low | Med | Migration writes to registry only once (at end). Frontend refreshes via event. No partial writes. |
| Many projects (100+) make sidebar slow | Low | Low | Virtual scrolling can be added later. Initial load from persisted registry is fast. |
