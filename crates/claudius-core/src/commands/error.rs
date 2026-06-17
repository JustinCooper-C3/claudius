use serde::Serialize;
use specta::Type;

use crate::core::browser::BrowserError;
use crate::core::pty::PtyError;
use crate::core::settings::SettingsError;
use crate::core::skill::SkillError;

#[derive(Debug, Serialize, Type)]
pub struct CommandError {
    pub code: String,
    pub message: String,
    pub details: Option<serde_json::Value>,
}

/// Convert `BrowserError` to `CommandError` with appropriate redaction.
///
/// - `ProjectNotFound` and `SessionNotFound`: user-facing (recoverable, wrong ID).
/// - `DirectoryRead`, `FileRead`, `RegistryWrite`, `Io`: redacted to `INTERNAL_ERROR`.
/// - `JsonParse`: redacted to `INTERNAL_ERROR` (implementation details).
impl From<BrowserError> for CommandError {
    fn from(err: BrowserError) -> Self {
        match err {
            BrowserError::ProjectNotFound { ref id } => CommandError {
                code: "PROJECT_NOT_FOUND".into(),
                message: err.to_string(),
                details: Some(serde_json::json!({ "project_id": id })),
            },
            BrowserError::SessionNotFound { ref id } => CommandError {
                code: "SESSION_NOT_FOUND".into(),
                message: err.to_string(),
                details: Some(serde_json::json!({ "session_id": id })),
            },
            BrowserError::GroupNotFound { ref name } => CommandError {
                code: "GROUP_NOT_FOUND".into(),
                message: err.to_string(),
                details: Some(serde_json::json!({ "group_name": name })),
            },
            BrowserError::GroupAlreadyExists { ref name } => CommandError {
                code: "GROUP_ALREADY_EXISTS".into(),
                message: err.to_string(),
                details: Some(serde_json::json!({ "group_name": name })),
            },
            BrowserError::InvalidInput { .. } => CommandError {
                code: "INVALID_INPUT".into(),
                message: err.to_string(),
                details: None,
            },
            // Redact internal errors — don't leak filesystem paths or parse details
            BrowserError::DirectoryRead { .. }
            | BrowserError::FileRead { .. }
            | BrowserError::JsonParse { .. }
            | BrowserError::RegistryWrite { .. }
            | BrowserError::Io(_) => CommandError {
                code: "INTERNAL_ERROR".into(),
                message: "An internal error occurred".into(),
                details: None,
            },
        }
    }
}

/// Convert `SettingsError` to `CommandError` with appropriate redaction.
///
/// - `InitFailed`, `Storage`: redacted to `INTERNAL_ERROR` (database internals).
/// - `Serialization`: user-facing (indicates corrupt data for a specific key).
impl From<SettingsError> for CommandError {
    fn from(err: SettingsError) -> Self {
        match err {
            SettingsError::Serialization { ref key, .. } => CommandError {
                code: "SETTINGS_SERIALIZATION_ERROR".into(),
                message: err.to_string(),
                details: Some(serde_json::json!({ "key": key })),
            },
            // Redact internal errors — don't leak database paths or SQL details
            SettingsError::InitFailed { .. } | SettingsError::Storage(_) => CommandError {
                code: "INTERNAL_ERROR".into(),
                message: "An internal error occurred".into(),
                details: None,
            },
        }
    }
}

