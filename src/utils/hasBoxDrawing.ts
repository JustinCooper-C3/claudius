/**
 * Detects whether text contains box-drawing or block element Unicode characters.
 *
 * Scans for characters in:
 * - U+2500-U+257F (box-drawing: lines, corners, junctions)
 * - U+2580-U+259F (block elements: fills, shading)
 *
 * The default threshold of 3 prevents false positives from incidental
 * single-character usage (e.g., a lone `|` in a comment).
 */
const BOX_DRAWING_RE = /[\u2500-\u257F\u2580-\u259F]/g

export function hasBoxDrawing(text: string, threshold = 3): boolean {
  if (!text) return false

  const matches = text.match(BOX_DRAWING_RE)
  return matches !== null && matches.length >= threshold
}
