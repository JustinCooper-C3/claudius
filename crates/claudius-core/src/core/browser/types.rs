//! Domain types for the browser (project/session discovery and reading).
//!
//! These types cross the IPC boundary and are serialized to the frontend.
//! All derive `Serialize`, `Deserialize`, and `specta::Type` for TypeScript generation.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use specta::Type;

// ---------------------------------------------------------------------------
// Project types (discovery — returned by ProjectSource)
// ---------------------------------------------------------------------------

/// A discovered Claude Code project.
///
/// Represents a directory on disk that Claude Code has been used in,
/// with its associated configuration directories and user-assigned metadata.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Project {
    /// Unique ID — equals `canonical_path` after T-009.
    pub id: String,
    /// Canonical, normalized filesystem path used as the project's primary identity.
    /// Produced by `core::browser::path::normalize_canonical`.
    pub canonical_path: String,
    /// Raw resolved filesystem path (e.g., "C:\\Development\\claudius") for display.
    pub path: String,
    /// Human-readable display name (default: last path segment).
    pub display_name: String,
    /// All slug directories across all config dirs that resolve to this canonical path.
    /// Sorted + deduped for determinism.
    #[serde(default)]
    pub slugs: Vec<String>,
    /// Associated Claude Code configuration directories.
    pub config_dirs: Vec<ConfigDir>,
    /// User-assigned group name (None = ungrouped).
    pub group: Option<String>,
    /// Manual sort order within group (lower = higher).
    pub sort_order: i32,
}

/// A Claude Code configuration directory (discovery type).
///
/// Can be the default `~/.claude/` or an isolated `~/.claude-<slug>/`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ConfigDir {
    /// Full path to the config directory.
    pub path: String,
    /// The project slug used within this config dir's `projects/` subdirectory.
    pub project_slug: String,
    /// Whether this is the default config dir (`~/.claude/`).
    pub is_default: bool,
}

// ---------------------------------------------------------------------------
// Session types
// ---------------------------------------------------------------------------

/// Lightweight session metadata extracted from a JSONL file without full parsing.
///
/// Used for the session list in the sidebar. Full conversation content
/// is only loaded on demand via `load_session()`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SessionMeta {
    /// Session UUID (from the JSONL filename).
    pub id: String,
    /// Owning project ID.
    pub project_id: String,
    /// Which config dir this session's JSONL file lives in.
    pub config_dir: String,
    /// Full filesystem path to the JSONL file.
    pub file_path: String,
    /// File size in bytes.
    pub file_size: u64,
    /// File modification time as ISO 8601.
    pub modified_at: String,
    /// Timestamp of the first message (if parseable).
    pub first_timestamp: Option<String>,
    /// Timestamp of the last message (if parseable).
    pub last_timestamp: Option<String>,
    /// Last user prompt text (used as session title).
    pub last_prompt: Option<String>,
    /// Model used (e.g., "claude-sonnet-4-20250514").
    pub model: Option<String>,
    /// Git branch at time of session.
    pub git_branch: Option<String>,
    /// Approximate total message count (lines in file).
    pub message_count: u32,
    /// Count of user-type messages.
    pub user_message_count: u32,
    /// Count of assistant-type messages.
    pub assistant_message_count: u32,
    /// Total input tokens across all API responses.
    pub total_input_tokens: u64,
    /// Total output tokens across all API responses.
    pub total_output_tokens: u64,
    /// Total cost in USD (if available from completed events).
    pub total_cost_usd: Option<f64>,
    /// Session slug (e.g., "flickering-wibbling-toucan").
    pub slug: Option<String>,
    /// User-assigned custom title (set via /rename command).
    pub custom_title: Option<String>,
    /// Number of completed todo items (from tasks/ directory scan).
    pub todo_done_count: Option<u32>,
    /// Total number of todo items (from tasks/ directory scan).
    pub todo_total_count: Option<u32>,
    /// Subject text of the current in-progress task.
    pub todo_current_task: Option<String>,
}

/// A task file from Claude Code's `tasks/<session-id>/` directory.
/// Each task is stored as an individual JSON file named `<id>.json`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TaskFile {
    pub id: String,
    pub subject: String,
    #[serde(default)]
    pub description: String,
    pub status: String,
    #[serde(default)]
    pub blocks: Vec<String>,
    #[serde(default, rename = "blockedBy")]
    pub blocked_by: Vec<String>,
}

/// A reference to an image attachment on a session message.
///
/// `ImageRef` is the wire format for image references extracted from
/// `[Image: <path>]` tokens in historical JSONL user-message text
/// (core -> commands -> IPC -> frontend). The browser JSONL parser
/// populates [`SessionMessage::attachments`] with one `ImageRef` per
/// token, in source order.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ImageRef {
    /// Absolute path to the image file.
    pub path: String,

    /// Human-readable display name (e.g., the original filename).
    pub display_name: Option<String>,
}

/// A parsed message from a JSONL session file, ready for preview display.
///
/// This is a simplified representation of Claude Code's message format,
/// containing only the fields needed for conversation rendering.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SessionMessage {
    /// This message's UUID.
    pub uuid: String,
    /// Parent message UUID (None for the first message).
    pub parent_uuid: Option<String>,
    /// Message type discriminator.
    pub message_type: SessionMessageType,
    /// ISO 8601 timestamp.
    pub timestamp: Option<String>,
    /// Session UUID.
    pub session_id: String,
    /// Message content.
    pub content: SessionContent,
    /// Model used (assistant messages only).
    pub model: Option<String>,
    /// Git branch at time of message.
    pub git_branch: Option<String>,
    /// Whether this is a sub-agent sidechain message.
    pub is_sidechain: bool,
    /// Image attachments extracted from `[Image: <path>]` tokens in the
    /// user-message text body (or populated on a freshly-sent message
    /// before JSONL round-trip). Top-level on `SessionMessage` — NOT
    /// nested inside `SessionContent` — so it flows cleanly through the
    /// frontend regardless of content variant. `#[serde(default,
    /// skip_serializing_if = "Vec::is_empty")]` keeps historical JSONL
    /// lines deserializing and empty-attachment messages off the wire.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<ImageRef>,
}

/// Message type discriminator for session preview.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum SessionMessageType {
    User,
    Assistant,
    System,
}

/// Content of a session message.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(tag = "type", content = "data")]
pub enum SessionContent {
    /// Simple text content (user messages).
    Text(String),
    /// Structured content blocks (assistant messages).
    Blocks(Vec<SessionContentBlock>),
}

/// Individual content block within an assistant message.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(tag = "block_type")]
pub enum SessionContentBlock {
    /// Text output from the model.
    Text { text: String },
    /// Extended thinking output.
    Thinking { thinking: String },
    /// Tool invocation.
    ToolUse {
        id: String,
        name: String,
        input: serde_json::Value,
    },
    /// Tool result (correlated with a ToolUse by tool_use_id).
    ToolResult {
        tool_use_id: String,
        content: String,
        is_error: bool,
    },
}

// ---------------------------------------------------------------------------
// Paginated session loading
// ---------------------------------------------------------------------------

/// A paginated slice of session messages returned by `load_session_page`.
///
/// Contains the requested message slice alongside pagination metadata,
/// allowing the frontend to know whether more messages exist and where
/// the current slice falls within the full session.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SessionPage {
    /// The requested message slice, in chronological order.
    pub messages: Vec<SessionMessage>,
    /// Total displayable messages in the session after dedup/filter.
    pub total_count: u32,
    /// Echo of the requested offset (tail-based: 0 = newest).
    pub offset: u32,
    /// `true` if there are older messages beyond this slice.
    pub has_more: bool,
}

// ---------------------------------------------------------------------------
// Project registry v1 (persisted to ~/.claudius/projects.json)
// ---------------------------------------------------------------------------

