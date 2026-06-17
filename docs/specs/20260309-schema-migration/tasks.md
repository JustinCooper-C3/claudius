# Schema Migration v0 to v1 -- Tasks

> **Status:** 8/8 complete (7 SP / ~7 SP)

## Task Breakdown

### T1: Define v1 Rust types and legacy migration module [1 SP]
`[x]`

**Files:** `crates/claudius-core/src/core/browser/types.rs`

- Add `ProjectsFile`, `ProjectRecord`, `ConfigDirRecord`, `GroupRecord` structs with `#[serde(flatten)]` extra fields
- Update `ProjectBulkUpdate` (`group` -> `group_id`)
- Add private `legacy` module with v0 types (`LegacyRegistryState`, `LegacyProjectEntry`, `LegacyGroupEntry`) for deserialization
- Add `migrate_v0_to_v1()` function
- Add `ProjectsFile::default()` returning version 1 with empty maps
- Keep existing `Project`, `ConfigDir` (discovery types) unchanged
- Remove old `ProjectRegistryState`, `ProjectEntry`, `GroupEntry`

**Tests:**
- v0 JSON deserializes into legacy types
- `migrate_v0_to_v1` preserves all fields
- Group name -> ID mapping correct
- Config dir string -> ConfigDirRecord conversion
- `tracked: true` for migrated projects
- Timestamps populated
- v1 round-trip serialization
- Forward-compat: unknown fields preserved on ProjectsFile, ProjectRecord, GroupRecord
- `ProjectsFile::default()` returns correct structure

### T2: Update ProjectRegistry trait and barrel exports [1 SP]
`[x]`

**Files:** `crates/claudius-core/src/core/browser/traits.rs`, `crates/claudius-core/src/core/browser/mod.rs`, `crates/claudius-core/src/core/mod.rs`

- Change `ProjectRegistry` trait methods: `load() -> ProjectsFile`, `save(&ProjectsFile)`
- Update barrel re-exports in `mod.rs`: remove old type names, add new ones
- Update `core/mod.rs` barrel re-exports

**Tests:** None (trait change, tested via implementation)

### T3: Rewrite JsonProjectRegistry and merge_discoveries [2 SP]
`[x]`

**Files:** `crates/claudius-core/src/features/browser/registry.rs`

- Update `JsonProjectRegistry::load()` with v0/v1 detection and auto-migration
- Update `JsonProjectRegistry::save()` for `ProjectsFile`
- Update `JsonProjectRegistry::bootstrap()` to write v1 default
- Rewrite `merge_discoveries()` for HashMap-based types
- New projects get `tracked: false`, existing preserve all metadata
- Save migrated v1 immediately on first load

**Tests:**
- Bootstrap creates v1 format
- Load v0 file -> auto-migrates to v1
- Load v1 file -> no migration
- Load missing file -> v1 default
- Load corrupt file -> v1 default
- Save/load round-trip
- merge_discoveries: new project added
- merge_discoveries: existing project preserves metadata
- merge_discoveries: config dirs updated from discovery
- merge_discoveries: disconnected projects preserved
- merge_discoveries: new projects get tracked=false
- merge_discoveries: groups unchanged

### T4: Update Tauri browser commands [1 SP]
`[x]`

**Files:** `src-tauri/src/commands/browser.rs`

- `list_projects` returns `ProjectsFile`
- All project lookup commands: `iter_mut().find()` -> `get_mut()`
- Group commands: name-based -> ID-based (`create_group` generates ID, `rename_group` takes ID, `delete_group` takes ID)
- `update_project_group` takes `group_id`
- `bulk_update_projects`: `group` -> `group_id`
- Update error checking for HashMap-based lookups
- Group duplicate check: by name still (can't have two groups with same name)

**Tests:** None in this file (commands are thin, tested via integration)

### T5: Update lib.rs startup flow [0.5 SP]
`[x]`

**Files:** `src-tauri/src/lib.rs`

- Update background discovery merge to use `ProjectsFile`
- `merged.projects.len()` still works on HashMap

**Tests:** None (app-level wiring)

### T6: Update TypeScript types [0.5 SP]
`[x]`

**Files:** `src/types/browser.ts`

- Replace `ProjectRegistryState` with `ProjectsFile`
- Replace `ProjectEntry` with `ProjectRecord`
- Replace `GroupEntry` with `GroupRecord`
- Add `ConfigDirRecord` interface
- Update `ProjectBulkUpdate` (`group` -> `group_id`)

**Tests:** None (type definitions)

### T7: Update IPC wrappers [0.5 SP]
`[x]`

**Files:** `src/ipc/browser.ts`

- `invokeListProjects` returns `ProjectsFile`
- `invokeCreateGroup` returns `GroupRecord`
- `invokeRenameGroup` takes `groupId` + `newName`
- `invokeDeleteGroup` takes `groupId`
- `invokeUpdateProjectGroup` takes `groupId`

**Tests:** None (wrappers are pass-through)

### T8: Update browser store and Vue components [1.5 SP]
`[x]`

**Files:** `src/stores/useBrowserStore.ts`, `src/components/layout/TheSidebar.vue`, `src/components/OnboardingModal.vue`, `src/App.vue`, `src/composables/usePaletteSearch.ts` (if needed)

- **Store (`useBrowserStore.ts`):**
  - `loadProjects()`: convert `Record<string, ProjectRecord>` to arrays
  - `projects` ref type: `ProjectRecord[]`
  - `groups` ref type: `GroupRecord[]`
  - `sortedProjects` computed: `p.group` -> `p.group_id`
  - `sortedGroups` computed: works with `GroupRecord[]`
  - Group actions: name-based -> ID-based
  - `updateGroup`: `group` -> `groupId`
  - `renameGroup`: `oldName` -> `groupId` + `newName`
  - `deleteGroup`: `name` -> `groupId`
  - `createGroup`: handle returned `GroupRecord` with `id`
  - `shouldShowOnboarding`: `p.group` -> `p.group_id`
  - `selectedProject` computed: works with new type

- **TheSidebar.vue:**
  - `groupedProjects` computed: `project.group` -> `project.group_id`
  - Context menu: group comparison uses `.id` instead of `.name`
  - `moveProject` calls: pass group ID instead of name
  - `deleteGroup` calls: pass group ID instead of name
  - Group collapse/filter: `p.group === groupName` -> `p.group_id === groupId`
  - Import type: `ProjectEntry` -> `ProjectRecord`

- **OnboardingModal.vue:**
  - Props: `ProjectEntry[]` -> `ProjectRecord[]`, `GroupEntry[]` -> `GroupRecord[]`
  - `ProjectRow.group` -> `ProjectRow.group_id` (or keep as name for UI, map to ID on emit)
  - `handleImport` builds `ProjectBulkUpdate` with `group_id` instead of `group`
  - Import type references

- **App.vue:**
  - `handleOnboardingImport`: `u.group` -> `u.group_id`, create groups and map names to IDs

**Tests:** None (store is integration-tested via app)
