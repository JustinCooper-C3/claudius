//! Tauri commands for the project & session browser subsystem.
//!
//! Thin handlers that bridge the frontend to `ProjectSource` and
//! `ProjectRegistry` traits. All commands follow the pattern:
//! extract inputs -> call trait method -> return result.

use std::collections::HashMap;
use std::sync::Arc;

use tauri::State;
use tracing::{info, instrument, warn};

use claudius_core::commands::CommandError;
use claudius_core::core::browser::{
    BrowserError, GroupRecord, ProjectBulkUpdate, ProjectRecord, ProjectRegistry, ProjectSource,
    ProjectsFile, SessionMessage, SessionMeta, SessionPage, TaskFile,
};
use claudius_core::features::browser::registry::{
    delete_project as registry_delete_project, list_stale_projects as registry_list_stale_projects,
    relocate_project as registry_relocate_project, set_archived as registry_set_archived,
};

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// List all discovered projects.
///
/// Returns the project registry file including version, projects map, and groups map.
#[instrument(name = "cmd::list_projects", skip(registry))]
#[tauri::command]
#[specta::specta]
pub async fn list_projects(
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<ProjectsFile, CommandError> {
    let state = registry.load().await.map_err(|e| {
        warn!(error = %e, "list_projects failed");
        CommandError::from(e)
    })?;

    info!(count = state.projects.len(), "listed projects");
    Ok(state)
}

/// List sessions for a specific project.
///
/// Scans all config directories for JSONL session files belonging to
/// the given project slug and returns metadata sorted by most recent first.
#[instrument(name = "cmd::list_sessions", skip(source, registry), fields(%project_id))]
#[tauri::command]
#[specta::specta]
pub async fn list_sessions(
    project_id: String,
    source: State<'_, Arc<dyn ProjectSource>>,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<Vec<SessionMeta>, CommandError> {
    // Load the registry to resolve the project's slugs + config_dirs. v3
    // `project_id` equals the `canonical_path`; it's also the key into
    // `ProjectsFile.projects`.
    let state = registry.load().await.map_err(|e| {
        warn!(error = %e, %project_id, "list_sessions: registry load failed");
        CommandError::from(e)
    })?;

    let Some(record) = state.projects.get(&project_id) else {
        warn!(%project_id, "list_sessions: unknown project id");
        return Err(CommandError::from(BrowserError::ProjectNotFound {
            id: project_id,
        }));
    };

    let canonical_path = if record.canonical_path.is_empty() {
        record.id.clone()
    } else {
        record.canonical_path.clone()
    };

    let sessions = source
        .list_sessions(&canonical_path, &record.slugs, &record.config_dirs)
        .await
        .map_err(|e| {
            warn!(error = %e, %project_id, "list_sessions failed");
            CommandError::from(e)
        })?;

    info!(%project_id, count = sessions.len(), "listed sessions");
    Ok(sessions)
}

/// Load a full session for preview.
///
/// Parses the JSONL file and returns all displayable messages with
/// deduplication and content block extraction.
#[instrument(name = "cmd::load_session", skip(source), fields(%session_id, %file_path))]
#[tauri::command]
#[specta::specta]
pub async fn load_session(
    session_id: String,
    file_path: String,
    source: State<'_, Arc<dyn ProjectSource>>,
) -> Result<Vec<SessionMessage>, CommandError> {
    let messages = source
        .load_session(&session_id, &file_path)
        .await
        .map_err(|e| {
            warn!(error = %e, %session_id, "load_session failed");
            CommandError::from(e)
        })?;

    info!(%session_id, count = messages.len(), "loaded session");
    Ok(messages)
}

/// Load a paginated slice of a session for preview.
///
/// Uses tail-based pagination: `offset=0` returns the newest messages.
/// When both `offset` and `limit` are `None`, returns all messages.
#[instrument(name = "cmd::load_session_page", skip(source), fields(%session_id, %file_path))]
#[tauri::command]
#[specta::specta]
pub async fn load_session_page(
    session_id: String,
    file_path: String,
    offset: Option<u32>,
    limit: Option<u32>,
    source: State<'_, Arc<dyn ProjectSource>>,
) -> Result<SessionPage, CommandError> {
    let page = source
        .load_session_page(&session_id, &file_path, offset, limit)
        .await
        .map_err(|e| {
            warn!(error = %e, %session_id, "load_session_page failed");
            CommandError::from(e)
        })?;

    info!(
        %session_id,
        offset = page.offset,
        count = page.messages.len(),
        total = page.total_count,
        has_more = page.has_more,
        "loaded session page"
    );
    Ok(page)
}

/// Update a project's group assignment.
///
/// Loads the registry, finds the project, updates its group_id, and saves.
#[instrument(name = "cmd::update_project_group", skip(registry), fields(%project_id))]
#[tauri::command]
#[specta::specta]
pub async fn update_project_group(
    project_id: String,
    group_id: Option<String>,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, "update_project_group: load failed");
        CommandError::from(e)
    })?;

    let project = state
        .projects
        .get_mut(&project_id)
        .ok_or_else(|| CommandError {
            code: "PROJECT_NOT_FOUND".into(),
            message: format!("project not found: {project_id}"),
            details: Some(serde_json::json!({ "project_id": project_id })),
        })?;

    project.group_id = group_id.clone();

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, "update_project_group: save failed");
        CommandError::from(e)
    })?;

    info!(%project_id, ?group_id, "updated project group");
    Ok(())
}