/// Complete project registry file persisted to disk (v3 schema).
///
/// Projects are keyed by their **canonical path** (forward-slash, drive-letter
/// uppercased — see `core::browser::path::normalize_canonical`), and groups are
/// keyed by ID. The `version` field enables future schema migrations.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ProjectsFile {
    /// Schema version. Current: 3.
    #[serde(default = "default_projects_version")]
    pub version: u32,
    /// All registered projects, keyed by **canonical path** (forward-slash
    /// form). Prior to v3 this map was keyed by slug.
    #[serde(default)]
    pub projects: HashMap<String, ProjectRecord>,
    /// User-defined groups, keyed by group ID.
    #[serde(default)]
    pub groups: HashMap<String, GroupRecord>,
    /// Forward-compatibility: unknown fields preserved across read-write.
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: HashMap<String, serde_json::Value>,
}

impl Default for ProjectsFile {
    fn default() -> Self {
        Self {
            version: 3,
            projects: HashMap::new(),
            groups: HashMap::new(),
            extra: HashMap::new(),
        }
    }
}

fn default_projects_version() -> u32 {
    3
}

/// A project record in the persisted registry (v3).
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ProjectRecord {
    /// Unique project ID. In v3 this equals `canonical_path` (the same value
    /// used as the map key in `ProjectsFile.projects`). Older records carried
    /// a slug-based ID; the v2->v3 migration rewrites it to canonical path.
    pub id: String,
    /// Filesystem path (original form — may contain backslashes on Windows).
    /// Kept for legacy compatibility; prefer `canonical_path` for identity
    /// comparisons and `display_path` for rendering.
    pub path: String,
    /// Canonical forward-slash path with drive letter uppercased, used as the
    /// authoritative identity of this project. Produced by
    /// `core::browser::path::normalize_canonical`.
    #[serde(default)]
    pub canonical_path: String,
    /// All discovered slugs that resolve to this canonical path across every
    /// config dir. Populated by the v2->v3 migration and by discovery merges.
    #[serde(default)]
    pub slugs: Vec<String>,
    /// OS-native display form of the path (backslashes on Windows). Computed
    /// by `core::browser::path::display_path`.
    #[serde(default)]
    pub display_path: String,
    /// Display name.
    pub display_name: String,
    /// Reference to a group ID (None = ungrouped).
    pub group_id: Option<String>,
    /// Sort order within group.
    pub sort_order: i32,
    /// Whether this project is tracked (visible in sidebar).
    #[serde(default = "default_true")]
    pub tracked: bool,
    /// Associated config directories with structured metadata.
    pub config_dirs: Vec<ConfigDirRecord>,
    /// ISO 8601 timestamp of first discovery.
    #[serde(default = "default_timestamp")]
    pub created_at: String,
    /// ISO 8601 timestamp of last modification.
    #[serde(default = "default_timestamp")]
    pub updated_at: String,
    /// ISO 8601 timestamp of when this project was last observed by a
    /// discovery sweep. Drives the `Offline -> Stale` transition.
    #[serde(default = "default_timestamp")]
    pub last_seen_at: String,
    /// Whether the project is hidden from the sidebar.
    #[serde(default)]
    pub hidden: bool,
    /// Whether the user has archived this project (persisted; drives the
    /// `Archived` lifecycle state).
    #[serde(default)]
    pub archived: bool,
    /// Session sort preference for this project.
    #[serde(default = "default_sort_preference")]
    pub sort_preference: String,
    /// Computed at registry load time from path existence + drive presence +
    /// `last_seen_at` + `archived`. Ignored on deserialize (recomputed every
    /// load via `hydrate_state` so it tracks current filesystem reality), but
    /// IS serialized so IPC payloads carry it to the frontend. Any value that
    /// leaks to disk is harmless — the next load recomputes.
    #[serde(skip_deserializing, default)]
    pub state: ProjectState,
    /// Forward-compatibility: unknown fields preserved across read-write.
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: HashMap<String, serde_json::Value>,
}

fn default_true() -> bool {
    true
}

fn default_sort_preference() -> String {
    "recent".to_string()
}

fn default_timestamp() -> String {
    "1970-01-01T00:00:00Z".to_string()
}

/// A config directory record in persistence (v1).
///
/// Structured version of config dir paths, with metadata for account association.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ConfigDirRecord {
    /// Full path to the config directory.
    pub path: String,
    /// The project slug within this config dir's `projects/` subdirectory.
    pub project_slug: String,
    /// Whether this is the default config dir (`~/.claude/`).
    pub is_default: bool,
    /// UUID of the account associated with this config dir. Placeholder for E-1.
    pub account_uuid: Option<String>,
    /// ID of the template this config was created from. Null = blank/legacy.
    #[serde(default)]
    pub template_id: Option<String>,
}

/// A user-defined project group (v2 — icon/initials added in v2).
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct GroupRecord {
    /// Unique group ID (slug-based, e.g., "work", "personal").
    pub id: String,
    /// User-editable display name (e.g., "Work", "Personal").
    pub name: String,
    /// Sort order among groups.
    pub sort_order: i32,
    /// Whether this group is collapsed in the sidebar.
    pub collapsed: bool,
    /// Pixelarticon name (e.g., "algorithm"). None = no icon.
    #[serde(default)]
    pub icon: Option<String>,
    /// Custom 1-3 character initials (e.g., "WK"). None = auto-derived.
    #[serde(default)]
    pub initials: Option<String>,
    /// Forward-compatibility: unknown fields preserved across read-write.
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: HashMap<String, serde_json::Value>,
}

/// A bulk update request for a single project.
///
/// Used by the onboarding modal to apply multiple project changes in one batch.
/// `None` fields mean "no change" for that field.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ProjectBulkUpdate {
    /// Project ID to update.
    pub project_id: String,
    /// New display name (None = no change).
    pub display_name: Option<String>,
    /// New group ID (Some(Some("work")) = set group, Some(None) = ungroup, None = no change).
    pub group_id: Option<Option<String>>,
    /// New hidden state (None = no change).
    pub hidden: Option<bool>,
}

// ---------------------------------------------------------------------------
// Legacy v0 types (private, for migration only)
// ---------------------------------------------------------------------------

pub(crate) mod legacy {
    use serde::Deserialize;

    /// v0 project registry state.
    #[derive(Debug, Clone, Default, Deserialize)]
    pub struct LegacyRegistryState {
        #[serde(default)]
        pub projects: Vec<LegacyProjectEntry>,
        #[serde(default)]
        pub groups: Vec<LegacyGroupEntry>,
    }

    /// v0 project entry.
    #[derive(Debug, Clone, Deserialize)]
    pub struct LegacyProjectEntry {
        pub id: String,
        pub path: String,
        pub display_name: String,
        pub group: Option<String>,
        pub sort_order: i32,
        pub config_dirs: Vec<String>,
        #[serde(default)]
        pub hidden: bool,
        #[serde(default = "default_sort_preference")]
        pub sort_preference: String,
    }

    fn default_sort_preference() -> String {
        "recent".to_string()
    }

    /// v0 group entry.
    #[derive(Debug, Clone, Deserialize)]
    pub struct LegacyGroupEntry {
        pub name: String,
        pub sort_order: i32,
        pub collapsed: bool,
    }
}

