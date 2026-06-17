//! Shared harness for the PTY integration suite (`pty_integration.rs`).
//!
//! The `#[cfg(test)] testutil` doubles in `core/pty/traits.rs` are compiled
//! only for the library's own unit tests and are not visible to integration
//! test crates, so this module carries the integration-grade equivalents
//! (design Test Strategy, Test Helpers table):
//!
//! - [`RecordingSink`]: an `OutputSink` that records every coalesced chunk.
//! - [`ExitRecorder`]: captures self-exit notifications (both as a
//!   `PtySession` `on_self_exit` hook and as an `ExitNotifier` for the
//!   registry), snapshotting the sink's chunk count at fire time so tests
//!   can assert flush-before-notify ordering.
//! - [`KillOnDrop`]: guard that tears a session down on drop, so a red or
//!   panicking test never litters the machine with consoles.
//! - Toolhelp32 snapshot process enumeration (dev-only `windows` feature)
//!   to find surviving children and console hosts by parent pid and name.
//!
//! Every spawned process in this suite is `cmd.exe`-based; the real `claude`
//! binary is never spawned (requirements Out of Scope).
//
// Unsafe justification (docs/standards.md unsafe policy): the Toolhelp32
// snapshot APIs (CreateToolhelp32Snapshot, Process32FirstW, Process32NextW,
// CloseHandle) are unsafe extern functions with no safe wrapper; they are
// used only by this test harness for process enumeration. Every unsafe
// block carries a SAFETY comment. The library crates keep their crate-root
// #[deny(unsafe_code)]; this is a separate test crate.
//
// Not every test binary exercises every helper; suppress per-binary
// dead-code noise for the shared harness.
#![allow(dead_code)]

use std::collections::HashSet;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use portable_pty::CommandBuilder;

use claudius_core::core::pty::{ExitInfo, ExitNotifier, OutputSink};
use claudius_core::features::pty::PtySession;

// ---------------------------------------------------------------------------
// ConPTY environment hardening
// ---------------------------------------------------------------------------

static BIND_SYSTEM_CONPTY: std::sync::Once = std::sync::Once::new();

/// Force portable-pty to bind the system (kernel32) ConPTY implementation.
///
/// portable-pty 0.9 prefers a sideloaded `conpty.dll` resolved through the
/// standard DLL search order, which includes `PATH`. Machines with WezTerm
/// (or another terminal that ships `conpty.dll` + `OpenConsole.exe`) on
/// `PATH` would silently bind that third-party console host, which forces
/// `win32-input-mode` (explicitly excluded by this spec) and hung this
/// suite's teardown. Stripping those directories from this test process's
/// `PATH` before the first `openpty` makes the crate's lazy loader fall
/// back to kernel32, which is the production-default path on clean
/// machines.
///
/// Must run before any ConPTY is opened; the loader binds once per process.
pub fn bind_system_conpty() {
    BIND_SYSTEM_CONPTY.call_once(|| {
        let Some(path) = std::env::var_os("PATH") else {
            return;
        };
        let cleaned: Vec<std::path::PathBuf> = std::env::split_paths(&path)
            .filter(|dir| !dir.join("conpty.dll").exists())
            .collect();
        if let Ok(new_path) = std::env::join_paths(cleaned) {
            std::env::set_var("PATH", new_path);
        }
    });
}

/// Answer the ConPTY cursor probe so the child can start.
///
/// portable-pty creates pseudo-consoles with `PSUEDOCONSOLE_INHERIT_CURSOR`:
/// the console host emits a Device Status Report request (`ESC[6n`) on the
/// output pipe and defers child startup until the embedding terminal
/// replies with a Cursor Position Report. xterm.js answers automatically in
/// production; this recording harness must answer by hand or every spawn
/// stalls before the child runs.
pub fn answer_cursor_probe(session: &PtySession, sink: &RecordingSink) {
    if wait_until(Duration::from_secs(5), || sink.contains(b"\x1b[6n")) {
        // Cursor Position Report: row 1, column 1.
        let _ = session.write(b"\x1b[1;1R");
    }
}

// ---------------------------------------------------------------------------
// Test serialization
// ---------------------------------------------------------------------------

static SERIAL: Mutex<()> = Mutex::new(());

/// Serialize integration scenarios that observe process-global state
/// (console-host children of the test process, process snapshots): the
/// default multi-threaded test runner would otherwise make conhost counts
/// racy across concurrently spawned panes.
pub fn serial_guard() -> MutexGuard<'static, ()> {
    SERIAL.lock().unwrap_or_else(PoisonError::into_inner)
}

// ---------------------------------------------------------------------------
// Polling helper
// ---------------------------------------------------------------------------

