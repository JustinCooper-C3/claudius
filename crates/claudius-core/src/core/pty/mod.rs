//! PTY domain: trait surface, wire types, and errors for embedded terminals.
//!
//! Defines the contracts for spawning interactive `claude` processes inside
//! ConPTY pseudo-consoles, streaming their raw output, and managing pane
//! lifecycle (write, resize, pause/resume flow control, kill). See ADR-016
//! (embedded terminal architecture) and the `20260610-pty-terminal-core`
//! spec for the full design.
//!
//! # Layout
//!
//! | File        | Contents                                    |
//! |-------------|---------------------------------------------|
//! | `traits.rs` | `PtyManager`, `OutputSink`, `ExitNotifier`  |
//! | `types.rs`  | `PaneId`, `SpawnConfig`, `ExitInfo`         |
//! | `error.rs`  | `PtyError`, module `Result<T>` alias        |
//!
//! Concrete implementations live in `features/pty/`. This module has zero
//! Tauri dependency: the `OutputSink` trait is the seam that lets the
//! Channel-backed sink live in src-tauri while everything else stays
//! testable via `cargo test -p claudius-core`.

pub mod error;
pub mod traits;
pub mod types;

pub use error::{PtyError, Result};
pub use traits::{ExitNotifier, OutputSink, PtyManager};
pub use types::{ExitInfo, PaneId, SpawnConfig};
