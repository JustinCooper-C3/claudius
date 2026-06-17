//! In-memory cache for parsed JSONL session messages.
//!
//! Avoids re-parsing large JSONL files on every pagination request.
//! The cache is keyed by file path, validated by file mtime, and
//! auto-expires entries after a configurable TTL.
//!
//! # Thread safety
//!
//! Uses `std::sync::Mutex` (sync-only, no `.await` crossing) per
//! the project's cancellation safety policy.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};
use std::time::{Instant, SystemTime};

use std::sync::Arc;

use crate::core::browser::error::Result;
use crate::core::browser::types::SessionMessage;

/// TTL for cached entries in seconds.
#[cfg(not(test))]
const CACHE_TTL_SECS: u64 = 60;

/// Shorter TTL for tests to make TTL expiry testable.
#[cfg(test)]
const CACHE_TTL_SECS: u64 = 1;

/// A cached parsed session.
struct CachedSession {
    /// Parsed and deduplicated messages, wrapped in Arc for cheap cloning.
    messages: Arc<Vec<SessionMessage>>,
    /// File modification time at the time of caching.
    file_mtime: SystemTime,
    /// When this entry was cached (monotonic clock).
    cached_at: Instant,
}

/// Module-level static cache. Keyed by canonical file path.
static SESSION_CACHE: LazyLock<Mutex<HashMap<PathBuf, CachedSession>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Get parsed messages from cache, or parse the file and cache the result.
///
/// Cache hit requires: path match + mtime match + TTL not expired.
/// Returns an `Arc<Vec<SessionMessage>>` for O(1) cloning.
pub fn get_or_parse(file_path: &str) -> Result<Arc<Vec<SessionMessage>>> {
    let path = PathBuf::from(file_path);

    // Read file mtime for validation
    let file_mtime = std::fs::metadata(&path)
        .and_then(|m| m.modified())
        .unwrap_or(SystemTime::UNIX_EPOCH);

    // Check cache under lock
    {
        let cache = SESSION_CACHE.lock().expect("session cache lock poisoned");
        if let Some(entry) = cache.get(&path) {
            let age = entry.cached_at.elapsed().as_secs();
            if entry.file_mtime == file_mtime && age < CACHE_TTL_SECS {
                tracing::debug!(
                    file = %file_path,
                    age_secs = age,
                    message_count = entry.messages.len(),
                    "session cache hit"
                );
                return Ok(Arc::clone(&entry.messages));
            }
            tracing::debug!(
                file = %file_path,
                mtime_match = (entry.file_mtime == file_mtime),
                age_secs = age,
                "session cache miss (stale)"
            );
        }
    }

    // Cache miss: parse the full file
    tracing::debug!(file = %file_path, "session cache miss, parsing file");
    let messages = super::jsonl_parser::load_session(file_path)?;
    let arc_messages = Arc::new(messages);

    // Store in cache
    {
        let mut cache = SESSION_CACHE.lock().expect("session cache lock poisoned");
        cache.insert(
            path,
            CachedSession {
                messages: Arc::clone(&arc_messages),
                file_mtime,
                cached_at: Instant::now(),
            },
        );
    }

    Ok(arc_messages)
}

/// Remove a specific entry from the cache.
pub fn evict(file_path: &str) {
    let path = PathBuf::from(file_path);
    let mut cache = SESSION_CACHE.lock().expect("session cache lock poisoned");
    cache.remove(&path);
}

