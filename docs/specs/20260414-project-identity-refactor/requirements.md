# Feature: Project Identity Refactor

## Overview

Claudius currently uses Claude Code's project **slug** (the directory name under `~/.claude/projects/<slug>/`) as the canonical identity of a project. This slug is a lossy encoding of a filesystem path (hyphens collide with path separators, spaces are elided, drive letters are mangled) and it can point to multiple physical paths or none at all. The current scanner's Tier 1 path resolution blindly trusts the `cwd` field found in the first JSONL line, and `merge_discoveries` overwrites the `path` of an existing record without revalidating its `id`. Combined with isolated config dirs (`~/.claude-*/`) which can produce multiple slugs resolving to the same physical path, this has produced real zombie records in production. For example, a record with `id: "D--projects-other-app"` and `path: "C:\\projects\\prior-project"` that contaminated the `prior-project` group with 49 unrelated sessions.

This spec refactors project identity so that the **canonical filesystem path** is the primary key and slugs become secondary pointers to session-file locations. A single project may own multiple slugs (one per config dir where it has session history). Project lifecycle becomes explicit — `Active`, `Offline`, `Stale`, `Archived` — and surfaced in the UI rather than silently skipped. Scanner discovery validates slug/path consistency; registry persistence guarantees at most one record per canonical path; and users gain explicit cleanup and relocate actions.

## Glossary

| Term | Definition |
|------|------------|
| **Slug** | Claude Code's on-disk directory name under `<config-dir>/projects/<slug>/`, derived lossily from a filesystem path (e.g., `C--Development-claudius`). |
| **Canonical Path** | A normalized, absolute filesystem path used as the primary identity of a project. Normalization rules: absolute, forward-slash separators on all platforms in the stored key, case preserved, trailing separators stripped, Windows drive letter uppercased. |
| **Config Dir** | A Claude Code data directory — the default `~/.claude/` or an isolated `~/.claude-<name>/`. |
| **Zombie Record** | A registry entry whose `id` (slug) no longer matches its `path` (or whose `path` points to a different project than its slug implies). |
| **Phantom Duplicate** | Two or more registry entries with different slugs but the same canonical path (common when the same project is used across multiple config dirs). |
| **Lifecycle State** | The discovery/availability status of a project: `Active`, `Offline`, `Stale`, or `Archived`. |
| **Offline** | Path currently unreachable but on a drive letter that historically existed; drive root itself is absent (e.g., `F:\project` when `F:` is not mounted). Likely to return. |
| **Stale** | Path unreachable and the drive root exists; project hasn't been rediscovered in N days. Likely gone for good. |
| **Archived** | User explicitly dismissed the project; hidden from default sidebar views but retained in registry. |

## User Stories

### US-001: One record per physical project
**As a** Claudius user,
**I want** each project on my machine to appear exactly once in the sidebar regardless of how many Claude config dirs it has session history in,
**So that** I don't see duplicate or conflicting project entries.

**Acceptance Criteria:**
- [ ] R-001.1: When the scanner discovers N slugs across N config dirs that all resolve to the same canonical path, the registry persists exactly one `ProjectRecord` whose `slugs` field lists all N slugs.
- [ ] R-001.2: Dedup at merge time groups discovered projects by canonical path BEFORE insertion; the registry `projects` map is keyed by canonical path (v3 schema).
- [ ] R-001.3: If two projects in the v2 registry migrate to the same canonical path, their `slugs`, `config_dirs`, user metadata (`group_id`, `display_name`, `hidden`, `sort_preference`, `sort_order`) are merged deterministically — non-null user values win; latest `updated_at` wins on conflict; `created_at` is the earliest.
- [ ] R-001.4: Session listing for a project returns the union of sessions across all of that project's `slugs`, deduplicated by session UUID.

### US-002: No zombie records when JSONL cwd lies
**As a** Claudius developer/user,
**I want** the scanner to reject slug→path resolutions whose JSONL `cwd` is inconsistent with the slug itself,
**So that** a stray session file in the wrong directory cannot hijack a project's path.

**Acceptance Criteria:**
- [ ] R-002.1: Tier 1 (`extract_cwd_from_jsonl`) MUST validate that the returned `cwd` is consistent with the slug: running the slug-encoding function against the cwd MUST produce the same slug (or a documented equivalence class). If inconsistent, Tier 1 is rejected and the scanner falls through to Tier 2.
- [ ] R-002.2: When all three tiers fail to produce a validated path, the slug directory is reported as a `DiscoveryAnomaly` (logged at `warn`) and excluded from the returned `Vec<Project>` — not silently merged.
- [ ] R-002.3: `merge_discoveries` MUST NOT overwrite an existing record's canonical path. If a discovery's resolved path differs from the existing record's path, the discovery is treated as a new/separate record (and deduped via US-001 rules by canonical path).
- [ ] R-002.4: The scanner emits a structured `tracing::warn!` log with `slug`, `cwd_found`, `expected_slug`, and `reason` for every rejected Tier 1 resolution.

