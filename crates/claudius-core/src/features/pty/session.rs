//! `PtySession`: per-pane ConPTY spawn engine, thread wiring, and the
//! teardown state machine.
//!
//! One session owns exactly one ConPTY pseudo-console, one child process
//! tree (jailed in a per-pane Job Object), and three named OS threads:
//!
//! - `pty-read-<id8>`: blocking reads from the ConPTY output pipe, gated by
//!   the pause condvar, pushing fragments into a bounded channel.
//! - `pty-coalesce-<id8>`: runs [`run_coalescer`], flushing coalesced
//!   chunks to the [`OutputSink`]; dropping the sink at thread exit closes
//!   the frontend channel (end-of-stream).
//! - `pty-wait-<id8>`: blocks on `child.wait()` (process-handle wait, never
//!   reader EOF, which portable-pty may not deliver on Windows, R-006.1)
//!   and triggers self-exit teardown plus the exit notification.
//!
//! Teardown is one routine guarded by an atomic claim token shared by all
//! four triggers (kill, self-exit, kill_all, registry Drop backstop; design
//! Key Decision 10): force-resume the reader into drain mode, close the Job
//! Object (tree kill), drop the master while the reader keeps draining
//! (drain-then-close, so the documented pre-24H2 `ClosePseudoConsole`
//! deadlock cannot occur), then join the reader and coalescer with bounded
//! timeouts. The self-exit notification fires strictly after the coalescer
//! join, so output is always fully flushed before the frontend learns the
//! pane exited (R-006.3).

use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{sync_channel, Receiver, SyncSender};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtyPair, PtySize};
use tracing::{debug, error, info, warn};

use crate::core::pty::error::{PtyError, Result};
use crate::core::pty::traits::OutputSink;
use crate::core::pty::types::{ExitInfo, PaneId};

use super::coalescer::{run_coalescer, CoalesceConfig};
use super::job_object::JobObject;

/// Size of the raw reader's per-read buffer.
const READ_BUF_BYTES: usize = 8 * 1024;

/// Bounded slots between reader and coalescer: caps in-flight memory at
/// `READER_CHANNEL_SLOTS * READ_BUF_BYTES` (~128 KB) per pane and gives
/// natural backpressure between the two threads.
const READER_CHANNEL_SLOTS: usize = 16;

/// Per-thread join cap during teardown; on timeout the thread is detached
/// with a warning so `pty_kill` stays bounded (R-005.2).
const TEARDOWN_JOIN_TIMEOUT: Duration = Duration::from_secs(5);

/// Poll interval for the bounded join (std has no timed `JoinHandle` join).
const JOIN_POLL_INTERVAL: Duration = Duration::from_millis(10);

/// Reader gate state (design Section 6).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum GateState {
    Running,
    Paused,
}

/// Per-pane flow-control and teardown coordination shared with the threads.
struct PaneControl {
    /// Paused flag; the raw reader blocks on the condvar while
    /// `Paused && !draining`.
    gate: Mutex<GateState>,
    gate_cvar: Condvar,
    /// Set once teardown is claimed; overrides the pause gate so a paused
    /// pane can never deadlock a kill (design Key Decision 9).
    draining: AtomicBool,
    /// Teardown ownership token: first claimer runs the routine, later
    /// callers return immediately (design Key Decision 10).
    teardown_claimed: AtomicBool,
}

impl PaneControl {
    fn new() -> Self {
        Self {
            gate: Mutex::new(GateState::Running),
            gate_cvar: Condvar::new(),
            draining: AtomicBool::new(false),
            teardown_claimed: AtomicBool::new(false),
        }
    }

    /// Returns `true` when the state actually transitioned to paused.
    fn pause(&self) -> bool {
        let mut state = self.gate.lock().unwrap();
        if *state == GateState::Paused {
            return false;
        }
        *state = GateState::Paused;
        true
    }

    /// Returns `true` when the state actually transitioned to running.
    fn resume(&self) -> bool {
        let mut state = self.gate.lock().unwrap();
        if *state == GateState::Running {
            return false;
        }
        *state = GateState::Running;
        // Wake the reader blocked on the gate.
        self.gate_cvar.notify_all();
        true
    }

