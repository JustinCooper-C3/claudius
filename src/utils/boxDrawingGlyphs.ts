/**
 * Vector glyph definitions for box-drawing and block element Unicode characters.
 *
 * Each glyph is a function that draws a geometric primitive on a Canvas 2D context.
 * Ported from the xterm.js CustomGlyphs approach (MIT licensed) — these are original
 * geometric implementations, not copied code.
 *
 * Design principles:
 * - Lines extend slightly beyond cell boundaries (-0.5 to cellWidth+0.5) so adjacent
 *   cells' lines connect seamlessly when the canvas clips to cell boundaries.
 * - lineWidth is at least 1 device pixel to prevent subpixel rendering artifacts.
 * - lineCap is 'butt' to prevent caps from extending beyond the intended area.
 * - Center lines at half-pixel offsets for crisp rendering.
 * - Foreground color (strokeStyle/fillStyle) is set by the caller.
 */

export type GlyphRenderer = (
  ctx: CanvasRenderingContext2D,
  cellWidth: number,
  cellHeight: number,
  x: number,
  y: number,
) => void

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Light line width: at least 1 device pixel */
function lightLineWidth(cellWidth: number): number {
  return Math.max(1, Math.round(cellWidth / 7))
}

/** Heavy line width: double the light line width */
function heavyLineWidth(cellWidth: number): number {
  return Math.max(2, Math.round(cellWidth / 7) * 2)
}

/** Center X of a cell, snapped to half-pixel for crisp lines */
function midX(cellWidth: number): number {
  return Math.floor(cellWidth / 2) + 0.5
}

/** Center Y of a cell, snapped to half-pixel for crisp lines */
function midY(cellHeight: number): number {
  return Math.floor(cellHeight / 2) + 0.5
}

/** Draw a horizontal line segment */
function hLine(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  fromX: number,
  toX: number,
  atY: number,
  lw: number,
): void {
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  ctx.beginPath()
  ctx.moveTo(x + fromX, y + atY)
  ctx.lineTo(x + toX, y + atY)
  ctx.stroke()
}

/** Draw a vertical line segment */
function vLine(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  atX: number,
  fromY: number,
  toY: number,
  lw: number,
): void {
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  ctx.beginPath()
  ctx.moveTo(x + atX, y + fromY)
  ctx.lineTo(x + atX, y + toY)
  ctx.stroke()
}

// ---------------------------------------------------------------------------
// Double-line helpers
// ---------------------------------------------------------------------------

/** Offset for double-line variants (distance from center to each parallel line) */
function doubleOffset(cellWidth: number): number {
  return Math.max(2, Math.round(cellWidth / 5))
}

// ---------------------------------------------------------------------------
// Glyph Map
// ---------------------------------------------------------------------------

export const boxDrawingGlyphs: Map<number, GlyphRenderer> = new Map()

// ── Box Drawing: Light Lines ──────────────────────────────────────────

// ─ U+2500 BOX DRAWINGS LIGHT HORIZONTAL
boxDrawingGlyphs.set(0x2500, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  hLine(ctx, x, y, -0.5, cw + 0.5, midY(ch), lw)
})

// │ U+2502 BOX DRAWINGS LIGHT VERTICAL
boxDrawingGlyphs.set(0x2502, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  vLine(ctx, x, y, midX(cw), -0.5, ch + 0.5, lw)
})

// ┌ U+250C BOX DRAWINGS LIGHT DOWN AND RIGHT
boxDrawingGlyphs.set(0x250c, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  hLine(ctx, x, y, midX(cw), cw + 0.5, midY(ch), lw)
  vLine(ctx, x, y, midX(cw), midY(ch), ch + 0.5, lw)
})

// ┐ U+2510 BOX DRAWINGS LIGHT DOWN AND LEFT
boxDrawingGlyphs.set(0x2510, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  hLine(ctx, x, y, -0.5, midX(cw), midY(ch), lw)
  vLine(ctx, x, y, midX(cw), midY(ch), ch + 0.5, lw)
})

// └ U+2514 BOX DRAWINGS LIGHT UP AND RIGHT
boxDrawingGlyphs.set(0x2514, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  hLine(ctx, x, y, midX(cw), cw + 0.5, midY(ch), lw)
  vLine(ctx, x, y, midX(cw), -0.5, midY(ch), lw)
})

// ┘ U+2518 BOX DRAWINGS LIGHT UP AND LEFT
boxDrawingGlyphs.set(0x2518, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  hLine(ctx, x, y, -0.5, midX(cw), midY(ch), lw)
  vLine(ctx, x, y, midX(cw), -0.5, midY(ch), lw)
})

// ├ U+251C BOX DRAWINGS LIGHT VERTICAL AND RIGHT
boxDrawingGlyphs.set(0x251c, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  vLine(ctx, x, y, midX(cw), -0.5, ch + 0.5, lw)
  hLine(ctx, x, y, midX(cw), cw + 0.5, midY(ch), lw)
})

// ┤ U+2524 BOX DRAWINGS LIGHT VERTICAL AND LEFT
boxDrawingGlyphs.set(0x2524, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  vLine(ctx, x, y, midX(cw), -0.5, ch + 0.5, lw)
  hLine(ctx, x, y, -0.5, midX(cw), midY(ch), lw)
})

// ┬ U+252C BOX DRAWINGS LIGHT DOWN AND HORIZONTAL
boxDrawingGlyphs.set(0x252c, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  hLine(ctx, x, y, -0.5, cw + 0.5, midY(ch), lw)
  vLine(ctx, x, y, midX(cw), midY(ch), ch + 0.5, lw)
})

