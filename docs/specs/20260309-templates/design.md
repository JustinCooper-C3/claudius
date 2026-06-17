# Templates & Config Management -- Design

> **Status:** COMPLETE
> **Spec:** `specs/20260309-templates/`

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Module boundaries, naming, IPC, error patterns, DI |
| ADR-011 | `docs/adr/011-claudius-user-data-directory.md` | `.claudius/` layout |
| Data Schemas | `docs/reference/claudius-data-schemas.md` | v1 schema, atomic write, forward compat |
| Browser Types | `crates/claudius-core/src/core/browser/types.rs` | ConfigDirRecord, ProjectRecord |
| Config Dir Creation | `crates/claudius-core/src/features/provider/config_dir.rs` | Existing creation logic to move |
| Browser Traits | `crates/claudius-core/src/core/browser/traits.rs` | ProjectRegistry trait pattern |
| Browser Commands | `src-tauri/src/commands/browser.rs` | Command pattern reference |
| Error Pattern | `docs/patterns/rust-error.rs` | Error enum template |
| Trait Pattern | `docs/patterns/rust-trait.rs` | Trait definition template |
| IPC Pattern | `docs/patterns/ipc-wrapper.ts` | Frontend IPC wrapper template |
| Store Pattern | `docs/patterns/vue-store.ts` | Pinia store template |

## Approach

This feature introduces a new `template` domain module (core + features) alongside modifications to the existing `browser` domain. The work spans both backend (Rust) and frontend (Vue/TS).

**Backend:**
1. New `core/template/` module -- traits, types, error enum
2. New `features/template/` module -- JSON file storage, config dir creation (moved from provider), canned template registry
3. Amended `core/browser/types.rs` -- add `template_id` to ConfigDirRecord
4. New `commands/template.rs` -- Tauri command handlers
5. Composition root wiring in `app.rs`

**Frontend:**
1. New `src/ipc/template.ts` -- typed IPC wrappers
2. New `src/stores/useTemplateStore.ts` -- template state management
3. New `src/components/TemplateManager.vue` -- management panel (modal)
4. New `src/components/ConfigPicker.vue` -- template/blank picker for instantiation
5. Modified `src/components/ProjectItem.vue` -- multi-config sub-items, config picker integration

## Module Architecture

```
core/template/
  mod.rs          -- barrel exports
  traits.rs       -- TemplateStore, TemplateInstantiator traits
  types.rs        -- TemplateRecord, TemplatesFile, CannedTemplate
  error.rs        -- TemplateError enum

features/template/
  mod.rs          -- barrel exports
  json_store.rs   -- JsonTemplateStore impl (reads/writes templates.json)
  instantiator.rs -- ConfigDirInstantiator impl (creates config dirs from templates)
  canned.rs       -- Built-in template definitions
  config_dir.rs   -- MOVED from features/provider/config_dir.rs (slug generation, dir creation)
```

## Rust Types

### TemplateRecord (core/template/types.rs)

```rust
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TemplateRecord {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub is_canned: bool,
    #[serde(default)]
    pub claude_md_content: String,
    pub settings_overrides: Option<serde_json::Value>,
    pub mcp_servers: Option<serde_json::Value>,
    #[serde(default = "default_timestamp")]
    pub created_at: String,
    #[serde(default = "default_timestamp")]
    pub updated_at: String,
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: HashMap<String, serde_json::Value>,
}
```

### TemplatesFile (core/template/types.rs)

```rust
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TemplatesFile {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub templates: HashMap<String, TemplateRecord>,
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: HashMap<String, serde_json::Value>,
}
```

### TemplateError (core/template/error.rs)

```rust
#[derive(Debug, Error)]
pub enum TemplateError {
    #[error("template not found: {id}")]
    NotFound { id: String },

    #[error("template name already exists: {name}")]
    NameConflict { name: String },

    #[error("cannot modify canned template: {id}")]
    CannotModifyCanned { id: String },

    #[error("invalid input: {message}")]
    InvalidInput { message: String },

    #[error("config dir creation failed: {0}")]
    ConfigDirCreation(String),

    #[error(transparent)]
    Io(#[from] std::io::Error),

    #[error("serialization error")]
    Serialization(#[from] serde_json::Error),
}
```

