//! Interactive `claude` command assembly for PTY panes.
//!
//! Builds the portable-pty [`CommandBuilder`] for a pane spawn from its
//! [`SpawnConfig`]: argv (plain `claude`, plus `--resume <id>` when
//! resuming; never `-p`, never `--output-format`), working directory, and
//! the launch environment. Env rules come from one tested source of truth,
//! `shared/claude_launch` (design Key Decision 4): the data lists returned
//! by [`prepare_launch_env`] are applied in a plain loop, with the
//! PTY-specific `CLAUDE_CODE_NO_FLICKER=1` injected via
//! [`ClaudeLaunchSpec::extra_env`] so nothing is appended after the loop.

use std::path::Path;

use portable_pty::CommandBuilder;

use crate::core::pty::error::{PtyError, Result};
use crate::core::pty::types::SpawnConfig;
use crate::shared::claude_launch::{prepare_launch_env, ClaudeLaunchSpec};

/// Selects the Claude Code fullscreen / alt-screen renderer (ADR-016);
/// always set to `"1"` for PTY panes via `ClaudeLaunchSpec::extra_env`.
pub const ENV_CLAUDE_CODE_NO_FLICKER: &str = "CLAUDE_CODE_NO_FLICKER";

/// The interactive binary spawned into every pane.
const CLAUDE_PROGRAM: &str = "claude";

/// Build the interactive `claude` command for a pane spawn.
///
/// Fails fast with [`PtyError::SpawnFailed`] when the configured working
/// directory does not exist (clearer than the downstream ConPTY error, and
/// strictly before any FFI per design Section 4 step 1).
pub fn build_claude_command(config: &SpawnConfig) -> Result<CommandBuilder> {
    if !Path::new(&config.cwd).is_dir() {
        return Err(PtyError::SpawnFailed {
            cwd: config.cwd.clone(),
            reason: "working directory does not exist or is not a directory".to_string(),
        });
    }

    let mut cmd = CommandBuilder::new(CLAUDE_PROGRAM);
    if let Some(session_id) = &config.resume_session_id {
        cmd.arg("--resume");
        cmd.arg(session_id);
    }

    let spec = ClaudeLaunchSpec {
        working_directory: Some(config.cwd.clone().into()),
        config_dir: config.config_dir.clone().map(Into::into),
        extra_env: vec![(ENV_CLAUDE_CODE_NO_FLICKER.to_string(), "1".to_string())],
    };
    let env = prepare_launch_env(&spec);

    // Apply the launch data verbatim: the loop below is the entire env
    // assembly; launch.rs adds nothing after it (design Key Decision 4).
    for var in &env.remove_vars {
        cmd.env_remove(var);
    }
    for (key, value) in &env.set_vars {
        cmd.env(key, value);
    }
    if let Some(cwd) = &env.working_directory {
        cmd.cwd(cwd);
    }

    // Names only, never values (design Section 10).
    tracing::debug!(
        cwd = %config.cwd,
        has_config_dir = config.config_dir.is_some(),
        resume = config.resume_session_id.is_some(),
        removed_vars = ?env.remove_vars,
        set_var_names = ?env.set_vars.iter().map(|(name, _)| name.as_str()).collect::<Vec<_>>(),
        "assembled interactive claude command"
    );

    Ok(cmd)
}

#[cfg(test)]
mod tests {
    use std::ffi::OsString;

    use super::*;
    use crate::shared::claude_launch::{
        ENV_ANTHROPIC_API_KEY, ENV_CLAUDECODE, ENV_CLAUDE_CONFIG_DIR,
    };

    fn test_config() -> SpawnConfig {
        SpawnConfig {
            cwd: std::env::temp_dir().to_string_lossy().into_owned(),
            config_dir: None,
            resume_session_id: None,
            cols: 120,
            rows: 30,
        }
    }

