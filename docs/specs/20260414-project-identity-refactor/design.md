# Design: Project Identity Refactor

## Technical Overview

This refactor replaces Claude Code's lossy project slug with a normalized **canonical filesystem path** as the primary identity for every project in Claudius. The change is bundled — one `v2 -> v3` migration, one schema, one set of IPC additions — but is internally organized around three layers:

1. **Path normalization** — a new `core/browser/path.rs` module produces a canonical, forward-slash, drive-letter-uppercased, trailing-separator-stripped string that is used as the map key in the registry. A `display_path` helper reverses normalization for UI rendering on Windows.
2. **Path-keyed schema (v3)** — `ProjectsFile.projects` becomes `HashMap<CanonicalPath, ProjectRecord>`, and each record gains `canonical_path`, `slugs: Vec<String>`, `last_seen_at`, `archived`, plus a computed-at-load-time `state: ProjectState`. `id` continues to exist for IPC compatibility and is assigned the canonical path.
3. **Lifecycle + cleanup** — scanner validates Tier 1 JSONL `cwd` against the slug, merges duplicate discoveries by canonical path, and computes an `Active | Offline | Stale | Archived` state. New IPC commands (`archive_project`, `restore_project`, `delete_project`, `relocate_project`, `list_stale_projects`) support the cleanup + relocate UX.

The existing `FsProjectSource` and `JsonProjectRegistry` are extended, not replaced. The existing atomic-write pattern, migration chain (`v0 -> v1 -> v2 -> v3`), and `merge_discoveries` shape are preserved — the refactor tightens the invariants they enforce. Per user directive: clean slate, no backwards-compatibility shim remains for slug-keyed reads at runtime.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| `20260308-project-session-browser` | Complete | Provides `FsProjectSource`, `JsonProjectRegistry`, `ProjectsFile` v2 — this refactor modifies those modules. |
| `20260309-schema-migration` | Complete | Established the `vN -> vN+1` migration pattern reused here. |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| ADR-010: Claude Code Data Integration | `docs/adr/010-claude-code-data-integration.md` | Read-only contract: migration + cleanup never mutate `~/.claude/` data. |
| ADR-011: Claudius User Data Directory | `docs/adr/011-claudius-user-data-directory.md` | `~/.claudius/projects.json` ownership; atomic write pattern reused for v3. |
| ADR-014: Session Controller Architecture | `docs/adr/014-session-controller-architecture.md` | Downstream consumer — session controllers key off project id (now canonical path). |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL `cwd` field semantics for Tier 1 resolution + validation. |
| Coding Standards | `docs/standards.md` | Module boundaries, error handling, logging, IPC, testing conventions. |
| Reference Patterns | `docs/patterns/` | Trait + error + IPC wrapper templates. |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA / keyboard / contrast rules for the state badge + cleanup modal. |
| Project & Session UX | `docs/ux/project-session-ux.md` | Sidebar baseline for state badge + cleanup affordance. |
| Schema Migration spec | `docs/specs/20260309-schema-migration/` | Template for chained migration code + tests. |
| `scanner.rs` | `crates/claudius-core/src/features/browser/scanner.rs` | 3-tier resolution, dedup, `list_sessions`; primary modification target. |
| `registry.rs` | `crates/claudius-core/src/features/browser/registry.rs` | `JsonProjectRegistry`, `merge_discoveries`, migration chain. |
| `types.rs` | `crates/claudius-core/src/core/browser/types.rs` | `ProjectsFile`, `ProjectRecord`, `ConfigDirRecord`, migrations. |
| `commands/browser.rs` | `src-tauri/src/commands/browser.rs` | IPC surface to extend with archive/restore/delete/relocate/list-stale. |
| CLAUDE.md | `CLAUDE.md` | Tech stack, commit scopes, logging, DI, error conventions. |
| Session 8 memory notes | `~/.claude/projects/C--Development-claudius/memory/MEMORY.md` | Windows test crate quirk (`cargo test -p claudius-core`), browser module map. |

## Technical Approach

### Section 1: Path Normalization (`core/browser/path.rs`)

**New file.** Pure, allocation-light helpers. No I/O, no error paths that can fail meaningfully — normalization is defined to always succeed for any input string.

```
fn normalize_canonical(path: &str) -> String
fn display_path(canonical: &str) -> String
fn drive_root_of(canonical: &str) -> Option<String>
```

**Normalization rules (`normalize_canonical`):**

1. Replace every `\` with `/`.
2. Collapse runs of `/` to a single `/` (except the leading `//` in a UNC path, which stays `//`).
3. Strip a single trailing `/` if length > 1 and the path is not a drive root (`C:/` stays `C:/`, everything else loses the trailing slash).
4. If the path matches `^[a-zA-Z]:` at byte 0-1, uppercase the drive letter.
5. Case is otherwise preserved (Windows filesystems are case-insensitive but case-preserving; we preserve what the user sees).
6. Idempotent: `normalize_canonical(normalize_canonical(x)) == normalize_canonical(x)` for all inputs.

