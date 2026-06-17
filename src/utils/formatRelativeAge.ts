/**
 * Compact relative-age and duration formatters sharing one set of
 * m/h/d/w/mo bucket thresholds (see docs/reference/session-sorting.md).
 */

/** Parses an ISO timestamp to epoch ms; null for null/invalid input. */
function parseTimestamp(isoTimestamp: string | null): number | null {
  if (isoTimestamp === null) return null

  const time = new Date(isoTimestamp).getTime()
  return Number.isNaN(time) ? null : time
}

/**
 * Shared duration-bucket formatter. Returns the compact bucket label for a
 * duration of one minute or more ("5m", "3h", "3d", "2w", "4mo"), or null
 * for sub-minute durations so each caller applies its own sub-minute label.
 *
 * Buckets:
 * - < 60m  -> "{n}m"
 * - < 24h  -> "{n}h"
 * - < 7d   -> "{n}d"
 * - < 30d  -> "{n}w"
 * - >= 30d -> "{n}mo"
 */
function formatDurationBucket(durationMs: number): string | null {
  const seconds = Math.floor(durationMs / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)

  if (seconds < 60) return null
  if (minutes < 60) return `${minutes}m`
  if (hours < 24) return `${hours}h`
  if (days < 7) return `${days}d`
  if (days < 30) {
    const weeks = Math.floor(days / 7)
    return `${weeks}w`
  }

  const months = Math.floor(days / 30)
  return `${months}mo`
}

/**
 * Formats an ISO timestamp into a compact relative age string.
 *
 * Output format:
 * - null/invalid -> ""
 * - < 60s       -> "now"
 * - < 60m       -> "{n}m"
 * - < 24h       -> "{n}h"
 * - < 7d        -> "{n}d"
 * - < 30d       -> "{n}w"
 * - >= 30d      -> "{n}mo"
 */
export function formatRelativeAge(isoTimestamp: string | null): string {
  const time = parseTimestamp(isoTimestamp)
  if (time === null) return ''

  const diffMs = Date.now() - time

  // Future dates or essentially "now"
  if (diffMs < 0) return 'now'

  return formatDurationBucket(diffMs) ?? 'now'
}

/**
 * Suffixed relative age for prose surfaces: "" | "now" | "2h ago" | "3d ago".
 *
 * Shares formatRelativeAge's buckets exactly; "now" carries no suffix
 * (never "now ago") and null/invalid input returns "" so callers can
 * collapse the element on an empty string.
 */
export function formatRelativeAgeLong(isoTimestamp: string | null): string {
  const age = formatRelativeAge(isoTimestamp)
  if (age === '' || age === 'now') return age
  return `${age} ago`
}

/**
 * Compact duration between two timestamps: "" | "<1m" | "5m" | "3h" | "3d" |
 * "2w" | "4mo".
 *
 * Pure duration formatter (not now-relative), reusing the shared m/h/d/w/mo
 * buckets. Returns "" when either input is null/invalid or when the end
 * precedes the start.
 */
export function formatActiveSpan(startIso: string | null, endIso: string | null): string {
  const start = parseTimestamp(startIso)
  const end = parseTimestamp(endIso)
  if (start === null || end === null) return ''
  if (end < start) return ''

  return formatDurationBucket(end - start) ?? '<1m'
}