/// Update a project's sort order within its group.
#[instrument(name = "cmd::update_project_order", skip(registry), fields(%project_id, sort_order))]
#[tauri::command]
#[specta::specta]
pub async fn update_project_order(
    project_id: String,
    sort_order: i32,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, "update_project_order: load failed");
        CommandError::from(e)
    })?;

    let project = state
        .projects
        .get_mut(&project_id)
        .ok_or_else(|| CommandError {
            code: "PROJECT_NOT_FOUND".into(),
            message: format!("project not found: {project_id}"),
            details: Some(serde_json::json!({ "project_id": project_id })),
        })?;

    project.sort_order = sort_order;

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, "update_project_order: save failed");
        CommandError::from(e)
    })?;

    info!(%project_id, sort_order, "updated project sort order");
    Ok(())
}

// ---------------------------------------------------------------------------
// Group CRUD commands
// ---------------------------------------------------------------------------

/// Create a new project group.
///
/// Generates a unique ID from the slugified name. Returns the created group record.
#[instrument(name = "cmd::create_group", skip(registry), fields(%name))]
#[tauri::command]
#[specta::specta]
pub async fn create_group(
    name: String,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<GroupRecord, CommandError> {
    if name.trim().is_empty() {
        return Err(CommandError::from(BrowserError::InvalidInput {
            message: "group name cannot be empty".into(),
        }));
    }

    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, "create_group: load failed");
        CommandError::from(e)
    })?;

    // Check for duplicate name
    if state.groups.values().any(|g| g.name == name) {
        return Err(CommandError::from(BrowserError::GroupAlreadyExists {
            name: name.clone(),
        }));
    }

    // Generate ID from slugified name, ensuring uniqueness
    let base_id = slugify_for_group_id(&name);
    let id = if state.groups.contains_key(&base_id) {
        // Append a suffix if the slug collides
        let mut suffix = 2;
        loop {
            let candidate = format!("{}-{}", base_id, suffix);
            if !state.groups.contains_key(&candidate) {
                break candidate;
            }
            suffix += 1;
        }
    } else {
        base_id
    };

    let max_order = state
        .groups
        .values()
        .map(|g| g.sort_order)
        .max()
        .unwrap_or(-1);
    let group = GroupRecord {
        id: id.clone(),
        name: name.clone(),
        sort_order: max_order + 1,
        collapsed: false,
        icon: None,
        initials: None,
        extra: HashMap::new(),
    };

    state.groups.insert(id, group.clone());

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, "create_group: save failed");
        CommandError::from(e)
    })?;

    info!(%name, "created group");
    Ok(group)
}

/// Update a group's visual appearance (icon and/or custom initials).
///
/// Sets the badge icon (pixelarticon name) and custom initials for a group.
/// Initials are trimmed, uppercased, and validated to 1-3 characters.
/// Pass `None` for either field to clear it.
#[instrument(name = "cmd::update_group_appearance", skip(registry), fields(%group_id))]
#[tauri::command]
#[specta::specta]
pub async fn update_group_appearance(
    group_id: String,
    icon: Option<String>,
    initials: Option<String>,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    // Validate and normalize initials
    let initials = match initials {
        Some(raw) => {
            let trimmed = raw.trim().to_uppercase();
            if trimmed.is_empty() {
                None
            } else if trimmed.chars().count() > 3 {
                return Err(CommandError::from(BrowserError::InvalidInput {
                    message: format!(
                        "initials must be 1-3 characters, got {}",
                        trimmed.chars().count()
                    ),
                }));
            } else {
                Some(trimmed)
            }
        }
        None => None,
    };

    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, "update_group_appearance: load failed");
        CommandError::from(e)
    })?;

    let group = state.groups.get_mut(&group_id).ok_or_else(|| {
        CommandError::from(BrowserError::GroupNotFound {
            name: group_id.clone(),
        })
    })?;

    group.icon = icon.clone();
    group.initials = initials.clone();

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, "update_group_appearance: save failed");
        CommandError::from(e)
    })?;

    info!(%group_id, ?icon, ?initials, "updated group appearance");
    Ok(())
}

