# Tasks: Skeleton Fixes (Workspace Split + Launch Verification)

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Workspace Split

### T-001: Create workspace root Cargo.toml and claudius-core crate scaffold
- **Status:** [x]
- **Files:**
  - `Cargo.toml` (create -- workspace root)
  - `crates/claudius-core/Cargo.toml` (create)
  - `crates/claudius-core/src/lib.rs` (create)
  - `.gitignore` (modify -- add `target/`)
- **Requirements:** R-001.1, R-001.2
- **Effort:** S
- **Details:** Create a virtual workspace manifest at the repo root with `members = ["crates/claudius-core", "src-tauri"]` and `resolver = "2"`. Create `crates/claudius-core/Cargo.toml` with the non-Tauri deps: `async-trait`, `chrono` (serde), `serde` (derive), `serde_json`, `specta` (=2.0.0-rc.22, derive+chrono+serde_json+uuid), `thiserror 2`, `tokio` (sync), `uuid` (v4+serde). Create `lib.rs` with `#![deny(unsafe_code)]`, `pub mod core;`, `pub mod shared;`. No `[lib]` crate-type override (defaults to `["lib"]`). Also add `target/` to the repo root `.gitignore` -- with a workspace root `Cargo.toml`, Cargo places the unified target directory at `./target/` instead of `./src-tauri/target/`.
- **Done when:** `cargo check -p claudius-core` fails only because `core/` and `shared/` dirs don't exist yet. `.gitignore` includes `target/`.
- **Depends on:** None

### T-002: Move core/ and shared/ modules to claudius-core
- **Status:** [x]
- **Files:**
  - `crates/claudius-core/src/core/` (move from `src-tauri/src/core/`)
  - `crates/claudius-core/src/shared/` (move from `src-tauri/src/shared/`)
  - `src-tauri/src/core/` (delete after move)
  - `src-tauri/src/shared/` (delete after move)
- **Requirements:** R-001.2, R-001.6
- **Effort:** M
- **Details:** Move the entire `src-tauri/src/core/` directory (12 submodules, ~42 files) and `src-tauri/src/shared/` directory (2 files) to `crates/claudius-core/src/`. All internal `use crate::core::` and `use crate::shared::` paths remain valid because `crate` now resolves to `claudius-core`. Delete the original directories from `src-tauri/src/`. Verify with `cargo check -p claudius-core`.
- **Done when:** `cargo check -p claudius-core` passes clean. All 18 core/shared tests are in the new crate.
- **Depends on:** T-001

### T-003: Update src-tauri Cargo.toml and lib.rs to depend on claudius-core
- **Status:** [x]
- **Files:**
  - `src-tauri/Cargo.toml` (modify)
  - `src-tauri/src/lib.rs` (modify)
- **Requirements:** R-001.1, R-001.6, R-001.7
- **Effort:** S
- **Details:** In `src-tauri/Cargo.toml`: add `claudius-core = { path = "../crates/claudius-core" }` to `[dependencies]`. Remove deps that moved to claudius-core (async-trait, chrono, thiserror, tokio, uuid) -- keep serde, serde_json, specta (used by commands/error.rs), tauri, tauri-specta, rusqlite. In `src-tauri/src/lib.rs`: remove `pub mod core;` and `pub mod shared;`, add `pub use claudius_core;`. If any command code references `crate::core` or `crate::shared`, update to `claudius_core::core` or `claudius_core::shared`. Current analysis shows no such imports exist in commands/.
- **Done when:** `cargo check --workspace` passes. `cargo clippy --workspace` passes clean.
- **Depends on:** T-002

