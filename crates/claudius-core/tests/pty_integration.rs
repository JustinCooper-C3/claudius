//! PTY integration suite: real ConPTY spawns of `cmd.exe` (never `claude`),
//! exercising spawn, output streaming, tree kill, console-host cleanup,
//! failure cleanup, exit detection, and flow control end to end.
//!
//! Windows-gated: ConPTY and Job Objects exist only there, and only Windows
//! is built and supported in this milestone. Runs via
//! `cargo test -p claudius-core` (never `-p claudius`, which crashes with
//! STATUS_ENTRYPOINT_NOT_FOUND).
//!
//! Every spawned session is wrapped in the harness [`common::KillOnDrop`]
//! guard, so a red or panicking test still tears the process tree down.
//! Scenarios that observe process-global state hold the harness serial
//! guard. Every wait is deadline-bounded; no scenario runs longer than
//! ~30 seconds.
#![cfg(windows)]

mod common;

use std::sync::Arc;
use std::time::{Duration, Instant};

use claudius_core::core::pty::{PaneId, PtyError, PtyManager, SpawnConfig};
use claudius_core::features::pty::{PaneRegistry, PtySession};

use common::{
    answer_cursor_probe, bind_system_conpty, cmd_echo, cmd_exit, cmd_line_producer,
    cmd_ping_long_runner, console_hosts_of, descendants_of, find_subslice, pid_alive, serial_guard,
    wait_until, ExitRecorder, KillOnDrop, RecordingSink,
};

/// Bound for output to start flowing after a spawn.
const OUTPUT_DEADLINE: Duration = Duration::from_secs(10);

/// R-005.2 bound: kill completes within single-digit seconds.
const TEARDOWN_DEADLINE: Duration = Duration::from_secs(5);

/// Spawn a session through the harness, panicking with context on failure.
///
/// Binds the system ConPTY (never a sideloaded conpty.dll) and answers the
/// inherit-cursor probe so the child actually starts (see common/mod.rs).
fn spawn_guarded(
    cmd: portable_pty::CommandBuilder,
    sink: &RecordingSink,
    recorder: &ExitRecorder,
) -> KillOnDrop {
    bind_system_conpty();
    let session = PtySession::spawn(
        PaneId::new(),
        cmd,
        120,
        30,
        Box::new(sink.clone()),
        recorder.hook(sink.clone()),
    )
    .expect("ConPTY spawn of cmd.exe should succeed");
    let session = KillOnDrop::new(session);
    answer_cursor_probe(&session, sink);
    session
}

// ---------------------------------------------------------------------------
// Scenario 1: spawn/output/kill smoke (R-001, R-002, R-005.2)
// ---------------------------------------------------------------------------

#[test]
fn test_spawn_streams_echo_marker_and_teardown_is_bounded() {
    let _serial = serial_guard();
    let sink = RecordingSink::new();
    let recorder = ExitRecorder::new();
    let marker = "claudius-pty-integration-marker";

    let session = spawn_guarded(cmd_echo(marker), &sink, &recorder);
    let child_pid = session.pid();

    // The marker must arrive through the recording sink (raw ConPTY bytes
    // pass through the reader and coalescer verbatim).
    assert!(
        wait_until(OUTPUT_DEADLINE, || sink.contains(marker.as_bytes())),
        "echo marker never arrived through the sink; got {:?}",
        String::from_utf8_lossy(&sink.concatenated())
    );

    // Kill (or reap, if the short-lived child already self-exited and
    // claimed teardown) must complete within the R-005.2 bound.
    let started = Instant::now();
    session.teardown(true);
    let elapsed = started.elapsed();
    assert!(
        elapsed < TEARDOWN_DEADLINE,
        "teardown took {elapsed:?}, exceeding the bounded-kill requirement"
    );

    // The child is gone after teardown.
    assert!(
        wait_until(TEARDOWN_DEADLINE, || !pid_alive(child_pid)),
        "cmd.exe child {child_pid} survived teardown"
    );
}

// ---------------------------------------------------------------------------
// Scenario 2: Job Object tree kill including grandchildren (R-005.1), and
// kill emits no exit event (R-006.2 inverse, asserted for T-018 scope too)
// ---------------------------------------------------------------------------

