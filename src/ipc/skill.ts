import { typedInvoke } from './invoke'
import type { SlashCommand } from '../types/skill'

// ---------------------------------------------------------------------------
// Command wrappers — never use raw invoke()
// ---------------------------------------------------------------------------

/**
 * Discover all available slash commands for a project.
 *
 * Scans built-in commands, project skills, and personal skills.
 * Returns a deduplicated, alphabetically sorted list.
 *
 * Rust command: `discover_slash_commands`
 */
export async function invokeDiscoverSlashCommands(projectPath: string): Promise<SlashCommand[]> {
  return typedInvoke<SlashCommand[]>('discover_slash_commands', {
    projectPath,
  })
}