/// Convert `PtyError` to `CommandError` with appropriate redaction
/// (pty-terminal-core design Section 3 code table).
///
/// - `SpawnFailed`: keeps cwd and the human-crafted reason (construction
///   sites never echo portable-pty internals; full detail goes to the log).
/// - `PaneNotFound`: stable `PTY_PANE_NOT_FOUND` code with the pane id.
/// - `InvalidDimensions`: includes the rejected cols/rows.
/// - `WriteFailed`: generic message; the io::Error detail is logged only.
/// - `ResizeFailed` / `KillFailed`: generic messages.
/// - `Internal`: fully redacted to `INTERNAL_ERROR` (wraps windows-crate
///   and other external failures).
impl From<PtyError> for CommandError {
    fn from(err: PtyError) -> Self {
        match err {
            PtyError::SpawnFailed { .. } => CommandError {
                code: "PTY_SPAWN_FAILED".into(),
                message: err.to_string(),
                details: None,
            },
            PtyError::PaneNotFound { ref pane_id } => CommandError {
                code: "PTY_PANE_NOT_FOUND".into(),
                message: err.to_string(),
                details: Some(serde_json::json!({ "pane_id": pane_id.to_string() })),
            },
            PtyError::InvalidDimensions { cols, rows } => CommandError {
                code: "PTY_INVALID_DIMENSIONS".into(),
                message: err.to_string(),
                details: Some(serde_json::json!({ "cols": cols, "rows": rows })),
            },
            // Generic message: the io::Error source stays in the log only.
            PtyError::WriteFailed { ref pane_id, .. } => CommandError {
                code: "PTY_WRITE_FAILED".into(),
                message: format!("write to pane {pane_id} failed"),
                details: None,
            },
            PtyError::ResizeFailed { ref pane_id, .. } => CommandError {
                code: "PTY_RESIZE_FAILED".into(),
                message: format!("resize of pane {pane_id} failed"),
                details: None,
            },
            PtyError::KillFailed { ref pane_id, .. } => CommandError {
                code: "PTY_KILL_FAILED".into(),
                message: format!("kill of pane {pane_id} failed"),
                details: None,
            },
            // Redact internal errors: don't leak FFI or pipe internals
            PtyError::Internal { .. } => CommandError {
                code: "INTERNAL_ERROR".into(),
                message: "An internal error occurred".into(),
                details: None,
            },
        }
    }
}

