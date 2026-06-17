//! Skill discovery: built-in commands, frontmatter parsing, and filesystem scanning.
//!
//! This module discovers slash commands from three sources:
//! - Built-in Claude Code CLI commands (hardcoded)
//! - Project skills (`<project>/.claude/skills/`)
//! - Personal skills (`~/.claude/skills/`)

pub mod builtins;
pub mod discovery;
pub mod frontmatter;

// Barrel re-exports
pub use builtins::builtin_commands;
pub use discovery::{discover_all_commands, discover_skills};
pub use frontmatter::{parse_frontmatter, SkillFrontmatter};