// ┴ U+2534 BOX DRAWINGS LIGHT UP AND HORIZONTAL
boxDrawingGlyphs.set(0x2534, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  hLine(ctx, x, y, -0.5, cw + 0.5, midY(ch), lw)
  vLine(ctx, x, y, midX(cw), -0.5, midY(ch), lw)
})

// ┼ U+253C BOX DRAWINGS LIGHT VERTICAL AND HORIZONTAL
boxDrawingGlyphs.set(0x253c, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  hLine(ctx, x, y, -0.5, cw + 0.5, midY(ch), lw)
  vLine(ctx, x, y, midX(cw), -0.5, ch + 0.5, lw)
})

// ── Box Drawing: Heavy Lines ──────────────────────────────────────────

// ━ U+2501 BOX DRAWINGS HEAVY HORIZONTAL
boxDrawingGlyphs.set(0x2501, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  hLine(ctx, x, y, -0.5, cw + 0.5, midY(ch), lw)
})

// ┃ U+2503 BOX DRAWINGS HEAVY VERTICAL
boxDrawingGlyphs.set(0x2503, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  vLine(ctx, x, y, midX(cw), -0.5, ch + 0.5, lw)
})

// ┏ U+250F BOX DRAWINGS HEAVY DOWN AND RIGHT
boxDrawingGlyphs.set(0x250f, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  hLine(ctx, x, y, midX(cw), cw + 0.5, midY(ch), lw)
  vLine(ctx, x, y, midX(cw), midY(ch), ch + 0.5, lw)
})

// ┓ U+2513 BOX DRAWINGS HEAVY DOWN AND LEFT
boxDrawingGlyphs.set(0x2513, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  hLine(ctx, x, y, -0.5, midX(cw), midY(ch), lw)
  vLine(ctx, x, y, midX(cw), midY(ch), ch + 0.5, lw)
})

// ┗ U+2517 BOX DRAWINGS HEAVY UP AND RIGHT
boxDrawingGlyphs.set(0x2517, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  hLine(ctx, x, y, midX(cw), cw + 0.5, midY(ch), lw)
  vLine(ctx, x, y, midX(cw), -0.5, midY(ch), lw)
})

// ┛ U+251B BOX DRAWINGS HEAVY UP AND LEFT
boxDrawingGlyphs.set(0x251b, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  hLine(ctx, x, y, -0.5, midX(cw), midY(ch), lw)
  vLine(ctx, x, y, midX(cw), -0.5, midY(ch), lw)
})

// ┣ U+2523 BOX DRAWINGS HEAVY VERTICAL AND RIGHT
boxDrawingGlyphs.set(0x2523, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  vLine(ctx, x, y, midX(cw), -0.5, ch + 0.5, lw)
  hLine(ctx, x, y, midX(cw), cw + 0.5, midY(ch), lw)
})

// ┫ U+252B BOX DRAWINGS HEAVY VERTICAL AND LEFT
boxDrawingGlyphs.set(0x252b, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  vLine(ctx, x, y, midX(cw), -0.5, ch + 0.5, lw)
  hLine(ctx, x, y, -0.5, midX(cw), midY(ch), lw)
})

// ┳ U+2533 BOX DRAWINGS HEAVY DOWN AND HORIZONTAL
boxDrawingGlyphs.set(0x2533, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  hLine(ctx, x, y, -0.5, cw + 0.5, midY(ch), lw)
  vLine(ctx, x, y, midX(cw), midY(ch), ch + 0.5, lw)
})

// ┻ U+253B BOX DRAWINGS HEAVY UP AND HORIZONTAL
boxDrawingGlyphs.set(0x253b, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  hLine(ctx, x, y, -0.5, cw + 0.5, midY(ch), lw)
  vLine(ctx, x, y, midX(cw), -0.5, midY(ch), lw)
})

// ╋ U+254B BOX DRAWINGS HEAVY VERTICAL AND HORIZONTAL
boxDrawingGlyphs.set(0x254b, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  hLine(ctx, x, y, -0.5, cw + 0.5, midY(ch), lw)
  vLine(ctx, x, y, midX(cw), -0.5, ch + 0.5, lw)
})

// ── Box Drawing: Mixed Light/Heavy ────────────────────────────────────

// ┍ U+250D HEAVY DOWN AND RIGHT (light horizontal, heavy vertical)
boxDrawingGlyphs.set(0x250d, (ctx, cw, ch, x, y) => {
  hLine(ctx, x, y, midX(cw), cw + 0.5, midY(ch), heavyLineWidth(cw))
  vLine(ctx, x, y, midX(cw), midY(ch), ch + 0.5, lightLineWidth(cw))
})

// ┎ U+250E (light right, heavy down)
boxDrawingGlyphs.set(0x250e, (ctx, cw, ch, x, y) => {
  hLine(ctx, x, y, midX(cw), cw + 0.5, midY(ch), lightLineWidth(cw))
  vLine(ctx, x, y, midX(cw), midY(ch), ch + 0.5, heavyLineWidth(cw))
})

// ┑ U+2511 (heavy left, light down)
boxDrawingGlyphs.set(0x2511, (ctx, cw, ch, x, y) => {
  hLine(ctx, x, y, -0.5, midX(cw), midY(ch), heavyLineWidth(cw))
  vLine(ctx, x, y, midX(cw), midY(ch), ch + 0.5, lightLineWidth(cw))
})

