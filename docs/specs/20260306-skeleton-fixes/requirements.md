# Feature: Skeleton Fixes (Workspace Split + Launch Verification)

## Overview

The runnable skeleton (10/10 tasks complete) compiles and passes `cargo check` / `cargo clippy`, but has two blockers preventing actual use: `cargo test` crashes at DLL load time on Windows 11 (`STATUS_ENTRYPOINT_NOT_FOUND` / 0xC0000139), and the app has not yet been visually verified in a running window. This spec fixes both.

The test crash is a Windows PE loader issue, not a code bug. The Tauri crate's `crate-type = ["staticlib", "cdylib", "rlib"]` links native WebView2 DLLs into the test binary, which then fails to resolve an entry point at runtime. The fix is a Cargo workspace split: extract `core/` and `shared/` into a `claudius-core` crate with zero Tauri dependency, so tests run cleanly.

## Glossary

| Term | Definition |
|------|------------|
| Workspace split | Restructuring a single Cargo crate into a Cargo workspace with multiple member crates |
| STATUS_ENTRYPOINT_NOT_FOUND | Windows PE loader error (0xC0000139) when a DLL export expected by the binary is missing at load time |
| claudius-core | New crate containing `core/` and `shared/` modules -- no Tauri dependency |

## User Stories

### US-001: Cargo test runs successfully
**As a** developer working on Claudius,
**I want** `cargo test` to run all 22 tests successfully on Windows 11,
**So that** the CI green bar is established and I can validate code changes with confidence.

**Acceptance Criteria:**
- [ ] R-001.1: A Cargo workspace exists with `claudius-core` (library) and `claudius` (Tauri app) as members
- [ ] R-001.2: `claudius-core` contains `core/` and `shared/` modules with zero Tauri dependency
- [ ] R-001.3: `cargo test -p claudius-core` passes all core/shared tests (18 existing) without DLL errors
- [ ] R-001.4: `cargo test -p claudius` passes all command-layer tests (4 existing) -- or these are skipped/relocated if they still hit the DLL issue
- [ ] R-001.5: `cargo test --workspace` passes (or `cargo test -p claudius-core` is the documented test command if the Tauri crate tests remain unfixable without a running WebView2 runtime)
- [ ] R-001.6: All existing `use crate::core::` and `use crate::shared::` paths compile correctly after the split
- [ ] R-001.7: `cargo check --workspace` and `cargo clippy --workspace` pass clean

### US-002: Visual launch and build verification
**As a** developer working on Claudius,
**I want** to see the Claudius skeleton running in a desktop window and produce a distributable binary,
**So that** I can verify all integration points (IPC, SQLite, xterm.js) work end-to-end.

**Acceptance Criteria:**
- [ ] R-002.1: `cargo tauri dev` launches a window with the Vue 3 frontend rendered
- [ ] R-002.2: The greet IPC round-trip works -- typing a name and clicking the button shows a response from Rust
- [ ] R-002.3: The SQLite test button works -- clicking it returns "claudius" from the in-memory database
- [ ] R-002.4: The xterm.js terminal renders with the welcome message
- [ ] R-002.5: `cargo tauri build` produces a distributable binary (`.exe` on Windows)
- [ ] R-002.6: The built binary launches and functions identically to dev mode

## Out of Scope

- Implementing any real domain features
- CI/CD pipeline setup (GitHub Actions, etc.)
- Cross-platform testing (Linux, macOS) -- Windows 11 only for now
- Restructuring the commands module (stays in the Tauri crate)
- Database migrations or persistent schema

## Dependencies

- Runnable skeleton spec complete (20260306-runnable-skeleton, 10/10)
- Rust toolchain installed (`rustup`, `cargo`, `cargo-tauri`)
- Bun installed for frontend

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Module boundaries, barrel exports |
| Architecture | `docs/architecture.md` | Core vs features boundary |
| Current Cargo.toml | `src-tauri/Cargo.toml` | Deps to split between crates |
| Current lib.rs | `src-tauri/src/lib.rs` | Module declarations to update |
| Core barrel | `src-tauri/src/core/mod.rs` | 12 subsystem modules to move |
| Shared barrel | `src-tauri/src/shared/mod.rs` | ID types to move |
| Runnable skeleton spec | `specs/20260306-runnable-skeleton/` | Prior spec this fixes |

## Open Questions

None -- the workspace split approach is the clear winner. It aligns with the project's growth direction, preserves the core-never-imports-features boundary, and is the standard Rust solution for this class of problem.

## Review

Founder review completed. 2 findings applied (F-001: .gitignore target/, F-002: manual vs automated verification split). 2 advisory findings noted (Cargo.lock policy, glob re-exports).
