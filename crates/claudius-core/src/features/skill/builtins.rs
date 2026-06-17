//! Hardcoded built-in Claude Code CLI commands.
//!
//! These are the standard slash commands shipped with Claude Code.
//! The list is maintained manually and may drift as Claude Code evolves.

use crate::core::skill::types::{SlashCommand, SlashCommandSource};

/// Returns the hardcoded list of built-in Claude Code CLI commands.
///
/// All commands have `source: BuiltIn` and `argument_hint: None`.
pub fn builtin_commands() -> Vec<SlashCommand> {
    let commands = [
        ("add-dir", "Add a working directory"),
        ("bug", "Report a bug"),
        ("clear", "Clear conversation history"),
        ("compact", "Compact and summarize the conversation"),
        ("config", "View or modify configuration"),
        ("context", "Manage context files"),
        ("cost", "Show token usage and cost"),
        ("diff", "Show uncommitted changes"),
        ("doctor", "Check system health"),
        ("help", "Show available commands"),
        ("init", "Initialize project settings"),
        ("listen", "Dictate with voice"),
        ("login", "Authenticate with Claude"),
        ("logout", "Sign out"),
        ("mcp", "Manage MCP servers"),
        ("memory", "View or edit CLAUDE.md memory"),
        ("model", "Switch the active model"),
        ("permissions", "Manage tool permissions"),
        ("pr-comments", "View PR comments"),
        ("release-notes", "Generate release notes"),
        ("review", "Review a pull request"),
        ("status", "Show session status"),
        ("terminal-setup", "Configure terminal integration"),
        ("vim", "Toggle vim mode"),
    ];

    commands
        .into_iter()
        .map(|(name, description)| SlashCommand {
            name: name.to_string(),
            description: description.to_string(),
            source: SlashCommandSource::BuiltIn,
            argument_hint: None,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_commands_returns_24_entries() {
        let commands = builtin_commands();
        assert_eq!(commands.len(), 24);
    }

    #[test]
    fn all_builtins_are_builtin_source() {
        for cmd in builtin_commands() {
            assert_eq!(cmd.source, SlashCommandSource::BuiltIn);
        }
    }

    #[test]
    fn all_builtins_have_no_argument_hint() {
        for cmd in builtin_commands() {
            assert!(cmd.argument_hint.is_none());
        }
    }

    #[test]
    fn builtins_are_sorted_alphabetically() {
        let commands = builtin_commands();
        let names: Vec<&str> = commands.iter().map(|c| c.name.as_str()).collect();
        let mut sorted = names.clone();
        sorted.sort();
        assert_eq!(names, sorted);
    }
}
