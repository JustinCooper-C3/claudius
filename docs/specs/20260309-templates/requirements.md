# Templates & Config Management -- Requirements

> **Status:** COMPLETE
> **Phase:** E-1 (Templates & Config Management)
> **Blocked by:** E-2 Project Organization (COMPLETE), E-0 Schema Migration (COMPLETE)
> **Blocks:** F (UI Polish)

## Summary

A template system for Claudius that lets users create, manage, and instantiate named configuration blueprints. Templates are stored in `~/.claudius/templates.json` and contain CLAUDE.md content, settings overrides, and MCP server configuration. Instantiating a template creates a new Claude config directory (`~/.claude-<slug>/`) seeded with the template's content. Canned templates ship as read-only presets that can be cloned into custom templates for editing.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| ADR-011 | `docs/adr/011-claudius-user-data-directory.md` | `.claudius/` directory layout, config dir creation pattern |
| ADR-010 | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for Claude Code data |
| Claudius Data Schemas | `docs/reference/claudius-data-schemas.md` | v1 schema for projects.json, ConfigDirRecord |
| Coding Standards | `docs/standards.md` | Module boundaries, naming, IPC, error patterns |
| Browser Types | `crates/claudius-core/src/core/browser/types.rs` | ConfigDirRecord, ProjectRecord |
| Config Dir Creation | `crates/claudius-core/src/features/provider/config_dir.rs` | Existing config dir creation logic |
| Browser Commands | `src-tauri/src/commands/browser.rs` | Existing project/group commands |
| Browser Store | `src/stores/useBrowserStore.ts` | Existing project/session state management |
| Project Organization Spec | `specs/20260309-project-organization/` | E-2 sidebar infrastructure this builds on |

## Terminology (Locked)

- **Template** = reusable blueprint stored in `~/.claudius/templates.json`. Contains name, CLAUDE.md content, settings overrides, MCP server config, etc.
- **Config** = a `~/.claude-*/` directory (the actual running environment). The default config is `~/.claude/`.
- **Project** = a codebase on disk. Can have sessions in multiple configs.
- **Session** = a conversation in a specific project + config combo.

Flow: Template -> instantiate -> Config -> use in -> Project -> start -> Session

## Scope Boundaries