Error code mapping:
- `NotFound` -> `TEMPLATE_NOT_FOUND`
- `NameConflict` -> `TEMPLATE_NAME_CONFLICT`
- `CannotModifyCanned` -> `TEMPLATE_CANNOT_MODIFY_CANNED`
- `InvalidInput` -> `TEMPLATE_INVALID_INPUT`
- `ConfigDirCreation` -> `TEMPLATE_CONFIG_DIR_CREATION`
- `Io` -> `INTERNAL_ERROR` (redacted)
- `Serialization` -> `INTERNAL_ERROR` (redacted)

### ConfigDirRecord Amendment

```rust
// In core/browser/types.rs, add to ConfigDirRecord:
#[serde(default)]
pub template_id: Option<String>,
```

## Traits

### TemplateStore (core/template/traits.rs)

```rust
#[async_trait]
pub trait TemplateStore: Send + Sync {
    /// Load all templates (custom + canned merged).
    async fn load_all(&self) -> Result<TemplatesFile>;

    /// Get a single template by ID.
    async fn get(&self, id: &str) -> Result<TemplateRecord>;

    /// Create a new custom template. Returns the created record.
    async fn create(&self, template: TemplateRecord) -> Result<TemplateRecord>;

    /// Update an existing custom template. Errors on canned.
    async fn update(&self, template: TemplateRecord) -> Result<TemplateRecord>;

    /// Delete a custom template by ID. Errors on canned.
    async fn delete(&self, id: &str) -> Result<()>;
}
```

### TemplateInstantiator (core/template/traits.rs)

```rust
#[async_trait]
pub trait TemplateInstantiator: Send + Sync {
    /// Create a new config directory from a template.
    ///
    /// Creates `~/.claude-<slug>/`, seeds with default config + template content,
    /// and returns the config dir path + metadata.
    async fn instantiate(
        &self,
        project_path: &str,
        template_id: Option<&str>,
    ) -> Result<InstantiationResult>;
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct InstantiationResult {
    pub config_dir_path: String,
    pub project_slug: String,
    pub template_id: Option<String>,
}
```

## Feature Implementations

### JsonTemplateStore (features/template/json_store.rs)

