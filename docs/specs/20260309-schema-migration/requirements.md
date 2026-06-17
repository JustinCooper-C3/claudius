# Schema Migration v0 to v1 -- Requirements

> **Status:** COMPLETE
> **Estimated effort:** 5-8 SP

## Summary

Migrate `~/.claudius/projects.json` from the current v0 schema (Vec-based, minimal fields) to v1 (HashMap-based, versioned, expanded types). This is shared infrastructure that both E-2 (Project Organization) and E-1 (Agent Profiles) depend on. Extracted as a prep task to decouple data model changes from feature work.

## Why This Exists

The architect analysis identified that E-1 and E-2 both need to modify `ProjectEntry`, `ConfigDir`, and `ProjectRegistryState`. Running them on the current v0 schema means one spec's changes get partially invalidated by the other. Migrating once upfront gives both specs a stable foundation.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Data schemas | `docs/reference/claudius-data-schemas.md` | Target v1 JSON schemas (Section 2) |
| Persistence layer | `docs/architecture/persistence-layer.md` | Traits, atomic writes, concurrency |
| ADR-010 | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for Claude Code data |
| ADR-011 | `docs/adr/011-claudius-user-data-directory.md` | `.claudius/` directory layout |
| Coding standards | `docs/standards.md` | File placement, naming, error handling |

## Current State (v0)

From `crates/claudius-core/src/core/browser/types.rs`:

- `ProjectRegistryState { projects: Vec<ProjectEntry>, groups: Vec<GroupEntry> }` -- no version field
- `ProjectEntry` -- has `id`, `path`, `display_name`, `group: Option<String>` (name-based), `sort_order`, `config_dirs: Vec<String>` (path strings only), `hidden`, `pinned` _(deprecated)_, `sort_preference`
- `GroupEntry` -- has `name` (used as identifier), `sort_order`, `collapsed` -- no unique ID, no color
- `ConfigDir` -- discovery type with `path`, `project_slug`, `is_default` -- not used in persistence (flattened to strings)

## Target State (v1)

From `docs/reference/claudius-data-schemas.md`:

- `ProjectsFile { version: u32, projects: HashMap<String, ProjectRecord>, groups: HashMap<String, GroupRecord> }` -- versioned, map-based
- `ProjectRecord` -- has `id`, `path`, `display_name`, `group_id: Option<String>` (ID-based), `sort_order`, `tracked: bool`, `config_dirs: Vec<ConfigDirRecord>`, `created_at`, `updated_at`, `hidden`, `pinned` _(deprecated)_, `sort_preference`, forward-compat `extra` field
- `GroupRecord` -- has `id`, `name`, `sort_order`, `collapsed`, forward-compat `extra` field
- `ConfigDirRecord` -- has `path`, `project_slug`, `is_default`, `account_uuid: Option<String>`

## User Stories

### US-1: Transparent v0 to v1 migration
**As** a Claudius user with an existing `projects.json`,
**I want** the app to automatically migrate my data to the new format on startup,
**So that** I don't lose any project customizations (groups, names, sort order, hidden/pinned state).
> **[DEPRECATED]** Pinned feature removed — projects sort by group and sort_order only.

**Acceptance criteria:**
- Existing v0 `projects.json` (no `version` field) is detected and migrated to v1 on load
- All user-assigned metadata is preserved: `display_name`, `group` (mapped to `group_id`), `sort_order`, `hidden`, `pinned` _(deprecated)_, `sort_preference`
- Groups are converted from name-based identity to ID-based identity (ID derived from slugified name)
- Project `group` field values are converted to matching `group_id` references
- `config_dirs` strings are converted to `ConfigDirRecord` objects with `project_slug` and `is_default` populated
- `tracked` defaults to `true` for existing projects (they were already visible)
- `created_at` and `updated_at` are set to the current timestamp for migrated records
- The migrated file is saved as v1 immediately after load (so migration only happens once)
- v1 files load without migration

### US-2: Forward-compatible serialization
**As** a developer extending the schema in future specs,
**I want** unknown fields to be preserved during read-write cycles,
**So that** a newer Claudius version's data isn't corrupted by running an older version.

**Acceptance criteria:**
- `ProjectsFile`, `ProjectRecord`, and `GroupRecord` use `#[serde(flatten)]` with `extra: HashMap<String, serde_json::Value>`
- Unknown fields in JSON are deserialized into `extra` and re-serialized on save
- Round-trip test: add unknown fields to JSON, load, save, verify they're preserved