/// Rename a project group.
///
/// Takes the group ID and new name. The ID remains stable.
#[instrument(name = "cmd::rename_group", skip(registry), fields(%group_id, %new_name))]
#[tauri::command]
#[specta::specta]
pub async fn rename_group(
    group_id: String,
    new_name: String,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    if new_name.trim().is_empty() {
        return Err(CommandError::from(BrowserError::InvalidInput {
            message: "group name cannot be empty".into(),
        }));
    }

    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, "rename_group: load failed");
        CommandError::from(e)
    })?;

    // Check the group exists
    if !state.groups.contains_key(&group_id) {
        return Err(CommandError::from(BrowserError::GroupNotFound {
            name: group_id.clone(),
        }));
    }

    // Check for duplicate name (different group with same name)
    if state
        .groups
        .values()
        .any(|g| g.name == new_name && g.id != group_id)
    {
        return Err(CommandError::from(BrowserError::GroupAlreadyExists {
            name: new_name.clone(),
        }));
    }

    // Safe to unwrap: we checked contains_key above
    let group = state.groups.get_mut(&group_id).unwrap();
    group.name = new_name.clone();
    // Note: project group_id references are stable (they point to the ID, not the name)

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, "rename_group: save failed");
        CommandError::from(e)
    })?;

    info!(%group_id, %new_name, "renamed group");
    Ok(())
}

/// Delete a project group.
///
/// All projects in the group are moved to ungrouped (group_id = None).
#[instrument(name = "cmd::delete_group", skip(registry), fields(%group_id))]
#[tauri::command]
#[specta::specta]
pub async fn delete_group(
    group_id: String,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, "delete_group: load failed");
        CommandError::from(e)
    })?;

    if state.groups.remove(&group_id).is_none() {
        return Err(CommandError::from(BrowserError::GroupNotFound {
            name: group_id.clone(),
        }));
    }

    // Ungroup all projects that were in the deleted group
    for project in state.projects.values_mut() {
        if project.group_id.as_deref() == Some(&group_id) {
            project.group_id = None;
        }
    }

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, "delete_group: save failed");
        CommandError::from(e)
    })?;

    info!(%group_id, "deleted group");
    Ok(())
}

// ---------------------------------------------------------------------------
// Project update commands
// ---------------------------------------------------------------------------

/// Rename a project's display name.
///
/// Pass an empty string to revert to the default name (last path segment).
#[instrument(name = "cmd::rename_project", skip(registry), fields(%project_id))]
#[tauri::command]
#[specta::specta]
pub async fn rename_project(
    project_id: String,
    display_name: String,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, "rename_project: load failed");
        CommandError::from(e)
    })?;

    let project = state
        .projects
        .get_mut(&project_id)
        .ok_or_else(|| CommandError {
            code: "PROJECT_NOT_FOUND".into(),
            message: format!("project not found: {project_id}"),
            details: Some(serde_json::json!({ "project_id": project_id })),
        })?;

    if display_name.trim().is_empty() {
        // Revert to default: last path segment
        project.display_name = project
            .path
            .rsplit(['/', '\\'])
            .find(|s| !s.is_empty())
            .unwrap_or(&project.path)
            .to_string();
    } else {
        project.display_name = display_name.clone();
    }

    let final_name = project.display_name.clone();

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, "rename_project: save failed");
        CommandError::from(e)
    })?;

    info!(%project_id, display_name = %final_name, "renamed project");
    Ok(())
}

/// Toggle a project's hidden state.
#[instrument(name = "cmd::hide_project", skip(registry), fields(%project_id, hidden))]
#[tauri::command]
#[specta::specta]
pub async fn hide_project(
    project_id: String,
    hidden: bool,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, "hide_project: load failed");
        CommandError::from(e)
    })?;

    let project = state
        .projects
        .get_mut(&project_id)
        .ok_or_else(|| CommandError {
            code: "PROJECT_NOT_FOUND".into(),
            message: format!("project not found: {project_id}"),
            details: Some(serde_json::json!({ "project_id": project_id })),
        })?;

    project.hidden = hidden;

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, "hide_project: save failed");
        CommandError::from(e)
    })?;

    info!(%project_id, hidden, "updated project hidden state");
    Ok(())
}

