//! Traits for the template domain.
//!
//! `TemplateStore` manages template CRUD in `~/.claudius/templates.json`.
//! `TemplateInstantiator` creates config directories from templates.
//!
//! Both traits use `#[async_trait]` because they are dyn-dispatched via
//! `Arc<dyn Trait>` and involve filesystem I/O.

use async_trait::async_trait;

use super::error::Result;
use super::types::{InstantiationResult, TemplateRecord, TemplatesFile};

/// Manages template storage in `~/.claudius/templates.json`.
///
/// Handles CRUD operations for both custom and canned templates.
/// Canned templates are compiled into the binary and merged at load time.
///
/// # Implementations
///
/// - `JsonTemplateStore`: reads/writes `~/.claudius/templates.json`
///
/// # Thread safety
///
/// Requires `Send + Sync` for use as `Arc<dyn TemplateStore>`.
#[async_trait]
pub trait TemplateStore: Send + Sync {
    /// Load all templates (custom from file + canned from compiled-in definitions).
    ///
    /// Returns a `TemplatesFile` with all templates merged. Canned templates
    /// use deterministic IDs and are always present.
    async fn load_all(&self) -> Result<TemplatesFile>;

    /// Get a single template by ID.
    ///
    /// Searches both custom and canned templates.
    ///
    /// # Errors
    ///
    /// Returns `TemplateError::NotFound` if no template matches the ID.
    async fn get(&self, id: &str) -> Result<TemplateRecord>;

    /// Create a new custom template.
    ///
    /// Validates name uniqueness across custom and canned templates.
    /// Assigns a UUID and timestamps.
    ///
    /// # Errors
    ///
    /// - `TemplateError::NameConflict` if the name is already taken.
    /// - `TemplateError::InvalidInput` if the name is empty.
    async fn create(&self, template: TemplateRecord) -> Result<TemplateRecord>;

    /// Update an existing custom template.
    ///
    /// # Errors
    ///
    /// - `TemplateError::NotFound` if the template does not exist.
    /// - `TemplateError::CannotModifyCanned` if the template is a built-in preset.
    /// - `TemplateError::NameConflict` if the new name is already taken.
    async fn update(&self, template: TemplateRecord) -> Result<TemplateRecord>;

    /// Delete a custom template by ID.
    ///
    /// # Errors
    ///
    /// - `TemplateError::NotFound` if the template does not exist.
    /// - `TemplateError::CannotModifyCanned` if the template is a built-in preset.
    async fn delete(&self, id: &str) -> Result<()>;
}

/// Creates config directories from templates (or blank).
///
/// Handles the full instantiation flow: slug generation, directory creation,
/// seeding from `~/.claude/`, and applying template content.
///
/// # Implementations
///
/// - `ConfigDirInstantiator`: filesystem-based implementation
///
/// # Thread safety
///
/// Requires `Send + Sync` for use as `Arc<dyn TemplateInstantiator>`.
#[async_trait]
pub trait TemplateInstantiator: Send + Sync {
    /// Create a new config directory, optionally seeded from a template.
    ///
    /// When `template_id` is `Some`, the template's CLAUDE.md content,
    /// settings overrides, and MCP config are applied on top of the base
    /// seed from `~/.claude/`.
    ///
    /// When `template_id` is `None`, creates a blank config dir with only
    /// the base seed from `~/.claude/`.
    ///
    /// # Errors
    ///
    /// - `TemplateError::NotFound` if the template_id does not match any template.
    /// - `TemplateError::ConfigDirCreation` if directory creation fails.
    async fn instantiate(
        &self,
        project_path: &str,
        template_id: Option<&str>,
    ) -> Result<InstantiationResult>;
}
