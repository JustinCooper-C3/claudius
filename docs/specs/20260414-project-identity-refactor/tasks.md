# Tasks: Project Identity Refactor

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

**Coverage:** R-001.1 through R-007.4 (all 25 requirements covered across tasks below). Clean-slate migration — no bc-compat. Single feature branch, bundled PR. One in-progress task rule applies across all specs.

---

## Setup

### T-001: Path normalization module + unit tests
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/browser/path.rs`, `crates/claudius-core/src/core/browser/mod.rs`
- **Requirements:** R-001.2, R-006.1
- **Effort:** S
- **Commit scope:** `feat(browser)`
- **Details:** Create new `path.rs` module under `core/browser/` exposing `normalize_canonical(&str) -> String`, `display_path(&str) -> String`, `drive_root_of(&str) -> Option<String>`. Rules per design Section 1: back-slash to forward-slash, collapse repeated `/` (preserve leading `//` for UNC), strip trailing `/` unless drive root, uppercase Windows drive letter, idempotent. Barrel-export from `core/browser/mod.rs`. Co-located `#[cfg(test)] mod tests` with Windows drive-letter cases, UNC edge case, POSIX passthrough, trailing-slash, idempotency round-trip, drive-root detection (`C:/` and `/`). No I/O.
- **Done when:** `cargo test -p claudius-core browser::path` passes; `clippy` clean; re-export visible from `crate::core::browser::*`.
- **Depends on:** None

### T-002: Shared test fixtures module
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/test_fixtures.rs`, `crates/claudius-core/src/features/browser/mod.rs`
- **Requirements:** R-006.2, R-001.3
- **Effort:** S
- **Commit scope:** `test(browser)`
- **Details:** New `#[cfg(test)] pub(crate)` module of factory helpers: `v2_record(slug, path)`, `v3_record(canonical_path, slugs)`, `config_dir_record(path, slug)`, `projects_file_v2(records)`, `projects_file_v3(records)`. Fill sensible defaults (timestamps, `tracked = true`). Also add frontend factory hooks in `src/test/factories.ts` for `ProjectRecord` with new fields (`canonical_path`, `slugs`, `state`, `archived`, `last_seen_at`). Used by every subsequent test task.
- **Done when:** Module compiles under `cfg(test)`; factories consumed by at least one later test task; frontend `factories.ts` exports `makeProjectRecord({ state, slugs, ... })`.
- **Depends on:** T-004 (needs ProjectRecord v3 shape)

## Core Implementation

### T-003: `ProjectState` enum + `compute_project_state` + unit tests
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/browser/types.rs`
- **Requirements:** R-004.1, R-004.2
- **Effort:** S
- **Commit scope:** `feat(browser)`
- **Details:** Add `ProjectState` enum (`Active | Offline | Stale | Archived`) with `Serialize`/`Deserialize`/`Type`, `#[serde(rename_all = "snake_case")]`, `Default = Active`. Add `compute_project_state(canonical_path, last_seen_at, now, stale_threshold_days, archived) -> ProjectState` applying the ordered rules from design Section 2 (archived → path exists → drive root missing → drive-root present + age >= threshold → else Offline). Add `pub const DEFAULT_STALE_THRESHOLD_DAYS: i64 = 30`. Co-located unit tests covering all 4 states, threshold boundary (day 29 vs 30), archived short-circuit, missing drive root, fresh-but-vanished edge.
- **Done when:** `cargo test -p claudius-core browser::types::state` green; specta generates `ProjectState` TS binding.
- **Depends on:** T-001

