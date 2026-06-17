//! Tauri commands for the skill subsystem (slash command discovery).
//!
//! Thin handler that bridges the frontend to `discover_all_commands`:
//! resolve home dir, call discovery, return merged command list.

use std::path::Path;

use tracing::{info, instrument, warn};

use claudius_core::commands::CommandError;
use claudius_core::core::skill::types::SlashCommand;
use claudius_core::core::skill::SkillError;
use claudius_core::features::skill::discover_all_commands;

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// Discover all slash commands for the given project path.
///
/// Merges built-in Claude Code CLI commands with project and personal skills
/// discovered from `.claude/skills/` directories. Returns alphabetically sorted.
#[instrument(name = "cmd::discover_slash_commands", fields(%project_path))]
#[tauri::command]
#[specta::specta]
pub async fn discover_slash_commands(
    project_path: String,
) -> Result<Vec<SlashCommand>, CommandError> {
    let home_dir = dirs::home_dir().ok_or_else(|| {
        warn!("home directory not found during slash command discovery");
        CommandError::from(SkillError::HomeDirNotFound)
    })?;

    let commands = discover_all_commands(Path::new(&project_path), &home_dir);

    info!(count = commands.len(), "discovered slash commands");
    Ok(commands)
}
