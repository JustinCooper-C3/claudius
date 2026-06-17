# Persistence Layer Architecture

> Defines the trait hierarchy, implementation patterns, concurrency model, and error handling for Claudius's JSON file-backed persistence in `~/.claudius/`.

**See also:** [`docs/reference/claudius-data-schemas.md`](../reference/claudius-data-schemas.md) for exact file schemas. [`docs/adr/011-claudius-user-data-directory.md`](../adr/011-claudius-user-data-directory.md) for the directory decision.

---

## 1. Trait Hierarchy (in `core/`)

All persistence traits live in `core/` per the module boundary rule. They are `#[async_trait]` because they are dyn-dispatched via `Arc<dyn Trait>` and involve filesystem I/O.

### `RegistryStore<T>` -- Generic JSON File Store

```rust
/// Generic CRUD for a single versioned JSON file in `~/.claudius/`.
///
/// Each file type `T` must be `Serialize + DeserializeOwned + Default`.
/// The store handles atomic writes, corrupt file recovery, and
/// empty-default semantics for missing files.
#[async_trait]
pub trait RegistryStore<T>: Send + Sync
where
    T: Serialize + DeserializeOwned + Default + Send + Sync,
{
    /// Load data from the backing file.
    ///
    /// Returns `T::default()` if the file does not exist.
    /// Returns `T::default()` and logs a warning if the file is corrupt.
    async fn load(&self) -> Result<T>;

    /// Save data to the backing file using atomic write.
    ///
    /// Serializes to `<file>.tmp`, then renames to `<file>`.
    async fn save(&self, data: &T) -> Result<()>;

    /// Create the `~/.claudius/` directory and initialize the file
    /// with `T::default()` if it does not exist.
    ///
    /// Idempotent: safe to call multiple times.
    async fn bootstrap(&self) -> Result<()>;
}
```

### `ProjectRegistry` -- Project-Specific Operations

The existing `ProjectRegistry` trait remains as the domain-specific interface. It delegates to `RegistryStore<ProjectsFile>` internally but exposes project-oriented methods.

```rust
/// Manages Claudius's project registry in `~/.claudius/projects.json`.
///
/// Delegates file I/O to `RegistryStore<ProjectsFile>` but provides
/// domain-specific operations: merge discovered projects, update groups,
/// reorder projects, and toggle tracked state.
#[async_trait]
pub trait ProjectRegistry: Send + Sync {
    /// Load the project registry.
    async fn load(&self) -> Result<ProjectsFile>;

    /// Save the project registry (atomic write).
    async fn save(&self, state: &ProjectsFile) -> Result<()>;

    /// Bootstrap `~/.claudius/` directory and empty `projects.json`.
    async fn bootstrap(&self) -> Result<()>;

    /// Merge newly discovered projects with the existing registry.
    ///
    /// - New projects get default group/order, `tracked: false`.
    /// - Existing projects keep user-assigned metadata.
    /// - Existing projects get their `config_dirs` updated from discovery.
    /// - Projects in registry but not discovered are preserved (disconnected drives).
    /// - Groups are never modified by merge.
    async fn merge_discoveries(&self, discovered: &[Project]) -> Result<ProjectsFile>;
}
```

**Delegation pattern:** `JsonProjectRegistry` owns a `JsonFileStore<ProjectsFile>` and delegates `load`/`save`/`bootstrap` to it. The `merge_discoveries` method calls `load`, applies merge logic, calls `save`, and returns the merged state.

### `ArchiveStore` -- Session Archive Operations

```rust
/// Manages session archive metadata in `~/.claudius/archived_sessions.json`.
///
/// Archive is a metadata overlay -- the JSONL file stays in place (ADR-010
/// read-only contract). This trait tracks which sessions the user has archived.
#[async_trait]
pub trait ArchiveStore: Send + Sync {
    /// Archive a single session.
    async fn archive_session(
        &self,
        session_id: &str,
        project_id: &str,
    ) -> Result<()>;

    /// Remove a session from the archive (unarchive).
    async fn unarchive_session(&self, session_id: &str) -> Result<()>;

    /// Check whether a session is archived.
    async fn is_archived(&self, session_id: &str) -> Result<bool>;

    /// List all archived sessions for a given project.
    async fn list_archived(&self, project_id: &str) -> Result<Vec<ArchiveEntry>>;

    /// Archive multiple sessions in a single write.
    ///
    /// Used by multi-select bulk archive in the UI.
    async fn archive_batch(
        &self,
        entries: &[(String, String)],  // (session_id, project_id)
    ) -> Result<()>;
}
```