- Reads/writes `~/.claudius/templates.json`
- Merges canned templates into the loaded data (canned are not in the file, they're compiled-in)
- Uses atomic write protocol (same as ProjectRegistry)
- Forward-compatible with `#[serde(flatten)]`
- Name uniqueness enforced across both canned and custom

### ConfigDirInstantiator (features/template/instantiator.rs)

- Uses the moved `config_dir.rs` logic for slug generation and directory creation
- When `template_id` is Some: loads the template, applies CLAUDE.md content and settings
- When `template_id` is None: blank config (existing behavior -- seed from `~/.claude/` only)
- Template CLAUDE.md content replaces the seeded CLAUDE.md (not appended -- simpler, and the default CLAUDE.md from `~/.claude/` is user-specific anyway)
- Settings overrides merged into seeded settings.json via JSON merge
- MCP servers written to `.mcp.json` in the config dir (Claude Code's MCP config location)

### Canned Templates (features/template/canned.rs)

- Static `Vec<TemplateRecord>` compiled into the binary
- IDs are deterministic slugs: `canned-security-reviewer`, `canned-architect`, etc.
- `is_canned: true` flag prevents modification
- Returned alongside custom templates in `load_all()`

## Tauri Commands (commands/template.rs)

| Command | Signature | Description |
|---------|-----------|-------------|
| `list_templates` | `() -> TemplatesFile` | Load all templates (custom + canned) |
| `get_template` | `(id: String) -> TemplateRecord` | Get single template by ID |
| `create_template` | `(name, description, claude_md, settings, mcp) -> TemplateRecord` | Create custom template |
| `update_template` | `(id, name, description, claude_md, settings, mcp) -> TemplateRecord` | Update custom template |
| `delete_template` | `(id: String) -> ()` | Delete custom template |
| `duplicate_template` | `(id: String) -> TemplateRecord` | Clone any template to custom |
| `instantiate_template` | `(project_id, template_id: Option) -> InstantiationResult` | Create config dir from template |

## Frontend Architecture

### IPC Wrappers (src/ipc/template.ts)

Typed wrappers for all template commands. Never call `invoke()` directly.

### Template Store (src/stores/useTemplateStore.ts)

```typescript
// State
templates: ref<TemplateRecord[]>([])
isLoading: ref(false)
error: ref<string | null>(null)

// Computed
cannedTemplates: computed  // filter is_canned
customTemplates: computed  // filter !is_canned

// Actions
loadTemplates()
createTemplate(...)
updateTemplate(...)
deleteTemplate(id)
duplicateTemplate(id)
instantiateTemplate(projectId, templateId?)
```

### TemplateManager.vue (modal)

- Full-screen modal (using existing BaseModal pattern)
- Two sections: "Built-in Templates" (canned, top) and "My Templates" (custom, below)
- Each template card: name, description, badges (Built-in/Custom)
- Actions: View, Edit, Duplicate, Delete (context-appropriate per canned/custom)
- "New Template" button opens editor view within the modal
- Editor view: form with name, description, CLAUDE.md textarea, settings JSON editor, MCP JSON editor
- Search input for filtering templates

### ConfigPicker.vue (dropdown/popover)

- Triggered by [+] button on project header or "Add Config" action
- Lists: "Blank" at top, then templates grouped by canned/custom
- Each item: name + short description
- Selecting an item calls `instantiateTemplate(projectId, templateId)`
- After instantiation: refreshes project data, new config appears in sidebar

### ProjectItem.vue Changes

- When `config_dirs.length > 1`: render config sub-items below project header
- Each config sub-item: display label + template badge + [+] session button
- Config display label logic:
  1. If `template_id` exists and template found: template name
  2. If `is_default`: "Default"
  3. Else: slug-based name derived from config dir path
- "Add Config" button replaces single [+] for multi-config projects
- Single-config projects keep existing behavior until user adds a second config

## File Inventory

### New Files

| File | Purpose |
|------|---------|
| `crates/claudius-core/src/core/template/mod.rs` | Barrel exports |
| `crates/claudius-core/src/core/template/traits.rs` | TemplateStore, TemplateInstantiator traits |
| `crates/claudius-core/src/core/template/types.rs` | TemplateRecord, TemplatesFile, InstantiationResult |
| `crates/claudius-core/src/core/template/error.rs` | TemplateError enum |
| `crates/claudius-core/src/features/template/mod.rs` | Barrel exports |
| `crates/claudius-core/src/features/template/json_store.rs` | JSON file storage impl |
| `crates/claudius-core/src/features/template/instantiator.rs` | Config dir creation from template |
| `crates/claudius-core/src/features/template/canned.rs` | Built-in template definitions |
| `crates/claudius-core/src/features/template/config_dir.rs` | MOVED from provider/config_dir.rs |
| `src-tauri/src/commands/template.rs` | Tauri command handlers |
| `src/ipc/template.ts` | Typed IPC wrappers |
| `src/stores/useTemplateStore.ts` | Pinia template store |
| `src/components/TemplateManager.vue` | Template management modal |
| `src/components/ConfigPicker.vue` | Template/blank picker for instantiation |
| `src/types/template.ts` | Frontend template type definitions |

### Modified Files

| File | Changes |
|------|---------|
| `crates/claudius-core/src/core/mod.rs` | Add `pub mod template;` |
| `crates/claudius-core/src/core/browser/types.rs` | Add `template_id: Option<String>` to ConfigDirRecord |
| `crates/claudius-core/src/features/mod.rs` | Add `pub mod template;` |
| `crates/claudius-core/src/features/provider/mod.rs` | Remove `config_dir` re-export, add deprecation note |
| `src-tauri/src/commands/mod.rs` | Register template commands |
| `src-tauri/src/lib.rs` | Wire template traits in composition root |
| `src/ipc/index.ts` | Export template wrappers |
| `src/components/ProjectItem.vue` | Multi-config sub-items, config picker |
| `src-tauri/src/commands/provider.rs` | Remove `create_config_dir` command (replaced by template instantiator) |
| `src-tauri/src/lib.rs` | Remove old `create_config_dir` from command list, add template commands, wire template state |
| `src/stores/useBrowserStore.ts` | Integrate config creation refresh |
| `src/components/layout/TheSidebar.vue` | Add "Manage Templates" action |

### Deleted Files

| File | Reason |
|------|--------|
| `crates/claudius-core/src/features/provider/config_dir.rs` | Moved to features/template/config_dir.rs |

### Important: Existing Command Migration

The existing `create_config_dir` command in `src-tauri/src/commands/provider.rs` (line ~295) directly imports `claudius_core::features::provider::config_dir::create_config_dir`. When moving config_dir.rs, this command must either:
- Be updated to import from the new location (`features::template::config_dir`), OR
- Be replaced by the new `instantiate_template` command (preferred -- consolidates config creation into one path)

The command is also registered in `src-tauri/src/lib.rs` (line ~221) and must be updated there too.

## Data Flow

### Template CRUD Flow
```
User action in TemplateManager
  -> useTemplateStore action
  -> IPC wrapper (src/ipc/template.ts)
  -> Tauri command (commands/template.rs)
  -> TemplateStore trait (core/template/)
  -> JsonTemplateStore impl (features/template/json_store.rs)
  -> Read/write ~/.claudius/templates.json
  -> Return to frontend, update store state
```

### Config Instantiation Flow
```
User clicks [+] on project / selects template in ConfigPicker
  -> useTemplateStore.instantiateTemplate(projectId, templateId)
  -> IPC: invoke instantiate_template
  -> Tauri command -> TemplateInstantiator trait
  -> ConfigDirInstantiator impl:
    1. Resolve project path from project_id
    2. Generate config dir slug
    3. Create ~/.claude-<slug>/ directory
    4. Seed from ~/.claude/ (settings.json, settings.local.json)
    5. If template: apply CLAUDE.md content, settings overrides, MCP config
    6. Return InstantiationResult with path + slug
  -> Command registers new config dir in ProjectRegistry
  -> Return to frontend
  -> useBrowserStore.loadProjects() to refresh sidebar
```

### Canned Template Resolution Flow
```
JsonTemplateStore.load_all()
  1. Read ~/.claudius/templates.json (custom templates)
  2. Load canned templates from compiled-in definitions
  3. Merge: canned templates use deterministic IDs, custom templates use UUIDs
  4. If custom template has same ID as canned (shouldn't happen), custom wins
  5. Return merged TemplatesFile
```

## Config Dir Seeding Rules

When instantiating from a template, the seeding order is:

1. **Base seed from `~/.claude/`:** Copy `settings.json`, `settings.local.json` (existing behavior)
2. **Template CLAUDE.md:** Write template's `claude_md_content` to `CLAUDE.md` in the new config dir (replaces any seeded CLAUDE.md)
3. **Template settings overrides:** If `settings_overrides` is not null, deep-merge into the seeded `settings.json`
4. **Template MCP servers:** If `mcp_servers` is not null, write to `.mcp.json` in the new config dir

For blank configs (no template), only step 1 applies (existing behavior preserved exactly).

**Slug collision handling:** A project can have multiple config dirs. The existing `create_config_dir` generates `~/.claude-<slug>/` from the project path, but this only works for the first config. For additional configs, the instantiator appends a numeric suffix: `~/.claude-<slug>-2/`, `~/.claude-<slug>-3/`, etc. The suffix is determined by scanning existing directories.

**MCP config location:** The design assumes `.mcp.json` in the config dir. This must be verified against Claude Code's actual MCP config resolution during implementation. If Claude Code uses a different path (e.g., `settings.json` `mcpServers` key), adjust accordingly.

## CSS Class Naming (BEM)

| Component | Block | Key Elements |
|-----------|-------|-------------|
| TemplateManager | `.template-manager` | `__header`, `__search`, `__section`, `__list`, `__card`, `__editor` |
| ConfigPicker | `.config-picker` | `__header`, `__list`, `__item`, `__blank` |
| ProjectItem (additions) | `.project-item` | `__configs`, `__config-item`, `__config-label`, `__config-badge` |

## Testing Strategy

### Backend (Rust)
- `core/template/types.rs`: serialization roundtrips, default values
- `features/template/json_store.rs`: CRUD operations, canned merging, name conflict detection
- `features/template/instantiator.rs`: config dir creation, template seeding, blank creation
- `features/template/canned.rs`: all canned templates load, IDs are deterministic
- `features/template/config_dir.rs`: existing tests migrate from provider/config_dir.rs
- `commands/template.rs`: happy path + error path per command

### Frontend (TypeScript)
- `useTemplateStore`: load, create, update, delete, duplicate, instantiate
- IPC mock tests for type safety

## Accessibility

- TemplateManager modal: focus trap, Escape to close, aria-labelledby
- ConfigPicker: keyboard navigable (arrow keys), aria-listbox role
- Template cards: focusable, Enter/Space to activate actions
- Config sub-items in sidebar: part of existing tree navigation

## Migration Notes

- `template_id` field on ConfigDirRecord uses `#[serde(default)]` so existing projects.json files work without migration
- No version bump on projects.json needed (additive field with default)
- Templates.json is a new file -- no migration needed
- Moving config_dir.rs: update all import paths, ensure provider/mod.rs no longer exports it
