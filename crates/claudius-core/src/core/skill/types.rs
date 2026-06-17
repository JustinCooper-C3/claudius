//! Domain types for slash command discovery.
//!
//! These types cross the IPC boundary and are serialized to the frontend.
//! All derive `Serialize`, `Deserialize`, and `specta::Type` for TypeScript generation.

use serde::{Deserialize, Serialize};
use specta::Type;

/// Source of a slash command.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum SlashCommandSource {
    /// Hardcoded Claude Code CLI command.
    BuiltIn,
    /// Discovered from `<project_path>/.claude/skills/`.
    ProjectSkill,
    /// Discovered from `~/.claude/skills/`.
    PersonalSkill,
}

/// A slash command returned by the discovery endpoint.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SlashCommand {
    /// Command name without leading slash (e.g., "compact").
    pub name: String,
    /// Human-readable description.
    pub description: String,
    /// Where this command was discovered.
    pub source: SlashCommandSource,
    /// Argument hint shown after the name (e.g., "<feature>").
    /// Uses `argument-hint` if present, falls back to `arguments`.
    pub argument_hint: Option<String>,
}