### `PreferencesStore` -- UI State Persistence

```rust
/// Manages UI preferences in `~/.claudius/preferences.json`.
///
/// Stores sidebar state, last active project/session, and other UI
/// settings that should persist across app restarts.
#[async_trait]
pub trait PreferencesStore: Send + Sync {
    /// Load preferences. Returns defaults if file is missing.
    async fn load_preferences(&self) -> Result<PreferencesFile>;

    /// Save preferences (atomic write).
    async fn save_preferences(&self, prefs: &PreferencesFile) -> Result<()>;

    /// Read-modify-write convenience method.
    ///
    /// Loads current preferences, applies `f`, saves the result.
    /// Uses advisory lock to prevent concurrent modification.
    async fn update_preferences<F>(&self, f: F) -> Result<()>
    where
        F: FnOnce(&mut PreferencesFile) + Send;
}
```

---

## 2. Implementation (in `features/`)

### `JsonFileStore<T>` -- Generic JSON File Backend

All persistence implementations share the same file I/O logic via a generic store.

```rust
/// JSON file-backed store for any versioned data type.
///
/// Handles atomic writes, corrupt file recovery, advisory locking,
/// and forward-compatible deserialization via serde(flatten).
pub struct JsonFileStore<T> {
    /// Path to the JSON file (e.g., `~/.claudius/projects.json`).
    file_path: PathBuf,
    /// Path to the parent directory (e.g., `~/.claudius/`).
    dir_path: PathBuf,
    /// Phantom for the type parameter.
    _phantom: PhantomData<T>,
}
```

**Key behaviors:**

| Operation | Behavior |
|-----------|----------|
| `load()` | If file missing: return `T::default()`. If corrupt: log warning, backup to `<file>.corrupt.<timestamp>`, return `T::default()`. |
| `save()` | Serialize with `serde_json::to_string_pretty`. Write to `<file>.tmp`. Rename to `<file>`. On rename failure: leave `.tmp` for recovery. |
| `bootstrap()` | `create_dir_all` on `dir_path`. If file missing: write `T::default()`. |

**Atomic write sequence:**

```
1. Acquire advisory lock  (~/.claudius/<file>.lock)
2. Serialize T -> JSON string
3. Write JSON to <file>.tmp
4. fsync <file>.tmp
5. Rename <file>.tmp -> <file>
6. Release advisory lock
```

### `JsonProjectRegistry`

Extends the existing `JsonProjectRegistry` to use `JsonFileStore<ProjectsFile>` internally.

```
JsonProjectRegistry
  ├── store: JsonFileStore<ProjectsFile>
  ├── load()          -> store.load()
  ├── save()          -> store.save()
  ├── bootstrap()     -> store.bootstrap()
  └── merge_discoveries()
        1. store.load()
        2. apply merge logic (existing fn, extended for new fields)
        3. store.save()
        4. return merged state
```

The existing `merge_discoveries` free function becomes a method, extended to handle:
- `tracked` field (new projects default to `tracked: false`)
- `created_at` / `updated_at` timestamps
- `account_uuid` on config dirs (from background migration scan)
- Map-based project storage (keyed by project ID instead of Vec)

### `JsonArchiveStore`

```
JsonArchiveStore
  ├── store: JsonFileStore<ArchivedSessionsFile>
  ├── archive_session()    -> load, insert entry, save
  ├── unarchive_session()  -> load, remove entry, save
  ├── is_archived()        -> load, check map
  ├── list_archived()      -> load, filter by project_id
  └── archive_batch()      -> load, insert all entries, save (single write)
```

### `JsonPreferencesStore`

