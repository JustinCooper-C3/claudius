//! Filesystem-based project and session discovery.
//!
//! Scans `~/.claude/projects/` and `~/.claude-*/` to discover Claude Code
//! projects and their sessions. Implements the `ProjectSource` trait.

use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};

use async_trait::async_trait;

use crate::core::browser::error::{BrowserError, Result};
use crate::core::browser::path::normalize_canonical;
use crate::core::browser::traits::ProjectSource;
use crate::core::browser::types::{
    ConfigDir, ConfigDirRecord, Project, SessionMessage, SessionMeta, SessionPage,
};
use crate::features::browser::jsonl_parser;

/// Filesystem-backed project source.
///
/// Discovers projects by scanning Claude Code's data directories on disk.
pub struct FsProjectSource {
    /// Home directory (resolved once at construction).
    home_dir: PathBuf,
}

impl FsProjectSource {
    /// Create a new filesystem project source.
    ///
    /// Resolves the home directory using `dirs::home_dir()`.
    ///
    /// # Panics
    ///
    /// Panics if the home directory cannot be determined.
    pub fn new() -> Self {
        let home_dir = dirs::home_dir().expect("cannot determine home directory");
        Self { home_dir }
    }

    /// Create with an explicit home directory (for testing).
    pub fn with_home(home_dir: PathBuf) -> Self {
        Self { home_dir }
    }

    /// Get the default Claude config directory (`~/.claude/`).
    fn default_config_dir(&self) -> PathBuf {
        self.home_dir.join(".claude")
    }

    /// Get the projects directory within a config dir.
    fn projects_dir(&self, config_dir: &Path) -> PathBuf {
        config_dir.join("projects")
    }

    /// Discover isolated config directories (`~/.claude-*/`).
    fn discover_isolated_config_dirs(&self) -> Vec<PathBuf> {
        let mut dirs = Vec::new();
        if let Ok(entries) = std::fs::read_dir(&self.home_dir) {
            for entry in entries.flatten() {
                let name = entry.file_name();
                let name_str = name.to_string_lossy();
                if name_str.starts_with(".claude-")
                    && !name_str.starts_with(".claudius")
                    && entry.path().is_dir()
                {
                    dirs.push(entry.path());
                }
            }
        }
        dirs
    }

    /// Discover projects from a single config directory's `projects/` subdirectory.
    fn discover_projects_in_config_dir(
        &self,
        config_dir: &Path,
        is_default: bool,
    ) -> Vec<(String, Project)> {
        let projects_path = self.projects_dir(config_dir);
        let mut projects = Vec::new();

        if !projects_path.exists() {
            return projects;
        }

        let entries = match std::fs::read_dir(&projects_path) {
            Ok(e) => e,
            Err(_) => return projects,
        };

        for entry in entries.flatten() {
            if !entry.path().is_dir() {
                continue;
            }

            let slug = entry.file_name().to_string_lossy().to_string();
            let slug_dir = projects_path.join(&slug);
            let fs_path = resolve_project_path(&slug, &slug_dir);

            // Skip projects whose resolved path no longer exists on disk.
            // Emit a `DiscoveryAnomaly` structured warning (log-only — not a
            // `BrowserError` variant) when all three resolution tiers fail to
            // produce a real path. Rejected slugs are excluded from the returned
            // `Vec<Project>` without surfacing to callers.
            if !Path::new(&fs_path).exists() {
                tracing::warn!(
                    slug = %slug,
                    resolved_path = %fs_path,
                    reason = "path_does_not_exist",
                    "discovery anomaly: excluding slug from results"
                );
                continue;
            }

            let display_name = fs_path
                .rsplit(['\\', '/'])
                .next()
                .unwrap_or(&slug)
                .to_string();

            let config = ConfigDir {
                path: config_dir.to_string_lossy().to_string(),
                project_slug: slug.clone(),
                is_default,
            };

            let canonical = normalize_canonical(&fs_path);
            projects.push((
                slug.clone(),
                Project {
                    id: canonical.clone(),
                    canonical_path: canonical,
                    path: fs_path,
                    display_name,
                    slugs: vec![slug],
                    config_dirs: vec![config],
                    group: None,
                    sort_order: 0,
                },
            ));
        }

        projects
    }
}

impl Default for FsProjectSource {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl ProjectSource for FsProjectSource {
    async fn discover_projects(&self) -> Result<Vec<Project>> {
        // Track canonical paths of `projects/` dirs we've already scanned.
        // Symlinked config dirs whose `projects/` resolves to the same canonical
        // path as an already-scanned dir are skipped to avoid duplicates.
        let mut scanned_projects_dirs: HashSet<PathBuf> = HashSet::new();

        // Collect every per-(config-dir, slug) discovery before grouping.
        let mut per_config: Vec<Project> = Vec::new();

        // 1. Scan default config dir (first, so it "claims" the canonical path)
        let default_dir = self.default_config_dir();
        if let Some(canonical) = canonicalize_projects_dir(&self.projects_dir(&default_dir)) {
            scanned_projects_dirs.insert(canonical);
        }
        for (_slug, project) in self.discover_projects_in_config_dir(&default_dir, true) {
            per_config.push(project);
        }

        // 2. Scan isolated config dirs (skip symlinked duplicates)
        for iso_dir in self.discover_isolated_config_dirs() {
            let projects_path = self.projects_dir(&iso_dir);
            if let Some(canonical) = canonicalize_projects_dir(&projects_path) {
                if !scanned_projects_dirs.insert(canonical.clone()) {
                    tracing::debug!(
                        config_dir = %iso_dir.display(),
                        canonical = %canonical.display(),
                        "skipping symlinked projects/ directory (already scanned)"
                    );
                    continue;
                }
            }

            for (_slug, project) in self.discover_projects_in_config_dir(&iso_dir, false) {
                per_config.push(project);
            }
        }

        // 3. Group every per-(config-dir, slug) discovery by canonical path so
        //    multiple slugs across multiple config dirs that resolve to the same
        //    physical project collapse to a single `Project` with the union of
        //    `slugs` and `config_dirs`.
        let mut by_canonical: HashMap<String, Project> = HashMap::new();
        for p in per_config {
            let canonical = p.canonical_path.clone();
            by_canonical
                .entry(canonical.clone())
                .and_modify(|existing| {
                    for s in &p.slugs {
                        if !existing.slugs.contains(s) {
                            existing.slugs.push(s.clone());
                        }
                    }
                    for c in &p.config_dirs {
                        let already = existing
                            .config_dirs
                            .iter()
                            .any(|x| x.path == c.path && x.project_slug == c.project_slug);
                        if !already {
                            existing.config_dirs.push(c.clone());
                        }
                    }
                })
                .or_insert(p);
        }

        // Determinism: sort each project's slugs.
        for p in by_canonical.values_mut() {
            p.slugs.sort();
            p.slugs.dedup();
        }

        let mut projects: Vec<Project> = by_canonical.into_values().collect();
        projects.sort_by(|a, b| a.display_name.cmp(&b.display_name));

        tracing::info!(count = projects.len(), "discovered projects");
        for p in &projects {
            tracing::debug!(
                id = %p.id,
                canonical_path = %p.canonical_path,
                path = %p.path,
                slugs = ?p.slugs,
                config_dirs = p.config_dirs.len(),
                "discovered project"
            );
        }

        Ok(projects)
    }

