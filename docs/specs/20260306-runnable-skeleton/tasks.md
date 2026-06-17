# Tasks: Runnable Skeleton / POC

## Status Legend
- `[ ]` Pending -- not yet started
- `[~]` In Progress -- unclaimed (legacy / no session ID)
- `[~:SESSION_ID]` In Progress -- owned by a parallel session (e.g., `[~:a1b2c3d4]`)
- `[x]` Complete -- done and verified
- `[-]` Skipped -- not needed or deferred

---

## Setup

### T-001: Frontend scaffold and root config files
- **Status:** [x]
- **Files:**
  - `package.json` (create)
  - `index.html` (create)
  - `vite.config.ts` (create)
  - `vitest.config.ts` (create)
  - `tsconfig.json` (create)
  - `tsconfig.node.json` (create)
  - `biome.json` (create)
  - `src/main.ts` (create)
  - `src/App.vue` (create -- minimal placeholder)
  - `src/assets/styles/main.css` (create)
- **Requirements:** R-001.2, R-001.3, R-007.1, R-007.3, R-007.4
- **Effort:** M
- **Details:** Create the frontend project scaffold. `package.json` with Vue 3, @vitejs/plugin-vue, @tauri-apps/api v2, @xterm/xterm, @xterm/addon-fit, pinia, vitest, @vue/test-utils, jsdom, and biome as deps. Vite config with Vue plugin, `@/` path alias, Tauri dev server port 1420. TypeScript strict mode. Biome config for TS/Vue. `src/main.ts` creates and mounts the Vue app. `src/App.vue` renders a simple "Claudius Skeleton" heading. Run `bun install` to verify deps resolve.
- **Done when:** `bun install` succeeds, `bun run dev` starts the Vite dev server (frontend only, no Tauri yet), `bun run build` produces `dist/` output, and TypeScript compiles without errors.
- **Depends on:** None

### T-002: Tauri backend integration and Cargo.toml updates
- **Status:** [x]
- **Files:**
  - `src-tauri/Cargo.toml` (modify)
  - `src-tauri/src/main.rs` (create)
  - `src-tauri/src/lib.rs` (modify)
  - `src-tauri/build.rs` (create)
  - `src-tauri/tauri.conf.json` (create)
- **Requirements:** R-001.1, R-001.4, R-005.1, R-007.5, R-007.6
- **Effort:** L
- **Details:** Add `tauri`, `tauri-build`, `tauri-specta`, `specta-typescript`, and `rusqlite` deps to Cargo.toml while preserving all existing deps. Add `[lib]` section with `crate-type = ["staticlib", "cdylib", "rlib"]`. Create `main.rs` with `fn main() { claudius::run(); }`. Add `pub mod commands;` and `pub fn run()` to `lib.rs` -- the run function builds the Tauri app with command registration. Create `build.rs` with `tauri_build::build()`. Create `tauri.conf.json` with app identifier `dev.claudius.app`, window title "Claudius", dev URL `http://localhost:1420`, and build commands pointing to bun. The existing `pub mod core; pub mod shared;` and `#![deny(unsafe_code)]` in lib.rs must be preserved. **Important:** Verify specta version compatibility -- run `cargo tree -i specta` to confirm the pinned `specta = "=2.0.0-rc.23"` works with `tauri-specta 2.x`. If there is a conflict, update the specta pin to whatever version `tauri-specta` requires.
- **Done when:** `cargo check` passes with all new deps, `cargo test` still passes all existing 18 tests, and `cargo tauri dev` attempts to launch (frontend may not be wired yet but Rust compiles).
- **Depends on:** T-001

## Core Implementation

### T-003: Commands module with CommandError and greet command
- **Status:** [x]
- **Files:**
  - `src-tauri/src/commands/mod.rs` (create)
  - `src-tauri/src/commands/error.rs` (create)
  - `src-tauri/src/commands/greet.rs` (create)
