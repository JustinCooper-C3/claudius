/**
 * Formats a token count into a compact human-readable string.
 *
 * Output format:
 * - < 1,000      -> plain digits ("999")
 * - >= 1,000     -> one decimal, lowercase k ("1.2k")
 * - >= 1,000,000 -> one decimal, uppercase M ("1.5M")
 */
export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`
  return String(n)
}