/// Flush all cache entries.
pub fn clear() {
    let mut cache = SESSION_CACHE.lock().expect("session cache lock poisoned");
    cache.clear();
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn write_temp_jsonl(lines: &[&str]) -> tempfile::NamedTempFile {
        let mut f = tempfile::NamedTempFile::with_suffix(".jsonl").unwrap();
        for line in lines {
            writeln!(f, "{}", line).unwrap();
        }
        f.flush().unwrap();
        f
    }

    fn make_user_line(uuid: &str, text: &str) -> String {
        format!(
            r#"{{"type":"user","uuid":"{}","sessionId":"s1","message":{{"role":"user","content":"{}"}}}}"#,
            uuid, text
        )
    }

    #[test]
    fn test_cache_hit_returns_same_data() {
        clear();
        let line = make_user_line("u1", "hello");
        let f = write_temp_jsonl(&[&line]);
        let path = f.path().to_str().unwrap();

        let first = get_or_parse(path).unwrap();
        let second = get_or_parse(path).unwrap();

        assert_eq!(first.len(), 1);
        assert_eq!(first.len(), second.len());
        // Same Arc pointer
        assert!(Arc::ptr_eq(&first, &second));
    }

    #[test]
    fn test_mtime_change_triggers_reparse() {
        clear();
        let line1 = make_user_line("u1", "original");
        let f = write_temp_jsonl(&[&line1]);
        let path_str = f.path().to_str().unwrap().to_string();

        let first = get_or_parse(&path_str).unwrap();
        assert_eq!(first.len(), 1);

        // Modify the file (changes mtime)
        // Small sleep to ensure mtime changes on Windows (1-second resolution)
        std::thread::sleep(std::time::Duration::from_millis(1100));
        let line2 = make_user_line("u2", "added");
        {
            let mut file = std::fs::OpenOptions::new()
                .append(true)
                .open(f.path())
                .unwrap();
            writeln!(file, "{}", line2).unwrap();
            file.flush().unwrap();
        }

        let second = get_or_parse(&path_str).unwrap();
        assert_eq!(second.len(), 2, "should have re-parsed with new content");
        // Different Arc pointer (re-parsed)
        assert!(!Arc::ptr_eq(&first, &second));
    }

    #[test]
    fn test_evict_removes_entry() {
        clear();
        let line = make_user_line("u1", "hello");
        let f = write_temp_jsonl(&[&line]);
        let path = f.path().to_str().unwrap();

        let first = get_or_parse(path).unwrap();
        evict(path);
        let second = get_or_parse(path).unwrap();

        // Both return correct data but different Arc pointers (re-parsed)
        assert_eq!(first.len(), second.len());
        assert!(!Arc::ptr_eq(&first, &second));
    }

    #[test]
    fn test_clear_flushes_all() {
        clear();
        let line = make_user_line("u1", "hello");
        let f1 = write_temp_jsonl(&[&line]);
        let f2 = write_temp_jsonl(&[&line]);

        let _ = get_or_parse(f1.path().to_str().unwrap()).unwrap();
        let _ = get_or_parse(f2.path().to_str().unwrap()).unwrap();

        clear();

        // After clear, next call should re-parse (no panic, correct result)
        let result = get_or_parse(f1.path().to_str().unwrap()).unwrap();
        assert_eq!(result.len(), 1);
    }

    #[test]
    fn test_ttl_expiry_triggers_reparse() {
        clear();
        let line = make_user_line("u1", "hello");
        let f = write_temp_jsonl(&[&line]);
        let path = f.path().to_str().unwrap();

        let first = get_or_parse(path).unwrap();
        assert_eq!(first.len(), 1);

        // Sleep past the test TTL (1 second)
        std::thread::sleep(std::time::Duration::from_millis(1200));

        let second = get_or_parse(path).unwrap();
        assert_eq!(second.len(), 1);
        // Should have re-parsed (different Arc pointer) even though file didn't change
        assert!(!Arc::ptr_eq(&first, &second));
    }

    #[test]
    fn test_concurrent_access_no_panic() {
        clear();
        let line = make_user_line("u1", "hello");
        let f = write_temp_jsonl(&[&line]);
        let path = f.path().to_str().unwrap().to_string();

        let handles: Vec<_> = (0..4)
            .map(|_| {
                let p = path.clone();
                std::thread::spawn(move || get_or_parse(&p).unwrap())
            })
            .collect();

        for h in handles {
            let result = h.join().unwrap();
            assert_eq!(result.len(), 1);
        }
    }
}
