//! Config directory creation from templates.
//!
//! Creates `~/.claude-<slug>/` directories seeded with template content.
//! Supports both blank (no template) and template-based instantiation.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use tracing::info;

use crate::core::template::error::{Result, TemplateError};
use crate::core::template::traits::{TemplateInstantiator, TemplateStore};
use crate::core::template::types::InstantiationResult;
use crate::features::template::config_dir::{path_to_config_slug, ConfigDirError};

/// Files to seed from the default `~/.claude/` directory.
const SEED_FILES: &[&str] = &["settings.json", "settings.local.json", "CLAUDE.md"];

/// Config directory instantiator that creates and seeds directories
/// from templates or blank.
pub struct ConfigDirInstantiator {
    /// Template store for looking up templates by ID.
    template_store: Arc<dyn TemplateStore>,
    /// User home directory (for `~/.claude-<slug>/` creation).
    home_dir: PathBuf,
}

impl ConfigDirInstantiator {
    /// Create a new instantiator.
    pub fn new(template_store: Arc<dyn TemplateStore>, home_dir: PathBuf) -> Self {
        Self {
            template_store,
            home_dir,
        }
    }

    /// Generate a unique config dir path, appending numeric suffixes if needed.
    fn resolve_config_dir_path(&self, slug: &str) -> PathBuf {
        let base = self.home_dir.join(format!(".claude-{slug}"));
        if !base.exists() {
            return base;
        }

        // Find next available suffix
        let mut suffix = 2;
        loop {
            let candidate = self.home_dir.join(format!(".claude-{slug}-{suffix}"));
            if !candidate.exists() {
                return candidate;
            }
            suffix += 1;
        }
    }

    /// Seed a config dir from `~/.claude/` base files.
    fn seed_from_default(&self, config_dir: &Path) {
        let default_claude = self.home_dir.join(".claude");
        for file in SEED_FILES {
            let src = default_claude.join(file);
            if src.exists() {
                let _ = std::fs::copy(&src, config_dir.join(file));
            }
        }
    }

    /// Apply template content to a config dir.
    fn apply_template(
        &self,
        config_dir: &Path,
        template: &crate::core::template::types::TemplateRecord,
    ) -> Result<()> {
        // Write CLAUDE.md (replaces seeded version)
        if !template.claude_md_content.is_empty() {
            std::fs::write(config_dir.join("CLAUDE.md"), &template.claude_md_content)?;
        }

        // Merge settings overrides into settings.json
        if let Some(ref overrides) = template.settings_overrides {
            let settings_path = config_dir.join("settings.json");
            let mut settings: serde_json::Value = if settings_path.exists() {
                let content = std::fs::read_to_string(&settings_path)?;
                serde_json::from_str(&content).unwrap_or(serde_json::json!({}))
            } else {
                serde_json::json!({})
            };

            // Deep merge: override values win
            json_merge(&mut settings, overrides);
            let merged = serde_json::to_string_pretty(&settings)?;
            std::fs::write(&settings_path, merged)?;
        }

        // Write MCP config
        if let Some(ref mcp_servers) = template.mcp_servers {
            let mcp_config = serde_json::json!({ "mcpServers": mcp_servers });
            let mcp_json = serde_json::to_string_pretty(&mcp_config)?;
            std::fs::write(config_dir.join(".mcp.json"), mcp_json)?;
        }

        Ok(())
    }
}

/// Deep merge two JSON values. `override_val` values win on conflict.
fn json_merge(base: &mut serde_json::Value, override_val: &serde_json::Value) {
    match (base, override_val) {
        (serde_json::Value::Object(base_map), serde_json::Value::Object(override_map)) => {
            for (key, val) in override_map {
                json_merge(
                    base_map
                        .entry(key.clone())
                        .or_insert(serde_json::Value::Null),
                    val,
                );
            }
        }
        (base, override_val) => {
            *base = override_val.clone();
        }
    }
}