    fn is_paused(&self) -> bool {
        *self.gate.lock().unwrap() == GateState::Paused
    }

    /// Block while paused and not draining. Called by the raw reader before
    /// each read so pause takes effect after the in-flight chunk (R-004.1).
    fn wait_while_paused(&self) {
        let mut state = self.gate.lock().unwrap();
        while *state == GateState::Paused && !self.draining.load(Ordering::SeqCst) {
            state = self.gate_cvar.wait(state).unwrap();
        }
    }

    /// Switch to drain mode and force-resume a paused reader. Holding the
    /// gate lock across the notify prevents a lost wakeup.
    fn begin_drain(&self) {
        self.draining.store(true, Ordering::SeqCst);
        let _state = self.gate.lock().unwrap();
        self.gate_cvar.notify_all();
    }

    /// Claim the teardown token. Returns `true` for exactly one caller.
    fn claim_teardown(&self) -> bool {
        self.teardown_claimed
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
    }

    fn is_claimed(&self) -> bool {
        self.teardown_claimed.load(Ordering::SeqCst)
    }
}

/// State shared between the session handle and its threads.
///
/// Field order is teardown order (job-object-first, then master, then
/// writer, then thread handles): the derived `Drop` therefore closes the
/// Job Object (tree kill) before the pseudo-console, matching the explicit
/// routine (design Section 8).
struct SessionShared {
    job: Mutex<Option<JobObject>>,
    master: Mutex<Option<Box<dyn MasterPty + Send>>>,
    writer: Mutex<Option<Box<dyn Write + Send>>>,
    reader_thread: Mutex<Option<JoinHandle<()>>>,
    coalescer_thread: Mutex<Option<JoinHandle<()>>>,
    control: PaneControl,
    pane_id: PaneId,
    pid: u32,
}

impl SessionShared {
    /// The single teardown routine (drain-then-close, design Section 8).
    /// Must only be called by the claim winner.
    fn run_teardown(&self, join_threads: bool) {
        // 1. Force-resume a paused reader into unconditional drain mode so
        //    it keeps emptying the output pipe through the close.
        self.control.begin_drain();

        // 2. Close the Job Object: KILL_ON_JOB_CLOSE terminates the entire
        //    tree (no-op for an already-exited child, sweep for stragglers).
        drop(self.job.lock().unwrap().take());

        // 3. Drop the master (ClosePseudoConsole) while the reader drains
        //    concurrently: the pre-24H2 deadlock cannot occur, and the
        //    pane's conhost/OpenConsole exits with the pseudo-console.
        drop(self.master.lock().unwrap().take());

        // 3b. Release the input pipe handle.
        drop(self.writer.lock().unwrap().take());

        // 4. Bounded joins: the reader hits EOF/broken-pipe and exits; the
        //    coalescer flushes the final chunk to the sink and exits,
        //    dropping the sink (frontend end-of-stream, R-005.6).
        if join_threads {
            let reader = self.reader_thread.lock().unwrap().take();
            join_with_timeout(reader, TEARDOWN_JOIN_TIMEOUT, "pty-read", &self.pane_id);
            let coalescer = self.coalescer_thread.lock().unwrap().take();
            join_with_timeout(
                coalescer,
                TEARDOWN_JOIN_TIMEOUT,
                "pty-coalesce",
                &self.pane_id,
            );
        }
    }
}

/// Join a thread with a deadline; detach (drop the handle) on timeout.
fn join_with_timeout(
    handle: Option<JoinHandle<()>>,
    timeout: Duration,
    thread_name: &str,
    pane_id: &PaneId,
) {
    let Some(handle) = handle else {
        return;
    };
    let deadline = Instant::now() + timeout;
    while !handle.is_finished() {
        if Instant::now() >= deadline {
            warn!(
                pane_id = %pane_id,
                thread = thread_name,
                "teardown join timed out; detaching thread"
            );
            return;
        }
        thread::sleep(JOIN_POLL_INTERVAL);
    }
    let _ = handle.join();
}

/// Kills the child process if spawn construction fails before the waiter
/// thread takes ownership, so a failed spawn leaves nothing behind
/// (R-001.6).
struct ChildGuard {
    child: Option<Box<dyn Child + Send + Sync>>,
}

