//! Shared test fixtures for the browser feature.
//!
//! Factory helpers for constructing `ProjectRecord`, `ConfigDirRecord`, and
//! `ProjectsFile` values in tests. Defaults mirror what the production code
//! writes so tests exercise realistic shapes with minimal boilerplate.
//!
//! Gated to `#[cfg(test)]` and kept at `pub(crate)` visibility — these are
//! test-only helpers and should never leak into the public API.

use std::collections::HashMap;

use crate::core::browser::types::{ConfigDirRecord, ProjectRecord, ProjectState, ProjectsFile};

/// Stable timestamp used across fixtures so tests remain deterministic.
pub(crate) const FIXTURE_TS: &str = "2026-01-01T00:00:00Z";

/// Build a `ProjectRecord` in the shape a v2 file would have produced: the
/// `id` is the slug, `canonical_path`/`display_path` mirror the raw path,
/// `slugs` is a single-element vector, and lifecycle metadata uses defaults.
///
/// Note: `ProjectRecord` is already v3-shaped — this helper simply fills the
/// fields the way the v2→v3 migration's input would look.
pub(crate) fn v2_record(slug: &str, path: &str) -> ProjectRecord {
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
        created_at: FIXTURE_TS.to_string(),
        updated_at: FIXTURE_TS.to_string(),
        last_seen_at: FIXTURE_TS.to_string(),
        hidden: false,
        archived: false,
        sort_preference: "recent".to_string(),
        state: ProjectState::Active,
        extra: HashMap::new(),
    }
}

/// Build a v3-shaped `ProjectRecord` keyed by canonical path with an explicit
/// `slugs` vector (the union of all discovered slugs for this path).
pub(crate) fn v3_record(canonical_path: &str, slugs: Vec<String>) -> ProjectRecord {
    ProjectRecord {
        id: canonical_path.to_string(),
        path: canonical_path.to_string(),
        canonical_path: canonical_path.to_string(),
        slugs,
        display_path: canonical_path.to_string(),
        display_name: canonical_path.to_string(),
        group_id: None,
        sort_order: 0,
        tracked: true,
        config_dirs: Vec::new(),
        created_at: FIXTURE_TS.to_string(),
        updated_at: FIXTURE_TS.to_string(),
        last_seen_at: FIXTURE_TS.to_string(),
        hidden: false,
        archived: false,
        sort_preference: "recent".to_string(),
        state: ProjectState::Active,
        extra: HashMap::new(),
    }
}

/// Build a `ConfigDirRecord` with the given config-dir path and slug.
pub(crate) fn config_dir_record(path: &str, slug: &str) -> ConfigDirRecord {
    ConfigDirRecord {
        path: path.to_string(),
        project_slug: slug.to_string(),
        is_default: false,
        account_uuid: None,
        template_id: None,
    }
}

/// Build a v2-style `ProjectsFile` (version = 2, map keyed by record `id` —
/// which is the slug in v2). Used to feed the v2→v3 migration.
pub(crate) fn projects_file_v2(records: Vec<ProjectRecord>) -> ProjectsFile {
    let mut projects = HashMap::new();
    for record in records {
        projects.insert(record.id.clone(), record);
    }
    ProjectsFile {
        version: 2,
        projects,
        groups: HashMap::new(),
        extra: HashMap::new(),
    }
}

/// Build a v3 `ProjectsFile` (version = 3, map keyed by `canonical_path`).
pub(crate) fn projects_file_v3(records: Vec<ProjectRecord>) -> ProjectsFile {
    let mut projects = HashMap::new();
    for record in records {
        projects.insert(record.canonical_path.clone(), record);
    }
    ProjectsFile {
        version: 3,
        projects,
        groups: HashMap::new(),
        extra: HashMap::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn factories_produce_valid_records() {
        let v2 = v2_record("C--Development-claudius", "C:/Development/claudius");
        assert_eq!(v2.id, "C--Development-claudius");
        assert_eq!(v2.slugs, vec!["C--Development-claudius".to_string()]);
        assert_eq!(v2.canonical_path, "C:/Development/claudius");
        assert_eq!(v2.display_path, "C:/Development/claudius");
        assert_eq!(v2.last_seen_at, v2.updated_at);
        assert!(v2.tracked);
        assert!(!v2.archived);
        assert_eq!(v2.state, ProjectState::Active);

        let v3 = v3_record(
            "C:/Development/claudius",
            vec!["slug-a".to_string(), "slug-b".to_string()],
        );
        assert_eq!(v3.id, v3.canonical_path);
        assert_eq!(v3.slugs.len(), 2);

        let cdr = config_dir_record("/home/.claude", "some-slug");
        assert_eq!(cdr.project_slug, "some-slug");
        assert!(!cdr.is_default);

        let v2_file = projects_file_v2(vec![v2.clone()]);
        assert_eq!(v2_file.version, 2);
        assert!(v2_file.projects.contains_key("C--Development-claudius"));

        let v3_file = projects_file_v3(vec![v3.clone()]);
        assert_eq!(v3_file.version, 3);
        assert!(v3_file.projects.contains_key("C:/Development/claudius"));
    }
}