/// Convert `SkillError` to `CommandError` with appropriate redaction.
///
/// - `HomeDirNotFound`: user-facing (actionable — home directory resolution failed).
/// - `Io`: redacted to `INTERNAL_ERROR` (implementation details).
impl From<SkillError> for CommandError {
    fn from(err: SkillError) -> Self {
        match err {
            SkillError::HomeDirNotFound => CommandError {
                code: "HOME_DIR_NOT_FOUND".into(),
                message: err.to_string(),
                details: None,
            },
            // Redact internal errors — don't leak filesystem paths
            SkillError::Io(_) => CommandError {
                code: "INTERNAL_ERROR".into(),
                message: "An internal error occurred".into(),
                details: None,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_error_serializes_to_json() {
        let error = CommandError {
            code: "NOT_FOUND".to_string(),
            message: "Resource not found".to_string(),
            details: Some(serde_json::json!({ "id": 42 })),
        };

        let json = serde_json::to_value(&error).unwrap();
        assert_eq!(json["code"], "NOT_FOUND");
        assert_eq!(json["message"], "Resource not found");
        assert_eq!(json["details"]["id"], 42);
    }

    #[test]
    fn command_error_serializes_with_none_details() {
        let error = CommandError {
            code: "INTERNAL".to_string(),
            message: "Something went wrong".to_string(),
            details: None,
        };

        let json = serde_json::to_value(&error).unwrap();
        assert_eq!(json["code"], "INTERNAL");
        assert_eq!(json["message"], "Something went wrong");
        assert!(json["details"].is_null());
    }

    // -----------------------------------------------------------------------
    // BrowserError -> CommandError conversion tests
    // -----------------------------------------------------------------------

    #[test]
    fn browser_project_not_found_converts() {
        let err = BrowserError::ProjectNotFound {
            id: "C--test".into(),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "PROJECT_NOT_FOUND");
        let details = cmd_err.details.unwrap();
        assert_eq!(details["project_id"], "C--test");
    }

    #[test]
    fn browser_session_not_found_converts() {
        let err = BrowserError::SessionNotFound {
            id: "sess-abc".into(),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "SESSION_NOT_FOUND");
        let details = cmd_err.details.unwrap();
        assert_eq!(details["session_id"], "sess-abc");
    }

    #[test]
    fn browser_directory_read_is_redacted() {
        let err = BrowserError::DirectoryRead {
            path: "/secret/path".into(),
            source: std::io::Error::new(std::io::ErrorKind::PermissionDenied, "denied"),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "INTERNAL_ERROR");
        assert!(!cmd_err.message.contains("secret"));
        assert!(cmd_err.details.is_none());
    }

    #[test]
    fn browser_file_read_is_redacted() {
        let err = BrowserError::FileRead {
            path: "/secret/file.jsonl".into(),
            source: std::io::Error::new(std::io::ErrorKind::NotFound, "not found"),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "INTERNAL_ERROR");
        assert!(cmd_err.details.is_none());
    }

    #[test]
    fn browser_registry_write_is_redacted() {
        let err = BrowserError::RegistryWrite {
            path: "/home/.claudius/projects.json".into(),
            source: std::io::Error::new(std::io::ErrorKind::Other, "disk full"),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "INTERNAL_ERROR");
        assert!(!cmd_err.message.contains("disk full"));
    }

    #[test]
    fn browser_group_not_found_converts() {
        let err = BrowserError::GroupNotFound {
            name: "Work".into(),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "GROUP_NOT_FOUND");
        let details = cmd_err.details.unwrap();
        assert_eq!(details["group_name"], "Work");
    }

    #[test]
    fn browser_group_already_exists_converts() {
        let err = BrowserError::GroupAlreadyExists {
            name: "Work".into(),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "GROUP_ALREADY_EXISTS");
        let details = cmd_err.details.unwrap();
        assert_eq!(details["group_name"], "Work");
    }

    #[test]
    fn browser_invalid_input_converts() {
        let err = BrowserError::InvalidInput {
            message: "bad input".into(),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "INVALID_INPUT");
        assert!(cmd_err.message.contains("bad input"));
    }

    #[test]
    fn browser_io_is_redacted() {
        let err = BrowserError::Io(std::io::Error::new(
            std::io::ErrorKind::Other,
            "internal io problem",
        ));
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "INTERNAL_ERROR");
        assert!(!cmd_err.message.contains("internal io problem"));
    }

    // -----------------------------------------------------------------------
    // PtyError -> CommandError conversion tests
    // -----------------------------------------------------------------------

    use crate::core::pty::PaneId;

    #[test]
    fn pty_spawn_failed_keeps_cwd_and_reason() {
        let err = PtyError::SpawnFailed {
            cwd: "C:/projects/demo".into(),
            reason: "could not open the pseudo-console".into(),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "PTY_SPAWN_FAILED");
        assert!(cmd_err.message.contains("C:/projects/demo"));
        assert!(cmd_err
            .message
            .contains("could not open the pseudo-console"));
        assert!(cmd_err.details.is_none());
    }

    #[test]
    fn pty_pane_not_found_yields_stable_code_with_pane_id() {
        let pane_id = PaneId::new();
        let err = PtyError::PaneNotFound {
            pane_id: pane_id.clone(),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "PTY_PANE_NOT_FOUND");
        assert!(cmd_err.message.contains(&pane_id.to_string()));
        let details = cmd_err.details.unwrap();
        assert_eq!(details["pane_id"], pane_id.to_string());
    }

    #[test]
    fn pty_invalid_dimensions_includes_cols_and_rows() {
        let err = PtyError::InvalidDimensions { cols: 0, rows: 24 };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "PTY_INVALID_DIMENSIONS");
        let details = cmd_err.details.unwrap();
        assert_eq!(details["cols"], 0);
        assert_eq!(details["rows"], 24);
    }

    #[test]
    fn pty_write_failed_message_excludes_io_error_internals() {
        let err = PtyError::WriteFailed {
            pane_id: PaneId::new(),
            source: std::io::Error::new(std::io::ErrorKind::BrokenPipe, "secret pipe detail"),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "PTY_WRITE_FAILED");
        assert!(!cmd_err.message.contains("secret pipe detail"));
        assert!(cmd_err.details.is_none());
    }

    #[test]
    fn pty_resize_failed_is_generic() {
        let err = PtyError::ResizeFailed {
            pane_id: PaneId::new(),
            reason: "ResizePseudoConsole failed".into(),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "PTY_RESIZE_FAILED");
        assert!(!cmd_err.message.contains("ResizePseudoConsole"));
        assert!(cmd_err.details.is_none());
    }

    #[test]
    fn pty_kill_failed_is_generic() {
        let err = PtyError::KillFailed {
            pane_id: PaneId::new(),
            reason: "CloseHandle exploded".into(),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "PTY_KILL_FAILED");
        assert!(!cmd_err.message.contains("CloseHandle"));
        assert!(cmd_err.details.is_none());
    }

    #[test]
    fn pty_internal_is_fully_redacted() {
        let err = PtyError::Internal {
            context: "CreateJobObjectW failed: os error 5".into(),
        };
        let cmd_err = CommandError::from(err);
        assert_eq!(cmd_err.code, "INTERNAL_ERROR");
        assert_eq!(cmd_err.message, "An internal error occurred");
        assert!(!cmd_err.message.contains("CreateJobObjectW"));
        assert!(cmd_err.details.is_none());
    }
}
