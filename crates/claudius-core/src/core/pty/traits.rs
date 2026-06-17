//! Trait surface for the PTY domain.
//!
//! [`PtyManager`] is the dyn-dispatched manager held as Tauri managed state
//! (`Arc<dyn PtyManager>`), hence `#[async_trait]` per the async_trait
//! policy. [`OutputSink`] and [`ExitNotifier`] are sync traits: they are
//! invoked from dedicated OS reader/waiter threads, never awaited.
//!
//! This module imports only std, async-trait, and sibling pty modules:
//! zero Tauri. The Channel-backed `OutputSink` implementation lives in
//! src-tauri.

use async_trait::async_trait;

use crate::core::pty::error::Result;
use crate::core::pty::types::{ExitInfo, PaneId, SpawnConfig};

/// Manages the lifecycle of terminal panes: spawn, input, resize, flow
/// control, and teardown.
///
/// The concrete implementation (`PaneRegistry` in `features/pty/`) owns the
/// pane bookkeeping table and is installed as Tauri managed state at the
/// composition root. All blocking PTY work runs on dedicated OS threads or
/// `spawn_blocking` tasks that run to completion regardless of
/// command-future cancellation.
#[async_trait]
pub trait PtyManager: Send + Sync {
    /// Spawn an interactive `claude` process in a new ConPTY pane.
    ///
    /// Validates dimensions and cwd, assembles the launch command and
    /// environment backend-side, and registers the pane only once fully
    /// constructed. Coalesced output bytes flow to `sink`.
    ///
    /// # Cancellation
    /// The blocking spawn runs to completion even if this future is
    /// dropped: the registry is never left with a half-registered pane.
    /// A pane whose `PaneId` was never observed by the caller is reaped
    /// by [`kill_all`](PtyManager::kill_all) at shutdown.
    async fn spawn(&self, config: SpawnConfig, sink: Box<dyn OutputSink>) -> Result<PaneId>;

    /// Forward raw input bytes (keystrokes, paste, control sequences) to
    /// the pane's PTY master, unmodified.
    ///
    /// # Cancellation
    /// The blocking write runs to completion once started; dropping the
    /// future cannot interleave a partial write (the per-pane writer is
    /// mutex-serialized).
    async fn write(&self, pane_id: &PaneId, data: &[u8]) -> Result<()>;

    /// Resize the pane's pseudo-console to `cols` x `rows`.
    ///
    /// Rejects zero dimensions with `PtyError::InvalidDimensions` before
    /// any FFI call.
    ///
    /// # Cancellation
    /// The blocking resize runs to completion once started; a dropped
    /// future leaves the PTY at a well-defined size (old or new).
    async fn resize(&self, pane_id: &PaneId, cols: u16, rows: u16) -> Result<()>;

    /// Kill the pane's entire process tree and release its resources
    /// (Job Object close, drain-then-close ConPTY teardown, sink drop).
    ///
    /// Idempotent with respect to the child's state: killing a pane whose
    /// child already exited still succeeds and performs cleanup.
    ///
    /// # Cancellation
    /// Teardown runs to completion even if this future is dropped; the
    /// registry entry is removed at claim time, so concurrent commands
    /// fail fast with `PtyError::PaneNotFound`.
    async fn kill(&self, pane_id: &PaneId) -> Result<()>;

    /// Pause output draining for the pane (flow control). Backpressure
    /// accumulates in the OS pipe. Idempotent: pausing an already-paused
    /// pane is an `Ok` no-op.
    ///
    /// # Cancellation
    /// Pure synchronous flag operation; trivially cancellation-safe.
    async fn pause(&self, pane_id: &PaneId) -> Result<()>;

    /// Resume output draining for the pane. Bytes are neither dropped nor
    /// reordered across a pause/resume cycle. Idempotent: resuming a
    /// running pane is an `Ok` no-op.
    ///
    /// # Cancellation
    /// Pure synchronous flag operation; trivially cancellation-safe.
    async fn resume(&self, pane_id: &PaneId) -> Result<()>;

    /// Tear down every pane (app shutdown). Infallible; logs per-pane
    /// failures instead of propagating them.
    ///
    /// # Cancellation
    /// Per-pane teardown runs on threads that complete regardless of this
    /// future's fate; joins are time-bounded.
    async fn kill_all(&self);
}