### T-004: `ProjectRecord` + `ProjectsFile` v3 schema changes
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/browser/types.rs`
- **Requirements:** R-006.1, R-006.5, R-004.1
- **Effort:** M
- **Commit scope:** `chore(types)`
- **Details:** Bump `ProjectsFile.version` to `3`. Re-key `projects: HashMap<String, ProjectRecord>` docs to indicate the key is canonical path (not slug). Add to `ProjectRecord`: `canonical_path: String`, `slugs: Vec<String>` (`#[serde(default)]`), `display_path: String`, `archived: bool` (`#[serde(default)]`), `last_seen_at: String`, `state: ProjectState` (`#[serde(skip_deserializing, skip_serializing, default)]`). Keep `id` but document it equals `canonical_path`. Update `src/types/browser.ts` by hand to mirror the new Rust shape (per design Decision #13; do not reference `src/types/generated/`). No migration logic yet — pure schema change.
- **Done when:** `cargo build -p claudius-core` green; `bun run typecheck` green; hand-edited `src/types/browser.ts` reflects new fields.
- **Depends on:** T-003

### T-005: `migrate_v2_to_v3` function + unit tests
- **Status:** [x]
- **Files:** `crates/claudius-core/src/core/browser/types.rs`
- **Requirements:** R-001.3, R-006.1, R-006.2, R-006.4
- **Effort:** M
- **Commit scope:** `feat(browser)`
- **Details:** Implement `pub fn migrate_v2_to_v3(v2: ProjectsFile) -> ProjectsFile` per design Section 4: group by `normalize_canonical(path)`, merge `created_at` (earliest), `updated_at` (latest), `slugs` (union of v2 `id`s), `config_dirs` (union), user metadata (`display_name`/`group_id`/`sort_preference`/`hidden`/`tracked`) first-non-default-wins ordered by `updated_at` desc with lexical slug tiebreak. Set `id = canonical`, `canonical_path = canonical`, `display_path = display_path(&canonical)`, `last_seen_at = updated_at`, `archived = false`, `state = Active` placeholder. Emit `tracing::info!` per collapsed group with `canonical_path`, merged `slugs`, chosen `group_id`/`display_name`. Bump `version = 3`. Unit tests: single record passthrough, two slugs → one canonical collapse with metadata preference, three-way collapse with conflicting user metadata, empty file, idempotent re-run.
- **Done when:** All migration unit tests pass; phantom-duplicate collapse case preserves `group_id`/`display_name` deterministically.
- **Depends on:** T-001, T-002, T-004

### T-006: Chain v0→v1→v2→v3 migration in registry load
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/registry.rs`
- **Requirements:** R-006.3, R-006.4, R-006.5
- **Effort:** S
- **Commit scope:** `refactor(browser)`
- **Details:** Extend `JsonProjectRegistry::load()` so the migration chain funnels every older schema through `migrate_v2_to_v3`. On successful migration, save atomically via existing temp-rename; on write failure log `warn` and continue with in-memory v3 (match v1→v2 fallback). After migration, iterate every record and populate `state` via `compute_project_state(..)` using `chrono::Utc::now()` and `DEFAULT_STALE_THRESHOLD_DAYS`. Remove any lingering slug-keyed lookup helpers — clean slate, no bc-compat shim.
- **Done when:** Loading a v0/v1/v2 fixture produces an in-memory v3 with `state` populated; no remaining references to slug-keyed reads in `registry.rs`.
- **Depends on:** T-005

### T-007: Registry `merge_discoveries` rekeyed by canonical path + tests
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/registry.rs`
- **Requirements:** R-001.1, R-001.2, R-001.3, R-002.3
- **Effort:** M
- **Commit scope:** `refactor(browser)`
- **Details:** Rewrite `merge_discoveries` so the internal map is keyed by `canonical_path`. For each discovered `Project`: compute canonical path; if existing record matches, merge `slugs` (union), `config_dirs` (union by `(path, project_slug)`), refresh `last_seen_at`, never overwrite `canonical_path` or user metadata (`group_id`, `display_name`, `hidden`, `sort_preference`, `sort_order`). If the discovery's canonical path differs from any existing record's path it becomes a new record — we never mutate an existing record's path. Preserve atomic-write semantics. Co-located unit tests: single-slug insert, same canonical path from two config dirs merges `slugs` + `config_dirs`, user metadata retained on second discovery, discovery with mismatched path does NOT hijack existing record.
- **Done when:** `cargo test -p claudius-core browser::registry` passes including zombie-avoidance test; atomic write unchanged.
- **Invert existing tests:** Invert the two existing zombie-repro tests in `registry.rs` (`test_merge_creates_id_path_mismatch_from_foreign_cwd` and `test_merge_allows_duplicate_paths_different_ids`) — they currently PROVE the bug exists; after refactor they must PROVE it's prevented. The new assertions should verify that merge dedups correctly by canonical path and never creates a mismatched ID/path record.
- **Depends on:** T-002, T-006