// ┒ U+2512 (light left, heavy down)
boxDrawingGlyphs.set(0x2512, (ctx, cw, ch, x, y) => {
  hLine(ctx, x, y, -0.5, midX(cw), midY(ch), lightLineWidth(cw))
  vLine(ctx, x, y, midX(cw), midY(ch), ch + 0.5, heavyLineWidth(cw))
})

// ┕ U+2515 (heavy right, light up)
boxDrawingGlyphs.set(0x2515, (ctx, cw, ch, x, y) => {
  hLine(ctx, x, y, midX(cw), cw + 0.5, midY(ch), heavyLineWidth(cw))
  vLine(ctx, x, y, midX(cw), -0.5, midY(ch), lightLineWidth(cw))
})

// ┖ U+2516 (light right, heavy up)
boxDrawingGlyphs.set(0x2516, (ctx, cw, ch, x, y) => {
  hLine(ctx, x, y, midX(cw), cw + 0.5, midY(ch), lightLineWidth(cw))
  vLine(ctx, x, y, midX(cw), -0.5, midY(ch), heavyLineWidth(cw))
})

// ┙ U+2519 (heavy left, light up)
boxDrawingGlyphs.set(0x2519, (ctx, cw, ch, x, y) => {
  hLine(ctx, x, y, -0.5, midX(cw), midY(ch), heavyLineWidth(cw))
  vLine(ctx, x, y, midX(cw), -0.5, midY(ch), lightLineWidth(cw))
})

// ┚ U+251A (light left, heavy up)
boxDrawingGlyphs.set(0x251a, (ctx, cw, ch, x, y) => {
  hLine(ctx, x, y, -0.5, midX(cw), midY(ch), lightLineWidth(cw))
  vLine(ctx, x, y, midX(cw), -0.5, midY(ch), heavyLineWidth(cw))
})

// ── Box Drawing: Dashed Lines ─────────────────────────────────────────

// ╌ U+254C BOX DRAWINGS LIGHT DOUBLE DASH HORIZONTAL
boxDrawingGlyphs.set(0x254c, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const my = midY(ch)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  const dashLen = cw / 4
  const gapLen = cw / 8
  ctx.setLineDash([dashLen, gapLen])
  ctx.beginPath()
  ctx.moveTo(x, y + my)
  ctx.lineTo(x + cw, y + my)
  ctx.stroke()
  ctx.setLineDash([])
})

// ╍ U+254D BOX DRAWINGS HEAVY DOUBLE DASH HORIZONTAL
boxDrawingGlyphs.set(0x254d, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  const my = midY(ch)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  const dashLen = cw / 4
  const gapLen = cw / 8
  ctx.setLineDash([dashLen, gapLen])
  ctx.beginPath()
  ctx.moveTo(x, y + my)
  ctx.lineTo(x + cw, y + my)
  ctx.stroke()
  ctx.setLineDash([])
})

// ╎ U+254E BOX DRAWINGS LIGHT DOUBLE DASH VERTICAL
boxDrawingGlyphs.set(0x254e, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const mx = midX(cw)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  const dashLen = ch / 4
  const gapLen = ch / 8
  ctx.setLineDash([dashLen, gapLen])
  ctx.beginPath()
  ctx.moveTo(x + mx, y)
  ctx.lineTo(x + mx, y + ch)
  ctx.stroke()
  ctx.setLineDash([])
})

// ╏ U+254F BOX DRAWINGS HEAVY DOUBLE DASH VERTICAL
boxDrawingGlyphs.set(0x254f, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  const mx = midX(cw)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  const dashLen = ch / 4
  const gapLen = ch / 8
  ctx.setLineDash([dashLen, gapLen])
  ctx.beginPath()
  ctx.moveTo(x + mx, y)
  ctx.lineTo(x + mx, y + ch)
  ctx.stroke()
  ctx.setLineDash([])
})

// ┄ U+2504 BOX DRAWINGS LIGHT TRIPLE DASH HORIZONTAL
boxDrawingGlyphs.set(0x2504, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const my = midY(ch)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  const dashLen = cw / 6
  const gapLen = cw / 12
  ctx.setLineDash([dashLen, gapLen])
  ctx.beginPath()
  ctx.moveTo(x, y + my)
  ctx.lineTo(x + cw, y + my)
  ctx.stroke()
  ctx.setLineDash([])
})

// ┅ U+2505 BOX DRAWINGS HEAVY TRIPLE DASH HORIZONTAL
boxDrawingGlyphs.set(0x2505, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  const my = midY(ch)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  const dashLen = cw / 6
  const gapLen = cw / 12
  ctx.setLineDash([dashLen, gapLen])
  ctx.beginPath()
  ctx.moveTo(x, y + my)
  ctx.lineTo(x + cw, y + my)
  ctx.stroke()
  ctx.setLineDash([])
})

// ┆ U+2506 BOX DRAWINGS LIGHT TRIPLE DASH VERTICAL
boxDrawingGlyphs.set(0x2506, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const mx = midX(cw)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  const dashLen = ch / 6
  const gapLen = ch / 12
  ctx.setLineDash([dashLen, gapLen])
  ctx.beginPath()
  ctx.moveTo(x + mx, y)
  ctx.lineTo(x + mx, y + ch)
  ctx.stroke()
  ctx.setLineDash([])
})