/// Archive a project — sets `archived = true` on the matching record.
///
/// Archived records stay in the registry (and on disk) but are excluded from
/// the default sidebar view. The command never touches `~/.claude/` (ADR-010).
#[instrument(name = "cmd::archive_project", skip(registry), fields(%project_id))]
#[tauri::command]
#[specta::specta]
pub async fn archive_project(
    project_id: String,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, %project_id, "archive_project: load failed");
        CommandError::from(e)
    })?;

    registry_set_archived(&mut state, &project_id, true).map_err(|e| {
        warn!(error = %e, %project_id, "archive_project: set_archived failed");
        CommandError::from(e)
    })?;

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, %project_id, "archive_project: save failed");
        CommandError::from(e)
    })?;

    info!(project_id = %project_id, "archived project");
    Ok(())
}

/// Restore an archived project — sets `archived = false` on the matching record.
#[instrument(name = "cmd::restore_project", skip(registry), fields(%project_id))]
#[tauri::command]
#[specta::specta]
pub async fn restore_project(
    project_id: String,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, %project_id, "restore_project: load failed");
        CommandError::from(e)
    })?;

    registry_set_archived(&mut state, &project_id, false).map_err(|e| {
        warn!(error = %e, %project_id, "restore_project: set_archived failed");
        CommandError::from(e)
    })?;

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, %project_id, "restore_project: save failed");
        CommandError::from(e)
    })?;

    info!(project_id = %project_id, "restored project");
    Ok(())
}

/// Delete a project from the registry entirely.
///
/// Per ADR-010, this only removes the Claudius-owned registry entry — it
/// never touches `~/.claude/` data. The project may reappear on the next
/// discovery pass if the underlying directory still contains JSONL sessions.
#[instrument(name = "cmd::delete_project", skip(registry), fields(%project_id))]
#[tauri::command]
#[specta::specta]
pub async fn delete_project(
    project_id: String,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, %project_id, "delete_project: load failed");
        CommandError::from(e)
    })?;

    registry_delete_project(&mut state, &project_id).map_err(|e| {
        warn!(error = %e, %project_id, "delete_project: delete failed");
        CommandError::from(e)
    })?;

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, %project_id, "delete_project: save failed");
        CommandError::from(e)
    })?;

    info!(project_id = %project_id, "deleted project");
    Ok(())
}

/// Relocate a project — transfer metadata + identity pointers from an
/// old (now-Offline / Stale) record into a new canonical-path record.
///
/// Must only be invoked after explicit user confirmation (per R-003.3).
/// The old record is archived rather than deleted so the user can inspect
/// or restore it later. Returns `PROJECT_NOT_FOUND` if either id is missing.
#[instrument(name = "cmd::relocate_project", skip(registry), fields(%old_project_id, %new_project_id))]
#[tauri::command]
#[specta::specta]
pub async fn relocate_project(
    old_project_id: String,
    new_project_id: String,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, %old_project_id, %new_project_id, "relocate_project: load failed");
        CommandError::from(e)
    })?;

    registry_relocate_project(&mut state, &old_project_id, &new_project_id).map_err(|e| {
        warn!(
            error = %e,
            %old_project_id,
            %new_project_id,
            "relocate_project: helper failed"
        );
        CommandError::from(e)
    })?;

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, %old_project_id, %new_project_id, "relocate_project: save failed");
        CommandError::from(e)
    })?;

    info!(%old_project_id, %new_project_id, "relocated project");
    Ok(())
}