### US-3: HashMap-based registry
**As** a developer working on project lookup operations,
**I want** projects and groups stored as HashMaps keyed by ID,
**So that** lookups are O(1) instead of O(n) and the code is simpler.

**Acceptance criteria:**
- `ProjectsFile.projects` is `HashMap<String, ProjectRecord>` keyed by project slug
- `ProjectsFile.groups` is `HashMap<String, GroupRecord>` keyed by group ID
- `merge_discoveries()` operates on HashMap-based structures
- All Tauri commands updated to work with new types
- Frontend types and store updated to consume the new shapes

### US-4: ConfigDir as structured type in persistence
**As** a developer preparing for the account system,
**I want** config directories stored as structured records (not bare strings),
**So that** `account_uuid` can be associated with each config dir.

**Acceptance criteria:**
- `ConfigDirRecord` has `path`, `project_slug`, `is_default`, `account_uuid: Option<String>`
- Persistence stores `ConfigDirRecord` objects instead of `Vec<String>`
- During v0 migration, bare string paths are converted to `ConfigDirRecord` with `is_default` inferred (matches `~/.claude/`) and `account_uuid: None`
- `project_slug` is populated from the project's ID during migration

### US-5: Group identity by ID
**As** a user who renames groups,
**I want** groups identified by a stable ID rather than their name,
**So that** renaming a group doesn't break project associations.

**Acceptance criteria:**
- `GroupRecord` has an `id` field separate from `name`
- Projects reference groups via `group_id` instead of `group` (name)
- During v0 migration, group IDs are generated by slugifying the group name (lowercase, spaces to hyphens)
- `rename_group` command only changes `GroupRecord.name`, not the ID
- `create_group` generates a new unique ID
- Frontend updated to use `group_id` for project-group associations

### US-6: Empty state works
**As** a new Claudius user,
**I want** the app to start with a valid empty v1 registry,
**So that** first launch works correctly.

**Acceptance criteria:**
- `ProjectsFile::default()` returns `{ version: 1, projects: {}, groups: {} }`
- Bootstrap writes the v1 default format
- Missing file returns v1 default (not v0 default)

## Scope

### In Scope

1. Rust types: `ProjectRegistryState` -> `ProjectsFile`, `ProjectEntry` -> `ProjectRecord`, `GroupEntry` -> `GroupRecord`, new `ConfigDirRecord`
2. Version field on `ProjectsFile`
3. Vec to HashMap conversion (projects keyed by slug, groups keyed by ID)
4. Field additions: `tracked`, `created_at`, `updated_at`, `group_id`, `account_uuid`, group `id`
5. Forward-compat: `#[serde(flatten)]` on record types
6. `merge_discoveries` rewrite for HashMap-based merging
7. Auto-migration: v0 to v1 on load
8. `ProjectRegistry` trait update (returns `ProjectsFile` instead of `ProjectRegistryState`)
9. `JsonProjectRegistry` implementation update
10. All Tauri browser commands updated
11. TypeScript types update (`src/types/browser.ts`)
12. Frontend store update (`useBrowserStore.ts`)
13. IPC wrapper updates (`src/ipc/browser.ts`)
14. Barrel re-export updates
15. Existing test updates + new migration tests
16. `lib.rs` startup code update

### Out of Scope

- Profile system (`profile_id` on ConfigDir) -- that's E-1
- Sidebar search, organize modal, display changes -- that's E-2
- UI component changes (components reference the store, not types directly)
- `archived_sessions.json` changes -- already v1
- `accounts.json` -- separate file, separate spec
- `preferences.json` -- separate file, separate spec
- Advisory file locking -- separate enhancement
- `RegistryStore<T>` generic trait -- deferred to persistence layer spec
- `PersistenceError` enum -- deferred, current `BrowserError` is sufficient

## Dependencies

- **Blocks:** E-2 (Project Organization), E-1 (Agent Profiles)
- **Blocked by:** Nothing -- can start immediately

## Risk

- Existing tests reference v0 types -- all need updating (medium effort, mechanical)
- `merge_discoveries` is the most complex piece -- merging HashMap registries with Vec discovery results
- Frontend store computed properties reference old field names (`group` -> `group_id`)
- Tauri commands that do `iter_mut().find()` on Vec must be rewritten for HashMap `.get_mut()`
- `ProjectBulkUpdate` type needs `group_id` instead of `group`