// ┇ U+2507 BOX DRAWINGS HEAVY TRIPLE DASH VERTICAL
boxDrawingGlyphs.set(0x2507, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  const mx = midX(cw)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  const dashLen = ch / 6
  const gapLen = ch / 12
  ctx.setLineDash([dashLen, gapLen])
  ctx.beginPath()
  ctx.moveTo(x + mx, y)
  ctx.lineTo(x + mx, y + ch)
  ctx.stroke()
  ctx.setLineDash([])
})

// ┈ U+2508 BOX DRAWINGS LIGHT QUADRUPLE DASH HORIZONTAL
boxDrawingGlyphs.set(0x2508, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const my = midY(ch)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  const dashLen = cw / 8
  const gapLen = cw / 16
  ctx.setLineDash([dashLen, gapLen])
  ctx.beginPath()
  ctx.moveTo(x, y + my)
  ctx.lineTo(x + cw, y + my)
  ctx.stroke()
  ctx.setLineDash([])
})

// ┉ U+2509 BOX DRAWINGS HEAVY QUADRUPLE DASH HORIZONTAL
boxDrawingGlyphs.set(0x2509, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  const my = midY(ch)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  const dashLen = cw / 8
  const gapLen = cw / 16
  ctx.setLineDash([dashLen, gapLen])
  ctx.beginPath()
  ctx.moveTo(x, y + my)
  ctx.lineTo(x + cw, y + my)
  ctx.stroke()
  ctx.setLineDash([])
})

// ┊ U+250A BOX DRAWINGS LIGHT QUADRUPLE DASH VERTICAL
boxDrawingGlyphs.set(0x250a, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const mx = midX(cw)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  const dashLen = ch / 8
  const gapLen = ch / 16
  ctx.setLineDash([dashLen, gapLen])
  ctx.beginPath()
  ctx.moveTo(x + mx, y)
  ctx.lineTo(x + mx, y + ch)
  ctx.stroke()
  ctx.setLineDash([])
})

// ┋ U+250B BOX DRAWINGS HEAVY QUADRUPLE DASH VERTICAL
boxDrawingGlyphs.set(0x250b, (ctx, cw, ch, x, y) => {
  const lw = heavyLineWidth(cw)
  const mx = midX(cw)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  const dashLen = ch / 8
  const gapLen = ch / 16
  ctx.setLineDash([dashLen, gapLen])
  ctx.beginPath()
  ctx.moveTo(x + mx, y)
  ctx.lineTo(x + mx, y + ch)
  ctx.stroke()
  ctx.setLineDash([])
})

// ── Box Drawing: Double Lines ─────────────────────────────────────────

// ═ U+2550 BOX DRAWINGS DOUBLE HORIZONTAL
boxDrawingGlyphs.set(0x2550, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const my = Math.floor(ch / 2)
  hLine(ctx, x, y, -0.5, cw + 0.5, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, -0.5, cw + 0.5, my + off / 2 + 0.5, lw)
})

// ║ U+2551 BOX DRAWINGS DOUBLE VERTICAL
boxDrawingGlyphs.set(0x2551, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  vLine(ctx, x, y, mx - off / 2 + 0.5, -0.5, ch + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, -0.5, ch + 0.5, lw)
})

// ╔ U+2554 BOX DRAWINGS DOUBLE DOWN AND RIGHT
boxDrawingGlyphs.set(0x2554, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = Math.floor(ch / 2)
  // outer corner
  hLine(ctx, x, y, mx - off / 2 + 0.5, cw + 0.5, my - off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx - off / 2 + 0.5, my - off / 2 + 0.5, ch + 0.5, lw)
  // inner corner
  hLine(ctx, x, y, mx + off / 2 + 0.5, cw + 0.5, my + off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, my + off / 2 + 0.5, ch + 0.5, lw)
})

// ╗ U+2557 BOX DRAWINGS DOUBLE DOWN AND LEFT
boxDrawingGlyphs.set(0x2557, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = Math.floor(ch / 2)
  hLine(ctx, x, y, -0.5, mx + off / 2 + 0.5, my - off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, my - off / 2 + 0.5, ch + 0.5, lw)
  hLine(ctx, x, y, -0.5, mx - off / 2 + 0.5, my + off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx - off / 2 + 0.5, my + off / 2 + 0.5, ch + 0.5, lw)
})

// ╚ U+255A BOX DRAWINGS DOUBLE UP AND RIGHT
boxDrawingGlyphs.set(0x255a, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = Math.floor(ch / 2)
  hLine(ctx, x, y, mx - off / 2 + 0.5, cw + 0.5, my + off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx - off / 2 + 0.5, -0.5, my + off / 2 + 0.5, lw)
  hLine(ctx, x, y, mx + off / 2 + 0.5, cw + 0.5, my - off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, -0.5, my - off / 2 + 0.5, lw)
})

// ╝ U+255D BOX DRAWINGS DOUBLE UP AND LEFT
boxDrawingGlyphs.set(0x255d, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = Math.floor(ch / 2)
  hLine(ctx, x, y, -0.5, mx + off / 2 + 0.5, my + off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, -0.5, my + off / 2 + 0.5, lw)
  hLine(ctx, x, y, -0.5, mx - off / 2 + 0.5, my - off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx - off / 2 + 0.5, -0.5, my - off / 2 + 0.5, lw)
})

// ╠ U+2560 BOX DRAWINGS DOUBLE VERTICAL AND RIGHT
boxDrawingGlyphs.set(0x2560, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = Math.floor(ch / 2)
  // left vertical (full height)
  vLine(ctx, x, y, mx - off / 2 + 0.5, -0.5, ch + 0.5, lw)
  // right vertical (split with gap for horizontal lines)
  vLine(ctx, x, y, mx + off / 2 + 0.5, -0.5, my - off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, my + off / 2 + 0.5, ch + 0.5, lw)
  // horizontal lines
  hLine(ctx, x, y, mx - off / 2 + 0.5, cw + 0.5, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, mx - off / 2 + 0.5, cw + 0.5, my + off / 2 + 0.5, lw)
})