/// Destination for coalesced PTY output bytes.
///
/// Implemented in src-tauri as a `tauri::ipc::Channel` wrapper
/// (`ChannelSink`) so claudius-core stays Tauri-free. Sync (not
/// async_trait): called from dedicated reader threads.
pub trait OutputSink: Send + Sync {
    /// Deliver one coalesced chunk of raw bytes.
    ///
    /// Returns `false` when the sink is closed (e.g. the frontend channel
    /// went away); the reader loop must then stop cleanly.
    fn send(&self, chunk: Vec<u8>) -> bool;
}

/// Low-frequency lifecycle notification target.
///
/// Implemented in src-tauri as `TauriExitNotifier` emitting the
/// `claudius:pty:exit` event. Sync: invoked from the per-pane waiter
/// thread, strictly after the final output flush.
pub trait ExitNotifier: Send + Sync {
    /// Notify that a pane's child process exited on its own.
    fn notify_exit(&self, info: ExitInfo);
}

/// Hand-written test doubles for the pty traits (no mock frameworks).
///
/// Shared across the feature's unit tests; gated behind `#[cfg(test)]`.
#[cfg(test)]
pub mod testutil {
    use std::collections::HashSet;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};

    use super::*;
    use crate::core::pty::error::PtyError;

    // -----------------------------------------------------------------------
    // MockOutputSink
    // -----------------------------------------------------------------------

    /// Records every chunk it receives; can be flipped to closed on demand.
    ///
    /// Cheaply cloneable (shared inner state) so a test can hand one clone
    /// to the code under test and keep another for assertions.
    #[derive(Clone, Default)]
    pub struct MockOutputSink {
        inner: Arc<MockSinkState>,
    }

    #[derive(Default)]
    struct MockSinkState {
        chunks: Mutex<Vec<Vec<u8>>>,
        closed: AtomicBool,
    }

    impl MockOutputSink {
        pub fn new() -> Self {
            Self::default()
        }

        /// Flip the sink to closed: subsequent `send` calls return `false`.
        pub fn close(&self) {
            self.inner.closed.store(true, Ordering::SeqCst);
        }

        /// All chunks received so far, in delivery order.
        pub fn chunks(&self) -> Vec<Vec<u8>> {
            self.inner.chunks.lock().unwrap().clone()
        }

        /// Number of chunks received so far.
        pub fn chunk_count(&self) -> usize {
            self.inner.chunks.lock().unwrap().len()
        }

        /// All received bytes concatenated in delivery order.
        pub fn concatenated(&self) -> Vec<u8> {
            self.inner.chunks.lock().unwrap().concat()
        }
    }

    impl OutputSink for MockOutputSink {
        fn send(&self, chunk: Vec<u8>) -> bool {
            if self.inner.closed.load(Ordering::SeqCst) {
                return false;
            }
            self.inner.chunks.lock().unwrap().push(chunk);
            true
        }
    }

    // -----------------------------------------------------------------------
    // MockExitNotifier
    // -----------------------------------------------------------------------

    /// One captured exit notification, with the observed sink's chunk count
    /// at notify time (for flush-before-notify ordering assertions).
    #[derive(Clone, Debug)]
    pub struct CapturedExit {
        pub info: ExitInfo,
        /// `Some(n)` when constructed via [`MockExitNotifier::observing`]:
        /// the number of chunks the observed sink had received when the
        /// notification fired.
        pub sink_chunks_at_notify: Option<usize>,
    }

    /// Captures exit notifications, optionally recording ordering relative
    /// to a [`MockOutputSink`]'s flushes.
    #[derive(Clone, Default)]
    pub struct MockExitNotifier {
        inner: Arc<MockNotifierState>,
    }

    #[derive(Default)]
    struct MockNotifierState {
        captured: Mutex<Vec<CapturedExit>>,
        observed_sink: Mutex<Option<MockOutputSink>>,
    }

    impl MockExitNotifier {
        pub fn new() -> Self {
            Self::default()
        }

        /// Create a notifier that snapshots `sink`'s chunk count at each
        /// notification, so tests can assert all output was flushed before
        /// the exit event.
        pub fn observing(sink: MockOutputSink) -> Self {
            let notifier = Self::default();
            *notifier.inner.observed_sink.lock().unwrap() = Some(sink);
            notifier
        }

        /// All notifications captured so far, in order.
        pub fn captured(&self) -> Vec<CapturedExit> {
            self.inner.captured.lock().unwrap().clone()
        }
    }

    impl ExitNotifier for MockExitNotifier {
        fn notify_exit(&self, info: ExitInfo) {
            let sink_chunks_at_notify = self
                .inner
                .observed_sink
                .lock()
                .unwrap()
                .as_ref()
                .map(MockOutputSink::chunk_count);
            self.inner.captured.lock().unwrap().push(CapturedExit {
                info,
                sink_chunks_at_notify,
            });
        }
    }

    // -----------------------------------------------------------------------
    // MockPtyManager
    // -----------------------------------------------------------------------

    /// Canned-response [`PtyManager`] for downstream consumers and
    /// trait-conformance tests.
    ///
    /// Tracks spawned pane ids; unknown ids produce `PaneNotFound`. A
    /// queued error (via [`queue_error`](MockPtyManager::queue_error)) is
    /// returned by the next fallible call.
    #[derive(Clone, Default)]
    pub struct MockPtyManager {
        inner: Arc<MockManagerState>,
    }

    #[derive(Default)]
    struct MockManagerState {
        panes: Mutex<HashSet<PaneId>>,
        queued_error: Mutex<Option<PtyError>>,
    }

    impl MockPtyManager {
        pub fn new() -> Self {
            Self::default()
        }

        /// Queue an error to be returned by the next fallible call.
        pub fn queue_error(&self, error: PtyError) {
            *self.inner.queued_error.lock().unwrap() = Some(error);
        }

        /// Ids of all currently registered (spawned, not killed) panes.
        pub fn pane_ids(&self) -> Vec<PaneId> {
            self.inner.panes.lock().unwrap().iter().cloned().collect()
        }

        fn take_queued_error(&self) -> Option<PtyError> {
            self.inner.queued_error.lock().unwrap().take()
        }

        fn ensure_known(&self, pane_id: &PaneId) -> Result<()> {
            if self.inner.panes.lock().unwrap().contains(pane_id) {
                Ok(())
            } else {
                Err(PtyError::PaneNotFound {
                    pane_id: pane_id.clone(),
                })
            }
        }
    }

    #[async_trait]
    impl PtyManager for MockPtyManager {
        async fn spawn(&self, _config: SpawnConfig, _sink: Box<dyn OutputSink>) -> Result<PaneId> {
            if let Some(error) = self.take_queued_error() {
                return Err(error);
            }
            let pane_id = PaneId::new();
            self.inner.panes.lock().unwrap().insert(pane_id.clone());
            Ok(pane_id)
        }

        async fn write(&self, pane_id: &PaneId, _data: &[u8]) -> Result<()> {
            if let Some(error) = self.take_queued_error() {
                return Err(error);
            }
            self.ensure_known(pane_id)
        }

        async fn resize(&self, pane_id: &PaneId, _cols: u16, _rows: u16) -> Result<()> {
            if let Some(error) = self.take_queued_error() {
                return Err(error);
            }
            self.ensure_known(pane_id)
        }

        async fn kill(&self, pane_id: &PaneId) -> Result<()> {
            if let Some(error) = self.take_queued_error() {
                return Err(error);
            }
            self.ensure_known(pane_id)?;
            self.inner.panes.lock().unwrap().remove(pane_id);
            Ok(())
        }

        async fn pause(&self, pane_id: &PaneId) -> Result<()> {
            if let Some(error) = self.take_queued_error() {
                return Err(error);
            }
            self.ensure_known(pane_id)
        }

        async fn resume(&self, pane_id: &PaneId) -> Result<()> {
            if let Some(error) = self.take_queued_error() {
                return Err(error);
            }
            self.ensure_known(pane_id)
        }

        async fn kill_all(&self) {
            self.inner.panes.lock().unwrap().clear();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::testutil::{MockExitNotifier, MockOutputSink, MockPtyManager};
    use super::*;
    use crate::core::pty::error::PtyError;

    fn test_config() -> SpawnConfig {
        SpawnConfig {
            cwd: "C:/test".to_string(),
            config_dir: None,
            resume_session_id: None,
            cols: 80,
            rows: 24,
        }
    }

    // -----------------------------------------------------------------------
    // MockPtyManager conformance smoke: downstream consumers rely on this
    // double behaving like the real manager contract.
    // -----------------------------------------------------------------------

    #[tokio::test]
    async fn test_mock_manager_spawn_returns_distinct_ids() {
        let manager = MockPtyManager::new();
        let first = manager
            .spawn(test_config(), Box::new(MockOutputSink::new()))
            .await
            .unwrap();
        let second = manager
            .spawn(test_config(), Box::new(MockOutputSink::new()))
            .await
            .unwrap();
        assert_ne!(first, second);
        assert_eq!(manager.pane_ids().len(), 2);
    }

    #[tokio::test]
    async fn test_mock_manager_propagates_queued_errors() {
        let manager = MockPtyManager::new();
        manager.queue_error(PtyError::SpawnFailed {
            cwd: "C:/test".to_string(),
            reason: "canned failure".to_string(),
        });
        let err = manager
            .spawn(test_config(), Box::new(MockOutputSink::new()))
            .await
            .unwrap_err();
        assert!(matches!(err, PtyError::SpawnFailed { .. }));
        // The queued error is consumed: the next call succeeds.
        manager
            .spawn(test_config(), Box::new(MockOutputSink::new()))
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn test_mock_manager_returns_pane_not_found_for_unknown_ids() {
        let manager = MockPtyManager::new();
        let unknown = PaneId::new();
        assert!(matches!(
            manager.write(&unknown, b"x").await.unwrap_err(),
            PtyError::PaneNotFound { .. }
        ));
        assert!(matches!(
            manager.resize(&unknown, 80, 24).await.unwrap_err(),
            PtyError::PaneNotFound { .. }
        ));
        assert!(matches!(
            manager.kill(&unknown).await.unwrap_err(),
            PtyError::PaneNotFound { .. }
        ));
    }

    #[tokio::test]
    async fn test_mock_manager_kill_removes_the_pane() {
        let manager = MockPtyManager::new();
        let pane_id = manager
            .spawn(test_config(), Box::new(MockOutputSink::new()))
            .await
            .unwrap();
        manager.write(&pane_id, b"hello").await.unwrap();
        manager.kill(&pane_id).await.unwrap();
        assert!(matches!(
            manager.write(&pane_id, b"late").await.unwrap_err(),
            PtyError::PaneNotFound { .. }
        ));
        assert!(manager.pane_ids().is_empty());
    }

    #[tokio::test]
    async fn test_mock_manager_kill_all_clears_every_pane() {
        let manager = MockPtyManager::new();
        manager
            .spawn(test_config(), Box::new(MockOutputSink::new()))
            .await
            .unwrap();
        manager
            .spawn(test_config(), Box::new(MockOutputSink::new()))
            .await
            .unwrap();
        manager.kill_all().await;
        assert!(manager.pane_ids().is_empty());
    }

    // -----------------------------------------------------------------------
    // MockOutputSink / MockExitNotifier conformance smoke
    // -----------------------------------------------------------------------

    #[test]
    fn test_mock_sink_records_chunks_until_closed() {
        let sink = MockOutputSink::new();
        assert!(sink.send(b"one".to_vec()));
        assert!(sink.send(b"two".to_vec()));
        assert_eq!(sink.chunks(), vec![b"one".to_vec(), b"two".to_vec()]);
        assert_eq!(sink.concatenated(), b"onetwo".to_vec());

        sink.close();
        assert!(!sink.send(b"dropped".to_vec()));
        assert_eq!(sink.chunk_count(), 2);
    }

    #[test]
    fn test_mock_notifier_captures_exits_with_sink_ordering() {
        let sink = MockOutputSink::new();
        let notifier = MockExitNotifier::observing(sink.clone());
        sink.send(b"flushed before exit".to_vec());

        notifier.notify_exit(ExitInfo {
            pane_id: PaneId::new(),
            exit_code: Some(0),
        });

        let captured = notifier.captured();
        assert_eq!(captured.len(), 1);
        assert_eq!(captured[0].info.exit_code, Some(0));
        assert_eq!(captured[0].sink_chunks_at_notify, Some(1));
    }
}
