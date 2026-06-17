// ---------------------------------------------------------------------------
// Skill domain types — hand-written to match Rust types in
// core/skill/types.rs. Specta export pipeline not yet stable.
// ---------------------------------------------------------------------------

/** Source of a slash command. */
export type SlashCommandSource = 'BuiltIn' | 'ProjectSkill' | 'PersonalSkill'

/** A slash command returned by the discovery endpoint. */
export interface SlashCommand {
  /** Command name without leading slash (e.g., "compact"). */
  name: string
  /** Human-readable description. */
  description: string
  /** Where this command was discovered. */
  source: SlashCommandSource
  /** Argument hint shown after the name (e.g., "<feature>"). */
  argument_hint: string | null
}

/**
 * A slash command with fuzzy match scoring, ready for autocomplete rendering.
 *
 * Mirrors the PaletteItem pattern from the command palette.
 */
export interface SlashCommandItem {
  /** The underlying slash command. */
  command: SlashCommand
  /** Fuzzy match score (higher = better match). */
  score: number
  /** Character indices in the command name that matched the query. */
  matchIndices: number[]
}
