# Tasks: Project & Session Browser

## Status Legend
- `[ ]` Pending
- `[~]` In Progress
- `[x]` Complete
- `[-]` Skipped

---

## Setup

### T-001: Create browser domain types and error enum in core
- **Status:** [x]
- **SP:** 3
- **Covers:** R-001.2, R-001.3, R-002.1-R-002.6, R-003.3-R-003.5, R-004.1-R-004.5, R-005.6, R-006.4
- **Files:** `crates/claudius-core/src/core/browser/mod.rs`, `crates/claudius-core/src/core/browser/types.rs`, `crates/claudius-core/src/core/browser/error.rs`, `crates/claudius-core/src/core/mod.rs`, `crates/claudius-core/src/core/error.rs`
- **Details:**
  - Create `core/browser/` directory with `mod.rs`, `types.rs`, `error.rs`
  - Types: `Project`, `ConfigDir`, `SessionMeta`, `SessionMessage`, `SessionMessageType`, `SessionContent`, `SessionContentBlock`, `ProjectRegistryState`, `ProjectEntry`, `GroupEntry`
  - All IPC-crossing types derive: `Debug, Clone, Serialize, Deserialize, Type`
  - `BrowserError` enum with variants: `ProjectNotFound`, `SessionNotFound`, `DirectoryRead`, `FileRead`, `JsonParse`, `RegistryWrite`, `Io`
  - `pub type Result<T> = std::result::Result<T, BrowserError>;`
  - Add `pub mod browser;` to `core/mod.rs` with barrel re-exports
  - Add `Browser(#[from] BrowserError)` variant to `ClaudiusError` in `core/error.rs`
- **Done when:**
  - `cargo check -p claudius-core` succeeds
  - All types are serializable/deserializable
  - BrowserError has proper Display/Error impls via thiserror

### T-002: Create browser traits (ProjectSource, ProjectRegistry)
- **Status:** [x]
- **SP:** 2
- **Covers:** R-001.2, R-001.7, R-002.1, R-002.7, R-003.1, R-005.1, R-005.6
- **Files:** `crates/claudius-core/src/core/browser/traits.rs`, `crates/claudius-core/src/core/browser/mod.rs`
- **Details:**
  - `ProjectSource` trait: `discover_projects()`, `list_sessions(project_id)`, `load_session(session_id, file_path)`
  - `ProjectRegistry` trait: `load()`, `save(state)`, `bootstrap()`
  - Both: `#[async_trait]`, `Send + Sync` supertraits
  - Doc comments on every method with cancellation notes
  - Add trait re-exports to barrel
- **Done when:**
  - Traits compile, barrel re-exports work
  - `cargo check -p claudius-core` succeeds

---

## Backend Implementation

### T-003: Implement JSONL parser (metadata extraction + full parse)
- **Status:** [x]
- **SP:** 5
- **Covers:** R-002.1-R-002.6, R-003.3-R-003.5, R-003.9, R-003.10, R-006.1-R-006.5
- **Files:** `crates/claudius-core/src/features/browser/mod.rs`, `crates/claudius-core/src/features/browser/jsonl_parser.rs`, `crates/claudius-core/src/features/mod.rs`
- **Details:**
  - `extract_metadata(file_path) -> Result<SessionMeta>`: Line-by-line scan extracting metadata
    - Read first line for `sessionId`, `timestamp`, `gitBranch`
    - Track `last-prompt` messages for title
    - Count user/assistant messages
    - Aggregate token usage from assistant messages with `usage` data
    - Extract model from first assistant message
    - Use file mtime for `modified_at`
  - `load_session(file_path) -> Result<Vec<SessionMessage>>`: Full parse for preview
    - Filter out `progress`, `file-history-snapshot`, `queue-operation` types
    - Deduplicate assistant messages sharing same `message.id` (keep last)
    - Parse content blocks: text, thinking, tool_use, tool_result
    - Skip sidechain messages (`isSidechain: true`)
  - Internal JSONL line types using `serde_json::Value` for flexibility
  - All parse errors are caught per-line and logged, never abort the file
  - Add `pub mod browser;` to `features/mod.rs`
  - Write unit tests: empty file, single line, corrupt lines, multi-type session, streaming dedup
- **Done when:**
  - `cargo test -p claudius-core` passes all parser tests
  - Corrupt lines are skipped with warnings
  - Empty files return empty results
  - Metadata extraction captures model, branch, timestamps, token totals, message counts, last prompt