// ╣ U+2563 BOX DRAWINGS DOUBLE VERTICAL AND LEFT
boxDrawingGlyphs.set(0x2563, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = Math.floor(ch / 2)
  // right vertical (full height)
  vLine(ctx, x, y, mx + off / 2 + 0.5, -0.5, ch + 0.5, lw)
  // left vertical (split)
  vLine(ctx, x, y, mx - off / 2 + 0.5, -0.5, my - off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx - off / 2 + 0.5, my + off / 2 + 0.5, ch + 0.5, lw)
  // horizontal lines
  hLine(ctx, x, y, -0.5, mx + off / 2 + 0.5, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, -0.5, mx + off / 2 + 0.5, my + off / 2 + 0.5, lw)
})

// ╦ U+2566 BOX DRAWINGS DOUBLE DOWN AND HORIZONTAL
boxDrawingGlyphs.set(0x2566, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = Math.floor(ch / 2)
  // top horizontal (full width)
  hLine(ctx, x, y, -0.5, cw + 0.5, my - off / 2 + 0.5, lw)
  // bottom horizontal (split)
  hLine(ctx, x, y, -0.5, mx - off / 2 + 0.5, my + off / 2 + 0.5, lw)
  hLine(ctx, x, y, mx + off / 2 + 0.5, cw + 0.5, my + off / 2 + 0.5, lw)
  // vertical lines down
  vLine(ctx, x, y, mx - off / 2 + 0.5, my - off / 2 + 0.5, ch + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, my - off / 2 + 0.5, ch + 0.5, lw)
})

// ╩ U+2569 BOX DRAWINGS DOUBLE UP AND HORIZONTAL
boxDrawingGlyphs.set(0x2569, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = Math.floor(ch / 2)
  // bottom horizontal (full width)
  hLine(ctx, x, y, -0.5, cw + 0.5, my + off / 2 + 0.5, lw)
  // top horizontal (split)
  hLine(ctx, x, y, -0.5, mx - off / 2 + 0.5, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, mx + off / 2 + 0.5, cw + 0.5, my - off / 2 + 0.5, lw)
  // vertical lines up
  vLine(ctx, x, y, mx - off / 2 + 0.5, -0.5, my + off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, -0.5, my + off / 2 + 0.5, lw)
})

// ╬ U+256C BOX DRAWINGS DOUBLE VERTICAL AND HORIZONTAL
boxDrawingGlyphs.set(0x256c, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = Math.floor(ch / 2)
  // horizontal lines (split around vertical gap)
  hLine(ctx, x, y, -0.5, mx - off / 2 + 0.5, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, mx + off / 2 + 0.5, cw + 0.5, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, -0.5, mx - off / 2 + 0.5, my + off / 2 + 0.5, lw)
  hLine(ctx, x, y, mx + off / 2 + 0.5, cw + 0.5, my + off / 2 + 0.5, lw)
  // vertical lines (split around horizontal gap)
  vLine(ctx, x, y, mx - off / 2 + 0.5, -0.5, my - off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx - off / 2 + 0.5, my + off / 2 + 0.5, ch + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, -0.5, my - off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, my + off / 2 + 0.5, ch + 0.5, lw)
})

// ── Box Drawing: Mixed Single/Double ──────────────────────────────────

// ╒ U+2552 DOUBLE DOWN AND SINGLE RIGHT (double horizontal, single vertical)
boxDrawingGlyphs.set(0x2552, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = midX(cw)
  const my = Math.floor(ch / 2)
  hLine(ctx, x, y, mx, cw + 0.5, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, mx, cw + 0.5, my + off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx, midY(ch), ch + 0.5, lw)
})

// ╕ U+2555 DOUBLE DOWN AND SINGLE LEFT
boxDrawingGlyphs.set(0x2555, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = midX(cw)
  const my = Math.floor(ch / 2)
  hLine(ctx, x, y, -0.5, mx, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, -0.5, mx, my + off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx, midY(ch), ch + 0.5, lw)
})

// ╘ U+2558 DOUBLE UP AND SINGLE RIGHT
boxDrawingGlyphs.set(0x2558, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = midX(cw)
  const my = Math.floor(ch / 2)
  hLine(ctx, x, y, mx, cw + 0.5, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, mx, cw + 0.5, my + off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx, -0.5, midY(ch), lw)
})

// ╛ U+255B DOUBLE UP AND SINGLE LEFT
boxDrawingGlyphs.set(0x255b, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = midX(cw)
  const my = Math.floor(ch / 2)
  hLine(ctx, x, y, -0.5, mx, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, -0.5, mx, my + off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx, -0.5, midY(ch), lw)
})

// ╓ U+2553 SINGLE DOWN AND DOUBLE RIGHT (single horizontal, double vertical)
boxDrawingGlyphs.set(0x2553, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = midY(ch)
  hLine(ctx, x, y, midX(cw), cw + 0.5, my, lw)
  vLine(ctx, x, y, mx - off / 2 + 0.5, my, ch + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, my, ch + 0.5, lw)
})

