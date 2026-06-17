import { describe, it, expect } from 'vitest'

import {
  fuzzyScore,
  recencyBoost,
  categoryWeight,
  ACTION_SCORE,
  TIER_EXACT,
  TIER_PREFIX,
  TIER_WORD_BOUNDARY,
  TIER_SUBSTRING,
  TIER_FUZZY,
} from './fuzzySearch'

// ---------------------------------------------------------------------------
// fuzzyScore — 5-tier matching
// ---------------------------------------------------------------------------

describe('fuzzyScore', () => {
  describe('tier 1: exact match', () => {
    it('matches exact string case-insensitively', () => {
      const result = fuzzyScore('claudius', 'claudius')
      expect(result).not.toBeNull()
      expect(result!.tier).toBe(TIER_EXACT)
      expect(result!.baseScore).toBe(1000)
    })

    it('matches with different case', () => {
      const result = fuzzyScore('Claudius', 'claudius')
      expect(result).not.toBeNull()
      expect(result!.tier).toBe(TIER_EXACT)
    })

    it('returns all character indices', () => {
      const result = fuzzyScore('abc', 'abc')
      expect(result!.matchIndices).toEqual([0, 1, 2])
    })
  })

  describe('tier 2: prefix match', () => {
    it('matches prefix of target', () => {
      const result = fuzzyScore('clau', 'claudius')
      expect(result).not.toBeNull()
      expect(result!.tier).toBe(TIER_PREFIX)
      expect(result!.baseScore).toBe(800)
    })

    it('matches prefix case-insensitively', () => {
      const result = fuzzyScore('CLAU', 'claudius')
      expect(result!.tier).toBe(TIER_PREFIX)
    })

    it('returns indices for matched prefix characters', () => {
      const result = fuzzyScore('clau', 'claudius')
      expect(result!.matchIndices).toEqual([0, 1, 2, 3])
    })
  })

  describe('tier 3: word boundary match', () => {
    it('matches first letters of words', () => {
      const result = fuzzyScore('pb', 'Project Browser')
      expect(result).not.toBeNull()
      expect(result!.tier).toBe(TIER_WORD_BOUNDARY)
      expect(result!.baseScore).toBe(600)
    })

    it('matches across hyphenated words', () => {
      const result = fuzzyScore('ms', 'manage-service')
      expect(result).not.toBeNull()
      expect(result!.tier).toBe(TIER_WORD_BOUNDARY)
    })

    it('matches across underscored words', () => {
      const result = fuzzyScore('ms', 'manage_service')
      expect(result).not.toBeNull()
      expect(result!.tier).toBe(TIER_WORD_BOUNDARY)
    })

    it('matches camelCase boundaries', () => {
      const result = fuzzyScore('cc', 'camelCase')
      expect(result).not.toBeNull()
      expect(result!.tier).toBe(TIER_WORD_BOUNDARY)
      expect(result!.matchIndices).toEqual([0, 5])
    })

    it('returns null when boundary chars do not match', () => {
      const result = fuzzyScore('xz', 'Project Browser')
      // xz doesn't match word boundaries P, B
      expect(result?.tier).not.toBe(TIER_WORD_BOUNDARY)
    })
  })

  describe('tier 4: substring match', () => {
    it('matches substring in the middle', () => {
      const result = fuzzyScore('aud', 'claudius')
      expect(result).not.toBeNull()
      expect(result!.tier).toBe(TIER_SUBSTRING)
      expect(result!.baseScore).toBe(400)
    })

    it('returns correct indices for middle substring', () => {
      const result = fuzzyScore('aud', 'claudius')
      expect(result!.matchIndices).toEqual([2, 3, 4])
    })
  })

  describe('tier 5: fuzzy match', () => {
    it('matches characters in order with gaps', () => {
      const result = fuzzyScore('cdus', 'claudius')
      expect(result).not.toBeNull()
      expect(result!.tier).toBe(TIER_FUZZY)
      expect(result!.baseScore).toBe(200)
    })

    it('returns indices of matched characters', () => {
      const result = fuzzyScore('cdus', 'claudius')
      // c=0, d=4, u=6, s=7 (greedy: skips 'i' at 5)
      expect(result!.matchIndices).toEqual([0, 4, 6, 7])
    })

    it('returns null when characters are not in order', () => {
      const result = fuzzyScore('zxy', 'claudius')
      expect(result).toBeNull()
    })
  })

  describe('edge cases', () => {
    it('returns null for empty query', () => {
      expect(fuzzyScore('', 'claudius')).toBeNull()
    })

    it('returns null for empty target', () => {
      expect(fuzzyScore('test', '')).toBeNull()
    })

    it('returns null for query longer than target with no match', () => {
      expect(fuzzyScore('abcdefghij', 'abc')).toBeNull()
    })

    it('prefers higher tiers over lower ones', () => {
      // 'clau' against 'claudius' should be prefix (tier 2), not substring (tier 4)
      const result = fuzzyScore('clau', 'claudius')
      expect(result!.tier).toBe(TIER_PREFIX)
    })

    it('handles single character query', () => {
      const result = fuzzyScore('c', 'claudius')
      expect(result).not.toBeNull()
      expect(result!.tier).toBe(TIER_PREFIX)
    })
  })
})

// ---------------------------------------------------------------------------
// recencyBoost
// ---------------------------------------------------------------------------

describe('recencyBoost', () => {
  it('returns 50 for very recent session', () => {
    const recent = new Date(Date.now() - 1000).toISOString() // 1 second ago
    expect(recencyBoost(recent)).toBeGreaterThanOrEqual(49)
  })

  it('returns ~25 for session 12 hours ago', () => {
    const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString()
    const boost = recencyBoost(twelveHoursAgo)
    expect(boost).toBeGreaterThanOrEqual(24)
    expect(boost).toBeLessThanOrEqual(26)
  })

  it('returns 0 for session older than 24 hours', () => {
    const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()
    expect(recencyBoost(twoDaysAgo)).toBe(0)
  })

  it('returns 0 for exactly 24 hours ago', () => {
    const exactly24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    expect(recencyBoost(exactly24h)).toBe(0)
  })

  it('returns 0 for invalid date string', () => {
    expect(recencyBoost('not-a-date')).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// categoryWeight
// ---------------------------------------------------------------------------

describe('categoryWeight', () => {
  it('returns +100 for running sessions', () => {
    expect(categoryWeight({ isRunning: true })).toBe(100)
  })

  it('returns +50 for recent sessions', () => {
    expect(categoryWeight({ isRecent: true })).toBe(50)
  })

  it('returns +30 for tracked projects', () => {
    expect(categoryWeight({ isTracked: true })).toBe(30)
  })

  it('returns -20 for untracked projects', () => {
    expect(categoryWeight({ isUntracked: true })).toBe(-20)
  })

  it('returns 0 for default', () => {
    expect(categoryWeight({})).toBe(0)
  })

  it('running takes priority over recent', () => {
    // isRunning is checked first
    expect(categoryWeight({ isRunning: true, isRecent: true })).toBe(100)
  })
})

// ---------------------------------------------------------------------------
// ACTION_SCORE constant
// ---------------------------------------------------------------------------

describe('ACTION_SCORE', () => {
  it('is 100', () => {
    expect(ACTION_SCORE).toBe(100)
  })
})
