# Design: Skeleton Fixes (Workspace Split + Launch Verification)

## Technical Overview

This spec addresses two blockers in the runnable skeleton:

1. **`cargo test` DLL crash** -- Fixed by splitting into a Cargo workspace so `core/` and `shared/` compile and test without Tauri's native WebView2 dependency.
2. **Visual verification** -- Run `cargo tauri dev` and `cargo tauri build` to confirm the app works end-to-end.

The workspace split is a structural change that moves ~42 Rust source files into a new `claudius-core` crate. The Tauri crate (`src-tauri/`) becomes a thin shell: `main.rs`, `lib.rs`, `commands/`, and the Tauri builder. Everything else lives in `claudius-core`.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| 20260306-runnable-skeleton | Complete (10/10) | Provides the code being restructured |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Module boundaries, barrel exports |
| Architecture | `docs/architecture.md` | Core/features/shared boundary |
| Current Cargo.toml | `src-tauri/Cargo.toml` | Deps to partition |

## Technical Approach

### Section 1: Cargo Workspace Structure

**Before:**
```
claudius/
  src-tauri/
    Cargo.toml          # single crate with everything
    src/
      lib.rs            # pub mod core; pub mod shared; pub mod commands;
      main.rs
      core/             # 42 files, 12 subsystems
      shared/           # 2 files (id types)
      commands/         # 4 files (greet, db_test, error, mod)
```

**After:**
```
claudius/
  Cargo.toml              # [workspace] root -- members only, no [package]
  crates/
    claudius-core/
      Cargo.toml          # non-Tauri deps only
      src/
        lib.rs            # pub mod core; pub mod shared; + barrel re-exports
        core/             # moved from src-tauri/src/core/
        shared/           # moved from src-tauri/src/shared/
  src-tauri/
    Cargo.toml            # depends on claudius-core, keeps Tauri deps
    src/
      lib.rs              # pub mod commands; use claudius_core; pub fn run()
      main.rs             # unchanged
      commands/           # stays here (uses tauri::command)
```

### Section 2: Workspace Root Cargo.toml

A new `Cargo.toml` at the repo root defines the workspace:

```toml
[workspace]
members = [
    "crates/claudius-core",
    "src-tauri",
]
resolver = "2"
```

No `[package]` section -- this is a virtual workspace manifest. The `resolver = "2"` is required for edition 2021 workspaces.

### Section 3: claudius-core Crate

**`crates/claudius-core/Cargo.toml`:**

Contains only the deps that `core/` and `shared/` actually use. Based on analysis of all `use` statements in core/:

```toml
[package]
name = "claudius-core"
version = "0.1.0"
edition = "2021"
description = "Core traits, types, and errors for Claudius"

[dependencies]
async-trait = "0.1"
chrono = { version = "0.4", features = ["serde"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
specta = { version = "=2.0.0-rc.22", features = ["derive", "chrono", "serde_json", "uuid"] }
thiserror = "2"
tokio = { version = "1", features = ["sync"] }
uuid = { version = "1", features = ["v4", "serde"] }
```

No `tauri`, `tauri-specta`, `tauri-build`, or `rusqlite`. These stay in the Tauri crate.

No `[lib]` crate-type override needed -- defaults to `["lib"]` which produces only `rlib`, avoiding the DLL linkage problem entirely.

**`crates/claudius-core/src/lib.rs`:**

```rust
#![deny(unsafe_code)]

pub mod core;
pub mod shared;

// Re-export barrels for convenience
pub use core::*;
pub use shared::*;
```

The `core/` and `shared/` directories are moved here verbatim. All internal `use crate::core::` and `use crate::shared::` paths remain valid because they resolve against `claudius-core`'s crate root.

### Section 4: Updated Tauri Crate

**`src-tauri/Cargo.toml` changes:**

- Remove deps that moved to `claudius-core` (async-trait, chrono, thiserror, tokio, uuid)
- Keep: `tauri`, `tauri-specta`, `rusqlite`, `serde`, `serde_json`, `specta` (needed by commands/error.rs)
- Add: `claudius-core = { path = "../crates/claudius-core" }`

```toml
[package]
name = "claudius"
version = "0.1.0"
edition = "2021"
description = "AI-powered coding assistant"

[lib]
name = "claudius"
crate-type = ["staticlib", "cdylib", "rlib"]

[features]
default = []
telemetry = []

[dependencies]
claudius-core = { path = "../crates/claudius-core" }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
specta = { version = "=2.0.0-rc.22", features = ["derive", "chrono", "serde_json", "uuid"] }
tauri = { version = "2", features = [] }
tauri-specta = { version = "=2.0.0-rc.21", features = ["derive", "typescript"] }
rusqlite = { version = "0.38", features = ["bundled"] }

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dev-dependencies]
specta-typescript = "0.0.9"
```

**`src-tauri/src/lib.rs` changes:**

Remove `pub mod core;` and `pub mod shared;`. The Tauri crate no longer owns these modules. If any command code needs core types, it imports via `claudius_core::`.

