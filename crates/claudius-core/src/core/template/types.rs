//! Domain types for the template system.
//!
//! Templates are reusable blueprints stored in `~/.claudius/templates.json`.
//! They contain CLAUDE.md content, settings overrides, and MCP server
//! configuration. Instantiating a template creates a new Claude config
//! directory seeded with the template's content.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use specta::Type;

// ---------------------------------------------------------------------------
// Template record
// ---------------------------------------------------------------------------

/// A template record stored in `~/.claudius/templates.json` or compiled-in
/// as a canned (built-in) preset.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TemplateRecord {
    /// Unique template ID (UUID v4 for custom, deterministic slug for canned).
    pub id: String,
    /// Display name (unique among all templates).
    pub name: String,
    /// Short description of what this template configures.
    #[serde(default)]
    pub description: String,
    /// Whether this is a shipped preset (read-only).
    pub is_canned: bool,
    /// CLAUDE.md content to seed into config dirs.
    #[serde(default)]
    pub claude_md_content: String,
    /// Key-value settings to merge into settings.json. Null = no overrides.
    pub settings_overrides: Option<serde_json::Value>,
    /// MCP server configuration to seed. Null = no MCP config.
    pub mcp_servers: Option<serde_json::Value>,
    /// ISO 8601 timestamp of creation.
    #[serde(default = "default_timestamp")]
    pub created_at: String,
    /// ISO 8601 timestamp of last modification.
    #[serde(default = "default_timestamp")]
    pub updated_at: String,
    /// Forward-compatibility: unknown fields preserved across read-write.
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: HashMap<String, serde_json::Value>,
}

// ---------------------------------------------------------------------------
// Templates file
// ---------------------------------------------------------------------------

/// Complete templates file persisted to `~/.claudius/templates.json`.
///
/// Templates are keyed by their unique ID. The `version` field enables
/// future schema migrations.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TemplatesFile {
    /// Schema version. Current: 1.
    #[serde(default = "default_version")]
    pub version: u32,
    /// All templates, keyed by template ID.
    #[serde(default)]
    pub templates: HashMap<String, TemplateRecord>,
    /// Forward-compatibility: unknown fields preserved across read-write.
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: HashMap<String, serde_json::Value>,
}

impl Default for TemplatesFile {
    fn default() -> Self {
        Self {
            version: 1,
            templates: HashMap::new(),
            extra: HashMap::new(),
        }
    }
}

// ---------------------------------------------------------------------------
// Instantiation result
// ---------------------------------------------------------------------------

/// Result of instantiating a template into a config directory.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct InstantiationResult {
    /// Full path to the newly created config directory.
    pub config_dir_path: String,
    /// The project slug used for this config dir.
    pub project_slug: String,
    /// ID of the template used (None for blank configs).
    pub template_id: Option<String>,
}

// ---------------------------------------------------------------------------
// Default helpers
// ---------------------------------------------------------------------------

fn default_version() -> u32 {
    1
}