### T-008: Scanner Tier 1 slug validation + rejection logging
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/scanner.rs`
- **Requirements:** R-002.1, R-002.2, R-002.4
- **Effort:** M
- **Commit scope:** `fix(browser)`
- **Details:** In `extract_cwd_from_jsonl`, after reading `cwd` from the first JSONL line, re-encode via the existing `path_to_slug` helper and compare string-equal to the slug directory name. On mismatch return `None` so Tier 2/3 fallback runs; emit `tracing::warn!` with structured fields `slug`, `cwd_found`, `expected_slug`, `reason = "slug_mismatch"`. Document equivalence-class edge cases (hyphen collapsing, space handling) in code comments. When all three tiers fail, emit a `DiscoveryAnomaly` structured warning log (`tracing::warn!` with `slug` + `reason`) and EXCLUDE it from the `Vec<Project>` result. **`DiscoveryAnomaly` is log-only** (structured `tracing::warn!`), not a `BrowserError` variant. Rejected slugs are excluded from the returned `Vec<Project>` without surfacing to callers. Co-located unit tests: valid Tier 1 accepted, mismatched `cwd` rejected → falls through to Tier 2, all tiers fail → anomaly logged + excluded.
- **Done when:** Tests green; no existing scanner behavior broken for consistent JSONL.
- **Depends on:** T-001

### T-009: Scanner `discover_projects` groups by canonical path
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/scanner.rs`
- **Requirements:** R-001.1, R-001.2
- **Effort:** M
- **Commit scope:** `refactor(browser)`
- **Details:** Update the multi-config-dir scan loop so after resolving each slug → path, discoveries are grouped by `normalize_canonical(path)` before being returned. Each `Project` in the result carries the full `slugs: Vec<String>` and `config_dirs: Vec<ConfigDirRecord>` union for that canonical path. Preserve per-config-dir slug identity inside `ConfigDirRecord`. Co-located unit test: two config dirs contributing two different slugs both resolving to the same path produce one `Project` with `slugs.len() == 2`.
- **Done when:** Unit test passes; `discover_projects` no longer emits duplicate `Project` structs for the same canonical path.
- **Depends on:** T-008

### T-010: Scanner `list_sessions` signature + cwd filtering + UUID dedup
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/scanner.rs`
- **Requirements:** R-007.1, R-007.2, R-007.3, R-007.4
- **Effort:** M
- **Commit scope:** `refactor(browser)`
- **Details:** Change `list_sessions` to accept the project's canonical path + `slugs: &[String]` + `config_dirs: &[ConfigDirRecord]`. Iterate every `(config_dir, slug)` pair, read JSONL metadata, filter out entries whose `cwd` does NOT match the canonical path (log `warn` with session UUID + stray cwd), dedup by session UUID preferring the entry from the default `~/.claude/` config dir when present. Sort by `modified_at` descending. Return `Ok(vec![])` when every config dir is unreachable (offline drives) — do NOT error. Co-located unit test: mixed slugs across two config dirs, one stray session in wrong cwd filtered out, one UUID duplicated across dirs deduped to the default-dir entry, fully-offline project yields empty Ok.
- **Done when:** Unit tests pass; public callers updated.
- **Depends on:** T-009

### T-011: End-to-end pathological zombie integration test
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/scanner.rs` (under `#[cfg(test)]`), optional new `integration.rs`
- **Requirements:** R-002.1, R-002.2, R-002.3, R-001.1
- **Effort:** M
- **Commit scope:** `test(browser)`
- **Details:** Construct a tempdir that mirrors the real-world bug: slug directory `D--projects-other-app` containing a JSONL whose first line has `"cwd":"C:\\projects\\prior-project"`, plus a second slug `C--projects-prior-project` with consistent JSONL. Run `discover_projects` + `merge_discoveries`. Assert: (a) zero records with `canonical_path` belonging to the wrong slug, (b) exactly one `Project` for `C:/projects/prior-project`, (c) the hijacking slug was logged as anomaly, (d) no session from the hijacker appears in `list_sessions("C:/projects/prior-project")`. Uses tracing test subscriber to assert log lines.
- **Done when:** Integration test green; re-running against the legacy scanner code would fail (confirming the test catches the regression class).
- **Depends on:** T-010, T-007

