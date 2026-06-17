# Session Management — Design

> Technical design for Phase 1.3b: session archive, multi-select, sort, drag-to-archive, floating action bar.

**Date:** 2026-03-08
**Status:** Draft
**Depends on:** Requirements approved

---

## Architecture References

Same as requirements.md (see that file).

---

## 1. Data Model Changes

### 1a. New File: `~/.claudius/archived_sessions.json`

Schema defined in `docs/reference/claudius-data-schemas.md` Section 5. Key structures:

```rust
// In core/browser/types.rs (extend existing file)
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct ArchivedSessionsFile {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub archived: HashMap<String, ArchiveEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ArchiveEntry {
    pub session_id: String,
    pub project_id: String,
    pub archived_at: String,
    pub reason: Option<String>,
}

fn default_version() -> u32 { 1 }
```

### 1b. Extend `ProjectEntry` with `sort_preference`

```rust
// In core/browser/types.rs — add to existing ProjectEntry
pub struct ProjectEntry {
    // ... existing fields ...
    #[serde(default = "default_sort_preference")]
    pub sort_preference: String,  // "recent", "oldest", "messages", "branch"
}

fn default_sort_preference() -> String { "recent".to_string() }
```

---

## 2. Backend Design

### 2a. Archive Trait (in core/browser/traits.rs)

Adding archive operations to the existing browser domain rather than creating a new persistence module. This keeps the blast radius small — the formal `ArchiveStore` trait from the persistence layer doc can be extracted later during a dedicated persistence refactor.

```rust
/// Manages session archive metadata in ~/.claudius/archived_sessions.json.
#[async_trait]
pub trait ArchiveStore: Send + Sync {
    async fn archive_session(&self, session_id: &str, project_id: &str) -> Result<()>;
    async fn unarchive_session(&self, session_id: &str) -> Result<()>;
    async fn is_archived(&self, session_id: &str) -> Result<bool>;
    async fn list_archived(&self, project_id: &str) -> Result<Vec<ArchiveEntry>>;
    async fn archive_batch(&self, entries: &[(String, String)]) -> Result<()>;
    async fn load_all(&self) -> Result<ArchivedSessionsFile>;
}
```

### 2b. Archive Implementation (in features/browser/archive.rs)

```
JsonArchiveStore
  ├── claudius_dir: PathBuf
  ├── archive_file() -> PathBuf  // ~/.claudius/archived_sessions.json
  ├── load_all() -> ArchivedSessionsFile
  ├── save_all(file: &ArchivedSessionsFile) -> Result<()>  // atomic write
  ├── archive_session()    -> load, insert, save
  ├── unarchive_session()  -> load, remove, save
  ├── is_archived()        -> load, check
  ├── list_archived()      -> load, filter by project_id
  └── archive_batch()      -> load, insert all, save (single write)
```

### 2c. New Tauri Commands (in src-tauri/src/commands/browser.rs)

Extend the existing browser commands file:

| Command | Parameters | Returns |
|---------|-----------|---------|
| `archive_sessions` | `session_ids: Vec<String>, project_id: String` | `()` |
| `unarchive_sessions` | `session_ids: Vec<String>` | `()` |
| `get_archived_sessions` | `project_id: String` | `Vec<ArchiveEntry>` |
| `update_sort_preference` | `project_id: String, sort_preference: String` | `()` |

### 2d. Sort Preference

Sort preference is stored in `ProjectEntry.sort_preference` (added to existing struct). The `update_sort_preference` command loads the registry, updates the field, and saves. Actual sorting happens client-side.

---

## 3. Frontend Design

### 3a. New Composable: `useMultiSelect`

File: `src/composables/useMultiSelect.ts`

Following the pattern from `docs/patterns/vue-multi-select.ts` exactly. Generic over items with `{ id: string }`.

```
useMultiSelect<T extends { id: string }>()
  ├── selected: Ref<Set<string>>
  ├── lastSelected: Ref<string | null>
  ├── selectedCount: ComputedRef<number>
  ├── hasSelection: ComputedRef<boolean>
  ├── isSelected(id): boolean
  ├── toggle(id): void
  ├── rangeSelect(id, items): void
  ├── selectSingle(id): void
  ├── clear(): void
  └── selectAll(items): void
```

### 3b. New IPC Wrappers (in src/ipc/browser.ts)

Extend existing file:

```typescript
export async function invokeArchiveSessions(sessionIds: string[], projectId: string): Promise<void>
export async function invokeUnarchiveSessions(sessionIds: string[]): Promise<void>
export async function invokeGetArchivedSessions(projectId: string): Promise<ArchiveEntry[]>
export async function invokeUpdateSortPreference(projectId: string, sortPreference: string): Promise<void>
```

### 3c. Store Extensions (in src/stores/useBrowserStore.ts)

Extend the existing store with:

**State:**
- `archivedSessions: Map<string, ArchiveEntry[]>` — cached per project
- `sortPreferences: Map<string, string>` — sort preference per project (also synced from ProjectEntry)

**Actions:**
- `archiveSessions(sessionIds, projectId)` — call IPC, update local state
- `unarchiveSessions(sessionIds, projectId)` — call IPC, update local state
- `loadArchivedSessions(projectId)` — fetch from backend
- `updateSortPreference(projectId, preference)` — call IPC, update local state

**Computed:**
- `sortedSessionsFor(projectId)` — helper that sorts sessions by the project's sort preference
- `archivedCountFor(projectId)` — count of archived sessions for a project