#[async_trait]
impl TemplateInstantiator for ConfigDirInstantiator {
    async fn instantiate(
        &self,
        project_path: &str,
        template_id: Option<&str>,
    ) -> Result<InstantiationResult> {
        let path = Path::new(project_path);
        let slug = path_to_config_slug(path).map_err(|e| match e {
            ConfigDirError::InvalidPath { path } => {
                TemplateError::ConfigDirCreation(format!("invalid project path: {path}"))
            }
            other => TemplateError::ConfigDirCreation(other.to_string()),
        })?;

        let config_dir = self.resolve_config_dir_path(&slug);

        // Create directory
        std::fs::create_dir_all(&config_dir)?;

        // Seed from default ~/.claude/
        self.seed_from_default(&config_dir);

        // Apply template if provided
        let template_id_out = if let Some(tmpl_id) = template_id {
            let template = self.template_store.get(tmpl_id).await?;
            self.apply_template(&config_dir, &template)?;
            info!(
                template_id = tmpl_id,
                config_dir = %config_dir.display(),
                "instantiated config dir from template"
            );
            Some(tmpl_id.to_string())
        } else {
            info!(
                config_dir = %config_dir.display(),
                "instantiated blank config dir"
            );
            None
        };

        Ok(InstantiationResult {
            config_dir_path: config_dir.to_string_lossy().into_owned(),
            project_slug: slug,
            template_id: template_id_out,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::template::types::{TemplateRecord, TemplatesFile};
    use std::collections::HashMap;
    use tempfile::TempDir;

    /// In-memory template store for testing.
    struct MockTemplateStore {
        templates: HashMap<String, TemplateRecord>,
    }

    #[async_trait]
    impl TemplateStore for MockTemplateStore {
        async fn load_all(&self) -> Result<TemplatesFile> {
            Ok(TemplatesFile {
                version: 1,
                templates: self.templates.clone(),
                extra: HashMap::new(),
            })
        }

        async fn get(&self, id: &str) -> Result<TemplateRecord> {
            self.templates
                .get(id)
                .cloned()
                .ok_or_else(|| TemplateError::NotFound { id: id.into() })
        }

        async fn create(&self, _: TemplateRecord) -> Result<TemplateRecord> {
            unimplemented!()
        }
        async fn update(&self, _: TemplateRecord) -> Result<TemplateRecord> {
            unimplemented!()
        }
        async fn delete(&self, _: &str) -> Result<()> {
            unimplemented!()
        }
    }

    fn make_test_template() -> TemplateRecord {
        TemplateRecord {
            id: "test-template".into(),
            name: "Test".into(),
            description: "test".into(),
            is_canned: false,
            claude_md_content: "# Test Template Content".into(),
            settings_overrides: Some(serde_json::json!({ "model": "opus" })),
            mcp_servers: Some(serde_json::json!({ "filesystem": { "command": "fs-server" } })),
            created_at: "2026-01-01T00:00:00Z".into(),
            updated_at: "2026-01-01T00:00:00Z".into(),
            extra: HashMap::new(),
        }
    }

    fn setup() -> (TempDir, ConfigDirInstantiator) {
        let dir = TempDir::new().unwrap();
        let mut templates = HashMap::new();
        templates.insert("test-template".into(), make_test_template());

        let store = Arc::new(MockTemplateStore { templates });
        let instantiator = ConfigDirInstantiator::new(store, dir.path().to_path_buf());
        (dir, instantiator)
    }

    #[tokio::test]
    async fn blank_instantiation_creates_dir() {
        let (dir, inst) = setup();
        let result = inst.instantiate("C:\\test\\project", None).await.unwrap();

        assert!(result.template_id.is_none());
        assert!(!result.project_slug.is_empty());
        assert!(Path::new(&result.config_dir_path).exists());
    }

    #[tokio::test]
    async fn template_instantiation_writes_claude_md() {
        let (dir, inst) = setup();
        let result = inst
            .instantiate("C:\\test\\project", Some("test-template"))
            .await
            .unwrap();

        let claude_md =
            std::fs::read_to_string(Path::new(&result.config_dir_path).join("CLAUDE.md")).unwrap();
        assert_eq!(claude_md, "# Test Template Content");
    }

    #[tokio::test]
    async fn template_instantiation_merges_settings() {
        let (dir, inst) = setup();
        let result = inst
            .instantiate("C:\\test\\project", Some("test-template"))
            .await
            .unwrap();

        let settings =
            std::fs::read_to_string(Path::new(&result.config_dir_path).join("settings.json"))
                .unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&settings).unwrap();
        assert_eq!(parsed["model"], "opus");
    }

    #[tokio::test]
    async fn template_instantiation_writes_mcp() {
        let (dir, inst) = setup();
        let result = inst
            .instantiate("C:\\test\\project", Some("test-template"))
            .await
            .unwrap();

        let mcp =
            std::fs::read_to_string(Path::new(&result.config_dir_path).join(".mcp.json")).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&mcp).unwrap();
        assert!(parsed["mcpServers"]["filesystem"].is_object());
    }

    #[tokio::test]
    async fn slug_collision_appends_suffix() {
        let (dir, inst) = setup();
        // Create first
        let r1 = inst.instantiate("C:\\test\\project", None).await.unwrap();
        assert!(Path::new(&r1.config_dir_path).exists());

        // Create second — should get -2 suffix
        let r2 = inst.instantiate("C:\\test\\project", None).await.unwrap();
        assert!(Path::new(&r2.config_dir_path).exists());
        assert_ne!(r1.config_dir_path, r2.config_dir_path);
        assert!(r2.config_dir_path.contains("-2"));
    }

    #[tokio::test]
    async fn template_not_found_errors() {
        let (_, inst) = setup();
        let result = inst
            .instantiate("C:\\test\\project", Some("nonexistent"))
            .await;
        assert!(matches!(result, Err(TemplateError::NotFound { .. })));
    }

    #[tokio::test]
    async fn invalid_path_errors() {
        let (_, inst) = setup();
        let result = inst.instantiate("", None).await;
        assert!(matches!(result, Err(TemplateError::ConfigDirCreation(_))));
    }

    #[test]
    fn json_merge_deep() {
        let mut base = serde_json::json!({
            "a": 1,
            "b": { "c": 2, "d": 3 }
        });
        let over = serde_json::json!({
            "b": { "c": 99, "e": 4 },
            "f": 5
        });
        json_merge(&mut base, &over);
        assert_eq!(base["a"], 1);
        assert_eq!(base["b"]["c"], 99);
        assert_eq!(base["b"]["d"], 3);
        assert_eq!(base["b"]["e"], 4);
        assert_eq!(base["f"], 5);
    }

    #[tokio::test]
    async fn seeds_from_default_claude_dir() {
        let (dir, inst) = setup();
        // Create a fake ~/.claude/ with settings.json
        let default_dir = dir.path().join(".claude");
        std::fs::create_dir_all(&default_dir).unwrap();
        std::fs::write(default_dir.join("settings.json"), r#"{"existing": true}"#).unwrap();

        let result = inst.instantiate("C:\\test\\seed-test", None).await.unwrap();

        let settings =
            std::fs::read_to_string(Path::new(&result.config_dir_path).join("settings.json"))
                .unwrap();
        assert!(settings.contains("existing"));
    }
}
