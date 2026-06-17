# Templates & Config Management -- Tasks

> **Status:** 16/16 complete (42 SP / ~42 SP)
> **Spec:** `specs/20260309-templates/`

## Task Breakdown

### Phase 1: Core Domain Module (Backend Foundation)

#### T-001: Create core/template module with types, error, and traits [3 SP]
- [x] Create `crates/claudius-core/src/core/template/mod.rs` with barrel exports
- [x] Create `crates/claudius-core/src/core/template/types.rs`:
  - `TemplateRecord` struct with all fields, derives, serde attributes
  - `TemplatesFile` struct with version, templates HashMap, extra flatten
  - `InstantiationResult` struct
  - `Default` impl for TemplatesFile
  - Unit tests: roundtrip serialization, defaults, forward compatibility
- [x] Create `crates/claudius-core/src/core/template/error.rs`:
  - `TemplateError` enum with all variants from design
  - `Result<T>` type alias
  - `impl From<TemplateError> for CommandError`
  - Display and error code tests
- [x] Create `crates/claudius-core/src/core/template/traits.rs`:
  - `TemplateStore` trait with `#[async_trait]`, Send + Sync
  - `TemplateInstantiator` trait with `#[async_trait]`, Send + Sync
  - Doc comments on all methods
- [x] Register in `crates/claudius-core/src/core/mod.rs`: `pub mod template;`
- **Verify:** `cargo test -p claudius-core` compiles and type tests pass

#### T-002: Add template_id to ConfigDirRecord [1 SP]
- [x] Add `#[serde(default)] pub template_id: Option<String>` to `ConfigDirRecord` in `core/browser/types.rs`
- [x] Update existing tests that construct ConfigDirRecord (add `template_id: None`)
- [x] Update `migrate_v0_to_v1` to set `template_id: None` on migrated records
- [x] Verify forward compatibility: existing projects.json files parse without template_id field
- **Verify:** `cargo test -p claudius-core` passes, no regressions

#### T-003: Move config_dir.rs from provider to template [2 SP]
- [x] Copy `features/provider/config_dir.rs` to `features/template/config_dir.rs`
- [x] Create `features/template/mod.rs` with barrel exports
- [x] Register in `features/mod.rs`: `pub mod template;`
- [x] Update all import paths that reference `features::provider::config_dir`
- [x] Remove `config_dir.rs` from `features/provider/` and update `provider/mod.rs`
- [x] All existing config_dir tests must pass in new location
- **Verify:** `cargo test -p claudius-core` and `cargo build -p claudius` both pass

### Phase 2: Feature Implementations (Backend Logic)

#### T-004: Implement canned template definitions [2 SP]
- [x] Create `features/template/canned.rs`
- [x] Define `fn canned_templates() -> Vec<TemplateRecord>` with 5 templates:
  - `canned-security-reviewer`: Security review CLAUDE.md content
  - `canned-architect`: Architecture analysis CLAUDE.md content
  - `canned-code-writer`: Implementation-focused CLAUDE.md content
  - `canned-documentation-writer`: Documentation CLAUDE.md content
  - `canned-test-engineer`: Testing-focused CLAUDE.md content
- [x] All canned templates: `is_canned: true`, deterministic IDs, real CLAUDE.md content (not placeholder)
- [x] Tests: all 5 templates load, IDs are unique, names are unique, is_canned is true
- **Verify:** `cargo test -p claudius-core` passes

#### T-005: Implement JsonTemplateStore [4 SP]
- [x] Create `features/template/json_store.rs`
- [x] `JsonTemplateStore` struct with `claudius_dir: PathBuf`
- [x] `load_all()`: read templates.json, merge with canned, return combined
- [x] `get()`: load_all then lookup by ID
- [x] `create()`: validate name uniqueness (across custom + canned), generate UUID, add timestamps, save
- [x] `update()`: validate not canned, validate name uniqueness, update timestamps, save
- [x] `delete()`: validate not canned, remove from file, save
- [x] Atomic write protocol: write to .tmp, rename
- [x] Handle missing file (return empty + canned only)
- [x] Handle corrupt file (log warning, backup, return empty + canned)
- [x] Tests: CRUD operations, canned merging, name conflicts, canned protection, missing file, corrupt file
- **Verify:** `cargo test -p claudius-core` passes

