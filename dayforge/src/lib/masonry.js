/**
 * =============================================================================
 * FILE: src/lib/masonry.js
 * VERSION: v1 (2026-12-09)
 * =============================================================================
 * PURPOSE
 *   Lays note cards out in staggered columns (the "masonry" grid on the
 *   Notes screen) while keeping the reading order left-to-right, newest
 *   first: each card goes into whichever column is currently shortest.
 *
 * WHY ESTIMATED HEIGHTS (NOT MEASURED)
 *   Measuring every card after it renders would make the grid jump around
 *   as it re-sorts. Card heights are predictable enough from the text
 *   length (title, body lines, a labels row), so the estimate is used to
 *   pick columns and the browser sizes the cards normally.
 *
 * ASSUMPTIONS / EDGE CASES
 *   - Column count comes from the available width (columnCount below);
 *     phones always get 2 columns, like a phone notes app.
 *   - Estimates only decide placement; a wrong guess just makes columns a
 *     little uneven.
 * =============================================================================
 */

export const CARD_WIDTH = 240 // px, desktop grid card width
export const GAP = 16 // px between desktop cards
export const PHONE_GAP = 10 // px between phone cards
export const BODY_PREVIEW_LINES = 14 // body lines a card shows before cutting off

/**
 * How many columns fit.
 * @param {number} width - available px.
 * @param {boolean} narrow - phone-sized screen.
 * @param {'grid'|'list'} layout
 * @returns {number}
 */
export function columnCount(width, narrow, layout) {
  if (layout === 'list') return 1
  if (narrow) return 2
  return Math.max(1, Math.floor((width + GAP) / (CARD_WIDTH + GAP)))
}

/**
 * Rough card height in px for placement (see header).
 * @param {{title: string, body: string, chips: number}} card
 * @param {number} cardWidth - px.
 * @returns {number}
 */
export function estimateCardHeight({ title, body, chips }, cardWidth) {
  const charsPerLine = Math.max(12, Math.floor((cardWidth - 32) / 7.4))
  const wrap = (text) => Math.max(1, Math.ceil(text.length / charsPerLine))
  let h = 24 // padding
  if (title) h += wrap(title) * 24 + 4
  if (body) {
    const lines = body.split('\n').slice(0, BODY_PREVIEW_LINES)
    h += lines.reduce((sum, l) => sum + Math.min(4, wrap(l)) * 20, 0)
  }
  if (chips) h += 34
  return h + 30 // the toolbar row
}

/**
 * Splits items into columns, each item going to the shortest column so far.
 * @template T
 * @param {T[]} items
 * @param {number} cols
 * @param {(item: T) => number} heightOf
 * @returns {T[][]} one array per column, in placement order.
 */
export function distribute(items, cols, heightOf) {
  const columns = Array.from({ length: cols }, () => [])
  const heights = new Array(cols).fill(0)
  for (const item of items) {
    let target = 0
    for (let c = 1; c < cols; c++) if (heights[c] < heights[target] - 1) target = c
    columns[target].push(item)
    heights[target] += heightOf(item)
  }
  return columns
}