/// Poll `pred` every 25 ms until it returns `true` or `timeout` elapses.
/// Returns whether the predicate was satisfied (callers assert on it so
/// every wait in the suite is deadline-bounded).
pub fn wait_until(timeout: Duration, mut pred: impl FnMut() -> bool) -> bool {
    let deadline = Instant::now() + timeout;
    loop {
        if pred() {
            return true;
        }
        if Instant::now() >= deadline {
            return false;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
}

// ---------------------------------------------------------------------------
// RecordingSink
// ---------------------------------------------------------------------------

/// Integration-grade `OutputSink`: records every chunk, never closes.
/// Cheaply cloneable (shared state) so a test hands one clone to the
/// session and keeps another for assertions.
#[derive(Clone, Default)]
pub struct RecordingSink {
    inner: Arc<SinkState>,
}

#[derive(Default)]
struct SinkState {
    chunks: Mutex<Vec<Vec<u8>>>,
}

impl RecordingSink {
    pub fn new() -> Self {
        Self::default()
    }

    /// Number of chunks delivered so far.
    pub fn chunk_count(&self) -> usize {
        self.inner.chunks.lock().unwrap().len()
    }

    /// All delivered bytes concatenated in delivery order.
    pub fn concatenated(&self) -> Vec<u8> {
        self.inner.chunks.lock().unwrap().concat()
    }

    /// Whether the concatenated output contains `needle` as a byte
    /// substring.
    pub fn contains(&self, needle: &[u8]) -> bool {
        find_subslice(&self.concatenated(), needle).is_some()
    }
}

impl OutputSink for RecordingSink {
    fn send(&self, chunk: Vec<u8>) -> bool {
        self.inner.chunks.lock().unwrap().push(chunk);
        true
    }
}

/// First index of `needle` in `haystack`, byte-wise.
pub fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

// ---------------------------------------------------------------------------
// ExitRecorder
// ---------------------------------------------------------------------------

/// One captured exit notification.
#[derive(Clone, Debug)]
pub struct RecordedExit {
    pub info: ExitInfo,
    /// `Some(n)`: the observed sink had received `n` chunks when the
    /// notification fired (flush-before-notify ordering assertions).
    /// `None` when captured through the plain `ExitNotifier` path.
    pub sink_chunks_at_exit: Option<usize>,
}

/// Captures self-exit notifications from either seam: the `on_self_exit`
/// hook of a directly driven `PtySession`, or the `ExitNotifier` injected
/// into a `PaneRegistry`.
#[derive(Clone, Default)]
pub struct ExitRecorder {
    inner: Arc<ExitState>,
}

#[derive(Default)]
struct ExitState {
    exits: Mutex<Vec<RecordedExit>>,
}

impl ExitRecorder {
    pub fn new() -> Self {
        Self::default()
    }

    /// Build an `on_self_exit` hook that records the notification together
    /// with `sink`'s chunk count at fire time.
    pub fn hook(&self, sink: RecordingSink) -> Box<dyn FnOnce(ExitInfo) + Send> {
        let recorder = self.clone();
        Box::new(move |info: ExitInfo| {
            recorder.inner.exits.lock().unwrap().push(RecordedExit {
                info,
                sink_chunks_at_exit: Some(sink.chunk_count()),
            });
        })
    }

    /// All captured notifications, in order.
    pub fn exits(&self) -> Vec<RecordedExit> {
        self.inner.exits.lock().unwrap().clone()
    }
}

impl ExitNotifier for ExitRecorder {
    fn notify_exit(&self, info: ExitInfo) {
        self.inner.exits.lock().unwrap().push(RecordedExit {
            info,
            sink_chunks_at_exit: None,
        });
    }
}

// ---------------------------------------------------------------------------
// KillOnDrop
// ---------------------------------------------------------------------------

/// Guard wrapping a test-spawned [`PtySession`]: runs the claimed teardown
/// (Job Object close, drain-then-close, bounded joins) on drop, so a failed
/// or panicking test leaves no process tree or console host behind
/// (mandatory per the requirements testing rules). Teardown is claim-token
/// idempotent, so tests may also tear down explicitly before the guard
/// drops.
pub struct KillOnDrop {
    session: Option<PtySession>,
}

impl KillOnDrop {
    pub fn new(session: PtySession) -> Self {
        Self {
            session: Some(session),
        }
    }
}

impl std::ops::Deref for KillOnDrop {
    type Target = PtySession;

    fn deref(&self) -> &PtySession {
        self.session.as_ref().expect("session present until drop")
    }
}

impl Drop for KillOnDrop {
    fn drop(&mut self) {
        if let Some(session) = self.session.take() {
            session.teardown(true);
        }
    }
}

// ---------------------------------------------------------------------------
// cmd.exe command builders (deterministic output; never `claude`)
// ---------------------------------------------------------------------------

/// `cmd.exe /c <tail...>`.
pub fn cmd_command(tail: &[&str]) -> CommandBuilder {
    let mut cmd = CommandBuilder::new("cmd.exe");
    cmd.arg("/c");
    for arg in tail {
        cmd.arg(arg);
    }
    cmd
}

/// `cmd.exe /c echo <marker>`: prints the marker and exits immediately.
pub fn cmd_echo(marker: &str) -> CommandBuilder {
    cmd_command(&["echo", marker])
}

/// `cmd.exe /c ping -n <seconds+1> 127.0.0.1`: a long-runner whose `ping`
/// child is a grandchild of the pane (cmd.exe is the child, ping.exe the
/// grandchild), used for tree-kill scenarios.
pub fn cmd_ping_long_runner(seconds: u32) -> CommandBuilder {
    let count = (seconds + 1).to_string();
    cmd_command(&["ping", "-n", &count, "127.0.0.1"])
}

/// `cmd.exe /c exit <code>`: exits immediately with the given code.
pub fn cmd_exit(code: i32) -> CommandBuilder {
    cmd_command(&["exit", &code.to_string()])
}

/// `cmd.exe /c for /L %i in (1,1,<lines>) do @echo <prefix>-%i`: emits a
/// deterministic ordered marker sequence.
pub fn cmd_line_producer(prefix: &str, lines: u32) -> CommandBuilder {
    let body = format!("for /L %i in (1,1,{lines}) do @echo {prefix}-%i");
    cmd_command(&[&body])
}

// ---------------------------------------------------------------------------
// Toolhelp32 process enumeration (Windows only)
// ---------------------------------------------------------------------------

/// One row of a process snapshot.
#[derive(Clone, Debug)]
pub struct ProcessInfo {
    pub pid: u32,
    pub parent_pid: u32,
    /// Image name, lowercased (e.g. `"conhost.exe"`).
    pub name: String,
}

/// Snapshot every process on the system via Toolhelp32. Returns an empty
/// list when the snapshot itself fails (callers treat that as "enumeration
/// not feasible" and skip, per the task's skip clause).
#[cfg(windows)]
pub fn snapshot_processes() -> Vec<ProcessInfo> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    let mut processes = Vec::new();

    // SAFETY: TH32CS_SNAPPROCESS with pid 0 is the documented way to
    // snapshot all processes; the returned handle is owned here and closed
    // exactly once below.
    let Ok(snapshot) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }) else {
        return processes;
    };

    let mut entry = PROCESSENTRY32W {
        dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };

    // SAFETY: `snapshot` is a valid snapshot handle and `entry` is a fully
    // initialized PROCESSENTRY32W with dwSize set, as the API requires.
    if unsafe { Process32FirstW(snapshot, &mut entry) }.is_ok() {
        loop {
            let len = entry
                .szExeFile
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(entry.szExeFile.len());
            processes.push(ProcessInfo {
                pid: entry.th32ProcessID,
                parent_pid: entry.th32ParentProcessID,
                name: String::from_utf16_lossy(&entry.szExeFile[..len]).to_ascii_lowercase(),
            });
            // SAFETY: same valid handle and initialized entry as above;
            // iteration ends when the API reports no further entries.
            if unsafe { Process32NextW(snapshot, &mut entry) }.is_err() {
                break;
            }
        }
    }

    // SAFETY: `snapshot` was opened above, is valid, and is closed exactly
    // once here.
    let _ = unsafe { CloseHandle(snapshot) };

    processes
}