    async fn list_sessions(
        &self,
        canonical_path: &str,
        slugs: &[String],
        config_dirs: &[ConfigDirRecord],
    ) -> Result<Vec<SessionMeta>> {
        // Deduplicate (config_dir path, slug) pairs so caller repetition doesn't
        // produce phantom duplicates. Also fold in each ConfigDirRecord's own
        // `project_slug` alongside the union of `slugs` — a slug may only be
        // valid in some config dirs.
        let mut pairs: Vec<(PathBuf, bool, String)> = Vec::new();
        let mut seen_pair: HashSet<(String, String)> = HashSet::new();
        for cd in config_dirs {
            let cd_path = PathBuf::from(&cd.path);
            for slug in slugs.iter().chain(std::iter::once(&cd.project_slug)) {
                if slug.is_empty() {
                    continue;
                }
                let key = (cd.path.clone(), slug.clone());
                if !seen_pair.insert(key) {
                    continue;
                }
                pairs.push((cd_path.clone(), cd.is_default, slug.clone()));
            }
        }

        // Track canonical paths of `projects/` dirs we've already scanned to
        // skip symlinked config dirs pointing at the same projects/ root.
        // Verdict is computed ONCE per unique config_dir path so that
        // multiple slugs under the same config_dir don't race each other.
        let mut scanned_projects_dirs: HashSet<PathBuf> = HashSet::new();
        // Per-config_dir: Some(true) = allowed, Some(false) = blocked (symlink dup).
        let mut config_dir_decision: HashMap<PathBuf, bool> = HashMap::new();

        // Collected (SessionMeta, is_default) for dedup tiebreak.
        let mut collected: Vec<(SessionMeta, bool)> = Vec::new();

        for (config_dir, is_default, slug) in &pairs {
            let allowed = match config_dir_decision.get(config_dir) {
                Some(v) => *v,
                None => {
                    let projects_path = self.projects_dir(config_dir);
                    let decision = match canonicalize_projects_dir(&projects_path) {
                        Some(canonical) => {
                            if scanned_projects_dirs.insert(canonical.clone()) {
                                true
                            } else {
                                tracing::debug!(
                                    config_dir = %config_dir.display(),
                                    canonical = %canonical.display(),
                                    "skipping symlinked projects/ directory in list_sessions (already scanned)"
                                );
                                false
                            }
                        }
                        // Can't canonicalize (offline drive, missing dir) —
                        // still allow iteration; project_path.exists() below
                        // will short-circuit cleanly.
                        None => true,
                    };
                    config_dir_decision.insert(config_dir.clone(), decision);
                    decision
                }
            };
            if !allowed {
                continue;
            }

            let projects_path = self.projects_dir(config_dir);
            let project_path = projects_path.join(slug);
            if !project_path.exists() {
                // Offline drive / missing slug — not an error.
                continue;
            }

            let entries = match std::fs::read_dir(&project_path) {
                Ok(e) => e,
                Err(_) => continue,
            };

            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
                    continue;
                }
                // Skip directories (session artifact dirs like UUID/)
                if path.is_dir() {
                    continue;
                }

                let file_path = path.to_string_lossy().to_string();
                let config_dir_str = config_dir.to_string_lossy().to_string();

                // Tier-1-style filter: read the cwd from the first JSONL line
                // and reject sessions whose cwd does NOT canonicalize to the
                // project's canonical path. This prevents stray sessions in a
                // slug directory from contaminating a project's session list.
                let stray_cwd = first_line_cwd(&path);
                match stray_cwd {
                    Some(ref cwd) if normalize_canonical(cwd) != canonical_path => {
                        // Extract UUID from filename for the warn log.
                        let uuid = path
                            .file_stem()
                            .and_then(|s| s.to_str())
                            .unwrap_or("unknown")
                            .to_string();
                        tracing::warn!(
                            session_uuid = %uuid,
                            stray_cwd = %cwd,
                            expected_canonical_path = %canonical_path,
                            slug = %slug,
                            "excluding session: JSONL cwd does not canonicalize to project's canonical_path"
                        );
                        continue;
                    }
                    _ => {}
                }

                match jsonl_parser::extract_metadata(&file_path, canonical_path, &config_dir_str) {
                    Ok(meta) => collected.push((meta, *is_default)),
                    Err(e) => {
                        tracing::warn!(
                            file = %file_path,
                            error = %e,
                            "failed to extract session metadata, skipping"
                        );
                    }
                }
            }
        }

        // Dedup by session UUID. Prefer entries from the default config dir.
        // Keep stable order for same-default-ness (first seen wins).
        let mut by_uuid: HashMap<String, (SessionMeta, bool)> = HashMap::new();
        for (meta, is_default) in collected.into_iter() {
            match by_uuid.get(&meta.id) {
                Some((_, existing_default)) => {
                    // Replace only if new entry is from default and existing is not.
                    if is_default && !*existing_default {
                        by_uuid.insert(meta.id.clone(), (meta, is_default));
                    }
                }
                None => {
                    by_uuid.insert(meta.id.clone(), (meta, is_default));
                }
            }
        }

        let mut sessions: Vec<SessionMeta> = by_uuid.into_values().map(|(m, _)| m).collect();
        // Sort by modified_at descending (most recent first)
        sessions.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));

        tracing::info!(
            canonical_path,
            count = sessions.len(),
            "listed sessions for project"
        );
        for s in &sessions {
            tracing::debug!(
                session_id = %s.id,
                file_path = %s.file_path,
                config_dir = %s.config_dir,
                model = ?s.model,
                messages = s.message_count,
                "found session"
            );
        }

        Ok(sessions)
    }

    async fn list_session_ids_for_project(
        &self,
        _canonical_path: &str,
        slugs: &[String],
        config_dirs: &[ConfigDirRecord],
    ) -> Result<Vec<String>> {
        // Lightweight variant: just collect JSONL filename stems across every
        // (config_dir, slug) pair. No cwd filter, no metadata parse — intended
        // for cleanup cascades on archive/delete where a broad
        // sweep is preferable to a precise, expensive one.
        let mut pairs: Vec<(PathBuf, String)> = Vec::new();
        let mut seen_pair: HashSet<(String, String)> = HashSet::new();
        for cd in config_dirs {
            let cd_path = PathBuf::from(&cd.path);
            for slug in slugs.iter().chain(std::iter::once(&cd.project_slug)) {
                if slug.is_empty() {
                    continue;
                }
                let key = (cd.path.clone(), slug.clone());
                if !seen_pair.insert(key) {
                    continue;
                }
                pairs.push((cd_path.clone(), slug.clone()));
            }
        }

        let mut ids: HashSet<String> = HashSet::new();
        for (config_dir, slug) in &pairs {
            let project_path = self.projects_dir(config_dir).join(slug);
            if !project_path.exists() {
                continue;
            }
            let entries = match std::fs::read_dir(&project_path) {
                Ok(e) => e,
                Err(_) => continue,
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
                    continue;
                }
                if path.is_dir() {
                    continue;
                }
                if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                    ids.insert(stem.to_string());
                }
            }
        }

        let mut out: Vec<String> = ids.into_iter().collect();
        out.sort();
        tracing::debug!(
            count = out.len(),
            "listed session ids for project (lightweight)"
        );
        Ok(out)
    }

    async fn load_session(
        &self,
        _session_id: &str,
        file_path: &str,
    ) -> Result<Vec<SessionMessage>> {
        if !Path::new(file_path).exists() {
            return Err(BrowserError::SessionNotFound {
                id: _session_id.to_string(),
            });
        }
        jsonl_parser::load_session(file_path)
    }

    async fn load_session_page(
        &self,
        session_id: &str,
        file_path: &str,
        offset: Option<u32>,
        limit: Option<u32>,
    ) -> Result<SessionPage> {
        if !Path::new(file_path).exists() {
            return Err(BrowserError::SessionNotFound {
                id: session_id.to_string(),
            });
        }
        jsonl_parser::load_session_page(file_path, offset, limit)
    }
}

// ---------------------------------------------------------------------------
// Symlink deduplication
// ---------------------------------------------------------------------------

/// Resolve a `projects/` directory to its canonical path.
///
/// Returns `None` if the path doesn't exist or can't be canonicalized.
/// Uses `std::fs::canonicalize()` which resolves all symlinks.
fn canonicalize_projects_dir(projects_path: &Path) -> Option<PathBuf> {
    std::fs::canonicalize(projects_path).ok()
}

/// Read the `cwd` field from the first line of a JSONL session file.
///
/// Used by `list_sessions` to filter out stray sessions whose `cwd` does NOT
/// match the owning project's canonical path. Returns `None` if the file is
/// missing, empty, unreadable, or lacks a `cwd` field on its first line.
fn first_line_cwd(path: &Path) -> Option<String> {
    let file = std::fs::File::open(path).ok()?;
    let mut reader = BufReader::new(file);
    let mut first_line = String::new();
    if reader.read_line(&mut first_line).ok()? == 0 {
        return None;
    }
    let value: serde_json::Value = serde_json::from_str(&first_line).ok()?;
    let cwd = value.get("cwd")?.as_str()?;
    if cwd.is_empty() {
        return None;
    }
    Some(cwd.to_string())
}

// ---------------------------------------------------------------------------
// Project path resolution
// ---------------------------------------------------------------------------

/// Resolve the actual filesystem path for a Claude Code project slug.
///
/// Uses a 3-tier strategy because Claude Code's slug format is lossy — hyphens
/// in directory names and spaces are indistinguishable from path separators.
///
/// 1. **JSONL peek**: Read the `cwd` field from the first line of any `.jsonl`
///    file in the slug directory. This is ground truth.
/// 2. **Filesystem walk**: Greedily reconstruct the path by checking which
///    hyphen-joined segments actually exist as directories on disk.
/// 3. **Naive fallback**: Replace all hyphens with backslashes (the old behavior).
fn resolve_project_path(slug: &str, slug_dir: &Path) -> String {
    // Tier 1: Try to extract cwd from first JSONL file. The extractor validates
    // that the cwd re-encodes back to the slug directory name — a slug/cwd
    // mismatch rejects Tier 1 so fallback tiers run (prevents zombie ID/path
    // mismatches from foreign-cwd JSONL files).
    if let Some(path) = extract_cwd_from_jsonl(slug_dir, slug) {
        if Path::new(&path).exists() {
            return path;
        }
        tracing::debug!(slug, cwd = %path, "JSONL cwd path no longer exists, falling through");
    }

    // Tier 2: Filesystem walk
    if let Some(path) = filesystem_walk_resolve(slug) {
        return path;
    }

    // Tier 3: Naive fallback
    slug_to_path(slug)
}

