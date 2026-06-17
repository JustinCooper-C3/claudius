# Claudius Data Schemas (`~/.claudius/`)

> Contract document for Claudius persistence layer. Defines the exact JSON schemas for all files in `~/.claudius/`. All types cross the IPC boundary and are serialized to the frontend via specta.

**See also:** [`docs/adr/011-claudius-user-data-directory.md`](../adr/011-claudius-user-data-directory.md) for architectural decisions. [`docs/reference/claude-data-schema.md`](claude-data-schema.md) for Claude Code's on-disk format (read-only source data).

---

## 1. Directory Layout

```
~/.claudius/
  config.toml              # Claudius app configuration (future)
  projects.json            # Project registry, config dir mappings, grouping/ordering
  accounts.json            # Account registry (UUID, display info, freshest token per account)
  preferences.json         # UI state, sidebar, last active project/session
  archived_sessions.json   # Session archive metadata (UUID -> archived state)
  templates.json           # Template registry (canned + custom config templates)
```

**Conventions:**
- All files are versioned with a top-level `"version"` field for future migration
- All files use atomic write: serialize to `<file>.tmp`, rename to `<file>`
- Missing files = empty defaults (never crash on missing data)
- Unknown fields preserved on read/write (forward compatibility via `#[serde(flatten)]`)
- All timestamps are ISO 8601 strings unless noted otherwise
- All IDs are strings (slugs or UUIDs depending on context)

---

## 2. `projects.json` -- Project Registry

Stores project metadata that Claudius owns: display names, group assignments, sort ordering, tracked/hidden state, and config dir associations. Does NOT store session data (that belongs to Claude Code per ADR-010).

### Schema

```json
{
  "version": 1,
  "projects": {
    "<project_id>": { /* Project */ },
    "C--Development-claudius": { /* ... */ }
  },
  "groups": {
    "<group_id>": { /* Group */ },
    "example-app": { /* ... */ }
  }
}
```

### Project Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `string` | yes | Slug-based project ID (e.g., `"C--Development-claudius"`). Same slug convention as Claude Code's `projects/` directory. |
| `path` | `string` | yes | Filesystem path (e.g., `"C:\\Development\\claudius"`). |
| `display_name` | `string` | yes | User-editable display name. Default: last path segment. |
| `group_id` | `string \| null` | yes | Reference to a group in the `groups` map. `null` = ungrouped ("Other"). |
| `sort_order` | `number` | yes | Manual ordering within the group. Lower = higher in list. |
| `tracked` | `boolean` | yes | Opt-in flag. Only tracked projects show in the sidebar. Untracked projects are hidden unless "Show hidden" is active. |
| `config_dirs` | `ConfigDir[]` | yes | Associated Claude Code configuration directories. |
| `created_at` | `string` | yes | ISO 8601 timestamp of first discovery. |
| `updated_at` | `string` | yes | ISO 8601 timestamp of last modification. |

### ConfigDir Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `path` | `string` | yes | Full path to the config directory (e.g., `"C:\\Users\\example\\.claude"`). |
| `project_slug` | `string` | yes | The project slug within this config dir's `projects/` subdirectory. |
| `is_default` | `boolean` | yes | Whether this is the default config dir (`~/.claude/`). |
| `account_uuid` | `string \| null` | yes | UUID of the account associated with this config dir (from `.claude.json`). `null` if not yet scanned. |

### Group Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `string` | yes | Unique group ID (slug or UUID, e.g., `"example-app"`, `"work"`). |
| `name` | `string` | yes | User-editable display name (e.g., `"example-app"`, `"Work"`). |
| `sort_order` | `number` | yes | Ordering among groups. Lower = higher in list. |
| `collapsed` | `boolean` | yes | Whether this group is collapsed in the sidebar UI. |

### TypeScript Interface

```typescript
interface ProjectsFile {
  version: 1;
  projects: Record<string, Project>;
  groups: Record<string, Group>;
}

interface Project {
  id: string;
  path: string;
  display_name: string;
  group_id: string | null;
  sort_order: number;
  tracked: boolean;
  config_dirs: ConfigDir[];
  created_at: string;  // ISO 8601
  updated_at: string;  // ISO 8601
}

interface ConfigDir {
  path: string;
  project_slug: string;
  is_default: boolean;
  account_uuid: string | null;
}

interface Group {
  id: string;
  name: string;
  sort_order: number;
  collapsed: boolean;
}
```

### Rust Structs