#[test]
fn test_kill_terminates_grandchild_tree_and_emits_no_exit_event() {
    let _serial = serial_guard();
    let sink = RecordingSink::new();
    let recorder = ExitRecorder::new();

    // cmd.exe (child) runs ping.exe (grandchild) as a ~30 s long-runner.
    let session = spawn_guarded(cmd_ping_long_runner(30), &sink, &recorder);
    let child_pid = session.pid();

    // Capture the grandchild pid via Toolhelp enumeration.
    let mut grandchild_pid: u32 = 0;
    assert!(
        wait_until(OUTPUT_DEADLINE, || {
            match descendants_of(child_pid)
                .into_iter()
                .find(|p| p.name == "ping.exe")
            {
                Some(ping) => {
                    grandchild_pid = ping.pid;
                    true
                }
                None => false,
            }
        }),
        "ping.exe grandchild never appeared under cmd.exe {child_pid}"
    );

    // Explicit kill claims the teardown token and closes the Job Object.
    assert!(
        session.teardown(true),
        "kill should win the teardown claim while the long-runner is alive"
    );

    // KILL_ON_JOB_CLOSE: no member of the tree survives.
    assert!(
        wait_until(TEARDOWN_DEADLINE, || !pid_alive(child_pid)
            && !pid_alive(grandchild_pid)),
        "process tree survived the job close (cmd alive: {}, ping alive: {})",
        pid_alive(child_pid),
        pid_alive(grandchild_pid)
    );

    // Kill (frontend-initiated) must not produce a self-exit notification:
    // the exit event means "the child ended on its own". The waiter thread
    // wakes from the job kill but loses the teardown claim.
    std::thread::sleep(Duration::from_millis(500));
    assert!(
        recorder.exits().is_empty(),
        "explicit kill must not emit an exit notification"
    );
}

// ---------------------------------------------------------------------------
// Scenario 3: no console host survives the kill (R-005.3)
// ---------------------------------------------------------------------------

#[test]
fn test_kill_leaves_no_console_host_behind() {
    let _serial = serial_guard();
    let test_pid = std::process::id();
    let baseline = console_hosts_of(test_pid);

    let sink = RecordingSink::new();
    let recorder = ExitRecorder::new();
    let session = spawn_guarded(cmd_ping_long_runner(30), &sink, &recorder);

    // ConPTY spawns one conhost/OpenConsole per pseudo-console as a child
    // of this test process. If none ever appears, enumeration is not
    // feasible in this environment: skip with a log line (per the task).
    let appeared = wait_until(OUTPUT_DEADLINE, || {
        console_hosts_of(test_pid).difference(&baseline).count() > 0
    });
    if !appeared {
        eprintln!(
            "SKIP: no conhost/OpenConsole child observable for this pane; \
             console-host enumeration not feasible in this environment"
        );
        return;
    }

    session.teardown(true);

    // Drain-then-close: the pane's console host exits with its
    // pseudo-console; only baseline hosts may remain.
    assert!(
        wait_until(OUTPUT_DEADLINE, || {
            console_hosts_of(test_pid).is_subset(&baseline)
        }),
        "console host(s) survived the pane kill: {:?}",
        console_hosts_of(test_pid)
            .difference(&baseline)
            .collect::<Vec<_>>()
    );
}

// ---------------------------------------------------------------------------
// Harness self-check: a red (panicking) test must not leak processes
// (requirements testing rules: drop guards verified)
// ---------------------------------------------------------------------------

#[test]
fn test_kill_on_drop_guard_reaps_the_tree_when_a_test_panics() {
    let _serial = serial_guard();
    let sink = RecordingSink::new();
    let recorder = ExitRecorder::new();
    let pid_slot = std::sync::Mutex::new(0u32);

    // Simulate a failing test body holding a live pane: the panic unwinds
    // through KillOnDrop, which must tear the process tree down.
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let session = spawn_guarded(cmd_ping_long_runner(30), &sink, &recorder);
        *pid_slot.lock().unwrap() = session.pid();
        panic!("intentional red test with a live pane");
    }));
    assert!(result.is_err(), "the simulated test body must panic");

    let child_pid = *pid_slot.lock().unwrap();
    assert_ne!(child_pid, 0, "pane must have spawned before the panic");
    assert!(
        wait_until(TEARDOWN_DEADLINE, || !pid_alive(child_pid)),
        "drop guard failed to reap cmd.exe {child_pid} after a panicking test"
    );
}