### T-004: Verify cargo test passes across workspace
- **Status:** [x]
- **Files:** (no new files -- verification only)
- **Requirements:** R-001.3, R-001.4, R-001.5, R-001.7
- **Effort:** S
- **Details:** Run `cargo test -p claudius-core` -- all 18 core/shared tests should pass without DLL errors. Run `cargo test -p claudius` -- the 4 command-layer tests (2 CommandError, 1 SQLite, 1 specta export). If `cargo test -p claudius` still crashes with STATUS_ENTRYPOINT_NOT_FOUND, apply fallback: move `CommandError` and its tests to `claudius-core` (it only uses serde+specta); move `run_sqlite_test()` and its test to `claudius-core` (add rusqlite as dev-dependency or regular dep); mark the specta export test as `#[ignore]` with a doc comment explaining it requires Tauri runtime. Goal: `cargo test --workspace` passes, or `cargo test -p claudius-core` passes all meaningful tests with `cargo test -p claudius` documented as requiring `cargo tauri test`.
- **Done when:** At least 21 of 22 tests pass via `cargo test`. The test strategy is documented (which command to run, any ignored tests and why).
- **Depends on:** T-003

## Verification

### T-005: Verify builds compile and processes start
- **Status:** [x]
- **Files:** (no new files -- verification only, may fix config issues discovered)
- **Requirements:** R-002.1, R-002.5
- **Effort:** S
- **Details:** Automated build verification (agent-executable). Run `cargo tauri build` and verify it exits 0 and produces an `.exe` in `src-tauri/target/release/bundle/`. Run `cargo tauri dev` and verify the process starts without immediate crash (check exit code / stderr). If either fails, debug and fix -- likely causes are path resolution issues from the workspace restructure, Tauri config not finding the right manifest, icon files missing, or CSP issues. Check that `src-tauri/tauri.conf.json` paths are still correct relative to the workspace root. **Note:** This task verifies compilation and process launch only. Visual verification of the UI is T-006 (manual).
- **Done when:** `cargo tauri build` produces a distributable `.exe`. `cargo tauri dev` starts without crash.
- **Depends on:** T-004

### T-006: Manual visual verification of running app
- **Status:** [x]
- **Files:** (no new files -- manual verification only)
- **Requirements:** R-002.1, R-002.2, R-002.3, R-002.4, R-002.6
- **Effort:** S
- **Details:** **This is a manual task for the user, not an agent.** The user runs `cargo tauri dev` and verifies: (1) A desktop window appears with "Claudius Skeleton" heading, (2) the greet input + button returns "Hello from Claudius, {name}!" from Rust, (3) the SQLite test button returns "claudius", (4) the xterm.js terminal renders with a welcome message. Then the user launches the built binary from T-005 and confirms it works identically to dev mode. Mark complete when the user confirms all integration points work.
- **Done when:** User confirms: window renders, greet IPC works, SQLite returns "claudius", terminal renders, built binary works.
- **Depends on:** T-005

### T-007: Clean up and document
- **Status:** [x]
- **Files:**
  - `src-tauri/src/commands/mod.rs` (modify -- if specta test was ignored, add doc comment)
- **Requirements:** R-001.5
- **Effort:** S
- **Details:** Final cleanup pass. Ensure no stale references to old paths exist. Verify barrel re-exports in `claudius-core` lib.rs are complete. If any tests were marked `#[ignore]`, document why. Verify `cargo clippy --workspace` is clean. Verify directory structure matches the design doc. Remove any leftover empty directories from the move.
- **Done when:** Workspace is clean, all documentation is accurate, no compiler warnings.
- **Depends on:** T-006

---

## Summary

**Total:** 7/7 complete | **In Progress:** 0 | **Skipped:** 0

## Dependency Graph

```
T-001 (Workspace scaffold)
  |
  +---> T-002 (Move core/shared)
          |
          +---> T-003 (Update src-tauri)
                  |
                  +---> T-004 (Verify tests)
                          |
                          +---> T-005 (Verify dev launch)
                                  |
                                  +---> T-006 (Verify build)
                                          |
                                          +---> T-007 (Cleanup)
```

Tasks are sequential -- each depends on the previous. T-001 through T-004 are the structural work. T-005 through T-007 are verification and polish.

## Review

Founder review completed. 2 findings applied (F-001: .gitignore target/, F-002: manual vs automated verification split). 2 advisory findings noted (Cargo.lock policy, glob re-exports).