### 3d. Component Changes

| Component | Changes |
|-----------|---------|
| `SessionItem.vue` | Add `isMultiSelected` prop, distinct multi-select highlight style, draggable attribute, `@click` modifier handling for Ctrl/Shift |
| `ProjectItem.vue` | Add sort dropdown in header, archive section, connect multi-select, connect drag-to-archive |
| `TheSidebar.vue` | Add floating action bar, archive drop zone, wire multi-select state |
| **NEW:** `SessionSortDropdown.vue` | Dropdown with 4 sort options, emits sort change |
| **NEW:** `FloatingActionBar.vue` | Sticky bar at sidebar bottom with count + action buttons |
| **NEW:** `ArchiveDropZone.vue` | Orange-dashed drop target that appears during session drag |
| **NEW:** `ArchiveSection.vue` | Collapsible per-project section for archived sessions |

### 3e. Session Context Menu Extension

Add to existing session right-click handling in `TheSidebar.vue`:

```
On a session item:
  Resume session
  Fork session
  ---
  Archive session        <-- NEW
  ---
  Copy session ID
  Open JSONL file

On an archived session item:
  Unarchive session      <-- NEW
  ---
  Copy session ID
  Open JSONL file
```

---

## 4. File Inventory

### New Files

| File | Purpose |
|------|---------|
| `crates/claudius-core/src/features/browser/archive.rs` | `JsonArchiveStore` implementation |
| `src/composables/useMultiSelect.ts` | Multi-select composable |
| `src/components/SessionSortDropdown.vue` | Sort option dropdown |
| `src/components/FloatingActionBar.vue` | Bulk action bar |
| `src/components/ArchiveDropZone.vue` | Drag-to-archive drop target |
| `src/components/ArchiveSection.vue` | Collapsible archive per project |

### Modified Files

| File | Changes |
|------|---------|
| `crates/claudius-core/src/core/browser/types.rs` | Add `ArchivedSessionsFile`, `ArchiveEntry`, `sort_preference` on `ProjectEntry` |
| `crates/claudius-core/src/core/browser/traits.rs` | Add `ArchiveStore` trait |
| `crates/claudius-core/src/core/browser/mod.rs` | Re-export new types and trait |
| `crates/claudius-core/src/features/browser/mod.rs` | Add `archive` module, re-export |
| `crates/claudius-core/src/features/browser/registry.rs` | Handle `sort_preference` in merge |
| `crates/claudius-core/src/commands/error.rs` | (no change needed — reuses existing BrowserError mapping) |
| `src-tauri/src/commands/browser.rs` | Add archive/unarchive/sort commands |
| `src-tauri/src/lib.rs` | Register new commands, manage `ArchiveStore` state |
| `src/ipc/browser.ts` | Add archive/unarchive/sort IPC wrappers |
| `src/types/browser.ts` | Add `ArchiveEntry`, `ArchivedSessionsFile`, `sort_preference` on `ProjectEntry` |
| `src/stores/useBrowserStore.ts` | Add archive state, sort state, multi-select integration |
| `src/components/SessionItem.vue` | Multi-select styling, draggable, Ctrl/Shift click |
| `src/components/ProjectItem.vue` | Sort dropdown, archive section, session click routing |
| `src/components/layout/TheSidebar.vue` | Floating action bar, archive drop zone, session context menu |

---

## 5. Interaction Flow Diagrams

### Archive Flow
```
User right-clicks session → "Archive" →
  Frontend: invokeArchiveSessions([sessionId], projectId) →
    Backend: load archived_sessions.json, insert entry, atomic save →
  Frontend: remove session from active list, add to archive section, update count badge
```

### Multi-Select + Bulk Archive Flow
```
User Ctrl+clicks 3 sessions → selection count = 3, floating bar appears →
  User clicks "Archive" on floating bar →
    Frontend: invokeArchiveSessions([id1, id2, id3], projectId) →
      Backend: load, insert 3 entries, single atomic save →
    Frontend: move all 3 from active to archive, clear selection, hide bar
```

### Drag-to-Archive Flow
```
User drags a session → archive drop zone appears (orange dashed) →
  User drops on zone →
    If multi-selected: archive all selected
    Else: archive just the dragged session
    → same backend flow as above
```

### Sort Flow
```
User clicks sort dropdown → selects "Branch" →
  Frontend: client-side re-sort of sessions array →
  Frontend: invokeUpdateSortPreference(projectId, "branch") →
    Backend: load registry, update sort_preference, save
```

---

## 6. Decisions

| Decision | Rationale |
|----------|-----------|
| Archive trait in `core/browser/` (not `core/persistence/`) | Keep blast radius small. Formal persistence module extraction deferred. |
| Reuse `BrowserError` for archive I/O | Avoids adding a new error enum; archive operations have the same error modes as registry I/O. |
| Sort is client-side | Session metadata is already loaded. No need for backend re-query. Only preference persistence needs IPC. |
| `sort_preference` on `ProjectEntry` (string) | Matches the schema in `docs/reference/session-sorting.md`. Enum validation done frontend-side. |
| Multi-select is per-project (not global) | Sessions belong to a project. Cross-project multi-select adds complexity with no clear use case. |
| Archive drop zone at sidebar bottom (not per-project) | Simpler UX — one consistent target. Per-project would require scrolling to the right spot. |
| Single `archived_sessions.json` file (not per-project) | Simpler I/O. Filtering by project_id is trivial on a small map. |
