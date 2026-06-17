import { computed } from 'vue'

// Load all pixelarticon SVGs at build time as raw strings.
// Using the full Gumroad v2.1 set (2200+ icons) from src/assets/icons/.
// This runs once at module load — the icon map is shared across all consumers.
const allIcons = import.meta.glob('@/assets/icons/pixelarticons/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
})

/**
 * Normalize SVG fill attributes for theme compatibility.
 * The full pixelarticons set uses `fill="black"` / `fill="none"` —
 * we replace `fill="black"` with `fill="currentColor"` so icons
 * inherit the badge/component text color.
 */
function normalizeSvg(raw: string): string {
  return raw.replace(/fill="black"/g, 'fill="currentColor"')
}

// Build the icon map, filtering out -sharp and -glyph variants
const icons: Map<string, string> = new Map()
for (const [path, svg] of Object.entries(allIcons)) {
  const filename = path.split('/').pop()!.replace('.svg', '')
  if (filename.endsWith('-sharp')) continue
  if (filename.endsWith('-glyph')) continue
  icons.set(filename, normalizeSvg(svg as string))
}

// Pre-computed sorted names (module-level singleton)
const sortedNames = [...icons.keys()].sort()

/**
 * Composable for accessing the bundled pixelarticons library (full v2.1).
 *
 * Provides a searchable, pre-loaded collection of ~1100 pixel art icons
 * (sharp/glyph variants filtered out). Icons are loaded as raw SVG strings
 * at build time via import.meta.glob — zero runtime cost.
 *
 * @returns Icon names, SVG lookup, search, and count
 */
export function usePixelarticons() {
  /** All available icon names, sorted alphabetically. */
  const iconNames = computed(() => sortedNames)

  /** Total number of available icons. */
  const count = icons.size

  /**
   * Get the raw SVG string for an icon by name.
   * Returns null if the icon name is not found.
   */
  function getSvg(name: string): string | null {
    return icons.get(name) ?? null
  }

  /**
   * Filter icon names by substring match on name.
   * Empty query returns all icon names.
   */
  function search(query: string): string[] {
    if (!query) return sortedNames
    const lower = query.toLowerCase()
    return sortedNames.filter((name) => name.includes(lower))
  }

  return {
    iconNames,
    getSvg,
    search,
    count,
  }
}
