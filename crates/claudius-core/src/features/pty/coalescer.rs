//! Output coalescer: batches raw PTY reads into meaningful Channel chunks.
//!
//! The per-pane raw reader thread pushes small `Vec<u8>` fragments into a
//! bounded channel; [`run_coalescer`] accumulates them until a short time
//! window elapses or a byte cap is reached, then flushes one chunk to the
//! [`OutputSink`]. This keeps each IPC message meaningful instead of
//! per-read fragments (R-002.2) while never delaying a lone small write
//! beyond one window.
//!
//! Bytes pass through verbatim and in order: no UTF-8 validation, no
//! re-encoding (R-002.4). Chunk boundaries may split escape sequences and
//! multi-byte codepoints; xterm.js reassembles them.

use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};

use crate::core::pty::traits::OutputSink;

/// How long a flush may wait for more bytes once the first byte of a batch
/// arrives.
///
/// Tuning constant (design Key Decision 6): single source of truth together
/// with [`COALESCE_MAX_BYTES`]; adjust here after profiling. Config-file
/// exposure is deferred until profiling proves a need.
pub const COALESCE_WINDOW: Duration = Duration::from_millis(4);

/// Hard cap per Channel message.
///
/// Tuning constant (design Key Decision 6): single source of truth together
/// with [`COALESCE_WINDOW`]; adjust here after profiling.
pub const COALESCE_MAX_BYTES: usize = 64 * 1024;

/// Coalescing parameters. Defaults to the tuning constants; tests shrink
/// the window to keep themselves fast.
#[derive(Debug, Clone, Copy)]
pub struct CoalesceConfig {
    /// Maximum time a batch waits for more bytes after its first fragment.
    pub window: Duration,
    /// Maximum bytes per flushed chunk.
    pub max_bytes: usize,
}

impl Default for CoalesceConfig {
    fn default() -> Self {
        Self {
            window: COALESCE_WINDOW,
            max_bytes: COALESCE_MAX_BYTES,
        }
    }
}

/// Counters describing one coalescer run, logged at `debug` when the
/// coalescer thread exits (R-007.5).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CoalesceStats {
    /// Total chunks flushed to the sink.
    pub chunks_flushed: u64,
    /// Total bytes delivered across all chunks.
    pub bytes_total: u64,
    /// Flushes caused by reaching the byte cap.
    pub flushes_by_cap: u64,
    /// Flushes caused by the window deadline elapsing.
    pub flushes_by_window: u64,
    /// Flushes caused by channel disconnect (final drain).
    pub flushes_by_disconnect: u64,
}

/// Why the current batch stopped accumulating.
enum BatchEnd {
    Cap,
    Window,
    Disconnect,
}

