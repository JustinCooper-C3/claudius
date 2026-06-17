//! Claude CLI launch environment handling.
//!
//! Computes the environment preparation applied before spawning the `claude`
//! binary: which variables to strip, which to set, and the working directory.
//! The result is plain data, deliberately not coupled to
//! `std::process::Command`, so any command-builder family can consume it.
//!
//! Why each variable matters:
//!
//! - [`ENV_CLAUDECODE`] is removed to allow nested invocation. When running
//!   inside a Claudius session that was itself launched by Claude Code, this
//!   variable prevents the child `claude` from starting.
//! - [`ENV_ANTHROPIC_API_KEY`] is removed to force the Claude CLI to use the
//!   user's Max subscription (OAuth). If an API key leaks into the
//!   environment, the CLI silently switches to API billing and may run out
//!   of credits.
//! - [`ENV_CLAUDE_CONFIG_DIR`] is set only when a config directory is
//!   provided; it gives per-account config isolation (multi-account support).
//!
//! Consumption pattern for `std::process::Command`:
//!
//! ```text
//! let env = prepare_launch_env(&spec);
//! for var in &env.remove_vars {
//!     cmd.env_remove(var);
//! }
//! for (key, value) in &env.set_vars {
//!     cmd.env(key, value);
//! }
//! if let Some(cwd) = &env.working_directory {
//!     cmd.current_dir(cwd);
//! }
//! ```
//!
//! Consumption pattern for portable-pty's `CommandBuilder`:
//!
//! ```text
//! let env = prepare_launch_env(&spec);
//! for var in &env.remove_vars {
//!     builder.env_remove(var);
//! }
//! for (key, value) in &env.set_vars {
//!     builder.env(key, value);
//! }
//! if let Some(cwd) = &env.working_directory {
//!     builder.cwd(cwd);
//! }
//! ```

use std::path::PathBuf;

/// Blocks nested invocation when inherited; always removed.
pub const ENV_CLAUDECODE: &str = "CLAUDECODE";

/// Silently flips the CLI to API billing when inherited; always removed.
pub const ENV_ANTHROPIC_API_KEY: &str = "ANTHROPIC_API_KEY";

/// Provides per-account config isolation; set only when a config directory
/// is provided.
pub const ENV_CLAUDE_CONFIG_DIR: &str = "CLAUDE_CONFIG_DIR";

/// Input: what the caller knows about the desired launch.
#[derive(Debug, Clone, Default)]
pub struct ClaudeLaunchSpec {
    /// Working directory for the child process.
    pub working_directory: Option<PathBuf>,

    /// Claude Code config directory override (multi-account isolation).
    pub config_dir: Option<PathBuf>,

    /// Caller-specific additions (e.g. pty-terminal-core passes
    /// ("CLAUDE_CODE_NO_FLICKER", "1") without this module changing).
    pub extra_env: Vec<(String, String)>,
}

/// Output: builder-agnostic launch data.
#[derive(Debug, Clone, PartialEq)]
pub struct ClaudeLaunchEnv {
    /// Always contains [`ENV_CLAUDECODE`] and [`ENV_ANTHROPIC_API_KEY`].
    pub remove_vars: Vec<&'static str>,

    /// [`ENV_CLAUDE_CONFIG_DIR`] (only when `config_dir` was provided) plus
    /// `extra_env` in caller order.
    pub set_vars: Vec<(String, String)>,

    /// Working directory passthrough from the spec.
    pub working_directory: Option<PathBuf>,
}