impl ChildGuard {
    fn new(child: Box<dyn Child + Send + Sync>) -> Self {
        Self { child: Some(child) }
    }

    fn pid(&self) -> Option<u32> {
        self.child.as_ref().and_then(|c| c.process_id())
    }

    /// Hand the child to the waiter thread; the guard no longer kills it.
    fn defuse(mut self) -> Box<dyn Child + Send + Sync> {
        self.child.take().expect("child taken exactly once")
    }
}

impl Drop for ChildGuard {
    fn drop(&mut self) {
        if let Some(child) = self.child.as_mut() {
            // Failure path: terminate the child explicitly (the Job Object,
            // if already assigned, kills the rest of the tree on drop).
            let _ = child.kill();
        }
    }
}

/// First eight characters of the pane id, used in thread names.
fn id8(pane_id: &PaneId) -> &str {
    pane_id.0.get(..8).unwrap_or(&pane_id.0)
}

/// One live pane: the ConPTY pair, the jailed child tree, and the per-pane
/// threads. Created by [`PtySession::spawn`]; torn down exactly once via
/// the claimed routine.
pub struct PtySession {
    shared: Arc<SessionShared>,
}

impl PtySession {
    /// Spawn `cmd` inside a new ConPTY sized to `cols` x `rows`, jail it in
    /// a fresh kill-on-close Job Object, and start the per-pane threads.
    ///
    /// Accepts an arbitrary [`CommandBuilder`] so integration tests can
    /// drive `cmd.exe`; production callers build the interactive `claude`
    /// command via `launch::build_claude_command`.
    ///
    /// `on_self_exit` is invoked exactly once, only when the child exits on
    /// its own (never for kill/shutdown), strictly after the final output
    /// flush; the registry uses it to emit the exit event and remove the
    /// pane entry.
    ///
    /// // Cancellation: this is a blocking function; callers run it inside
    /// // `spawn_blocking` so it always runs to completion regardless of
    /// // command-future cancellation. On any error path the drop-guarded
    /// // locals (Job Object, pty pair, child guard) leave no process, no
    /// // handle, and no running thread behind (R-001.6).
    pub fn spawn(
        pane_id: PaneId,
        cmd: CommandBuilder,
        cols: u16,
        rows: u16,
        sink: Box<dyn OutputSink>,
        on_self_exit: Box<dyn FnOnce(ExitInfo) + Send>,
    ) -> Result<Self> {
        let cwd = cmd
            .get_cwd()
            .map(|c| c.to_string_lossy().into_owned())
            .unwrap_or_default();
        let program = cmd
            .get_argv()
            .first()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();

        // Step 3 (design Section 4): open the ConPTY sized to the request.
        let pair = native_pty_system()
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| {
                warn!(pane_id = %pane_id, cwd = %cwd, error = %e, "failed to open pseudo-console");
                PtyError::SpawnFailed {
                    cwd: cwd.clone(),
                    reason: "could not open the pseudo-console".to_string(),
                }
            })?;
        let PtyPair { slave, master } = pair;

        // Step 4: spawn the child, then drop the slave (portable-pty
        // hygiene). On failure the master drops too, closing the console.
        let child = slave.spawn_command(cmd).map_err(|e| {
            warn!(pane_id = %pane_id, cwd = %cwd, error = %e, "failed to spawn child in pseudo-console");
            PtyError::SpawnFailed {
                cwd: cwd.clone(),
                reason: format!("could not start `{program}` (is it installed and on PATH?)"),
            }
        })?;
        drop(slave);
        let child_guard = ChildGuard::new(child);

        // Step 5: create and assign the Job Object immediately after spawn,
        // before the reader threads start, minimizing the window in which
        // the child could fork un-jailed grandchildren.
        let job = JobObject::new_kill_on_close().inspect_err(|e| {
            error!(pane_id = %pane_id, error = %e, "failed to create job object");
        })?;
        let pid = child_guard.pid().ok_or_else(|| {
            error!(pane_id = %pane_id, "spawned child has no accessible pid");
            PtyError::Internal {
                context: "spawned child has no accessible pid".to_string(),
            }
        })?;
        job.assign_pid(pid).inspect_err(|e| {
            error!(pane_id = %pane_id, pid, error = %e, "failed to assign child to job object");
        })?;