```rust
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ProjectsFile {
    pub version: u32,
    pub projects: HashMap<String, ProjectRecord>,
    pub groups: HashMap<String, GroupRecord>,
    #[serde(flatten)]
    pub extra: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ProjectRecord {
    pub id: String,
    pub path: String,
    pub display_name: String,
    pub group_id: Option<String>,
    pub sort_order: i32,
    pub tracked: bool,
    pub config_dirs: Vec<ConfigDirRecord>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(flatten)]
    pub extra: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ConfigDirRecord {
    pub path: String,
    pub project_slug: String,
    pub is_default: bool,
    pub account_uuid: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct GroupRecord {
    pub id: String,
    pub name: String,
    pub sort_order: i32,
    pub collapsed: bool,
    #[serde(flatten)]
    pub extra: HashMap<String, serde_json::Value>,
}
```

### Empty Default

```json
{
  "version": 1,
  "projects": {},
  "groups": {}
}
```

---

## 3. `accounts.json` -- Account Registry

Deduplicated accounts discovered from Claude Code config dirs. Each account is identified by `oauthAccount.accountUuid` from `.claude.json`, with display metadata and the freshest non-expired token harvested from `.credentials.json` across all config dirs for that account.

### Schema

```json
{
  "version": 1,
  "accounts": {
    "<account_uuid>": { /* Account */ }
  }
}
```

### Account Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `uuid` | `string` | yes | Account UUID from `oauthAccount.accountUuid` in `.claude.json`. |
| `email` | `string \| null` | yes | Email address from `oauthAccount.emailAddress`. `null` if not available. |
| `display_name` | `string \| null` | yes | Display name from `oauthAccount.displayName`. `null` if not available. |
| `subscription_type` | `string \| null` | yes | Subscription tier (e.g., `"pro"`, `"max"`). From `.credentials.json` `subscriptionType`. |
| `freshest_token` | `TokenInfo \| null` | yes | The best non-expired token across all config dirs. `null` if all tokens expired. |
| `discovered_at` | `string` | yes | ISO 8601 timestamp of first discovery. |
| `last_seen_at` | `string` | yes | ISO 8601 timestamp of last background migration that found this account. |

### TokenInfo Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `access_token` | `string` | yes | JWT bearer token from `claudeAiOauth.accessToken`. **SENSITIVE.** |
| `refresh_token` | `string \| null` | yes | OAuth refresh token. `null` if not available. **SENSITIVE.** |
| `expires_at` | `number` | yes | Token expiry as epoch milliseconds. |
| `scopes` | `string[] \| null` | yes | OAuth scopes granted. `null` if not available. |
| `source_config_dir` | `string` | yes | Filesystem path of the config dir this token was harvested from. |

> **SENSITIVE:** Token fields contain authentication credentials. Never log token values, never display them in UI, never include in error messages. The file should be readable only by the current user (`chmod 600` on Unix, ACL-restricted on Windows).

### TypeScript Interface

```typescript
interface AccountsFile {
  version: 1;
  accounts: Record<string, Account>;
}

interface Account {
  uuid: string;
  email: string | null;
  display_name: string | null;
  subscription_type: string | null;
  freshest_token: TokenInfo | null;
  discovered_at: string;  // ISO 8601
  last_seen_at: string;   // ISO 8601
}

interface TokenInfo {
  access_token: string;      // SENSITIVE
  refresh_token: string | null;  // SENSITIVE
  expires_at: number;        // epoch ms
  scopes: string[] | null;
  source_config_dir: string;
}
```

### Rust Structs

```rust
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct AccountsFile {
    pub version: u32,
    pub accounts: HashMap<String, AccountRecord>,
    #[serde(flatten)]
    pub extra: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct AccountRecord {
    pub uuid: String,
    pub email: Option<String>,
    pub display_name: Option<String>,
    pub subscription_type: Option<String>,
    pub freshest_token: Option<TokenInfo>,
    pub discovered_at: String,
    pub last_seen_at: String,
    #[serde(flatten)]
    pub extra: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TokenInfo {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_at: u64,
    pub scopes: Option<Vec<String>>,
    pub source_config_dir: String,
}
```

### Empty Default

```json
{
  "version": 1,
  "accounts": {}
}
```

---

## 4. `preferences.json` -- UI State

Stores user preferences and ephemeral UI state that should persist across app restarts. This is the "remember where I was" file.

### Schema

```json
{
  "version": 1,
  "sidebar": { /* SidebarPrefs */ },
  "last_active": { /* LastActive */ }
}
```