/// Prepare the launch environment for spawning the `claude` CLI.
///
/// Pure and infallible: computes the remove-list, set-list, and working
/// directory from the spec without touching the process environment.
/// Logs the prepared context at debug level (cwd, config dir presence,
/// names of stripped variables; never values).
pub fn prepare_launch_env(spec: &ClaudeLaunchSpec) -> ClaudeLaunchEnv {
    let remove_vars = vec![ENV_CLAUDECODE, ENV_ANTHROPIC_API_KEY];

    let mut set_vars = Vec::with_capacity(spec.extra_env.len() + 1);
    if let Some(config_dir) = &spec.config_dir {
        set_vars.push((
            ENV_CLAUDE_CONFIG_DIR.to_string(),
            config_dir.to_string_lossy().into_owned(),
        ));
    }
    set_vars.extend(spec.extra_env.iter().cloned());

    tracing::debug!(
        working_directory = ?spec.working_directory,
        config_dir_set = spec.config_dir.is_some(),
        removed_vars = ?remove_vars,
        set_var_names = ?set_vars.iter().map(|(name, _)| name.as_str()).collect::<Vec<_>>(),
        "prepared claude launch environment"
    );

    ClaudeLaunchEnv {
        remove_vars,
        set_vars,
        working_directory: spec.working_directory.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_remove_vars_always_contains_both_strip_targets() {
        let default_env = prepare_launch_env(&ClaudeLaunchSpec::default());
        assert!(default_env.remove_vars.contains(&ENV_CLAUDECODE));
        assert!(default_env.remove_vars.contains(&ENV_ANTHROPIC_API_KEY));

        let full_env = prepare_launch_env(&ClaudeLaunchSpec {
            working_directory: Some(PathBuf::from("/projects/demo")),
            config_dir: Some(PathBuf::from("/home/user/.claude-alt")),
            extra_env: vec![("CLAUDE_CODE_NO_FLICKER".to_string(), "1".to_string())],
        });
        assert!(full_env.remove_vars.contains(&ENV_CLAUDECODE));
        assert!(full_env.remove_vars.contains(&ENV_ANTHROPIC_API_KEY));
    }

    #[test]
    fn test_config_dir_set_when_provided() {
        let env = prepare_launch_env(&ClaudeLaunchSpec {
            config_dir: Some(PathBuf::from("/home/user/.claude-alt")),
            ..Default::default()
        });

        let config_var = env
            .set_vars
            .iter()
            .find(|(name, _)| name == ENV_CLAUDE_CONFIG_DIR)
            .expect("CLAUDE_CONFIG_DIR should be set");
        assert_eq!(
            config_var.1,
            PathBuf::from("/home/user/.claude-alt")
                .to_string_lossy()
                .into_owned()
        );
    }

    #[test]
    fn test_config_dir_absent_when_not_provided() {
        let env = prepare_launch_env(&ClaudeLaunchSpec::default());
        assert!(env
            .set_vars
            .iter()
            .all(|(name, _)| name != ENV_CLAUDE_CONFIG_DIR));
    }

    #[test]
    fn test_working_directory_passthrough_when_provided() {
        let env = prepare_launch_env(&ClaudeLaunchSpec {
            working_directory: Some(PathBuf::from("/projects/demo")),
            ..Default::default()
        });
        assert_eq!(env.working_directory, Some(PathBuf::from("/projects/demo")));
    }

    #[test]
    fn test_working_directory_none_when_not_provided() {
        let env = prepare_launch_env(&ClaudeLaunchSpec::default());
        assert_eq!(env.working_directory, None);
    }

    #[test]
    fn test_extra_env_passthrough_preserves_order_after_config_dir() {
        let env = prepare_launch_env(&ClaudeLaunchSpec {
            config_dir: Some(PathBuf::from("/cfg")),
            extra_env: vec![
                ("CLAUDE_CODE_NO_FLICKER".to_string(), "1".to_string()),
                ("ZED_LAST".to_string(), "second".to_string()),
            ],
            ..Default::default()
        });

        let names: Vec<&str> = env.set_vars.iter().map(|(name, _)| name.as_str()).collect();
        assert_eq!(
            names,
            vec![ENV_CLAUDE_CONFIG_DIR, "CLAUDE_CODE_NO_FLICKER", "ZED_LAST"]
        );
        assert_eq!(env.set_vars[1].1, "1");
        assert_eq!(env.set_vars[2].1, "second");
    }

    #[test]
    fn test_default_spec_produces_strips_only_output() {
        let env = prepare_launch_env(&ClaudeLaunchSpec::default());
        assert_eq!(
            env,
            ClaudeLaunchEnv {
                remove_vars: vec![ENV_CLAUDECODE, ENV_ANTHROPIC_API_KEY],
                set_vars: Vec::new(),
                working_directory: None,
            }
        );
    }
}