#### T-006: Implement ConfigDirInstantiator [4 SP]
- [x] Create `features/template/instantiator.rs`
- [x] `ConfigDirInstantiator` struct with dependencies: `Arc<dyn TemplateStore>`, home dir path
- [x] `instantiate()` method:
  - Generate config dir slug from project path (reuse config_dir.rs logic)
  - Create `~/.claude-<slug>/` directory
  - Seed from `~/.claude/` (settings.json, settings.local.json)
  - If template_id provided: load template, write CLAUDE.md, merge settings, write MCP config
  - Return InstantiationResult
- [x] Blank instantiation (template_id = None): existing seed-only behavior
- [x] Template CLAUDE.md: write to `CLAUDE.md` in config dir (replaces seeded version)
- [x] Settings merge: deep-merge template overrides into seeded settings.json
- [x] MCP config: write to `.mcp.json` if template has mcp_servers (verify Claude Code reads from this location during implementation)
- [x] Slug collision: if `~/.claude-<slug>/` exists, append numeric suffix (`-2`, `-3`) to create unique dir
- [x] Tests: blank creation, template creation, settings merge, MCP write, slug collision
- **Verify:** `cargo test -p claudius-core` passes

### Phase 3: Tauri Integration

#### T-007: Create template Tauri commands [3 SP]
- [x] Create `src-tauri/src/commands/template.rs`
- [x] Implement commands:
  - `list_templates` -> TemplatesFile
  - `get_template` -> TemplateRecord
  - `create_template` -> TemplateRecord
  - `update_template` -> TemplateRecord
  - `delete_template` -> ()
  - `duplicate_template` -> TemplateRecord (load source, create copy with "Copy of" prefix)
  - `instantiate_template` -> InstantiationResult (calls instantiator + registers in project registry via `State<'_, Arc<dyn ProjectRegistry>>`)
- [x] `instantiate_template` needs both `TemplateInstantiator` and `ProjectRegistry` as State dependencies
- [x] Migrate existing `create_config_dir` command from `commands/provider.rs` to use new instantiator (or remove and redirect callers to `instantiate_template`)
- [x] All commands: `#[tauri::command]`, `#[specta::specta]`, `#[instrument]`, proper error mapping
- [x] Register in `commands/mod.rs`, update `lib.rs` command list (remove old `create_config_dir` from provider)
- **Verify:** `cargo build -p claudius` compiles

#### T-008: Wire template traits in composition root [2 SP]
- [x] In `src-tauri/src/lib.rs` (or app.rs if it exists):
  - Create `JsonTemplateStore` instance
  - Create `ConfigDirInstantiator` instance
  - Register as Tauri managed state: `Arc<dyn TemplateStore>`, `Arc<dyn TemplateInstantiator>`
- [x] Add template commands to the Tauri command registration
- [x] Ensure specta type generation includes new types
- [x] Update provider module to remove config_dir dependency (if any direct usage remains)
- **Verify:** `cargo build -p claudius` compiles, app launches

### Phase 4: Frontend Foundation

#### T-009: Create frontend template types [1 SP]
- [x] Create `src/types/template.ts`:
  - `TemplateRecord` interface matching Rust struct
  - `TemplatesFile` interface
  - `InstantiationResult` interface
- [x] Export from `src/types/index.ts` barrel
- **Verify:** TypeScript compiles (`bun run typecheck` or IDE)

#### T-010: Create template IPC wrappers [2 SP]
- [x] Create `src/ipc/template.ts`:
  - `invokeListTemplates(): Promise<TemplatesFile>`
  - `invokeGetTemplate(id: string): Promise<TemplateRecord>`
  - `invokeCreateTemplate(...): Promise<TemplateRecord>`
  - `invokeUpdateTemplate(...): Promise<TemplateRecord>`
  - `invokeDeleteTemplate(id: string): Promise<void>`
  - `invokeDuplicateTemplate(id: string): Promise<TemplateRecord>`
  - `invokeInstantiateTemplate(projectId: string, templateId?: string): Promise<InstantiationResult>`
- [x] Export from `src/ipc/index.ts` barrel
- **Verify:** TypeScript compiles

#### T-011: Create template Pinia store [3 SP]
- [x] Create `src/stores/useTemplateStore.ts`:
  - State: `templates`, `isLoading`, `error`
  - Computed: `cannedTemplates`, `customTemplates`
  - Actions: `loadTemplates`, `createTemplate`, `updateTemplate`, `deleteTemplate`, `duplicateTemplate`, `instantiateTemplate`
  - `instantiateTemplate` calls IPC then triggers `useBrowserStore.loadProjects()` refresh
