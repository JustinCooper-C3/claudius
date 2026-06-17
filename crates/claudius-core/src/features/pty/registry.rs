//! `PaneRegistry`: pane bookkeeping table and the [`PtyManager`]
//! implementation.
//!
//! The registry IS the managed state the Tauri commands resolve
//! (`Arc<dyn PtyManager>`): it owns the `PaneId -> PaneEntry` map behind a
//! `std::sync::Mutex` with strictly synchronous, short critical sections
//! never held across an `.await` (design Key Decision 11). All blocking PTY
//! work is delegated to `spawn_blocking` tasks that run to completion
//! regardless of command-future cancellation (R-007.7).
//!
//! Pane entries wrap their live session behind the internal [`PaneBackend`]
//! seam so the bookkeeping logic is unit-testable with hand-written stub
//! entries and no ConPTY involved (design Key Decision 7; placement in
//! claudius-core is what allows `cargo test -p claudius-core` to cover it).

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use async_trait::async_trait;
use tracing::{debug, info, warn};

use crate::core::pty::error::{PtyError, Result};
use crate::core::pty::traits::{ExitNotifier, OutputSink, PtyManager};
use crate::core::pty::types::{ExitInfo, PaneId, SpawnConfig};

use super::launch::build_claude_command;
use super::session::PtySession;

/// Internal seam between the bookkeeping table and the live session.
///
/// Production panes are [`PtySession`]s; tests register stub backends so
/// insert/lookup/remove, idempotence, and double-kill semantics are
/// testable without spawning a real ConPTY.
trait PaneBackend: Send + Sync {
    fn write(&self, data: &[u8]) -> Result<()>;
    fn resize(&self, cols: u16, rows: u16) -> Result<()>;
    /// Returns `true` when the state actually transitioned.
    fn pause(&self) -> bool;
    /// Returns `true` when the state actually transitioned.
    fn resume(&self) -> bool;
    fn is_paused(&self) -> bool;
    /// Whether teardown has been claimed (kill, self-exit, shutdown, Drop).
    fn is_torn_down(&self) -> bool;
    /// Claim and run teardown; `true` when this call ran the routine.
    fn teardown(&self, join_threads: bool) -> bool;
}

impl PaneBackend for PtySession {
    fn write(&self, data: &[u8]) -> Result<()> {
        PtySession::write(self, data)
    }

    fn resize(&self, cols: u16, rows: u16) -> Result<()> {
        PtySession::resize(self, cols, rows)
    }

    fn pause(&self) -> bool {
        PtySession::pause(self)
    }

    fn resume(&self) -> bool {
        PtySession::resume(self)
    }

    fn is_paused(&self) -> bool {
        PtySession::is_paused(self)
    }

    fn is_torn_down(&self) -> bool {
        PtySession::is_torn_down(self)
    }

    fn teardown(&self, join_threads: bool) -> bool {
        PtySession::teardown(self, join_threads)
    }
}

/// One registered pane.
///
/// The backend owns the Job Object and ConPTY handles; its internal field
/// order is job-object-first, so dropping an entry (Drop backstop path)
/// closes resources in the same order as the explicit teardown routine.
struct PaneEntry {
    backend: Arc<dyn PaneBackend>,
}

/// Shared pane map: short, strictly synchronous critical sections only.
type PaneMap = Arc<Mutex<HashMap<PaneId, Arc<PaneEntry>>>>;

/// The pane bookkeeping table and [`PtyManager`] implementation, installed
/// as Tauri managed state (`Arc<dyn PtyManager>`) at the composition root.
pub struct PaneRegistry {
    notifier: Arc<dyn ExitNotifier>,
    panes: PaneMap,
}