fn default_timestamp() -> String {
    "1970-01-01T00:00:00Z".to_string()
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn template_record_roundtrip() {
        let record = TemplateRecord {
            id: "test-id".into(),
            name: "Test Template".into(),
            description: "A test template".into(),
            is_canned: false,
            claude_md_content: "# Test".into(),
            settings_overrides: Some(serde_json::json!({"key": "value"})),
            mcp_servers: None,
            created_at: "2026-03-10T00:00:00Z".into(),
            updated_at: "2026-03-10T00:00:00Z".into(),
            extra: HashMap::new(),
        };

        let json = serde_json::to_string(&record).unwrap();
        let loaded: TemplateRecord = serde_json::from_str(&json).unwrap();

        assert_eq!(loaded.id, "test-id");
        assert_eq!(loaded.name, "Test Template");
        assert!(!loaded.is_canned);
        assert_eq!(loaded.claude_md_content, "# Test");
        assert!(loaded.settings_overrides.is_some());
        assert!(loaded.mcp_servers.is_none());
    }

    #[test]
    fn template_record_defaults() {
        let json = r#"{
            "id": "test",
            "name": "Test",
            "is_canned": false,
            "settings_overrides": null,
            "mcp_servers": null
        }"#;
        let record: TemplateRecord = serde_json::from_str(json).unwrap();
        assert_eq!(record.description, "");
        assert_eq!(record.claude_md_content, "");
        assert_eq!(record.created_at, "1970-01-01T00:00:00Z");
        assert_eq!(record.updated_at, "1970-01-01T00:00:00Z");
    }

    #[test]
    fn template_record_forward_compat() {
        let json = r#"{
            "id": "test",
            "name": "Test",
            "is_canned": false,
            "settings_overrides": null,
            "mcp_servers": null,
            "future_field": "hello",
            "another_future": 42
        }"#;
        let record: TemplateRecord = serde_json::from_str(json).unwrap();
        assert_eq!(record.extra.len(), 2);
        assert_eq!(record.extra.get("future_field").unwrap(), "hello");

        // Re-serialize and verify unknown fields survive
        let reserialized = serde_json::to_string(&record).unwrap();
        assert!(reserialized.contains("future_field"));
        assert!(reserialized.contains("another_future"));
    }

    #[test]
    fn templates_file_default() {
        let file = TemplatesFile::default();
        assert_eq!(file.version, 1);
        assert!(file.templates.is_empty());
        assert!(file.extra.is_empty());
    }

    #[test]
    fn templates_file_roundtrip() {
        let mut file = TemplatesFile::default();
        file.templates.insert(
            "test-id".into(),
            TemplateRecord {
                id: "test-id".into(),
                name: "Test".into(),
                description: "desc".into(),
                is_canned: true,
                claude_md_content: "# Content".into(),
                settings_overrides: None,
                mcp_servers: None,
                created_at: "2026-03-10T00:00:00Z".into(),
                updated_at: "2026-03-10T00:00:00Z".into(),
                extra: HashMap::new(),
            },
        );

        let json = serde_json::to_string_pretty(&file).unwrap();
        let loaded: TemplatesFile = serde_json::from_str(&json).unwrap();

        assert_eq!(loaded.version, 1);
        assert_eq!(loaded.templates.len(), 1);
        let t = loaded.templates.get("test-id").unwrap();
        assert_eq!(t.name, "Test");
        assert!(t.is_canned);
    }

    #[test]
    fn templates_file_forward_compat() {
        let json = r#"{
            "version": 1,
            "templates": {},
            "future_field": "hello"
        }"#;
        let file: TemplatesFile = serde_json::from_str(json).unwrap();
        assert_eq!(file.extra.len(), 1);

        let reserialized = serde_json::to_string(&file).unwrap();
        assert!(reserialized.contains("future_field"));
    }

    #[test]
    fn instantiation_result_roundtrip() {
        let result = InstantiationResult {
            config_dir_path: "/home/.claude-test/".into(),
            project_slug: "test-slug".into(),
            template_id: Some("tmpl-123".into()),
        };

        let json = serde_json::to_string(&result).unwrap();
        let loaded: InstantiationResult = serde_json::from_str(&json).unwrap();

        assert_eq!(loaded.config_dir_path, "/home/.claude-test/");
        assert_eq!(loaded.project_slug, "test-slug");
        assert_eq!(loaded.template_id, Some("tmpl-123".into()));
    }

    #[test]
    fn instantiation_result_blank() {
        let result = InstantiationResult {
            config_dir_path: "/home/.claude-test/".into(),
            project_slug: "test-slug".into(),
            template_id: None,
        };

        let json = serde_json::to_string(&result).unwrap();
        let loaded: InstantiationResult = serde_json::from_str(&json).unwrap();
        assert!(loaded.template_id.is_none());
    }
}