### T-004: Implement project scanner (filesystem discovery)
- **Status:** [x]
- **SP:** 5
- **Covers:** R-001.2, R-001.7, R-005.1, R-005.4
- **Files:** `crates/claudius-core/src/features/browser/scanner.rs`
- **Details:**
  - `FsProjectSource` struct implementing `ProjectSource` trait
  - `discover_projects()`:
    - Resolve home directory cross-platform (`dirs::home_dir()`)
    - Scan `~/.claude/projects/` for subdirectories
    - Convert project slugs to filesystem paths via reverse mapping
    - Scan `~/.claude-*/` for isolated config dirs
    - Map config dir sessions to projects by reading their `projects/` subdirectories
    - Validate reconstructed paths with `Path::exists()`
  - `list_sessions(project_id)`:
    - Find all `.jsonl` files in the project's slug directory across all config dirs
    - Call `extract_metadata()` for each file
    - Sort by modified_at descending
  - `load_session(session_id, file_path)`:
    - Delegate to `jsonl_parser::load_session()`
  - Slug conversion functions: `slug_to_path()`, `path_to_slug()`
  - Add `dirs` crate to `claudius-core/Cargo.toml` dependencies
  - Write unit tests for slug conversion functions
- **Done when:**
  - Slug `C--Development-claudius` converts to `C:\Development\claudius`
  - Slug `Development-claudius` (config dir slug) handled correctly
  - `cargo test -p claudius-core` passes
  - `cargo check -p claudius-core` succeeds

### T-005: Implement project registry (`.claudius/` directory manager)
- **Status:** [x]
- **SP:** 3
- **Covers:** R-004.1-R-004.5, R-005.5, R-005.6
- **Files:** `crates/claudius-core/src/features/browser/registry.rs`
- **Details:**
  - `JsonProjectRegistry` struct implementing `ProjectRegistry` trait
  - `bootstrap()`: Create `~/.claudius/` directory, write empty `projects.json` if not exists
  - `load()`: Read and deserialize `~/.claudius/projects.json`, return empty state if file missing
  - `save(state)`: Serialize and write `~/.claudius/projects.json` atomically (write to temp, rename)
  - Merge logic: `merge_discoveries(existing, discovered) -> ProjectRegistryState`
    - New projects get default group/order
    - Existing projects keep their user customization
    - Removed projects are kept (project dir may be on disconnected drive)
  - Unit tests: bootstrap creates directory, load/save roundtrip, merge preserves groups
- **Done when:**
  - `cargo test -p claudius-core` passes
  - Bootstrap creates `.claudius/` directory
  - Load/save roundtrip preserves data
  - Merge preserves existing user customizations

### T-006: Implement background migration and Tauri commands
- **Status:** [x]
- **SP:** 5
- **Covers:** R-005.1-R-005.3, R-004.6, R-001.2
- **Files:** `src-tauri/src/commands/browser.rs`, `src-tauri/src/commands/mod.rs`, `src-tauri/src/events/mod.rs`, `src-tauri/src/lib.rs`, `crates/claudius-core/src/commands/error.rs`
- **Details:**
  - Create `commands/browser.rs` with five thin Tauri commands:
    - `list_projects`, `list_sessions`, `load_session`, `update_project_group`, `update_project_order`
    - All use `State<'_, Arc<dyn ProjectSource>>` and `State<'_, Arc<dyn ProjectRegistry>>`
    - All return `Result<T, CommandError>`
  - Add `From<BrowserError> for CommandError` impl in `commands/error.rs`
  - Add event constants to `events/mod.rs`: `BROWSER_PROJECTS_UPDATED`
  - Wire in `lib.rs`:
    - Construct `FsProjectSource` and `JsonProjectRegistry`
    - Register as managed state via `.manage()`
    - Register commands in `invoke_handler`
    - Spawn background migration in `.setup()`:
      ```rust
      tokio::spawn(async move {
          // 1. Bootstrap .claudius/
          // 2. Discover projects
          // 3. Merge with existing registry
          // 4. Save
          // 5. Emit claudius:browser:projects-updated
      });
      ```
  - `cargo check -p claudius` succeeds (Tauri crate)
- **Done when:**
  - All five commands compile and are registered
  - Background migration runs on startup (non-blocking)
  - `BrowserError -> CommandError` conversion is implemented
  - Event constant is defined

---

