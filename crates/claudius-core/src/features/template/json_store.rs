//! JSON file storage for custom templates.
//!
//! Reads/writes `~/.claudius/templates.json` and merges with canned templates
//! at load time. Uses the atomic write protocol (write to .tmp, rename) to
//! prevent corruption from interrupted writes.

use std::path::PathBuf;

use async_trait::async_trait;
use tracing::{info, warn};

use crate::core::template::error::{Result, TemplateError};
use crate::core::template::traits::TemplateStore;
use crate::core::template::types::{TemplateRecord, TemplatesFile};
use crate::features::template::canned::canned_templates;

/// JSON file-based template store.
///
/// Stores custom templates in `~/.claudius/templates.json`. Canned templates
/// are compiled into the binary and merged at load time.
pub struct JsonTemplateStore {
    /// Path to the `~/.claudius/` directory.
    claudius_dir: PathBuf,
}

impl JsonTemplateStore {
    /// Create a new store pointing at the given `.claudius/` directory.
    pub fn new(claudius_dir: PathBuf) -> Self {
        Self { claudius_dir }
    }

    /// Full path to templates.json.
    fn templates_path(&self) -> PathBuf {
        self.claudius_dir.join("templates.json")
    }

    /// Read custom templates from the file. Returns empty on missing file.
    fn read_custom(&self) -> Result<TemplatesFile> {
        let path = self.templates_path();
        if !path.exists() {
            return Ok(TemplatesFile::default());
        }

        let content = std::fs::read_to_string(&path)?;
        match serde_json::from_str::<TemplatesFile>(&content) {
            Ok(file) => Ok(file),
            Err(e) => {
                warn!(error = %e, "corrupt templates.json, backing up and returning empty");
                // Backup corrupt file
                let backup = path.with_extension("json.bak");
                let _ = std::fs::rename(&path, &backup);
                Ok(TemplatesFile::default())
            }
        }
    }

    /// Merge canned templates into a TemplatesFile.
    fn merge_canned(mut file: TemplatesFile) -> TemplatesFile {
        for canned in canned_templates() {
            // Only add canned if not already present (custom with same ID wins)
            file.templates.entry(canned.id.clone()).or_insert(canned);
        }
        file
    }

    /// Save custom-only templates (filter out canned) to disk.
    fn save_custom(&self, file: &TemplatesFile) -> Result<()> {
        let custom_only = TemplatesFile {
            version: file.version,
            templates: file
                .templates
                .iter()
                .filter(|(_, t)| !t.is_canned)
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect(),
            extra: file.extra.clone(),
        };

        let json = serde_json::to_string_pretty(&custom_only)?;
        let path = self.templates_path();
        let tmp_path = path.with_extension("json.tmp");

        std::fs::write(&tmp_path, &json)?;
        std::fs::rename(&tmp_path, &path)?;

        Ok(())
    }

    /// Generate a UUID v4 for new templates.
    fn generate_id() -> String {
        uuid::Uuid::new_v4().to_string()
    }

    /// Get current timestamp as ISO 8601.
    fn now() -> String {
        chrono::Utc::now().to_rfc3339()
    }
}

#[async_trait]
impl TemplateStore for JsonTemplateStore {
    async fn load_all(&self) -> Result<TemplatesFile> {
        let custom = self.read_custom()?;
        let merged = Self::merge_canned(custom);
        Ok(merged)
    }

    async fn get(&self, id: &str) -> Result<TemplateRecord> {
        let all = self.load_all().await?;
        all.templates
            .get(id)
            .cloned()
            .ok_or_else(|| TemplateError::NotFound { id: id.into() })
    }

    async fn create(&self, mut template: TemplateRecord) -> Result<TemplateRecord> {
        // Validate name
        if template.name.trim().is_empty() {
            return Err(TemplateError::InvalidInput {
                message: "template name cannot be empty".into(),
            });
        }

        let mut all = self.load_all().await?;

        // Check name uniqueness across all templates (custom + canned)
        if all.templates.values().any(|t| t.name == template.name) {
            return Err(TemplateError::NameConflict {
                name: template.name,
            });
        }

        // Assign ID and timestamps
        template.id = Self::generate_id();
        template.is_canned = false;
        let now = Self::now();
        template.created_at = now.clone();
        template.updated_at = now;

        all.templates.insert(template.id.clone(), template.clone());
        self.save_custom(&all)?;

        info!(id = %template.id, name = %template.name, "created custom template");
        Ok(template)
    }

    async fn update(&self, template: TemplateRecord) -> Result<TemplateRecord> {
        let mut all = self.load_all().await?;

        // Check exists
        let existing = all
            .templates
            .get(&template.id)
            .ok_or_else(|| TemplateError::NotFound {
                id: template.id.clone(),
            })?;

        // Check not canned
        if existing.is_canned {
            return Err(TemplateError::CannotModifyCanned {
                id: template.id.clone(),
            });
        }

        // Validate name
        if template.name.trim().is_empty() {
            return Err(TemplateError::InvalidInput {
                message: "template name cannot be empty".into(),
            });
        }

        // Check name uniqueness (excluding self)
        if all
            .templates
            .values()
            .any(|t| t.name == template.name && t.id != template.id)
        {
            return Err(TemplateError::NameConflict {
                name: template.name,
            });
        }

        let mut updated = template;
        updated.is_canned = false;
        updated.updated_at = Self::now();

        all.templates.insert(updated.id.clone(), updated.clone());
        self.save_custom(&all)?;

        info!(id = %updated.id, name = %updated.name, "updated custom template");
        Ok(updated)
    }