- [x] Setup syntax with `defineStore('template', () => { ... })`
- [x] Structured logging via `createLogger`
- **Verify:** TypeScript compiles

### Phase 5: Frontend UI Components

#### T-012: Create TemplateManager modal component [5 SP]
- [x] Create `src/components/TemplateManager.vue`:
  - Modal using existing BaseModal pattern
  - Header: "Manage Templates" title + close button
  - Search input for filtering
  - Two sections: "Built-in" (canned) and "My Templates" (custom)
  - Template cards with: name, description, badges
  - Card actions: View Details, Edit (custom), Duplicate, Delete (custom)
  - "New Template" button opens inline editor
  - Editor form: name input, description textarea, CLAUDE.md textarea, settings JSON textarea, MCP JSON textarea
  - Save/Cancel buttons in editor
  - Confirmation dialog on delete
- [x] BEM class naming: `.template-manager__*`
- [x] Keyboard: Escape closes modal, Tab navigates within
- [x] ARIA: `role="dialog"`, `aria-modal="true"`, `aria-labelledby`
- **Verify:** Component renders, CRUD operations work end-to-end

#### T-013: Create ConfigPicker component [3 SP]
- [x] Create `src/components/ConfigPicker.vue`:
  - Dropdown/popover anchored to trigger element
  - "Blank" option at top of list (no template)
  - Template list below: canned section, custom section
  - Each item: name + short description
  - Click item -> calls `useTemplateStore.instantiateTemplate(projectId, templateId)`
  - Shows loading state during instantiation
  - Closes after successful instantiation
  - Error toast on failure
- [x] BEM class naming: `.config-picker__*`
- [x] Keyboard: arrow keys navigate, Enter selects, Escape closes
- [x] ARIA: `role="listbox"`, `aria-label`
- **Verify:** Component renders, instantiation works

#### T-014: Update ProjectItem for multi-config UX [4 SP]
- [x] When `config_dirs.length > 1`:
  - Render config sub-items below project header (within expanded area)
  - Each sub-item: config label + template badge + [+] session button
  - Config label logic: template name > "Default" > slug-based
  - Template badge shows origin template name (looked up from template store)
  - [+] button starts session in that config's CLAUDE_CONFIG_DIR
- [x] When `config_dirs.length === 1`:
  - Keep existing behavior (single [+] on project header)
- [x] "Add Config" button:
  - Shown on project header (replaces [+] for multi-config, appears alongside [+] for single)
  - Opens ConfigPicker
  - Passes project ID to ConfigPicker
- [x] After new config created: useBrowserStore refresh shows new config sub-item
- [x] Emit events for config-level session start (config_dir path + project_id)
- **Verify:** Multi-config projects show sub-items, single-config projects unchanged

### Phase 6: Integration & Polish

#### T-015: Wire sidebar and command palette integration [2 SP]
- [x] Add "Manage Templates" action to sidebar header menu (gear icon or context menu)
- [x] Add "Manage Templates" to command palette actions
- [x] Wire TemplateManager modal open/close in TheSidebar or App.vue
- [x] Ensure template store loads on app startup (or lazy on first access)
- [x] Wire config-level [+] to session lifecycle (set CLAUDE_CONFIG_DIR before starting session)
- **Verify:** Templates accessible from sidebar, command palette, and config picker

#### T-016: Update documentation [1 SP]
- [x] Amend `docs/adr/011-claudius-user-data-directory.md`: add `templates.json` to directory layout
- [x] Update `docs/reference/claudius-data-schemas.md`: add Section 6 for templates.json schema
- [x] Add `template` to commit scope list in `docs/standards.md` and `CLAUDE.md`
- [x] Update MEMORY.md with new module info
- **Verify:** Docs are accurate and consistent

## Summary

| Phase | Tasks | SP |
|-------|-------|----|
| 1: Core Domain | T-001 to T-003 | 6 |
| 2: Feature Impls | T-004 to T-006 | 10 |
| 3: Tauri Integration | T-007 to T-008 | 5 |
| 4: Frontend Foundation | T-009 to T-011 | 6 |
| 5: Frontend UI | T-012 to T-014 | 12 |
| 6: Integration & Polish | T-015 to T-016 | 3 |
| **Total** | **16 tasks** | **~42 SP** |
