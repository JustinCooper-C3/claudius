//! Tauri commands and adapter for the startup loading activity system.

use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};
use tracing::instrument;

use claudius_core::core::startup::{LoadingActivity, StartupComplete};
use claudius_core::features::startup::{StartupEmitter, StartupOrchestrator};

use crate::events;

// ---------------------------------------------------------------------------
// TauriEmitter — bridges StartupOrchestrator to Tauri event system
// ---------------------------------------------------------------------------

/// Adapter that implements `StartupEmitter` by emitting Tauri events.
pub struct TauriEmitter {
    handle: AppHandle,
}

impl TauriEmitter {
    pub fn new(handle: AppHandle) -> Self {
        Self { handle }
    }
}

impl StartupEmitter for TauriEmitter {
    fn emit_activity(&self, activity: &LoadingActivity) {
        if let Err(e) = self.handle.emit(events::STARTUP_ACTIVITY_UPDATE, activity) {
            tracing::warn!(error = %e, "failed to emit startup activity update");
        }
    }

    fn emit_complete(&self, summary: &StartupComplete) {
        if let Err(e) = self.handle.emit(events::STARTUP_COMPLETE, summary) {
            tracing::warn!(error = %e, "failed to emit startup complete");
        }
    }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// Get the current state of all registered startup activities.
///
/// Called by the frontend on mount to handle the race condition where
/// events were emitted before the webview was ready.
#[instrument(name = "cmd::get_startup_status", skip(orchestrator))]
#[tauri::command]
#[specta::specta]
pub async fn get_startup_status(
    orchestrator: State<'_, Arc<StartupOrchestrator>>,
) -> Result<Vec<LoadingActivity>, String> {
    Ok(orchestrator.get_all())
}