    fn argv_strings(cmd: &CommandBuilder) -> Vec<String> {
        cmd.get_argv()
            .iter()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn test_base_argv_is_plain_claude() {
        let cmd = build_claude_command(&test_config()).expect("build should succeed");
        assert_eq!(argv_strings(&cmd), vec!["claude"]);
    }

    #[test]
    fn test_argv_never_contains_headless_flags() {
        let mut config = test_config();
        config.resume_session_id = Some("11111111-2222-3333-4444-555555555555".to_string());
        let cmd = build_claude_command(&config).expect("build should succeed");
        let argv = argv_strings(&cmd);
        assert!(!argv.contains(&"-p".to_string()));
        assert!(!argv.contains(&"--output-format".to_string()));
    }

    #[test]
    fn test_resume_appends_flag_and_id_when_set() {
        let mut config = test_config();
        config.resume_session_id = Some("abc-123".to_string());
        let cmd = build_claude_command(&config).expect("build should succeed");
        assert_eq!(argv_strings(&cmd), vec!["claude", "--resume", "abc-123"]);
    }

    #[test]
    fn test_resume_absent_when_not_set() {
        let cmd = build_claude_command(&test_config()).expect("build should succeed");
        assert!(!argv_strings(&cmd).contains(&"--resume".to_string()));
    }

    #[test]
    fn test_no_flicker_env_is_set() {
        let cmd = build_claude_command(&test_config()).expect("build should succeed");
        assert_eq!(
            cmd.get_env(ENV_CLAUDE_CODE_NO_FLICKER),
            Some(OsString::from("1").as_os_str())
        );
    }

    #[test]
    fn test_strip_targets_are_removed() {
        let cmd = build_claude_command(&test_config()).expect("build should succeed");
        assert_eq!(cmd.get_env(ENV_CLAUDECODE), None);
        assert_eq!(cmd.get_env(ENV_ANTHROPIC_API_KEY), None);
    }

    #[test]
    fn test_config_dir_set_when_provided() {
        let mut config = test_config();
        config.config_dir = Some("C:/Users/test/.claude-alt".to_string());
        let cmd = build_claude_command(&config).expect("build should succeed");
        assert_eq!(
            cmd.get_env(ENV_CLAUDE_CONFIG_DIR),
            Some(OsString::from("C:/Users/test/.claude-alt").as_os_str())
        );
    }

    #[test]
    fn test_config_dir_untouched_when_not_provided() {
        // Compare against an untouched builder: the host environment may or
        // may not carry CLAUDE_CONFIG_DIR, and launch.rs must neither set
        // nor remove it when config_dir is None.
        let baseline = CommandBuilder::new("claude");
        let cmd = build_claude_command(&test_config()).expect("build should succeed");
        assert_eq!(
            cmd.get_env(ENV_CLAUDE_CONFIG_DIR),
            baseline.get_env(ENV_CLAUDE_CONFIG_DIR)
        );
    }

    #[test]
    fn test_cwd_applied_to_builder() {
        let config = test_config();
        let cmd = build_claude_command(&config).expect("build should succeed");
        assert_eq!(cmd.get_cwd(), Some(&OsString::from(config.cwd.clone())));
    }

    #[test]
    fn test_all_options_combined_satisfy_every_rule_simultaneously() {
        // config_dir and resume together: every env and argv rule must hold
        // at once, not just in isolation.
        let mut config = test_config();
        config.config_dir = Some("D:/configs/.claude-work".to_string());
        config.resume_session_id = Some("resume-me".to_string());
        let cmd = build_claude_command(&config).expect("build should succeed");

        assert_eq!(argv_strings(&cmd), vec!["claude", "--resume", "resume-me"]);
        assert_eq!(
            cmd.get_env(ENV_CLAUDE_CONFIG_DIR),
            Some(OsString::from("D:/configs/.claude-work").as_os_str())
        );
        assert_eq!(
            cmd.get_env(ENV_CLAUDE_CODE_NO_FLICKER),
            Some(OsString::from("1").as_os_str())
        );
        assert_eq!(cmd.get_env(ENV_CLAUDECODE), None);
        assert_eq!(cmd.get_env(ENV_ANTHROPIC_API_KEY), None);
        assert_eq!(cmd.get_cwd(), Some(&OsString::from(config.cwd.clone())));
    }

    #[test]
    fn test_missing_cwd_fails_fast_with_spawn_failed() {
        let mut config = test_config();
        config.cwd = "C:/definitely/not/a/real/dir/claudius-pty-test".to_string();
        let err = build_claude_command(&config).expect_err("missing cwd must fail");
        match err {
            PtyError::SpawnFailed { cwd, .. } => assert_eq!(cwd, config.cwd),
            other => panic!("expected SpawnFailed, got {other:?}"),
        }
    }
}