/// List every project currently in the `Stale` lifecycle state.
///
/// Used by the cleanup modal (T-017). Ordered by `last_seen_at` ascending
/// (oldest first) for deterministic UI rendering. Active, Offline, and
/// Archived records are excluded per R-005.3.
#[instrument(name = "cmd::list_stale_projects", skip(registry))]
#[tauri::command]
#[specta::specta]
pub async fn list_stale_projects(
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<Vec<ProjectRecord>, CommandError> {
    let state = registry.load().await.map_err(|e| {
        warn!(error = %e, "list_stale_projects: load failed");
        CommandError::from(e)
    })?;

    // Helper returns borrowed refs; clone across the IPC boundary.
    let stale: Vec<ProjectRecord> = registry_list_stale_projects(&state)
        .into_iter()
        .cloned()
        .collect();

    info!(count = stale.len(), "listed stale projects");
    Ok(stale)
}

/// Bulk update multiple projects at once.
///
/// Used by the onboarding modal to apply batch changes. Each update
/// specifies optional field changes; `None` fields are left unchanged.
/// Missing project IDs are silently skipped with a warning.
#[instrument(name = "cmd::bulk_update_projects", skip(registry, updates))]
#[tauri::command]
#[specta::specta]
pub async fn bulk_update_projects(
    updates: Vec<ProjectBulkUpdate>,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, "bulk_update_projects: load failed");
        CommandError::from(e)
    })?;

    let update_count = updates.len();

    for update in &updates {
        let Some(project) = state.projects.get_mut(&update.project_id) else {
            warn!(project_id = %update.project_id, "bulk_update_projects: project not found, skipping");
            continue;
        };

        if let Some(ref name) = update.display_name {
            project.display_name = name.clone();
        }
        if let Some(ref group_id) = update.group_id {
            project.group_id = group_id.clone();
        }
        if let Some(hidden) = update.hidden {
            project.hidden = hidden;
        }
    }

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, "bulk_update_projects: save failed");
        CommandError::from(e)
    })?;

    info!(count = update_count, "bulk updated projects");
    Ok(())
}

/// Update a project's session sort preference.
///
/// Valid values: "recent", "oldest", "messages", "branch".
#[instrument(name = "cmd::update_sort_preference", skip(registry), fields(%project_id, %sort_preference))]
#[tauri::command]
#[specta::specta]
pub async fn update_sort_preference(
    project_id: String,
    sort_preference: String,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    // Validate sort preference
    let valid = ["recent", "oldest", "messages", "branch"];
    if !valid.contains(&sort_preference.as_str()) {
        return Err(CommandError::from(BrowserError::InvalidInput {
            message: format!(
                "invalid sort preference '{}', valid options: {}",
                sort_preference,
                valid.join(", ")
            ),
        }));
    }

    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, "update_sort_preference: load failed");
        CommandError::from(e)
    })?;

    let project = state
        .projects
        .get_mut(&project_id)
        .ok_or_else(|| CommandError {
            code: "PROJECT_NOT_FOUND".into(),
            message: format!("project not found: {project_id}"),
            details: Some(serde_json::json!({ "project_id": project_id })),
        })?;

    project.sort_preference = sort_preference.clone();

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, "update_sort_preference: save failed");
        CommandError::from(e)
    })?;

    info!(%project_id, %sort_preference, "updated sort preference");
    Ok(())
}

/// Reorder project groups.
///
/// Accepts the complete ordered list of group IDs. Sets `sort_order = i`
/// for each group at index `i`, then saves the registry.
#[instrument(name = "cmd::reorder_groups", skip(registry))]
#[tauri::command]
#[specta::specta]
pub async fn reorder_groups(
    group_ids: Vec<String>,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<(), CommandError> {
    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, "reorder_groups: load failed");
        CommandError::from(e)
    })?;

    // Validate all group IDs exist before mutating
    for id in &group_ids {
        if !state.groups.contains_key(id) {
            return Err(CommandError::from(BrowserError::GroupNotFound {
                name: id.clone(),
            }));
        }
    }

    // Assign sort_order = index for each group
    for (i, id) in group_ids.iter().enumerate() {
        if let Some(group) = state.groups.get_mut(id) {
            group.sort_order = i as i32;
        }
    }

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, "reorder_groups: save failed");
        CommandError::from(e)
    })?;

    info!(count = group_ids.len(), "reordered groups");
    Ok(())
}

// ---------------------------------------------------------------------------
// Task files — reads tasks/<session-id>/*.json from Claude's config dir
// ---------------------------------------------------------------------------