- **Requirements:** R-002.1, R-002.4, R-007.2
- **Effort:** S
- **Details:** Create the commands module following `docs/patterns/ipc-command.rs` and `docs/patterns/rust-error.rs`. `error.rs` defines `CommandError` with `code: String`, `message: String`, `details: Option<serde_json::Value>`, deriving `Debug, Serialize, specta::Type`. `greet.rs` has a `greet(name: String) -> Result<String, CommandError>` command with both `#[tauri::command]` and `#[specta::specta]` annotations. `mod.rs` has barrel re-exports. Register the greet command in `lib.rs::run()` via `tauri::generate_handler!`.
- **Done when:** `cargo check` passes, `cargo test` passes (including a test for CommandError serialization), and the greet command is registered in the Tauri handler.
- **Depends on:** T-002

### T-004: SQLite connectivity proof command
- **Status:** [x]
- **Files:**
  - `src-tauri/src/commands/db_test.rs` (create)
  - `src-tauri/src/commands/mod.rs` (modify -- add pub mod)
  - `src-tauri/src/lib.rs` (modify -- register command)
- **Requirements:** R-003.1, R-003.2, R-003.3
- **Effort:** S
- **Details:** Create `db_test.rs` with a `run_sqlite_test()` standalone function that opens an in-memory SQLite db, creates a `test` table, inserts a row with value "claudius", queries it back, and returns the value. The `test_sqlite` Tauri command calls this function and converts `rusqlite::Error` to `CommandError` with code `INTERNAL_ERROR` (redacted per convention). Include a `#[cfg(test)]` unit test for `run_sqlite_test()`.
- **Done when:** `cargo test` passes including the new SQLite test, and the command is registered in the Tauri handler.
- **Depends on:** T-003

### T-005: IPC layer (errors, invoke, typed wrappers)
- **Status:** [x]
- **Files:**
  - `src/ipc/errors.ts` (create)
  - `src/ipc/invoke.ts` (create)
  - `src/ipc/greet.ts` (create)
  - `src/ipc/db-test.ts` (create)
  - `src/ipc/index.ts` (create)
- **Requirements:** R-002.2, R-002.3, R-007.7
- **Effort:** S
- **Details:** Implement the IPC wrapper layer following `docs/patterns/ipc-wrapper.ts`. `errors.ts` defines `ClaudiusIpcError` class and `mapCommandError()`. `invoke.ts` defines `typedInvoke<T>()` as the single callsite for `@tauri-apps/api/core`'s `invoke()`. `greet.ts` exports `invokeGreet(name: string): Promise<string>`. `db-test.ts` exports `invokeTestSqlite(): Promise<string>`. `index.ts` barrel re-exports everything. No raw `invoke()` calls anywhere else in the codebase.
- **Done when:** TypeScript compiles without errors, and no raw `invoke()` calls exist outside `src/ipc/invoke.ts`.
- **Depends on:** T-001

### T-006: specta type generation pipeline
- **Status:** [x]
- **Files:**
  - `src-tauri/build.rs` (modify -- add specta export)
  - `src/types/generated/bindings.ts` (create -- machine-generated)
  - `src/types/generated/index.ts` (create)
  - `src/types/index.ts` (create)
- **Requirements:** R-002.5, R-007.1
- **Effort:** M
- **Details:** Wire up tauri-specta to export TypeScript bindings from Rust types that derive `specta::Type`. The `CommandError` struct is the primary type to verify. The build.rs script uses `tauri_specta::Builder` to collect commands and export TypeScript via `specta_typescript::Typescript`. Output to `src/types/generated/bindings.ts`. Create barrel exports at `src/types/generated/index.ts` and `src/types/index.ts`. Verify that `CommandError` appears as a TypeScript interface in the generated file.
- **Done when:** Running the type export produces `src/types/generated/bindings.ts` with `CommandError` interface, and the frontend can import from `@/types/generated`.
- **Depends on:** T-003

## Integration

### T-007: Vue skeleton UI with IPC integration
- **Status:** [x]
- **Files:**
  - `src/App.vue` (modify -- add greet + SQLite demo)
