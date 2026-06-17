//! Types for the startup loading activity system.
//!
//! These types are transient — used only during app startup to report
//! progress to the frontend loading screen. Nothing is persisted.

use serde::{Deserialize, Serialize};
use specta::Type;

/// Identifies a loading activity's current status.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ActivityStatus {
    Pending,
    Running,
    Completed,
    Failed,
}

/// A single startup activity with progress reporting.
///
/// Emitted via Tauri events for frontend consumption. Each event carries
/// the full object (not a diff) so the frontend can simply replace its copy.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct LoadingActivity {
    /// Unique slug identifier (e.g., "discover-projects").
    pub id: String,
    /// Human-readable label (e.g., "Discovering projects...").
    pub label: String,
    /// Current status.
    pub status: ActivityStatus,
    /// Optional progress detail (e.g., "47 found").
    pub detail: Option<String>,
}

/// Payload for the `claudius:startup:complete` event.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct StartupComplete {
    /// Total number of activities that were registered.
    pub total_activities: usize,
    /// Number that completed successfully.
    pub completed: usize,
    /// Number that failed (but didn't block startup).
    pub failed: usize,
}