// ---------------------------------------------------------------------------
// Scenario 4: failing spawns leave nothing behind (R-001.6)
// ---------------------------------------------------------------------------

#[tokio::test]
async fn test_registry_spawn_with_missing_cwd_fails_and_leaves_registry_empty() {
    let recorder = ExitRecorder::new();
    let registry = PaneRegistry::new(Arc::new(recorder.clone()));

    let config = SpawnConfig {
        cwd: "C:/definitely/not/a/real/dir/claudius-pty-integration".to_string(),
        config_dir: None,
        resume_session_id: None,
        cols: 80,
        rows: 24,
    };
    let err = registry
        .spawn(config, Box::new(RecordingSink::new()))
        .await
        .expect_err("spawn into a nonexistent cwd must fail");

    assert!(matches!(err, PtyError::SpawnFailed { .. }));
    assert_eq!(registry.pane_count(), 0, "no registry entry may remain");
    assert!(
        recorder.exits().is_empty(),
        "no exit event for a failed spawn"
    );
}

#[test]
fn test_failed_spawn_of_missing_program_cleans_up_its_console() {
    let _serial = serial_guard();
    bind_system_conpty();
    let test_pid = std::process::id();
    let baseline = console_hosts_of(test_pid);

    // openpty succeeds (a console host is created), then CreateProcess
    // fails: the drop-guarded error path must close the pseudo-console so
    // no Job Object handle, console host, or thread leaks (R-001.6).
    let cmd = portable_pty::CommandBuilder::new("claudius-no-such-program-xyz.exe");
    let sink = RecordingSink::new();
    let recorder = ExitRecorder::new();
    // `PtySession` has no Debug impl, so unwrap the error arm by hand.
    let result = PtySession::spawn(
        PaneId::new(),
        cmd,
        80,
        24,
        Box::new(sink.clone()),
        recorder.hook(sink.clone()),
    );
    match result {
        Ok(session) => {
            // Defensive: never leak a console on the unexpected path.
            session.teardown(true);
            panic!("spawning a nonexistent program must fail");
        }
        Err(err) => assert!(matches!(err, PtyError::SpawnFailed { .. })),
    }

    // Any console host created for the failed spawn must be gone again.
    assert!(
        wait_until(OUTPUT_DEADLINE, || {
            console_hosts_of(test_pid).is_subset(&baseline)
        }),
        "failed spawn leaked console host(s): {:?}",
        console_hosts_of(test_pid)
            .difference(&baseline)
            .collect::<Vec<_>>()
    );
    assert_eq!(sink.chunk_count(), 0, "no output for a failed spawn");
    assert!(
        recorder.exits().is_empty(),
        "no exit event for a failed spawn"
    );
}

// ---------------------------------------------------------------------------
// Scenario 5: exit detection via process wait (R-006.1 .. R-006.4)
// ---------------------------------------------------------------------------

