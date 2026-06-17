import type { SessionMeta } from './browser'

// ---------------------------------------------------------------------------
// Palette types — used by CommandPalette, usePaletteSearch, useCommandPalette
// ---------------------------------------------------------------------------

/** Categories displayed in the command palette results. */
export type PaletteCategory = 'recent' | 'projects' | 'sessions' | 'actions' | 'commands'

/** Display labels for each palette category. */
export const PALETTE_CATEGORY_LABELS: Record<PaletteCategory, string> = {
  recent: 'Recent Sessions',
  projects: 'Projects',
  sessions: 'Sessions',
  actions: 'Actions',
  commands: 'Commands',
}

/** A single item in the palette results list. */
export interface PaletteItem {
  /** Unique identifier for this result. */
  id: string
  /** Display label (project name, session title, action name). */
  label: string
  /** Secondary text (project name for sessions, shortcut for actions). */
  hint: string
  /** Which category this belongs to. */
  category: PaletteCategory
  /** Final computed score for ranking. */
  score: number
  /** Indices of matched characters in label (for highlighting). */
  matchIndices: number[]
  /** Action to execute when selected. */
  action: PaletteAction
}

/** Discriminated union of palette actions. */
export type PaletteAction =
  | { type: 'select-project'; projectId: string }
  | { type: 'select-session'; session: SessionMeta }
  | { type: 'new-session' }
  | { type: 'organize-projects' }
  | { type: 'manage-templates' }
  | { type: 'execute-command'; commandId: string }

/** A grouped set of palette results for rendering. */
export interface PaletteCategoryGroup {
  category: PaletteCategory
  label: string
  items: PaletteItem[]
}
