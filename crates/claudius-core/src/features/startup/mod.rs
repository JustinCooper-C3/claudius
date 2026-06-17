//! Feature implementation: startup orchestration.
//!
//! Contains the `StartupOrchestrator` and its `StartupEmitter` trait
//! for managing loading activity lifecycle during app initialization.

pub mod orchestrator;

// Barrel re-exports
pub use orchestrator::{StartupEmitter, StartupOrchestrator};
