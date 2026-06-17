# Design: Runnable Skeleton / POC

## Technical Overview

This spec scaffolds the Tauri v2 desktop application around the existing Rust core skeleton (42 source files across 9 subsystems in `src-tauri/src/core/` and `src-tauri/src/shared/`). The skeleton adds four layers:

1. **Tauri integration** -- `main.rs`, `build.rs`, `tauri.conf.json`, and the `commands/` module that bridges Rust to the frontend
2. **Vue 3 frontend** -- `package.json`, Vite config, App.vue, and a minimal component calling Rust via IPC
3. **xterm.js proof** -- Terminal component with the `isWrapped` copy fix that motivated Claudius
4. **SQLite proof** -- rusqlite connectivity test exposed as a Tauri command

Nothing in the existing `core/` or `shared/` modules is modified. New code is added alongside the existing skeleton.

## Prerequisites

| Spec | Status | Why Required |
|------|--------|--------------|
| 20260306-standards-conventions | Complete (13/13) | Defines all conventions this skeleton must follow |
| 20260306-architecture-goals | Complete (15/15) | Provides the core skeleton this builds on top of |

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Directory layout, naming, patterns |
| Architecture | `docs/architecture.md` | Module boundaries, trait inventory |
| Pattern: IPC Command | `docs/patterns/ipc-command.rs` | Command structure, CommandError |
| Pattern: IPC Wrapper | `docs/patterns/ipc-wrapper.ts` | typedInvoke, error mapping |
| Pattern: Vue Component | `docs/patterns/vue-component.vue` | Script setup, BEM, ordering |
| Pattern: Rust Error | `docs/patterns/rust-error.rs` | CommandError, From impl |
| Existing Cargo.toml | `src-tauri/Cargo.toml` | Deps to preserve |
| Existing lib.rs | `src-tauri/src/lib.rs` | Module declarations to extend |

## Technical Approach

### Section 1: Tauri Backend Integration

**Entry point (`main.rs`):**

The existing `lib.rs` declares `pub mod core` and `pub mod shared`. We add `main.rs` as the Tauri app entry point. It initializes the Tauri runtime, registers commands, and starts the event loop. No composition root (`app.rs`) yet -- that comes with the first real feature that needs DI.

```rust
// src-tauri/src/main.rs
#![deny(unsafe_code)]

fn main() {
    claudius::run();
}
```

The actual Tauri builder logic lives in `lib.rs` via a `pub fn run()` function. This is the Tauri v2 convention -- it keeps `main.rs` minimal and allows integration tests to call `run()` or build the app programmatically.

```rust
// Added to lib.rs
pub mod commands;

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

**Cargo.toml changes:**

Add `tauri`, `tauri-build`, `tauri-specta`, `specta-typescript`, and `rusqlite` while preserving all existing deps. The `tauri` dep needs the correct features for v2. Key additions:

```toml
[dependencies]
tauri = { version = "2", features = [] }
tauri-specta = { version = "=2.0.0-rc.21", features = ["derive", "typescript"] }
rusqlite = { version = "0.38", features = ["bundled"] }
# ... all existing deps preserved

[build-dependencies]
tauri-build = { version = "2", features = [] }
specta-typescript = "0.0.10"

