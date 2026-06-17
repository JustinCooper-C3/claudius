// ---------------------------------------------------------------------------
// Browser domain types — hand-written to match Rust types in
// core/browser/types.rs. Specta export pipeline not yet stable.
// ---------------------------------------------------------------------------

/**
 * Reference to an image attachment in a historical transcript.
 *
 * Matches Rust `ImageRef` in `core/browser/types.rs`: the wire format for
 * image references extracted from `[Image: <path>]` tokens in historical
 * JSONL session files.
 */
export interface ImageRef {
  /** Absolute path to the image file. */
  path: string
  /** Human-readable display name (e.g., the original filename). */
  display_name: string | null
}

/** A discovered Claude Code project (discovery type, not persistence). */
export interface Project {
  id: string
  path: string
  display_name: string
  config_dirs: ConfigDir[]
  group: string | null
  sort_order: number
}

/** A Claude Code configuration directory (discovery type). */
export interface ConfigDir {
  path: string
  project_slug: string
  is_default: boolean
}

/** Lightweight session metadata extracted from a JSONL file. */
export interface SessionMeta {
  id: string
  project_id: string
  config_dir: string
  file_path: string
  file_size: number
  modified_at: string
  first_timestamp: string | null
  last_timestamp: string | null
  last_prompt: string | null
  model: string | null
  git_branch: string | null
  message_count: number
  user_message_count: number
  assistant_message_count: number
  total_input_tokens: number
  total_output_tokens: number
  total_cost_usd: number | null
  slug: string | null
  custom_title: string | null
  todo_done_count: number | null
  todo_total_count: number | null
  todo_current_task: string | null
}

/** A parsed message from a JSONL session file, ready for preview. */
export interface SessionMessage {
  uuid: string
  parent_uuid: string | null
  message_type: SessionMessageType
  timestamp: string | null
  session_id: string
  content: SessionContent
  model: string | null
  git_branch: string | null
  is_sidechain: boolean
  /** Image attachments parsed from @path mentions or JSONL attachment entries. */
  attachments?: ImageRef[]
}

/** Message type discriminator. */
export type SessionMessageType = 'user' | 'assistant' | 'system'

/**
 * Content of a session message.
 *
 * Discriminated union matching Rust's `#[serde(tag = "type", content = "data")]`.
 */
export type SessionContent = SessionContentText | SessionContentBlocks

export interface SessionContentText {
  type: 'Text'
  data: string
}

export interface SessionContentBlocks {
  type: 'Blocks'
  data: SessionContentBlock[]
}

/**
 * Content block discriminated union.
 *
 * Matches Rust's `#[serde(tag = "block_type")]`.
 */
export type SessionContentBlock =
  | SessionTextBlock
  | SessionThinkingBlock
  | SessionToolUseBlock
  | SessionToolResultBlock

export interface SessionTextBlock {
  block_type: 'Text'
  text: string
}

export interface SessionThinkingBlock {
  block_type: 'Thinking'
  thinking: string
}

export interface SessionToolUseBlock {
  block_type: 'ToolUse'
  id: string
  name: string
  input: unknown
}

export interface SessionToolResultBlock {
  block_type: 'ToolResult'
  tool_use_id: string
  content: string
  is_error: boolean
}

// ---------------------------------------------------------------------------
// Paginated session loading
// ---------------------------------------------------------------------------

/** A paginated slice of session messages returned by `load_session_page`. */
export interface SessionPage {
  /** The requested message slice, in chronological order. */
  messages: SessionMessage[]
  /** Total displayable messages in the session after dedup/filter. */
  total_count: number
  /** Echo of the requested offset (tail-based: 0 = newest). */
  offset: number
  /** `true` if there are older messages beyond this slice. */
  has_more: boolean
}

// ---------------------------------------------------------------------------
// Project registry v3 (persisted to ~/.claudius/projects.json)
// ---------------------------------------------------------------------------

/**
 * Discovery/availability lifecycle of a registered project.
 *
 * Computed at registry load time from path existence, drive-root existence,
 * and `last_seen_at`. Only `archived` is persisted — every other state is
 * recomputed on each load so it tracks current filesystem reality.
 */
export type ProjectState = 'active' | 'offline' | 'stale' | 'archived'

/** Complete project registry file (v3 schema). Keyed by canonical path. */
export interface ProjectsFile {
  version: number
  projects: Record<string, ProjectRecord>
  groups: Record<string, GroupRecord>
}

/** A project record in the persisted registry (v3). */
export interface ProjectRecord {
  /** Unique project ID. In v3 equals `canonical_path`. */
  id: string
  /** Original filesystem path (may contain backslashes on Windows). */
  path: string
  /** Canonical forward-slash path with drive letter uppercased. Authoritative identity. */
  canonical_path: string
  /** All discovered slugs that resolve to this canonical path. */
  slugs: string[]
  /** OS-native display form of the path (backslashes on Windows). */
  display_path: string
  display_name: string
  group_id: string | null
  sort_order: number
  tracked: boolean
  config_dirs: ConfigDirRecord[]
  created_at: string
  updated_at: string
  /** ISO 8601 timestamp of when this project was last observed by a discovery sweep. */
  last_seen_at: string
  hidden: boolean
  /** Whether the user has archived this project. Drives the `archived` lifecycle state. */
  archived: boolean
  sort_preference: string
  /** Computed lifecycle state. Never persisted — recomputed on every load. */
  state: ProjectState
}

/** A config directory record in persistence (v1). */
export interface ConfigDirRecord {
  path: string
  project_slug: string
  is_default: boolean
  account_uuid: string | null
  template_id: string | null
}

/** A user-defined project group (v2). */
export interface GroupRecord {
  id: string
  name: string
  sort_order: number
  collapsed: boolean
  icon: string | null
  initials: string | null
}

/** A bulk update request for a single project. */
export interface ProjectBulkUpdate {
  project_id: string
  display_name: string | null
  group_id: string | null | undefined
  hidden: boolean | null
}