**Display (`display_path`):** on Windows `cfg!(windows)` replace `/` with `\`. On non-Windows return the canonical form unchanged.

**Drive root (`drive_root_of`):** returns `Some("C:/")` for Windows drive paths, `Some("/")` for absolute POSIX paths, `None` for relative or unparseable. Used by `compute_project_state` to distinguish Offline vs Stale.

**Key details:**

- Canonical form is a `String`, not a newtype. Newtypes add friction at every boundary (serde, specta, HashMap keys). The contract is documented + enforced by unit tests.
- Forward-slash storage is deliberate: JSON roundtrips with `\` embedded require double-escaping (`"C:\\\\Development"`) which trips up both humans and diff tools. `"C:/Development"` is stable across JSON, logs, and path APIs.
- All callers that need to hit the filesystem with the canonical path convert via `std::path::Path::new(canonical)` — `Path` accepts forward-slash on Windows natively for read operations.

### Section 2: Project Lifecycle (`ProjectState` + `compute_project_state`)

**Lives in `core/browser/types.rs`** alongside the other browser domain types.

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ProjectState {
    Active,
    Offline,
    Stale,
    Archived,
}

pub fn compute_project_state(
    canonical_path: &str,
    last_seen_at: &str,      // RFC3339
    now: chrono::DateTime<chrono::Utc>,
    stale_threshold_days: i64,
    archived: bool,
) -> ProjectState
```

**Rules (evaluated in order):**

1. `archived == true` -> `Archived`.
2. `Path::new(canonical_path).exists()` -> `Active`.
3. Drive root missing (`drive_root_of(canonical_path)` exists on disk? no) -> `Offline`.
4. Drive root present AND `now - last_seen_at >= threshold_days` -> `Stale`.
5. Drive root present AND fresh -> `Offline` (edge case: path just vanished this tick; wait for threshold to elapse before upgrading to Stale).

**Key details:**

- State is **computed at load time, not persisted**. The only persisted lifecycle bit is `archived: bool`. Path existence / drive mount state change between runs; persisting `state` would drift.
- `Offline` never auto-promotes to `Stale` without a fresh discovery resetting `last_seen_at`. This is the "drive just got unmounted, don't nag" behavior.
- Default `stale_threshold_days = 30` (const in `core/browser/types.rs`). Moving to app settings is a follow-up.
- Pure function, trivially unit-testable with a mocked `now`.

### Section 3: Schema v3 (`ProjectRecord` + `ProjectsFile`)

**Modified in `core/browser/types.rs`.**

```rust
pub struct ProjectsFile {
    pub version: u32,                     // now 3
    pub projects: HashMap<String, ProjectRecord>,  // KEY = canonical_path (v3)
    pub groups: HashMap<String, GroupRecord>,
    #[serde(flatten)] #[specta(skip)]
    pub extra: HashMap<String, serde_json::Value>,
}

pub struct ProjectRecord {
    pub id: String,                    // = canonical_path (kept for IPC compat)
    pub canonical_path: String,        // NEW: primary identity
    pub slugs: Vec<String>,            // NEW: all Claude Code slugs pointing here
    pub display_name: String,
    pub display_path: String,          // NEW: native-form path for UI
    pub group_id: Option<String>,
    pub sort_order: i32,
    pub tracked: bool,
    pub config_dirs: Vec<ConfigDirRecord>,
    pub hidden: bool,
    pub sort_preference: String,
    pub archived: bool,                // NEW: persisted lifecycle bit
    pub last_seen_at: String,          // NEW: RFC3339, updated by discovery
    pub created_at: String,
    pub updated_at: String,
    #[serde(skip_deserializing, skip_serializing)]
    pub state: ProjectState,           // NEW: computed at load, NOT serialized
    #[serde(flatten)] #[specta(skip)]
    pub extra: HashMap<String, serde_json::Value>,
}
```

**Key details:**

- `id` is kept and set equal to `canonical_path` so the existing `project_id` IPC parameter everywhere (`list_sessions`, `rename_project`, `hide_project`, etc.) continues to accept the same field — callers just pass the canonical path instead of the slug.
- `state` is marked `#[serde(skip)]` so it never hits disk. `JsonProjectRegistry::load` walks every record after deserializing and populates `state` via `compute_project_state`.
- `archived` is `#[serde(default)]` to stay forward-compatible with any hand-edited files missing it.
- `display_path` is populated by `display_path(&canonical_path)` on migration and on discovery; it is refreshed whenever the record is written.
- `ConfigDirRecord` is unchanged — it already carries `project_slug`, which continues to identify the slug inside that specific config dir.

### Section 4: Migration v2 -> v3

**New function `migrate_v2_to_v3` in `core/browser/types.rs`.**

Signature:

```rust
pub fn migrate_v2_to_v3(v2: ProjectsFile) -> ProjectsFile
```

**Algorithm:**