/// Migrate a v0 registry to v1 format.
///
/// Conversion rules:
/// - Projects: Vec -> HashMap keyed by ID, `group` -> `group_id`, string config_dirs -> ConfigDirRecord
/// - Groups: Vec -> HashMap keyed by slugified name, adds `id` field
/// - New fields: `tracked: true`, `created_at`/`updated_at` set to `now`
pub fn migrate_v0_to_v1(v0: legacy::LegacyRegistryState) -> ProjectsFile {
    let now = chrono::Utc::now().to_rfc3339();

    // Build group name -> ID mapping and group records
    let mut groups = HashMap::new();
    let mut group_name_to_id: HashMap<String, String> = HashMap::new();

    for g in &v0.groups {
        let id = slugify_group_name(&g.name);
        group_name_to_id.insert(g.name.clone(), id.clone());
        groups.insert(
            id.clone(),
            GroupRecord {
                id: id.clone(),
                name: g.name.clone(),
                sort_order: g.sort_order,
                collapsed: g.collapsed,
                icon: None,
                initials: None,
                extra: HashMap::new(),
            },
        );
    }

    // Build project records
    let mut projects = HashMap::new();
    for p in &v0.projects {
        let group_id = p
            .group
            .as_ref()
            .and_then(|name| group_name_to_id.get(name).cloned());

        let config_dirs: Vec<ConfigDirRecord> = p
            .config_dirs
            .iter()
            .map(|path_str| ConfigDirRecord {
                path: path_str.clone(),
                project_slug: p.id.clone(),
                is_default: is_default_config_dir(path_str),
                account_uuid: None,
                template_id: None,
            })
            .collect();

        projects.insert(
            p.id.clone(),
            ProjectRecord {
                id: p.id.clone(),
                path: p.path.clone(),
                canonical_path: p.path.clone(),
                slugs: vec![p.id.clone()],
                display_path: p.path.clone(),
                display_name: p.display_name.clone(),
                group_id,
                sort_order: p.sort_order,
                tracked: true, // v0 projects were visible
                config_dirs,
                created_at: now.clone(),
                updated_at: now.clone(),
                last_seen_at: now.clone(),
                hidden: p.hidden,
                archived: false,
                sort_preference: p.sort_preference.clone(),
                state: ProjectState::default(),
                extra: HashMap::new(),
            },
        );
    }

    ProjectsFile {
        version: 1,
        projects,
        groups,
        extra: HashMap::new(),
    }
}

/// Migrate a v1 registry to v2 format.
///
/// Conversion rules:
/// - Groups gain `icon: None` and `initials: None` fields
/// - Version bumped from 1 to 2
/// - Projects and other fields are unchanged
pub fn migrate_v1_to_v2(mut file: ProjectsFile) -> ProjectsFile {
    for group in file.groups.values_mut() {
        group.icon = None;
        group.initials = None;
    }
    file.version = 2;
    file
}

/// Migrate a v2 registry to v3 format.
///
/// v2 is slug-keyed; v3 is canonical-path-keyed. Multiple v2 records may
/// collapse into a single v3 record when they share a canonical path
/// (phantom duplicates from isolated config dirs).
///
/// Rules per design Section 4:
/// - Group v2 records by `normalize_canonical(record.path)`.
/// - `id = canonical_path`, `canonical_path = canonical_path`,
///   `display_path = display_path(&canonical_path)`.
/// - `slugs` = union of v2 `id`s in the group (deduped, sorted).
/// - `config_dirs` = union deduped by `(path, project_slug)`.
/// - `created_at` = earliest in group; `updated_at` = latest; `last_seen_at`
///   = `updated_at`.
/// - User metadata merged first-non-default-wins ordered by `updated_at`
///   descending, with lexical slug as tiebreak:
///   - `display_name`: first non-empty
///   - `group_id`: first `Some(_)`
///   - `sort_preference`: first value != "recent" (the default), else "recent"
///   - `hidden`: OR across group (any hidden → true)
///   - `tracked`: OR across group (any tracked → true)
///   - `sort_order`: min across group (first if all equal)
/// - `extra`: merge HashMaps (first wins on key conflict).
/// - `archived = false`, `state = Active` (placeholder; load overwrites).
///
/// Emits `tracing::info!` for each collapsed group (>1 v2 record) with
/// `canonical_path`, merged slugs, chosen group_id, chosen display_name,
/// and `collapsed_count`.
///
/// Idempotent when re-run: running `migrate_v2_to_v3` on a v3-shaped file
/// (by treating its records as v2-shaped) yields an equivalent v3 file with
/// the same canonical-path keys and merged metadata.
pub fn migrate_v2_to_v3(v2: ProjectsFile) -> ProjectsFile {
    use crate::core::browser::path::{display_path, normalize_canonical};

    // Group v2 records by canonical path. Preserve insertion order within
    // each group by collecting into Vec, then sorting each group by
    // (updated_at desc, slug asc) for deterministic winner selection.
    let mut groups: HashMap<String, Vec<ProjectRecord>> = HashMap::new();
    for (_slug_key, record) in v2.projects.into_iter() {
        let canonical = normalize_canonical(&record.path);
        groups.entry(canonical).or_default().push(record);
    }

    let mut new_projects: HashMap<String, ProjectRecord> = HashMap::new();

    for (canonical, mut members) in groups {
        // Order: updated_at DESC, slug (id) ASC as tiebreak.
        members.sort_by(|a, b| {
            b.updated_at
                .cmp(&a.updated_at)
                .then_with(|| a.id.cmp(&b.id))
        });
        let collapsed_count = members.len();

        // Aggregate slugs (union, dedup, sorted for determinism).
        // Prefer `record.slugs` when populated (idempotent rerun on a v3-shaped
        // input); otherwise fall back to `record.id` (true v2 input where id =
        // slug). Skip ids that are themselves canonical paths — they arise from
        // v3 re-runs and must not pollute the slug set.
        let mut slugs: Vec<String> = Vec::new();
        for m in &members {
            if !m.slugs.is_empty() {
                slugs.extend(m.slugs.iter().cloned());
            } else {
                slugs.push(m.id.clone());
            }
        }
        // Drop entries that match the canonical path (v3 rerun leaves id =
        // canonical, which is not a real slug).
        slugs.retain(|s| s != &canonical);
        slugs.sort();
        slugs.dedup();

        // Aggregate config_dirs (union, dedup by (path, project_slug)).
        let mut config_dirs: Vec<ConfigDirRecord> = Vec::new();
        let mut seen_cd: std::collections::HashSet<(String, String)> =
            std::collections::HashSet::new();
        for m in &members {
            for cd in &m.config_dirs {
                let key = (cd.path.clone(), cd.project_slug.clone());
                if seen_cd.insert(key) {
                    config_dirs.push(cd.clone());
                }
            }
        }

        // Timestamps.
        let created_at = members
            .iter()
            .map(|r| r.created_at.clone())
            .min()
            .unwrap_or_else(default_timestamp);
        let updated_at = members
            .iter()
            .map(|r| r.updated_at.clone())
            .max()
            .unwrap_or_else(default_timestamp);

        // User metadata: first-non-default-wins under sort order
        // (updated_at DESC, id ASC) — which is the member order already.
        let display_name = members
            .iter()
            .map(|r| r.display_name.as_str())
            .find(|s| !s.is_empty())
            .unwrap_or_else(|| {
                members
                    .first()
                    .map(|r| r.display_name.as_str())
                    .unwrap_or("")
            })
            .to_string();

        let group_id = members.iter().find_map(|r| r.group_id.clone());

        let sort_preference = members
            .iter()
            .map(|r| r.sort_preference.clone())
            .find(|s| s != "recent")
            .unwrap_or_else(|| "recent".to_string());

        let hidden = members.iter().any(|r| r.hidden);
        let tracked = members.iter().any(|r| r.tracked);

        let sort_order = members.iter().map(|r| r.sort_order).min().unwrap_or(0);

        // Preserve first record's original path for `path` backward display.
        let original_path = members
            .first()
            .map(|r| r.path.clone())
            .unwrap_or_else(|| canonical.clone());

        // Merge extra HashMaps (first wins on conflict).
        let mut extra: HashMap<String, serde_json::Value> = HashMap::new();
        for m in &members {
            for (k, v) in &m.extra {
                extra.entry(k.clone()).or_insert_with(|| v.clone());
            }
        }

        if collapsed_count > 1 {
            tracing::info!(
                canonical_path = %canonical,
                slugs = %slugs.join(","),
                chosen_group_id = ?group_id,
                chosen_display_name = %display_name,
                collapsed_count = collapsed_count,
                "v2->v3 phantom-duplicate collapse"
            );
        }

        let v3_record = ProjectRecord {
            id: canonical.clone(),
            path: original_path,
            canonical_path: canonical.clone(),
            slugs,
            display_path: display_path(&canonical),
            display_name,
            group_id,
            sort_order,
            tracked,
            config_dirs,
            created_at,
            updated_at: updated_at.clone(),
            last_seen_at: updated_at,
            hidden,
            archived: false,
            sort_preference,
            state: ProjectState::Active,
            extra,
        };

        new_projects.insert(canonical, v3_record);
    }

    ProjectsFile {
        version: 3,
        projects: new_projects,
        groups: v2.groups,
        extra: v2.extra,
    }
}