```
JsonPreferencesStore
  ├── store: JsonFileStore<PreferencesFile>
  ├── load_preferences()    -> store.load()
  ├── save_preferences()    -> store.save()
  └── update_preferences()  -> load, apply f, save (under lock)
```

---

## 3. Concurrency Model

### Problem

Background migration (startup scan) and UI-driven writes can race. A user might reorder projects in the sidebar while the background migration is updating config dir associations. Both operations touch `projects.json`.

### Strategy: Last-Writer-Wins with Semantic Merge

| Writer | Behavior | Rationale |
|--------|----------|-----------|
| Background migration | Only ADDS new projects, new config dirs, and new accounts. Never removes. Never modifies user-assigned metadata (group, display name, sort order, tracked). | Migration discovers reality; it shouldn't override user intent. |
| UI writes | Authoritative for grouping, ordering, display names, tracked state, sidebar preferences, archive state. | The user's explicit actions take precedence. |
| Merge function | `merge_discoveries()` loads current state, adds new discoveries, preserves all user customizations, saves. | Single point of reconciliation. |

### Advisory File Locking

```
~/.claudius/projects.json.lock
~/.claudius/accounts.json.lock
~/.claudius/preferences.json.lock
~/.claudius/archived_sessions.json.lock
```

- Lock acquired before write, released after rename
- Lock is a file created with `O_CREAT | O_EXCL` (atomic create-or-fail)
- Stale lock detection: if lock file is older than 30 seconds, assume stale and remove
- Lock failure: retry up to 3 times with 100ms backoff, then return `PersistenceError::LockError`
- Lock is advisory -- it prevents corruption from concurrent Claudius instances, not from external editors

### Thread Safety

All store traits require `Send + Sync`. Implementations are stateless (no in-memory cache) -- every operation reads from disk. This is intentionally simple:

- No in-memory cache means no cache invalidation bugs
- Disk reads are fast for small JSON files (< 100KB typical)
- Advisory lock prevents write-write conflicts
- `Arc<dyn Trait>` enables sharing across Tauri command handlers and background tasks

If performance becomes an issue (unlikely for files this small), a future optimization would be an in-memory cache with file-watcher invalidation. But premature caching is the root of all evil here.

---

## 4. Error Handling

### `PersistenceError` Enum

```rust
#[derive(Debug, Error)]
pub enum PersistenceError {
    /// Failed to read a file from disk.
    #[error("failed to read {path}: {source}")]
    IoRead {
        path: String,
        #[source]
        source: std::io::Error,
    },

    /// Failed to write a file to disk.
    #[error("failed to write {path}: {source}")]
    IoWrite {
        path: String,
        #[source]
        source: std::io::Error,
    },

    /// JSON serialization failed.
    #[error("failed to serialize data for {path}")]
    SerializeError { path: String },

    /// JSON deserialization failed (corrupt file).
    /// The file has been backed up and defaults will be used.
    #[error("corrupt file {path}, backed up to {backup_path}")]
    CorruptFile {
        path: String,
        backup_path: String,
    },

    /// Advisory lock could not be acquired after retries.
    #[error("failed to acquire lock for {path} after {retries} retries")]
    LockError {
        path: String,
        retries: u32,
    },

    /// Failed to create the ~/.claudius/ directory.
    #[error("failed to create directory {path}: {source}")]
    DirectoryCreate {
        path: String,
        #[source]
        source: std::io::Error,
    },

    /// Permission denied accessing a file or directory.
    #[error("permission denied: {path}")]
    PermissionDenied { path: String },
}

pub type Result<T> = std::result::Result<T, PersistenceError>;
```

### Error Recovery Matrix

| Error | Recovery | User Impact |
|-------|----------|-------------|
| `IoRead` (file missing) | Return `T::default()` | None -- first launch behavior |
| `IoRead` (permission denied) | Surface `PermissionDenied` via Tauri event | Toast notification: "Cannot read preferences" |
| `CorruptFile` | Backup corrupt file, return defaults, log warning | Data loss (user customizations reset). Logged for diagnosis. |
| `IoWrite` | Leave `.tmp` file, return error | Toast notification: "Failed to save". Next save will retry. |
| `SerializeError` | Return error (should never happen with valid types) | Bug report -- indicates a serde configuration issue |
| `LockError` | Return error after retries | Toast notification: "File locked by another process" |
| `DirectoryCreate` | Return error, app continues without persistence | Toast notification: "Cannot create ~/.claudius/" |