// ╖ U+2556 SINGLE DOWN AND DOUBLE LEFT
boxDrawingGlyphs.set(0x2556, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = midY(ch)
  hLine(ctx, x, y, -0.5, midX(cw), my, lw)
  vLine(ctx, x, y, mx - off / 2 + 0.5, my, ch + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, my, ch + 0.5, lw)
})

// ╙ U+2559 SINGLE UP AND DOUBLE RIGHT
boxDrawingGlyphs.set(0x2559, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = midY(ch)
  hLine(ctx, x, y, midX(cw), cw + 0.5, my, lw)
  vLine(ctx, x, y, mx - off / 2 + 0.5, -0.5, my, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, -0.5, my, lw)
})

// ╜ U+255C SINGLE UP AND DOUBLE LEFT
boxDrawingGlyphs.set(0x255c, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = midY(ch)
  hLine(ctx, x, y, -0.5, midX(cw), my, lw)
  vLine(ctx, x, y, mx - off / 2 + 0.5, -0.5, my, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, -0.5, my, lw)
})

// ╞ U+255E SINGLE VERTICAL AND DOUBLE RIGHT
boxDrawingGlyphs.set(0x255e, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = midX(cw)
  const my = Math.floor(ch / 2)
  vLine(ctx, x, y, mx, -0.5, ch + 0.5, lw)
  hLine(ctx, x, y, mx, cw + 0.5, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, mx, cw + 0.5, my + off / 2 + 0.5, lw)
})

// ╡ U+2561 SINGLE VERTICAL AND DOUBLE LEFT
boxDrawingGlyphs.set(0x2561, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = midX(cw)
  const my = Math.floor(ch / 2)
  vLine(ctx, x, y, mx, -0.5, ch + 0.5, lw)
  hLine(ctx, x, y, -0.5, mx, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, -0.5, mx, my + off / 2 + 0.5, lw)
})

// ╟ U+255F DOUBLE VERTICAL AND SINGLE RIGHT
boxDrawingGlyphs.set(0x255f, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = midY(ch)
  vLine(ctx, x, y, mx - off / 2 + 0.5, -0.5, ch + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, -0.5, ch + 0.5, lw)
  hLine(ctx, x, y, mx + off / 2 + 0.5, cw + 0.5, my, lw)
})

// ╢ U+2562 DOUBLE VERTICAL AND SINGLE LEFT
boxDrawingGlyphs.set(0x2562, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = midY(ch)
  vLine(ctx, x, y, mx - off / 2 + 0.5, -0.5, ch + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, -0.5, ch + 0.5, lw)
  hLine(ctx, x, y, -0.5, mx - off / 2 + 0.5, my, lw)
})

// ╤ U+2564 DOUBLE HORIZONTAL AND SINGLE DOWN
boxDrawingGlyphs.set(0x2564, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = midX(cw)
  const my = Math.floor(ch / 2)
  hLine(ctx, x, y, -0.5, cw + 0.5, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, -0.5, cw + 0.5, my + off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx, midY(ch), ch + 0.5, lw)
})

// ╧ U+2567 DOUBLE HORIZONTAL AND SINGLE UP
boxDrawingGlyphs.set(0x2567, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = midX(cw)
  const my = Math.floor(ch / 2)
  hLine(ctx, x, y, -0.5, cw + 0.5, my - off / 2 + 0.5, lw)
  hLine(ctx, x, y, -0.5, cw + 0.5, my + off / 2 + 0.5, lw)
  vLine(ctx, x, y, mx, -0.5, midY(ch), lw)
})

// ╥ U+2565 SINGLE HORIZONTAL AND DOUBLE DOWN
boxDrawingGlyphs.set(0x2565, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = midY(ch)
  hLine(ctx, x, y, -0.5, cw + 0.5, my, lw)
  vLine(ctx, x, y, mx - off / 2 + 0.5, my, ch + 0.5, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, my, ch + 0.5, lw)
})

// ╨ U+2568 SINGLE HORIZONTAL AND DOUBLE UP
boxDrawingGlyphs.set(0x2568, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const off = doubleOffset(cw)
  const mx = Math.floor(cw / 2)
  const my = midY(ch)
  hLine(ctx, x, y, -0.5, cw + 0.5, my, lw)
  vLine(ctx, x, y, mx - off / 2 + 0.5, -0.5, my, lw)
  vLine(ctx, x, y, mx + off / 2 + 0.5, -0.5, my, lw)
})

// ── Box Drawing: Rounded Corners ──────────────────────────────────────

// ╭ U+256D BOX DRAWINGS LIGHT ARC DOWN AND RIGHT
boxDrawingGlyphs.set(0x256d, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const mx = midX(cw)
  const my = midY(ch)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  ctx.beginPath()
  ctx.moveTo(x + cw + 0.5, y + my)
  ctx.lineTo(x + mx + cw * 0.15, y + my)
  ctx.arcTo(x + mx, y + my, x + mx, y + my + ch * 0.15, Math.min(cw, ch) * 0.4)
  ctx.lineTo(x + mx, y + ch + 0.5)
  ctx.stroke()
})

// ╮ U+256E BOX DRAWINGS LIGHT ARC DOWN AND LEFT
boxDrawingGlyphs.set(0x256e, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const mx = midX(cw)
  const my = midY(ch)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  ctx.beginPath()
  ctx.moveTo(x - 0.5, y + my)
  ctx.lineTo(x + mx - cw * 0.15, y + my)
  ctx.arcTo(x + mx, y + my, x + mx, y + my + ch * 0.15, Math.min(cw, ch) * 0.4)
  ctx.lineTo(x + mx, y + ch + 0.5)
  ctx.stroke()
})