// ---------------------------------------------------------------------------
// Project lifecycle state
// ---------------------------------------------------------------------------

/// Default staleness threshold (in days) before an unreachable project is
/// promoted from `Offline` to `Stale`. Hardcoded for now; may move to app
/// settings in a follow-up per spec `20260414-project-identity-refactor`.
pub const DEFAULT_STALE_THRESHOLD_DAYS: i64 = 30;

/// Discovery/availability lifecycle of a registered project.
///
/// Computed at registry load time from path existence, drive-root existence,
/// and `last_seen_at`. Only `Archived` is persisted — every other state is
/// recomputed on each load so it tracks current filesystem reality.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ProjectState {
    /// Canonical path exists on disk.
    #[default]
    Active,
    /// Canonical path absent. Either the drive root is unmounted, or the
    /// drive is present but the project hasn't gone stale yet.
    Offline,
    /// Drive root present but the project has been missing for at least
    /// `stale_threshold_days`.
    Stale,
    /// User dismissed the project from the sidebar. Persisted via
    /// `ProjectRecord.archived`.
    Archived,
}

/// Compute the lifecycle state of a project given its canonical path,
/// `last_seen_at` timestamp (RFC3339), a reference `now`, the stale
/// threshold in days, and the persisted `archived` flag.
///
/// Rules (evaluated in order):
/// 1. `archived` -> `Archived` (short-circuits all other checks).
/// 2. Path exists on disk -> `Active`.
/// 3. Drive root missing (e.g., `F:/` not mounted) -> `Offline`.
/// 4. Drive root present AND `now - last_seen_at >= threshold_days` -> `Stale`.
/// 5. Otherwise -> `Offline` (drive is up, path just vanished this tick;
///    don't promote to Stale until the threshold elapses).
///
/// If `last_seen_at` is not parseable as RFC3339, it is treated as "very
/// old" (far past) so the state tends toward `Stale` rather than silently
/// masking the parse error.
pub fn compute_project_state(
    canonical_path: &str,
    last_seen_at: &str,
    now: chrono::DateTime<chrono::Utc>,
    stale_threshold_days: i64,
    archived: bool,
) -> ProjectState {
    use std::path::Path;

    // Rule 1: archived short-circuit.
    if archived {
        return ProjectState::Archived;
    }

    // Rule 2: path exists -> Active.
    if Path::new(canonical_path).exists() {
        return ProjectState::Active;
    }

    // Rule 3: drive root missing -> Offline.
    if let Some(root) = crate::core::browser::path::drive_root_of(canonical_path) {
        if !Path::new(&root).exists() {
            return ProjectState::Offline;
        }
    }

    // Rules 4 / 5: drive present (or path has no discernible drive root —
    // treat as "present" so we fall through to the age check). Evaluate age.
    let parsed =
        chrono::DateTime::parse_from_rfc3339(last_seen_at).map(|dt| dt.with_timezone(&chrono::Utc));
    let last_seen = match parsed {
        Ok(dt) => dt,
        // Parse error: treat as very-old so state tends toward Stale.
        Err(_) => chrono::DateTime::<chrono::Utc>::from_timestamp(0, 0)
            .expect("epoch is a valid timestamp"),
    };

    let age = now.signed_duration_since(last_seen);
    if age >= chrono::Duration::days(stale_threshold_days) {
        ProjectState::Stale
    } else {
        ProjectState::Offline
    }
}

/// Slugify a group name into an ID.
///
/// Lowercase, spaces to hyphens, strip non-alphanumeric except hyphens.
fn slugify_group_name(name: &str) -> String {
    name.to_lowercase()
        .chars()
        .map(|c| if c == ' ' { '-' } else { c })
        .filter(|c| c.is_alphanumeric() || *c == '-')
        .collect()
}