/// Run the coalescing loop until the channel disconnects or the sink
/// closes.
///
/// Free function over plain std channels so unit tests drive it with a
/// `MockOutputSink` and no PTY involved (design Section 5). Returns the
/// run's [`CoalesceStats`] for the caller to log.
///
/// Loop semantics (R-002.2, R-002.4, R-002.5):
/// - The first fragment of a batch arms a deadline of `now + window`;
///   accumulation continues until the deadline fires, the batch reaches
///   `max_bytes` (flush immediately; excess starts the next batch), or the
///   channel disconnects (flush pending bytes, then exit).
/// - A lone small write waits at most one window.
/// - `sink.send()` returning `false` (closed sink) exits the loop cleanly;
///   dropping the receiver then unblocks the raw reader's next send.
pub fn run_coalescer(
    rx: Receiver<Vec<u8>>,
    sink: &dyn OutputSink,
    cfg: CoalesceConfig,
) -> CoalesceStats {
    let mut stats = CoalesceStats::default();
    // Excess bytes beyond the cap, carried into the next batch.
    let mut pending: Vec<u8> = Vec::new();

    loop {
        // Start a batch: carried-over excess, or block for the first
        // fragment of fresh output.
        let mut batch = if pending.is_empty() {
            match rx.recv() {
                Ok(first) => first,
                // Disconnected with nothing pending: reader is gone and
                // everything has been flushed.
                Err(_) => break,
            }
        } else {
            std::mem::take(&mut pending)
        };

        // Accumulate until cap, window, or disconnect.
        let deadline = Instant::now() + cfg.window;
        let mut end = BatchEnd::Cap;
        while batch.len() < cfg.max_bytes {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                end = BatchEnd::Window;
                break;
            }
            match rx.recv_timeout(remaining) {
                Ok(fragment) => batch.extend_from_slice(&fragment),
                Err(RecvTimeoutError::Timeout) => {
                    end = BatchEnd::Window;
                    break;
                }
                Err(RecvTimeoutError::Disconnected) => {
                    end = BatchEnd::Disconnect;
                    break;
                }
            }
        }

        // Flush at most max_bytes; the excess starts the next batch with a
        // fresh window.
        if batch.len() > cfg.max_bytes {
            pending = batch.split_off(cfg.max_bytes);
        }

        if !batch.is_empty() {
            stats.chunks_flushed += 1;
            stats.bytes_total += batch.len() as u64;
            match end {
                BatchEnd::Cap => stats.flushes_by_cap += 1,
                BatchEnd::Window => stats.flushes_by_window += 1,
                BatchEnd::Disconnect => stats.flushes_by_disconnect += 1,
            }
            if !sink.send(batch) {
                // Sink closed: stop cleanly (no panic, no spin). Dropping
                // `rx` on return makes the raw reader's next send fail,
                // which stops the reader loop too (R-002.5).
                break;
            }
        }

        if matches!(end, BatchEnd::Disconnect) {
            // Flush any carried-over excess before exiting.
            if !pending.is_empty() {
                let final_chunk = std::mem::take(&mut pending);
                stats.chunks_flushed += 1;
                stats.bytes_total += final_chunk.len() as u64;
                stats.flushes_by_disconnect += 1;
                let _ = sink.send(final_chunk);
            }
            break;
        }
    }

    stats
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;
    use std::time::Duration;

    use super::*;
    use crate::core::pty::traits::testutil::MockOutputSink;

    /// Short window so tests stay fast while still exercising the deadline.
    fn test_config() -> CoalesceConfig {
        CoalesceConfig {
            window: Duration::from_millis(20),
            max_bytes: 64,
        }
    }

    #[test]
    fn test_single_small_write_flushes_after_one_window() {
        let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(16);
        let sink = MockOutputSink::new();
        tx.send(b"hello".to_vec()).unwrap();
        drop(tx);

        let stats = run_coalescer(rx, &sink, test_config());

        assert_eq!(sink.chunks(), vec![b"hello".to_vec()]);
        assert_eq!(stats.chunks_flushed, 1);
        assert_eq!(stats.bytes_total, 5);
    }

    #[test]
    fn test_fragments_within_window_coalesce_into_one_chunk() {
        let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(16);
        let sink = MockOutputSink::new();
        tx.send(b"ab".to_vec()).unwrap();
        tx.send(b"cd".to_vec()).unwrap();
        tx.send(b"ef".to_vec()).unwrap();
        drop(tx);

        let stats = run_coalescer(rx, &sink, test_config());

        assert_eq!(sink.chunks(), vec![b"abcdef".to_vec()]);
        assert_eq!(stats.chunks_flushed, 1);
        assert_eq!(stats.flushes_by_disconnect, 1);
    }

    #[test]
    fn test_cap_flushes_immediately_and_excess_starts_next_batch() {
        let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(16);
        let sink = MockOutputSink::new();
        // 100 bytes against a 64-byte cap: one cap flush + one 36-byte tail.
        tx.send(vec![0xAB; 100]).unwrap();
        drop(tx);

        let stats = run_coalescer(rx, &sink, test_config());

        let chunks = sink.chunks();
        assert_eq!(chunks.len(), 2);
        assert_eq!(chunks[0].len(), 64);
        assert_eq!(chunks[1].len(), 36);
        assert_eq!(stats.flushes_by_cap, 1);
        assert_eq!(stats.bytes_total, 100);
    }

    #[test]
    fn test_binary_passthrough_verbatim_across_chunk_boundaries() {
        let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(16);
        let sink = MockOutputSink::new();
        // An ANSI escape sequence split across fragments, plus invalid
        // UTF-8 bytes: everything must reassemble byte-identical.
        let payload: Vec<u8> = [
            b"\x1b[38;2;25".as_slice(),
            b"5;0;0m".as_slice(),
            &[0xFF, 0xFE, 0x00, 0x9B],
            "héllo".as_bytes(),
        ]
        .concat();
        tx.send(payload[..7].to_vec()).unwrap();
        tx.send(payload[7..13].to_vec()).unwrap();
        tx.send(payload[13..].to_vec()).unwrap();
        drop(tx);

        run_coalescer(rx, &sink, test_config());

        assert_eq!(sink.concatenated(), payload);
    }

    #[test]
    fn test_order_preserved_across_many_fragments() {
        let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(64);
        let sink = MockOutputSink::new();
        let mut expected = Vec::new();
        for i in 0..50u8 {
            let fragment = vec![i; 5];
            expected.extend_from_slice(&fragment);
            tx.send(fragment).unwrap();
        }
        drop(tx);

        run_coalescer(rx, &sink, test_config());

        assert_eq!(sink.concatenated(), expected);
    }

    #[test]
    fn test_closed_sink_terminates_loop_cleanly() {
        let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(16);
        let sink = MockOutputSink::new();
        sink.close();
        tx.send(b"dropped on the floor".to_vec()).unwrap();

        let stats = run_coalescer(rx, &sink, test_config());

        // The loop exited (no panic, no spin) without recording a delivery.
        assert_eq!(sink.chunk_count(), 0);
        // The flush was attempted (counted) but the send returned false.
        assert_eq!(stats.chunks_flushed, 1);
        // tx still alive: proves the loop exited because of the sink, not
        // the channel.
        drop(tx);
    }

    #[test]
    fn test_disconnect_flushes_pending_bytes() {
        let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(16);
        let sink = MockOutputSink::new();
        tx.send(b"tail bytes".to_vec()).unwrap();
        drop(tx); // disconnect with bytes still queued

        let stats = run_coalescer(rx, &sink, test_config());

        assert_eq!(sink.concatenated(), b"tail bytes".to_vec());
        assert_eq!(stats.flushes_by_disconnect, 1);
    }

    #[test]
    fn test_stats_counts_are_consistent() {
        let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(16);
        let sink = MockOutputSink::new();
        tx.send(vec![1; 64]).unwrap(); // exactly one cap flush
        tx.send(vec![2; 3]).unwrap(); // tail flushed on disconnect
        drop(tx);

        let stats = run_coalescer(rx, &sink, test_config());

        assert_eq!(stats.chunks_flushed, 2);
        assert_eq!(stats.bytes_total, 67);
        assert_eq!(
            stats.flushes_by_cap + stats.flushes_by_window + stats.flushes_by_disconnect,
            stats.chunks_flushed
        );
    }

    #[test]
    fn test_lone_small_write_flushes_by_window_while_sender_stays_alive() {
        // The disconnect-based tests above flush because the channel closes;
        // this one proves the window deadline itself fires: the sender stays
        // alive and idle, so the only way the chunk can reach the sink is a
        // window-cause flush (a lone small write waits at most one window).
        let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(16);
        let sink = MockOutputSink::new();
        let worker = {
            let sink = sink.clone();
            std::thread::spawn(move || run_coalescer(rx, &sink, test_config()))
        };

        let sent_at = std::time::Instant::now();
        tx.send(b"ping".to_vec()).unwrap();

        // Generous deadline (50x the 20 ms test window): CI-safe while still
        // proving the flush did not wait for cap bytes or a disconnect.
        let deadline = sent_at + Duration::from_secs(1);
        while sink.chunk_count() == 0 {
            assert!(
                std::time::Instant::now() < deadline,
                "lone small write was not flushed within the window deadline"
            );
            std::thread::sleep(Duration::from_millis(1));
        }
        assert_eq!(sink.chunks(), vec![b"ping".to_vec()]);

        drop(tx);
        let stats = worker.join().expect("coalescer thread must exit cleanly");
        assert_eq!(stats.flushes_by_window, 1);
        assert_eq!(stats.flushes_by_disconnect, 0);
    }

    #[test]
    fn test_constants_are_the_documented_defaults() {
        let cfg = CoalesceConfig::default();
        assert_eq!(cfg.window, Duration::from_millis(4));
        assert_eq!(cfg.max_bytes, 64 * 1024);
    }
}