**In scope:**
- Template CRUD -- create, edit, delete, duplicate
- Canned templates -- shipped read-only presets (cloned to custom if user wants to edit)
- Config creation from template -- instantiate a new `~/.claude-<slug>/` seeded with template content
- Config creation blank -- create a config dir with no template origin (seeded from default `~/.claude/` only)
- Multi-config project UX -- config picker under project header, [+] per config
- `template_id` field on ConfigDirRecord (optional, for "created from" lineage tracking)
- Template storage in `~/.claudius/templates.json`
- ADR-011 amendment to include templates.json
- Move `config_dir.rs` from `features/provider/` to `features/template/` (it's not a provider concern)
- New `core/template/` domain module (traits, types, error)
- New `features/template/` implementation

**Out of scope:**
- Template sync/propagation to existing config dirs (explicitly rejected -- strict snapshot model)
- Nested/hierarchical templates
- Template sharing/export
- Multi-account switching (Phase 5.1)
- Token harvesting / credential management
- Template marketplace or community templates

**Touches:**
- `crates/claudius-core/src/core/template/` -- NEW domain module
- `crates/claudius-core/src/features/template/` -- NEW feature implementation
- `crates/claudius-core/src/core/browser/types.rs` -- add `template_id` to ConfigDirRecord
- `crates/claudius-core/src/features/provider/config_dir.rs` -- MOVE to `features/template/`
- `src-tauri/src/commands/template.rs` -- NEW Tauri commands
- `src/ipc/template.ts` -- NEW IPC wrappers
- `src/stores/useTemplateStore.ts` -- NEW Pinia store
- `src/components/TemplateManager.vue` -- NEW template management panel
- `src/components/ConfigPicker.vue` -- NEW config picker for multi-config projects
- `src/components/ProjectItem.vue` -- integrate config picker, update [+] button behavior
- `src/stores/useBrowserStore.ts` -- integrate template/config actions
- `docs/reference/claudius-data-schemas.md` -- add templates.json schema
- `docs/adr/011-claudius-user-data-directory.md` -- amend to include templates.json

## Pre-Resolved Decisions

1. **Storage format:** Single `templates.json` in `~/.claudius/` (matches projects.json pattern).
2. **Template != Config dir:** Templates are blueprints, config dirs are instances. One template can spawn many config dirs. Confirmed.
3. **Instantiation model:** Strict snapshot (one-time copy). No live sync between template and config dirs. Users can re-instantiate or manually edit.
4. **Canned templates:** Read-only presets shipped with Claudius. If user wants to edit, the canned template is cloned into a custom template first.

## User Stories

### US-1: Create Custom Template

**As a** user,
**I want to** create a named template with custom CLAUDE.md instructions and settings,
**so that** I can reuse the same agent configuration across multiple projects.

**Acceptance Criteria:**
- [ ] User can create a template from the template management panel
- [ ] Template has required fields: name (unique, non-empty)
- [ ] Template has optional fields: description, CLAUDE.md content, settings overrides, MCP server config
- [ ] Created template appears in the template list immediately
- [ ] Template persists to `~/.claudius/templates.json`
- [ ] Validation: name must be unique among custom templates (canned names are reserved)
- [ ] Validation: name cannot be empty or whitespace-only

### US-2: Edit Template

**As a** user,
**I want to** edit an existing custom template's fields,
**so that** I can refine my agent configuration over time.

**Acceptance Criteria:**
- [ ] User can edit name, description, CLAUDE.md content, settings overrides, and MCP server config
- [ ] Changes save on explicit confirm (not auto-save)
- [ ] Editing does NOT propagate to existing config dirs created from this template (strict snapshot)
- [ ] A note in the UI clarifies that changes only affect future instantiations
- [ ] Canned templates cannot be edited directly -- user must clone to custom first
- [ ] Validation rules same as create (unique name, non-empty)

### US-3: Delete Template

**As a** user,
**I want to** delete a custom template I no longer need,
**so that** my template list stays clean.

**Acceptance Criteria:**
- [ ] Delete action available in template management panel
- [ ] Confirmation prompt before deletion ("Delete template 'X'? Config dirs created from this template will not be affected.")
- [ ] Deleting a template does NOT delete config dirs that were instantiated from it
- [ ] Config dirs retain their `template_id` reference (becomes a dangling reference, handled gracefully)
- [ ] Canned templates cannot be deleted
- [ ] Template removed from `templates.json` immediately

### US-4: Duplicate Template

**As a** user,
**I want to** duplicate a template (custom or canned) as a starting point for a new one,
**so that** I don't have to start from scratch.

**Acceptance Criteria:**
- [ ] Duplicate action available on any template (custom or canned)
- [ ] Creates a new custom template with name "Copy of <original name>"
- [ ] All fields copied from the source template
- [ ] New template gets a new unique ID (not the same as the source)
- [ ] User is directed to the edit view to customize the duplicate
- [ ] Duplicating a canned template is the path to editing canned content

### US-5: Browse Canned Templates

**As a** user,
**I want to** browse shipped preset templates,
**so that** I can quickly set up common agent configurations without manual authoring.

**Acceptance Criteria:**
- [ ] Canned templates visible in the template management panel, visually distinct from custom
- [ ] Canned templates marked with a "Built-in" badge or label
- [ ] Canned templates are read-only -- no edit or delete actions
- [ ] User can view full details of a canned template (name, description, CLAUDE.md content)
- [ ] "Clone to Custom" action creates an editable copy (same as Duplicate)
- [ ] At least 4 canned templates shipped (see Canned Template Inventory below)

### US-6: Create Config from Template (Instantiation)

**As a** user,
**I want to** create a new config directory for a project by selecting a template,
**so that** the config dir is pre-seeded with my desired agent configuration.

**Acceptance Criteria:**
- [ ] "Add Config" action available on project items (replaces current [+] for multi-config)
- [ ] Opens a picker showing: available templates (custom + canned) and a "Blank" option
- [ ] Selecting a template creates a new `~/.claude-<slug>/` directory
- [ ] Config dir seeded with: base files from `~/.claude/` (settings.json, settings.local.json) PLUS template's CLAUDE.md content, settings overrides, MCP config
- [ ] Template's CLAUDE.md content is APPENDED to (or replaces -- user chooses) the default CLAUDE.md
- [ ] New config dir registered in the project's `config_dirs` in `projects.json`
- [ ] `template_id` set on the new ConfigDirRecord for lineage tracking
- [ ] Config dir immediately usable for starting sessions

### US-7: Create Blank Config (No Template)

**As a** user,
**I want to** create a blank config directory for a project,
**so that** I have isolated sessions without any template customization.

**Acceptance Criteria:**
- [ ] "Blank" option in the config picker (top of list, above templates)
- [ ] Creates config dir with standard seeding from `~/.claude/` (existing behavior)
- [ ] No template_id set on the ConfigDirRecord (null)
- [ ] Config dir registered in the project's config_dirs
- [ ] Config dir immediately usable for starting sessions

### US-8: Multi-Config Project UX

**As a** user with multiple configs on a project,
**I want to** see all configs listed under the project and start sessions in any of them,
**so that** I can use different agent configurations for different tasks.

**Acceptance Criteria:**
- [ ] **Model A (configs as sub-sections):** When a project has >1 config dir, each config shown as a sub-section under the project in the sidebar tree
- [ ] Sessions are grouped under their parent config, not mixed at project level
- [ ] Each config sub-section has its own [+] button to start a session in that config
- [ ] Config sub-sections show: config display label, template origin badge (if created from template), session count
- [ ] Config display label: template name if template_id exists, else slug-based name, else "Default" for `~/.claude/`
- [ ] Clicking [+] on a config starts a new session using that config's CLAUDE_CONFIG_DIR
- [ ] "Add Config" button on the project header to add another config (opens template picker)
- [ ] Single-config projects show the existing behavior (direct [+] on project header)
- [ ] **Archive: Option 3 (inline toggle):** Archived sessions shown/hidden within their config sub-section via toggle in project ellipsis menu ("Show archived")
- [ ] Archived sessions rendered inline but visually dimmed (opacity/italic) — they stay in their config, not pooled at project level
- [ ] Unarchiving a session keeps it in the same config sub-section (no structural change)

### US-9: Template Origin on Config Dirs

**As a** user,
**I want to** see which template a config dir was originally created from,
**so that** I have context about what agent configuration it uses.

**Acceptance Criteria:**
- [ ] Config sub-items show a small badge/label with the origin template name
- [ ] If template was deleted, show "Unknown template" or just omit the badge
- [ ] If config was created blank (no template), no badge shown
- [ ] Template origin is informational only -- no actions hang off it
- [ ] `template_id` stored on ConfigDirRecord in projects.json

### US-10: Template Management Panel

**As a** user,
**I want** a dedicated panel/modal to browse and manage all my templates,
**so that** I can CRUD templates outside the context of a specific project.

**Acceptance Criteria:**
- [ ] Accessible from sidebar header menu or command palette ("Manage Templates")
- [ ] Lists all templates: canned (read-only) section at top, custom section below
- [ ] Each template shows: name, description (truncated), canned/custom badge
- [ ] Actions per template: Edit (custom only), Duplicate, Delete (custom only), View Details
- [ ] "New Template" button to create a custom template from scratch
- [ ] Search/filter within the template list (simple substring, same as sidebar search)
- [ ] Panel is modal or slide-out (not a full route -- stays in context of main app)

## Data Model

### Template Record

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `string` | yes | Unique template ID (UUID v4 for custom, deterministic slug for canned). |
| `name` | `string` | yes | Display name (unique among all templates). |
| `description` | `string` | yes | Short description of what this template configures. Empty string if unset. |
| `is_canned` | `boolean` | yes | Whether this is a shipped preset (read-only). |
| `claude_md_content` | `string` | yes | CLAUDE.md content to seed into config dirs. Empty string if unset. |
| `settings_overrides` | `object \| null` | yes | Key-value settings to merge into settings.json. Null = no overrides. |
| `mcp_servers` | `object \| null` | yes | MCP server configuration to seed. Null = no MCP config. |
| `created_at` | `string` | yes | ISO 8601 timestamp. |
| `updated_at` | `string` | yes | ISO 8601 timestamp. |

### Templates File (`~/.claudius/templates.json`)

```json
{
  "version": 1,
  "templates": {
    "<template_id>": { /* TemplateRecord */ }
  }
}
```

### ConfigDirRecord Amendment

Add to existing ConfigDirRecord:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `template_id` | `string \| null` | yes | ID of the template this config was created from. Null = blank/legacy. |

## Canned Template Inventory

### 1. "Security Reviewer"
- **Description:** Focuses on identifying security vulnerabilities, injection risks, auth issues, and supply chain concerns. Reviews code with a paranoid eye.
- **CLAUDE.md content:** System instructions to prioritize security analysis -- OWASP top 10, input validation, auth/authz patterns, dependency vulnerabilities, secret exposure.
- **Settings overrides:** None (uses user's default model).
- **MCP servers:** None.

### 2. "Architect"
- **Description:** Focuses on system design, module boundaries, dependency direction, API contracts, and scalability concerns. Thinks in abstractions and tradeoffs.
- **CLAUDE.md content:** System instructions to analyze architecture -- module coupling, dependency inversion, API surface area, scalability bottlenecks, migration paths.
- **Settings overrides:** None.
- **MCP servers:** None.

### 3. "Code Writer"
- **Description:** Optimized for rapid implementation. Writes clean, tested, production-ready code with minimal ceremony. Follows project conventions.
- **CLAUDE.md content:** System instructions to focus on implementation -- write code first (not plans), follow existing patterns, include tests, minimize boilerplate.
- **Settings overrides:** None.
- **MCP servers:** None.

### 4. "Documentation Writer"
- **Description:** Specializes in writing clear, structured documentation. READMEs, API docs, architecture docs, user guides, and inline code comments.
- **CLAUDE.md content:** System instructions to focus on documentation -- audience-appropriate language, structured with headings, examples included, cross-references maintained.
- **Settings overrides:** None.
- **MCP servers:** None.

### 5. "Test Engineer"
- **Description:** Specializes in writing comprehensive test suites. Unit tests, integration tests, edge cases, error paths, and test infrastructure.
- **CLAUDE.md content:** System instructions to focus on testing -- coverage of happy paths and error paths, edge cases, test isolation, meaningful assertions, no mocking frameworks (hand-written doubles).
- **Settings overrides:** None.
- **MCP servers:** None.

## Open Questions

None -- all design decisions have been pre-resolved.