impl PaneRegistry {
    /// Create an empty registry. The injected notifier receives exactly one
    /// `ExitInfo` per pane whose child exits on its own (never for kill or
    /// shutdown; design Key Decision 14).
    pub fn new(notifier: Arc<dyn ExitNotifier>) -> Self {
        Self {
            notifier,
            panes: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Number of currently registered panes.
    pub fn pane_count(&self) -> usize {
        self.panes.lock().unwrap().len()
    }

    /// Current flow-control state of a pane (R-004.4: paused state is
    /// tracked per pane and readable from the registry).
    pub fn is_pane_paused(&self, pane_id: &PaneId) -> Result<bool> {
        Ok(self.entry(pane_id)?.backend.is_paused())
    }

    /// Resolve a pane entry; the map lock is released before returning.
    fn entry(&self, pane_id: &PaneId) -> Result<Arc<PaneEntry>> {
        self.panes
            .lock()
            .unwrap()
            .get(pane_id)
            .cloned()
            .ok_or_else(|| PtyError::PaneNotFound {
                pane_id: pane_id.clone(),
            })
    }
}

#[async_trait]
impl PtyManager for PaneRegistry {
    async fn spawn(&self, config: SpawnConfig, sink: Box<dyn OutputSink>) -> Result<PaneId> {
        // Validate before any FFI (design Section 4 step 1).
        if config.cols == 0 || config.rows == 0 {
            warn!(
                cwd = %config.cwd,
                cols = config.cols,
                rows = config.rows,
                "pane spawn rejected: invalid dimensions"
            );
            return Err(PtyError::InvalidDimensions {
                cols: config.cols,
                rows: config.rows,
            });
        }
        // Assembles argv/env and fail-fasts on a missing cwd (SpawnFailed).
        let cmd = build_claude_command(&config).inspect_err(|e| {
            warn!(error = %e, cwd = %config.cwd, "pane spawn rejected");
        })?;

        let pane_id = PaneId::new();
        let cwd = config.cwd.clone();

        // Self-exit hook (design Section 8 steps 6 and 7): notify, then
        // remove the entry so subsequent commands get PaneNotFound.
        let on_self_exit: Box<dyn FnOnce(ExitInfo) + Send> = {
            let notifier = Arc::clone(&self.notifier);
            let panes = Arc::clone(&self.panes);
            let pane_id = pane_id.clone();
            Box::new(move |info: ExitInfo| {
                notifier.notify_exit(info);
                panes.lock().unwrap().remove(&pane_id);
            })
        };

        // Cancellation: the blocking task spawns AND registers the pane; a
        // dropped command future still leaves a fully registered, healthy
        // pane (never a half-registered one). An orphan whose PaneId the
        // frontend never observed is reaped by kill_all at shutdown.
        let task = tokio::task::spawn_blocking({
            let panes = Arc::clone(&self.panes);
            let pane_id = pane_id.clone();
            move || -> Result<()> {
                let session = PtySession::spawn(
                    pane_id.clone(),
                    cmd,
                    config.cols,
                    config.rows,
                    sink,
                    on_self_exit,
                )?;
                info!(
                    pane_id = %pane_id,
                    pid = session.pid(),
                    cwd = %config.cwd,
                    has_config_dir = config.config_dir.is_some(),
                    resume = config.resume_session_id.is_some(),
                    cols = config.cols,
                    rows = config.rows,
                    "pane spawned"
                );
                let entry = Arc::new(PaneEntry {
                    backend: Arc::new(session),
                });
                {
                    let mut map = panes.lock().unwrap();
                    // UUID v4 collision is practically impossible (R-001.7).
                    let previous = map.insert(pane_id.clone(), Arc::clone(&entry));
                    debug_assert!(previous.is_none(), "pane id collision: {pane_id}");
                }
                // Insert-vs-instant-exit race: if the child exited and the
                // self-exit hook ran before the insert above, remove the
                // zombie entry now (teardown claim happens-before the hook).
                if entry.backend.is_torn_down() {
                    panes.lock().unwrap().remove(&pane_id);
                }
                Ok(())
            }
        });

        match task.await {
            Ok(Ok(())) => Ok(pane_id),
            Ok(Err(e)) => {
                warn!(error = %e, cwd = %cwd, "pane spawn failed");
                Err(e)
            }
            Err(join_error) => Err(PtyError::Internal {
                context: format!("spawn task failed to complete: {join_error}"),
            }),
        }
    }

    async fn write(&self, pane_id: &PaneId, data: &[u8]) -> Result<()> {
        let entry = self.entry(pane_id)?;
        let backend = Arc::clone(&entry.backend);
        let data = data.to_vec();
        // Cancellation: the blocking write runs to completion once started;
        // the per-pane writer mutex serializes concurrent writers. Input
        // bytes are never logged at any level (they can contain secrets).
        tokio::task::spawn_blocking(move || backend.write(&data))
            .await
            .map_err(|join_error| PtyError::Internal {
                context: format!("write task failed to complete: {join_error}"),
            })?
            .inspect_err(|e| warn!(pane_id = %pane_id, error = %e, "pty write failed"))
    }

    async fn resize(&self, pane_id: &PaneId, cols: u16, rows: u16) -> Result<()> {
        // Validate before lookup and before any FFI (R-003.4).
        if cols == 0 || rows == 0 {
            return Err(PtyError::InvalidDimensions { cols, rows });
        }
        let entry = self.entry(pane_id)?;
        debug!(pane_id = %pane_id, cols, rows, "pty resize");
        let backend = Arc::clone(&entry.backend);
        // Cancellation: the blocking resize runs to completion once
        // started; a dropped future leaves the PTY at a well-defined size.
        tokio::task::spawn_blocking(move || backend.resize(cols, rows))
            .await
            .map_err(|join_error| PtyError::Internal {
                context: format!("resize task failed to complete: {join_error}"),
            })?
    }

    async fn kill(&self, pane_id: &PaneId) -> Result<()> {
        let started = Instant::now();
        // Remove the entry at claim time: concurrent commands fail fast
        // with PaneNotFound (design Section 8). After self-exit cleanup the
        // entry is already gone, so a late kill gets PaneNotFound (R-006.4).
        let entry =
            self.panes
                .lock()
                .unwrap()
                .remove(pane_id)
                .ok_or_else(|| PtyError::PaneNotFound {
                    pane_id: pane_id.clone(),
                })?;
        let backend = Arc::clone(&entry.backend);
        // Cancellation: teardown runs to completion in the blocking task
        // even if this future is dropped; the entry is already removed.
        tokio::task::spawn_blocking(move || {
            // Idempotent with respect to child state: if the waiter claimed
            // teardown first (child already exited), this returns without
            // running and the kill still succeeds (R-005.4).
            backend.teardown(true);
        })
        .await
        .map_err(|join_error| PtyError::Internal {
            context: format!("kill task failed to complete: {join_error}"),
        })?;
        info!(
            pane_id = %pane_id,
            duration_ms = started.elapsed().as_millis() as u64,
            "pane killed"
        );
        Ok(())
    }

    async fn pause(&self, pane_id: &PaneId) -> Result<()> {
        let entry = self.entry(pane_id)?;
        // Pure flag operation; idempotent no-op when already paused
        // (R-004.3). Every transition is logged (R-004.4).
        if entry.backend.pause() {
            debug!(pane_id = %pane_id, paused = true, "pane flow control transition");
        }
        Ok(())
    }

    async fn resume(&self, pane_id: &PaneId) -> Result<()> {
        let entry = self.entry(pane_id)?;
        if entry.backend.resume() {
            debug!(pane_id = %pane_id, paused = false, "pane flow control transition");
        }
        Ok(())
    }

    async fn kill_all(&self) {
        let entries: Vec<(PaneId, Arc<PaneEntry>)> =
            { self.panes.lock().unwrap().drain().collect() };
        if entries.is_empty() {
            return;
        }
        info!(count = entries.len(), "killing all panes");
        // Cancellation: per-pane teardown runs on plain OS threads that
        // complete regardless of this future's fate; joins are bounded
        // inside the teardown routine itself.
        let task = tokio::task::spawn_blocking(move || {
            let workers: Vec<_> = entries
                .into_iter()
                .map(|(pane_id, entry)| {
                    std::thread::spawn(move || {
                        entry.backend.teardown(true);
                        debug!(pane_id = %pane_id, "pane torn down at shutdown");
                    })
                })
                .collect();
            for worker in workers {
                if worker.join().is_err() {
                    tracing::error!("pane teardown thread panicked during kill_all");
                }
            }
        });
        let _ = task.await;
    }
}

/// Backstop for abnormal paths (R-005.5): close every remaining Job Object
/// (tree kill) and pseudo-console without joining threads; live readers
/// keep draining through the close and exit on their own.
impl Drop for PaneRegistry {
    fn drop(&mut self) {
        let entries: Vec<(PaneId, Arc<PaneEntry>)> =
            { self.panes.lock().unwrap().drain().collect() };
        for (pane_id, entry) in entries {
            if entry.backend.teardown(false) {
                warn!(pane_id = %pane_id, "pane reaped by registry drop backstop");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};

    use super::*;
    use crate::core::pty::traits::testutil::{MockExitNotifier, MockOutputSink};

    /// Hand-written stub backend (no mock frameworks): records calls and
    /// mimics the session's transition/claim semantics.
    #[derive(Default)]
    struct StubBackend {
        paused: AtomicBool,
        torn_down: AtomicBool,
        writes: Mutex<Vec<Vec<u8>>>,
        resizes: Mutex<Vec<(u16, u16)>>,
    }

    impl PaneBackend for StubBackend {
        fn write(&self, data: &[u8]) -> Result<()> {
            self.writes.lock().unwrap().push(data.to_vec());
            Ok(())
        }

        fn resize(&self, cols: u16, rows: u16) -> Result<()> {
            self.resizes.lock().unwrap().push((cols, rows));
            Ok(())
        }

        fn pause(&self) -> bool {
            !self.paused.swap(true, Ordering::SeqCst)
        }

        fn resume(&self) -> bool {
            self.paused.swap(false, Ordering::SeqCst)
        }

        fn is_paused(&self) -> bool {
            self.paused.load(Ordering::SeqCst)
        }

        fn is_torn_down(&self) -> bool {
            self.torn_down.load(Ordering::SeqCst)
        }

        fn teardown(&self, _join_threads: bool) -> bool {
            !self.torn_down.swap(true, Ordering::SeqCst)
        }
    }

    fn test_registry() -> PaneRegistry {
        PaneRegistry::new(Arc::new(MockExitNotifier::new()))
    }

    /// Register a stub pane directly in the map (no ConPTY involved).
    fn insert_stub(registry: &PaneRegistry) -> (PaneId, Arc<StubBackend>) {
        let pane_id = PaneId::new();
        let backend = Arc::new(StubBackend::default());
        let entry = Arc::new(PaneEntry {
            backend: Arc::clone(&backend) as Arc<dyn PaneBackend>,
        });
        registry
            .panes
            .lock()
            .unwrap()
            .insert(pane_id.clone(), entry);
        (pane_id, backend)
    }

    fn valid_config() -> SpawnConfig {
        SpawnConfig {
            cwd: std::env::temp_dir().to_string_lossy().into_owned(),
            config_dir: None,
            resume_session_id: None,
            cols: 80,
            rows: 24,
        }
    }

    #[tokio::test]
    async fn test_spawn_rejects_zero_cols_before_any_ffi() {
        let registry = test_registry();
        let mut config = valid_config();
        config.cols = 0;
        let err = registry
            .spawn(config, Box::new(MockOutputSink::new()))
            .await
            .expect_err("zero cols must be rejected");
        assert!(matches!(
            err,
            PtyError::InvalidDimensions { cols: 0, rows: 24 }
        ));
        assert_eq!(registry.pane_count(), 0);
    }

    #[tokio::test]
    async fn test_spawn_rejects_zero_rows_before_any_ffi() {
        let registry = test_registry();
        let mut config = valid_config();
        config.rows = 0;
        let err = registry
            .spawn(config, Box::new(MockOutputSink::new()))
            .await
            .expect_err("zero rows must be rejected");
        assert!(matches!(
            err,
            PtyError::InvalidDimensions { cols: 80, rows: 0 }
        ));
    }

    #[tokio::test]
    async fn test_spawn_with_missing_cwd_fails_and_leaves_registry_empty() {
        let registry = test_registry();
        let mut config = valid_config();
        config.cwd = "C:/definitely/not/a/real/dir/claudius-registry-test".to_string();
        let err = registry
            .spawn(config, Box::new(MockOutputSink::new()))
            .await
            .expect_err("missing cwd must fail");
        assert!(matches!(err, PtyError::SpawnFailed { .. }));
        assert_eq!(registry.pane_count(), 0);
    }

    #[tokio::test]
    async fn test_all_five_pane_operations_return_pane_not_found_for_unknown_id() {
        let registry = test_registry();
        let unknown = PaneId::new();

        let write_err = registry.write(&unknown, b"x").await.unwrap_err();
        assert!(matches!(write_err, PtyError::PaneNotFound { .. }));

        let resize_err = registry.resize(&unknown, 80, 24).await.unwrap_err();
        assert!(matches!(resize_err, PtyError::PaneNotFound { .. }));

        let kill_err = registry.kill(&unknown).await.unwrap_err();
        assert!(matches!(kill_err, PtyError::PaneNotFound { .. }));

        let pause_err = registry.pause(&unknown).await.unwrap_err();
        assert!(matches!(pause_err, PtyError::PaneNotFound { .. }));

        let resume_err = registry.resume(&unknown).await.unwrap_err();
        assert!(matches!(resume_err, PtyError::PaneNotFound { .. }));
    }

    #[tokio::test]
    async fn test_write_delegates_bytes_verbatim() {
        let registry = test_registry();
        let (pane_id, backend) = insert_stub(&registry);
        let payload = b"\x1b[1mhi\x00\xff".to_vec();

        registry.write(&pane_id, &payload).await.unwrap();

        assert_eq!(backend.writes.lock().unwrap().as_slice(), &[payload]);
    }

    #[tokio::test]
    async fn test_resize_delegates_dimensions() {
        let registry = test_registry();
        let (pane_id, backend) = insert_stub(&registry);

        registry.resize(&pane_id, 132, 43).await.unwrap();

        assert_eq!(backend.resizes.lock().unwrap().as_slice(), &[(132, 43)]);
    }

    #[tokio::test]
    async fn test_resize_rejects_zero_dimensions_without_touching_the_pane() {
        let registry = test_registry();
        let (pane_id, backend) = insert_stub(&registry);

        let err = registry.resize(&pane_id, 0, 24).await.unwrap_err();
        assert!(matches!(err, PtyError::InvalidDimensions { cols: 0, .. }));
        let err = registry.resize(&pane_id, 80, 0).await.unwrap_err();
        assert!(matches!(err, PtyError::InvalidDimensions { rows: 0, .. }));

        assert!(backend.resizes.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_pause_and_resume_are_idempotent_ok_no_ops() {
        let registry = test_registry();
        let (pane_id, backend) = insert_stub(&registry);

        // resume on a running pane: Ok no-op.
        registry.resume(&pane_id).await.unwrap();
        assert!(!registry.is_pane_paused(&pane_id).unwrap());

        registry.pause(&pane_id).await.unwrap();
        assert!(registry.is_pane_paused(&pane_id).unwrap());
        // pause on an already-paused pane: Ok no-op.
        registry.pause(&pane_id).await.unwrap();
        assert!(registry.is_pane_paused(&pane_id).unwrap());

        registry.resume(&pane_id).await.unwrap();
        assert!(!registry.is_pane_paused(&pane_id).unwrap());
        registry.resume(&pane_id).await.unwrap();
        assert!(!registry.is_pane_paused(&pane_id).unwrap());
        assert!(!backend.is_paused());
    }

    #[tokio::test]
    async fn test_double_kill_returns_pane_not_found_on_second_call() {
        let registry = test_registry();
        let (pane_id, backend) = insert_stub(&registry);

        registry.kill(&pane_id).await.unwrap();
        assert!(backend.is_torn_down());
        assert_eq!(registry.pane_count(), 0);

        let err = registry.kill(&pane_id).await.unwrap_err();
        assert!(matches!(err, PtyError::PaneNotFound { .. }));
    }

    #[tokio::test]
    async fn test_kill_succeeds_even_when_teardown_was_already_claimed() {
        // Mimics the kill-vs-self-exit race: the waiter claimed teardown
        // but the entry is still registered.
        let registry = test_registry();
        let (pane_id, backend) = insert_stub(&registry);
        backend.teardown(true); // waiter won the claim

        registry.kill(&pane_id).await.unwrap();
        assert_eq!(registry.pane_count(), 0);
    }

    #[tokio::test]
    async fn test_kill_all_empties_the_map_and_tears_down_every_pane() {
        let registry = test_registry();
        let (_, first) = insert_stub(&registry);
        let (_, second) = insert_stub(&registry);
        let (_, third) = insert_stub(&registry);
        assert_eq!(registry.pane_count(), 3);

        registry.kill_all().await;

        assert_eq!(registry.pane_count(), 0);
        assert!(first.is_torn_down());
        assert!(second.is_torn_down());
        assert!(third.is_torn_down());
    }

    #[tokio::test]
    async fn test_kill_all_on_empty_registry_is_a_no_op() {
        let registry = test_registry();
        registry.kill_all().await;
        assert_eq!(registry.pane_count(), 0);
    }

    #[test]
    fn test_drop_backstop_tears_down_remaining_panes() {
        let registry = test_registry();
        let (_, backend) = insert_stub(&registry);
        assert!(!backend.is_torn_down());

        drop(registry);

        assert!(backend.is_torn_down());
    }

    #[test]
    fn test_distinct_entries_never_alias() {
        let registry = test_registry();
        let (first_id, first) = insert_stub(&registry);
        let (second_id, second) = insert_stub(&registry);
        assert_ne!(first_id, second_id);

        // Mutating one pane's state must not affect the other.
        first.pause();
        assert!(first.is_paused());
        assert!(!second.is_paused());
    }

    #[test]
    fn test_is_pane_paused_returns_pane_not_found_for_unknown_id() {
        let registry = test_registry();
        let err = registry.is_pane_paused(&PaneId::new()).unwrap_err();
        assert!(matches!(err, PtyError::PaneNotFound { .. }));
    }

    #[tokio::test]
    async fn test_concurrent_registrations_produce_distinct_unaliased_panes() {
        // Registration happens on parallel threads (mirroring concurrent
        // spawn_blocking spawn tasks): every pane gets a distinct UUID v4 id
        // and its own backend; the registry never aliases two panes to one
        // PTY (R-001.7).
        let registry = Arc::new(test_registry());
        let registered: Arc<Mutex<Vec<(PaneId, Arc<StubBackend>)>>> =
            Arc::new(Mutex::new(Vec::new()));

        let workers: Vec<_> = (0..16)
            .map(|_| {
                let registry = Arc::clone(&registry);
                let registered = Arc::clone(&registered);
                std::thread::spawn(move || {
                    let pane = insert_stub(&registry);
                    registered.lock().unwrap().push(pane);
                })
            })
            .collect();
        for worker in workers {
            worker.join().expect("registration thread must not panic");
        }

        let panes = registered.lock().unwrap();
        assert_eq!(registry.pane_count(), 16);
        for (i, (id_a, _)) in panes.iter().enumerate() {
            for (id_b, _) in &panes[i + 1..] {
                assert_ne!(id_a, id_b, "concurrent registration aliased two ids");
            }
        }

        // Pausing one pane must not leak into any sibling.
        let (target_id, target) = &panes[0];
        registry.pause(target_id).await.unwrap();
        assert!(target.is_paused());
        for (_, other) in &panes[1..] {
            assert!(!other.is_paused(), "pause leaked across pane entries");
        }
    }
}