/// Read task files from Claude Code's `tasks/<session-id>/` directory.
///
/// Each task is an individual JSON file named `<id>.json` containing
/// `{id, subject, description, status, blocks, blockedBy}`.
/// Deleted tasks are already removed from disk by Claude Code.
/// (ADR-010: read-only access to Claude Code data).
#[instrument(name = "cmd::read_tasks", fields(%session_id, %config_dir))]
#[tauri::command]
#[specta::specta]
pub async fn read_tasks(
    session_id: String,
    config_dir: String,
) -> Result<Vec<TaskFile>, CommandError> {
    let tasks_dir = std::path::Path::new(&config_dir)
        .join("tasks")
        .join(&session_id);

    if !tasks_dir.exists() {
        info!(%session_id, "tasks directory does not exist");
        return Ok(vec![]);
    }

    let entries = std::fs::read_dir(&tasks_dir).map_err(|e| {
        warn!(error = %e, %session_id, "failed to read tasks directory");
        CommandError {
            code: "TASK_DIR_READ_FAILED".into(),
            message: format!("failed to read tasks directory: {e}"),
            details: None,
        }
    })?;

    let mut tasks: Vec<TaskFile> = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }

        let contents = match std::fs::read_to_string(&path) {
            Ok(c) => c,
            Err(e) => {
                warn!(error = %e, file = ?path, "skipping unreadable task file");
                continue;
            }
        };

        match serde_json::from_str::<TaskFile>(&contents) {
            Ok(task) => tasks.push(task),
            Err(e) => {
                warn!(error = %e, file = ?path, "skipping unparseable task file");
            }
        }
    }

    // Sort by ID (numeric string sort)
    tasks.sort_by(|a, b| {
        let a_num: u32 = a.id.parse().unwrap_or(u32::MAX);
        let b_num: u32 = b.id.parse().unwrap_or(u32::MAX);
        a_num.cmp(&b_num)
    });

    info!(%session_id, task_count = tasks.len(), "read tasks from disk");
    Ok(tasks)
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

/// Slugify a name into a group ID.
fn slugify_for_group_id(name: &str) -> String {
    name.to_lowercase()
        .chars()
        .map(|c| if c == ' ' { '-' } else { c })
        .filter(|c| c.is_alphanumeric() || *c == '-')
        .collect()
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
//
// NOTE: `cargo test -p claudius` crashes on Windows with STATUS_ENTRYPOINT_NOT_FOUND
// because the lib pulls WebView2 DLLs that aren't available in the test harness
// (see MEMORY.md). These tests still compile as a regression guard and run under
// `cargo tauri test`. For executable coverage, the equivalent assertion lives in
// `claudius-core::features::browser::registry::tests::test_load_populates_state_at_load_time`,
// which exercises the same `ProjectRegistry::load()` code path that `list_projects`
// delegates to.
//
// The test below guards the T-012 regression class: if `state` (or any other v3
// field) ever picks up `#[serde(skip_serializing)]`, Tauri IPC would silently
// drop it and the frontend would never see the lifecycle badge.
#[cfg(test)]
mod tests {
    use claudius_core::core::browser::{ProjectRecord, ProjectState};
    use std::collections::HashMap;

    fn make_record(canonical: &str, last_seen: &str, state: ProjectState) -> ProjectRecord {
        ProjectRecord {
            id: canonical.to_string(),
            path: canonical.to_string(),
            canonical_path: canonical.to_string(),
            slugs: vec!["some-slug".into()],
            display_path: canonical.replace('/', "\\"),
            display_name: "test".into(),
            group_id: None,
            sort_order: 0,
            tracked: true,
            config_dirs: vec![],
            created_at: last_seen.to_string(),
            updated_at: last_seen.to_string(),
            last_seen_at: last_seen.to_string(),
            hidden: false,
            archived: false,
            sort_preference: "recent".into(),
            state,
            extra: HashMap::new(),
        }
    }

    /// Verifies the v3 `ProjectRecord` carries every new field through the same
    /// serde::Serialize path Tauri uses for IPC payloads. If `state` (or any of
    /// the other v3 fields) were `#[serde(skip_serializing)]`, the frontend
    /// would never receive them, defeating T-012.
    #[test]
    fn test_list_projects_returns_state_field() {
        let active = make_record("C:/active", "2026-04-14T00:00:00Z", ProjectState::Active);
        let stale = make_record("D:/old", "2024-01-01T00:00:00Z", ProjectState::Stale);

        let json_active = serde_json::to_value(&active).unwrap();
        let json_stale = serde_json::to_value(&stale).unwrap();

        for v in [&json_active, &json_stale] {
            assert!(v.get("state").is_some(), "state must be serialized for IPC");
            assert!(v.get("canonical_path").is_some(), "canonical_path missing");
            assert!(v.get("slugs").is_some(), "slugs missing");
            assert!(v.get("display_path").is_some(), "display_path missing");
            assert!(v.get("archived").is_some(), "archived missing");
            assert!(v.get("last_seen_at").is_some(), "last_seen_at missing");
        }

        assert_eq!(json_active.get("state").unwrap(), "active");
        assert_eq!(json_stale.get("state").unwrap(), "stale");
    }
}
