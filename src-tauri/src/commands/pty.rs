//! Tauri commands for the PTY domain (embedded terminal panes).
//!
//! Six thin handlers per the pty-terminal-core design Section 9. The
//! signatures below are the pinned IPC contract the terminal-grid spec
//! consumes (`paneId`/`onOutput` camelCase mapping to `pane_id`/`on_output`).
//!
//! Handlers are one-line delegations: extract input -> call the managed
//! `Arc<dyn PtyManager>` -> map `PtyError` to `CommandError` via the
//! `From` impl in claudius-core. Zero business logic lives here.
//!
//! This module also hosts the two Tauri-side adapters over the core traits:
//! [`ChannelSink`] (PTY output -> per-pane binary IPC channel) and
//! [`TauriExitNotifier`] (self-exit -> `claudius:pty:exit` event).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, State};
use tracing::{debug, instrument, warn};

use claudius_core::commands::CommandError;
use claudius_core::core::pty::{
    ExitInfo, ExitNotifier, OutputSink, PaneId, PtyManager, SpawnConfig,
};

use crate::events;

// ---------------------------------------------------------------------------
// ChannelSink — bridges the coalescer to the pane's binary IPC channel
// ---------------------------------------------------------------------------

/// Adapter that implements `OutputSink` by sending coalesced PTY output as
/// raw binary frames over the pane's `tauri::ipc::Channel` (zero base64).
///
/// A send error means the channel is gone (webview navigated, pane component
/// destroyed); it is logged once, the sink remembers the closed state, and
/// every subsequent `send` returns `false` so the reader loop stops cleanly.
struct ChannelSink {
    channel: Channel<InvokeResponseBody>,
    closed: AtomicBool,
}

impl ChannelSink {
    fn new(channel: Channel<InvokeResponseBody>) -> Self {
        Self {
            channel,
            closed: AtomicBool::new(false),
        }
    }
}

impl OutputSink for ChannelSink {
    fn send(&self, chunk: Vec<u8>) -> bool {
        if self.closed.load(Ordering::SeqCst) {
            return false;
        }
        match self.channel.send(InvokeResponseBody::Raw(chunk)) {
            Ok(()) => true,
            Err(e) => {
                self.closed.store(true, Ordering::SeqCst);
                debug!(error = %e, "pty output channel closed; stopping delivery");
                false
            }
        }
    }
}

// ---------------------------------------------------------------------------
// TauriExitNotifier — bridges self-exit detection to the Tauri event system
// ---------------------------------------------------------------------------

/// Adapter that implements `ExitNotifier` by emitting the low-frequency
/// `claudius:pty:exit` event with the `ExitInfo` payload.
///
/// Invoked by the per-pane waiter thread exactly once per pane, only when
/// the child exits on its own (never for `pty_kill` or app shutdown), and
/// strictly after the pane's final output flush. PTY output itself never
/// flows through the event system.
pub struct TauriExitNotifier {
    handle: AppHandle,
}

impl TauriExitNotifier {
    pub fn new(handle: AppHandle) -> Self {
        Self { handle }
    }
}

impl ExitNotifier for TauriExitNotifier {
    fn notify_exit(&self, info: ExitInfo) {
        debug!(pane_id = %info.pane_id, exit_code = ?info.exit_code, "emitting pty exit event");
        if let Err(e) = self.handle.emit(events::PTY_EXIT, &info) {
            warn!(error = %e, pane_id = %info.pane_id, "failed to emit pty exit event");
        }
    }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// Spawn an interactive `claude` process in a new ConPTY pane.
///
/// Frontend binding: `ptySpawn(config: SpawnConfig, onOutput: Channel)`.
#[tauri::command]
#[specta::specta]
#[instrument(
    name = "cmd::pty_spawn",
    skip(config, on_output, pty),
    fields(
        cwd = %config.cwd,
        cols = config.cols,
        rows = config.rows,
        has_config_dir = config.config_dir.is_some(),
        resume = config.resume_session_id.is_some(),
    )
)]
pub async fn pty_spawn(
    config: SpawnConfig,
    on_output: Channel<InvokeResponseBody>,
    pty: State<'_, Arc<dyn PtyManager>>,
) -> Result<PaneId, CommandError> {
    pty.spawn(config, Box::new(ChannelSink::new(on_output)))
        .await
        .map_err(CommandError::from)
}

/// Forward raw input bytes (keystrokes, paste) to the pane's PTY master.
///
/// Frontend binding: `ptyWrite(paneId: string, data: string)`.
#[tauri::command]
#[specta::specta]
#[instrument(name = "cmd::pty_write", skip(data, pty), fields(pane_id = %pane_id))]
pub async fn pty_write(
    pane_id: PaneId,
    data: String,
    pty: State<'_, Arc<dyn PtyManager>>,
) -> Result<(), CommandError> {
    pty.write(&pane_id, data.as_bytes())
        .await
        .map_err(CommandError::from)
}

/// Resize the pane's pseudo-console to `cols` x `rows`.
///
/// Frontend binding: `ptyResize(paneId: string, cols: number, rows: number)`.
#[tauri::command]
#[specta::specta]
#[instrument(name = "cmd::pty_resize", skip(pty), fields(pane_id = %pane_id))]
pub async fn pty_resize(
    pane_id: PaneId,
    cols: u16,
    rows: u16,
    pty: State<'_, Arc<dyn PtyManager>>,
) -> Result<(), CommandError> {
    pty.resize(&pane_id, cols, rows)
        .await
        .map_err(CommandError::from)
}

/// Kill the pane's entire process tree and release its resources.
///
/// Frontend binding: `ptyKill(paneId: string)`.
#[tauri::command]
#[specta::specta]
#[instrument(name = "cmd::pty_kill", skip(pty), fields(pane_id = %pane_id))]
pub async fn pty_kill(
    pane_id: PaneId,
    pty: State<'_, Arc<dyn PtyManager>>,
) -> Result<(), CommandError> {
    pty.kill(&pane_id).await.map_err(CommandError::from)
}

/// Pause output draining for the pane (flow control watermark signal).
///
/// Frontend binding: `ptyPause(paneId: string)`.
#[tauri::command]
#[specta::specta]
#[instrument(name = "cmd::pty_pause", skip(pty), fields(pane_id = %pane_id))]
pub async fn pty_pause(
    pane_id: PaneId,
    pty: State<'_, Arc<dyn PtyManager>>,
) -> Result<(), CommandError> {
    pty.pause(&pane_id).await.map_err(CommandError::from)
}

/// Resume output draining for the pane.
///
/// Frontend binding: `ptyResume(paneId: string)`.
#[tauri::command]
#[specta::specta]
#[instrument(name = "cmd::pty_resume", skip(pty), fields(pane_id = %pane_id))]
pub async fn pty_resume(
    pane_id: PaneId,
    pty: State<'_, Arc<dyn PtyManager>>,
) -> Result<(), CommandError> {
    pty.resume(&pane_id).await.map_err(CommandError::from)
}