        // I/O handles before the master moves into shared state.
        let reader = master.try_clone_reader().map_err(|e| PtyError::Internal {
            context: format!("could not clone pty reader: {e}"),
        })?;
        let writer = master.take_writer().map_err(|e| PtyError::Internal {
            context: format!("could not take pty writer: {e}"),
        })?;

        let shared = Arc::new(SessionShared {
            job: Mutex::new(Some(job)),
            master: Mutex::new(Some(master)),
            writer: Mutex::new(Some(writer)),
            reader_thread: Mutex::new(None),
            coalescer_thread: Mutex::new(None),
            control: PaneControl::new(),
            pane_id: pane_id.clone(),
            pid,
        });

        // Step 6: threads last. Once any thread holds an Arc clone, error
        // paths must go through teardown (see start_threads).
        Self::start_threads(&shared, reader, sink, child_guard, on_self_exit)?;

        debug!(pane_id = %pane_id, pid, cols, rows, "pty session spawned");
        Ok(Self { shared })
    }

    /// Start reader, coalescer, and waiter threads. On any failure after
    /// the first thread is running, runs the claimed teardown so no thread,
    /// handle, or process survives the error return.
    fn start_threads(
        shared: &Arc<SessionShared>,
        reader: Box<dyn Read + Send>,
        sink: Box<dyn OutputSink>,
        child_guard: ChildGuard,
        on_self_exit: Box<dyn FnOnce(ExitInfo) + Send>,
    ) -> Result<()> {
        let suffix = id8(&shared.pane_id).to_string();
        let (tx, rx) = sync_channel::<Vec<u8>>(READER_CHANNEL_SLOTS);

        let teardown_on_error = |context: String| -> PtyError {
            if shared.control.claim_teardown() {
                shared.run_teardown(true);
            }
            error!(pane_id = %shared.pane_id, context = %context, "failed to start pane thread");
            PtyError::Internal { context }
        };

        let reader_handle = thread::Builder::new()
            .name(format!("pty-read-{suffix}"))
            .spawn({
                let shared = Arc::clone(shared);
                move || run_reader(&shared, reader, &tx)
            })
            .map_err(|e| teardown_on_error(format!("could not start reader thread: {e}")))?;
        *shared.reader_thread.lock().unwrap() = Some(reader_handle);

        let coalescer_handle = thread::Builder::new()
            .name(format!("pty-coalesce-{suffix}"))
            .spawn({
                let pane_id = shared.pane_id.clone();
                move || run_coalescer_thread(&pane_id, rx, sink)
            })
            .map_err(|e| teardown_on_error(format!("could not start coalescer thread: {e}")))?;
        *shared.coalescer_thread.lock().unwrap() = Some(coalescer_handle);

        // The waiter starts last: by the time it can claim teardown, every
        // teardown-relevant handle is already stored in shared state.
        let child = child_guard.defuse();
        thread::Builder::new()
            .name(format!("pty-wait-{suffix}"))
            .spawn({
                let shared = Arc::clone(shared);
                move || run_waiter(&shared, child, on_self_exit)
            })
            .map_err(|e| teardown_on_error(format!("could not start waiter thread: {e}")))?;

        Ok(())
    }

    /// The pane this session backs.
    pub fn pane_id(&self) -> &PaneId {
        &self.shared.pane_id
    }

    /// Pid of the direct child (the `claude` Node parent in production).
    pub fn pid(&self) -> u32 {
        self.shared.pid
    }

    /// Write raw input bytes to the PTY master, unmodified.
    ///
    /// // Cancellation: blocking; callers run it inside `spawn_blocking`.
    /// // The writer mutex serializes writers, so a dropped command future
    /// // cannot interleave a partial write (R-003.1, R-007.7).
    pub fn write(&self, data: &[u8]) -> Result<()> {
        let mut writer_slot = self.shared.writer.lock().unwrap();
        match writer_slot.as_mut() {
            Some(writer) => writer
                .write_all(data)
                .and_then(|()| writer.flush())
                .map_err(|source| PtyError::WriteFailed {
                    pane_id: self.shared.pane_id.clone(),
                    source,
                }),
            None => Err(PtyError::WriteFailed {
                pane_id: self.shared.pane_id.clone(),
                source: std::io::Error::new(
                    std::io::ErrorKind::BrokenPipe,
                    "pane is shutting down",
                ),
            }),
        }
    }

    /// Resize the pseudo-console. Dimension validation happens at the
    /// registry boundary before this call (R-003.4).
    ///
    /// // Cancellation: blocking; callers run it inside `spawn_blocking`.
    /// // A dropped command future leaves the PTY at a well-defined size.
    pub fn resize(&self, cols: u16, rows: u16) -> Result<()> {
        let master_slot = self.shared.master.lock().unwrap();
        match master_slot.as_ref() {
            Some(master) => master
                .resize(PtySize {
                    rows,
                    cols,
                    pixel_width: 0,
                    pixel_height: 0,
                })
                .map_err(|e| {
                    warn!(pane_id = %self.shared.pane_id, error = %e, "pty resize failed");
                    PtyError::ResizeFailed {
                        pane_id: self.shared.pane_id.clone(),
                        reason: "ResizePseudoConsole failed".to_string(),
                    }
                }),
            None => Err(PtyError::ResizeFailed {
                pane_id: self.shared.pane_id.clone(),
                reason: "pane is shutting down".to_string(),
            }),
        }
    }

    /// Pause output draining. Returns `true` when the state transitioned
    /// (false for the idempotent no-op).
    pub fn pause(&self) -> bool {
        self.shared.control.pause()
    }

    /// Resume output draining. Returns `true` when the state transitioned
    /// (false for the idempotent no-op).
    pub fn resume(&self) -> bool {
        self.shared.control.resume()
    }

    /// Current flow-control state (R-004.4).
    pub fn is_paused(&self) -> bool {
        self.shared.control.is_paused()
    }

    /// Whether teardown has been claimed (kill, self-exit, shutdown, or
    /// Drop backstop). Used by the registry to resolve the spawn-vs-instant-
    /// exit insert race.
    pub fn is_torn_down(&self) -> bool {
        self.shared.control.is_claimed()
    }

    /// Claim and run teardown. Returns `true` when this call ran the
    /// routine, `false` when another trigger already claimed it (making
    /// double-kill and the kill-vs-self-exit race safe by construction).
    ///
    /// `join_threads = false` is the registry Drop backstop: close the Job
    /// Object and pseudo-console, detach the threads (they drain through
    /// the close and exit on their own).
    ///
    /// // Cancellation: blocking; callers run it inside `spawn_blocking` (or
    /// // on their own thread) so teardown always runs to completion.
    pub fn teardown(&self, join_threads: bool) -> bool {
        if !self.shared.control.claim_teardown() {
            return false;
        }
        self.shared.run_teardown(join_threads);
        true
    }
}