- **Requirements:** R-001.2, R-002.3, R-003.1
- **Effort:** S
- **Details:** Update `App.vue` to render the skeleton demo: a heading "Claudius Skeleton", an input field + button that calls `invokeGreet()` and displays the result, and a button that calls `invokeTestSqlite()` and displays the SQLite result. Follow `docs/patterns/vue-component.vue` for script setup ordering and BEM CSS. Use `<script setup lang="ts">`, proper import ordering (Vue -> external -> internal -> types).
- **Done when:** `cargo tauri dev` launches the app, the greet button returns a response from Rust, and the SQLite button returns "claudius" from the in-memory database.
- **Depends on:** T-002, T-005

### T-008: xterm.js terminal component with isWrapped copy fix
- **Status:** [x]
- **Files:**
  - `src/utils/terminal.ts` (create)
  - `src/components/base/BaseTerminal.vue` (create)
  - `src/App.vue` (modify -- add terminal section)
- **Requirements:** R-004.1, R-004.2, R-004.3, R-004.4
- **Effort:** M
- **Details:** Create the `isWrapped` copy-fix utility in `src/utils/terminal.ts`. The function `getSelectionWithCorrectNewlines(terminal: Terminal): string` reads the terminal's active buffer within the selection range, iterates buffer lines, and joins lines where `isWrapped` is `true` (soft wraps) while inserting `\n` only where `isWrapped` is `false` (real newlines). Create `BaseTerminal.vue` following the component pattern: creates `Terminal` in `onMounted`, attaches `FitAddon`, registers a `copy` event handler that uses the utility, and cleans up in `onUnmounted`. Add a ResizeObserver for responsive fit. Add the terminal to `App.vue` in a dedicated section. The terminal should display a welcome message on mount (write directly, no PTY needed for POC).
- **Done when:** The terminal renders in the app, resizes with the window, and the copy handler correctly strips soft-wrap newlines. The utility function is importable independently of the component.
- **Depends on:** T-001

## Testing

### T-009: Frontend test baseline
- **Status:** [x]
- **Files:**
  - `src/utils/terminal.spec.ts` (create)
  - `src/__tests__/setup.ts` (create -- if needed for vitest global setup)
- **Requirements:** R-006.2, R-006.3
- **Effort:** S
- **Details:** Create unit tests for the `isWrapped` copy-fix utility. Test cases: (1) single unwrapped line returns the line content, (2) multiple unwrapped lines preserve newlines between them, (3) wrapped lines are joined without newlines, (4) mixed wrapped and unwrapped lines produce correct output, (5) empty selection returns empty string. Mock xterm Terminal's buffer API as needed. Verify `bun test` passes.
- **Done when:** `bun test` passes with all terminal utility tests green.
- **Depends on:** T-008

## Validation

### T-010: End-to-end validation and build test
- **Status:** [x]
- **Files:** (no new files -- validation of existing)
- **Requirements:** R-001.1, R-005.1, R-005.2, R-006.1, R-007.1
- **Effort:** S
- **Details:** Final validation pass. Run `cargo test` (all existing + new tests pass). Run `bun test` (frontend tests pass). Run `cargo tauri dev` (app launches, greet works, SQLite works, terminal renders). Run `cargo tauri build` (produces distributable binary). Verify directory structure matches `docs/standards.md` Section 1. Verify no raw `invoke()` calls outside `src/ipc/invoke.ts`. Verify all barrel exports are in place. Check `cargo clippy` is clean.
- **Done when:** All tests pass, both dev and build modes work, directory structure matches conventions, and clippy is clean.
- **Depends on:** T-007, T-008, T-009

---

## Summary

**Total:** 10/10 complete | **In Progress:** 0 | **Skipped:** 0

## Dependency Graph

```
T-001 (Frontend scaffold)
  |
  +---> T-002 (Tauri backend) ---> T-003 (Commands) ---> T-004 (SQLite)
  |                                      |
  |                                      +---> T-006 (specta types)
  |
  +---> T-005 (IPC layer) ----+
  |                            +---> T-007 (Vue UI integration)
  +---> T-008 (xterm.js) ----+---> T-009 (Frontend tests)
                               |
                               +---> T-010 (End-to-end validation)
```

Tasks T-001 is the starting point. T-005 and T-008 can run in parallel after T-001. T-003 and T-004 are sequential. T-007 requires both T-002 (Tauri running) and T-005 (IPC wrappers). T-010 is the final gate.

## Review

Founder review completed during spec creation. No open issues.