/// Check if a config dir path is the default `~/.claude/` directory.
fn is_default_config_dir(path: &str) -> bool {
    let normalized = path.replace('\\', "/");
    normalized.ends_with("/.claude") || normalized.ends_with("/.claude/")
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_image_ref_serializes_roundtrip() {
        let r = ImageRef {
            path: "C:/tmp/foo.png".into(),
            display_name: Some("foo.png".into()),
        };
        let json = serde_json::to_string(&r).unwrap();
        let deserialized: ImageRef = serde_json::from_str(&json).unwrap();
        assert_eq!(r.path, deserialized.path);
        assert_eq!(r.display_name, deserialized.display_name);
    }

    #[test]
    fn test_image_ref_without_display_name() {
        let r = ImageRef {
            path: "/tmp/a.gif".into(),
            display_name: None,
        };
        let json = serde_json::to_value(&r).unwrap();
        assert!(json["display_name"].is_null());
    }

    #[test]
    fn test_projects_file_default() {
        let file = ProjectsFile::default();
        assert_eq!(file.version, 3);
        assert!(file.projects.is_empty());
        assert!(file.groups.is_empty());
        assert!(file.extra.is_empty());
    }

    #[test]
    fn test_projects_file_roundtrip() {
        let mut file = ProjectsFile::default();
        file.projects.insert(
            "C--test".into(),
            ProjectRecord {
                id: "C--test".into(),
                path: "C:\\test".into(),
                canonical_path: "C:/test".into(),
                slugs: vec!["C--test".into()],
                display_path: "C:\\test".into(),
                display_name: "test".into(),
                group_id: Some("work".into()),
                sort_order: 1,
                tracked: true,
                config_dirs: vec![ConfigDirRecord {
                    path: "/home/.claude".into(),
                    project_slug: "C--test".into(),
                    is_default: true,
                    account_uuid: None,
                    template_id: None,
                }],
                created_at: "2026-03-09T00:00:00Z".into(),
                updated_at: "2026-03-09T00:00:00Z".into(),
                last_seen_at: "2026-03-09T00:00:00Z".into(),
                hidden: false,
                archived: false,
                sort_preference: "recent".into(),
                state: ProjectState::default(),
                extra: HashMap::new(),
            },
        );
        file.groups.insert(
            "work".into(),
            GroupRecord {
                id: "work".into(),
                name: "Work".into(),
                sort_order: 0,
                collapsed: false,
                icon: None,
                initials: None,
                extra: HashMap::new(),
            },
        );

        let json = serde_json::to_string_pretty(&file).unwrap();
        let loaded: ProjectsFile = serde_json::from_str(&json).unwrap();

        assert_eq!(loaded.version, 3);
        assert_eq!(loaded.projects.len(), 1);
        let p = loaded.projects.get("C--test").unwrap();
        assert_eq!(p.group_id, Some("work".into()));
        assert!(p.tracked);
        assert_eq!(loaded.groups.len(), 1);
        let g = loaded.groups.get("work").unwrap();
        assert_eq!(g.name, "Work");
    }

    #[test]
    fn test_forward_compat_projects_file() {
        let json = r#"{
            "version": 1,
            "projects": {},
            "groups": {},
            "future_field": "hello",
            "another_future": 42
        }"#;
        let file: ProjectsFile = serde_json::from_str(json).unwrap();
        assert_eq!(file.version, 1);
        assert_eq!(file.extra.len(), 2);
        assert_eq!(file.extra.get("future_field").unwrap(), "hello");

        // Re-serialize and verify unknown fields survive
        let reserialized = serde_json::to_string(&file).unwrap();
        assert!(reserialized.contains("future_field"));
        assert!(reserialized.contains("another_future"));
    }

    #[test]
    fn test_forward_compat_project_record() {
        let json = r#"{
            "id": "test",
            "path": "/test",
            "display_name": "test",
            "group_id": null,
            "sort_order": 0,
            "tracked": true,
            "config_dirs": [],
            "created_at": "2026-01-01T00:00:00Z",
            "updated_at": "2026-01-01T00:00:00Z",
            "hidden": false,
            "sort_preference": "recent",
            "future_project_field": true
        }"#;
        let record: ProjectRecord = serde_json::from_str(json).unwrap();
        assert_eq!(record.extra.len(), 1);

        let reserialized = serde_json::to_string(&record).unwrap();
        assert!(reserialized.contains("future_project_field"));
    }

    #[test]
    fn test_forward_compat_group_record() {
        let json = r#"{
            "id": "work",
            "name": "Work",
            "sort_order": 0,
            "collapsed": false,
            "future_group_field": [1, 2, 3]
        }"#;
        let record: GroupRecord = serde_json::from_str(json).unwrap();
        assert_eq!(record.extra.len(), 1);

        let reserialized = serde_json::to_string(&record).unwrap();
        assert!(reserialized.contains("future_group_field"));
    }

    #[test]
    fn test_config_dir_record_roundtrip() {
        let record = ConfigDirRecord {
            path: "C:\\Users\\example\\.claude".into(),
            project_slug: "C--test".into(),
            is_default: true,
            account_uuid: Some("abc-123".into()),
            template_id: None,
        };
        let json = serde_json::to_string(&record).unwrap();
        let loaded: ConfigDirRecord = serde_json::from_str(&json).unwrap();
        assert_eq!(loaded.path, record.path);
        assert_eq!(loaded.account_uuid, Some("abc-123".into()));
    }

    #[test]
    fn test_project_bulk_update_roundtrip() {
        let update = ProjectBulkUpdate {
            project_id: "C--test".into(),
            display_name: Some("My Project".into()),
            group_id: Some(Some("work".into())),
            hidden: Some(false),
        };
        let json = serde_json::to_string(&update).unwrap();
        let deserialized: ProjectBulkUpdate = serde_json::from_str(&json).unwrap();
        assert_eq!(deserialized.project_id, "C--test");
        assert_eq!(deserialized.group_id, Some(Some("work".into())));
    }

    // -----------------------------------------------------------------------
    // Legacy v0 deserialization
    // -----------------------------------------------------------------------

    #[test]
    fn test_legacy_deserialize() {
        let json = r#"{
            "projects": [{
                "id": "C--test",
                "path": "C:\\test",
                "display_name": "test",
                "group": "Work",
                "sort_order": 5,
                "config_dirs": ["/home/.claude"],
                "hidden": true
            }],
            "groups": [{
                "name": "Work",
                "sort_order": 0,
                "collapsed": true
            }]
        }"#;
        let v0: legacy::LegacyRegistryState = serde_json::from_str(json).unwrap();
        assert_eq!(v0.projects.len(), 1);
        assert_eq!(v0.projects[0].id, "C--test");
        assert_eq!(v0.projects[0].group, Some("Work".into()));
        assert!(v0.projects[0].hidden);
        assert_eq!(v0.groups.len(), 1);
        assert_eq!(v0.groups[0].name, "Work");
    }

    // -----------------------------------------------------------------------
    // v0 -> v1 migration
    // -----------------------------------------------------------------------

    #[test]
    fn test_migrate_v0_to_v1_preserves_fields() {
        let v0 = legacy::LegacyRegistryState {
            projects: vec![legacy::LegacyProjectEntry {
                id: "C--test".into(),
                path: "C:\\test".into(),
                display_name: "My Custom Name".into(),
                group: Some("Work".into()),
                sort_order: 5,
                config_dirs: vec!["/home/.claude".into()],
                hidden: true,
                sort_preference: "branch".into(),
            }],
            groups: vec![legacy::LegacyGroupEntry {
                name: "Work".into(),
                sort_order: 0,
                collapsed: true,
            }],
        };

        let v1 = migrate_v0_to_v1(v0);

        assert_eq!(v1.version, 1);
        assert_eq!(v1.projects.len(), 1);

        let p = v1.projects.get("C--test").unwrap();
        assert_eq!(p.display_name, "My Custom Name");
        assert_eq!(p.group_id, Some("work".into()));
        assert_eq!(p.sort_order, 5);
        assert!(p.tracked); // v0 projects get tracked=true
        assert!(p.hidden);
        assert_eq!(p.sort_preference, "branch");
        assert!(!p.created_at.is_empty());
        assert!(!p.updated_at.is_empty());

        assert_eq!(v1.groups.len(), 1);
        let g = v1.groups.get("work").unwrap();
        assert_eq!(g.id, "work");
        assert_eq!(g.name, "Work");
        assert!(g.collapsed);
    }

    #[test]
    fn test_migrate_v0_group_id_mapping() {
        let v0 = legacy::LegacyRegistryState {
            projects: vec![
                legacy::LegacyProjectEntry {
                    id: "p1".into(),
                    path: "/p1".into(),
                    display_name: "p1".into(),
                    group: Some("My Cool Group".into()),
                    sort_order: 0,
                    config_dirs: vec![],
                    hidden: false,
                    sort_preference: "recent".into(),
                },
                legacy::LegacyProjectEntry {
                    id: "p2".into(),
                    path: "/p2".into(),
                    display_name: "p2".into(),
                    group: None, // ungrouped
                    sort_order: 0,
                    config_dirs: vec![],
                    hidden: false,
                    sort_preference: "recent".into(),
                },
            ],
            groups: vec![legacy::LegacyGroupEntry {
                name: "My Cool Group".into(),
                sort_order: 0,
                collapsed: false,
            }],
        };

        let v1 = migrate_v0_to_v1(v0);

        let p1 = v1.projects.get("p1").unwrap();
        assert_eq!(p1.group_id, Some("my-cool-group".into()));

        let p2 = v1.projects.get("p2").unwrap();
        assert_eq!(p2.group_id, None);

        let g = v1.groups.get("my-cool-group").unwrap();
        assert_eq!(g.name, "My Cool Group");
    }

    #[test]
    fn test_migrate_v0_config_dirs_to_records() {
        let v0 = legacy::LegacyRegistryState {
            projects: vec![legacy::LegacyProjectEntry {
                id: "C--test".into(),
                path: "C:\\test".into(),
                display_name: "test".into(),
                group: None,
                sort_order: 0,
                config_dirs: vec![
                    "C:\\Users\\example\\.claude".into(),
                    "C:\\Users\\example\\.claude-isolated".into(),
                ],
                hidden: false,
                sort_preference: "recent".into(),
            }],
            groups: vec![],
        };

        let v1 = migrate_v0_to_v1(v0);
        let p = v1.projects.get("C--test").unwrap();

        assert_eq!(p.config_dirs.len(), 2);
        assert_eq!(p.config_dirs[0].path, "C:\\Users\\example\\.claude");
        assert_eq!(p.config_dirs[0].project_slug, "C--test");
        assert!(p.config_dirs[0].is_default);
        assert!(p.config_dirs[0].account_uuid.is_none());

        assert_eq!(p.config_dirs[1].path, "C:\\Users\\example\\.claude-isolated");
        assert!(!p.config_dirs[1].is_default);
    }

    #[test]
    fn test_migrate_v0_empty() {
        let v0 = legacy::LegacyRegistryState::default();
        let v1 = migrate_v0_to_v1(v0);
        assert_eq!(v1.version, 1);
        assert!(v1.projects.is_empty());
        assert!(v1.groups.is_empty());
    }

    #[test]
    fn test_slugify_group_name() {
        assert_eq!(slugify_group_name("Work"), "work");
        assert_eq!(slugify_group_name("My Cool Group"), "my-cool-group");
        assert_eq!(slugify_group_name("SiblingProject"), "siblingproject");
        assert_eq!(slugify_group_name("test 123"), "test-123");
    }

    #[test]
    fn test_is_default_config_dir() {
        assert!(is_default_config_dir("C:\\Users\\example\\.claude"));
        assert!(is_default_config_dir("/home/user/.claude"));
        assert!(is_default_config_dir("/home/user/.claude/"));
        assert!(!is_default_config_dir(
            "C:\\Users\\example\\.claude-isolated"
        ));
        assert!(!is_default_config_dir("/home/user/.claude-abc"));
    }

    #[test]
    fn test_project_record_defaults_on_deserialize() {
        let json = r#"{
            "id": "test",
            "path": "/test",
            "display_name": "test",
            "group_id": null,
            "sort_order": 0,
            "config_dirs": []
        }"#;
        let record: ProjectRecord = serde_json::from_str(json).unwrap();
        assert!(record.tracked); // default true
        assert!(!record.hidden);
        assert_eq!(record.sort_preference, "recent");
        assert_eq!(record.created_at, "1970-01-01T00:00:00Z");
    }

    // -----------------------------------------------------------------------
    // v1 -> v2 migration
    // -----------------------------------------------------------------------

    #[test]
    fn test_migrate_v1_to_v2_sets_fields_to_none() {
        let mut v1 = ProjectsFile {
            version: 1,
            projects: HashMap::new(),
            groups: HashMap::new(),
            extra: HashMap::new(),
        };
        v1.groups.insert(
            "work".into(),
            GroupRecord {
                id: "work".into(),
                name: "Work".into(),
                sort_order: 0,
                collapsed: false,
                icon: None,
                initials: None,
                extra: HashMap::new(),
            },
        );
        v1.groups.insert(
            "personal".into(),
            GroupRecord {
                id: "personal".into(),
                name: "Personal".into(),
                sort_order: 1,
                collapsed: true,
                icon: None,
                initials: None,
                extra: HashMap::new(),
            },
        );

        let v2 = migrate_v1_to_v2(v1);

        assert_eq!(v2.version, 2);
        assert_eq!(v2.groups.len(), 2);
        for group in v2.groups.values() {
            assert!(group.icon.is_none(), "icon should be None after migration");
            assert!(
                group.initials.is_none(),
                "initials should be None after migration"
            );
        }
    }

    #[test]
    fn test_v2_roundtrip_with_icon_and_initials() {
        let mut file = ProjectsFile {
            version: 2,
            projects: HashMap::new(),
            groups: HashMap::new(),
            extra: HashMap::new(),
        };
        file.groups.insert(
            "work".into(),
            GroupRecord {
                id: "work".into(),
                name: "Work".into(),
                sort_order: 0,
                collapsed: false,
                icon: Some("algorithm".into()),
                initials: Some("WK".into()),
                extra: HashMap::new(),
            },
        );

        let json = serde_json::to_string_pretty(&file).unwrap();
        let loaded: ProjectsFile = serde_json::from_str(&json).unwrap();

        assert_eq!(loaded.version, 2);
        let g = loaded.groups.get("work").unwrap();
        assert_eq!(g.icon, Some("algorithm".into()));
        assert_eq!(g.initials, Some("WK".into()));
    }

    #[test]
    fn test_v1_json_deserializes_with_serde_default() {
        // v1 JSON has no icon or initials fields — serde(default) should fill None
        let json = r#"{
            "id": "work",
            "name": "Work",
            "sort_order": 0,
            "collapsed": false
        }"#;
        let record: GroupRecord = serde_json::from_str(json).unwrap();
        assert_eq!(record.id, "work");
        assert_eq!(record.name, "Work");
        assert!(record.icon.is_none(), "icon should default to None");
        assert!(record.initials.is_none(), "initials should default to None");
    }

    #[test]
    fn test_migrate_v1_to_v2_empty_groups() {
        let v1 = ProjectsFile {
            version: 1,
            projects: HashMap::new(),
            groups: HashMap::new(),
            extra: HashMap::new(),
        };

        let v2 = migrate_v1_to_v2(v1);
        assert_eq!(v2.version, 2);
        assert!(v2.groups.is_empty());
    }

    // -----------------------------------------------------------------------
    // ProjectState + compute_project_state
    // -----------------------------------------------------------------------

    mod state {
        use super::super::*;
        use crate::core::browser::path::drive_root_of;
        use chrono::{Duration, Utc};

        fn now() -> chrono::DateTime<Utc> {
            // Fixed reference time for deterministic tests.
            chrono::DateTime::parse_from_rfc3339("2026-04-14T12:00:00Z")
                .unwrap()
                .with_timezone(&Utc)
        }

        fn days_ago(d: i64) -> String {
            (now() - Duration::days(d)).to_rfc3339()
        }

        /// Build a canonical path whose drive root is guaranteed absent.
        ///
        /// On Windows we probe drive letters from `Z` down to find one that
        /// is not mounted. On POSIX the drive root is always `/` (present),
        /// so we skip the "missing drive root" case — it's Windows-specific.
        fn missing_drive_path() -> Option<String> {
            use std::path::Path;
            for letter in (b'A'..=b'Z').rev() {
                let root = format!("{}:/", letter as char);
                if !Path::new(&root).exists() {
                    return Some(format!("{root}nonexistent/zzz-claudius-test"));
                }
            }
            None
        }

        #[test]
        fn default_is_active() {
            assert_eq!(ProjectState::default(), ProjectState::Active);
        }

        #[test]
        fn archived_short_circuits_everything() {
            // Archived wins even if the path exists, is fresh, etc.
            let tmp = tempfile::tempdir().unwrap();
            let canonical = tmp.path().to_string_lossy().replace('\\', "/");
            let state = compute_project_state(
                &canonical,
                &now().to_rfc3339(),
                now(),
                DEFAULT_STALE_THRESHOLD_DAYS,
                true,
            );
            assert_eq!(state, ProjectState::Archived);

            // Also short-circuits for missing path / missing drive.
            let missing = missing_drive_path().unwrap_or_else(|| "/zzz-claudius".to_string());
            let state = compute_project_state(
                &missing,
                &days_ago(9999),
                now(),
                DEFAULT_STALE_THRESHOLD_DAYS,
                true,
            );
            assert_eq!(state, ProjectState::Archived);
        }

        #[test]
        fn existing_path_is_active() {
            let tmp = tempfile::tempdir().unwrap();
            let canonical = tmp.path().to_string_lossy().replace('\\', "/");
            let state = compute_project_state(
                &canonical,
                &days_ago(9999), // age irrelevant when path exists
                now(),
                DEFAULT_STALE_THRESHOLD_DAYS,
                false,
            );
            assert_eq!(state, ProjectState::Active);
        }

        #[test]
        fn missing_drive_root_is_offline_regardless_of_age() {
            // Very old last_seen_at, but drive is gone -> Offline (not Stale).
            // Windows-only: POSIX `/` is always mounted, so this invariant
            // only applies when a truly absent drive root can be synthesized.
            let Some(missing) = missing_drive_path() else {
                eprintln!("missing_drive_root_is_offline: skipped (no absent drive available)");
                return;
            };
            let state = compute_project_state(
                &missing,
                &days_ago(9999),
                now(),
                DEFAULT_STALE_THRESHOLD_DAYS,
                false,
            );
            assert_eq!(state, ProjectState::Offline);
        }

        #[test]
        fn drive_present_and_stale_age_returns_stale() {
            // Use a path on an existing drive root but below a directory that
            // is astronomically unlikely to exist. The tempdir's root gives us
            // a drive root we know is mounted.
            let tmp = tempfile::tempdir().unwrap();
            let drive_root = drive_root_of(&tmp.path().to_string_lossy().replace('\\', "/"))
                .expect("tempdir has a drive root");
            let missing = format!("{drive_root}zzz-claudius-does-not-exist/deeper/still");

            let state = compute_project_state(
                &missing,
                &days_ago(DEFAULT_STALE_THRESHOLD_DAYS),
                now(),
                DEFAULT_STALE_THRESHOLD_DAYS,
                false,
            );
            assert_eq!(state, ProjectState::Stale);
        }

        #[test]
        fn drive_present_but_fresh_returns_offline() {
            // Same mounted drive, missing path, but age < threshold -> Offline.
            let tmp = tempfile::tempdir().unwrap();
            let drive_root = drive_root_of(&tmp.path().to_string_lossy().replace('\\', "/"))
                .expect("tempdir has a drive root");
            let missing = format!("{drive_root}zzz-claudius-does-not-exist/fresh");

            let state = compute_project_state(
                &missing,
                &days_ago(1),
                now(),
                DEFAULT_STALE_THRESHOLD_DAYS,
                false,
            );
            assert_eq!(state, ProjectState::Offline);
        }

        #[test]
        fn threshold_boundary_29_days_is_offline() {
            let tmp = tempfile::tempdir().unwrap();
            let drive_root = drive_root_of(&tmp.path().to_string_lossy().replace('\\', "/"))
                .expect("tempdir has a drive root");
            let missing = format!("{drive_root}zzz-claudius-boundary-29");

            let state = compute_project_state(
                &missing,
                &days_ago(29),
                now(),
                DEFAULT_STALE_THRESHOLD_DAYS,
                false,
            );
            assert_eq!(state, ProjectState::Offline);
        }

        #[test]
        fn threshold_boundary_30_days_is_stale() {
            let tmp = tempfile::tempdir().unwrap();
            let drive_root = drive_root_of(&tmp.path().to_string_lossy().replace('\\', "/"))
                .expect("tempdir has a drive root");
            let missing = format!("{drive_root}zzz-claudius-boundary-30");

            let state = compute_project_state(
                &missing,
                &days_ago(30),
                now(),
                DEFAULT_STALE_THRESHOLD_DAYS,
                false,
            );
            assert_eq!(state, ProjectState::Stale);
        }

        #[test]
        fn unparseable_last_seen_behaves_as_very_old() {
            // Drive present, path missing, garbage timestamp -> treated as
            // epoch -> definitely past threshold -> Stale.
            let tmp = tempfile::tempdir().unwrap();
            let drive_root = drive_root_of(&tmp.path().to_string_lossy().replace('\\', "/"))
                .expect("tempdir has a drive root");
            let missing = format!("{drive_root}zzz-claudius-bad-timestamp");

            let state = compute_project_state(
                &missing,
                "not-a-real-timestamp",
                now(),
                DEFAULT_STALE_THRESHOLD_DAYS,
                false,
            );
            assert_eq!(state, ProjectState::Stale);
        }

        #[test]
        fn serde_round_trip_snake_case() {
            assert_eq!(
                serde_json::to_string(&ProjectState::Active).unwrap(),
                "\"active\""
            );
            assert_eq!(
                serde_json::to_string(&ProjectState::Offline).unwrap(),
                "\"offline\""
            );
            assert_eq!(
                serde_json::to_string(&ProjectState::Stale).unwrap(),
                "\"stale\""
            );
            assert_eq!(
                serde_json::to_string(&ProjectState::Archived).unwrap(),
                "\"archived\""
            );

            let parsed: ProjectState = serde_json::from_str("\"stale\"").unwrap();
            assert_eq!(parsed, ProjectState::Stale);
        }
    }

    #[test]
    fn test_migrate_v1_to_v2_preserves_projects() {
        let mut v1 = ProjectsFile {
            version: 1,
            projects: HashMap::new(),
            groups: HashMap::new(),
            extra: HashMap::new(),
        };
        v1.projects.insert(
            "C--test".into(),
            ProjectRecord {
                id: "C--test".into(),
                path: "C:\\test".into(),
                canonical_path: "C:/test".into(),
                slugs: vec!["C--test".into()],
                display_path: "C:\\test".into(),
                display_name: "test".into(),
                group_id: Some("work".into()),
                sort_order: 1,
                tracked: true,
                config_dirs: vec![],
                created_at: "2026-03-09T00:00:00Z".into(),
                updated_at: "2026-03-09T00:00:00Z".into(),
                last_seen_at: "2026-03-09T00:00:00Z".into(),
                hidden: false,
                archived: false,
                sort_preference: "recent".into(),
                state: ProjectState::default(),
                extra: HashMap::new(),
            },
        );

        let v2 = migrate_v1_to_v2(v1);
        assert_eq!(v2.version, 2);
        assert_eq!(v2.projects.len(), 1);
        let p = v2.projects.get("C--test").unwrap();
        assert_eq!(p.display_name, "test");
        assert_eq!(p.group_id, Some("work".into()));
    }

    // -----------------------------------------------------------------------
    // v2 -> v3 migration
    // -----------------------------------------------------------------------
    //
    // These tests intentionally use small inline builders rather than importing
    // `features/browser/test_fixtures.rs` — the `core` module boundary forbids
    // importing from `features`. The factory shape mirrors `v2_record` there.

    mod migration_v3 {
        use super::*;

        const TS_EARLY: &str = "2026-01-01T00:00:00Z";
        const TS_MID: &str = "2026-02-01T00:00:00Z";
        const TS_LATE: &str = "2026-03-01T00:00:00Z";

        /// Build a v2-shaped ProjectRecord (id = slug, path = raw path).
        fn v2_rec(slug: &str, path: &str) -> ProjectRecord {
            ProjectRecord {
                id: slug.to_string(),
                path: path.to_string(),
                canonical_path: path.to_string(),
                slugs: vec![slug.to_string()],
                display_path: path.to_string(),
                display_name: slug.to_string(),
                group_id: None,
                sort_order: 0,
                tracked: true,
                config_dirs: Vec::new(),
                created_at: TS_MID.to_string(),
                updated_at: TS_MID.to_string(),
                last_seen_at: TS_MID.to_string(),
                hidden: false,
                archived: false,
                sort_preference: "recent".to_string(),
                state: ProjectState::Active,
                extra: HashMap::new(),
            }
        }

        /// Build a v2-shaped ProjectsFile keyed by slug (record.id).
        fn v2_file(records: Vec<ProjectRecord>) -> ProjectsFile {
            let mut projects = HashMap::new();
            for r in records {
                projects.insert(r.id.clone(), r);
            }
            ProjectsFile {
                version: 2,
                projects,
                groups: HashMap::new(),
                extra: HashMap::new(),
            }
        }

        #[test]
        fn single_record_passthrough() {
            let rec = v2_rec("C--Development-claudius", "C:\\Development\\claudius");
            let v3 = migrate_v2_to_v3(v2_file(vec![rec]));

            assert_eq!(v3.version, 3);
            assert_eq!(v3.projects.len(), 1);

            let key = "C:/Development/claudius";
            let p = v3.projects.get(key).expect("keyed by canonical path");
            assert_eq!(p.id, key);
            assert_eq!(p.canonical_path, key);
            assert_eq!(p.slugs, vec!["C--Development-claudius".to_string()]);
            assert_eq!(p.last_seen_at, p.updated_at);
            assert!(!p.archived);
            assert_eq!(p.state, ProjectState::Active);
            // display_path is the native-form rendering of the canonical.
            #[cfg(windows)]
            assert_eq!(p.display_path, "C:\\Development\\claudius");
            #[cfg(not(windows))]
            assert_eq!(p.display_path, key);
        }

        #[test]
        fn two_slug_collapse_preserves_metadata_deterministically() {
            // Two v2 records, different slugs, same canonical path.
            let mut newer = v2_rec("slug-newer", "C:\\proj");
            newer.updated_at = TS_LATE.to_string();
            newer.display_name = "Newer Name".to_string();
            newer.group_id = Some("work".to_string());

            let mut older = v2_rec("slug-older", "c:/proj");
            older.updated_at = TS_EARLY.to_string();
            older.display_name = "Older Name".to_string();
            older.group_id = Some("personal".to_string());

            let v3 = migrate_v2_to_v3(v2_file(vec![older, newer]));
            assert_eq!(v3.projects.len(), 1, "phantom duplicates collapse");

            let key = "C:/proj";
            let p = v3.projects.get(key).expect("keyed by canonical path");
            // Slugs unioned + sorted.
            assert_eq!(
                p.slugs,
                vec!["slug-newer".to_string(), "slug-older".to_string()]
            );
            // Newer wins for user metadata.
            assert_eq!(p.display_name, "Newer Name");
            assert_eq!(p.group_id, Some("work".to_string()));
            // Earliest created_at, latest updated_at.
            assert_eq!(p.created_at, TS_MID);
            assert_eq!(p.updated_at, TS_LATE);
            assert_eq!(p.last_seen_at, TS_LATE);
        }

        #[test]
        fn three_way_collapse_hidden_or_group_id_latest_wins() {
            let mut a = v2_rec("slug-a", "D:\\work\\foo");
            a.updated_at = TS_LATE.to_string();
            a.group_id = Some("A".to_string());
            a.hidden = false;

            let mut b = v2_rec("slug-b", "D:/work/foo");
            b.updated_at = TS_EARLY.to_string();
            b.group_id = Some("B".to_string());
            b.hidden = true;

            let mut c = v2_rec("slug-c", "d:\\work\\foo\\");
            c.updated_at = TS_MID.to_string();
            c.group_id = None;
            c.hidden = false;

            let v3 = migrate_v2_to_v3(v2_file(vec![a, b, c]));
            assert_eq!(v3.projects.len(), 1);

            let key = "D:/work/foo";
            let p = v3.projects.get(key).unwrap();
            // group_id: latest non-None wins — "A" (from TS_LATE record).
            assert_eq!(p.group_id, Some("A".to_string()));
            // hidden OR across group — any hidden → true.
            assert!(p.hidden);
            // slugs union + sorted.
            assert_eq!(
                p.slugs,
                vec![
                    "slug-a".to_string(),
                    "slug-b".to_string(),
                    "slug-c".to_string()
                ]
            );
        }

        #[test]
        fn empty_v2_produces_empty_v3() {
            let v3 = migrate_v2_to_v3(v2_file(vec![]));
            assert_eq!(v3.version, 3);
            assert!(v3.projects.is_empty());
            assert!(v3.groups.is_empty());
        }

        #[test]
        fn idempotent_rerun() {
            let mut a = v2_rec("slug-a", "C:\\proj");
            a.updated_at = TS_LATE.to_string();
            a.display_name = "Proj".to_string();
            a.group_id = Some("work".to_string());

            let mut b = v2_rec("slug-b", "c:/proj");
            b.updated_at = TS_EARLY.to_string();

            let first = migrate_v2_to_v3(v2_file(vec![a, b]));

            // Feed v3 output (treated as v2-shaped file by the migrator) back
            // through — it should produce an equivalent v3 file.
            let rerun_input = ProjectsFile {
                version: 2,
                projects: first.projects.clone(),
                groups: first.groups.clone(),
                extra: first.extra.clone(),
            };
            let second = migrate_v2_to_v3(rerun_input);

            assert_eq!(first.projects.len(), second.projects.len());
            let key = "C:/proj";
            let p1 = first.projects.get(key).unwrap();
            let p2 = second.projects.get(key).unwrap();
            assert_eq!(p1.canonical_path, p2.canonical_path);
            assert_eq!(p1.slugs, p2.slugs);
            assert_eq!(p1.display_name, p2.display_name);
            assert_eq!(p1.group_id, p2.group_id);
            assert_eq!(p1.created_at, p2.created_at);
            assert_eq!(p1.updated_at, p2.updated_at);
            assert_eq!(p1.hidden, p2.hidden);
            assert_eq!(p1.tracked, p2.tracked);
        }

        #[test]
        fn groups_preserved_untouched() {
            let mut file = v2_file(vec![v2_rec("s", "/tmp/p")]);
            file.groups.insert(
                "work".into(),
                GroupRecord {
                    id: "work".into(),
                    name: "Work".into(),
                    sort_order: 7,
                    collapsed: true,
                    icon: Some("algorithm".into()),
                    initials: Some("WK".into()),
                    extra: HashMap::new(),
                },
            );

            let v3 = migrate_v2_to_v3(file);
            let g = v3.groups.get("work").expect("groups carry through");
            assert_eq!(g.name, "Work");
            assert_eq!(g.sort_order, 7);
            assert!(g.collapsed);
            assert_eq!(g.icon, Some("algorithm".into()));
            assert_eq!(g.initials, Some("WK".into()));
        }

        #[test]
        fn drive_letter_normalization_applied_to_key() {
            // Lowercase drive in v2 input should become uppercase in v3 key.
            let rec = v2_rec("d--work-foo", "d:\\work\\foo");
            let v3 = migrate_v2_to_v3(v2_file(vec![rec]));
            assert_eq!(v3.projects.len(), 1);
            assert!(v3.projects.contains_key("D:/work/foo"));
            assert!(!v3.projects.contains_key("d:/work/foo"));
            let p = v3.projects.get("D:/work/foo").unwrap();
            assert_eq!(p.canonical_path, "D:/work/foo");
            assert_eq!(p.id, "D:/work/foo");
        }

        #[test]
        fn config_dirs_unioned_and_deduped() {
            let mut a = v2_rec("slug-a", "C:\\p");
            a.config_dirs = vec![
                ConfigDirRecord {
                    path: "/home/.claude".into(),
                    project_slug: "slug-a".into(),
                    is_default: true,
                    account_uuid: None,
                    template_id: None,
                },
                ConfigDirRecord {
                    path: "/home/.claude-alt".into(),
                    project_slug: "slug-a".into(),
                    is_default: false,
                    account_uuid: None,
                    template_id: None,
                },
            ];
            let mut b = v2_rec("slug-b", "c:/p");
            b.config_dirs = vec![
                // Duplicate of first config_dir in a (same path+slug) — should be deduped.
                ConfigDirRecord {
                    path: "/home/.claude".into(),
                    project_slug: "slug-a".into(),
                    is_default: true,
                    account_uuid: None,
                    template_id: None,
                },
                // Unique entry from b.
                ConfigDirRecord {
                    path: "/home/.claude".into(),
                    project_slug: "slug-b".into(),
                    is_default: true,
                    account_uuid: None,
                    template_id: None,
                },
            ];

            let v3 = migrate_v2_to_v3(v2_file(vec![a, b]));
            let p = v3.projects.get("C:/p").unwrap();
            assert_eq!(
                p.config_dirs.len(),
                3,
                "three unique (path, project_slug) pairs survive dedup"
            );
        }

        #[test]
        fn sort_preference_non_default_wins() {
            let a = v2_rec("slug-a", "/tmp/p");
            let mut b = v2_rec("slug-b", "/tmp/p");
            b.sort_preference = "branch".to_string();

            let v3 = migrate_v2_to_v3(v2_file(vec![a, b]));
            let p = v3.projects.get("/tmp/p").unwrap();
            assert_eq!(p.sort_preference, "branch");
        }
    }
}
