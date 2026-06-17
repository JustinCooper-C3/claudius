//! Wire types for the PTY domain.
//!
//! These shapes are the pinned cross-spec contract consumed verbatim by the
//! `20260610-terminal-grid` frontend spec: they cross the IPC boundary and
//! must stay in sync with the generated TypeScript
//! (`PaneId = string`, `SpawnConfig`, `ExitInfo`).

use std::fmt;

use serde::{Deserialize, Serialize};
use specta::Type;

/// Opaque pane identifier: a UUID v4 rendered as a `String`.
///
/// Newtype over `String` (not `Uuid`) per the design ruling (Key Decision 3):
/// it matches the session-id string conventions used elsewhere and generates
/// a plain `string` in TypeScript with zero conversion friction. Serializes
/// transparently as the inner string.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
pub struct PaneId(pub String);

impl PaneId {
    /// Create a new random pane ID (UUID v4).
    pub fn new() -> Self {
        Self(uuid::Uuid::new_v4().to_string())
    }
}

impl Default for PaneId {
    fn default() -> Self {
        Self::new()
    }
}

impl fmt::Display for PaneId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

/// Parameters for spawning an interactive `claude` process in a new pane.
///
/// The frontend never passes raw argv or env: the backend assembles the
/// command line (appending `--resume <id>` when `resume_session_id` is set)
/// and the launch environment. Everything else is derived backend-side.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct SpawnConfig {
    /// Working directory for the child process.
    pub cwd: String,

    /// Claude Code config directory override (multi-account isolation).
    /// `CLAUDE_CONFIG_DIR` is set if and only if this is provided.
    pub config_dir: Option<String>,

    /// Existing Claude Code session to resume (`--resume <id>`).
    pub resume_session_id: Option<String>,

    /// Initial terminal width in character cells. Must be non-zero.
    pub cols: u16,

    /// Initial terminal height in character cells. Must be non-zero.
    pub rows: u16,
}

/// Payload for the pane exit notification (`claudius:pty:exit`).
///
/// Emitted exactly once per pane, only when the child exits on its own
/// (never for an explicit kill or app shutdown).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct ExitInfo {
    /// The pane whose child process exited.
    pub pane_id: PaneId,

    /// Process exit code, or `None` when it could not be determined
    /// (e.g. the process wait itself failed).
    pub exit_code: Option<i32>,
}

#[cfg(test)]
mod tests {
    use super::*;

    // -----------------------------------------------------------------------
    // PaneId
    // -----------------------------------------------------------------------

    #[test]
    fn test_pane_id_serializes_as_plain_json_string() {
        let pane_id = PaneId("11111111-2222-3333-4444-555555555555".to_string());
        let json = serde_json::to_value(&pane_id).unwrap();
        assert_eq!(
            json,
            serde_json::json!("11111111-2222-3333-4444-555555555555")
        );
    }

    #[test]
    fn test_pane_id_round_trips_through_serde() {
        let original = PaneId::new();
        let json = serde_json::to_string(&original).unwrap();
        let restored: PaneId = serde_json::from_str(&json).unwrap();
        assert_eq!(restored, original);
    }

    #[test]
    fn test_pane_id_new_produces_unique_uuid_v4_ids() {
        let ids: Vec<PaneId> = (0..100).map(|_| PaneId::new()).collect();
        for (i, a) in ids.iter().enumerate() {
            // Valid UUID text representation.
            assert!(uuid::Uuid::parse_str(&a.0).is_ok(), "not a uuid: {a}");
            for b in &ids[i + 1..] {
                assert_ne!(a, b, "PaneId::new produced a duplicate id");
            }
        }
    }

    #[test]
    fn test_pane_id_display_matches_inner_string() {
        let pane_id = PaneId("abc-123".to_string());
        assert_eq!(pane_id.to_string(), "abc-123");
    }

    #[test]
    fn test_pane_id_default_creates_a_fresh_id() {
        let first = PaneId::default();
        let second = PaneId::default();
        assert_ne!(first, second);
    }

    // -----------------------------------------------------------------------
    // SpawnConfig
    // -----------------------------------------------------------------------

    #[test]
    fn test_spawn_config_round_trips_with_some_optionals() {
        let original = SpawnConfig {
            cwd: "C:/projects/demo".to_string(),
            config_dir: Some("C:/Users/test/.claude-alt".to_string()),
            resume_session_id: Some("sess-42".to_string()),
            cols: 120,
            rows: 30,
        };
        let json = serde_json::to_string(&original).unwrap();
        let restored: SpawnConfig = serde_json::from_str(&json).unwrap();
        assert_eq!(restored, original);
    }

    #[test]
    fn test_spawn_config_round_trips_with_none_optionals_as_null() {
        let original = SpawnConfig {
            cwd: "C:/projects/demo".to_string(),
            config_dir: None,
            resume_session_id: None,
            cols: 80,
            rows: 24,
        };
        let json = serde_json::to_value(&original).unwrap();
        // Pinned wire shape: snake_case fields, optionals as null.
        assert!(json["config_dir"].is_null());
        assert!(json["resume_session_id"].is_null());
        assert_eq!(json["cwd"], "C:/projects/demo");
        assert_eq!(json["cols"], 80);
        assert_eq!(json["rows"], 24);
        let restored: SpawnConfig = serde_json::from_value(json).unwrap();
        assert_eq!(restored, original);
    }

    // -----------------------------------------------------------------------
    // ExitInfo
    // -----------------------------------------------------------------------

    #[test]
    fn test_exit_info_round_trips_with_exit_code() {
        let original = ExitInfo {
            pane_id: PaneId::new(),
            exit_code: Some(7),
        };
        let json = serde_json::to_string(&original).unwrap();
        let restored: ExitInfo = serde_json::from_str(&json).unwrap();
        assert_eq!(restored, original);
    }

    #[test]
    fn test_exit_info_round_trips_with_null_exit_code() {
        let original = ExitInfo {
            pane_id: PaneId("pane-1".to_string()),
            exit_code: None,
        };
        let json = serde_json::to_value(&original).unwrap();
        // Pinned wire shape for the claudius:pty:exit event payload.
        assert_eq!(json["pane_id"], "pane-1");
        assert!(json["exit_code"].is_null());
        let restored: ExitInfo = serde_json::from_value(json).unwrap();
        assert_eq!(restored, original);
    }
}