## Frontend Implementation

### T-007: Create frontend types and IPC wrappers
- **Status:** [x]
- **SP:** 2
- **Covers:** R-001.2, R-002.1-R-002.6, R-003.1
- **Files:** `src/types/browser.ts`, `src/types/index.ts`, `src/ipc/browser.ts`, `src/ipc/index.ts`
- **Details:**
  - `src/types/browser.ts`: TypeScript interfaces matching Rust types
    - `Project`, `ConfigDir`, `SessionMeta`, `SessionMessage`, `SessionMessageType`, `SessionContent`, `SessionContentBlock`, `ProjectRegistryState`, `GroupEntry`
  - `src/ipc/browser.ts`: Typed IPC wrappers
    - `invokeListProjects()`, `invokeListSessions(projectId)`, `invokeLoadSession(sessionId, filePath)`, `invokeUpdateProjectGroup(projectId, group)`, `invokeUpdateProjectOrder(projectId, sortOrder)`
    - `onProjectsUpdated(callback)` event listener
  - Update barrel exports in `src/types/index.ts` and `src/ipc/index.ts`
- **Done when:**
  - TypeScript types compile (`npx vue-tsc --noEmit`)
  - IPC wrappers use `typedInvoke` pattern from existing codebase

### T-008: Create useBrowserStore
- **Status:** [x]
- **SP:** 3
- **Covers:** R-001.2, R-001.4, R-002.7, R-002.8, R-003.1, R-003.7, R-004.1-R-004.5, R-007.2, R-007.3
- **Files:** `src/stores/useBrowserStore.ts`
- **Details:**
  - Setup syntax Pinia store following `docs/patterns/vue-store.ts`
  - State: `projects`, `sessions` (Map), `selectedSessionId`, `selectedSessionMessages`, `expandedProjects` (Set), `isLoadingProjects`, `isLoadingSessions`, `isLoadingPreview`, `error`
  - Computed: `sortedProjects` (grouped and ordered), `selectedProject`
  - Actions: `loadProjects()`, `loadSessions(projectId)`, `selectSession(id, filePath)`, `clearSelection()`, `toggleProject(id)`, `updateGroup(projectId, group)`, `updateOrder(projectId, sortOrder)`
  - Subscribe to `onProjectsUpdated` event to refresh on migration complete
  - Uses `createLogger('stores:useBrowserStore')`
- **Done when:**
  - Store compiles (`npx vue-tsc --noEmit`)
  - Follows store pattern (setup syntax, IPC wrappers, logger)

### T-009: Create useSessionPreview composable
- **Status:** [x]
- **SP:** 3
- **Covers:** R-003.2-R-003.6, R-003.8, R-003.9
- **Files:** `src/composables/useSessionPreview.ts`, `src/composables/index.ts`
- **Details:**
  - Transforms `SessionMessage[]` from backend into `ChatMessage[]` for the chat thread
  - Mapping rules:
    - `SessionMessageType::User` -> `ChatMessage { role: 'user', blocks: [TextBlock] }`
    - `SessionMessageType::Assistant` -> `ChatMessage { role: 'assistant', blocks: [...] }`
      - `SessionContentBlock::Text` -> `TextBlock`
      - `SessionContentBlock::Thinking` -> `ThinkingBlock`
      - `SessionContentBlock::ToolUse` -> `ToolUseBlock`
      - `SessionContentBlock::ToolResult` -> attached to matching ToolUseBlock
    - `SessionMessageType::System` -> `ChatMessage { role: 'system', blocks: [...] }`
  - Returns `{ messages: Ref<ChatMessage[]>, sessionInfo: Ref<SessionMeta | null> }`
  - Add to composables barrel export
- **Done when:**
  - Composable compiles
  - Correctly transforms backend session messages to chat messages
  - ToolResults attach to their matching ToolUseBlocks