/// Whether a process with `pid` currently exists.
#[cfg(windows)]
pub fn pid_alive(pid: u32) -> bool {
    snapshot_processes().iter().any(|p| p.pid == pid)
}

/// Direct children of `parent_pid`.
#[cfg(windows)]
pub fn children_of(parent_pid: u32) -> Vec<ProcessInfo> {
    snapshot_processes()
        .into_iter()
        .filter(|p| p.parent_pid == parent_pid)
        .collect()
}

/// All transitive descendants of `root_pid` (BFS over a single snapshot).
#[cfg(windows)]
pub fn descendants_of(root_pid: u32) -> Vec<ProcessInfo> {
    let all = snapshot_processes();
    let mut result = Vec::new();
    let mut frontier = vec![root_pid];
    let mut seen = HashSet::new();
    while let Some(parent) = frontier.pop() {
        for proc in all.iter().filter(|p| p.parent_pid == parent) {
            // Guard against pathological parent-pid cycles from pid reuse.
            if seen.insert(proc.pid) {
                frontier.push(proc.pid);
                result.push(proc.clone());
            }
        }
    }
    result
}

/// Pids of console-host processes (`conhost.exe` / `openconsole.exe`)
/// whose parent is `parent_pid`. ConPTY spawns one per pseudo-console as a
/// child of the process that opened it (this test process).
#[cfg(windows)]
pub fn console_hosts_of(parent_pid: u32) -> HashSet<u32> {
    children_of(parent_pid)
        .into_iter()
        .filter(|p| p.name == "conhost.exe" || p.name == "openconsole.exe")
        .map(|p| p.pid)
        .collect()
}
