# Schema Migration v0 to v1 -- Design

> **Status:** COMPLETE

## Approach

Migrate the persistence types in-place within `core/browser/types.rs` and update all consumers. The v0 types are replaced by v1 types. A migration function converts v0 JSON on load. No parallel type system -- clean cutover.

## Type Mappings

### Rust Types (core/browser/types.rs)

| v0 Type | v1 Type | Key Changes |
|---------|---------|-------------|
| `ProjectRegistryState` | `ProjectsFile` | Added `version: u32`, `projects` is `HashMap<String, ProjectRecord>`, `groups` is `HashMap<String, GroupRecord>`, added `extra` for forward-compat |
| `ProjectEntry` | `ProjectRecord` | Added `tracked`, `created_at`, `updated_at`, `extra`. `group` -> `group_id`. `config_dirs: Vec<String>` -> `config_dirs: Vec<ConfigDirRecord>` |
| `GroupEntry` | `GroupRecord` | Added `id`, `extra`. Keyed by ID in parent map |
| *(flattened strings)* | `ConfigDirRecord` | New type: `path`, `project_slug`, `is_default`, `account_uuid` |
| `ProjectBulkUpdate` | `ProjectBulkUpdate` | `group` -> `group_id` field rename |

### TypeScript Types (src/types/browser.ts)

| v0 Type | v1 Type | Changes |
|---------|---------|---------|
| `ProjectRegistryState` | `ProjectsFile` | `version`, maps instead of arrays |
| `ProjectEntry` | `ProjectRecord` | `tracked`, timestamps, `group_id`, structured config_dirs |
| `GroupEntry` | `GroupRecord` | Added `id` |
| *(string[])* | `ConfigDirRecord` | New interface |
| `ProjectBulkUpdate` | `ProjectBulkUpdate` | `group` -> `group_id` |

## File Inventory

### Files to Modify

| File | Changes |
|------|---------|
| `crates/claudius-core/src/core/browser/types.rs` | Replace v0 types with v1, add migration fn |
| `crates/claudius-core/src/core/browser/traits.rs` | `ProjectRegistry` trait: `ProjectRegistryState` -> `ProjectsFile` |
| `crates/claudius-core/src/core/browser/mod.rs` | Update barrel re-exports |
| `crates/claudius-core/src/core/mod.rs` | Update barrel re-exports |
| `crates/claudius-core/src/features/browser/registry.rs` | Update `JsonProjectRegistry` impl + `merge_discoveries` |
| `src-tauri/src/commands/browser.rs` | Update all commands for new types |
| `src-tauri/src/lib.rs` | Update startup merge flow |
| `src/types/browser.ts` | Replace v0 TS types with v1 |
| `src/ipc/browser.ts` | Update return types |
| `src/stores/useBrowserStore.ts` | Update state types, computed props, actions |

### Files NOT Modified

| File | Reason |
|------|--------|
| `crates/claudius-core/src/features/browser/scanner.rs` | Discovery type `Project` unchanged |
| `crates/claudius-core/src/features/browser/archive.rs` | `ArchivedSessionsFile` already v1 |
| `crates/claudius-core/src/features/browser/jsonl_parser.rs` | Session parsing unrelated |
| `crates/claudius-core/src/core/browser/error.rs` | Error types unchanged |
| Vue components | They consume store, not types directly (will just work) |

## Migration Strategy

### Detection

On `load()`, attempt to deserialize as `ProjectsFile` (v1) first. If that fails (missing `version` field), try as legacy `ProjectRegistryState` (v0). The v0 types are kept as private `legacy::*` types within `types.rs` for deserialization only.

```
load():
  1. Read file content
  2. Try serde_json::from_str::<ProjectsFile>  (v1)
     - If version >= 1: return as-is
  3. Try serde_json::from_str::<LegacyProjectRegistryState>  (v0)
     - If success: run migrate_v0_to_v1(), save immediately, return v1
  4. If both fail: return ProjectsFile::default()
```

### v0 to v1 Conversion Rules

| v0 Field | v1 Field | Conversion |
|----------|----------|------------|
| `projects: Vec<ProjectEntry>` | `projects: HashMap<String, ProjectRecord>` | Key = `entry.id` |
| `ProjectEntry.group: Option<String>` | `ProjectRecord.group_id: Option<String>` | Look up group name -> generated group ID |
| `ProjectEntry.config_dirs: Vec<String>` | `ProjectRecord.config_dirs: Vec<ConfigDirRecord>` | Wrap each path string, infer `is_default`, set `project_slug` from project ID, `account_uuid: None` |
| *(missing)* | `ProjectRecord.tracked` | `true` for migrated projects (they were visible) |
| *(missing)* | `ProjectRecord.created_at` | Current timestamp |
| *(missing)* | `ProjectRecord.updated_at` | Current timestamp |
| `groups: Vec<GroupEntry>` | `groups: HashMap<String, GroupRecord>` | Key = slugified name (lowercase, spaces to hyphens) |
| `GroupEntry.name` | `GroupRecord.id` + `GroupRecord.name` | ID = slugified name, name preserved |

