/**
 * =============================================================================
 * FILE: src/lib/noteColors.js
 * VERSION: v3 (previously v1-v2 — see REVISION HISTORY below)
 * =============================================================================
 * PURPOSE
 *   The fixed palette notes can be colored with, as stored KEYS ('red',
 *   'blue', …) mapped to soft pastel card backgrounds in the light theme and
 *   deep muted ones in the dark theme (Keep-style: the whole card takes the
 *   color, not a stripe).
 *
 * WHY KEYS, NOT HEX VALUES, ARE STORED
 *   The database keeps 'purple', not a color code, so the actual shades can
 *   be retuned here (as v3 did) without touching any saved note.
 *
 * WHERE THE SHADES LIVE
 *   The real values are CSS variables (--note-<key>) defined in index.css
 *   inside the `.keep-notes` scope, once for dark and once for
 *   `:root[data-theme='light']`, so a card follows the app's light/dark
 *   setting with no JavaScript. `swatch` below is only a fallback for places
 *   outside that scope.
 *
 * EDGE CASES
 *   - An unknown key (e.g. from a newer app version) shows as Default.
 *   - Keys from v1/v2 (red … pink) are all kept, so old notes keep a color.
 *
 * REVISION HISTORY
 *   v1 — palette + getNoteColorHex(), stripe accent only.
 *   v2 — hexToRgba() for a transparent wash over the card.
 *   v3 (2026-12-09) — Keep-style Notes screen: full-card pastel colors per
 *       theme via CSS variables, three more colors (navy, brown, gray),
 *       friendlier names. getNoteColorHex/hexToRgba removed (unused).
 * =============================================================================
 */

export const NOTE_COLORS = [
  { key: 'default', label: 'Default', swatch: null },
  { key: 'red', label: 'Red', swatch: '#F6B8B0' },
  { key: 'orange', label: 'Orange', swatch: '#F5C49E' },
  { key: 'yellow', label: 'Yellow', swatch: '#FBEFA8' },
  { key: 'green', label: 'Green', swatch: '#D7EFC9' },
  { key: 'teal', label: 'Teal', swatch: '#BCE2D6' },
  { key: 'blue', label: 'Light blue', swatch: '#D3E5EE' },
  { key: 'navy', label: 'Blue', swatch: '#B2CBDB' },
  { key: 'purple', label: 'Purple', swatch: '#D8C4E0' },
  { key: 'pink', label: 'Pink', swatch: '#F4DCDD' },
  { key: 'brown', label: 'Brown', swatch: '#E6DED0' },
  { key: 'gray', label: 'Gray', swatch: '#E9E9EC' },
]

const KNOWN = new Set(NOTE_COLORS.map((c) => c.key))

/**
 * The CSS background for a note's color, or null for Default/unknown.
 * Only resolves inside the `.keep-notes` scope (see header).
 * @param {string|null} key
 * @returns {string|null} e.g. 'var(--note-red)'
 */
export function noteColorVar(key) {
  if (!key || key === 'default' || !KNOWN.has(key)) return null
  return `var(--note-${key})`
}

/** The palette entry for a key (Default for unknown keys). */
export function getNoteColor(key) {
  return NOTE_COLORS.find((c) => c.key === key) || NOTE_COLORS[0]
}