### Relationship to `BrowserError`

`PersistenceError` is separate from `BrowserError`. The browser domain (project/session discovery) uses `BrowserError` for read-only operations against Claude Code's data. The persistence layer uses `PersistenceError` for read-write operations against Claudius's own data.

At the command boundary, both convert to `CommandError`:

```
BrowserError     ──┐
                    ├──> CommandError (serialized to frontend)
PersistenceError ──┘
```

---

## 5. Bootstrap Sequence

On app startup, the persistence layer initializes in this order:

```
1. Resolve ~/.claudius/ path from home directory
2. bootstrap() on each store:
   a. Create ~/.claudius/ directory if missing
   b. Create empty default file if missing
   c. Log creation events via tracing
3. Load all stores (projects, accounts, preferences, archive)
4. Start background migration (non-blocking):
   a. Scan ~/.claude/ and ~/.claude-*/ for projects
   b. Read .claude.json for account data
   c. Read .credentials.json for token data
   d. merge_discoveries() on project registry
   e. Update account registry with fresh tokens
5. Emit claudius:migration:complete event to frontend
```

Steps 1-3 are blocking (required for app to function). Step 4 is non-blocking (runs on a background tokio task). The frontend shows a loading spinner during step 4 and updates the sidebar when the migration event arrives.

---

## 6. File Placement

Per project conventions (`docs/standards.md`):

| Item | Location |
|------|----------|
| `RegistryStore<T>` trait | `crates/claudius-core/src/core/persistence/traits.rs` |
| `ArchiveStore` trait | `crates/claudius-core/src/core/persistence/traits.rs` |
| `PreferencesStore` trait | `crates/claudius-core/src/core/persistence/traits.rs` |
| `PersistenceError` enum | `crates/claudius-core/src/core/persistence/error.rs` |
| Persistence types | `crates/claudius-core/src/core/persistence/types.rs` |
| `core/persistence/mod.rs` barrel | Re-exports traits, types, error |
| `JsonFileStore<T>` impl | `crates/claudius-core/src/features/persistence/json_store.rs` |
| `JsonProjectRegistry` impl | `crates/claudius-core/src/features/persistence/project_registry.rs` |
| `JsonArchiveStore` impl | `crates/claudius-core/src/features/persistence/archive_store.rs` |
| `JsonPreferencesStore` impl | `crates/claudius-core/src/features/persistence/preferences_store.rs` |
| `features/persistence/mod.rs` barrel | Re-exports all implementations |
| Tauri commands | `src-tauri/src/commands/persistence.rs` |
| IPC wrappers | `src/ipc/persistence.ts` |
| Pinia store | `src/stores/persistence.ts` |

The existing `core/browser/traits.rs` `ProjectRegistry` trait migrates to `core/persistence/traits.rs`. The existing `features/browser/registry.rs` `JsonProjectRegistry` migrates to `features/persistence/project_registry.rs`. The browser module retains `ProjectSource` (read-only Claude Code data) as its sole trait.

---

## References

| Document | Location | Relevance |
|----------|----------|-----------|
| Data schemas | `docs/reference/claudius-data-schemas.md` | Exact JSON schemas for all files |
| ADR-011 | `docs/adr/011-claudius-user-data-directory.md` | Directory structure decision |
| ADR-010 | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for Claude Code data |
| ADR-009 | `docs/adr/009-web-portability.md` | Traits in core, no Tauri dependency in claudius-core |
| Coding standards | `docs/standards.md` | File placement rules, error naming, barrel exports |
| UX requirements | `docs/ux/project-session-ux.md` | UI features that drive persistence requirements |
| UX roadmap | `docs/roadmaps/project-session-ux/roadmap.md` | Implementation phasing |