### Default Config Dir Detection

During migration, a config dir path is marked `is_default: true` if it ends with `/.claude` or `\.claude` (the standard default config dir). All others are `is_default: false`.

## merge_discoveries Rewrite

The function signature changes:

```rust
// Old
pub fn merge_discoveries(
    existing: &ProjectRegistryState,
    discovered: &[Project],
) -> ProjectRegistryState

// New
pub fn merge_discoveries(
    existing: &ProjectsFile,
    discovered: &[Project],
) -> ProjectsFile
```

Logic changes:
1. Iterate `discovered` projects (still `Vec<Project>` from scanner)
2. For each, check `existing.projects.get(&project.id)`
3. If found: update `config_dirs` from discovery, update `updated_at`, preserve all user metadata
4. If not found: insert new `ProjectRecord` with defaults (`tracked: false`, current timestamps)
5. Existing projects not in discovered are preserved (disconnected drives)
6. Groups are cloned as-is (discovery doesn't affect groups)
7. Version stays at 1

Key difference: new projects get `tracked: false` (not visible until user opts in). Migrated v0 projects get `tracked: true` (they were already visible).

## Command Updates

All commands that do `state.projects.iter_mut().find(|p| p.id == project_id)` change to `state.projects.get_mut(&project_id)`. This is simpler and O(1).

Group commands change from name-based lookup to ID-based lookup:
- `create_group`: generate UUID-like ID, insert into HashMap
- `rename_group`: takes `group_id` + `new_name` instead of `old_name` + `new_name`
- `delete_group`: takes `group_id` instead of `name`
- `update_project_group`: takes `group_id` instead of `group` name

The `list_projects` command returns `ProjectsFile` instead of `ProjectRegistryState`.

## Frontend Updates

### TypeScript Types

Replace `ProjectRegistryState`, `ProjectEntry`, `GroupEntry` with v1 equivalents. The `ProjectsFile` uses `Record<string, ProjectRecord>` for projects and groups.

### Store Changes

- `projects` ref changes from `ProjectEntry[]` to `ProjectRecord[]` (converted from HashMap on load)
- `groups` ref changes from `GroupEntry[]` to `GroupRecord[]` (converted from HashMap on load)
- `loadProjects()` converts the HashMap response to arrays for reactive iteration
- `sortedProjects` computed: `p.group` -> `p.group_id`
- Group management: name-based -> ID-based
- `updateGroup`: `group: string | null` -> `groupId: string | null`

### IPC Changes

- `invokeListProjects` returns `ProjectsFile`
- `invokeCreateGroup` takes `name`, returns `GroupRecord`
- `invokeRenameGroup` takes `groupId` + `newName`
- `invokeDeleteGroup` takes `groupId`
- `invokeUpdateProjectGroup` takes `groupId`

## Test Plan

### Unit Tests (Rust)

1. **Migration tests:**
   - v0 JSON -> v1 migration preserves all fields
   - v0 JSON with groups -> group IDs correctly generated
   - v0 JSON with group references -> `group_id` correctly mapped
   - v0 config_dirs strings -> ConfigDirRecord conversion
   - Missing file -> v1 default
   - Corrupt file -> v1 default
   - v1 JSON loads without migration

2. **Forward-compat tests:**
   - Unknown fields survive round-trip on ProjectsFile
   - Unknown fields survive round-trip on ProjectRecord
   - Unknown fields survive round-trip on GroupRecord

3. **merge_discoveries tests:**
   - New project added to empty registry
   - Existing project preserves user metadata
   - Config dirs updated from discovery
   - Disconnected projects preserved
   - New projects get `tracked: false`
   - Groups preserved through merge

4. **Serialization tests:**
   - ProjectsFile round-trip
   - ConfigDirRecord round-trip
   - GroupRecord round-trip
   - ProjectBulkUpdate round-trip

### Integration Tests

- Bootstrap creates v1 default
- Load -> save -> load round-trip
- v0 file auto-migrated on first load, subsequent loads are v1

## Decisions

| Decision | Rationale |
|----------|-----------|
| Keep v0 types as private `legacy` module | Clean migration code, no public API pollution |
| Group IDs from slugified names | Deterministic, human-readable, no UUID dependency for migration |
| New discovered projects get `tracked: false` | Prevents sidebar flood; user opts in |
| Migrated v0 projects get `tracked: true` | They were already visible, don't hide them |
| Save immediately after migration | Migration only runs once |
| `extra` field on all record types | Forward compatibility per data schemas doc |
| Keep `ProjectBulkUpdate` in same file | It's a command payload, not a persistence type, but co-located for convenience |
| Store converts HashMap to Array | Vue reactivity works better with arrays; HashMap is storage, array is display |