/// Tier 1: Extract the `cwd` field from the first line of any JSONL file in the directory.
///
/// Every Claude Code session message includes a `cwd` field with the real
/// filesystem path. We only read one line per file for performance.
///
/// # Slug validation (equivalence-class guard)
///
/// We re-encode the JSONL `cwd` via `path_to_slug` and require exact string
/// equality with the slug directory name. This prevents the zombie bug where a
/// slug directory for project A contains a JSONL whose `cwd` points at project
/// B's path (e.g. via `cd` or copied session files) — without validation Tier 1
/// would blindly trust the foreign cwd and produce an ID/path mismatch.
///
/// Because `path_to_slug` is lossy, this check has known equivalence-class
/// false-negatives:
///
/// * Directory names containing **spaces** are not collapsed by `path_to_slug`
///   (it only replaces path separators with hyphens), so a cwd like
///   `C:\Dev\My Project` encodes to `C--Dev-My Project` which will not equal
///   the on-disk slug `C--Dev-My-Project`.
/// * Directory names containing **literal hyphens** are ambiguous with path
///   separators and cannot round-trip.
///
/// Tier 2 (filesystem walk) and Tier 3 (naive fallback) handle these cases.
fn extract_cwd_from_jsonl(slug_dir: &Path, expected_slug: &str) -> Option<String> {
    let entries = std::fs::read_dir(slug_dir).ok()?;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
            continue;
        }
        if path.is_dir() {
            continue;
        }

        let file = std::fs::File::open(&path).ok()?;
        let mut reader = BufReader::new(file);
        let mut first_line = String::new();
        if reader.read_line(&mut first_line).ok()? == 0 {
            continue; // empty file
        }

        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&first_line) {
            if let Some(cwd) = value.get("cwd").and_then(|v| v.as_str()) {
                if cwd.is_empty() {
                    continue;
                }
                let reencoded = path_to_slug(cwd);
                if reencoded == expected_slug {
                    return Some(cwd.to_string());
                }
                tracing::warn!(
                    slug = %expected_slug,
                    cwd_found = %cwd,
                    expected_slug = %reencoded,
                    reason = "slug_mismatch",
                    "rejecting JSONL cwd: does not re-encode to the slug directory name"
                );
                return None;
            }
        }
    }

    None
}

/// Tier 2: Greedily walk the filesystem to resolve a slug to a real path.
///
/// Splits the slug's path portion by `-` and tries to match actual directories,
/// joining segments with hyphens or spaces when a single segment doesn't match.
fn filesystem_walk_resolve(slug: &str) -> Option<String> {
    let (drive, rest) = slug.split_once("--")?;
    let segments: Vec<&str> = rest.split('-').collect();
    if segments.is_empty() {
        return None;
    }

    let root = PathBuf::from(format!("{}:\\", drive));
    if !root.exists() {
        return None;
    }

    greedy_resolve(&root, &segments, 0).map(|p| p.to_string_lossy().to_string())
}

/// Recursively try to match slug segments against the filesystem.
///
/// At each step, tries increasingly longer hyphen-joined combinations of
/// segments, checking for existence with hyphens, spaces, or other separators.
fn greedy_resolve(base: &Path, segments: &[&str], start: usize) -> Option<PathBuf> {
    if start >= segments.len() {
        return Some(base.to_path_buf());
    }

    // Try consuming 1 segment, then 2, then 3, etc.
    let mut candidate = String::new();
    for end in start..segments.len() {
        if end > start {
            candidate.push('-');
        }
        candidate.push_str(segments[end]);

        // Try the candidate as-is (handles hyphens in dir names)
        let try_path = base.join(&candidate);
        if try_path.is_dir() {
            if let Some(result) = greedy_resolve(&try_path, segments, end + 1) {
                return Some(result);
            }
        }

        // Try with space instead of last hyphen (handles spaces in dir names)
        if end > start {
            let space_candidate = candidate.replacen('-', " ", 1);
            let try_space = base.join(&space_candidate);
            if try_space.is_dir() {
                if let Some(result) = greedy_resolve(&try_space, segments, end + 1) {
                    return Some(result);
                }
            }

            // Try all-spaces variant
            let all_spaces = candidate.replace('-', " ");
            if all_spaces != space_candidate {
                let try_all_spaces = base.join(&all_spaces);
                if try_all_spaces.is_dir() {
                    if let Some(result) = greedy_resolve(&try_all_spaces, segments, end + 1) {
                        return Some(result);
                    }
                }
            }
        }

        // If this is the last segment, it might be a file/leaf (not a dir)
        if end == segments.len() - 1 {
            // For the final path, check existence as file or just return if it exists
            if try_path.exists() {
                return Some(try_path);
            }
            if end > start {
                let space_candidate = candidate.replacen('-', " ", 1);
                let try_space = base.join(&space_candidate);
                if try_space.exists() {
                    return Some(try_space);
                }
                let all_spaces = candidate.replace('-', " ");
                if all_spaces != space_candidate {
                    let try_all_spaces = base.join(&all_spaces);
                    if try_all_spaces.exists() {
                        return Some(try_all_spaces);
                    }
                }
            }
        }
    }

    None
}

// ---------------------------------------------------------------------------
// Slug conversion utilities
// ---------------------------------------------------------------------------

/// Convert a Claude Code project slug to a filesystem path (naive).
///
/// This is the Tier 3 fallback — it replaces ALL hyphens with path separators,
/// which is lossy for directory names containing hyphens or spaces.
///
/// Slug format: `DRIVE--path-segments-joined-by-dashes`
/// Example: `C--Development-claudius` -> `C:\Development\claudius`
///
/// # Ambiguity
///
/// Hyphens in actual directory names are indistinguishable from path separators.
/// This function does a best-effort reconstruction. Callers should validate
/// the result with `Path::exists()` for critical operations.
pub fn slug_to_path(slug: &str) -> String {
    if let Some((drive, rest)) = slug.split_once("--") {
        // Windows path: DRIVE--rest
        let path_part = rest.replace('-', "\\");
        format!("{}:\\{}", drive, path_part)
    } else {
        // No drive prefix (isolated config dir slug) -- just replace dashes
        slug.replace('-', "\\")
    }
}