    async fn delete(&self, id: &str) -> Result<()> {
        let mut all = self.load_all().await?;

        let existing = all
            .templates
            .get(id)
            .ok_or_else(|| TemplateError::NotFound { id: id.into() })?;

        if existing.is_canned {
            return Err(TemplateError::CannotModifyCanned { id: id.into() });
        }

        all.templates.remove(id);
        self.save_custom(&all)?;

        info!(id, "deleted custom template");
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use tempfile::TempDir;

    fn setup() -> (TempDir, JsonTemplateStore) {
        let dir = TempDir::new().unwrap();
        let store = JsonTemplateStore::new(dir.path().to_path_buf());
        (dir, store)
    }

    fn make_template(name: &str) -> TemplateRecord {
        TemplateRecord {
            id: String::new(), // assigned on create
            name: name.into(),
            description: "test desc".into(),
            is_canned: false,
            claude_md_content: "# Test".into(),
            settings_overrides: None,
            mcp_servers: None,
            created_at: String::new(),
            updated_at: String::new(),
            extra: HashMap::new(),
        }
    }

    #[tokio::test]
    async fn load_all_returns_canned_when_no_file() {
        let (_dir, store) = setup();
        let all = store.load_all().await.unwrap();
        assert!(all.templates.len() >= 5); // at least the canned ones
        assert!(all.templates.contains_key("canned-security-reviewer"));
    }

    #[tokio::test]
    async fn create_and_get() {
        let (_dir, store) = setup();
        let template = make_template("My Template");
        let created = store.create(template).await.unwrap();

        assert!(!created.id.is_empty());
        assert_eq!(created.name, "My Template");
        assert!(!created.is_canned);
        assert!(created.created_at.contains("2026") || created.created_at.len() > 10);

        let fetched = store.get(&created.id).await.unwrap();
        assert_eq!(fetched.name, "My Template");
    }

    #[tokio::test]
    async fn create_rejects_empty_name() {
        let (_dir, store) = setup();
        let template = make_template("  ");
        let result = store.create(template).await;
        assert!(matches!(result, Err(TemplateError::InvalidInput { .. })));
    }

    #[tokio::test]
    async fn create_rejects_duplicate_name() {
        let (_dir, store) = setup();
        store.create(make_template("Unique")).await.unwrap();
        let result = store.create(make_template("Unique")).await;
        assert!(matches!(result, Err(TemplateError::NameConflict { .. })));
    }

    #[tokio::test]
    async fn create_rejects_canned_name() {
        let (_dir, store) = setup();
        let result = store.create(make_template("Security Reviewer")).await;
        assert!(matches!(result, Err(TemplateError::NameConflict { .. })));
    }

    #[tokio::test]
    async fn update_custom_template() {
        let (_dir, store) = setup();
        let created = store.create(make_template("Original")).await.unwrap();

        let mut modified = created.clone();
        modified.name = "Updated".into();
        modified.description = "new desc".into();

        let updated = store.update(modified).await.unwrap();
        assert_eq!(updated.name, "Updated");
        assert_eq!(updated.description, "new desc");
    }

    #[tokio::test]
    async fn update_rejects_canned() {
        let (_dir, store) = setup();
        let canned = store.get("canned-architect").await.unwrap();
        let result = store.update(canned).await;
        assert!(matches!(
            result,
            Err(TemplateError::CannotModifyCanned { .. })
        ));
    }

    #[tokio::test]
    async fn update_rejects_not_found() {
        let (_dir, store) = setup();
        let mut template = make_template("Ghost");
        template.id = "nonexistent".into();
        let result = store.update(template).await;
        assert!(matches!(result, Err(TemplateError::NotFound { .. })));
    }

    #[tokio::test]
    async fn delete_custom_template() {
        let (_dir, store) = setup();
        let created = store.create(make_template("ToDelete")).await.unwrap();
        store.delete(&created.id).await.unwrap();
        let result = store.get(&created.id).await;
        assert!(matches!(result, Err(TemplateError::NotFound { .. })));
    }

    #[tokio::test]
    async fn delete_rejects_canned() {
        let (_dir, store) = setup();
        let result = store.delete("canned-architect").await;
        assert!(matches!(
            result,
            Err(TemplateError::CannotModifyCanned { .. })
        ));
    }

    #[tokio::test]
    async fn delete_rejects_not_found() {
        let (_dir, store) = setup();
        let result = store.delete("nonexistent").await;
        assert!(matches!(result, Err(TemplateError::NotFound { .. })));
    }

    #[tokio::test]
    async fn corrupt_file_is_recovered() {
        let (dir, store) = setup();
        // Write garbage to templates.json
        std::fs::write(store.templates_path(), "not json at all").unwrap();

        let all = store.load_all().await.unwrap();
        // Should still have canned templates
        assert!(all.templates.len() >= 5);
        // Backup should exist
        assert!(dir.path().join("templates.json.bak").exists());
    }

    #[tokio::test]
    async fn custom_templates_persist_across_loads() {
        let (_dir, store) = setup();
        store.create(make_template("Persistent")).await.unwrap();

        // Load from scratch (simulates restart)
        let all = store.load_all().await.unwrap();
        let custom: Vec<_> = all.templates.values().filter(|t| !t.is_canned).collect();
        assert_eq!(custom.len(), 1);
        assert_eq!(custom[0].name, "Persistent");
    }

    #[tokio::test]
    async fn canned_not_written_to_file() {
        let (_dir, store) = setup();
        store.create(make_template("Custom")).await.unwrap();

        let content = std::fs::read_to_string(store.templates_path()).unwrap();
        assert!(!content.contains("canned-security-reviewer"));
        assert!(content.contains("Custom"));
    }
}