[lib]
name = "claudius"
crate-type = ["staticlib", "cdylib", "rlib"]
```

The `rlib` crate type is needed so `cargo test` can still link the library. The `staticlib` and `cdylib` types are required by Tauri.

**Version compatibility note:** The existing `specta = "=2.0.0-rc.23"` pin must be compatible with `tauri-specta` and `specta-typescript` versions. If there is a conflict during `cargo check`, update the specta pin to the version that `tauri-specta 2.x` requires. Run `cargo tree -i specta` after adding deps to verify alignment.

**Build script (`build.rs`):**

Handles both Tauri build steps and specta type generation.

```rust
// src-tauri/build.rs
fn main() {
    tauri_build::build();
}
```

Specta type export is set up but initially generates to `src/types/generated/` only when explicitly run. The type generation is wired through specta's `ts::export` module and produces TypeScript interfaces from any Rust struct deriving `specta::Type`. For the skeleton, the only IPC types are `CommandError` and the greet/sqlite response types.

**Commands module:**

New `src-tauri/src/commands/` directory with:
- `mod.rs` -- barrel exports
- `error.rs` -- `CommandError` struct (from pattern)
- `greet.rs` -- hello-world IPC proof
- `db_test.rs` -- SQLite connectivity proof

The greet command is intentionally trivial:

```rust
#[tauri::command]
#[specta::specta]
pub fn greet(name: String) -> Result<String, CommandError> {
    Ok(format!("Hello from Claudius, {}!", name))
}
```

The SQLite test command opens an in-memory database, creates a table, inserts, queries, and returns the result. The DB logic lives in a standalone function so it's unit-testable without Tauri:

```rust
pub fn run_sqlite_test() -> std::result::Result<String, rusqlite::Error> {
    let conn = rusqlite::Connection::open_in_memory()?;
    conn.execute("CREATE TABLE test (id INTEGER PRIMARY KEY, value TEXT NOT NULL)", [])?;
    conn.execute("INSERT INTO test (value) VALUES (?1)", ["claudius"])?;
    let value: String = conn.query_row("SELECT value FROM test WHERE id = 1", [], |row| row.get(0))?;
    Ok(value)
}

#[tauri::command]
#[specta::specta]
pub fn test_sqlite() -> Result<String, CommandError> {
    run_sqlite_test().map_err(|e| CommandError {
        code: "INTERNAL_ERROR".into(),
        message: "SQLite test failed".into(),
        details: None,
    })
}
```

### Section 2: Vue 3 Frontend

**Package setup:**

Root `package.json` with Vue 3, Vite, @tauri-apps/api v2, xterm, @xterm/addon-fit, Pinia, vitest, and Biome.

```json
{
  "name": "claudius",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vue-tsc --noEmit && vite build",
    "test": "vitest run",
    "test:watch": "vitest",
    "lint": "biome check src/",
    "format": "biome format --write src/"
  }
}
```

**Vite config:**

Standard Tauri + Vue setup with `@/` path alias.

```typescript
// vite.config.ts
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'path'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  envPrefix: ['VITE_', 'TAURI_'],
})
```

**TypeScript config:**

Strict mode enabled, path aliases configured, Vue SFC support.

**App entry:**

- `src/main.ts` -- creates Vue app, mounts to `#app`
- `src/App.vue` -- root component, renders the skeleton demo layout
- `index.html` -- Vite entry point with `<div id="app">`

### Section 3: IPC Layer

Following the pattern from `docs/patterns/ipc-wrapper.ts`:

- `src/ipc/errors.ts` -- `ClaudiusIpcError` class and `mapCommandError()`
- `src/ipc/invoke.ts` -- `typedInvoke<T>()` wrapper (the ONLY place `invoke()` is called)
- `src/ipc/greet.ts` -- `invokeGreet(name: string): Promise<string>`
- `src/ipc/db-test.ts` -- `invokeTestSqlite(): Promise<string>`
- `src/ipc/index.ts` -- barrel re-export

### Section 4: xterm.js Terminal with isWrapped Fix

**The problem:** When xterm.js wraps a long line across multiple visual rows, copying the text inserts newline characters at the wrap points. This corrupts code, commands, and any structured text.

**The fix:** xterm.js exposes `isWrapped` on each `IBufferLine`. When `isWrapped` is `true`, the line is a continuation of the previous line (soft wrap). When `false`, it's a real newline. The copy handler reads the buffer selection, joins wrapped lines, and preserves only real newlines.

**Implementation:**

The copy-fix logic lives in a standalone utility function (not buried in a component):

```typescript
// src/utils/terminal.ts
import type { IBufferLine, Terminal } from '@xterm/xterm'

/**
 * Extract selected text from an xterm.js terminal, stripping
 * soft-wrap newlines while preserving real newlines.
 *
 * The isWrapped property on IBufferLine indicates whether a line
 * is a continuation of the previous line (soft wrap from terminal
 * width) vs a genuine newline character in the content.
 *
 * @param terminal - The xterm.js Terminal instance
 * @returns The selection text with correct newlines, or empty string if no selection
 */
export function getSelectionWithCorrectNewlines(terminal: Terminal): string {
  const selection = terminal.select(/* selection range */)
  // ... reads buffer lines, checks isWrapped, joins accordingly
}
```