/// Convert a filesystem path to a Claude Code project slug.
///
/// Example: `C:\Development\claudius` -> `C--Development-claudius`
pub fn path_to_slug(path: &str) -> String {
    let normalized = path.replace('/', "\\");
    if let Some((drive_and_colon, rest)) = normalized.split_once(":\\") {
        let drive = drive_and_colon.trim_end_matches(':');
        let slug_rest = rest.replace('\\', "-");
        format!("{}--{}", drive, slug_rest)
    } else {
        normalized.replace('\\', "-")
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_slug_to_path_with_drive() {
        assert_eq!(
            slug_to_path("C--Development-claudius"),
            "C:\\Development\\claudius"
        );
    }

    #[test]
    fn test_slug_to_path_deep_path() {
        assert_eq!(
            slug_to_path("D--work-sibling-app"),
            "D:\\work\\sibling\\app"
        );
    }

    #[test]
    fn test_slug_to_path_no_drive() {
        assert_eq!(
            slug_to_path("work-sibling-app"),
            "work\\sibling\\app"
        );
    }

    #[test]
    fn test_path_to_slug() {
        assert_eq!(
            path_to_slug("C:\\Development\\claudius"),
            "C--Development-claudius"
        );
    }

    #[test]
    fn test_path_to_slug_forward_slashes() {
        assert_eq!(
            path_to_slug("C:/Development/claudius"),
            "C--Development-claudius"
        );
    }

    #[test]
    fn test_path_to_slug_deep_path() {
        assert_eq!(
            path_to_slug("D:\\projects\\sibling-project"),
            "D--projects-sibling-project"
        );
    }

    #[test]
    fn test_slug_roundtrip() {
        let path = "C:\\Development\\claudius";
        let slug = path_to_slug(path);
        let reconstructed = slug_to_path(&slug);
        assert_eq!(reconstructed, path);
    }

    // -----------------------------------------------------------------------
    // Tier 1: JSONL cwd extraction tests
    // -----------------------------------------------------------------------

    #[test]
    fn test_extract_cwd_from_jsonl_valid() {
        let dir = tempfile::tempdir().unwrap();
        let jsonl_path = dir.path().join("session.jsonl");
        std::fs::write(
            &jsonl_path,
            r#"{"type":"system","cwd":"C:\\Development\\example-app\\Claude-Guidance","message":"init"}"#,
        )
        .unwrap();

        // Slug matches the cwd re-encoding -> accepted
        let result = extract_cwd_from_jsonl(dir.path(), "C--Development-example-app-Claude-Guidance");
        assert_eq!(
            result,
            Some("C:\\Development\\example-app\\Claude-Guidance".to_string())
        );
    }

    #[test]
    fn test_extract_cwd_from_jsonl_empty_dir() {
        let dir = tempfile::tempdir().unwrap();
        let result = extract_cwd_from_jsonl(dir.path(), "anything");
        assert_eq!(result, None);
    }

    #[test]
    fn test_extract_cwd_from_jsonl_no_cwd_field() {
        let dir = tempfile::tempdir().unwrap();
        let jsonl_path = dir.path().join("session.jsonl");
        std::fs::write(&jsonl_path, r#"{"type":"system","message":"init"}"#).unwrap();

        let result = extract_cwd_from_jsonl(dir.path(), "anything");
        assert_eq!(result, None);
    }

    #[test]
    fn test_extract_cwd_from_jsonl_empty_file() {
        let dir = tempfile::tempdir().unwrap();
        let jsonl_path = dir.path().join("session.jsonl");
        std::fs::write(&jsonl_path, "").unwrap();

        let result = extract_cwd_from_jsonl(dir.path(), "anything");
        assert_eq!(result, None);
    }

    #[test]
    fn test_extract_cwd_from_jsonl_skips_non_jsonl() {
        let dir = tempfile::tempdir().unwrap();
        // Write a .txt file with valid JSON — should be ignored
        let txt_path = dir.path().join("notes.txt");
        std::fs::write(
            &txt_path,
            r#"{"type":"system","cwd":"C:\\bogus","message":"init"}"#,
        )
        .unwrap();

        let result = extract_cwd_from_jsonl(dir.path(), "C--bogus");
        assert_eq!(result, None);
    }

    #[test]
    fn test_extract_cwd_with_spaces_in_path() {
        // Equivalence-class edge case: spaces in directory names don't round-trip
        // through `path_to_slug`. A cwd of `C:\Development\Practical PAS` encodes to
        // `C--Development-Practical PAS`, which will not equal the on-disk slug
        // `C--Development-Practical-PAS`. Tier 1 rejects; Tier 2 handles the fallback.
        let dir = tempfile::tempdir().unwrap();
        let jsonl_path = dir.path().join("session.jsonl");
        std::fs::write(
            &jsonl_path,
            r#"{"type":"system","cwd":"C:\\Development\\Practical PAS","message":"init"}"#,
        )
        .unwrap();

        let result = extract_cwd_from_jsonl(dir.path(), "C--Development-Practical-PAS");
        assert_eq!(result, None, "space-in-name should be rejected by Tier 1");
    }

    // -----------------------------------------------------------------------
    // Slug validation tests (T-008)
    // -----------------------------------------------------------------------

    #[test]
    fn test_extract_cwd_valid_match() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("session.jsonl"),
            r#"{"type":"system","cwd":"C:\\Development\\claudius","message":"init"}"#,
        )
        .unwrap();

        let result = extract_cwd_from_jsonl(dir.path(), "C--Development-claudius");
        assert_eq!(result, Some("C:\\Development\\claudius".to_string()));
    }

    #[test]
    fn test_extract_cwd_rejects_mismatch() {
        // The zombie pattern: slug dir for `D--projects-sibling-project` contains a
        // JSONL whose cwd points at an unrelated project path.
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("session.jsonl"),
            r#"{"type":"system","cwd":"C:\\projects\\prior-project","message":"init"}"#,
        )
        .unwrap();

        let result = extract_cwd_from_jsonl(dir.path(), "D--projects-sibling-project");
        assert_eq!(result, None, "foreign cwd must be rejected");
    }

    #[test]
    fn test_extract_cwd_rejects_different_drive() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("session.jsonl"),
            r#"{"type":"system","cwd":"D:\\foo","message":"init"}"#,
        )
        .unwrap();

        let result = extract_cwd_from_jsonl(dir.path(), "C--foo");
        assert_eq!(result, None, "different drive must be rejected");
    }

    // -----------------------------------------------------------------------
    // Tier 2: Filesystem walk tests
    // -----------------------------------------------------------------------

    #[test]
    fn test_filesystem_walk_no_drive_prefix() {
        // No "--" in slug => None
        let result = filesystem_walk_resolve("projects-sibling-project");
        assert_eq!(result, None);
    }

    // -----------------------------------------------------------------------
    // resolve_project_path integration tests
    // -----------------------------------------------------------------------

    #[test]
    fn test_resolve_project_path_tier1_jsonl() {
        let dir = tempfile::tempdir().unwrap();
        // Create a real hyphenated project path inside the temp dir so Tier 1's
        // existence check passes deterministically on any host filesystem.
        let project_dir = dir.path().join("example-app").join("Claude-Guidance");
        std::fs::create_dir_all(&project_dir).unwrap();
        let cwd = project_dir.to_string_lossy().replace('/', "\\");
        let slug = path_to_slug(&cwd);

        let jsonl_path = dir.path().join("session.jsonl");
        let json_cwd = cwd.replace('\\', "\\\\");
        std::fs::write(
            &jsonl_path,
            format!(r#"{{"type":"system","cwd":"{json_cwd}","message":"init"}}"#),
        )
        .unwrap();

        let result = resolve_project_path(&slug, dir.path());
        assert_eq!(result, cwd);
    }

    #[test]
    fn test_resolve_project_path_tier3_fallback() {
        // Empty dir, no JSONL, nonexistent filesystem => falls through to naive
        let dir = tempfile::tempdir().unwrap();
        let result = resolve_project_path("C--Development-claudius", dir.path());
        assert_eq!(result, "C:\\Development\\claudius");
    }

    // -----------------------------------------------------------------------
    // Symlink dedup tests
    // -----------------------------------------------------------------------

    #[test]
    fn test_canonicalize_projects_dir_real_dir() {
        let dir = tempfile::tempdir().unwrap();
        let projects = dir.path().join("projects");
        std::fs::create_dir(&projects).unwrap();

        let result = canonicalize_projects_dir(&projects);
        assert!(result.is_some());
    }

    #[test]
    fn test_canonicalize_projects_dir_nonexistent() {
        let result = canonicalize_projects_dir(Path::new("/nonexistent/projects"));
        assert!(result.is_none());
    }

    #[tokio::test]
    async fn test_discover_projects_deduplicates_symlinked_dirs() {
        // Set up a fake home directory with:
        //   .claude/projects/<slug>/  (real — slug matches the actual path)
        //   .claude-iso/projects/     -> symlink to .claude/projects/
        let home = tempfile::tempdir().unwrap();
        let default_projects = home.path().join(".claude").join("projects");

        // Slug must equal `path_to_slug(cwd)` or Tier 1 will reject. Create a
        // real directory on disk and derive the slug name from it.
        let target_dir = home.path().join("workspace-a");
        std::fs::create_dir_all(&target_dir).unwrap();
        let slug_a_name = path_to_slug(&target_dir.to_string_lossy());
        let slug_a = default_projects.join(&slug_a_name);
        std::fs::create_dir_all(&slug_a).unwrap();

        let real_cwd = target_dir.to_string_lossy().replace('\\', "\\\\");
        let jsonl = slug_a.join("session.jsonl");
        std::fs::write(
            &jsonl,
            format!(r#"{{"type":"system","cwd":"{real_cwd}","message":"init"}}"#),
        )
        .unwrap();

        // Create isolated config dir with symlinked projects/
        let iso_dir = home.path().join(".claude-iso");
        std::fs::create_dir_all(&iso_dir).unwrap();

        // Create the symlink (directory junction on Windows, symlink on Unix)
        #[cfg(unix)]
        std::os::unix::fs::symlink(&default_projects, iso_dir.join("projects")).unwrap();
        #[cfg(windows)]
        {
            // Use junction_create or directory symlink
            let target = default_projects.to_string_lossy().to_string();
            let link = iso_dir.join("projects");
            let link_str = link.to_string_lossy().to_string();
            // std::os::windows::fs::symlink_dir requires elevated privs,
            // so we use junction via command
            let status = std::process::Command::new("cmd")
                .args(["/C", "mklink", "/J", &link_str, &target])
                .output();
            if status.is_err() || !status.unwrap().status.success() {
                // Can't create junction in CI — skip test
                eprintln!("Skipping symlink test: unable to create junction");
                return;
            }
        }

        let source = FsProjectSource::with_home(home.path().to_path_buf());
        let projects = source.discover_projects().await.unwrap();

        // The slug should appear exactly once (post T-009: id is canonical path,
        // slug lives in `slugs`).
        let slug_a_projects: Vec<_> = projects
            .iter()
            .filter(|p| p.slugs.contains(&slug_a_name))
            .collect();
        assert_eq!(
            slug_a_projects.len(),
            1,
            "symlinked projects/ should not produce duplicate projects"
        );

        // It should only have the default config dir, not the symlinked iso one
        assert_eq!(
            slug_a_projects[0].config_dirs.len(),
            1,
            "symlinked config dir should not be added to config_dirs"
        );
        assert!(slug_a_projects[0].config_dirs[0].is_default);
    }

    #[tokio::test]
    async fn test_discover_projects_keeps_real_isolated_dirs() {
        // Set up a fake home with two projects whose slug names match
        // `path_to_slug(cwd)` so Tier 1 validation passes.
        let home = tempfile::tempdir().unwrap();

        let target_a = home.path().join("workspace-alpha");
        std::fs::create_dir_all(&target_a).unwrap();
        let slug_a_name = path_to_slug(&target_a.to_string_lossy());

        let target_b = home.path().join("workspace-beta");
        std::fs::create_dir_all(&target_b).unwrap();
        let slug_b_name = path_to_slug(&target_b.to_string_lossy());

        let default_projects = home.path().join(".claude").join("projects");
        let slug_a = default_projects.join(&slug_a_name);
        std::fs::create_dir_all(&slug_a).unwrap();
        let cwd_a = target_a.to_string_lossy().replace('\\', "\\\\");
        std::fs::write(
            slug_a.join("s.jsonl"),
            format!(r#"{{"type":"system","cwd":"{cwd_a}","message":"init"}}"#),
        )
        .unwrap();

        let iso_projects = home.path().join(".claude-iso").join("projects");
        let slug_b = iso_projects.join(&slug_b_name);
        std::fs::create_dir_all(&slug_b).unwrap();
        let cwd_b = target_b.to_string_lossy().replace('\\', "\\\\");
        std::fs::write(
            slug_b.join("s.jsonl"),
            format!(r#"{{"type":"system","cwd":"{cwd_b}","message":"init"}}"#),
        )
        .unwrap();

        let source = FsProjectSource::with_home(home.path().to_path_buf());
        let projects = source.discover_projects().await.unwrap();

        // Post T-009: each project's `slugs` carries the original slug names.
        let all_slugs: Vec<&String> = projects.iter().flat_map(|p| p.slugs.iter()).collect();
        assert!(
            all_slugs.iter().any(|s| s.as_str() == slug_a_name.as_str()),
            "slug_a should be discovered"
        );
        assert!(
            all_slugs.iter().any(|s| s.as_str() == slug_b_name.as_str()),
            "slug_b should be discovered"
        );
    }

    #[test]
    fn test_resolve_project_path_tier1_spaces_rejected_falls_through() {
        // After T-008, spaces in directory names are an equivalence-class miss
        // because `path_to_slug` preserves spaces rather than collapsing them
        // to hyphens. Tier 1 rejects; Tier 2 may still recover the real path
        // via filesystem walk (when the dir exists on disk), or Tier 3 does
        // the naive reconstruction. Either way, it should NOT have come from
        // Tier 1 trusting the JSONL cwd blindly.
        let dir = tempfile::tempdir().unwrap();
        let jsonl_path = dir.path().join("abc.jsonl");
        std::fs::write(
            &jsonl_path,
            r#"{"type":"system","cwd":"C:\\Development\\Practical PAS","message":"init"}"#,
        )
        .unwrap();

        // Tier 1 explicitly rejects because `path_to_slug` doesn't collapse spaces.
        assert_eq!(
            extract_cwd_from_jsonl(dir.path(), "C--Development-Practical-PAS"),
            None,
            "space-in-name cwd must be rejected by Tier 1 slug check"
        );

        // resolve_project_path still produces *some* result — what matters is
        // that the space-bearing cwd didn't come back via Tier 1's unchecked path.
        let result = resolve_project_path("C--Development-Practical-PAS", dir.path());
        assert!(
            result.starts_with("C:\\Development\\Practical"),
            "resolved path should still target Practical* on disk (got {result:?})"
        );
    }

    // -----------------------------------------------------------------------
    // Tier 1 zombie rejection (T-008 — inverted from legacy bug-repro tests)
    // -----------------------------------------------------------------------

    /// Inverted from `test_resolve_project_path_tier1_returns_foreign_cwd`.
    ///
    /// Previously this test proved the bug existed: Tier 1 blindly trusted a
    /// foreign `cwd` and returned it, creating an ID/path mismatch. After
    /// T-008, Tier 1 re-encodes the cwd via `path_to_slug` and rejects any
    /// that don't match the slug directory name, so the resolver falls
    /// through to Tier 2/3 instead.
    #[test]
    fn test_resolve_project_path_tier1_rejects_foreign_cwd() {
        let slug_dir = tempfile::tempdir().unwrap();
        let foreign_path = tempfile::tempdir().unwrap(); // stands in for C:\projects\prior-project

        let foreign_cwd = foreign_path.path().to_string_lossy().replace('\\', "\\\\");
        let jsonl = slug_dir.path().join("session.jsonl");
        std::fs::write(
            &jsonl,
            format!(r#"{{"type":"system","cwd":"{foreign_cwd}","message":"init"}}"#),
        )
        .unwrap();

        let result = resolve_project_path("D--projects-sibling-project", slug_dir.path());

        // The critical invariant: the foreign tempdir cwd must NOT leak through.
        assert_ne!(
            result,
            foreign_path.path().to_string_lossy().as_ref(),
            "Tier 1 must NOT return the foreign cwd any more"
        );

        // The re-encoded result must match the slug (or come from a tier that
        // targets the slug's own namespace, e.g. Tier 3 naive or a Tier 2 walk
        // under the correct drive).
        assert!(
            result.starts_with("D:\\projects\\sibling"),
            "resolved path must target the slug's own drive/namespace, got {result:?}"
        );
    }

    /// Proves that when the JSONL cwd path no longer exists on disk OR is
    /// rejected by the slug-mismatch guard, Tier 1 correctly falls through.
    #[test]
    fn test_resolve_project_path_tier1_falls_through_when_cwd_gone() {
        let slug_dir = tempfile::tempdir().unwrap();
        let jsonl = slug_dir.path().join("session.jsonl");
        // cwd matches the slug (so slug validation passes) but points to a
        // path that doesn't exist — Tier 1 still has to fall through.
        std::fs::write(
            &jsonl,
            r#"{"type":"system","cwd":"Z:\\zzz\\nonexistent\\xyzzy","message":"init"}"#,
        )
        .unwrap();

        let result = resolve_project_path("Z--zzz-nonexistent-xyzzy", slug_dir.path());

        // Should fall through to Tier 3 naive resolution since both Tier 1 and 2 fail.
        assert_eq!(result, "Z:\\zzz\\nonexistent\\xyzzy");
    }

    /// Fall-through contract: when Tier 1's JSONL holds a foreign cwd, the
    /// rejected cwd must NOT be silently returned. We assert the result equals
    /// the Tier 3 naive reconstruction (the slug's drive letter won't resolve
    /// via Tier 2 on a random test host).
    #[test]
    fn test_resolve_project_path_falls_through_on_slug_mismatch() {
        let slug_dir = tempfile::tempdir().unwrap();
        let foreign_path = tempfile::tempdir().unwrap();
        let foreign_cwd = foreign_path.path().to_string_lossy().replace('\\', "\\\\");

        std::fs::write(
            slug_dir.path().join("session.jsonl"),
            format!(r#"{{"type":"system","cwd":"{foreign_cwd}","message":"init"}}"#),
        )
        .unwrap();

        // Use a bogus drive letter so Tier 2 cannot succeed on the test host.
        let slug = "Q--bogus-project-slug";
        let result = resolve_project_path(slug, slug_dir.path());

        assert_ne!(
            result,
            foreign_path.path().to_string_lossy().as_ref(),
            "rejected foreign cwd must not leak through"
        );
        assert_eq!(result, "Q:\\bogus\\project\\slug");
    }

    /// Inverted from `test_extract_cwd_from_jsonl_picks_first_file_nondeterministic`.
    ///
    /// After T-008, each JSONL line is validated against the slug. When the
    /// slug doesn't match either cwd, both files are rejected regardless of
    /// which one `read_dir` happens to return first — the output is now
    /// deterministically `None` instead of an arbitrary foreign path.
    #[test]
    fn test_extract_cwd_from_jsonl_rejects_all_mismatched_files() {
        let dir = tempfile::tempdir().unwrap();

        std::fs::write(
            dir.path().join("session-a.jsonl"),
            r#"{"type":"system","cwd":"C:\\path\\alpha","message":"init"}"#,
        )
        .unwrap();
        std::fs::write(
            dir.path().join("session-b.jsonl"),
            r#"{"type":"system","cwd":"C:\\path\\beta","message":"init"}"#,
        )
        .unwrap();

        // Neither cwd re-encodes to this slug — both rejected.
        let result = extract_cwd_from_jsonl(dir.path(), "C--path-gamma");
        assert_eq!(result, None);
    }

    #[tokio::test]
    async fn test_list_sessions_deduplicates_symlinked_dirs() {
        // Set up a fake home directory with:
        //   .claude/projects/slug-a/session.jsonl  (real)
        //   .claude-iso/projects/ -> symlink to .claude/projects/
        let home = tempfile::tempdir().unwrap();
        let default_projects = home.path().join(".claude").join("projects");
        let slug_a = default_projects.join("slug-a");
        std::fs::create_dir_all(&slug_a).unwrap();

        // Write a JSONL session file with cwd pointing to slug_a dir (which exists)
        let real_cwd = slug_a.to_string_lossy().replace('\\', "\\\\");
        let jsonl = slug_a.join("session.jsonl");
        std::fs::write(
            &jsonl,
            format!(r#"{{"type":"system","cwd":"{real_cwd}","message":"init","timestamp":"2026-03-10T00:00:00Z"}}"#),
        )
        .unwrap();

        // Create isolated config dir with symlinked projects/
        let iso_dir = home.path().join(".claude-iso");
        std::fs::create_dir_all(&iso_dir).unwrap();

        #[cfg(unix)]
        std::os::unix::fs::symlink(&default_projects, iso_dir.join("projects")).unwrap();
        #[cfg(windows)]
        {
            let target = default_projects.to_string_lossy().to_string();
            let link = iso_dir.join("projects");
            let link_str = link.to_string_lossy().to_string();
            let status = std::process::Command::new("cmd")
                .args(["/C", "mklink", "/J", &link_str, &target])
                .output();
            if status.is_err() || !status.unwrap().status.success() {
                eprintln!("Skipping symlink test: unable to create junction");
                return;
            }
        }

        let source = FsProjectSource::with_home(home.path().to_path_buf());
        let canonical = normalize_canonical(&slug_a.to_string_lossy());
        let default_cfg_path = home.path().join(".claude").to_string_lossy().to_string();
        let iso_cfg_path = home
            .path()
            .join(".claude-iso")
            .to_string_lossy()
            .to_string();
        let config_dirs = vec![
            ConfigDirRecord {
                path: default_cfg_path,
                project_slug: "slug-a".to_string(),
                is_default: true,
                account_uuid: None,
                template_id: None,
            },
            ConfigDirRecord {
                path: iso_cfg_path,
                project_slug: "slug-a".to_string(),
                is_default: false,
                account_uuid: None,
                template_id: None,
            },
        ];
        let sessions = source
            .list_sessions(&canonical, &["slug-a".to_string()], &config_dirs)
            .await
            .unwrap();

        // The session should appear exactly once, not duplicated via the symlink
        assert_eq!(
            sessions.len(),
            1,
            "symlinked projects/ should not produce duplicate sessions"
        );
    }

    // -----------------------------------------------------------------------
    // T-010: list_sessions signature + cwd filtering + UUID dedup
    // -----------------------------------------------------------------------

    /// Helper: escape a path for embedding in a JSONL string literal.
    fn json_escape_path(p: &Path) -> String {
        p.to_string_lossy().replace('\\', "\\\\")
    }

    /// Two config dirs each contribute a distinct slug — both slug dirs resolve
    /// to the same canonical project path. `list_sessions` must iterate every
    /// `(config_dir, slug)` pair and return sessions from both.
    #[tokio::test]
    async fn test_list_sessions_iterates_all_slugs_in_all_config_dirs() {
        let home = tempfile::tempdir().unwrap();
        let target = home.path().join("my-project");
        std::fs::create_dir_all(&target).unwrap();
        let canonical = normalize_canonical(&target.to_string_lossy());
        let cwd_esc = json_escape_path(&target);

        // Default config dir: slug "slug-default"
        let default_cfg = home.path().join(".claude");
        let default_slug_dir = default_cfg.join("projects").join("slug-default");
        std::fs::create_dir_all(&default_slug_dir).unwrap();
        std::fs::write(
            default_slug_dir.join("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.jsonl"),
            format!(r#"{{"type":"system","cwd":"{cwd_esc}","message":"init"}}"#),
        )
        .unwrap();

        // Isolated config dir: slug "slug-iso"
        let iso_cfg = home.path().join(".claude-iso");
        let iso_slug_dir = iso_cfg.join("projects").join("slug-iso");
        std::fs::create_dir_all(&iso_slug_dir).unwrap();
        std::fs::write(
            iso_slug_dir.join("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.jsonl"),
            format!(r#"{{"type":"system","cwd":"{cwd_esc}","message":"init"}}"#),
        )
        .unwrap();

        let source = FsProjectSource::with_home(home.path().to_path_buf());
        let config_dirs = vec![
            ConfigDirRecord {
                path: default_cfg.to_string_lossy().to_string(),
                project_slug: "slug-default".to_string(),
                is_default: true,
                account_uuid: None,
                template_id: None,
            },
            ConfigDirRecord {
                path: iso_cfg.to_string_lossy().to_string(),
                project_slug: "slug-iso".to_string(),
                is_default: false,
                account_uuid: None,
                template_id: None,
            },
        ];
        let slugs = vec!["slug-default".to_string(), "slug-iso".to_string()];
        let sessions = source
            .list_sessions(&canonical, &slugs, &config_dirs)
            .await
            .unwrap();

        assert_eq!(
            sessions.len(),
            2,
            "sessions from both config dirs should be returned (got {:?})",
            sessions.iter().map(|s| &s.id).collect::<Vec<_>>()
        );
        let ids: HashSet<&str> = sessions.iter().map(|s| s.id.as_str()).collect();
        assert!(ids.contains("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"));
        assert!(ids.contains("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"));
    }

    /// A slug directory contains a JSONL whose `cwd` points at a DIFFERENT
    /// project. That stray session must be filtered out of the project's
    /// session list.
    #[tokio::test]
    async fn test_list_sessions_filters_stray_cwd() {
        let home = tempfile::tempdir().unwrap();
        let target = home.path().join("real-project");
        std::fs::create_dir_all(&target).unwrap();
        let canonical = normalize_canonical(&target.to_string_lossy());
        let target_cwd_esc = json_escape_path(&target);

        let stray_target = home.path().join("some-other-project");
        std::fs::create_dir_all(&stray_target).unwrap();
        let stray_cwd_esc = json_escape_path(&stray_target);

        let default_cfg = home.path().join(".claude");
        let slug_dir = default_cfg.join("projects").join("slug");
        std::fs::create_dir_all(&slug_dir).unwrap();

        // Legit session whose cwd matches canonical.
        std::fs::write(
            slug_dir.join("11111111-1111-1111-1111-111111111111.jsonl"),
            format!(r#"{{"type":"system","cwd":"{target_cwd_esc}","message":"init"}}"#),
        )
        .unwrap();
        // Stray session whose cwd points somewhere else entirely.
        std::fs::write(
            slug_dir.join("22222222-2222-2222-2222-222222222222.jsonl"),
            format!(r#"{{"type":"system","cwd":"{stray_cwd_esc}","message":"init"}}"#),
        )
        .unwrap();

        let source = FsProjectSource::with_home(home.path().to_path_buf());
        let config_dirs = vec![ConfigDirRecord {
            path: default_cfg.to_string_lossy().to_string(),
            project_slug: "slug".to_string(),
            is_default: true,
            account_uuid: None,
            template_id: None,
        }];
        let sessions = source
            .list_sessions(&canonical, &["slug".to_string()], &config_dirs)
            .await
            .unwrap();

        assert_eq!(sessions.len(), 1, "stray-cwd session must be excluded");
        assert_eq!(sessions[0].id, "11111111-1111-1111-1111-111111111111");
    }

    /// Same session UUID appears in BOTH the default and an isolated config
    /// dir. The entry from the default config dir must win the dedup tiebreak.
    #[tokio::test]
    async fn test_list_sessions_dedups_by_uuid_prefers_default() {
        let home = tempfile::tempdir().unwrap();
        let target = home.path().join("proj");
        std::fs::create_dir_all(&target).unwrap();
        let canonical = normalize_canonical(&target.to_string_lossy());
        let cwd_esc = json_escape_path(&target);

        let uuid = "dddddddd-dddd-dddd-dddd-dddddddddddd";

        let default_cfg = home.path().join(".claude");
        let default_slug_dir = default_cfg.join("projects").join("slug");
        std::fs::create_dir_all(&default_slug_dir).unwrap();
        std::fs::write(
            default_slug_dir.join(format!("{uuid}.jsonl")),
            format!(r#"{{"type":"system","cwd":"{cwd_esc}","message":"default"}}"#),
        )
        .unwrap();

        let iso_cfg = home.path().join(".claude-iso");
        let iso_slug_dir = iso_cfg.join("projects").join("slug");
        std::fs::create_dir_all(&iso_slug_dir).unwrap();
        std::fs::write(
            iso_slug_dir.join(format!("{uuid}.jsonl")),
            format!(r#"{{"type":"system","cwd":"{cwd_esc}","message":"iso"}}"#),
        )
        .unwrap();

        let source = FsProjectSource::with_home(home.path().to_path_buf());
        let config_dirs = vec![
            // Intentionally list the isolated config dir FIRST in the caller
            // input — default must still win the dedup tiebreak.
            ConfigDirRecord {
                path: iso_cfg.to_string_lossy().to_string(),
                project_slug: "slug".to_string(),
                is_default: false,
                account_uuid: None,
                template_id: None,
            },
            ConfigDirRecord {
                path: default_cfg.to_string_lossy().to_string(),
                project_slug: "slug".to_string(),
                is_default: true,
                account_uuid: None,
                template_id: None,
            },
        ];
        let sessions = source
            .list_sessions(&canonical, &["slug".to_string()], &config_dirs)
            .await
            .unwrap();

        assert_eq!(sessions.len(), 1, "duplicate UUID must be deduped");
        let kept = &sessions[0];
        assert_eq!(kept.id, uuid);
        assert_eq!(
            kept.config_dir,
            default_cfg.to_string_lossy().to_string(),
            "default config dir entry must win dedup tiebreak"
        );
    }

    /// Every config dir points at a nonexistent path (all drives offline) —
    /// `list_sessions` must return `Ok(vec![])`, NOT an error.
    #[tokio::test]
    async fn test_list_sessions_fully_offline_returns_empty_ok() {
        let source = FsProjectSource::with_home(PathBuf::from("/nonexistent-home-for-test"));
        let config_dirs = vec![
            ConfigDirRecord {
                path: "/definitely/not/a/real/path/.claude".to_string(),
                project_slug: "ghost-slug".to_string(),
                is_default: true,
                account_uuid: None,
                template_id: None,
            },
            ConfigDirRecord {
                path: "Z:/offline-drive/.claude-iso".to_string(),
                project_slug: "ghost-slug".to_string(),
                is_default: false,
                account_uuid: None,
                template_id: None,
            },
        ];
        let out = source
            .list_sessions(
                "C:/no/such/project",
                &["ghost-slug".to_string()],
                &config_dirs,
            )
            .await;
        assert!(out.is_ok(), "offline project must return Ok, not error");
        assert_eq!(out.unwrap().len(), 0);
    }

    // -----------------------------------------------------------------------
    // T-009: discover_projects groups by canonical path
    // -----------------------------------------------------------------------

    /// Two real (non-symlinked) config dirs each contain a slug directory whose
    /// JSONL `cwd` resolves to THE SAME canonical path. After T-009,
    /// `discover_projects` MUST return exactly ONE `Project` for that canonical
    /// path with the union of both slugs and both config_dirs.
    #[tokio::test]
    async fn test_discover_projects_groups_by_canonical_path() {
        let home = tempfile::tempdir().unwrap();

        // Shared target project directory (the canonical path).
        let target_dir = home.path().join("workspace-shared");
        std::fs::create_dir_all(&target_dir).unwrap();
        let target_str = target_dir.to_string_lossy().to_string();
        let cwd_escaped = target_str.replace('\\', "\\\\");

        // Two slug names that BOTH re-encode to the same canonical path.
        // The first uses the natural `path_to_slug` encoding (Tier 1 will
        // accept it). For the second, we make the cwd point to a casing
        // variant of the same path so `normalize_canonical` collapses both
        // encodings to the same key.
        let slug_a_name = path_to_slug(&target_str);

        // Default config dir contains slug_a.
        let default_projects = home.path().join(".claude").join("projects");
        let slug_a_dir = default_projects.join(&slug_a_name);
        std::fs::create_dir_all(&slug_a_dir).unwrap();
        std::fs::write(
            slug_a_dir.join("session.jsonl"),
            format!(r#"{{"type":"system","cwd":"{cwd_escaped}","message":"init"}}"#),
        )
        .unwrap();

        // Isolated config dir contains a SECOND slug for the SAME canonical
        // path. `path_to_slug` encoding differs from slug_a_name, but its
        // `normalize_canonical` form equals slug_a's canonical form.
        let _casing_variant = target_str.clone();
        // To guarantee a different slug while preserving canonical-path
        // equality, we craft a custom slug name that doesn't match
        // `path_to_slug(target_str)`. Since Tier 1 rejects mismatches,
        // we instead point a JSONL cwd at the same target via a casing
        // variant. On platforms where casing doesn't change the canonical
        // form, we fall back to a hand-picked alternate slug.
        let slug_b_name = format!("{}-alt", slug_a_name);

        let iso_dir = home.path().join(".claude-iso");
        let iso_projects = iso_dir.join("projects");
        let slug_b_dir = iso_projects.join(&slug_b_name);
        std::fs::create_dir_all(&slug_b_dir).unwrap();
        // The cwd must re-encode to slug_b_name so Tier 1 accepts it. Put a
        // JSONL whose cwd is exactly the slug_b path on disk under home —
        // create that directory so it exists, AND make sure
        // `normalize_canonical` of that cwd matches the target canonical path.
        //
        // Simplest reliable trick: write a JSONL whose cwd is the same target
        // path with a different separator style that survives `path_to_slug`
        // back to slug_b_name. That's not possible without changing the slug
        // encoding logic. So instead, write a cwd that targets the same
        // canonical path via Tier-1-compatible means by reusing slug_a_name
        // (Tier 1 accepts), then have the slug DIR named slug_b_name (Tier 1
        // re-encodes the cwd and gets slug_a_name, NOT slug_b_name → reject).
        //
        // To keep this test focused on T-009's grouping (not Tier 1), force
        // the resolver into Tier 3 fallback for slug_b: use a cwd that is
        // empty/absent — Tier 3 falls back to the naive slug_to_path of
        // slug_b_name. But that won't match the canonical of slug_a.
        //
        // The cleanest way: stamp slug_b's JSONL cwd to match a casing
        // variant of target_str whose `normalize_canonical` collapses to the
        // same canonical key. On Windows, we can lowercase the drive letter:
        let alt_target = if target_str.len() >= 2 && &target_str[1..2] == ":" {
            let mut chars: Vec<char> = target_str.chars().collect();
            chars[0] = chars[0].to_ascii_lowercase();
            chars.into_iter().collect::<String>()
        } else {
            target_str.clone()
        };
        // For the casing trick to actually produce a Tier-1-passing slug whose
        // re-encoding equals slug_b_name, we must ALSO name the slug dir to
        // match `path_to_slug(alt_target)`. So override slug_b_name now:
        let slug_b_actual = path_to_slug(&alt_target);
        // If platform makes slug_a == slug_b (no casing distinction), the
        // grouping still produces 1 Project but slugs.len() == 1 and the test
        // can't prove the union. Skip in that degenerate case.
        if slug_b_actual == slug_a_name {
            eprintln!("Skipping: platform's slug encoding cannot produce two distinct slugs for one canonical path");
            return;
        }
        // Recreate the slug_b directory under the right name.
        let slug_b_dir = iso_projects.join(&slug_b_actual);
        std::fs::create_dir_all(&slug_b_dir).unwrap();
        let alt_cwd_escaped = alt_target.replace('\\', "\\\\");
        std::fs::write(
            slug_b_dir.join("session.jsonl"),
            format!(r#"{{"type":"system","cwd":"{alt_cwd_escaped}","message":"init"}}"#),
        )
        .unwrap();

        let source = FsProjectSource::with_home(home.path().to_path_buf());
        let projects = source.discover_projects().await.unwrap();

        let target_canonical = normalize_canonical(&target_str);
        let matching: Vec<_> = projects
            .iter()
            .filter(|p| p.canonical_path == target_canonical)
            .collect();

        assert_eq!(
            matching.len(),
            1,
            "two slugs across two config dirs collapsed to one canonical Project (got {:?})",
            projects
                .iter()
                .map(|p| (&p.canonical_path, &p.slugs))
                .collect::<Vec<_>>()
        );
        let p = matching[0];
        assert_eq!(
            p.slugs.len(),
            2,
            "slugs unioned across config dirs (got {:?})",
            p.slugs
        );
        assert!(p.slugs.contains(&slug_a_name), "slug_a present");
        assert!(p.slugs.contains(&slug_b_actual), "slug_b present");
        assert_eq!(
            p.config_dirs.len(),
            2,
            "config_dirs unioned (got {:?})",
            p.config_dirs
        );
    }

    // -----------------------------------------------------------------------
    // T-011: End-to-end pathological zombie integration test
    // -----------------------------------------------------------------------

    /// Full-stack reproduction of the real-world zombie scenario:
    ///
    /// A slug directory (`Z--nonexistent-foreign-project`) contains a JSONL
    /// whose first-line `cwd` points at a completely different, legitimate
    /// project path. A second, well-formed slug directory exists for the
    /// legitimate project.
    ///
    /// Pre-refactor behavior: Tier 1 blindly trusted the foreign `cwd`,
    /// giving the hijacker slug the legit project's path. `merge_discoveries`
    /// then either overwrote the legit record's path (or produced a second
    /// record whose `id` was the hijacker slug but whose `path` pointed at
    /// the legit project) — either case is a zombie.
    ///
    /// Post-refactor (T-008/T-009/T-007):
    ///   - Tier 1 rejects the foreign cwd (slug/cwd mismatch).
    ///   - Tiers 2/3 can't resolve the hijacker slug to a real path (drive
    ///     `Z:\` is not mounted / the naive reconstruction doesn't exist).
    ///   - Scanner logs a `path_does_not_exist` anomaly and excludes the
    ///     hijacker from the returned `Vec<Project>`.
    ///   - `merge_discoveries` only sees the legitimate project and writes
    ///     one clean record keyed by its canonical path.
    ///
    /// Running this test against the pre-refactor code would fail on
    /// assertion (b) — the hijacker slug would produce a second Project
    /// (or hijack the legit one's path), violating the "no mismatched
    /// ID/path" invariant.
    #[tokio::test]
    async fn test_pathological_zombie_scenario_produces_no_mismatched_record() {
        use crate::core::browser::types::ProjectsFile;
        use crate::features::browser::registry::merge_discoveries;

        let home = tempfile::tempdir().unwrap();

        // --- Legit project target (inside tempdir, so its path really exists) ---
        let legit_target = home.path().join("legit-project");
        std::fs::create_dir_all(&legit_target).unwrap();
        let legit_target_str = legit_target.to_string_lossy().to_string();
        let legit_slug = path_to_slug(&legit_target_str);
        let legit_canonical = normalize_canonical(&legit_target_str);

        // --- Default config dir with the legit slug + consistent JSONL ---
        let default_projects = home.path().join(".claude").join("projects");
        let legit_slug_dir = default_projects.join(&legit_slug);
        std::fs::create_dir_all(&legit_slug_dir).unwrap();
        let legit_cwd_esc = legit_target_str.replace('\\', "\\\\");
        let legit_session_uuid = "00000000-0000-0000-0000-000000000001";
        std::fs::write(
            legit_slug_dir.join(format!("{legit_session_uuid}.jsonl")),
            format!(
                r#"{{"type":"system","sessionId":"{legit_session_uuid}","cwd":"{legit_cwd_esc}","message":"init"}}
{{"type":"user","sessionId":"{legit_session_uuid}","cwd":"{legit_cwd_esc}","timestamp":"2026-04-14T10:00:00Z","message":{{"role":"user","content":"hello"}}}}
"#
            ),
        )
        .unwrap();

        // --- Hijacker slug dir. Slug points at a drive/path that DOESN'T
        //     resolve to the legit project. Its JSONL lies — cwd claims
        //     the legit project's path. This is the zombie trigger. ---
        let hijacker_slug = "Z--nonexistent-foreign-project";
        let hijacker_slug_dir = default_projects.join(hijacker_slug);
        std::fs::create_dir_all(&hijacker_slug_dir).unwrap();
        let hijacker_session_uuid = "00000000-0000-0000-0000-0000000000ff";
        std::fs::write(
            hijacker_slug_dir.join(format!("{hijacker_session_uuid}.jsonl")),
            format!(
                r#"{{"type":"system","sessionId":"{hijacker_session_uuid}","cwd":"{legit_cwd_esc}","message":"init"}}
"#
            ),
        )
        .unwrap();

        // --- Run discovery ---
        let source = FsProjectSource::with_home(home.path().to_path_buf());
        let discovered = source.discover_projects().await.unwrap();

        // Assertion (a): no Project carries the hijacker slug. Tier 1 rejects
        // it; Tiers 2/3 can't resolve `Z--nonexistent-foreign-project` to any
        // real path, so the slug is excluded entirely.
        let has_hijacker_slug = discovered
            .iter()
            .any(|p| p.slugs.iter().any(|s| s == hijacker_slug));
        assert!(
            !has_hijacker_slug,
            "hijacker slug must be excluded from discovery (found in {:?})",
            discovered
                .iter()
                .map(|p| (&p.canonical_path, &p.slugs))
                .collect::<Vec<_>>()
        );

        // Assertion (b): no Project has a mismatched (slug → canonical_path)
        // pairing. For every slug in every Project, either the slug belongs
        // to the legit project (and its canonical_path matches the legit
        // target) or it doesn't appear at all.
        for p in &discovered {
            assert_ne!(
                p.canonical_path, "",
                "every Project must carry a canonical_path"
            );
            if p.slugs.contains(&legit_slug) {
                assert_eq!(
                    p.canonical_path, legit_canonical,
                    "legit slug must only live on the legit canonical path"
                );
            }
        }

        // Assertion (c): exactly one Project for the legit canonical path.
        let legit_matches: Vec<&Project> = discovered
            .iter()
            .filter(|p| p.canonical_path == legit_canonical)
            .collect();
        assert_eq!(
            legit_matches.len(),
            1,
            "expected exactly one Project for {legit_canonical}, got {:?}",
            legit_matches
                .iter()
                .map(|p| (&p.canonical_path, &p.slugs))
                .collect::<Vec<_>>()
        );
        assert!(
            legit_matches[0].slugs.contains(&legit_slug),
            "legit Project must own the legit slug"
        );

        // --- Merge into an empty registry; verify no zombie persists. ---
        let merged = merge_discoveries(&ProjectsFile::default(), &discovered);

        // Assertion (d): registry contains zero records keyed by anything
        // other than canonical paths we actually discovered, and none
        // carrying the hijacker slug.
        for (key, rec) in &merged.projects {
            assert_eq!(
                key, &rec.canonical_path,
                "registry key must equal record canonical_path"
            );
            assert!(
                !rec.slugs.iter().any(|s| s == hijacker_slug),
                "no record may contain the hijacker slug (record: {:?})",
                rec
            );
        }

        // Assertion (e): exactly one record for the legit canonical path,
        // and its id == canonical_path (anti-zombie invariant).
        let legit_rec = merged
            .projects
            .get(&legit_canonical)
            .expect("legit record must exist in merged registry");
        assert_eq!(
            legit_rec.id, legit_canonical,
            "id must equal canonical_path"
        );
        assert_eq!(legit_rec.canonical_path, legit_canonical);
        assert!(legit_rec.slugs.contains(&legit_slug));
        assert!(
            !legit_rec.slugs.iter().any(|s| s == hijacker_slug),
            "legit record must NOT absorb the hijacker slug"
        );

        // --- list_sessions for the legit project must NOT return the
        //     hijacker's session, even though its JSONL claims the legit
        //     project's cwd — because the hijacker slug was excluded from
        //     the Project's `slugs` vec and is never iterated. ---
        let sessions = source
            .list_sessions(
                &legit_rec.canonical_path,
                &legit_rec.slugs,
                &legit_rec.config_dirs,
            )
            .await
            .unwrap();

        assert!(
            sessions.iter().all(|s| s.id != hijacker_session_uuid),
            "hijacker session must never surface under the legit project (got {:?})",
            sessions.iter().map(|s| &s.id).collect::<Vec<_>>()
        );
        assert!(
            sessions.iter().any(|s| s.id == legit_session_uuid),
            "legit session must be listed (got {:?})",
            sessions.iter().map(|s| &s.id).collect::<Vec<_>>()
        );
    }
}