// ╯ U+256F BOX DRAWINGS LIGHT ARC UP AND LEFT
boxDrawingGlyphs.set(0x256f, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const mx = midX(cw)
  const my = midY(ch)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  ctx.beginPath()
  ctx.moveTo(x - 0.5, y + my)
  ctx.lineTo(x + mx - cw * 0.15, y + my)
  ctx.arcTo(x + mx, y + my, x + mx, y + my - ch * 0.15, Math.min(cw, ch) * 0.4)
  ctx.lineTo(x + mx, y - 0.5)
  ctx.stroke()
})

// ╰ U+2570 BOX DRAWINGS LIGHT ARC UP AND RIGHT
boxDrawingGlyphs.set(0x2570, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  const mx = midX(cw)
  const my = midY(ch)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  ctx.beginPath()
  ctx.moveTo(x + cw + 0.5, y + my)
  ctx.lineTo(x + mx + cw * 0.15, y + my)
  ctx.arcTo(x + mx, y + my, x + mx, y + my - ch * 0.15, Math.min(cw, ch) * 0.4)
  ctx.lineTo(x + mx, y - 0.5)
  ctx.stroke()
})

// ── Box Drawing: Diagonal Lines ───────────────────────────────────────

// ╱ U+2571 BOX DRAWINGS LIGHT DIAGONAL UPPER RIGHT TO LOWER LEFT
boxDrawingGlyphs.set(0x2571, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  ctx.beginPath()
  ctx.moveTo(x + cw, y)
  ctx.lineTo(x, y + ch)
  ctx.stroke()
})

// ╲ U+2572 BOX DRAWINGS LIGHT DIAGONAL UPPER LEFT TO LOWER RIGHT
boxDrawingGlyphs.set(0x2572, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + cw, y + ch)
  ctx.stroke()
})

// ╳ U+2573 BOX DRAWINGS LIGHT DIAGONAL CROSS
boxDrawingGlyphs.set(0x2573, (ctx, cw, ch, x, y) => {
  const lw = lightLineWidth(cw)
  ctx.lineWidth = lw
  ctx.lineCap = 'butt'
  ctx.beginPath()
  ctx.moveTo(x + cw, y)
  ctx.lineTo(x, y + ch)
  ctx.moveTo(x, y)
  ctx.lineTo(x + cw, y + ch)
  ctx.stroke()
})

// ── Block Elements ────────────────────────────────────────────────────

// ▀ U+2580 UPPER HALF BLOCK
boxDrawingGlyphs.set(0x2580, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, cw, Math.ceil(ch / 2))
})

// ▄ U+2584 LOWER HALF BLOCK
boxDrawingGlyphs.set(0x2584, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y + Math.floor(ch / 2), cw, Math.ceil(ch / 2))
})

// █ U+2588 FULL BLOCK
boxDrawingGlyphs.set(0x2588, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, cw, ch)
})

// ▌ U+258C LEFT HALF BLOCK
boxDrawingGlyphs.set(0x258c, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, Math.ceil(cw / 2), ch)
})

// ▐ U+2590 RIGHT HALF BLOCK
boxDrawingGlyphs.set(0x2590, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x + Math.floor(cw / 2), y, Math.ceil(cw / 2), ch)
})

// ▔ U+2594 UPPER ONE EIGHTH BLOCK
boxDrawingGlyphs.set(0x2594, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, cw, Math.max(1, Math.round(ch / 8)))
})

// ▁ U+2581 LOWER ONE EIGHTH BLOCK
boxDrawingGlyphs.set(0x2581, (ctx, cw, ch, x, y) => {
  const h = Math.max(1, Math.round(ch / 8))
  ctx.fillRect(x, y + ch - h, cw, h)
})

// ▂ U+2582 LOWER ONE QUARTER BLOCK
boxDrawingGlyphs.set(0x2582, (ctx, cw, ch, x, y) => {
  const h = Math.max(1, Math.round(ch / 4))
  ctx.fillRect(x, y + ch - h, cw, h)
})

// ▃ U+2583 LOWER THREE EIGHTHS BLOCK
boxDrawingGlyphs.set(0x2583, (ctx, cw, ch, x, y) => {
  const h = Math.max(1, Math.round((ch * 3) / 8))
  ctx.fillRect(x, y + ch - h, cw, h)
})

// ▅ U+2585 LOWER FIVE EIGHTHS BLOCK
boxDrawingGlyphs.set(0x2585, (ctx, cw, ch, x, y) => {
  const h = Math.max(1, Math.round((ch * 5) / 8))
  ctx.fillRect(x, y + ch - h, cw, h)
})

// ▆ U+2586 LOWER THREE QUARTERS BLOCK
boxDrawingGlyphs.set(0x2586, (ctx, cw, ch, x, y) => {
  const h = Math.max(1, Math.round((ch * 3) / 4))
  ctx.fillRect(x, y + ch - h, cw, h)
})

// ▇ U+2587 LOWER SEVEN EIGHTHS BLOCK
boxDrawingGlyphs.set(0x2587, (ctx, cw, ch, x, y) => {
  const h = Math.max(1, Math.round((ch * 7) / 8))
  ctx.fillRect(x, y + ch - h, cw, h)
})

// ▎ U+258E LEFT ONE QUARTER BLOCK
boxDrawingGlyphs.set(0x258e, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, Math.max(1, Math.round(cw / 4)), ch)
})

// ▍ U+258D LEFT THREE EIGHTHS BLOCK
boxDrawingGlyphs.set(0x258d, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, Math.max(1, Math.round((cw * 3) / 8)), ch)
})