### SidebarPrefs Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `width` | `number` | yes | Sidebar width in pixels. Default: `280`. Min: `200`, Max: `500`. |
| `visible` | `boolean` | yes | Whether the sidebar is shown. Default: `true`. |
| `collapsed_groups` | `string[]` | yes | Group IDs that are collapsed in the sidebar. |
| `collapsed_projects` | `string[]` | yes | Project IDs that are collapsed in the sidebar. |

### LastActive Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `project_id` | `string \| null` | yes | Last active project slug. Used to restore context on launch. |
| `session_id` | `string \| null` | yes | Last active session UUID. Used with `project_id` to restore the session preview. |
| `config_dir` | `string \| null` | yes | Last used config dir path. Pre-selects the config picker for new sessions. |

### TypeScript Interface

```typescript
interface PreferencesFile {
  version: 1;
  sidebar: SidebarPrefs;
  last_active: LastActive;
}

interface SidebarPrefs {
  width: number;
  visible: boolean;
  collapsed_groups: string[];
  collapsed_projects: string[];
}

interface LastActive {
  project_id: string | null;
  session_id: string | null;
  config_dir: string | null;
}
```

### Rust Structs

```rust
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct PreferencesFile {
    pub version: u32,
    pub sidebar: SidebarPrefs,
    pub last_active: LastActive,
    #[serde(flatten)]
    pub extra: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct SidebarPrefs {
    #[serde(default = "default_sidebar_width")]
    pub width: u32,
    #[serde(default = "default_true")]
    pub visible: bool,
    #[serde(default)]
    pub collapsed_groups: Vec<String>,
    #[serde(default)]
    pub collapsed_projects: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct LastActive {
    pub project_id: Option<String>,
    pub session_id: Option<String>,
    pub config_dir: Option<String>,
}

fn default_sidebar_width() -> u32 { 280 }
fn default_true() -> bool { true }
```

### Empty Default

```json
{
  "version": 1,
  "sidebar": {
    "width": 280,
    "visible": true,
    "collapsed_groups": [],
    "collapsed_projects": []
  },
  "last_active": {
    "project_id": null,
    "session_id": null,
    "config_dir": null
  }
}
```

---

## 5. `archived_sessions.json` -- Session Archive

Stores archive metadata for sessions. Claudius cannot modify Claude Code's JSONL files (ADR-010 read-only contract), so archiving is a metadata overlay: the JSONL file stays in place, and Claudius tracks which sessions the user has archived.

### Schema

```json
{
  "version": 1,
  "archived": {
    "<session_uuid>": { /* ArchiveEntry */ }
  }
}
```

### ArchiveEntry Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `session_id` | `string` | yes | Session UUID (matches the JSONL filename without extension). |
| `project_id` | `string` | yes | Project slug the session belongs to. Used for per-project archive sections. |
| `archived_at` | `string` | yes | ISO 8601 timestamp of when the user archived this session. |
| `reason` | `string \| null` | yes | Optional user note explaining why this was archived. |

### TypeScript Interface

```typescript
interface ArchivedSessionsFile {
  version: 1;
  archived: Record<string, ArchiveEntry>;
}

interface ArchiveEntry {
  session_id: string;
  project_id: string;
  archived_at: string;  // ISO 8601
  reason: string | null;
}
```

### Rust Structs

```rust
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ArchivedSessionsFile {
    pub version: u32,
    pub archived: HashMap<String, ArchiveEntry>,
    #[serde(flatten)]
    pub extra: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ArchiveEntry {
    pub session_id: String,
    pub project_id: String,
    pub archived_at: String,
    pub reason: Option<String>,
}
```

### Empty Default

```json
{
  "version": 1,
  "archived": {}
}
```

---

## 6. `templates.json` -- Template Registry

Stores canned (built-in) and custom config templates. Canned templates are merged at load time and cannot be modified by the user. Custom templates support full CRUD.

### Schema

```json
{
  "version": 1,
  "templates": {
    "<template_id>": { /* TemplateRecord */ }
  }
}
```

