//! Tauri commands for the template subsystem.
//!
//! Thin handlers that bridge the frontend to `TemplateStore` and
//! `TemplateInstantiator` traits. All commands follow the pattern:
//! extract inputs -> call trait method -> return result.

use std::collections::HashMap;
use std::sync::Arc;

use tauri::State;
use tracing::{info, instrument, warn};

use claudius_core::commands::CommandError;
use claudius_core::core::browser::ProjectRegistry;
use claudius_core::core::template::{
    InstantiationResult, TemplateInstantiator, TemplateRecord, TemplateStore, TemplatesFile,
};

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// List all templates (custom + canned).
#[instrument(name = "cmd::list_templates", skip(store))]
#[tauri::command]
#[specta::specta]
pub async fn list_templates(
    store: State<'_, Arc<dyn TemplateStore>>,
) -> Result<TemplatesFile, CommandError> {
    let file = store.load_all().await.map_err(|e| {
        warn!(error = %e, "list_templates failed");
        CommandError::from(e)
    })?;

    info!(count = file.templates.len(), "listed templates");
    Ok(file)
}

/// Get a single template by ID.
#[instrument(name = "cmd::get_template", skip(store), fields(%id))]
#[tauri::command]
#[specta::specta]
pub async fn get_template(
    id: String,
    store: State<'_, Arc<dyn TemplateStore>>,
) -> Result<TemplateRecord, CommandError> {
    let template = store.get(&id).await.map_err(|e| {
        warn!(error = %e, %id, "get_template failed");
        CommandError::from(e)
    })?;

    Ok(template)
}

/// Create a new custom template.
#[instrument(name = "cmd::create_template", skip(store), fields(%name))]
#[tauri::command]
#[specta::specta]
pub async fn create_template(
    name: String,
    description: String,
    claude_md_content: String,
    settings_overrides: Option<serde_json::Value>,
    mcp_servers: Option<serde_json::Value>,
    store: State<'_, Arc<dyn TemplateStore>>,
) -> Result<TemplateRecord, CommandError> {
    let template = TemplateRecord {
        id: String::new(), // assigned by store
        name,
        description,
        is_canned: false,
        claude_md_content,
        settings_overrides,
        mcp_servers,
        created_at: String::new(),
        updated_at: String::new(),
        extra: HashMap::new(),
    };

    let created = store.create(template).await.map_err(|e| {
        warn!(error = %e, "create_template failed");
        CommandError::from(e)
    })?;

    info!(id = %created.id, name = %created.name, "created template");
    Ok(created)
}

/// Update an existing custom template.
#[instrument(name = "cmd::update_template", skip(store), fields(%id))]
#[tauri::command]
#[specta::specta]
pub async fn update_template(
    id: String,
    name: String,
    description: String,
    claude_md_content: String,
    settings_overrides: Option<serde_json::Value>,
    mcp_servers: Option<serde_json::Value>,
    store: State<'_, Arc<dyn TemplateStore>>,
) -> Result<TemplateRecord, CommandError> {
    let template = TemplateRecord {
        id,
        name,
        description,
        is_canned: false,
        claude_md_content,
        settings_overrides,
        mcp_servers,
        created_at: String::new(), // preserved by store
        updated_at: String::new(), // set by store
        extra: HashMap::new(),
    };

    let updated = store.update(template).await.map_err(|e| {
        warn!(error = %e, "update_template failed");
        CommandError::from(e)
    })?;

    info!(id = %updated.id, "updated template");
    Ok(updated)
}

/// Delete a custom template by ID.
#[instrument(name = "cmd::delete_template", skip(store), fields(%id))]
#[tauri::command]
#[specta::specta]
pub async fn delete_template(
    id: String,
    store: State<'_, Arc<dyn TemplateStore>>,
) -> Result<(), CommandError> {
    store.delete(&id).await.map_err(|e| {
        warn!(error = %e, %id, "delete_template failed");
        CommandError::from(e)
    })?;

    info!(%id, "deleted template");
    Ok(())
}

/// Duplicate a template (custom or canned) as a new custom template.
///
/// Creates a copy with name "Copy of <original>" and a new UUID.
#[instrument(name = "cmd::duplicate_template", skip(store), fields(%id))]
#[tauri::command]
#[specta::specta]
pub async fn duplicate_template(
    id: String,
    store: State<'_, Arc<dyn TemplateStore>>,
) -> Result<TemplateRecord, CommandError> {
    let source = store.get(&id).await.map_err(|e| {
        warn!(error = %e, %id, "duplicate_template: source not found");
        CommandError::from(e)
    })?;

    let copy = TemplateRecord {
        id: String::new(), // assigned by store
        name: format!("Copy of {}", source.name),
        description: source.description,
        is_canned: false,
        claude_md_content: source.claude_md_content,
        settings_overrides: source.settings_overrides,
        mcp_servers: source.mcp_servers,
        created_at: String::new(),
        updated_at: String::new(),
        extra: HashMap::new(),
    };

    let created = store.create(copy).await.map_err(|e| {
        warn!(error = %e, "duplicate_template: create failed");
        CommandError::from(e)
    })?;

    info!(source_id = %id, new_id = %created.id, "duplicated template");
    Ok(created)
}

/// Create a config directory from a template (or blank).
///
/// Creates `~/.claude-<slug>/`, seeds with default + template content,
/// and registers the new config dir in the project registry.
#[instrument(name = "cmd::instantiate_template", skip(instantiator, registry), fields(%project_id))]
#[tauri::command]
#[specta::specta]
pub async fn instantiate_template(
    project_id: String,
    template_id: Option<String>,
    instantiator: State<'_, Arc<dyn TemplateInstantiator>>,
    registry: State<'_, Arc<dyn ProjectRegistry>>,
) -> Result<InstantiationResult, CommandError> {
    // Load project to get path
    let state = registry.load().await.map_err(|e| {
        warn!(error = %e, "instantiate_template: registry load failed");
        CommandError::from(e)
    })?;

    let project = state
        .projects
        .get(&project_id)
        .ok_or_else(|| CommandError {
            code: "PROJECT_NOT_FOUND".into(),
            message: format!("project not found: {project_id}"),
            details: Some(serde_json::json!({ "project_id": project_id })),
        })?;

    let project_path = project.path.clone();

    // Instantiate
    let result = instantiator
        .instantiate(&project_path, template_id.as_deref())
        .await
        .map_err(|e| {
            warn!(error = %e, "instantiate_template failed");
            CommandError::from(e)
        })?;

    // Register new config dir in project registry
    let mut state = registry.load().await.map_err(|e| {
        warn!(error = %e, "instantiate_template: registry reload failed");
        CommandError::from(e)
    })?;

    if let Some(project) = state.projects.get_mut(&project_id) {
        use claudius_core::core::browser::ConfigDirRecord;
        project.config_dirs.push(ConfigDirRecord {
            path: result.config_dir_path.clone(),
            project_slug: result.project_slug.clone(),
            is_default: false,
            account_uuid: None,
            template_id: result.template_id.clone(),
        });
        project.updated_at = chrono::Utc::now().to_rfc3339();
    }

    registry.save(&state).await.map_err(|e| {
        warn!(error = %e, "instantiate_template: registry save failed");
        CommandError::from(e)
    })?;

    info!(
        %project_id,
        config_dir = %result.config_dir_path,
        template_id = ?result.template_id,
        "instantiated config dir"
    );
    Ok(result)
}