### T-010: Create sidebar components (TheSidebar, ProjectGroup, ProjectItem, SessionItem)
- **Status:** [x]
- **SP:** 5
- **Covers:** R-001.1, R-001.3, R-001.4, R-001.5, R-001.6, R-002.1-R-002.6, R-002.8, R-004.1-R-004.3, R-004.6, R-007.6
- **Files:** `src/components/layout/TheSidebar.vue`, `src/components/ProjectGroup.vue`, `src/components/ProjectItem.vue`, `src/components/SessionItem.vue`, `src/composables/useSidebarResize.ts`
- **Details:**
  - **`TheSidebar.vue`**: Layout singleton, left panel
    - Receives projects from `useBrowserStore`
    - Groups projects by `group` field, renders `ProjectGroup` per group
    - Ungrouped projects in "Other" section
    - Resizable width via `useSidebarResize` composable (drag handle on right edge)
    - Default width: 280px, min: 200px, max: 500px
    - Collapsible via prop `isVisible`
  - **`ProjectGroup.vue`**: Group header with collapse toggle
    - Props: `name: string`, `projects: Project[]`, `collapsed: boolean`
    - Emits: `toggle-collapse`
    - Renders `ProjectItem` per project
  - **`ProjectItem.vue`**: Single project row
    - Props: `project: Project`, `isExpanded: boolean`, `sessions: SessionMeta[]`, `isLoadingSessions: boolean`
    - Click to expand -> loads sessions
    - Shows display name and session count badge
    - When expanded, renders `SessionItem` per session
    - Right-click context menu for group assignment
  - **`SessionItem.vue`**: Session metadata row
    - Props: `session: SessionMeta`
    - Shows: last prompt (truncated), timestamp, model, branch, message count
    - Click to select for preview
    - Active/selected state styling
  - **`useSidebarResize.ts`**: Drag handle logic (mousedown/mousemove/mouseup)
    - Returns `{ sidebarWidth: Ref<number>, onDragStart: (e: MouseEvent) => void }`
  - BEM naming, scoped styles, dark theme
- **Done when:**
  - All components compile
  - Sidebar renders project tree with groups
  - Projects expand to show sessions
  - Sessions display metadata (prompt, time, model, branch, count)
  - Sidebar is resizable via drag handle
  - Context menu for group assignment

### T-011: Create SessionPreview component
- **Status:** [x]
- **SP:** 3
- **Covers:** R-003.1-R-003.8, R-007.3, R-007.4, R-007.5
- **Files:** `src/components/SessionPreview.vue`
- **Details:**
  - Read-only session conversation display
  - Uses `useSessionPreview` to transform backend messages to ChatMessage[]
  - Renders via `ChatThread.vue` (reused)
  - Session metadata header at top: model, tokens, cost, branch, timestamp range
  - No ChatInput (read-only mode)
  - "Back to chat" button to clear selection and return to active chat
  - Loading state while session is being parsed
  - Error state if session fails to load
  - Scoped styles, BEM naming
- **Done when:**
  - Session preview renders conversation using existing chat components
  - Markdown rendering works in preview (same as active chat)
  - Session metadata header displays correctly
  - Back button returns to active chat

### T-012: Update App.vue layout (sidebar + main content area)
- **Status:** [x]
- **SP:** 5
- **Covers:** R-001.1, R-001.5, R-001.6, R-007.1-R-007.6
- **Files:** `src/App.vue`, `src/components/layout/TheHeader.vue`, `src/assets/styles/main.css`
- **Details:**
  - **App.vue**: Restructure layout from single-column to sidebar + main content
    - Outer flexbox row: `TheSidebar` + `.app__main`
    - `.app__main` retains the existing column layout (header, content, input)
    - Conditional rendering: if `browserStore.selectedSessionId` -> show `SessionPreview`, else show active chat
    - Sidebar visibility toggled by header button and keyboard shortcut (Ctrl+B)
    - Wire `useBrowserStore`: load projects on mount, subscribe to events
  - **TheHeader.vue**: Add sidebar toggle button (left side, before app name)
    - Emits `toggle-sidebar`
  - **main.css**: Add sidebar CSS variables
    - `--sidebar-width: 280px`
    - `--sidebar-min-width: 200px`
    - `--sidebar-max-width: 500px`
    - `--sidebar-bg: var(--color-bg-secondary)`
    - `--sidebar-border: var(--color-border)`
- **Done when:**
  - App has sidebar + main content layout
  - Sidebar toggle works (button + Ctrl+B)
  - Selecting a session shows preview, clearing returns to active chat
  - Existing chat functionality is preserved
  - Layout is responsive (sidebar collapses cleanly)

---

## Summary

**Total:** 12/12 complete | **In Progress:** 0 | **Skipped:** 0

**Estimated total effort:** 44 SP

| Phase | Tasks | SP |
|-------|-------|----|
| Setup | T-001, T-002 | 5 |
| Backend | T-003, T-004, T-005, T-006 | 18 |
| Frontend | T-007, T-008, T-009, T-010, T-011, T-012 | 21 |