#[test]
fn test_self_exit_delivers_exit_code_after_final_flush() {
    let _serial = serial_guard();
    let sink = RecordingSink::new();
    let recorder = ExitRecorder::new();

    let session = spawn_guarded(cmd_exit(7), &sink, &recorder);

    // R-006.1: the waiter thread detects exit via child.wait() on the
    // process handle, never reader EOF (portable-pty may simply not deliver
    // EOF on the output reader after child exit on Windows); the
    // notification arriving at all exercises exactly that wait path.
    assert!(
        wait_until(OUTPUT_DEADLINE, || !recorder.exits().is_empty()),
        "self-exit notification never arrived"
    );
    let exits = recorder.exits();
    assert_eq!(exits.len(), 1, "exactly one exit notification per pane");
    let exit = &exits[0];
    assert_eq!(
        exit.info.exit_code,
        Some(7),
        "exit code must be captured from the process wait"
    );
    assert_eq!(
        &exit.info.pane_id,
        session.pane_id(),
        "exit notification must carry the pane id"
    );

    // R-006.3 flush-before-notify: the chunk count snapshotted at notify
    // time must equal the final count, i.e. no output ever follows the exit
    // notification.
    std::thread::sleep(Duration::from_millis(300));
    assert_eq!(
        exit.sink_chunks_at_exit,
        Some(sink.chunk_count()),
        "output arrived after the exit notification (flush-before-notify violated)"
    );

    // R-006.4: post-exit pane operations fail with typed errors instead of
    // silently succeeding. At the session layer those are WriteFailed and
    // ResizeFailed (resources released by teardown); the registry layer
    // additionally removes the entry in its self-exit hook so commands get
    // PTY_PANE_NOT_FOUND, which its unit tests pin.
    assert!(
        matches!(session.write(b"late"), Err(PtyError::WriteFailed { .. })),
        "post-exit write must return a typed error"
    );
    assert!(
        matches!(session.resize(100, 40), Err(PtyError::ResizeFailed { .. })),
        "post-exit resize must return a typed error"
    );
}

// ---------------------------------------------------------------------------
// Scenario 6: flow control pause/resume (R-004.1, R-004.2)
// ---------------------------------------------------------------------------

#[test]
fn test_pause_blocks_output_and_resume_flushes_everything_in_order() {
    let _serial = serial_guard();
    let sink = RecordingSink::new();
    let recorder = ExitRecorder::new();
    const LINES: u32 = 10_000;

    let session = spawn_guarded(cmd_line_producer("flowmark", LINES), &sink, &recorder);

    // Pause as soon as the stream starts flowing, i.e. mid-stream.
    assert!(
        wait_until(OUTPUT_DEADLINE, || sink.chunk_count() > 0),
        "producer output never started"
    );
    assert!(session.pause(), "pause must transition the gate");
    assert!(session.is_paused());

    // The in-flight fragments (bounded reader channel plus the read already
    // in progress) may still flush; wait for quiescence first.
    assert!(
        wait_until(Duration::from_secs(5), || {
            let before = sink.chunk_count();
            std::thread::sleep(Duration::from_millis(300));
            sink.chunk_count() == before
        }),
        "paused pane never quiesced"
    );

    // R-004.1: no further channel messages while paused; backpressure
    // accumulates in the OS pipe.
    let paused_chunks = sink.chunk_count();
    let paused_bytes = sink.concatenated().len();
    std::thread::sleep(Duration::from_millis(700));
    assert_eq!(
        sink.chunk_count(),
        paused_chunks,
        "sink received messages while the pane was paused"
    );

    // Mid-stream proof: the producer must not already have delivered its
    // final marker, otherwise nothing was actually blocked.
    let final_marker = format!("flowmark-{LINES}");
    assert!(
        !sink.contains(final_marker.as_bytes()),
        "producer finished before the pause took effect; nothing was blocked"
    );

    // R-004.2: resume restarts draining; everything not yet consumed is
    // delivered, nothing dropped, nothing reordered.
    assert!(session.resume(), "resume must transition the gate");
    assert!(
        wait_until(Duration::from_secs(20), || !recorder.exits().is_empty()),
        "producer never ran to completion after resume"
    );
    let bytes = sink.concatenated();
    assert!(
        bytes.len() > paused_bytes,
        "no bytes were delivered after resume"
    );
    assert!(
        find_subslice(&bytes, final_marker.as_bytes()).is_some(),
        "final marker missing after resume (bytes dropped)"
    );

    // Sampled markers must appear in strictly increasing positions across
    // the pause/resume cycle (order preserved). Searching each marker in
    // the remainder after the previous one enforces the ordering; the \r
    // terminator pins exact line numbers (flowmark-1 vs flowmark-1000).
    let mut cursor = 0usize;
    for n in [1u32, 2_500, 5_000, 7_500, LINES] {
        let needle = format!("flowmark-{n}\r");
        let pos = find_subslice(&bytes[cursor..], needle.as_bytes())
            .unwrap_or_else(|| panic!("marker {needle:?} missing or out of order after resume"));
        cursor += pos + needle.len();
    }
}