```rust
#![deny(unsafe_code)]

pub mod commands;

// Re-export core for downstream convenience
pub use claudius_core;

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::greet::greet,
            commands::db_test::test_sqlite,
        ])
        .run(tauri::generate_context!())
        .expect("error running claudius");
}
```

### Section 5: Import Path Updates

The `core/` and `shared/` modules use `use crate::core::` and `use crate::shared::` internally. After the move to `claudius-core`, `crate` resolves to `claudius_core`, so **these paths remain valid without changes**. This is the key insight -- moving both modules together preserves all internal references.

The only paths that need updating are in `commands/` if any command imports from `crate::core` or `crate::shared`. Current analysis shows commands only use `super::error::CommandError` -- no core/shared imports. So **zero import path changes are expected**.

### Section 6: Test Strategy

After the split:

- **`cargo test -p claudius-core`**: Runs all 18 core/shared tests. These compile as pure Rust with no native DLL dependencies. This is the primary test target.
- **`cargo test -p claudius`**: Runs the 4 command-layer tests (2 CommandError serialization + 1 SQLite + 1 specta export). These may still hit the DLL issue since the Tauri crate still links WebView2. If so, options:
  - Move `CommandError` tests to `claudius-core` (CommandError only uses serde/specta, no Tauri)
  - Move `run_sqlite_test()` and its test to `claudius-core` (rusqlite would need to be a dep there, but that's clean)
  - Keep the specta export test as `#[ignore]` with a comment (it requires Tauri runtime)
  - Accept that `cargo test -p claudius` is run via `cargo tauri test` or skipped in CI
- **`cargo test --workspace`**: Ideally passes. If `claudius` tests still crash, document `cargo test -p claudius-core` as the standard test command.

### Section 7: Visual Launch Verification

After the workspace split compiles:

1. Run `cargo tauri dev` -- verify window appears with:
   - "Claudius Skeleton" heading
   - Greet input + button -> shows "Hello from Claudius, {name}!"
   - SQLite test button -> shows "claudius"
   - xterm.js terminal with welcome message
2. Run `cargo tauri build` -- verify:
   - Build completes producing `.exe` in `src-tauri/target/release/bundle/`
   - The built binary launches and works identically

### Section 8: Commands Module -- Potential Relocations

`CommandError` (`commands/error.rs`) only depends on `serde` and `specta` -- no Tauri imports. It could move to `claudius-core` to keep its tests running without the DLL issue. However, semantically it belongs with the command layer (it's the IPC boundary error type). Decision: **move it only if the Tauri crate tests crash**. Try the split first, see what happens.

Similarly, `run_sqlite_test()` in `db_test.rs` is a standalone function with no Tauri dependency -- just rusqlite. It could move to `claudius-core` with a `rusqlite` dev-dependency. Same decision: move only if needed.

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `.gitignore` | Modify | Add `target/` for workspace-level build output |
| `Cargo.toml` (repo root) | Create | Workspace manifest with members list |
| `crates/claudius-core/Cargo.toml` | Create | Core crate manifest, non-Tauri deps only |
| `crates/claudius-core/src/lib.rs` | Create | Crate root, declares core + shared modules |
| `crates/claudius-core/src/core/` | Move | All 42 files from `src-tauri/src/core/` |
| `crates/claudius-core/src/shared/` | Move | All 2 files from `src-tauri/src/shared/` |
| `src-tauri/Cargo.toml` | Modify | Remove moved deps, add claudius-core dependency |
| `src-tauri/src/lib.rs` | Modify | Remove `pub mod core; pub mod shared;`, add `pub use claudius_core;` |
| `src-tauri/src/core/` | Delete | Moved to claudius-core |
| `src-tauri/src/shared/` | Delete | Moved to claudius-core |

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Fix approach | Cargo workspace split | Feature-gating tauri, `--no-default-features` | Cleanest separation; aligns with project growth; standard Rust pattern |
| 2 | Core crate location | `crates/claudius-core/` | `core/`, `libs/claudius-core/` | `crates/` is Rust convention for workspace members |
| 3 | Import path strategy | Move core+shared together (no path changes) | Update all paths to `claudius_core::` | Zero-diff on 42 source files; `crate::` resolves correctly in new crate |
| 4 | CommandError location | Keep in Tauri crate, move if tests crash | Always move to core | Semantically it's an IPC boundary type; avoid premature moves |
| 5 | Workspace resolver | `resolver = "2"` | Default | Required for edition 2021 workspace members |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Tauri crate tests still crash after split | Medium | Medium | Move testable code (CommandError, sqlite test) to claudius-core; document `cargo test -p claudius-core` as primary |
| `cargo tauri dev` doesn't find workspace member | Medium | Low | Tauri CLI supports workspaces; verify with `--manifest-path` if needed |
| specta version conflict across workspace | High | Low | Both crates pin the same specta version; workspace dep unification handles it |
| `cargo tauri build` fails with workspace | Medium | Low | Tauri v2 supports Cargo workspaces natively |

## Review

Founder review completed. 2 findings applied (F-001: .gitignore target/, F-002: manual vs automated verification split). 2 advisory findings noted (Cargo.lock policy, glob re-exports).