1. Iterate every v2 `(slug, record)` pair.
2. Compute `canonical = normalize_canonical(&record.path)`.
3. Group by `canonical`. For each group, pick a **surviving record** as follows:
   - If exactly one record in the group: it survives; copy its metadata.
   - If >1 records: merge deterministically:
     - `created_at` = earliest value across the group.
     - `updated_at` = latest value across the group.
     - `slugs` = union of all slugs (each record contributes its v2 `id`; preserves insertion order then dedups).
     - `config_dirs` = union over `(path, project_slug)` tuple identity.
     - `display_name`, `group_id`, `sort_preference`, `hidden`, `tracked` -> **first-non-null-wins ordered by `updated_at` descending**. Non-default values beat defaults; ties broken by lexical slug order.
     - Other fields (`sort_order`) -> take from the survivor (record with latest `updated_at`).
4. Assemble the v3 record:
   - `id = canonical`
   - `canonical_path = canonical`
   - `display_path = display_path(&canonical)`
   - `last_seen_at = updated_at` (best approximation — we don't have a real last-seen in v2)
   - `archived = false`
   - `state = ProjectState::Active` (placeholder — overwritten at load time)
5. `tracing::info!` one line per collapsed-duplicate group with fields `canonical_path`, `slugs` (the merged vec), `chosen_group_id`, `chosen_display_name`.
6. Bump `version` to 3.

**Key details:**

- Migration is atomic via the existing atomic-write pattern: `migrate_v2_to_v3` is pure, then `save()` writes temp-rename. On write failure, log `warn` and continue with in-memory v3 (matches v1->v2 fallback).
- The chain `v0 -> v1 -> v2 -> v3` is wired in `JsonProjectRegistry::load`: every older schema eventually funnels through `migrate_v2_to_v3`.
- No bc-compat shim for reading slug-keyed maps at runtime — after one load, the on-disk file is v3 and every subsequent load skips migration.

### Section 5: Scanner Refactor (`features/browser/scanner.rs`)

Three changes.

**5a. Tier 1 slug validation in `extract_cwd_from_jsonl`.**

After reading `cwd` from the first JSONL line:

```
let cwd_canonical = normalize_canonical(&cwd);
let expected_slug = path_to_slug(&cwd_canonical);
if expected_slug != slug {
    tracing::warn!(
        slug = %slug,
        cwd_found = %cwd,
        expected_slug = %expected_slug,
        reason = "tier1_slug_mismatch",
        "rejecting Tier 1 cwd — slug-inconsistent"
    );
    return None; // falls through to Tier 2
}
Some(cwd_canonical)
```

Equivalence classes documented in a code comment (hyphens in project names collapse, multi-consecutive hyphens in source paths collide with the slug's separator — if the re-encoded slug matches, accept; otherwise reject). `path_to_slug` already exists (line 514 of scanner.rs) and is the source of truth for encoding; using it here closes the loop.

**5b. Discovery grouping by canonical path in `discover_projects`.**

Current: iterates config dirs, calls `discover_projects_in_config_dir`, and the returned `Vec<Project>` is whatever the inner function produced — keyed by slug.

New: after collecting per-config-dir results, **group by canonical path**:

```
let mut by_canonical: HashMap<String, Project> = HashMap::new();
for p in per_config_results {
    let canonical = normalize_canonical(&p.path);
    by_canonical.entry(canonical.clone())
        .and_modify(|existing| {
            existing.slugs.extend(p.slugs.iter().cloned());
            existing.slugs.sort(); existing.slugs.dedup();
            existing.config_dirs.extend(p.config_dirs.iter().cloned());
        })
        .or_insert_with(|| Project { canonical_path: canonical, ..p });
}
```

The `Project` discovery type changes: `id: String` is replaced by `canonical_path: String` (keeping `id` as a computed alias set to `canonical_path`) and `slugs: Vec<String>` is added. Consumers upstream read `canonical_path`.

**5c. `list_sessions(canonical_path)`.**

Current: single slug lookup across config dirs.

New:

```
let record = registry.load().await?.projects.get(canonical_path).cloned();
let slugs = record.map(|r| r.slugs).unwrap_or_default();
// For every (config_dir, slug) pair:
//   open <config_dir>/projects/<slug>/*.jsonl
//   parse metadata
//   reject if jsonl.cwd != canonical_path (warn log)
//   push to results
// Dedup by session UUID, preferring the entry from is_default=true config dir
// Sort by modified_at DESC
```

**Key details:**

- `list_sessions` now depends on the registry, not just the source. Either inject the registry into `FsProjectSource`, or pass the project's `slugs + config_dirs` explicitly. The preferred shape: extend the `ProjectSource` trait with `list_sessions_for(slugs: &[String], config_dirs: &[ConfigDir], canonical_path: &str)` and keep `list_sessions(project_id)` as a thin wrapper in the command layer that first does `registry.load()` to resolve slugs. This avoids `FsProjectSource` holding a registry reference.
- When slugs vec is empty (fully offline project), return `Ok(vec![])` not an error. R-007.4.
- Session UUIDs are the JSONL filenames; dedup is a `HashSet<String>` with tiebreaker preferring `is_default`.
- `DiscoveryAnomaly` is **log-only** — a structured `tracing::warn!` with `slug` + `reason` fields. It is NOT a `BrowserError` variant. Rejected slugs are excluded from the returned `Vec<Project>` without surfacing to callers. Not surfaced to UI in this spec (US-004 covers user-visible state, not per-slug anomaly reporting).

### Section 6: Registry Refactor (`features/browser/registry.rs`)

**`merge_discoveries` becomes canonical-path-keyed.**

```
for project in discovered {
    let key = project.canonical_path.clone();
    if let Some(existing) = projects.get_mut(&key) {
        // Existing: refresh volatile fields, preserve user metadata
        existing.slugs = union(&existing.slugs, &project.slugs);
        existing.config_dirs = discovery_config_dirs;
        existing.last_seen_at = now.clone();
        existing.updated_at = now.clone();
        // NEVER overwrite canonical_path/id (they are the key)
        // Preserve: display_name, group_id, sort_order, tracked, hidden,
        //           sort_preference, created_at, archived
    } else {
        projects.insert(key.clone(), ProjectRecord {
            id: key.clone(),
            canonical_path: key.clone(),
            display_path: display_path(&key),
            slugs: project.slugs.clone(),
            display_name: project.display_name.clone(),
            config_dirs: discovery_config_dirs,
            group_id: None,
            sort_order: 0,
            tracked: false,       // new discoveries opt-in
            hidden: false,
            sort_preference: "recent".into(),
            archived: false,
            last_seen_at: now.clone(),
            created_at: now.clone(),
            updated_at: now.clone(),
            state: ProjectState::Active, // recomputed at load
            extra: HashMap::new(),
        });
    }
}
```

**Load-time state hydration.** `JsonProjectRegistry::load` adds one pass after deserialize/migrate:

```
let now = chrono::Utc::now();
for rec in file.projects.values_mut() {
    rec.state = compute_project_state(
        &rec.canonical_path,
        &rec.last_seen_at,
        now,
        STALE_THRESHOLD_DAYS,
        rec.archived,
    );
}
```

**Key details:**

- The zombie-repro test `test_merge_creates_id_path_mismatch_from_foreign_cwd` in the existing suite is **inverted** in v3 — it becomes a negative test asserting no zombie is produced (scanner rejects Tier 1 mismatch; merge keys by canonical so a legitimate discovery at a different path becomes a separate record).
- `test_merge_allows_duplicate_paths_different_ids` is rewritten: same two discoveries now collapse to a single record keyed by the shared canonical path.

### Section 7: IPC Commands (`src-tauri/src/commands/browser.rs`)

Existing commands are compatible unchanged — they already take `project_id: String` and that field is now the canonical path. `list_projects` now returns records with the computed `state` field automatically (specta regenerates the TS type).

**New commands:**

| Command | Signature | Behavior |
|---------|-----------|----------|
| `archive_project` | `(project_id)` -> `()` | Set `archived = true`, `updated_at = now`. Save. |
| `restore_project` | `(project_id)` -> `()` | Set `archived = false`, `updated_at = now`. Save. |
| `delete_project` | `(project_id)` -> `()` | Remove from `projects` map. Save. Registry-only; no Claude data touched (ADR-010). |
| `relocate_project` | `(old_project_id, new_canonical_path)` -> `()` | Transfer `group_id`, `display_name`, `hidden`, `sort_preference`, `sort_order`, `created_at`, union `slugs + config_dirs` from old record onto new-path record; set old record `archived = true`. Atomic: one `load -> mutate -> save`. |
| `list_stale_projects` | `()` -> `Vec<ProjectRecord>` | Filter `load()` results where `state == Stale`. |

**Key details:**

- All handlers follow the existing thin-handler pattern: `#[instrument]`, structured `info!`/`warn!` on success/failure, `load -> mutate -> save`, errors flow through `BrowserError -> CommandError`.
- No new error variants needed beyond existing `ProjectNotFound` equivalent — `relocate_project` returns `ProjectNotFound` if `old_project_id` is missing.
- Command names are snake_case.

### Section 8: Frontend (Vue + Pinia + types)

**8a. `src/types/browser.ts`** — hand-written to match Rust (existing pattern). Add:

```ts
export type ProjectState = 'active' | 'offline' | 'stale' | 'archived'
export interface ProjectRecord {
  id: string
  canonical_path: string
  slugs: string[]
  display_name: string
  display_path: string
  group_id: string | null
  sort_order: number
  tracked: boolean
  config_dirs: ConfigDirRecord[]
  hidden: boolean
  sort_preference: string
  archived: boolean
  last_seen_at: string
  created_at: string
  updated_at: string
  state: ProjectState
}
```

**8b. `src/stores/useBrowserStore.ts`** —

- Add getter `sortedProjects` that filters `state === 'archived'` out unless `includeArchived` flag is on.
- Add getter `staleProjects` (filter `state === 'stale'`).
- Add getter `offlineProjects` (filter `state === 'offline'`).
- Add actions `archiveProject(canonicalPath)`, `restoreProject(canonicalPath)`, `deleteProject(canonicalPath)`, `relocateProject(oldPath, newPath)`, `refreshStaleList()`.
- Each action is a thin IPC wrapper + `await load()` to re-pull the registry so derived state updates.

**8c. `src/ipc/browser.ts`** (existing barrel) — add typed wrappers for the five new commands. Invoke names match Rust snake_case.

**8d. `src/composables/useContentPanel.ts`** — currently references `project.id`. After v3, `project.id === project.canonical_path`, so no code change needed; add a comment calling out the identity. If any callsite reads `project.path` for display, switch to `project.display_path`.

**8e. New component `src/components/ProjectStateBadge.vue`** — follows `docs/patterns/vue-*.vue` style (`<script setup lang="ts">`, Composition API).

Props: `state: ProjectState`. Renders a pixelarticon icon + tooltip + `aria-label`:

| State | Icon | Tooltip | ARIA label |
|-------|------|---------|------------|
| `active` | — | (not rendered) | — |
| `offline` | `cloud-off` (or similar pixelarticon) | "Drive unmounted — reconnect to open" | "Project offline" |
| `stale` | `clock` | "Not seen in >30 days — consider archiving" | "Project stale" |
| `archived` | `archive` | "Archived — hidden from default view" | "Project archived" |

Focusable via `tabindex="0"`, tooltip shows on focus and hover, color contrast ≥ 4.5:1 on both light and dark themes (accessibility standards).

**8f. New command in cheat sheet — "Cleanup stale projects"** — registers via `useCommandRegistry`. Opens a new component `CleanupStaleModal.vue` listing stale projects with checkboxes (pre-selected), "Archive selected" and "Delete selected" buttons. Follow `docs/patterns/vue-modal.vue`. All actions dispatched via the store; result toast summarizes counts.

**8g. Relocate prompt flow.** On registry load completing, the store checks every `Offline`/`Stale` record against every `Active` record for slug-intersection (`existing.slugs ∩ active.slugs != ∅`). If hit, push a non-modal toast: *"Looks like `<display_name>` moved to `<new_display_path>`. Relocate?"* — confirm triggers `relocateProject(old_id, new_id)`. No auto-relocation. One prompt per discovery cycle; dismissed prompts suppress for the session.

## Data Flow Diagrams

**Before (v2):** slug is identity, mismatches silently pollute the registry.

```
[scanner]
  for config_dir: discover slugs -> Tier 1 JSONL cwd (TRUSTED) -> Project { id=slug, path=cwd }
      |
      v
[merge_discoveries (slug-keyed)]
  projects[slug].path = discovered.path  // OVERWRITES even if inconsistent
      |
      v
[registry]
  HashMap<slug, ProjectRecord>  // can contain zombie: id=slug_A, path=path_B
```

**After (v3):** canonical path is identity, Tier 1 is validated, duplicates merge.

```
[scanner]
  for config_dir:
    discover slugs -> Tier 1 JSONL cwd -> path_to_slug(cwd) ?= slug
        |                                       |
        |                              mismatch -> warn + Tier 2/3 fallback
        v
    Project { canonical_path, slugs=[slug], config_dirs=[cd] }
      |
      v
[group_by canonical_path]
  dedups multiple config dirs producing same canonical
      |
      v
[merge_discoveries (canonical-keyed)]
  projects[canonical].slugs = union; .config_dirs = discovery;
  .last_seen_at = now; canonical_path NEVER mutated (it IS the key)
      |
      v
[registry load + state hydration]
  for rec: rec.state = compute_project_state(rec.canonical, rec.last_seen, now, ARCH)
```

**Session listing flow:**

```
list_sessions(canonical_path)
  registry.load -> project.slugs, project.config_dirs
      |
      v
  for (cd, slug) in slugs x config_dirs:
    <cd>/projects/<slug>/*.jsonl -> metadata
      filter: jsonl.cwd == canonical_path  (warn on mismatch)
      |
      v
  dedup by session UUID (prefer is_default=true)
  sort by modified_at DESC
```

## File Inventory

| File | Action | Description | LOC (est.) |
|------|--------|-------------|-----------|
| `crates/claudius-core/src/core/browser/path.rs` | Create | `normalize_canonical`, `display_path`, `drive_root_of` + unit tests. | ~180 |
| `crates/claudius-core/src/core/browser/mod.rs` | Modify | Re-export `path` module contents. | +3 |
| `crates/claudius-core/src/core/browser/types.rs` | Modify | Add `ProjectState` enum, `compute_project_state`, v3 fields on `ProjectRecord`, `migrate_v2_to_v3`, bump defaults to v3, update `Project` discovery type (`canonical_path`, `slugs`). | +400 |
| `crates/claudius-core/src/features/browser/scanner.rs` | Modify | Tier 1 slug-validation, `discover_projects` group-by-canonical, `list_sessions` iterate slugs x config_dirs, `DiscoveryAnomaly` enum, `Project` struct plumbing. | +250 / -80 |
| `crates/claudius-core/src/features/browser/registry.rs` | Modify | `merge_discoveries` canonical-keyed, `load` state hydration, wire v2->v3 into migration chain, update/replace zombie-bug tests. | +180 / -60 |
| `crates/claudius-core/src/features/browser/test_fixtures.rs` | Create | `make_project_record(canonical)`, `make_projects_file_v3()`, `make_discovered_project(canonical, slugs, cds)` fixtures for Rust tests. | ~120 |
| `src-tauri/src/commands/browser.rs` | Modify | Add `archive_project`, `restore_project`, `delete_project`, `relocate_project`, `list_stale_projects` + instrument + logging. | +200 |
| `src-tauri/src/lib.rs` | Modify | Register new commands in `tauri_specta` invoke handler + specta collect. | +10 |
| `src/types/browser.ts` | Modify | Add `ProjectState` type + new `ProjectRecord` fields. | +25 |
| `src/ipc/browser.ts` | Modify | Typed wrappers for the 5 new commands. | +80 |
| `src/stores/useBrowserStore.ts` | Modify | `sortedProjects` filter, `staleProjects`, `offlineProjects` getters; archive/restore/delete/relocate/refreshStale actions. | +120 |
| `src/components/ProjectStateBadge.vue` | Create | Icon + tooltip + ARIA per state. | ~110 |
| `src/components/CleanupStaleModal.vue` | Create | List + checkbox UI for stale cleanup. | ~180 |
| `src/components/sidebar/SidebarContentPanel.vue` | Modify | Render `ProjectStateBadge` next to project display name. | +15 |
| `src/components/sidebar/ContentCodebaseGroup.vue` | Modify | Render `ProjectStateBadge` in codebase row; greyed rendering for Offline. | +15 |
| `src/composables/useCommandRegistry.ts` (or equivalent) | Modify | Register "Cleanup stale projects" + "Reveal archived projects" commands. | +30 |
| `src/composables/useRelocatePrompt.ts` | Create | Detect slug-intersection between Active and Offline/Stale records; drive toast prompt. | ~90 |
| `src/composables/useContentPanel.ts` | Modify | Swap `project.path` -> `project.display_path` in display sites. | +/−10 |
| Frontend test files (co-located `.spec.ts`) | Create | Store, badge, modal, relocate composable tests. | ~400 total |

## Data Model Changes

- `ProjectsFile.version`: `2 -> 3`.
- `ProjectsFile.projects` map key: slug -> **canonical path**.
- `ProjectRecord` new fields: `canonical_path`, `slugs`, `display_path`, `archived`, `last_seen_at`, `state` (not serialized).
- `ProjectRecord.id`: now holds canonical path (IPC compatibility).
- `Project` discovery type: `id` removed / aliased; `canonical_path` and `slugs: Vec<String>` added.
- No change to `GroupRecord`, `ConfigDirRecord`, `SessionMeta`, or any session-level types.

## API Changes

**New IPC commands** (snake_case, thin handlers, `CommandError` returns):

- `archive_project(project_id: String) -> Result<(), CommandError>`
- `restore_project(project_id: String) -> Result<(), CommandError>`
- `delete_project(project_id: String) -> Result<(), CommandError>`
- `relocate_project(old_project_id: String, new_canonical_path: String) -> Result<(), CommandError>`
- `list_stale_projects() -> Result<Vec<ProjectRecord>, CommandError>`

**Modified IPC surface** (types-only, specta regenerates): `list_projects` now returns records with the `state` field.

**No removed or renamed commands.** `list_sessions` continues to accept `project_id: String`, but callers now pass the canonical path instead of the slug.

## Test Strategy

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `core/browser/path.rs` | same file `#[cfg(test)] mod tests` | Drive-letter uppercase; trailing-slash strip (not on `C:/`); forward-slash conversion; idempotence; UNC paths; POSIX passthrough; empty input; relative input. Fulfills R-001.2 (normalization spec). |
| `core/browser/types.rs` (state) | same file | `compute_project_state` covers all 4 states + threshold boundaries (29d = Offline, 30d = Stale, 31d = Stale). Fulfills R-004.1, R-004.2. |
| `core/browser/types.rs` (migration) | same file | `migrate_v2_to_v3`: re-keys by canonical; collapses phantom duplicates; preserves user metadata with first-non-null-wins; `created_at` earliest; `updated_at` latest; `slugs` union dedup; chained v0->v1->v2->v3. Fulfills R-001.3, R-006.1, R-006.2, R-006.4. |
| `features/browser/scanner.rs` (Tier 1 validation) | same file | `extract_cwd_from_jsonl` rejects `cwd` whose `path_to_slug` round-trip differs from the directory slug; accepts consistent cases; equivalence-class edge cases (consecutive hyphens) documented + exercised. Fulfills R-002.1, R-002.4. |
| `features/browser/scanner.rs` (dedup) | same file | Multiple config dirs resolving to same canonical -> single `Project` with merged `slugs` + `config_dirs`. Fulfills R-001.1. |
| `features/browser/scanner.rs` (list_sessions) | same file | Iterates each slug across each config dir; excludes sessions whose JSONL `cwd` mismatches canonical (warn log); dedups by UUID preferring default config dir; returns empty for fully offline project (no error). Fulfills R-007.1, R-007.2, R-007.3, R-007.4. |
| `features/browser/registry.rs` (merge) | same file | Canonical-keyed merge never overwrites canonical; preserves user metadata; refreshes `last_seen_at`; new discoveries default `tracked=false, archived=false`. Fulfills R-002.3, R-001.2. |
| `features/browser/registry.rs` (load) | same file | Load v0/v1/v2 files migrates end-to-end to v3 on disk; load v3 is no-op; corrupt -> empty; `state` hydrated after load. Fulfills R-006.3, R-006.5. |
| `features/browser/registry.rs` (zombie repro) | same file | **Pathological zombie test**: simulate a Tier 1 cwd pointing to `C:\projects\prior-project` inside the `D--projects-other-app` slug directory; assert scanner rejects Tier 1, falls through, and merges produce **zero** zombies. Fulfills US-002 end-to-end. |
| `src-tauri/src/commands/browser.rs` | Integration test in same file | `archive_project`, `restore_project`, `delete_project`, `relocate_project`, `list_stale_projects` round-trip through a tempdir-backed `JsonProjectRegistry`; assert state transitions + persistence. |
| `src/stores/useBrowserStore.ts` | `useBrowserStore.spec.ts` | `state` field flows from IPC; `sortedProjects` hides archived by default; `staleProjects` filter; all actions call IPC + refresh. Fulfills R-004.3 (store). |
| `src/components/ProjectStateBadge.vue` | `ProjectStateBadge.spec.ts` | Renders correct icon/tooltip/ARIA per state; keyboard focusable; active state renders nothing. Fulfills R-004.3 (component). |
| `src/components/CleanupStaleModal.vue` | `CleanupStaleModal.spec.ts` | Stale projects checkboxed pre-selected; Archive vs Delete paths dispatch correct action; skips Active/Offline. Fulfills R-005.1, R-005.2, R-005.3. |
| `src/composables/useRelocatePrompt.ts` | `useRelocatePrompt.spec.ts` | Slug-intersection detection; prompt only appears on hit; apply confirms `relocateProject`; metadata transfer verified. Fulfills R-003.1, R-003.2, R-003.3. |

### Test Helpers

| Helper | Location | Purpose |
|--------|----------|---------|
| `make_project_record(canonical: &str)` | `crates/claudius-core/src/features/browser/test_fixtures.rs` | Factory with sensible defaults for v3 `ProjectRecord`. |
| `make_projects_file_v3()` | same | Empty v3 `ProjectsFile`. |
| `make_discovered_project(canonical, slugs, cds)` | same | Discovery-side `Project` factory. |
| `write_jsonl_with_cwd(path, cwd, lines)` | same | Integration helper for Tier 1 tests — writes a JSONL file with a controlled first-line `cwd`. |
| `makeProjectRecord(overrides)` | `src/test/factories.ts` | Frontend `ProjectRecord` factory. |
| `mockBrowserIpc()` | `src/test/factories.ts` | Mock `invoke` for the five new browser commands. |

### What NOT to Test

- `core/browser/mod.rs` barrel (re-exports only).
- `display_path` on non-Windows — trivial passthrough.
- Pure specta-generated binding changes in `src/types/generated/` (compile-time checked).
- The `ProjectStateBadge.vue` tooltip animation (CSS transition, manual QA).
- `JsonProjectRegistry::bootstrap` (covered in existing tests; no v3-specific behavior).

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Primary identity | **Canonical filesystem path** as `HashMap` key | UUID per project; slug with validation | Path is human-readable, debuggable, survives migration from slugs without ID mapping tables, and naturally dedupes phantom-duplicate slugs. UUID would require a slug->UUID index and lose the path-carries-identity property. |
| 2 | Path normalization output | **Forward-slash, drive-letter uppercased, trailing-sep stripped** | Native-separator on Windows; UNC-style | Forward-slash serializes cleanly through JSON (no `\\\\` escaping), is accepted by `std::path::Path` on Windows for reads, and makes diffs readable. Windows UI rendering uses `display_path()` to reverse to `\`. |
| 3 | `state` persistence | **Computed at load, not persisted** | Persisted + recomputed on discovery | Path existence + drive-mount state change between runs; persisting would drift. Only `archived` is a user-driven bit and deserves persistence. |
| 4 | `Offline -> Stale` auto-promotion | **Never auto; wait for re-discovery to reset `last_seen_at`** | Auto-promote after N days regardless | Drive-unmount is common and transient (USB, VPN, sleep). Penalizing users for not having a drive mounted is hostile. Stale timer only ticks once the drive comes back and the path is still gone. |
| 5 | Backwards-compat shim for slug keys | **None** | Dual-key maps / fallback lookup during transition | User directive: clean slate. Migration runs once on first v3 launch; zero runtime cost afterward. Shim would hide bugs and drag on forever. |
| 6 | Slug validation mechanism | **Exact `path_to_slug` re-encoding compare** | Substring heuristics; fuzzy matching | `path_to_slug` is the source of truth for slug construction; inverting by re-encoding closes the loop with zero ambiguity. Edge cases (multi-hyphen collapse) are symmetric — both sides agree. |
| 7 | Stale threshold | **30 days, hardcoded const** | App setting from day 1 | Defers settings UI until real demand. Const is one line to change. |
| 8 | Migration surfacing | **Silent + structured log** | Modal showing migrated/collapsed records | Migration runs once per user lifetime; a modal at first launch is noise. Log entry gives forensic detail for the rare bug report. |
| 9 | Archived retention | **Keep forever; user deletes explicitly** | GC after N days | Matches familiar "Trash" UX. Never surprise users by deleting their work. |
| 10 | Session dedup tiebreaker | **Prefer default config dir (`~/.claude/`)** | Prefer latest `modified_at`; prefer any | Default config is the canonical source; isolated configs are per-account views. `modified_at` can skew after sync operations. Default-wins is deterministic. |
| 11 | `ProjectSource::list_sessions` shape | **Takes canonical_path; internally resolves via registry OR takes slugs+cds explicitly** | Pass raw slug vec as parameter | Preferred: extend trait with `list_sessions_for(slugs, cds, canonical)` and let the command handler do the registry lookup. Keeps `FsProjectSource` registry-agnostic (easier to test, clean DI). |
| 12 | `DiscoveryAnomaly` visibility | **Log-only, no UI in this spec** | Surface as per-project anomaly banner | Scope discipline: US-004 covers user-visible state. Anomaly UI is a follow-up if telemetry shows they happen often. |
| 13 | Frontend types regeneration | **Hand-edit `src/types/browser.ts`** (current pattern) — do NOT regenerate specta bindings and do NOT reference `src/types/generated/` in this refactor | Switch to specta auto-export | Current types file explicitly documents "specta export pipeline not yet stable." Not worth bundling a build-pipeline change with this refactor. All tasks (T-004, T-012, T-015) must hand-edit `src/types/browser.ts`. |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Migration collapses two user-distinct projects that happen to share a canonical path (symlinks/junctions) | Med | Low | Log every collapse at `info` with both slugs + chosen metadata. Document `relocate_project` as the escape hatch. If reports surface, add a pre-migration dry-run CLI. |
| `path_to_slug` edge case we don't cover rejects a legitimate Tier 1 result | Low | Med | Falls back to Tier 2/3 (existing behavior); worst case a project falls back to the less-accurate resolution. Anomaly log surfaces the pattern for us to handle in a follow-up. |
| Forward-slash canonical confuses a downstream consumer that string-compares paths | Med | Low | `display_path` is the UI-facing string; any code doing raw string compare is already broken by drive-letter casing. Grep for `project.path ==` as part of implementation checklist. |
| Registry write failure during v2->v3 migration leaves on-disk v2 file | Low | Low | Existing pattern: log `warn`, run in-memory v3 for this session. Next successful save writes v3. No data loss — v2 file remains readable. |
| `relocate_project` applied to wrong target by a rogue toast dismiss/accept | High | Low | Confirmation required (no auto-apply); old record becomes `archived`, not deleted — reversible via "Reveal archived". |
| Test `cargo test -p claudius` crashes on Windows (`STATUS_ENTRYPOINT_NOT_FOUND`) | Low | High | Documented in memory + CLAUDE.md — use `cargo test -p claudius-core`. Add comment in tasks.md. |
| Specta generation divergence between hand-edited `src/types/browser.ts` and Rust | Med | Med | Existing risk; mitigated by co-located unit tests that roundtrip a v3 record through serde and assert the TS interface shape (via a golden JSON fixture). |

## Rollout Plan

One bundle. No staged release — the three conceptual phases (dedup / path-keyed schema / lifecycle) are internal design structure, not separate ships.

1. Implement in the order listed in tasks.md (path module -> types + migration -> scanner -> registry -> commands -> frontend).
2. On first launch post-upgrade, `JsonProjectRegistry::load` detects `version < 3` and runs the migration chain. Log line at `info` for observability.
3. Existing sessions remain functional — their `project_id` (now canonical path) is what every command expects.
4. Archived state starts empty; the "Cleanup stale projects" command discovers Stale records naturally after a discovery pass.

## Review

_Not yet reviewed. Run `/spec-review 20260414-project-identity-refactor` to analyze this document against the codebase._

---

_Note for CLAUDE.md maintainers:_ No new documentation sources were discovered during this design that are not already in the Documentation Reference table. The `docs/specs/20260309-schema-migration/` entry could be promoted to the table under "Standards" since it is the canonical migration-pattern reference used here.
