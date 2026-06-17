//! Startup domain: loading activity types and errors.
//!
//! The startup domain provides types for tracking named activities during
//! app initialization. Feature modules register activities, and the
//! `StartupOrchestrator` (in `features/startup/`) manages their lifecycle.

pub mod error;
pub mod types;

// Barrel re-exports
pub use error::{Result, StartupError};
pub use types::{ActivityStatus, LoadingActivity, StartupComplete};
