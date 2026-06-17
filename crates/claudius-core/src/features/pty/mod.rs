//! PTY feature: concrete ConPTY implementation of the `core/pty` contracts.
//!
//! Implements the embedded-terminal backend on upstream `portable-pty`:
//! the `PaneRegistry` (the `PtyManager` implementation and pane bookkeeping
//! table), the per-pane `PtySession` spawn/teardown engine, the output
//! coalescer, the Job Object FFI wrapper for process-tree kill, and the
//! `claude` command assembly that consumes `shared/claude_launch`.
//!
//! # Layout
//!
//! | File            | Contents                                            |
//! |-----------------|-----------------------------------------------------|
//! | `registry.rs`   | `PaneRegistry` (implements `PtyManager`) + bookkeeping |
//! | `session.rs`    | `PtySession`: spawn engine, threads, teardown       |
//! | `coalescer.rs`  | Coalescer loop, tuning constants                    |
//! | `job_object.rs` | Job Object FFI wrapper (`KILL_ON_JOB_CLOSE`)        |
//! | `launch.rs`     | `claude` CommandBuilder assembly                    |

pub mod coalescer;
pub mod job_object;
pub mod launch;
pub mod registry;
pub mod session;

pub use coalescer::{
    run_coalescer, CoalesceConfig, CoalesceStats, COALESCE_MAX_BYTES, COALESCE_WINDOW,
};
pub use job_object::JobObject;
pub use launch::{build_claude_command, ENV_CLAUDE_CODE_NO_FLICKER};
pub use registry::PaneRegistry;
pub use session::PtySession;
