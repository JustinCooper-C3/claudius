/**
 * Build highlighted label segments from match indices.
 * Returns array of { text, highlighted } segments for rendering.
 *
 * Takes a label string and an array of character indices that matched
 * a search query. Consecutive matching/non-matching characters are
 * merged into segments so the caller can render highlighted spans.
 */
export function buildHighlightSegments(
  label: string,
  matchIndices: number[],
): Array<{ text: string; highlighted: boolean }> {
  if (matchIndices.length === 0) {
    return [{ text: label, highlighted: false }]
  }

  const indexSet = new Set(matchIndices)
  const segments: Array<{ text: string; highlighted: boolean }> = []
  let current = ''
  let currentHighlighted = false

  for (let i = 0; i < label.length; i++) {
    const isMatch = indexSet.has(i)
    if (i === 0) {
      currentHighlighted = isMatch
      current = label[i]
    } else if (isMatch === currentHighlighted) {
      current += label[i]
    } else {
      segments.push({ text: current, highlighted: currentHighlighted })
      current = label[i]
      currentHighlighted = isMatch
    }
  }

  if (current.length > 0) {
    segments.push({ text: current, highlighted: currentHighlighted })
  }

  return segments
}