### TemplateRecord Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `string` | yes | Template ID. Canned templates use `canned-<name>` format; custom use UUIDs. |
| `name` | `string` | yes | Display name (unique across all templates). |
| `description` | `string` | yes | Short description of what the template provides. |
| `claude_md_content` | `string` | yes | CLAUDE.md content written to new config dirs. |
| `settings_overrides` | `object \| null` | yes | JSON settings to deep-merge into settings.json. `null` = no overrides. |
| `mcp_servers` | `object \| null` | yes | MCP server config written to `.mcp.json`. `null` = no MCP config. |
| `is_canned` | `boolean` | yes | Whether this is a built-in template. Canned templates cannot be modified or deleted. |
| `created_at` | `string` | yes | ISO 8601 timestamp of creation. |
| `updated_at` | `string` | yes | ISO 8601 timestamp of last modification. |

### TypeScript Interface

```typescript
interface TemplatesFile {
  version: number;
  templates: Record<string, TemplateRecord>;
}

interface TemplateRecord {
  id: string;
  name: string;
  description: string;
  claude_md_content: string;
  settings_overrides: unknown | null;
  mcp_servers: unknown | null;
  is_canned: boolean;
  created_at: string;
  updated_at: string;
}
```

### Rust Structs

```rust
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TemplatesFile {
    pub version: u32,
    pub templates: HashMap<String, TemplateRecord>,
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TemplateRecord {
    pub id: String,
    pub name: String,
    pub description: String,
    pub claude_md_content: String,
    pub settings_overrides: Option<serde_json::Value>,
    pub mcp_servers: Option<serde_json::Value>,
    pub is_canned: bool,
    pub created_at: String,
    pub updated_at: String,
    #[serde(flatten)]
    #[specta(skip)]
    pub extra: HashMap<String, serde_json::Value>,
}
```

### Empty Default

```json
{
  "version": 1,
  "templates": {}
}
```

### Canned Templates

Five built-in templates are merged at load time:

| ID | Name | Purpose |
|----|------|---------|
| `canned-security-reviewer` | Security Reviewer | Security-focused code review |
| `canned-architect` | Architect | Architecture analysis and system design |
| `canned-code-writer` | Code Writer | Implementation-focused coding |
| `canned-documentation-writer` | Documentation Writer | Documentation generation |
| `canned-test-engineer` | Test Engineer | Test writing and coverage |

---

## 7. Migration & Compatibility

### File Versioning

Every file has a `version` field at the root. Current version for all files: `1`.

When the schema changes:
1. Bump `version` in the new schema
2. Add a migration function: `migrate_v1_to_v2(old: V1) -> V2`
3. On load, check `version` and run migrations sequentially
4. On save, always write the latest version

### Forward Compatibility

All Rust structs use `#[serde(flatten)] pub extra: HashMap<String, serde_json::Value>` to preserve unknown fields. This ensures:
- Newer Claudius versions can add fields without breaking older versions
- Older versions that read a newer file won't discard unknown fields on re-save

### Corrupt File Recovery

1. Attempt parse with `serde_json::from_str`
2. If parse fails: log a `warn!` with the file path and error
3. Copy corrupt file to `<file>.corrupt.<timestamp>` as backup
4. Return the empty default for that file type
5. Next save overwrites the corrupt file with valid JSON

### Atomic Write Protocol

All file saves follow this sequence:
1. Serialize to JSON string (`serde_json::to_string_pretty`)
2. Write to `<file>.tmp` (same directory, ensures same filesystem)
3. Rename `<file>.tmp` to `<file>` (atomic on all platforms for same-dir rename)
4. On failure: leave `.tmp` file for manual recovery, return error

---

## 8. Relationship to Existing Types

The current Rust types in `core/browser/types.rs` (`ProjectRegistryState`, `ProjectEntry`, `GroupEntry`) are the v0 in-memory representations used before this schema was formalized. The migration path:

| Current Type | New Schema Type | Notes |
|---|---|---|
| `ProjectRegistryState` | `ProjectsFile` | Adds `version`, map-based instead of vec-based, adds `tracked`, timestamps |
| `ProjectEntry` | `ProjectRecord` | Adds `tracked`, `created_at`, `updated_at`, `account_uuid` on config dirs |
| `GroupEntry` | `GroupRecord` | Adds `id` field, `#[serde(flatten)]` for forward compat |
| *(new)* | `AccountsFile` / `AccountRecord` | Account registry, new file |
| *(new)* | `PreferencesFile` / `SidebarPrefs` / `LastActive` | UI preferences, new file |
| *(new)* | `ArchivedSessionsFile` / `ArchiveEntry` | Session archive metadata, new file |

The existing `Project`, `ConfigDir`, `SessionMeta`, and `SessionMessage` types remain unchanged -- they are runtime/IPC types, not persistence types. The persistence types map to/from these at the store boundary.