The Vue component wraps the terminal:

```
src/components/base/BaseTerminal.vue
```

This component:
1. Creates a `Terminal` instance in `onMounted`
2. Attaches the `FitAddon` for responsive resizing
3. Registers a custom `onData` or selection handler that uses the copy-fix utility
4. Cleans up in `onUnmounted`

### Section 5: specta Type Generation

specta v2 generates TypeScript interfaces from Rust structs. For the skeleton, the types crossing the IPC boundary are:

- `CommandError` (code, message, details)
- Response types from greet and SQLite commands (plain strings for now)

The generation is wired through `build.rs`. Output goes to `src/types/generated/`. For the skeleton, we set up the pipeline but the generated types are minimal since greet and sqlite_test return plain `String` / `Result<String, CommandError>`. The `CommandError` type is the important one to verify generation works.

Specta integration with Tauri v2 uses the `tauri-specta` crate which provides the bridge between Tauri's command system and specta's type export:

```toml
[dependencies]
tauri-specta = { version = "=2.0.0-rc.21", features = ["derive", "typescript"] }
```

```rust
// In build.rs or a dedicated type-export binary
use specta_typescript::Typescript;
use tauri_specta::{collect_commands, Builder};

let builder = Builder::<tauri::Wry>::new()
    .commands(collect_commands![
        commands::greet::greet,
        commands::db_test::test_sqlite,
    ]);

builder
    .export(Typescript::default(), "../src/types/generated/bindings.ts")
    .expect("failed to export typescript bindings");
```

### Section 6: Configuration Files

**tauri.conf.json:**

Tauri v2 configuration specifying:
- App identifier: `dev.claudius.app`
- Window title: "Claudius"
- Dev server URL: `http://localhost:1420`
- Build command: `bun run build`
- Dev command: `bun run dev`
- Default window size: 1200x800
- CSP: default Tauri v2 policy

**biome.json:**

Standard Biome config for TypeScript/Vue linting and formatting.

**vitest.config.ts:**

Vitest config with Vue plugin, path aliases matching vite.config.ts, and jsdom environment for component testing.

### Section 7: Test Baseline

**Rust tests:**
- Existing 18 tests in core/ continue to pass
- New test for `run_sqlite_test()` function
- New test for `CommandError` serialization