/// Raw reader loop: gate on pause, blocking-read, push fragments.
fn run_reader(
    shared: &Arc<SessionShared>,
    mut reader: Box<dyn Read + Send>,
    tx: &SyncSender<Vec<u8>>,
) {
    debug!(pane_id = %shared.pane_id, "pty reader thread started");
    let mut buf = [0u8; READ_BUF_BYTES];
    let mut bytes_total: u64 = 0;
    loop {
        // Pause takes effect between reads, after the in-flight chunk
        // (R-004.1); the draining flag overrides it during teardown.
        shared.control.wait_while_paused();
        match reader.read(&mut buf) {
            // EOF: the pseudo-console closed.
            Ok(0) => break,
            Ok(n) => {
                bytes_total += n as u64;
                // A full channel blocks here: backpressure toward the OS
                // pipe. A send error means the coalescer exited (closed
                // sink); stop cleanly (R-002.5).
                if tx.send(buf[..n].to_vec()).is_err() {
                    break;
                }
            }
            // Broken pipe after ClosePseudoConsole, or any read error.
            Err(_) => break,
        }
    }
    debug!(pane_id = %shared.pane_id, bytes_total, "pty reader thread exited");
}

/// Coalescer thread body: run the loop, log the stats, drop the sink.
fn run_coalescer_thread(pane_id: &PaneId, rx: Receiver<Vec<u8>>, sink: Box<dyn OutputSink>) {
    debug!(pane_id = %pane_id, "pty coalescer thread started");
    let stats = run_coalescer(rx, sink.as_ref(), CoalesceConfig::default());
    debug!(
        pane_id = %pane_id,
        chunks = stats.chunks_flushed,
        bytes_total = stats.bytes_total,
        flushes_by_cap = stats.flushes_by_cap,
        flushes_by_window = stats.flushes_by_window,
        flushes_by_disconnect = stats.flushes_by_disconnect,
        "pty coalescer thread exited"
    );
    // `sink` drops here: the frontend channel observes end-of-stream.
}