---

## Dependency Graph

```
T-001 (types + errors)
  |
  +-> T-002 (traits)
  |     |
  |     +-> T-003 (JSONL parser)
  |     |     |
  |     +-> T-004 (project scanner) --+
  |     |     |                        |
  |     +-> T-005 (registry) ---------+
  |                                    |
  |              T-006 (commands + migration + wiring) <--+
  |                |
  |                v
  +-> T-007 (frontend types + IPC)
        |
        +-> T-008 (browser store)
        |     |
        +-> T-009 (session preview composable)
        |     |
        +-> T-010 (sidebar components) --+
        |                                |
        +-> T-011 (session preview) ----+
                                        |
                T-012 (App.vue layout) <-+
```

---

## Requirement Coverage Matrix

| Requirement | Description | Task(s) |
|-------------|-------------|---------|
| R-001.1 | Collapsible sidebar panel | T-010, T-012 |
| R-001.2 | Sidebar lists discovered projects | T-001, T-002, T-004, T-006, T-007, T-010 |
| R-001.3 | Project display name from path | T-001, T-010 |
| R-001.4 | Projects expandable to show sessions | T-010, T-008 |
| R-001.5 | Sidebar resizable with drag handle | T-010, T-012 |
| R-001.6 | Sidebar collapsible/hidden | T-010, T-012 |
| R-001.7 | Isolated config dirs scanned | T-002, T-004 |
| R-002.1 | Sessions in reverse chronological order | T-001, T-003, T-008 |
| R-002.2 | Last user prompt as title | T-003, T-010 |
| R-002.3 | Last activity timestamp | T-003, T-010 |
| R-002.4 | Model used | T-003, T-010 |
| R-002.5 | Git branch | T-003, T-010 |
| R-002.6 | Message count | T-003, T-010 |
| R-002.7 | Lazy session loading | T-002, T-008 |
| R-002.8 | Loading indicator | T-008, T-010 |
| R-003.1 | Click session to load preview | T-002, T-007, T-008, T-011 |
| R-003.2 | Reuses existing chat components | T-009, T-011 |
| R-003.3 | User messages display prompt text | T-001, T-003, T-009 |
| R-003.4 | Assistant messages with markdown | T-009, T-011 |
| R-003.5 | Thinking/tool blocks as collapsible details | T-001, T-003, T-009, T-011 |
| R-003.6 | Read-only, no input area | T-011 |
| R-003.7 | Loading indicator during parse | T-008, T-011 |
| R-003.8 | Session metadata at top of preview | T-011 |
| R-003.9 | Progress/file-history filtered out | T-003 |
| R-003.10 | Corrupt lines skipped with warning | T-003 |
| R-004.1 | Projects assignable to groups | T-001, T-005, T-008, T-010 |
| R-004.2 | Groups as collapsible section headers | T-010 |
| R-004.3 | Ungrouped projects in "Other" section | T-010 |
| R-004.4 | Manual reordering within group | T-008 |
| R-004.5 | Group/ordering persists across restarts | T-005, T-006 |
| R-004.6 | Context menu for group assignment | T-006, T-010 |
| R-005.1 | Background scan on launch | T-004, T-006 |
| R-005.2 | Scan is non-blocking | T-006 |
| R-005.3 | New projects added as found | T-006 |
| R-005.4 | Config dir slug to project slug mapping | T-004 |
| R-005.5 | `.claudius/` created on first launch | T-005, T-006 |
| R-005.6 | Registry persisted to projects.json | T-001, T-005, T-006 |
| R-006.1 | Line-by-line JSONL processing | T-003 |
| R-006.2 | Bad lines skipped with warning | T-003 |
| R-006.3 | Efficient metadata extraction | T-003 |
| R-006.4 | Unknown message types ignored | T-001, T-003 |
| R-006.5 | Empty files handled | T-003 |
| R-007.1 | Sidebar + main content layout | T-012 |
| R-007.2 | No selection = active chat | T-008, T-012 |
| R-007.3 | Selection = session preview | T-008, T-011, T-012 |
| R-007.4 | Visual indicator for mode | T-011, T-012 |
| R-007.5 | Back button returns to chat | T-011, T-012 |
| R-007.6 | Sidebar state persists across mode switches | T-010, T-012 |

**Coverage:** 47/47 requirements covered.