**Frontend tests:**
- `src/utils/terminal.spec.ts` -- tests the `isWrapped` copy-fix logic
- At least one basic component render test

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| **Rust backend** | | |
| `src-tauri/Cargo.toml` | Modify | Add tauri, tauri-build, tauri-specta, rusqlite deps; add lib crate-types |
| `src-tauri/src/main.rs` | Create | Tauri app entry point (calls lib::run()) |
| `src-tauri/src/lib.rs` | Modify | Add `pub mod commands`, add `pub fn run()` with Tauri builder |
| `src-tauri/build.rs` | Create | Tauri build script + specta type generation |
| `src-tauri/tauri.conf.json` | Create | Tauri v2 app configuration |
| `src-tauri/src/commands/mod.rs` | Create | Barrel exports + command registration |
| `src-tauri/src/commands/error.rs` | Create | CommandError struct with Serialize + Type derives |
| `src-tauri/src/commands/greet.rs` | Create | Hello-world Tauri command |
| `src-tauri/src/commands/db_test.rs` | Create | SQLite connectivity proof command |
| **Frontend** | | |
| `package.json` | Create | Frontend deps (Vue, Tauri API, xterm, vitest, etc.) |
| `index.html` | Create | Vite entry HTML |
| `vite.config.ts` | Create | Vite + Vue plugin, path aliases, Tauri dev server |
| `vitest.config.ts` | Create | Vitest config with Vue and path aliases |
| `tsconfig.json` | Create | TypeScript strict config with path aliases |
| `tsconfig.node.json` | Create | TypeScript config for Vite/Node config files |
| `biome.json` | Create | Biome linting/formatting config |
| `src/main.ts` | Create | Vue app entry point |
| `src/App.vue` | Create | Root component rendering skeleton demo |
| `src/components/base/BaseTerminal.vue` | Create | xterm.js terminal wrapper component |
| `src/ipc/errors.ts` | Create | ClaudiusIpcError, mapCommandError |
| `src/ipc/invoke.ts` | Create | typedInvoke wrapper (only invoke() callsite) |
| `src/ipc/greet.ts` | Create | invokeGreet typed wrapper |
| `src/ipc/db-test.ts` | Create | invokeTestSqlite typed wrapper |
| `src/ipc/index.ts` | Create | Barrel re-export |
| `src/utils/terminal.ts` | Create | isWrapped copy-fix utility function |
| `src/utils/terminal.spec.ts` | Create | Unit tests for copy-fix logic |
| `src/types/generated/bindings.ts` | Create | specta-generated TypeScript types (machine-generated) |
| `src/types/generated/index.ts` | Create | Barrel for generated types |
| `src/types/index.ts` | Create | Types barrel (re-exports generated) |
| `src/assets/styles/main.css` | Create | Minimal global styles |
| **Existing files (unchanged)** | | |
| `src-tauri/src/core/**/*.rs` | Existing | 42 files -- no modifications |
| `src-tauri/src/shared/**/*.rs` | Existing | 2 files -- no modifications |

## Data Model Changes

None. The SQLite connectivity proof uses an in-memory database with a throwaway table. No persistent schema is introduced.

## API Changes

Two new Tauri commands (IPC endpoints):

| Command | Parameters | Returns | Purpose |
|---------|-----------|---------|---------|
| `greet` | `name: String` | `Result<String, CommandError>` | IPC round-trip proof |
| `test_sqlite` | none | `Result<String, CommandError>` | SQLite connectivity proof |

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | Tauri builder location | `lib.rs::run()` | `main.rs` directly | Tauri v2 convention; enables integration test access to the builder |
| 2 | No app.rs yet | Defer composition root | Create stub app.rs | No real DI to wire yet; adding an empty app.rs creates confusion about when to use it |
| 3 | specta via tauri-specta | Use tauri-specta bridge | Manual specta export script | tauri-specta integrates directly with Tauri's command system for seamless type generation |
| 4 | isWrapped fix as utility | Standalone function in `utils/terminal.ts` | Inline in component | Testable in isolation; reusable across any terminal instance |
| 5 | In-memory SQLite for proof | No persistent DB file | File-based DB | Skeleton is validation only; persistent storage comes with real features |
| 6 | Bun as package manager | Bun | pnpm, npm | Fast, good Vite compat, already decided in roadmap OQ-1 |
| 7 | No tracing setup | Console output only | Full tracing-subscriber | Skeleton validates integration, not observability; tracing comes with first real feature |
| 8 | CommandError as plain struct | Serialize + Type derives | Enum-based | Matches the pattern from `docs/patterns/rust-error.rs`; simple, serializable, frontend-friendly |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| specta v2 RC compatibility with tauri-specta | High | Medium | Pin exact versions; test type generation early (T-002) |
| xterm.js `isWrapped` API changes between versions | Medium | Low | Pin xterm version; the property has been stable since v4 |
| Tauri v2 stable vs beta API drift | High | Low | Use latest stable Tauri v2; consult docs for any deprecations |
| Rust toolchain not installed on dev machine | High | Known | First task (T-001) is environment setup |
| bundled SQLite build time on first compile | Low | High | Expected; `rusqlite` bundled feature compiles SQLite from source. Cache after first build. |

## Review

Founder review completed during spec creation. Key findings addressed:
- Confirmed no modifications to existing core skeleton files
- CommandError follows established pattern exactly
- xterm.js isWrapped fix is a standalone testable utility, not buried in a component
- specta integration uses tauri-specta for proper Tauri v2 bridge
