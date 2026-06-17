// ---------------------------------------------------------------------------
// Fuzzy search scoring — implements docs/reference/search-scoring.md
// Pure functions, no Vue or store dependencies.
// ---------------------------------------------------------------------------

/** Match tier constants (higher = better match). */
export const TIER_EXACT = 1
export const TIER_PREFIX = 2
export const TIER_WORD_BOUNDARY = 3
export const TIER_SUBSTRING = 4
export const TIER_FUZZY = 5
export const TIER_NONE = 0

/** Base scores per tier. */
const BASE_SCORES: Record<number, number> = {
  [TIER_EXACT]: 1000,
  [TIER_PREFIX]: 800,
  [TIER_WORD_BOUNDARY]: 600,
  [TIER_SUBSTRING]: 400,
  [TIER_FUZZY]: 200,
  [TIER_NONE]: 0,
}

/** Result of scoring a query against a target string. */
export interface FuzzyMatch {
  /** Match tier (1-5) or 0 for no match. */
  tier: number
  /** Base score from tier. */
  baseScore: number
  /** Indices of matched characters in the target string. */
  matchIndices: number[]
}

/**
 * Score a query against a target string using the 5-tier algorithm.
 *
 * Tiers (highest to lowest):
 * 1. Exact match (1000)
 * 2. Prefix match (800)
 * 3. Word boundary match (600)
 * 4. Substring match (400)
 * 5. Fuzzy match (200)
 *
 * Returns null if no match at any tier.
 */
export function fuzzyScore(query: string, target: string): FuzzyMatch | null {
  if (query.length === 0) return null
  if (target.length === 0) return null

  const queryLower = query.toLowerCase()
  const targetLower = target.toLowerCase()

  // Tier 1: Exact match
  if (targetLower === queryLower) {
    return {
      tier: TIER_EXACT,
      baseScore: BASE_SCORES[TIER_EXACT],
      matchIndices: Array.from({ length: target.length }, (_, i) => i),
    }
  }

  // Tier 2: Prefix match
  if (targetLower.startsWith(queryLower)) {
    return {
      tier: TIER_PREFIX,
      baseScore: BASE_SCORES[TIER_PREFIX],
      matchIndices: Array.from({ length: query.length }, (_, i) => i),
    }
  }

  // Tier 3: Word boundary match
  const wordBoundaryIndices = matchWordBoundary(queryLower, target)
  if (wordBoundaryIndices !== null) {
    return {
      tier: TIER_WORD_BOUNDARY,
      baseScore: BASE_SCORES[TIER_WORD_BOUNDARY],
      matchIndices: wordBoundaryIndices,
    }
  }

  // Tier 4: Substring match
  const substringStart = targetLower.indexOf(queryLower)
  if (substringStart !== -1) {
    return {
      tier: TIER_SUBSTRING,
      baseScore: BASE_SCORES[TIER_SUBSTRING],
      matchIndices: Array.from({ length: query.length }, (_, i) => substringStart + i),
    }
  }

  // Tier 5: Fuzzy match (chars appear in order with gaps)
  const fuzzyIndices = matchFuzzy(queryLower, targetLower)
  if (fuzzyIndices !== null) {
    return {
      tier: TIER_FUZZY,
      baseScore: BASE_SCORES[TIER_FUZZY],
      matchIndices: fuzzyIndices,
    }
  }

  return null
}

/**
 * Check if query characters match word boundary positions in the target.
 *
 * Word boundaries are: start of string, after space/hyphen/underscore,
 * camelCase transitions (lowercase -> uppercase).
 */
function matchWordBoundary(queryLower: string, target: string): number[] | null {
  const boundaries = getWordBoundaryIndices(target)
  if (boundaries.length < queryLower.length) return null

  const targetLower = target.toLowerCase()
  const indices: number[] = []
  let boundaryIdx = 0

  for (let qi = 0; qi < queryLower.length; qi++) {
    let found = false
    while (boundaryIdx < boundaries.length) {
      const ti = boundaries[boundaryIdx]
      boundaryIdx++
      if (targetLower[ti] === queryLower[qi]) {
        indices.push(ti)
        found = true
        break
      }
    }
    if (!found) return null
  }

  return indices
}

/** Get indices of word boundary characters in a string. */
function getWordBoundaryIndices(str: string): number[] {
  const indices: number[] = []
  for (let i = 0; i < str.length; i++) {
    if (i === 0) {
      indices.push(i)
      continue
    }
    const ch = str[i]
    const prev = str[i - 1]
    // After separator
    if (prev === ' ' || prev === '-' || prev === '_') {
      indices.push(i)
      continue
    }
    // camelCase boundary: lowercase -> uppercase
    if (
      prev === prev.toLowerCase() &&
      prev !== prev.toUpperCase() &&
      ch === ch.toUpperCase() &&
      ch !== ch.toLowerCase()
    ) {
      indices.push(i)
    }
  }
  return indices
}

/** Greedy left-to-right fuzzy match. Returns matched indices or null. */
function matchFuzzy(queryLower: string, targetLower: string): number[] | null {
  const indices: number[] = []
  let ti = 0

  for (let qi = 0; qi < queryLower.length; qi++) {
    let found = false
    while (ti < targetLower.length) {
      if (targetLower[ti] === queryLower[qi]) {
        indices.push(ti)
        ti++
        found = true
        break
      }
      ti++
    }
    if (!found) return null
  }

  return indices
}

/**
 * Calculate recency boost for a session.
 *
 * Linear decay from 50 to 0 over 24 hours.
 * Sessions older than 24 hours get 0.
 */
export function recencyBoost(modifiedAt: string): number {
  const modifiedMs = new Date(modifiedAt).getTime()
  if (Number.isNaN(modifiedMs)) return 0

  const now = Date.now()
  const hoursSince = (now - modifiedMs) / (1000 * 60 * 60)

  if (hoursSince >= 24) return 0
  return Math.max(0, 50 - Math.floor((hoursSince / 24) * 50))
}

/** Category weight options for scoring. */
export interface CategoryWeightOptions {
  isRunning?: boolean
  isRecent?: boolean
  isTracked?: boolean
  isUntracked?: boolean
}

/**
 * Calculate the category weight bonus for a palette item.
 *
 * Running sessions: +100
 * Recent sessions (< 24h): +50
 * Tracked/active projects: +30
 * Untracked projects ("Other"): -20
 * Default: +0
 */
export function categoryWeight(options: CategoryWeightOptions): number {
  if (options.isRunning) return 100
  if (options.isRecent) return 50
  if (options.isTracked) return 30
  if (options.isUntracked) return -20
  return 0
}

/** Fixed score for action items when a keyword matches. */
export const ACTION_SCORE = 100