// ▋ U+258B LEFT FIVE EIGHTHS BLOCK
boxDrawingGlyphs.set(0x258b, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, Math.max(1, Math.round((cw * 5) / 8)), ch)
})

// ▊ U+258A LEFT THREE QUARTERS BLOCK
boxDrawingGlyphs.set(0x258a, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, Math.max(1, Math.round((cw * 3) / 4)), ch)
})

// ▉ U+2589 LEFT SEVEN EIGHTHS BLOCK
boxDrawingGlyphs.set(0x2589, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, Math.max(1, Math.round((cw * 7) / 8)), ch)
})

// ▕ U+2595 RIGHT ONE EIGHTH BLOCK
boxDrawingGlyphs.set(0x2595, (ctx, cw, ch, x, y) => {
  const w = Math.max(1, Math.round(cw / 8))
  ctx.fillRect(x + cw - w, y, w, ch)
})

// ▖ U+2596 QUADRANT LOWER LEFT
boxDrawingGlyphs.set(0x2596, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y + Math.floor(ch / 2), Math.ceil(cw / 2), Math.ceil(ch / 2))
})

// ▗ U+2597 QUADRANT LOWER RIGHT
boxDrawingGlyphs.set(0x2597, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x + Math.floor(cw / 2), y + Math.floor(ch / 2), Math.ceil(cw / 2), Math.ceil(ch / 2))
})

// ▘ U+2598 QUADRANT UPPER LEFT
boxDrawingGlyphs.set(0x2598, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, Math.ceil(cw / 2), Math.ceil(ch / 2))
})

// ▙ U+2599 QUADRANT UPPER LEFT AND LOWER LEFT AND LOWER RIGHT
boxDrawingGlyphs.set(0x2599, (ctx, cw, ch, x, y) => {
  const hw = Math.ceil(cw / 2)
  const hh = Math.ceil(ch / 2)
  ctx.fillRect(x, y, hw, hh) // upper left
  ctx.fillRect(x, y + Math.floor(ch / 2), cw, Math.ceil(ch / 2)) // lower full
})

// ▚ U+259A QUADRANT UPPER LEFT AND LOWER RIGHT
boxDrawingGlyphs.set(0x259a, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, Math.ceil(cw / 2), Math.ceil(ch / 2))
  ctx.fillRect(x + Math.floor(cw / 2), y + Math.floor(ch / 2), Math.ceil(cw / 2), Math.ceil(ch / 2))
})

// ▛ U+259B QUADRANT UPPER LEFT AND UPPER RIGHT AND LOWER LEFT
boxDrawingGlyphs.set(0x259b, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, cw, Math.ceil(ch / 2)) // upper full
  ctx.fillRect(x, y + Math.floor(ch / 2), Math.ceil(cw / 2), Math.ceil(ch / 2)) // lower left
})

// ▜ U+259C QUADRANT UPPER LEFT AND UPPER RIGHT AND LOWER RIGHT
boxDrawingGlyphs.set(0x259c, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x, y, cw, Math.ceil(ch / 2)) // upper full
  ctx.fillRect(x + Math.floor(cw / 2), y + Math.floor(ch / 2), Math.ceil(cw / 2), Math.ceil(ch / 2)) // lower right
})

// ▝ U+259D QUADRANT UPPER RIGHT
boxDrawingGlyphs.set(0x259d, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x + Math.floor(cw / 2), y, Math.ceil(cw / 2), Math.ceil(ch / 2))
})

// ▞ U+259E QUADRANT UPPER RIGHT AND LOWER LEFT
boxDrawingGlyphs.set(0x259e, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x + Math.floor(cw / 2), y, Math.ceil(cw / 2), Math.ceil(ch / 2))
  ctx.fillRect(x, y + Math.floor(ch / 2), Math.ceil(cw / 2), Math.ceil(ch / 2))
})

// ▟ U+259F QUADRANT UPPER RIGHT AND LOWER LEFT AND LOWER RIGHT
boxDrawingGlyphs.set(0x259f, (ctx, cw, ch, x, y) => {
  ctx.fillRect(x + Math.floor(cw / 2), y, Math.ceil(cw / 2), Math.ceil(ch / 2)) // upper right
  ctx.fillRect(x, y + Math.floor(ch / 2), cw, Math.ceil(ch / 2)) // lower full
})

// ── Shade Characters ──────────────────────────────────────────────────

// ░ U+2591 LIGHT SHADE (25%)
boxDrawingGlyphs.set(0x2591, (ctx, cw, ch, x, y) => {
  ctx.save()
  ctx.globalAlpha = 0.25
  ctx.fillRect(x, y, cw, ch)
  ctx.restore()
})

// ▒ U+2592 MEDIUM SHADE (50%)
boxDrawingGlyphs.set(0x2592, (ctx, cw, ch, x, y) => {
  ctx.save()
  ctx.globalAlpha = 0.5
  ctx.fillRect(x, y, cw, ch)
  ctx.restore()
})

// ▓ U+2593 DARK SHADE (75%)
boxDrawingGlyphs.set(0x2593, (ctx, cw, ch, x, y) => {
  ctx.save()
  ctx.globalAlpha = 0.75
  ctx.fillRect(x, y, cw, ch)
  ctx.restore()
})

// ▔ U+2594 already defined above (UPPER ONE EIGHTH BLOCK)
// ▕ U+2595 already defined above (RIGHT ONE EIGHTH BLOCK)