### US-003: Project moved across drives is recognized as the same project
**As a** user who relocates a project directory (e.g., `D:\work\foo` -> `E:\work\foo`),
**I want** Claudius to recognize the move and consolidate history under the new path,
**So that** I do not lose group membership, display name, or other user metadata.

**Acceptance Criteria:**
- [ ] R-003.1: When a registry record is in `Offline` or `Stale` state and a newly discovered project at a different canonical path shares the same `slugs` (set intersection non-empty), the UI surfaces a "Looks like this project moved" prompt offering to relocate.
- [ ] R-003.2: Relocating transfers `group_id`, `display_name`, `hidden`, `sort_preference`, `sort_order`, `created_at`, and the union of `slugs` and `config_dirs` from the old record to the new canonical-path record; the old record is archived.
- [ ] R-003.3: No automatic relocation happens without user confirmation.

### US-004: Explicit lifecycle state in sidebar
**As a** user,
**I want** to see clearly whether a project is active, offline (drive unmounted), stale (long missing), or archived,
**So that** I understand why a project may be hidden or temporarily unusable.

**Acceptance Criteria:**
- [ ] R-004.1: Every `ProjectRecord` has a computed `state: ProjectState` field serialized over IPC with values `Active | Offline | Stale | Archived`. State is computed at discovery time from path existence, drive root existence, and `last_seen_at`.
- [ ] R-004.2: `Active` = canonical path exists on disk. `Offline` = canonical path absent AND drive root (e.g., `F:\`) absent. `Stale` = canonical path absent AND drive root present AND `last_seen_at` older than the configured threshold (default: 30 days). `Archived` = user dismissed (persisted flag).
- [ ] R-004.3: The sidebar renders a visible, accessible state indicator (icon + tooltip + ARIA label) next to each non-active project. `Archived` projects are hidden by default with an affordance to reveal them.
- [ ] R-004.4: Actions available per state: `Active` -> open; `Offline` -> open (greyed, non-destructive), relocate; `Stale` -> relocate, archive, delete; `Archived` -> restore, delete.

### US-005: User-driven cleanup of stale projects
**As a** user,
**I want** a single action to review and remove stale projects from my sidebar,
**So that** I can keep my workspace tidy without editing JSON by hand.

**Acceptance Criteria:**
- [ ] R-005.1: The UI exposes a "Cleanup stale projects" command (command palette + sidebar overflow menu) listing all `Stale` projects with checkboxes, pre-selected.
- [ ] R-005.2: Cleanup offers two destructive options: `Archive selected` (soft, reversible) and `Delete selected` (removes from registry; does NOT touch Claude Code's on-disk data — ADR-010 read-only contract).
- [ ] R-005.3: Cleanup never touches `Active` or `Offline` projects.
- [ ] R-005.4: All cleanup actions are logged via `tracing::info!` with the project IDs affected.

### US-006: Clean v2 -> v3 registry migration
**As a** user with an existing `~/.claudius/projects.json`,
**I want** my registry to migrate automatically to the new path-keyed schema without manual intervention,
**So that** upgrading Claudius does not lose my groups, display names, or preferences.

**Acceptance Criteria:**
- [ ] R-006.1: `ProjectsFile.version` bumps from `2` to `3`; `projects` is re-keyed from slug to canonical path; each `ProjectRecord` gains `slugs: Vec<String>`, `state: ProjectState`, `last_seen_at: String`, `canonical_path: String`; `id` field stores the canonical path.
- [ ] R-006.2: A `migrate_v2_to_v3` function converts every v2 record, computing canonical path from `path`, seeding `slugs` with the original `id`, collapsing phantom duplicates per R-001.3, and preserving user metadata.
- [ ] R-006.3: Migration is atomic: it runs on load, writes the new file via the existing atomic temp-rename pattern, and on write failure proceeds with the in-memory v3 (same fallback as the existing v1->v2 path).
- [ ] R-006.4: Older schema loads (v0, v1, v2) all funnel through the same migration chain and end at v3.
- [ ] R-006.5: No backwards-compatibility shim remains for reading slug-keyed maps at runtime — after migration the codebase uses canonical path keys exclusively.

### US-007: Stable session listing across slugs
**As a** user,
**I want** opening a project to show me every session Claude Code has recorded for that path regardless of which config dir wrote it,
**So that** my history is continuous even when I switch accounts or use isolated configs.

**Acceptance Criteria:**
- [ ] R-007.1: `list_sessions(project_canonical_path)` iterates every slug in the project's `slugs` vec across every `config_dir` in its `config_dirs`, reads JSONL session metadata, and returns a flat `Vec<SessionMeta>` sorted by `modified_at` descending.
- [ ] R-007.2: Sessions whose JSONL `cwd` does not match the project's canonical path are excluded from the listing (with a `warn` log) — even if they live inside one of the project's slug directories.
- [ ] R-007.3: Duplicate session UUIDs (same session file symlinked across config dirs) are deduplicated, keeping the entry from the default config dir when available.
- [ ] R-007.4: When a project has zero reachable config dirs (all on offline drives), `list_sessions` returns `Ok(vec![])` and the UI surfaces an "offline" empty state, not an error.

## Testing Requirements

| Area | Test Type | Description |
|------|-----------|-------------|
| `features/browser/scanner.rs` path resolution | Unit | Tier 1 rejects JSONL `cwd` inconsistent with slug (re-encode check); Tier 1 accepts consistent `cwd`; Tier 2/3 fallback still work; anomalous slugs excluded from discovery results. |
| `features/browser/scanner.rs` discovery dedup | Unit | Multiple config dirs with same canonical path produce one `Project` with merged `slugs` and `config_dirs`. |
| `features/browser/scanner.rs` `list_sessions` | Integration | Iterates all slugs across all config dirs; filters by JSONL `cwd` matching canonical path; dedups by session UUID; returns empty for fully offline projects. |
| `features/browser/registry.rs` `merge_discoveries` | Unit | Dedups by canonical path; merges `slugs`, `config_dirs`, and user metadata per R-001.3; never overwrites path of existing record with mismatched slug. |
| `core/browser/types.rs` path normalization | Unit | Windows drive-letter uppercase, trailing separator strip, forward-slash storage, idempotent re-normalization, Unix-path passthrough. |
| `core/browser/types.rs` v2->v3 migration | Unit | Re-keys by canonical path; collapses phantom duplicates; preserves user metadata; correct `created_at`/`updated_at` resolution; `slugs` seeded from original `id`; chained v0->v1->v2->v3. |
| `core/browser/types.rs` lifecycle computation | Unit | `compute_project_state(path, drive_root_exists, last_seen_at, now, threshold, archived_flag)` covers all 4 states + threshold boundaries. |
| `features/browser/registry.rs` load + save v3 | Integration | Roundtrip v3 file to disk; load v2 file and verify migrated v3 written atomically. |
| `commands/browser.rs` | Integration | Project list IPC command returns `state` field; cleanup/archive/relocate IPC commands mutate registry correctly. |
| `src/stores/useBrowserStore.ts` | Unit (Vitest) | State field flows to store; derived getters filter by state (default view hides `Archived`). |
| Sidebar state badge component | Unit (Vitest) | Renders correct icon + tooltip + ARIA label per state; keyboard focusable; color-contrast-compliant. |
| Relocate prompt flow | Unit (Vitest) | Detects slug-intersection match between discovered and offline/stale records; shows prompt only on user action; applies metadata transfer on confirm. |
| End-to-end registry integrity | Integration | Simulated discovery across multiple config dirs with the pathological zombie case (slug directory holding JSONL with mismatched `cwd`) produces zero zombie records. |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests.
- Rust tests use `cargo test -p claudius-core` (project-wide `cargo test -p claudius` crashes on Windows with `STATUS_ENTRYPOINT_NOT_FOUND`).
- Rust test files co-located under `#[cfg(test)] mod tests` blocks following existing convention in `types.rs`/`registry.rs`.
- Frontend test files follow `<name>.spec.ts`, co-located with source.
- Shared test factories for `ProjectRecord`/`ProjectsFile` fixtures go in `crates/claudius-core/src/features/browser/test_fixtures.rs` (new) for Rust and extend `src/test/factories.ts` for frontend.
- Mock external dependencies (filesystem, IPC, Tauri APIs), not internal modules.
- The pathological zombie scenario from the real-world bug MUST be captured as an integration test.

## Out of Scope

- Changing how Claude Code writes session files on disk (read-only contract per ADR-010).
- Automatic cross-drive move detection without user confirmation (US-003 is user-triggered only).
- Renaming or reformatting Claude Code's slug convention itself.
- Writing to `~/.claude/` or any Claude-managed data.
- UI redesign of the sidebar beyond the state badge and cleanup/relocate affordances.
- Implementing a fuzzy "did this project move?" detector beyond the slug-intersection rule.
- Multi-machine project sync (registry remains per-machine).
- Changes to `GroupRecord`, session preview rendering, or the session controller architecture (ADR-014).

## Dependencies

- **ADR-010 (Claude Code Data Integration)** — read-only contract; migration must never mutate `~/.claude/` data.
- **ADR-011 (Claudius User Data Directory)** — `~/.claudius/projects.json` is the migration target; atomic write pattern is reused.
- **Existing `FsProjectSource` and `JsonProjectRegistry`** — the refactor extends these rather than replacing them.
- **`specta`** — new enum `ProjectState` and updated `ProjectRecord` must regenerate TypeScript bindings to `src/types/generated/`.
- **`chrono`** — `last_seen_at` uses existing RFC3339 string convention.
- **`tracing`** — all lifecycle transitions and anomalies logged per logging standards in CLAUDE.md.
- **Frontend stores (`useBrowserStore.ts`)** and **composables (`useContentPanel.ts`)** consume the new state field and slugs vec.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| ADR-010: Claude Code Data Integration | `docs/adr/010-claude-code-data-integration.md` | Read-only contract for `~/.claude/` — scanner can read, registry cannot write. |
| ADR-011: Claudius User Data Directory | `docs/adr/011-claudius-user-data-directory.md` | `~/.claudius/projects.json` ownership, multi-config, migration expectations. |
| Claude Data Schema | `docs/reference/claude-data-schema.md` | JSONL session file format; `cwd` field semantics used by Tier 1 resolution. |
| Coding Standards | `docs/standards.md` | Module boundaries, error handling, logging, IPC, testing conventions. |
| Reference Patterns | `docs/patterns/` | Error enums, traits, Vue components, IPC wrappers, stores. |
| Project & Session Browser spec | `docs/specs/20260308-project-session-browser/` | Current browser architecture this refactor modifies. |
| Schema Migration spec | `docs/specs/20260309-schema-migration/` | Established migration patterns (v0->v1->v2); v2->v3 follows the same shape. |
| Project & Session UX | `docs/ux/project-session-ux.md` | Sidebar UX baseline for state badge and cleanup affordances. |
| Accessibility Standards | `docs/standards/accessibility.md` | ARIA/contrast/keyboard requirements for the new state badge. |
| ADR-014: Session Controller Architecture | `docs/adr/014-session-controller-architecture.md` | Downstream consumer — session listing semantics change; controllers query by canonical path. |
| CLAUDE.md | `CLAUDE.md` | Tech stack, commit scopes, logging + DI + error conventions. |
| `scanner.rs` | `crates/claudius-core/src/features/browser/scanner.rs` | 3-tier resolution, dedup by canonical `projects/` dir, `list_sessions`. |
| `registry.rs` | `crates/claudius-core/src/features/browser/registry.rs` | `JsonProjectRegistry`, `merge_discoveries`, existing atomic-write pattern. |
| `types.rs` | `crates/claudius-core/src/core/browser/types.rs` | `ProjectsFile`, `ProjectRecord`, `ConfigDirRecord`, migration functions. |
| `commands/browser.rs` | `src-tauri/src/commands/browser.rs` | IPC surface updates for state, cleanup, relocate. |
| Session 8 memory notes | `C:\Users\example\.claude\projects\C--Development-claudius\memory\MEMORY.md` | Background on browser architecture and Windows test crate quirk. |

## Open Questions

_All OQs resolved at spec creation time (2026-04-14). Kept here for traceability._

- [x] **Canonical path normalization on Windows:** store **forward-slash normalized** (e.g., `C:/Development/claudius`) as the registry key for serialization stability; keep a separate `display_path` field in native form for UI rendering.
- [x] **Stale threshold default:** **30 days**, hardcoded initially. Move to app settings in a follow-up if needed.
- [x] **Slug-encoding re-derivation:** **exact string re-encoding** — apply our own `path_to_slug` to the JSONL `cwd` and compare string-equal to the directory slug. Document equivalence-class edge cases (spaces collapsed to hyphens, multi-hyphen names) in code comments.
- [x] **`Offline` -> `Stale` promotion:** `Offline` never auto-promotes. When the drive remounts and the path is still absent, the stale timer begins from the remount discovery.
- [x] **Migration review modal:** **silent migration + structured log entry**. No modal. Users can inspect `~/.claudius/logs/` if they want forensic detail.
- [x] **Archived project retention:** **keep forever**. Users explicitly delete via the cleanup UI; no automatic hard-delete.
- [x] **Session-UUID dedup tiebreaker:** prefer **default config dir** (`~/.claude/`) over isolated, even when the isolated copy has newer `modified_at`. Rationale: the default dir is the canonical source; isolated dirs are per-account views that replicate default content.

## Review

_Not yet reviewed. Run `/spec-review <feature>` to analyze this document against the codebase._