## Integration

### T-012: IPC — extend `list_projects` return shape with state + slugs
- **Status:** [x]
- **Files:** `src-tauri/src/commands/browser.rs`, `src/ipc/browser.ts`, `src/types/browser.ts`
- **Requirements:** R-004.1, R-004.3
- **Effort:** S
- **Commit scope:** `feat(ipc)`
- **Details:** Ensure the existing `list_projects` command returns the full v3 `ProjectRecord` including `state`, `slugs`, `canonical_path`, `display_path`, `archived`, `last_seen_at`. Populate `state` on the fly (registry already does this at load per T-006). Update `src/types/browser.ts` by hand (no `src/types/generated/` — per design Decision #13) and update `src/ipc/browser.ts` wrapper. Error mapping uses existing `BrowserError -> CommandError`.
- **Done when:** Frontend `useBrowserStore.fetchProjects()` receives `state` field; typecheck green.
- **Depends on:** T-006

### T-013: IPC — archive/restore/delete commands
- **Status:** [x]
- **Files:** `src-tauri/src/commands/browser.rs`, `src-tauri/src/lib.rs`, `src/ipc/browser.ts`
- **Requirements:** R-004.4, R-005.2, R-005.3, R-005.4
- **Effort:** M
- **Commit scope:** `feat(ipc)`
- **Details:** Add three thin commands: `archive_project(project_id: String)`, `restore_project(project_id: String)`, `delete_project(project_id: String)`. `archive_project` sets `archived = true` and persists via registry atomic write; `restore_project` flips to `false`; `delete_project` removes the entry entirely (registry only — ADR-010 says we never touch `~/.claude/`). Each logs via `tracing::info!` with `project_id`. Register in `lib.rs` invoke_handler. Add typed frontend wrappers. Command-level integration tests covering happy path + NotFound error mapping.
- **Done when:** Tauri-specta generates bindings; commands reachable from frontend; tests green.
- **Depends on:** T-007, T-012

### T-014: IPC — `relocate_project` + `list_stale_projects` commands
- **Status:** [x]
- **Files:** `src-tauri/src/commands/browser.rs`, `src-tauri/src/lib.rs`, `src/ipc/browser.ts`
- **Requirements:** R-003.2, R-003.3, R-005.1, R-005.3
- **Effort:** M
- **Commit scope:** `feat(ipc)`
- **Details:** `relocate_project(old_project_id, new_project_id)` transfers `group_id`, `display_name`, `hidden`, `sort_preference`, `sort_order`, `created_at`, and unions `slugs` + `config_dirs` from old → new; archives the old record. Must be called only after user confirmation (no auto-relocation). `list_stale_projects()` returns `Vec<ProjectRecord>` filtered to `state == Stale`. Both log via `tracing::info!`. Register in `lib.rs`; typed wrappers. Integration tests: relocate transfers metadata correctly + old record archived; list_stale excludes Active/Offline/Archived.
- **Done when:** Commands wired, tests green, frontend wrappers typed.
- **Depends on:** T-013

## Frontend

### T-015: Frontend types + `useBrowserStore` updates
- **Status:** [x]
- **Files:** `src/types/browser.ts`, `src/stores/useBrowserStore.ts`, `src/stores/useBrowserStore.spec.ts`, `src/composables/useContentPanel.ts` (modify)
- **Requirements:** R-004.1, R-004.3, R-004.4, R-005.2
- **Effort:** M
- **Commit scope:** `feat(ui)`
- **Details:** Mirror backend `ProjectState` enum in `src/types/browser.ts` by hand (per design Decision #13 — no `src/types/generated/`; update the barrel re-export as needed). Swap `project.path` display reads for `project.display_path` (native form on Windows) in `src/composables/useContentPanel.ts` per design Section 8d. Extend `useBrowserStore` with: `state` visible on every project, derived `visibleProjects` getter that excludes `Archived` by default, `showArchived` toggle, actions `archiveProject(id)` / `restoreProject(id)` / `deleteProject(id)` / `relocateProject(oldId, newId)` / `fetchStaleProjects()`. All call the typed IPC wrappers. Vitest: store initializes with `showArchived = false`, archived records hidden from default view, action invocations call the correct IPC, optimistic updates roll back on error.
- **Done when:** Store tests pass; typecheck clean; no direct `invoke()` calls in components.
- **Depends on:** T-013, T-014

### T-016: `ProjectStateBadge.vue` component + sidebar integration + tests
- **Status:** [x]
- **Files:** `src/components/ProjectStateBadge.vue`, `src/components/ProjectStateBadge.spec.ts`, `src/components/sidebar/SidebarContentPanel.vue` (modify — render badge next to project name), `src/components/sidebar/ContentCodebaseGroup.vue` (modify — render badge in codebase row; greyed styling for Offline)
- **Requirements:** R-004.3, R-004.4
- **Effort:** M
- **Commit scope:** `feat(ui)`
- **Details:** New Vue 3 `<script setup>` component. Props: `state: ProjectState`. Renders nothing for `Active` (no badge noise); renders an icon + tooltip + visible text label for `Offline` / `Stale` / `Archived`. ARIA label matches visual text; focusable via keyboard when it carries a tooltip; color contrast per `docs/standards/accessibility.md`. Wire the badge into `SidebarContentPanel.vue` next to the project display name and into `ContentCodebaseGroup.vue` on the codebase row; apply reduced-opacity styling for `Offline` projects; archived projects remain hidden behind the reveal toggle. Vitest: renders nothing for Active, renders badge with correct aria-label for each other state, keyboard focusable.
- **Done when:** Visual confirms in dev; tests green; a11y rules satisfied. Badge is visible in sidebar for every non-Active project. Offline projects rendered with reduced opacity. Archived projects hidden behind reveal toggle.
- **Depends on:** T-015

### T-017: Cleanup modal + command palette entry
- **Status:** [x]
- **Files:** `src/components/CleanupStaleModal.vue`, `src/components/CleanupStaleModal.spec.ts`, `src/composables/useCommandRegistry.ts` (entry registration)
- **Requirements:** R-005.1, R-005.2, R-005.3, R-005.4
- **Effort:** M
- **Commit scope:** `feat(ui)`
- **Details:** Modal (use `docs/patterns/vue-modal.vue` pattern: focus trap, teleport, ARIA). On open, calls `store.fetchStaleProjects()`, renders a checklist of stale projects pre-selected. Two destructive actions: "Archive selected" (calls `archiveProject` per id) and "Delete selected" (calls `deleteProject` per id). Include a reassurance line: "This never modifies Claude Code's own data" (ADR-010). Register a command palette entry "Cleanup stale projects" in `useCommandRegistry`, and add an overflow-menu affordance on the sidebar header. Vitest: renders list, checkboxes pre-selected, archive path calls correct actions, delete path confirms then calls correct actions, active/offline projects never appear.
- **Done when:** Modal opens via command palette; actions mutate registry; tests green.
- **Depends on:** T-015, T-016

### T-018: Relocate prompt composable + tests
- **Status:** [x]
- **Files:** `src/composables/useRelocatePrompt.ts`, `src/composables/useRelocatePrompt.spec.ts`, integration point in `src/stores/useBrowserStore.ts`
- **Requirements:** R-003.1, R-003.2, R-003.3
- **Effort:** M
- **Commit scope:** `feat(ui)`
- **Details:** After a project list refresh, compute slug-intersection between every `Active` discovered project and every `Offline` or `Stale` existing project. If any pair shares at least one slug, surface a non-modal prompt ("Looks like `foo` moved from `D:/work/foo` to `E:/work/foo` — relocate?") with Relocate / Dismiss / Later. On Relocate call `store.relocateProject(oldId, newId)`. Explicitly user-triggered — never auto-applies. Vitest: detects intersection, ignores when no slugs overlap, ignores when existing is Active, transfers metadata only on confirm, Dismiss records a session-scoped mute.
- **Done when:** Tests pass; composable wired into sidebar mount; no auto-relocation path exists.
- **Depends on:** T-015

## Testing

### T-019: Rust registry roundtrip + chained migration integration test
- **Status:** [x]
- **Files:** `crates/claudius-core/src/features/browser/registry.rs` (under `#[cfg(test)]`)
- **Requirements:** R-006.3, R-006.4
- **Effort:** S
- **Commit scope:** `test(browser)`
- **Details:** Integration test: write a v0 fixture to tempdir, load via `JsonProjectRegistry`, assert written file is v3 with canonical-path keys and populated `state`. Repeat for v1 and v2 fixtures. Assert atomic write temp-rename pattern intact (no partial writes on simulated failure).
- **Done when:** `cargo test -p claudius-core browser::registry::migration` green.
- **Depends on:** T-006

### T-020: Frontend ProjectState badge accessibility audit
- **Status:** [x]
- **Files:** `src/components/ProjectStateBadge.spec.ts` (extend)
- **Requirements:** R-004.3
- **Effort:** S
- **Commit scope:** `test(ui)`
- **Details:** Extend the existing badge spec with a11y assertions per `docs/standards/accessibility.md`: role present, aria-label non-empty for non-Active states, focus indicator rendered, color contrast token documented. No visual regression framework needed — assert classnames that map to accessibility tokens.
- **Done when:** Extra assertions pass; any gaps filed as follow-ups.
- **Depends on:** T-016

### T-021: Final verification — full suite + manual QA checklist
- **Status:** [x]
- **Files:** N/A (manual + CI)
- **Requirements:** all R-001 through R-007
- **Effort:** M
- **Commit scope:** `chore(browser)`
- **Details:** Run `cargo test -p claudius-core`, `bun test`, `bun run typecheck`, `cargo clippy -p claudius-core --all-targets -- -D warnings`, `cargo build`, `bun run build`. Manual QA: (1) Reproduce zombie scenario manually if a dev machine has the fixture (optional — best-effort only; T-011 integration test is the authoritative check). (2) Unplug an external drive that holds a tracked project — confirm state flips to Offline, open action is greyed, relocate affordance present. (3) Artificially backdate `last_seen_at` on an offline project to >30 days — confirm state flips to Stale and it appears in cleanup modal. (4) Archive a stale project — confirm hidden from default sidebar, visible under Show Archived. (5) Move a project across drives and verify the slug-intersection prompt fires. Document any findings in spec `review` section.
- **Done when:** All CI commands pass; every manual step confirmed; findings noted in spec.
- **Depends on:** T-017, T-018, T-019, T-020

---

## Summary

**Total:** 21/21 complete | **In Progress:** 0 | **Skipped:** 0

**Requirement coverage:** R-001.1-4, R-002.1-4, R-003.1-3, R-004.1-4, R-005.1-4, R-006.1-5, R-007.1-4 — all 25 requirements mapped to at least one task.

**Dependency chain (high level):**
T-001 (path) → T-003 (state) → T-004 (schema) → T-005 (migration) → T-006 (registry load) → T-007 (merge) → scanner chain T-008→T-009→T-010→T-011 → IPC T-012→T-013→T-014 → frontend T-015→T-016→T-017→T-018 → verification T-019/T-020/T-021.

- **Parallelization:** T-008 (Tier 1 validation) can run alongside T-003–T-006 (they touch different files). T-016/T-017/T-018 can fan out after T-015 (type + store skeleton) lands.

## Review

**Status:** REVIEWED
**Reviewed:** 2026-04-14
**Phase:** Tasks
**Follow-up:** All 8 action items auto-applied on 2026-04-14.

### Review Checklist
- [x] All file paths in Files fields match actual or to-be-created files (one mismatch — see Path Issues)
- [x] R-number cross-references are valid
- [x] No task creates a test that duplicates an existing test file
- [x] Dependency chain is consistent and non-circular (one ordering issue — see Warnings)
- [x] Effort estimates are reasonable for the actual scope
- [x] Library/tool references exist in dependency manifests (chrono, tracing, specta, vitest all present)
- [x] Every R-number from requirements.md appears in at least one task
- [x] Tasks include standard enforcement steps (clippy + typecheck in T-021)
- [x] Standard project practices represented (logging, atomic writes, specta regen)

### Codebase Findings

#### Path Issues
- **`ProjectListItem.vue` does not exist.** Design Section 8 and the File Inventory reference `src/components/ProjectListItem.vue` for badge integration, but the project list is actually rendered in `src/components/sidebar/SidebarContentPanel.vue` (line ~241 reads `store.projects.find(...)`), with codebase rows in `ContentCodebaseGroup.vue` / `ContentSessionRow.vue`. No task in tasks.md covers wiring `ProjectStateBadge` into the actual sidebar rendering — T-016 creates the badge component but never integrates it. Add a modify task against `SidebarContentPanel.vue` (and likely `ContentCodebaseGroup.vue`) to slot the badge in. Similarly, `src/composables/useContentPanel.ts` path-display swap from design Section 8d has no corresponding task.

#### Warnings
- **T-002 ↔ T-003 circular dependency smell.** T-002 (`test_fixtures.rs`) declares `Depends on: T-003` (needs v3 ProjectRecord shape), but T-003 lives in `types.rs` and doesn't need fixtures. T-002 is effectively blocked until T-004 (the actual v3 schema change), not T-003. Flip the dependency to `T-004` or inline the fixtures into T-005's test suite where they're first used. Minor re-ordering.
- **Sidebar integration task missing.** Per path issue above — T-016 ships a badge in isolation. Without a follow-up wiring task, R-004.3 ("sidebar renders a visible, accessible state indicator") is not actually satisfied by completing the listed tasks. The badge renders correctly in its own spec but is never used.
- **`DiscoveryAnomaly` type placement undecided.** Design Section 5c says "new variant on `BrowserError` (or a sibling log-only type)". T-008 mentions "anomaly logged + excluded" but doesn't pick a placement. `BrowserError` already exists at `core/browser/error.rs` — pick one (recommend log-only since the anomaly is excluded from results rather than returned as an error). Otherwise the implementer will re-debate it.
- **specta regeneration vector inconsistency.** T-004 says "regenerate specta bindings (`src/types/generated/`)" but design Decision #13 says "hand-edit `src/types/browser.ts`" because the specta export pipeline "is not yet stable." Tasks T-004 and T-012 read like specta auto-gen; T-015 matches the hand-edit path. Reconcile — either specta generates and T-015's type work is downstream, or everything is hand-edited and T-004/T-012 should say so. Based on current code pattern (hand-edited `src/types/browser.ts`), go with hand-edit.
- **T-013 duplicate with T-014 `archive_project`.** T-013 creates `archive_project` then T-014 references "archives the old record" in `relocate_project`. No conflict, but call out in T-014 that it reuses the T-013 code path rather than duplicating the logic.
- **No explicit task for updating existing tests.** `registry.rs` has two named tests the design says must be inverted: `test_merge_creates_id_path_mismatch_from_foreign_cwd` and `test_merge_allows_duplicate_paths_different_ids`. T-007 mentions "Co-located unit tests" but doesn't explicitly say "delete/invert these two existing tests." Call that out so the implementer doesn't ship a file with contradictory assertions.

#### Suggestions
- **Parallel opportunities missed.** T-016 (badge) and T-017 (modal) can run in parallel with T-012/T-013/T-014 once T-015 lands; similarly T-008 (Tier 1 validation) only depends on T-001 and could start in parallel with T-003/T-004/T-005/T-006. The stated dep chain serializes them unnecessarily. A parallelization callout near the Summary would help if the user runs this as a full-send.
- **T-015 depends on T-013 + T-014 but could partially start earlier.** Store skeleton + type changes only need T-004's shape. Splitting "types + store skeleton" from "actions wired to IPC" would unblock T-016 / T-017 sooner.
- **T-021 manual QA gating.** Manual QA item (1) requires "a machine with the known zombie bug fixture." The real-world zombie is captured as an integration test in T-011 — rely on that for CI and make the manual step optional/best-effort to avoid blocking bundled PR merge on a dev machine state.

#### Notes
- `path_to_slug` exists at `crates/claudius-core/src/features/browser/scanner.rs:514` and `slug_to_path` at line 500 — good, T-008 reuses the existing source of truth as intended.
- Existing migration pattern confirmed: `migrate_v0_to_v1` (types.rs:402), `migrate_v1_to_v2` (types.rs:479), chained in `registry.rs:70,85`. T-005/T-006 extend this cleanly.
- `ProjectsFile.version` currently = 2, `projects: HashMap<String, ProjectRecord>` keyed by slug — matches design's v2→v3 starting point.
- `src/test/factories.ts` already exists — T-002's frontend additions extend an existing file.
- `useCommandRegistry.ts` exposes a `registerCommand(cmd)` free function (not a registry method) — T-017's command palette entry registers against that, no API surprise.
- No existing `core/browser/path.rs` — safe to create (T-001).
- No existing `test_fixtures.rs` under `features/browser/` — safe to create (T-002).
- No existing `ProjectStateBadge.vue`, `CleanupStaleModal.vue`, `useRelocatePrompt.ts` — all safe to create.
- The two existing zombie-repro tests in `registry.rs` (`test_merge_creates_id_path_mismatch_from_foreign_cwd` ~line 619, `test_merge_allows_duplicate_paths_different_ids`) exist and must be inverted per design — flagged in warnings.
- `BrowserError` enum exists at `core/browser/error.rs:9` — adding a `DiscoveryAnomaly` variant (if chosen) is a 2-line change; no new error-module scaffolding needed.

### Recommendations
1. **Add a sidebar integration task** (call it T-016b or fold into T-016): modify `src/components/sidebar/SidebarContentPanel.vue` (and likely `ContentCodebaseGroup.vue`) to render `<ProjectStateBadge :state="project.state" />` next to project display name, plus greyed styling for `Offline`. Update File Inventory in design.md to remove the phantom `ProjectListItem.vue` entry.
2. **Add a `useContentPanel.ts` modify task** (or extend T-015): swap any `project.path` display reads for `project.display_path` per design Section 8d.
3. **Fix T-002's dependency** — change `Depends on: T-003` to `Depends on: T-004` (fixtures need the v3 schema, not just the enum).
4. **Pin `DiscoveryAnomaly` placement** — decide: log-only (no type) vs `BrowserError` variant. Recommend log-only since it never surfaces to callers; update T-008 details accordingly.
5. **Reconcile specta vs hand-edit** in T-004 / T-012 / T-015 — current codebase uses hand-edited `src/types/browser.ts`, so tasks should say "update `src/types/browser.ts` by hand" and `src/types/generated/` references should be dropped unless specta is wired in a separate task.
6. **Add explicit "invert existing tests" bullet** to T-007 naming `test_merge_creates_id_path_mismatch_from_foreign_cwd` and `test_merge_allows_duplicate_paths_different_ids` so the implementer doesn't leave contradictory assertions in `registry.rs`.
7. **Add parallelization hint** to the Summary section — T-008 runs alongside T-003→T-006; T-016/T-017/T-018 fan out after T-015.
8. After the above edits, re-run `/spec-review` or proceed to execution — the core architecture (path-keyed schema, Tier 1 validation, v2→v3 migration, lifecycle states) is sound and reuses existing patterns (`path_to_slug`, `migrate_vN_to_vN+1`, atomic-write, `BrowserError`). No blocking conflicts with ADR-010/011/014.