/// Waiter thread body: process-handle wait, then self-exit teardown.
fn run_waiter(
    shared: &Arc<SessionShared>,
    mut child: Box<dyn Child + Send + Sync>,
    on_self_exit: Box<dyn FnOnce(ExitInfo) + Send>,
) {
    // R-006.1: child exit is detected via process wait on the child handle,
    // never reader EOF (which portable-pty may not deliver on Windows).
    let exit_code = match child.wait() {
        Ok(status) => Some(status.exit_code() as i32),
        Err(e) => {
            warn!(pane_id = %shared.pane_id, error = %e, "child wait failed");
            None
        }
    };
    info!(pane_id = %shared.pane_id, exit_code, "pane child exited");

    // Exit notification fires only when the child ended on its own: if kill
    // or shutdown already claimed teardown, this is a no-op (R-006.2).
    if shared.control.claim_teardown() {
        shared.run_teardown(true);
        // Strictly after run_teardown's coalescer join, i.e. after the
        // final output flush (R-006.3).
        on_self_exit(ExitInfo {
            pane_id: shared.pane_id.clone(),
            exit_code,
        });
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::*;

    #[test]
    fn test_pause_and_resume_report_transitions_and_idempotence() {
        let control = PaneControl::new();
        assert!(!control.is_paused());

        assert!(control.pause(), "first pause transitions");
        assert!(control.is_paused());
        assert!(!control.pause(), "second pause is a no-op");

        assert!(control.resume(), "first resume transitions");
        assert!(!control.is_paused());
        assert!(!control.resume(), "second resume is a no-op");
    }

    #[test]
    fn test_claim_teardown_succeeds_exactly_once() {
        let control = PaneControl::new();
        assert!(!control.is_claimed());
        assert!(control.claim_teardown());
        assert!(control.is_claimed());
        assert!(!control.claim_teardown());
        assert!(!control.claim_teardown());
    }

    #[test]
    fn test_wait_while_paused_returns_immediately_when_running() {
        let control = PaneControl::new();
        // Running state: must not block.
        control.wait_while_paused();
    }

    #[test]
    fn test_begin_drain_releases_a_paused_waiter() {
        let control = std::sync::Arc::new(PaneControl::new());
        control.pause();

        let waiter = {
            let control = std::sync::Arc::clone(&control);
            std::thread::spawn(move || {
                control.wait_while_paused();
            })
        };
        // Give the waiter time to block on the condvar.
        std::thread::sleep(Duration::from_millis(50));
        assert!(!waiter.is_finished(), "waiter should be gated while paused");

        control.begin_drain();
        waiter.join().expect("drain must release the paused waiter");
        // Still nominally paused, but draining overrides the gate.
        assert!(control.is_paused());
    }

    #[test]
    fn test_resume_releases_a_paused_waiter() {
        let control = std::sync::Arc::new(PaneControl::new());
        control.pause();

        let waiter = {
            let control = std::sync::Arc::clone(&control);
            std::thread::spawn(move || {
                control.wait_while_paused();
            })
        };
        std::thread::sleep(Duration::from_millis(50));
        assert!(!waiter.is_finished(), "waiter should be gated while paused");

        control.resume();
        waiter
            .join()
            .expect("resume must release the paused waiter");
    }

    #[test]
    fn test_id8_truncates_uuid_and_tolerates_short_ids() {
        let full = PaneId("0123456789abcdef".to_string());
        assert_eq!(id8(&full), "01234567");
        let short = PaneId("abc".to_string());
        assert_eq!(id8(&short), "abc");
    }
}
